#!/usr/bin/env python3
"""Extract map data for the unlocker web app from an Over The Hill install.

Usage: python3 tools/extract_data.py [--no-images] "/path/to/steamapps/common/over the hill" web/public/data

Writes <out>/maps.json and one map image per area (<out>/maps/<Area>.png).
Needs Python 3.10+ and numpy (only for the images); Pillow, if installed, gives smaller WebP images.
"""
import glob
import json
import os
import re
import struct
import sys

sys.path.insert(0, os.path.dirname(__file__))
from sf import SF  # noqa: E402
from unitybundle import Bundle  # noqa: E402
import vectors  # noqa: E402
import texture  # noqa: E402

IMG = 2048  # map image size in pixels
REGIONS = {'R1': 'Canada', 'R2': 'Algeria'}
WITH_IMAGES = True
try:  # Pillow is optional: needed for the small (WebP-packed) map images
    import PIL  # noqa: F401
    HAVE_PIL = True
except ImportError:
    HAVE_PIL = False

# Accessory slot names, by the game's CosmeticType enum
SLOTS = {
    1: 'Front bar', 2: 'Rear', 3: 'Side tool', 4: 'Front plate', 5: 'Rear plate / hitch', 6: 'Hood',
    7: 'Roof', 8: 'Bed', 9: 'Lights', 10: 'Mudflaps', 11: 'Side steps', 12: 'Antenna',
    13: 'Bush cables', 14: 'Horn',
}


# ---------------------------------------------------------------- helpers

def qrot(q, v):
    x, y, z, w = q; vx, vy, vz = v
    tx = 2 * (y * vz - z * vy); ty = 2 * (z * vx - x * vz); tz = 2 * (x * vy - y * vx)
    return (vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx))


def qmul(a, b):
    x1, y1, z1, w1 = a; x2, y2, z2, w2 = b
    return (w1 * x2 + x1 * w2 + y1 * z2 - z1 * y2, w1 * y2 - x1 * z2 + y1 * w2 + z1 * x2,
            w1 * z2 + x1 * y2 - y1 * x2 + z1 * w2, w1 * w2 - x1 * x2 - y1 * y2 - z1 * z2)


def fnv1a32(data):
    h = 0x811c9dc5
    for c in data:
        h = ((h ^ c) * 0x01000193) & 0xffffffff
    return h


def per_area_id(item_id, area_id):
    """Save id of an item whose info has TrackStatePerArea (the mechanic): FNV-1a over both ids as LE uint32."""
    return fnv1a32(struct.pack('<II', item_id, area_id))


def category(name):
    rest = re.sub(r'^R\dA\d_', '', name)
    for c in ('Cabin', 'Generic', 'Scenic', 'Trail', 'Recovery', 'EntryPortal', 'ExitPortal'):
        if rest.startswith(c):
            return c
    return 'Other'


class Files:
    """Lazily loaded serialized files, from the bundles we know about."""

    def __init__(self):
        self.bundles = []
        self.cache = {}

    def add_bundle(self, b):
        self.bundles.append(b)

    def get(self, ext_path):
        key = ext_path.split('/')[-1]
        if key not in self.cache:
            for b in self.bundles:
                if any(n[2] == key for n in b.nodes):
                    print('  loading', key, flush=True)
                    f = SF(b.read_node(key))
                    f.by = {o[0]: o for o in f.objects}
                    self.cache[key] = f
                    break
            else:
                return None
        return self.cache[key]

    def drop(self, keep):
        for k in [k for k in self.cache if k not in keep]:
            del self.cache[k]


def deref(files, f, ptr):
    """Follow a PPtr from serialized file f. Returns (file, object) or (None, None)."""
    if not isinstance(ptr, dict) or ptr.get('m_PathID', 0) == 0:
        return None, None
    if ptr['m_FileID'] == 0:
        tf = f
    else:
        tf = files.get(f.externals[ptr['m_FileID'] - 1])
    if tf is None:
        return None, None
    o = tf.by.get(ptr['m_PathID'])
    return (tf, o) if o else (None, None)


