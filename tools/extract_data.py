#!/usr/bin/env python3
"""Extract map data for the unlocker web app from an Over The Hill install.

Usage: python3 tools/extract_data.py "/path/to/steamapps/common/over the hill" public/data

Add --no-images to only refresh maps.json.

Writes <out>/maps.json and one relief image per area (<out>/maps/<Area>.png).
Pure Python: no third-party packages needed.
"""
import glob
import json
import math
import os
import re
import struct
import sys
import zlib

sys.path.insert(0, os.path.dirname(__file__))
from sf import SF  # noqa: E402
from unitybundle import Bundle  # noqa: E402

IMG = 1024  # relief image size in pixels
REGIONS = {'R1': 'Canada', 'R2': 'Algeria'}


def qrot(q, v):
    x, y, z, w = q; vx, vy, vz = v
    tx = 2 * (y * vz - z * vy); ty = 2 * (z * vx - x * vz); tz = 2 * (x * vy - y * vx)
    return (vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx))


def qmul(a, b):
    x1, y1, z1, w1 = a; x2, y2, z2, w2 = b
    return (w1 * x2 + x1 * w2 + y1 * z2 - z1 * y2, w1 * y2 - x1 * z2 + y1 * w2 + z1 * x2,
            w1 * z2 + x1 * y2 - y1 * x2 + z1 * w2, w1 * w2 - x1 * x2 - y1 * y2 - z1 * z2)


def mono_name_and_id(sf, obj):
    """Name of a ScriptableObject plus the uint32 ItemId that directly follows it."""
    d = sf.d; start = obj[1]
    L = struct.unpack_from('<i', d, start + 28)[0]
    if not 0 < L < 200:
        return None, None
    name = d[start + 32:start + 32 + L].decode('utf8', 'replace')
    e = (start + 32 + L + 3) // 4 * 4
    return name, struct.unpack_from('<I', d, e)[0]


def png(path, w, h, rows):
    raw = b''.join(b'\0' + r for r in rows)
    def ch(t, b):
        return struct.pack('>I', len(b)) + t + b + struct.pack('>I', zlib.crc32(t + b))
    with open(path, 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0))
                + ch(b'IDAT', zlib.compress(raw, 9)) + ch(b'IEND', b''))


def category(name):
    rest = re.sub(r'^R\dA\d_', '', name)
    for c in ('Cabin', 'Generic', 'Scenic', 'Trail', 'Recovery', 'EntryPortal', 'ExitPortal'):
        if rest.startswith(c):
            return c
    return 'Other'


def relief(terrains, bounds, region):
    minx, maxx, minz, maxz = bounds
    W = IMG
    heights = [[0.0] * W for _ in range(W)]
    hmin, hmax = 1e9, -1e9
    for py in range(W):
        z = maxz - (py + 0.5) / W * (maxz - minz)  # row 0 = north (max z)
        for px in range(W):
            x = minx + (px + 0.5) / W * (maxx - minx)
            for t in terrains:
                tx, tz, sx, sz, res, sy, hs = t
                if tx <= x < tx + sx and tz <= z < tz + sz:
                    ix = int((x - tx) / sx * (res - 1)); iz = int((z - tz) / sz * (res - 1))
                    h = hs[iz * res + ix] / 32766.0 * sy
                    heights[py][px] = h
                    hmin = min(hmin, h); hmax = max(hmax, h)
                    break
    cell = (maxx - minx) / W
    rows = []
    lx, ly, lz = -0.5, 0.75, 0.45
    ln = math.sqrt(lx * lx + ly * ly + lz * lz); lx /= ln; ly /= ln; lz /= ln
    if region == 'R2':
        low, high = (196, 160, 112), (236, 214, 170)
    else:
        low, high = (84, 112, 72), (214, 212, 204)
    for py in range(W):
        r = bytearray()
        for px in range(W):
            h = heights[py][px]
            dx = (heights[py][min(px + 1, W - 1)] - heights[py][max(px - 1, 0)]) / (2 * cell)
            dz = (heights[max(py - 1, 0)][px] - heights[min(py + 1, W - 1)][px]) / (2 * cell)
            nx, ny, nz = -dx, 1.0, -dz
            n = math.sqrt(nx * nx + ny * ny + nz * nz)
            shade = max(0.0, (nx * lx + ny * ly + nz * lz) / n)
            shade = 0.35 + 0.65 * shade
            t = (h - hmin) / (hmax - hmin + 1e-6)
            for c in range(3):
                r.append(max(0, min(255, int((low[c] + (high[c] - low[c]) * t) * shade))))
        rows.append(bytes(r))
    return rows


