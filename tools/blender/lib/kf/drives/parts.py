"""Small hardware of drives, in unit coordinates (x starboard, y up, z aft).

    plan(outline, y, thick, mat)       horizontal plate, outline of (x, z) points seen from above, y = upper face
    side(outline, x, thick, mat)       upright plate, outline of (z, y) points seen from starboard, x = outer face
    both(geo)                          the part and its mirror image on port
    bolt(p, n, r)                      hexagon head with washer, looking along n
    hose(points, r), ribs(g, pitch)    flexible lines, their corrugations
    fitting(p, d, r)                   crimped end of a line
    land(geo, p, d)                    where a ray meets a body: (point, normal)
    decal(geo, outline, ...)           a thin dark or printed patch lying on a curved body
    relax(geo, radius, angle)          even out normals on a fair panel
"""
import math

import numpy as np

from kf.helm.geo import Chunk, Geo, chunk, circle, fill, frame, lathe, near, outline, segs, sheet, spline, tube, unit

UP = np.array([[1., 0, 0, 0], [0, 0, 1, 0], [0, -1, 0, 0], [0, 0, 0, 1]])          # sheet (u, v, w) -> (x, -z, y)
STARBOARD = np.array([[0., 0, 1, 0], [0, 1, 0, 0], [-1, 0, 0, 0], [0, 0, 0, 1]])   # sheet (u, v, w) -> (-z, y, x)


def plan(points, y, thick, mat, bevel=.003, r=0., holes=(), back=True, seg=3, bseg=2, top=True):
    """points: (x, z[, corner radius]) round the plate. Give one half (x >= 0, bow to stern) to have it mirrored.
    top=False: only the rim, for a block between two others."""
    p = [tuple(q) for q in points]
    bevel, seg = (bevel, seg) if near() else (0, 1)
    if min(q[0] for q in p) >= 0:
        p = p + [(-q[0], *q[1:]) for q in p[::-1] if q[0] > 1e-9]
    o = outline([(q[0], -q[1], *q[2:]) for q in p], r, seg)
    M = UP.copy()
    M[1, 3] = y
    g = sheet(o, mat, thick, bevel, bseg, holes=[(h[0] * (1, -1), h[1] * (1, -1)) for h in holes], back=back).moved(M)
    if not top:
        for c in g.chunks:
            c.F = c.F[np.abs(np.cross(c.P[c.F[:, 1]] - c.P[c.F[:, 0]], c.P[c.F[:, 2]] - c.P[c.F[:, 0]])[:, 1]) < 1e-9]
    return g


def side(points, x, thick, mat, bevel=.003, r=0., holes=(), back=True, seg=3, bseg=2, surf=None, step=None):
    """points: (z, y[, corner radius]) round the plate."""
    bevel, seg, holes = (bevel, seg, holes) if near() else (0, 1, ())
    o = outline([(-q[0], q[1], *q[2:]) for q in points], r, seg)
    M = STARBOARD.copy()
    M[0, 3] = x
    return sheet(o, mat, thick, bevel, bseg, holes=[_flip(h) for h in holes], back=back, surf=surf, step=step).moved(M)


def _flip(h):
    return h[0] * (-1, 1), h[1] * (-1, 1)


def hole(z, y, r, n=14):
    """A round hole for side(), in (z, y)."""
    return circle(r, n, z, y)


def both(g):
    return Geo().add(g).add(g.mirrored())


def bolt(p, n, r, mat='alloy_steel', washer=True, h=None, sides=6):
    h = h or r * .72
    if not near():
        return Geo()
    g = lathe([(r, 0), (r, h * .82), (r * .84, h), (0, h)], mat, sides, smooth=8)
    if washer:
        g.add(lathe([(r * 1.5, 0), (r * 1.5, h * .18), (r * .8, h * .18)], mat, 12))
    n = np.asarray(n, float)
    return g.moved(frame(p, n, (0, 1, 0) if abs(unit(n)[1]) < .9 else (1, 0, 0)))


def bar(a, b, r, mat, seg=14, caps='flat'):
    return tube([a, b], r, mat, seg, caps=caps)