# ---------------------------------------------------------------- localisation

def load_strings(aa):
    path = glob.glob(os.path.join(aa, 'localization-string-tables-english(en)_assets_all*.bundle'))[0]
    b = Bundle(path)
    s = SF(b.read_node(next(n[2] for n in b.nodes if '.' not in n[2])))
    table = {}
    for o in s.objects:
        if s.types[o[3]].classID != 114:
            continue
        v = s.read(o)
        for e in v.get('m_TableData', []):
            table[e['m_Id']] = e['m_Localized']
    return table


# ---------------------------------------------------------------- rewards

def describe_item(files, f, o, strings):
    v = f.read(o)
    name = v.get('m_Name', '?')
    title = strings.get(v.get('Name', {}).get('m_TableEntryReference', {}).get('m_KeyId'), '') or name
    if 'CosmeticType' in v:
        ct = v['CosmeticType']
        d = {'kind': 'accessory', 'name': title, 'slot': SLOTS.get(ct, 'Part'), 'slotId': ct, 'itemId': v['ItemId']}
    elif 'CountryCode' in v:
        d = {'kind': 'vehicle', 'name': title, 'itemId': v['ItemId']}
    elif 'sceneReference' in v:
        return {'kind': 'area', 'name': title, 'asset': name}
    elif name == 'Money':
        return {'kind': 'money', 'name': 'Money'}
    else:
        d = {'kind': 'other', 'name': title}
    return d


def rewards_of(files, f, info, strings):
    out = []
    for field, repeat in (('OneTimeReward', False), ('EveryTimeReward', True)):
        rf, ro = deref(files, f, info.get(field))
        if not ro:
            continue
        r = rf.read(ro)
        for lst, hidden in (('Rewards', False), ('HiddenRewards', True)):
            for it in r.get(lst, []):
                xf, xo = deref(files, rf, it['Item'])
                if not xo:
                    continue
                d = describe_item(files, xf, xo, strings)
                d['count'] = it['Count']
                if hidden:
                    d['hidden'] = True
                if repeat:
                    d['repeat'] = True
                out.append(d)
    return out


def cosmetic_item_ids(so):
    """Item ids of every vehicle part (accessories), as opposed to per-vehicle upgrades."""
    out = []
    for o in so.objects:
        t = so.types[o[3]]
        if t.classID == 114 and any(x[2] == 'CosmeticType' for x in t.nodes if x[0] == 1):
            out.append(so.read(o)['ItemId'])
    return sorted(out)


def item_ids_by_name(so, names):
    """Item ids of shop items by asset name, e.g. Money (Pebbles) or Portable_winch."""
    out = {}
    for o in so.objects:
        t = so.types[o[3]]
        if t.classID != 114 or not any(x[2] == 'Price' for x in t.nodes if x[0] == 1):
            continue
        v = so.read(o)
        if v.get('m_Name') in names:
            out[v['m_Name']] = v['ItemId']
    return out


# ---------------------------------------------------------------- map image

