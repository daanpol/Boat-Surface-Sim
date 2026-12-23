"""True dimensions from photos: calibrate all cameras of a boat together, then measure.

One photo cannot give heights. The dossier of the MTI had the eye 0.24 m too high because of that. Marks on the same
features in five or more photos fix cameras and points at once, to about 5 mm on a 10 m boat.

    python tools/blender/crop.py cat cat2-030 90 640 690 1000       enlarged crop with pixel rulers, to read marks from
    tools/blender/fleet/<boat>/marks.json                           the marks, see below
    kf.photos.calibrate('cat')                                      writes cameras.json, logs errors and points

    kf.view.photo('cat', key), kf.view.triangulate(...)             use the result
    kf.photos.height('cat', plan_key, uv, other_key, polyline)      x, z from a plan photo, y from a curve in another one
    kf.photos.on_plane('cat', key, uv, axis, value)                 where the ray through a pixel meets x, y or z = value

marks.json (pixels of the original files, origin top left):

    {"photos": {"cat2-030": {"lens": 168, "from": [0, 60, 0],
                             "starboard": {"tip": [103, 774]}, "port": {"tip": [105, 1119]}, "free": {"mast": [281, 944]}}},
     "fixed":  {"tip": [null, null, -5.1816], "mid": [0, null, null]},
     "start":  {"tip": [0.87, 0.9, -5.18]}}

starboard/port: a mirrored pair of points, x > 0. free: any single point. lens: 35 mm equivalent focal length from the
EXIF data or the camera's lenses (DJI Mavic 4: 28, 70, 168), "about": true when it is a guess. from: rough camera place in
hull-local metres. fixed: known coordinates (length over all, centreline x = 0, keel y = 0: one photo out of the water).
start: a rough guess for every point, for example read from the plan photo at the right scale.
"""
import json
import math

import numpy as np

import hz
from .core import to_blender
from . import view


def _rotation(v):
    """Rotation matrices (n, 3, 3) from rotation vectors (n, 3)."""
    a = np.linalg.norm(v, axis=1)
    k = v / np.maximum(a, 1e-12)[:, None]
    K = np.zeros((len(v), 3, 3))
    K[:, 0, 1], K[:, 0, 2], K[:, 1, 2] = -k[:, 2], k[:, 1], -k[:, 0]
    K = K - K.transpose(0, 2, 1)
    s, c = np.sin(a)[:, None, None], np.cos(a)[:, None, None]
    return np.eye(3) + s * K + (1 - c) * (K @ K)


def _vector(R):
    """Rotation vector of one matrix."""
    a = math.acos(np.clip((np.trace(R) - 1) / 2, -1, 1))
    if a < 1e-9:
        return np.zeros(3)
    if math.pi - a < 1e-6:
        w, V = np.linalg.eigh(R + np.eye(3))
        return V[:, -1] * a
    return a / (2 * math.sin(a)) * np.array([R[2, 1] - R[1, 2], R[0, 2] - R[2, 0], R[1, 0] - R[0, 1]])


def _look(eye, target):
    f = np.asarray(target, float) - eye
    f /= np.linalg.norm(f)
    up = np.array([0, 1., 0]) if abs(f[1]) < .95 else np.array([1., 0, 0])     # plan photos: starboard up
    r = np.cross(f, up)
    r /= np.linalg.norm(r)
    return np.stack([r, np.cross(f, r), f])         # right, down, forward


def _size(boat, key):
    import bpy
    img = bpy.data.images.load(str(view.find_photo(boat, key)), check_existing=True)
    return tuple(img.size)