def main(game, out):
    aa = os.path.join(game, 'over the hill_Data', 'StreamingAssets', 'aa', 'StandaloneLinux64')
    if not os.path.isdir(aa):
        aa = glob.glob(os.path.join(game, '*_Data', 'StreamingAssets', 'aa', '*'))[0]
    os.makedirs(os.path.join(out, 'maps'), exist_ok=True)

    so_bundle = Bundle(glob.glob(os.path.join(aa, 'scriptableobjects_assets_all_*.bundle'))[0])
    so_name = next(n[2] for n in so_bundle.nodes if '.' not in n[2])
    files = {so_name: SF(so_bundle.read_node(so_name))}

    result = {'fogResolution': 512, 'regions': []}
    for rid, rname in REGIONS.items():
        bpath = glob.glob(os.path.join(aa, 'r%s_%s_scenes_all_*.bundle' % (rid[1:], rname.lower())))[0]
        bundle = Bundle(bpath)
        names_in_bundle = {n[2] for n in bundle.nodes}
        region = {'id': rid, 'name': rname, 'areas': []}

        def ext_file(path):
            key = path.split('/')[-1]
            if key not in files:
                if key not in names_in_bundle:
                    return None
                print('  loading', key, flush=True)
                files[key] = SF(bundle.read_node(key))
            return files[key]

        for scene_name in sorted(n for n in names_in_bundle if '.' not in n):
            print(rid, 'scene', scene_name, flush=True)
            s = SF(bundle.read_node(scene_name))
            tr = {}; go2tr = {}; go_name = {}
            for o in s.objects:
                cid = s.types[o[3]].classID
                if cid == 4:
                    t = s.read(o); tr[o[0]] = t; go2tr[t['m_GameObject']['m_PathID']] = o[0]

            def world(pid):
                t = tr[pid]
                p = tuple(t['m_LocalPosition'][k] for k in 'xyz')
                q = tuple(t['m_LocalRotation'][k] for k in 'xyzw')
                sc = tuple(t['m_LocalScale'][k] for k in 'xyz')
                fa = t['m_Father']['m_PathID']
                if fa == 0:
                    return p, q, sc
                pp, pq, ps = world(fa)
                v = qrot(pq, (p[0] * ps[0], p[1] * ps[1], p[2] * ps[2]))
                return (pp[0] + v[0], pp[1] + v[1], pp[2] + v[2]), qmul(pq, q), (ps[0] * sc[0], ps[1] * sc[1], ps[2] * sc[2])

            def resolve(ref):
                if not isinstance(ref, dict) or ref.get('m_FileID', 0) == 0:
                    return None, None
                f = ext_file(s.externals[ref['m_FileID'] - 1])
                if f is None:
                    return None, None
                o = f.__dict__.setdefault('_by', {}).get(ref['m_PathID'])
                if o is None:
                    f._by = {x[0]: x for x in f.objects}; o = f._by.get(ref['m_PathID'])
                return mono_name_and_id(f, o) if o else (None, None)

            area = None; pois = {}; mechanic = None; terrains = []
            for o in s.objects:
                t = s.types[o[3]]
                if t.classID == 218:  # Terrain
                    m = s.read(o)
                    pos = world(go2tr[m['m_GameObject']['m_PathID']])[0]
                    td = m['m_TerrainData']
                    f = ext_file(s.externals[td['m_FileID'] - 1])
                    tdo = next(x for x in f.objects if x[0] == td['m_PathID'])
                    hm = f.read(tdo)['m_Heightmap']
                    res = hm['m_Resolution']; sc = hm['m_Scale']
                    terrains.append((pos[0], pos[2], (res - 1) * sc['x'], (res - 1) * sc['z'], res, sc['y'], hm['m_Heights']))
                    continue
                if t.classID != 114 or not t.nodes:
                    continue
                top = [x[2] for x in t.nodes if x[0] == 1]
                fields = [k for k in ('info', 'cabin', 'areaInfo', 'pointOfInterest') if k in top]
                if not fields:
                    continue
                m = s.read(o)
                gp = m['m_GameObject']['m_PathID']
                if gp not in go2tr:
                    continue
                pos = world(go2tr[gp])[0]
                is_merchant = 'merchantCamera' in top
                for k in fields:
                    name, iid = resolve(m.get(k))
                    if not name:
                        continue
                    if k == 'info' and is_merchant:
                        mechanic = {'name': name, 'itemId': iid, 'x': round(pos[0], 1), 'z': round(pos[2], 1)}
                    elif k == 'areaInfo':
                        area = (name, iid)
                    elif name not in pois and 'Reward' not in name:
                        pois[name] = {'name': name, 'itemId': iid, 'x': round(pos[0], 1), 'z': round(pos[2], 1)}
            if not area:
                print('  no area info, skipped'); continue
            minx = min(t[0] for t in terrains); maxx = max(t[0] + t[2] for t in terrains)
            minz = min(t[1] for t in terrains); maxz = max(t[1] + t[3] for t in terrains)
            if mechanic:
                pois.pop(mechanic['name'], None)
            plist = []
            for p in sorted(pois.values(), key=lambda p: (category(p['name']), int(re.sub(r'\D', '', p['name'][5:]) or 0))):
                cat = category(p['name'])
                if not p['name'].startswith(area[0][:4]) or cat == 'Other':
                    continue
                p['category'] = cat
                p['kind'] = 'objective' if cat in ('Trail', 'Recovery') else 'poi'
                plist.append(p)
            img = 'maps/%s.png' % area[0]
            print('  area', area, 'pois', len(plist), 'bounds', (minx, maxx, minz, maxz), flush=True)
            if WITH_IMAGES:
                png(os.path.join(out, img), IMG, IMG, relief(terrains, (minx, maxx, minz, maxz), rid))
            region['areas'].append({
                'id': area[0][:4], 'asset': area[0], 'name': area[0][5:], 'itemId': area[1],
                'bounds': {'minX': minx, 'maxX': maxx, 'minZ': minz, 'maxZ': maxz},
                'image': img, 'pois': plist, 'mechanic': mechanic,
            })
        region['areas'].sort(key=lambda a: a['id'])
        result['regions'].append(region)
        for k in [k for k in files if k != so_name]:
            del files[k]
    with open(os.path.join(out, 'maps.json'), 'w') as f:
        json.dump(result, f, indent=1)
    print('wrote', os.path.join(out, 'maps.json'))


WITH_IMAGES = True

if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if '--no-images' in sys.argv:
        WITH_IMAGES = False
    if len(args) != 2:
        sys.exit(__doc__)
    main(args[0], args[1])