def hose(points, r, mat='rubber', step=.035, seg=10, wave=0., pitch=.0):
    """Hose through points. wave: height of real corrugations at `pitch`."""
    step, seg = (step, seg) if near() else (step * 1.8, segs(seg, 4))
    p = spline(points, step=step) if not wave else spline(points, step=pitch / 2)
    size = r if not wave else r + wave * np.where(np.arange(len(p)) % 2, .5, -.5)
    return tube(p, size, mat, seg, caps=None)


def ribs(g, pitch):
    """Rings of a corrugated hose come from its material, 6 mm apart. Stretch its uv for another pitch in mm."""
    for c in g.chunks:
        c.uv = c.uv * (1, 6 / pitch)
    return g


def fitting(p, d, r, length=.035, mat='alloy_steel', seg=10):
    """Crimped sleeve and hexagon at the end of a hydraulic line. p: seat, d: direction of the hose."""
    g = lathe([(r * 1.5, 0), (r * 1.5, length * .3), (r * 1.15, length * .34), (r * 1.15, length)], mat, seg)
    d = np.asarray(d, float)
    return g.moved(frame(p, d, (0, 1, 0) if abs(unit(d)[1]) < .9 else (1, 0, 0))) if near() else Geo()


def land(g, p, d):
    """First hit of a ray on a Geo: point and shading normal."""
    p, d = np.asarray(p, float), unit(d)
    best = None
    for c in g.chunks:
        a, b, e = (c.P[c.F[:, k]] for k in range(3))
        u, v = b - a, e - a
        q = np.cross(d, v)
        det = np.sum(u * q, 1)
        ok = np.abs(det) > 1e-14
        inv = np.where(ok, 1 / np.where(ok, det, 1), 0)
        s = p - a
        x = np.sum(s * q, 1) * inv
        w = np.cross(s, u)
        y = w @ d * inv
        t = np.sum(v * w, 1) * inv
        hit = np.flatnonzero(ok & (x >= -1e-6) & (y >= -1e-6) & (x + y <= 1 + 1e-6) & (t > 1e-6))
        if len(hit):
            i = hit[np.argmin(t[hit])]
            if best is None or t[i] < best[0]:
                n = c.N[c.F[i]]
                best = (t[i], p + d * t[i], unit(n[0] * (1 - x[i] - y[i]) + n[1] * x[i] + n[2] * y[i]))
    if best is None:
        raise ValueError(f'land: nothing at {p} along {d}')
    return best[1], best[2]


def decal(g, loops, facing, mat, lift=.0006, step=None):
    """Patch on a body. loops: outlines of 3D points in front of it, cast along -facing."""
    f = unit(facing)
    u = unit(np.cross((0, 1, 0), f)) if abs(f[1]) < .9 else np.array([1., 0, 0])
    v = np.cross(f, u)
    flat = [np.stack([np.asarray(o, float) @ u, np.asarray(o, float) @ v], 1) for o in loops]
    V, F = fill(flat, step)
    far = np.asarray(loops[0], float).mean(0) @ f + 1.
    P, N = zip(*(land(g, u * a + v * b + f * far, -f) for a, b in V))
    P, N = np.array(P), np.array(N)
    return chunk(mat, P + N * lift, N, V, F)


def relax(g, radius=.05, angle=22., where=None, rounds=1):
    """Average the normals over neighbours that look nearly the same way. Long thin triangles stop to shimmer,
    creases keep their edge."""
    for _ in range(rounds):
        P = np.concatenate([c.P for c in g.chunks])
        N = np.concatenate([c.N for c in g.chunks])
        k = math.cos(math.radians(angle))
        A = N.copy()
        for i in range(len(P)):
            if where is not None and not where(P[i], N[i]):
                continue
            d = np.linalg.norm(P - P[i], axis=1)
            near = (d < radius) & (N @ N[i] > k)
            w = (1 - d[near] / radius)[:, None]
            A[i] = unit(np.sum(N[near] * w, 0))
        at = 0
        out = Geo()
        for c in g.chunks:
            out.chunks.append(Chunk(c.mat, c.P, A[at:at + len(c.P)], c.uv, c.F, c.label))
            at += len(c.P)
        g = out
    return g