def calibrate(boat, save=True, rounds=(60, 8, 3), prior=1.):
    """Solve cameras and points from marks.json. Returns (cameras, points, error in pixels per mark).
    prior: how firmly points stay at their start, in pixels per metre squared. (3 / .015) ** 2 trusts a measured
    dossier to 15 mm against marks good to 3 pixels, the default lets the photos decide alone."""
    folder = hz.paths.TOOLS / 'fleet' / boat
    data = json.loads((folder / 'marks.json').read_text(encoding='utf8'))
    keys = list(data['photos'])
    names = sorted({n for p in data['photos'].values() for part in ('starboard', 'port', 'free') for n in p.get(part, {})})
    index = {n: i for i, n in enumerate(names)}
    missing = [n for n in names if n not in data['start']]
    if missing:
        hz.fail(f'marks.json: no start value for {missing}')
    X0 = np.array([data['start'][n] for n in names], float)
    size = np.array([_size(boat, k) for k in keys], float)
    rows = [(c, index[n], sign, *uv) for c, k in enumerate(keys) for part, sign in (('starboard', 1), ('port', -1), ('free', 1))
            for n, uv in data['photos'][k].get(part, {}).items()]
    obs = np.array(rows, float)
    cam, pt, sign, seen = obs[:, 0].astype(int), obs[:, 1].astype(int), obs[:, 2], obs[:, 3:]
    unit = 2560 / size[:, 0]                        # errors count as if every photo were 2560 pixels wide
    lens = np.array([data['photos'][k]['lens'] for k in keys], float)
    logf0 = np.log(lens * np.hypot(*size.T) / 43.267)
    slack = np.array([.25 if data['photos'][k].get('about') else .004 for k in keys])
    middle = np.nanmean(X0, 0)
    C = np.zeros((len(keys), 7))
    for c, k in enumerate(keys):
        eye = np.array(data['photos'][k]['from'], float)
        C[c] = [*_vector(_look(eye, middle)), *eye, logf0[c]]
    flip = np.stack([sign, np.ones_like(sign), np.ones_like(sign)], 1)
    fixed = [(index[n], a, v) for n, p in data.get('fixed', {}).items() if n in index for a, v in enumerate(p) if v is not None]
    nc, n = C.size, C.size + X0.size

    def project(C, X):
        """Pixels of every mark for one camera and one point per mark."""
        d = np.einsum('nij,nj->ni', _rotation(C[:, :3]), X * flip - C[:, 3:6])
        return d[:, :2] / d[:, 2:] * np.exp(C[:, 6:]) + size[cam] / 2

    def solve(C, X, scale):
        lam, best = 1e-3, None
        for _ in range(200):
            c, x = C[cam], X[pt]
            base = project(c, x)
            r = (base - seen) * unit[cam][:, None]
            size_ = np.linalg.norm(r, axis=1)
            w = 1 / np.sqrt(1 + (size_ / scale) ** 2)
            cost = (scale ** 2 * (np.sqrt(1 + (size_ / scale) ** 2) - 1)).sum() + sum(((X[i, a] - v) * 2e3) ** 2 / 2 for i, a, v in fixed) \
                + prior * ((X - X0) ** 2).sum() / 2
            if best is not None and cost >= best[0]:
                lam *= 6
                C, X = best[1], best[2]
                if lam > 1e9:
                    break
            else:
                if best is not None and best[0] - cost < 1e-7 * best[0]:
                    break
                best, lam = (cost, C.copy(), X.copy()), max(lam / 5, 1e-10)
                J = np.zeros((2 * len(obs), n))
                for k in range(7):
                    h = np.zeros(7)
                    h[k] = 1e-6
                    d = (project(c + h, x) - base) / 1e-6 * (unit[cam] * np.sqrt(w))[:, None]
                    J[np.arange(len(obs)) * 2, cam * 7 + k], J[np.arange(len(obs)) * 2 + 1, cam * 7 + k] = d[:, 0], d[:, 1]
                for k in range(3):
                    h = np.zeros(3)
                    h[k] = 1e-6
                    d = (project(c, x + h) - base) / 1e-6 * (unit[cam] * np.sqrt(w))[:, None]
                    J[np.arange(len(obs)) * 2, nc + pt * 3 + k], J[np.arange(len(obs)) * 2 + 1, nc + pt * 3 + k] = d[:, 0], d[:, 1]
                A = J.T @ J
                g = J.T @ (r * np.sqrt(w)[:, None]).ravel()
                for c_ in range(len(keys)):
                    i = c_ * 7 + 6
                    A[i, i] += 1 / slack[c_] ** 2
                    g[i] += (C[c_, 6] - logf0[c_]) / slack[c_] ** 2
                for i, a, v in fixed:
                    q = nc + i * 3 + a
                    A[q, q] += 4e6
                    g[q] += (X[i, a] - v) * 4e6
                A[np.arange(nc, n), np.arange(nc, n)] += prior      # points hardly seen stay near their start
                g[nc:] += (X - X0).ravel() * prior
            step = np.linalg.solve(A + lam * np.diag(np.diag(A)), -g)
            C, X = best[1] + step[:nc].reshape(-1, 7), best[2] + step[nc:].reshape(-1, 3)
        return best[1], best[2]
    X = X0.copy()
    for scale in rounds:
        C, X = solve(C, X, float(scale))
    e = np.linalg.norm((project(C[cam], X[pt]) - seen) * unit[cam][:, None], axis=1)
    hz.log(f'calibrate {boat}: {len(obs)} marks in {len(keys)} photos, median error {np.median(e):.1f} px, 90 % below {np.percentile(e, 90):.1f}')
    for c, k in enumerate(keys):
        m = np.flatnonzero(cam == c)
        worst = ', '.join(f'{names[pt[i]]} {e[i]:.0f}' for i in m[np.argsort(-e[m])][:3])
        hz.log(f'  {k}: eye {C[c, 3:6].round(1).tolist()}, lens {np.exp(C[c, 6]) / np.hypot(*size[c]) * 43.267:.0f} mm, worst {worst}')
    points = {n: X[i].round(4).tolist() for n, i in index.items()}
    for n_ in sorted(points, key=lambda q: points[q][2]):
        hz.log(f'  {n_:12} {points[n_]}  seen {int((pt == index[n_]).sum())} times')
    B = np.array([[1., 0, 0], [0, 0, -1], [0, 1, 0]])
    cameras = {}
    for c, k in enumerate(keys):
        R = _rotation(C[c:c + 1, :3])[0]
        w, h = size[c]
        cameras[k] = {'R': np.stack([B @ R[0], -(B @ R[1]), -(B @ R[2])]).round(7).tolist(), 'eye': to_blender(C[c, 3:6]).round(4).tolist(),
                      'f': round(float(np.exp(C[c, 6]) / w), 5), 'c': [.5, round(h / w / 2, 5)], 'size': [int(w), int(h)]}
    if save:
        text = ',\n'.join([' "note": "Written by kf.photos.calibrate from marks.json. R: right, up, back in Blender axes. eye: Blender metres. f, c: photo widths."',
                           *(f' {json.dumps(k)}: {json.dumps(v)}' for k, v in cameras.items()), ' "points": ' + json.dumps(points)])
        (folder / 'cameras.json').write_text('{\n' + text + '\n}\n', encoding='utf8', newline='\n')
    return cameras, points, e


