"""Vector map layers: contour lines from the heightmap, track centrelines from the road paint layer.

Coordinates are in map-image pixels (0..size, row 0 = north), stored as flat integer lists
in units of 1/2 pixel, delta-encoded per line to keep the JSON small.
"""
import numpy as np


def rdp(pts, eps):
    """Ramer-Douglas-Peucker simplification of an (n, 2) array."""
    if len(pts) < 3:
        return pts
    keep = np.zeros(len(pts), bool)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        if b <= a + 1:
            continue
        p, q = pts[a], pts[b]
        seg = pts[a + 1:b]
        d = q - p
        n = np.hypot(*d)
        if n == 0:
            dist = np.hypot(*(seg - p).T)
        else:
            dist = np.abs(d[0] * (seg[:, 1] - p[1]) - d[1] * (seg[:, 0] - p[0])) / n
        i = int(np.argmax(dist))
        if dist[i] > eps:
            m = a + 1 + i
            keep[m] = True
            stack += [(a, m), (m, b)]
    return pts[keep]


def chaikin(pts, rounds=2):
    for _ in range(rounds):
        if len(pts) < 3:
            return pts
        q = 0.75 * pts[:-1] + 0.25 * pts[1:]
        r = 0.25 * pts[:-1] + 0.75 * pts[1:]
        mid = np.empty((2 * len(q), 2))
        mid[0::2] = q
        mid[1::2] = r
        pts = np.vstack([pts[:1], mid, pts[-1:]])
    return pts


def encode(pts):
    q = np.round(np.asarray(pts) * 2).astype(np.int64)
    d = np.diff(q, axis=0, prepend=np.zeros((1, 2), np.int64))
    return d.ravel().tolist()


# ---------------------------------------------------------------- contours

def contours(H, water, step=10, major=50, scale=2):
    import contourpy
    Hs = H[::scale, ::scale].astype(np.float64)
    ws = water[::scale, ::scale]
    lo = np.ceil(Hs.min() / step) * step
    hi = Hs.max()
    gen = contourpy.contour_generator(z=Hs, line_type='Separate')
    minor_l, major_l = [], []
    for level in np.arange(lo, hi, step):
        for line in gen.lines(level):
            if len(line) < 6:
                continue
            # contourpy gives (x=col, y=row); skip lines that run mostly under water
            ix = np.clip(line[:, 0].astype(int), 0, Hs.shape[1] - 1)
            iy = np.clip(line[:, 1].astype(int), 0, Hs.shape[0] - 1)
            if ws[iy, ix].mean() > 0.5:
                continue
            pts = rdp(line * scale + scale / 2, 0.8)
            if len(pts) < 2:
                continue
            (major_l if round(level) % major == 0 else minor_l).append(encode(pts))
    return minor_l, major_l


# ---------------------------------------------------------------- tracks

def zhang_suen(img):
    """Thin a boolean image to 1-pixel-wide lines."""
    img = img.copy().astype(np.uint8)
    while True:
        changed = False
        for step in (0, 1):
            P = np.pad(img, 1)
            p2, p3, p4 = P[:-2, 1:-1], P[:-2, 2:], P[1:-1, 2:]
            p5, p6, p7 = P[2:, 2:], P[2:, 1:-1], P[2:, :-2]
            p8, p9 = P[1:-1, :-2], P[:-2, :-2]
            nb = [p2, p3, p4, p5, p6, p7, p8, p9]
            B = sum(n.astype(np.int32) for n in nb)
            seq = nb + [p2]
            A = sum(((seq[i] == 0) & (seq[i + 1] == 1)).astype(np.int32) for i in range(8))
            if step == 0:
                c = (p2 * p4 * p6 == 0) & (p4 * p6 * p8 == 0)
            else:
                c = (p2 * p4 * p8 == 0) & (p2 * p6 * p8 == 0)
            rm = (img == 1) & (B >= 2) & (B <= 6) & (A == 1) & c
            if rm.any():
                img[rm] = 0
                changed = True
        if not changed:
            return img.astype(bool)


NB = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]


def trace(skel):
    """Turn a 1-pixel skeleton into continuous polylines.

    Walks from line ends first, always taking the unvisited neighbour that keeps the
    direction straightest, and attaches each walk to the pixel it meets at a junction,
    so the drawn network stays connected without splitting at every staircase corner.
    """
    ys, xs = np.nonzero(skel)
    pix = set(zip(ys.tolist(), xs.tolist()))
    def nbrs(p):
        y, x = p
        return [(y + dy, x + dx) for dy, dx in NB if (y + dy, x + dx) in pix]
    deg = {p: len(nbrs(p)) for p in pix}
    starts = sorted(pix, key=lambda p: (deg[p] != 1, deg[p]))
    visited = set()
    lines = []
    for st in starts:
        if st in visited:
            continue
        path = [st]
        visited.add(st)
        joined = [n for n in nbrs(st) if n in visited]
        if joined:
            path.insert(0, joined[0])
        cur, d = st, None
        while True:
            cand = [n for n in nbrs(cur) if n not in visited]
            if not cand:
                end = [n for n in nbrs(cur) if n in visited and n not in path[-3:]]
                if end:
                    path.append(end[0])
                break
            def cost(n):
                nd = (n[0] - cur[0], n[1] - cur[1])
                straight = 0 if d is None else -(nd[0] * d[0] + nd[1] * d[1]) / (np.hypot(*nd) * np.hypot(*d))
                return straight + (0.01 if nd[0] and nd[1] else 0)
            nxt = min(cand, key=cost)
            d = (nxt[0] - cur[0], nxt[1] - cur[1]) if d is None else (0.6 * d[0] + (nxt[0] - cur[0]), 0.6 * d[1] + (nxt[1] - cur[1]))
            visited.add(nxt)
            path.append(nxt)
            cur = nxt
        lines.append(np.array([(x, y) for y, x in path], float))
    return lines


def tracks(road, water, threshold=0.45, min_len_px=10):
    from scipy import ndimage
    m = (road > threshold) & (water < 0.5)
    m = ndimage.binary_closing(m, structure=np.ones((3, 3)), iterations=3)
    lab, n = ndimage.label(m, structure=np.ones((3, 3)))
    if n:
        sizes = ndimage.sum(m, lab, range(1, n + 1))
        m = np.isin(lab, np.nonzero(sizes >= 160)[0] + 1)
    ys, xs = np.nonzero(m)
    if not len(ys):
        return []
    y0, y1, x0, x1 = max(ys.min() - 2, 0), ys.max() + 3, max(xs.min() - 2, 0), xs.max() + 3
    skel = zhang_suen(m[y0:y1, x0:x1])
    out = []
    for line in trace(skel):
        if len(line) < 2:
            continue
        length = np.hypot(*np.diff(line, axis=0).T).sum()
        if length < min_len_px:
            continue
        pts = chaikin(rdp(line + [x0 + 0.5, y0 + 0.5], 1.2), 2)
        out.append(encode(pts))
    return out


def extract(H, road, water):
    minor, major = contours(H, water)
    return {'size': int(H.shape[0]), 'scale': 2, 'contours': minor, 'majorContours': major, 'tracks': tracks(road, water)}