def render(terrains, bounds, region):
    import numpy as np
    minx, maxx, minz, maxz = bounds
    W = IMG
    cell = (maxx - minx) / W
    H = np.zeros((W, W), np.float32)
    water = np.zeros((W, W), np.float32)
    road = np.zeros((W, W), np.float32)
    snow = np.zeros((W, W), np.float32)
    trees = np.zeros((W, W), np.float32)
    for t in terrains:
        n = int(round(t['sx'] / cell))
        c0 = int(round((t['x'] - minx) / cell))
        r0 = int(round((maxz - (t['z'] + t['sz'])) / cell))
        res = t['res']
        idx = ((np.arange(n) + 0.5) / n * (res - 1)).astype(int)
        hs = np.frombuffer(t['heights'], np.int16).reshape(res, res).astype(np.float32) * (t['sy'] / 32766.0)
        H[r0:r0 + n, c0:c0 + n] = hs[np.ix_(idx, idx)][::-1]
        for key, (data, R, ch) in t['splat'].items():
            ia = ((np.arange(n) + 0.5) / n * R).astype(int)
            a = np.frombuffer(data, np.uint8)[:R * R * 4].reshape(R, R, 4)[:, :, ch]
            tile = a[np.ix_(ia, ia)][::-1].astype(np.float32) / 255
            dst = {'water': water, 'road': road, 'snow': snow}[key]
            dst[r0:r0 + n, c0:c0 + n] = np.maximum(dst[r0:r0 + n, c0:c0 + n], tile)
        if t['trees']:
            p = np.array(t['trees'], np.float32)
            cx = np.clip(((t['x'] + p[:, 0] * t['sx']) - minx) / cell, 0, W - 1).astype(int)
            cy = np.clip((maxz - (t['z'] + p[:, 1] * t['sz'])) / cell, 0, W - 1).astype(int)
            np.add.at(trees, (cy, cx), 1)

    def box(a, r):
        for axis in (0, 1):
            c = np.cumsum(np.pad(a, [(r + 1, r) if i == axis else (0, 0) for i in range(2)], mode='edge'), axis=axis)
            a = (np.take(c, range(2 * r + 1, c.shape[axis]), axis=axis) - np.take(c, range(0, c.shape[axis] - 2 * r - 1), axis=axis)) / (2 * r + 1)
        return a

    dens = box(box(trees, 10), 10) * (cell * cell)  # trees per m^2, roughly
    dens /= max(np.percentile(dens[dens > 0], 60) if (dens > 0).any() else 1, 1e-9)
    veg = np.clip((dens - 0.12) / 0.35, 0, 1)

    # hillshade
    gy, gx = np.gradient(H, cell)
    nx, ny, nz = -gx, np.ones_like(H), gy  # image rows grow southwards
    norm = np.sqrt(nx * nx + ny * ny + nz * nz)
    lx, ly, lz = -0.55, 0.7, -0.45
    ll = (lx * lx + ly * ly + lz * lz) ** 0.5
    dot = (nx * lx + ny * ly + nz * lz) / norm / ll
    shade = np.clip(1 + 0.42 * (dot - ly / ll), 0.78, 1.04)
    slope = 1 - ny / norm

    if region == 'R2':
        paper = np.array([244, 236, 220], np.float32)
        green = np.array([226, 226, 196], np.float32)
    else:
        paper = np.array([246, 243, 235], np.float32)
        green = np.array([205, 229, 204], np.float32)
    waterc = np.array([168, 198, 216], np.float32)
    rockc = np.array([222, 219, 212], np.float32)

    img = np.empty((W, W, 3), np.float32)
    img[:] = paper
    rock = np.clip((slope - 0.25) / 0.3, 0, 1)[..., None]
    img = img * (1 - rock * 0.6) + rockc * (rock * 0.6)
    v = (veg * (1 - snow * 0.8))[..., None]
    img = img * (1 - v) + green * v
    img *= shade[..., None]

    # contour lines and tracks are exported as vectors (see vectors.py), not baked in
    wm = np.clip((water - 0.35) / 0.3, 0, 1)[..., None]
    img = img * (1 - wm) + waterc * wm
    return np.clip(img, 0, 255).astype(np.uint8), H, road, wm[..., 0]


# ---------------------------------------------------------------- main