def on_plane(boat, key, uv, axis, value):
    """Where the ray through a pixel meets the plane x, y or z (axis 0, 1, 2) = value."""
    c = view.cameras(boat)[key]
    e, d = view.ray(c, [uv], c['size'])
    return e + d[0] * (value - e[axis]) / d[0][axis]


def height(boat, plan, uv, other, line, low=0., high=3.):
    """A point on a curve: its plan position from pixel uv of a photo from above, its height from the same curve marked
    as a polyline in an oblique photo. Returns (x, y, z) or None when the curve is not met."""
    cams = view.cameras(boat)
    line, size = np.asarray(line, float), cams[other]['size']
    heights = np.linspace(low, high, 121)
    side = []
    for y in heights:
        q = view.project(cams[other], [on_plane(boat, plan, uv, 1, y)])[0] * size[0]
        a, ab = line[:-1], np.diff(line, axis=0)
        t = np.clip(((q - a) * ab).sum(1) / (ab * ab).sum(1), 0, 1)
        d = q - a - ab * t[:, None]
        i = (d * d).sum(1).argmin()
        n = np.array([-ab[i, 1], ab[i, 0]]) / np.linalg.norm(ab[i])
        end = (i == 0 and t[i] == 0) or (i == len(ab) - 1 and t[i] == 1)
        side.append(np.nan if end else d[i] @ n)
    side = np.array(side)
    for i in np.flatnonzero(side[:-1] * side[1:] <= 0):
        y = heights[i] + (heights[i + 1] - heights[i]) * side[i] / (side[i] - side[i + 1])
        return on_plane(boat, plan, uv, 1, y)
    return None
