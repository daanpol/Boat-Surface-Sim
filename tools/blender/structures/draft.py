"""draft - quick look at parts without the graphics card: a small z-buffer painter in numpy with sun, shadow and sky.

    draft('out.png', part, {'pos': (11, 3, -14), 'look': (0, 1, 0), 'fov': 24}, size=(1200, 700))

For shape and proportion while the card is busy. Light and materials are judged in Cycles with st.shot().
"""
import math

import numpy as np

import hz
from kf.helm.geo import unit
from st import _known, SURFACES, tube

SUN = unit(np.array([.55, .72, .42]))


def _project(P, pos, look, fov, size):
    f = unit(np.subtract(look, pos))
    r = unit(np.cross(f, (0, 1, 0)))
    u = np.cross(r, f)
    q = (P - pos) @ np.stack([r, u, f], 1)
    k = size[1] / 2 / math.tan(math.radians(fov) / 2)
    z = np.maximum(q[:, 2], 1e-3)
    return np.stack([size[0] / 2 + q[:, 0] / z * k, size[1] / 2 - q[:, 1] / z * k], 1), z


def _raster(xy, z, F, size, on_pixels):
    """Nearest triangle per pixel: calls on_pixels(face, ys, xs, barycentric, depth) for the pixels it wins."""
    W, H = size
    depth = np.full((H, W), np.inf)
    A, B, C = xy[F[:, 0]], xy[F[:, 1]], xy[F[:, 2]]
    area = (B[:, 0] - A[:, 0]) * (C[:, 1] - A[:, 1]) - (B[:, 1] - A[:, 1]) * (C[:, 0] - A[:, 0])
    lo = np.floor(np.minimum(np.minimum(A, B), C) - .5).astype(int)
    hi = np.ceil(np.maximum(np.maximum(A, B), C) + .5).astype(int)
    iz = 1 / z
    for i in np.flatnonzero((np.abs(area) > 1e-6) & (hi[:, 0] >= 0) & (hi[:, 1] >= 0) & (lo[:, 0] < W) & (lo[:, 1] < H)):
        x0, y0, x1, y1 = max(lo[i, 0], 0), max(lo[i, 1], 0), min(hi[i, 0], W - 1), min(hi[i, 1], H - 1)
        if x1 < x0 or y1 < y0:
            continue
        X, Y = np.arange(x0, x1 + 1) + .5, (np.arange(y0, y1 + 1) + .5)[:, None]
        a, b, c = A[i], B[i], C[i]
        w1 = ((X - a[0]) * (c[1] - a[1]) - (Y - a[1]) * (c[0] - a[0])) / area[i]
        w2 = ((b[0] - a[0]) * (Y - a[1]) - (b[1] - a[1]) * (X - a[0])) / area[i]
        w0 = 1 - w1 - w2
        inside = (w0 >= 0) & (w1 >= 0) & (w2 >= 0)
        if not inside.any():
            continue
        j = F[i]
        d = 1 / (w0 * iz[j[0]] + w1 * iz[j[1]] + w2 * iz[j[2]])
        win = inside & (d < depth[y0:y1 + 1, x0:x1 + 1])
        if win.any():
            ys, xs = np.nonzero(win)
            depth[ys + y0, xs + x0] = d[ys, xs]
            on_pixels(i, ys + y0, xs + x0, np.stack([w0[ys, xs] * iz[j[0]], w1[ys, xs] * iz[j[1]], w2[ys, xs] * iz[j[2]]], 1) * d[ys, xs, None], d[ys, xs])
    return depth


def _gather(items):
    P, N, C, F, k = [], [], [], [], 0
    for it in items:
        p, M = it if isinstance(it, tuple) else (it, None)
        wires = [tube(np.reshape(w, (-1, 3)), max(r, .008), 'plain', 4, caps=None).painted(c) for w, r, c in getattr(p, 'wires', [])]
        for g in [p, *wires]:
            for c in (g if M is None else g.moved(M)).chunks:
                colour, rough, metal = (c.mat, .5, 0) if c.mat.startswith('#') else _known.get(c.mat, SURFACES.get(c.mat.split('_')[0]))
                rgb = np.array(hz.util.color(colour)[:3])
                C.append(np.tile([*rgb, rough, metal], (len(c.P), 1)) * ([1, 1, 1, 1, 1] if c.C is None else np.c_[c.C[:, :3], np.ones((len(c.P), 2))]))
                P.append(c.P), N.append(c.N), F.append(c.F + k)
                k += len(c.P)
    return (np.concatenate(x) for x in (P, N, C, F))


def _sky(D):
    """Colour of the sky in directions D (linear)."""
    h = np.clip(D[:, 1:2], 0, 1)
    c = np.array([.80, .86, .92]) * (1 - h) ** 2.2 + np.array([.16, .33, .66]) * (1 - (1 - h) ** 2.2)
    return np.where(D[:, 1:2] < 0, np.array([.05, .12, .16]), c)