def main(game, out):
    aa = os.path.join(game, 'over the hill_Data', 'StreamingAssets', 'aa', 'StandaloneLinux64')
    if not os.path.isdir(aa):
        aa = glob.glob(os.path.join(game, '*_Data', 'StreamingAssets', 'aa', '*'))[0]
    os.makedirs(os.path.join(out, 'maps'), exist_ok=True)
    strings = load_strings(aa)
    loc = lambda ls: strings.get(ls.get('m_TableEntryReference', {}).get('m_KeyId'), '') if isinstance(ls, dict) else ''

    files = Files()
    so_bundle = Bundle(glob.glob(os.path.join(aa, 'scriptableobjects_assets_all_*.bundle'))[0])
    files.add_bundle(so_bundle)
    so_name = next(n[2] for n in so_bundle.nodes if '.' not in n[2])

    ids = item_ids_by_name(files.get(so_name), ('Money', 'Portable_winch'))
    result = {'version': 3, 'fogResolution': 512, 'slots': SLOTS, 'moneyItemId': ids.get('Money'),
              # unused vehicles in saves carry just the portable winch as their toolset
              'winchItemId': ids.get('Portable_winch'),
              # a vehicle the tool adds gets every owned part of these (other entries are per-vehicle upgrades)
              'cosmeticItemIds': cosmetic_item_ids(files.get(so_name)), 'regions': []}
    for rid, rname in REGIONS.items():
        bpath = glob.glob(os.path.join(aa, 'r%s_%s_scenes_all_*.bundle' % (rid[1:], rname.lower())))[0]
        bundle = Bundle(bpath)
        files.add_bundle(bundle)
        region = {'id': rid, 'name': rname, 'areas': []}

        for scene_name in sorted(n[2] for n in bundle.nodes if '.' not in n[2]):
            print(rid, 'scene', scene_name, flush=True)
            s = SF(bundle.read_node(scene_name))
            s.by = {o[0]: o for o in s.objects}
            tr = {}; go2tr = {}
            for o in s.objects:
                if s.types[o[3]].classID == 4:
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

            area = None; pois = {}; mechanic = None; terrains = []
            for o in s.objects:
                t = s.types[o[3]]
                if t.classID == 218:  # Terrain
                    m = s.read(o)
                    pos = world(go2tr[m['m_GameObject']['m_PathID']])[0]
                    tf, to = deref(files, s, m['m_TerrainData'])
                    td = tf.read(to)
                    hm = td['m_Heightmap']
                    res = hm['m_Resolution']; sc = hm['m_Scale']
                    entry = {'x': pos[0], 'z': pos[2], 'sx': (res - 1) * sc['x'], 'sz': (res - 1) * sc['z'],
                             'res': res, 'sy': sc['y'], 'heights': hm['m_Heights'].tobytes(), 'splat': {}, 'trees': []}
                    if WITH_IMAGES:
                        sd = td['m_SplatDatabase']
                        texs = [deref(files, tf, p) for p in sd['m_AlphaTextures']]
                        for li, lp in enumerate(sd['m_TerrainLayers']):
                            lf, lo = deref(files, tf, lp)
                            lname = lf.read(lo)['m_Name'] if lo else ''
                            key = ('water' if 'RiverBed' in lname else
                                   'road' if ('GravelRoad' in lname or 'DirtTrack' in lname) else
                                   'snow' if ('Snow' in lname or 'Ice' in lname) else None)
                            if not key or li // 4 >= len(texs) or not texs[li // 4][1]:
                                continue
                            xf, xo = texs[li // 4]
                            tex = xf.read(xo)
                            prev = entry['splat'].get(key)
                            data = tex['image data']
                            if prev:  # combine two layers of the same kind
                                import numpy as np
                                R = tex['m_Width']
                                a = np.frombuffer(prev[0], np.uint8)[:R * R * 4].reshape(R, R, 4)[:, :, prev[2]]
                                b2 = np.frombuffer(data, np.uint8)[:R * R * 4].reshape(R, R, 4)[:, :, li % 4]
                                merged = np.zeros((R, R, 4), np.uint8); merged[:, :, 0] = np.maximum(a, b2)
                                entry['splat'][key] = (merged.tobytes(), R, 0)
                            else:
                                entry['splat'][key] = (data, tex['m_Width'], li % 4)
                        entry['trees'] = [(ti['position']['x'], ti['position']['z']) for ti in td['m_DetailDatabase']['m_TreeInstances']]
                    terrains.append(entry)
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
                # trails and recoveries keep their checkpoints as child objects, in route order
                route = None
                if 'restartSpawnPoints' in top or 'endPoint' in top:
                    route = [[round(pos[0], 1), round(pos[2], 1)]]
                    for c in tr[go2tr[gp]]['m_Children']:
                        cp = world(c['m_PathID'])[0]
                        route.append([round(cp[0], 1), round(cp[2], 1)])
                for k in fields:
                    f, io = deref(files, s, m.get(k))
                    if not io:
                        continue
                    info = f.read(io)
                    name = info.get('m_Name', '')
                    if 'ItemId' not in info:
                        continue
                    rec = {'name': name, 'title': loc(info.get('Name')), 'itemId': info['ItemId'],
                           'x': round(pos[0], 1), 'z': round(pos[2], 1)}
                    if k == 'info' and is_merchant:
                        rec['title'] = rec['title'] or 'Mechanic'
                        rec['perArea'] = bool(info.get('TrackStatePerArea'))
                        mechanic = rec
                    elif k == 'areaInfo':
                        area = rec
                    elif name not in pois and 'Reward' not in name:
                        if 'RevealInnerRadius' in info:
                            rec['reveal'] = [info['RevealInnerRadius'], info['RevealOuterRadius']]
                        rec['rewards'] = rewards_of(files, f, info, strings)
                        if k == 'info' and route and len(route) > 1:
                            rec['route'] = route
                        pois[name] = rec
            if not area:
                print('  no area info, skipped'); continue
            minx = min(t['x'] for t in terrains); maxx = max(t['x'] + t['sx'] for t in terrains)
            minz = min(t['z'] for t in terrains); maxz = max(t['z'] + t['sz'] for t in terrains)
            if mechanic:
                pois.pop(mechanic['name'], None)
                # one info asset is shared by every map, but the game saves its state per map
                if mechanic.pop('perArea'):
                    mechanic['sharedItemId'] = mechanic['itemId']
                    mechanic['itemId'] = per_area_id(mechanic['itemId'], area['itemId'])
            prefix = area['name'][:4]
            plist = []
            for p in sorted(pois.values(), key=lambda p: (category(p['name']), int(re.sub(r'\D', '', p['name'][5:]) or 0))):
                cat = category(p['name'])
                if not p['name'].startswith(prefix) or cat == 'Other':
                    continue
                p['category'] = cat
                p['kind'] = 'objective' if cat in ('Trail', 'Recovery') else 'poi'
                plist.append(p)
            img = 'maps/%s.tex' % area['name']
            print('  area', area['name'], 'pois', len(plist), flush=True)
            if WITH_IMAGES:
                pixels, H, road, wmask = render(terrains, (minx, maxx, minz, maxz), rid)
                if os.environ.get('OTU_DUMP'):
                    import numpy as np
                    np.savez_compressed(os.path.join(os.environ['OTU_DUMP'], area['name'] + '.npz'), H=H, road=road, water=wmask)
                vec = vectors.extract(H, road, wmask)
                with open(os.path.join(out, 'maps', area['name'] + '.vec.json'), 'w') as vf:
                    json.dump(vec, vf, separators=(',', ':'))
                if HAVE_PIL:
                    texture.save_packed(os.path.join(out, img), pixels)
                else:
                    texture.save(os.path.join(out, img), pixels)
            region['areas'].append({
                'id': prefix, 'asset': area['name'], 'name': area['title'] or area['name'][5:], 'itemId': area['itemId'],
                'bounds': {'minX': minx, 'maxX': maxx, 'minZ': minz, 'maxZ': maxz},
                'image': img, 'vectors': 'maps/%s.vec.json' % area['name'], 'pois': plist, 'mechanic': mechanic,
            })
            del terrains
        region['areas'].sort(key=lambda a: a['id'])
        result['regions'].append(region)
        files.bundles.remove(bundle)
        files.drop({so_name})
    with open(os.path.join(out, 'maps.json'), 'w') as f:
        json.dump(result, f, indent=1, ensure_ascii=False)
    print('wrote', os.path.join(out, 'maps.json'))


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if '--no-images' in sys.argv:
        WITH_IMAGES = False
    if len(args) != 2:
        sys.exit(__doc__)
    main(args[0], args[1])