def draft(out, items, view, size=(1200, 700), water=True, scale=2):
    """Picture of parts or (part, matrix) pairs. y = 0 is water."""
    items = items if isinstance(items, list) else [items]
    P, N, C, F = _gather(items)
    W, H = size[0] * scale, size[1] * scale
    pos, look = np.asarray(view['pos'], float), np.asarray(view['look'], float)
    if water:
        k = len(P)
        s = np.linspace(-1, 1, 41)
        s = 500 * np.sign(s) * np.abs(s) ** 3.5
        X, Z = np.meshgrid(s, s)
        P = np.concatenate([P, np.stack([X.ravel() + pos[0] * .6, 0 * X.ravel(), Z.ravel() + pos[2] * .6], 1)])
        N = np.concatenate([N, np.tile([0, 1., 0], (X.size, 1))])
        C = np.concatenate([C, np.tile([.012, .05, .07, .1, 0], (X.size, 1))])
        i, j = np.meshgrid(np.arange(40), np.arange(40), indexing='ij')
        a = (i * 41 + j).ravel() + k
        F = np.concatenate([F, np.stack([a, a + 1, a + 42], 1), np.stack([a, a + 42, a + 41], 1)])
    # Shadow map along the sun.
    r = unit(np.cross(SUN, (0, 1, 0)))
    u = np.cross(r, SUN)
    boat = P[:P.shape[0] - (1681 if water else 0)]
    q = boat @ np.stack([r, u, -SUN], 1)
    lo, span = q.min(0), (q.max(0) - q.min(0)).max() + .2
    m = 1500
    faces = F[(F < len(boat)).all(1)]
    sm = _raster((q[:, :2] - lo[:2]) / span * m, np.exp((q[:, 2] - lo[2]) / span), faces, (m, m), lambda *a: None)
    sm = np.log(sm) * span + lo[2]
    xy, z = _project(P, pos, look, view.get('fov', 40), (W, H))
    front = (z[F] > .05).all(1)
    img = np.zeros((H, W, 3))
    yy, xx = np.mgrid[0:H, 0:W]
    hor = np.clip((H * .5 - yy) / H + (look - pos)[1] / np.linalg.norm(look - pos) * 2, 0, 1)[..., None]
    img[:] = np.array([.72, .80, .88]) * (1 - hor) + np.array([.30, .50, .78]) * hor
    keep = [None, None, None]
    face, bary = np.full((H, W), -1), np.zeros((H, W, 3))

    def store(i, ys, xs, w, d):
        face[ys, xs] = i
        bary[ys, xs] = w
    G = F[front]
    _raster(xy, z, G, (W, H), store)
    ys, xs = np.nonzero(face >= 0)
    t, w = G[face[ys, xs]], bary[ys, xs][..., None]
    p, n, c = (np.sum(A[t] * w, 1) for A in (P, N, C))
    n = unit(n)
    v = unit(p - pos)
    n = np.where(np.sum(n * v, 1, keepdims=True) > .25, -n, n)
    wet = t[:, 0] >= len(boat)
    s = (p + n * .02) @ np.stack([r, u, -SUN], 1)
    sx, sy = ((s[:, k] - lo[k]) / span * m for k in (0, 1))
    ok = (sx >= 0) & (sx < m - 1) & (sy >= 0) & (sy < m - 1)
    lit = np.ones(len(p))
    lit[ok] = s[ok, 2] < sm[sy[ok].astype(int), sx[ok].astype(int)] + .035
    sun = np.maximum(n @ SUN, 0) * lit
    amb = .5 + .5 * n[:, 1]
    light = sun[:, None] * np.array([1.9, 1.8, 1.65]) + amb[:, None] * np.array([.42, .52, .66]) + (1 - amb[:, None]) * np.array([.10, .14, .17])
    R = v - 2 * np.sum(v * n, 1, keepdims=True) * n
    fr = .04 + .96 * (1 - np.clip(-np.sum(v * n, 1, keepdims=True), 0, 1)) ** 5
    gloss = (1 - c[:, 3:4]) ** 2
    spec = _sky(R) * gloss + (np.clip(np.sum(R * SUN, 1, keepdims=True), 0, 1) ** (4 + 300 * gloss)) * lit[:, None] * 3 * gloss
    metal = c[:, 4:5]
    col = c[:, :3] * light * (1 - metal) + spec * (fr * (1 - metal) + c[:, :3] * metal) + c[:, :3] * light * metal * .3
    col[wet] = (c[wet, :3] * light[wet] + _sky(R[wet] + [0, .15, 0]) * np.clip(fr[wet] * 1.0, 0, .55))
    img[ys, xs] = col
    del keep, xx
    img = img.reshape(size[1], scale, size[0], scale, 3).mean((1, 3))
    img = np.clip(img * .72, 0, None)
    img = np.clip((img * (2.51 * img + .03)) / (img * (2.43 * img + .59) + .14), 0, 1) ** (1 / 2.2)
    hz.textures.save_png(img[::1].astype(np.float32), out, colorspace='sRGB')
    return out
