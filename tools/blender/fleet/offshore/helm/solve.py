"""Solves the cockpit cameras with SciPy, outside Blender: helm/marks.json -> helm/cameras.json.

    OPENBLAS_NUM_THREADS=2 python tools/blender/fleet/offshore/helm/solve.py

As kf.photos.calibrate, with one unknown more: the photos of 2016 are banners cut out of larger pictures, so their optical
axis does not lie in the middle. Without that the 2016 photos disagree by 20 to 40 pixels, with it by 2 to 4.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.optimize import least_squares
from scipy.sparse import lil_matrix
from scipy.spatial.transform import Rotation

HERE = Path(__file__).parent
FOLDERS = (Path('C:/Claude Scratch/BoatSim/refs/offshore'), Path('C:/ChatGPT/Boat Sim/References/KEEL35/offshore'))
data = json.loads((HERE / 'marks.json').read_text(encoding='utf8'))
keys = list(data['photos'])
names = sorted({n for p in data['photos'].values() for s in ('starboard', 'port', 'free') for n in p[s]})
index = {n: i for i, n in enumerate(names)}


def size_of(key):
    f = next(f for d in FOLDERS for f in d.rglob(key + '.*'))
    return Image.open(f).size


size = np.array([size_of(k) for k in keys], float)
rows = [(c, index[n], s, *uv) for c, k in enumerate(keys) for part, s in (('starboard', 1), ('port', -1), ('free', 1)) for n, uv in data['photos'][k][part].items()]
obs = np.array(rows, float)
cam, pt, sign, seen = obs[:, 0].astype(int), obs[:, 1].astype(int), obs[:, 2], obs[:, 3:]
unit = 1000 / size[cam, 0]                              # errors in thousandths of the width of a photo
X0 = np.array([data['start'][n] for n in names], float)
fixed = np.array([n in data['fixed'] for n in names])
middle = np.array([.1, 1.65, 1.5])


def start(k):
    p = data['photos'][k]
    e = np.array(p['from'], float)
    f = np.array(p.get('look') or middle, float) - e
    f /= np.linalg.norm(f)
    up = np.array([0, 1., 0]) if abs(f[1]) < .95 else np.array([-1., 0, 0])
    r = np.cross(f, up)
    r /= np.linalg.norm(r)
    return [*Rotation.from_matrix(np.stack([r, np.cross(f, r), f])).as_rotvec(), *e, np.log(p['lens'] / 36), 0, 0]


C0 = np.array([start(k) for k in keys])
loose = np.array([k.startswith('o16') for k in keys])
known = np.array([bool(data['photos'][k].get('about')) is False for k in keys])
FLIP = np.stack([sign, np.ones_like(sign), np.ones_like(sign)], 1)


# Units of known size, metres: the plotters of 2018 (303 x 216) and the sun covers of 2016 (335 x 230) are true rectangles.
KNOWN_SIZE = [(a, b, d) for u, w, h in (('g18', .303, .216), ('g23', .303, .216), ('h18', .303, .216), ('g16', .335, .230), ('h16', .335, .230))
              for a, b, d in ((u + 'TL', u + 'TR', w), (u + 'BL', u + 'BR', w), (u + 'TL', u + 'BL', h), (u + 'TR', u + 'BR', h), (u + 'TL', u + 'BR', np.hypot(w, h)), (u + 'TR', u + 'BL', np.hypot(w, h)))
              if a in index and b in index]
PAIR = np.array([(index[a], index[b]) for a, b, _ in KNOWN_SIZE])
LONG = np.array([d for *_, d in KNOWN_SIZE])


def unpack(q):
    C = q[:C0.size].reshape(C0.shape)
    X = X0.copy()
    X[~fixed] = q[C0.size:].reshape(-1, 3)
    return C, X


def project(C, X):
    c = C[cam]
    d = np.einsum('nij,nj->ni', Rotation.from_rotvec(C[:, :3]).as_matrix()[cam], X[pt] * FLIP - c[:, 3:6])
    w = size[cam]
    return d[:, :2] / d[:, 2:] * np.exp(c[:, 6:7]) * w[:, :1] + w / 2 + c[:, 7:9] * w[:, :1]


def residual(q, soft):
    C, X = unpack(q)
    e = (project(C, X) - seen) * unit[:, None]
    r = np.linalg.norm(e, axis=1)
    e = e * (np.sqrt(2 * soft ** 2 * (np.sqrt(1 + (r / soft) ** 2) - 1)) / np.maximum(r, 1e-9))[:, None]
    lens = (C[:, 6] - C0[:, 6]) / np.where(known, .004, .30)
    shift = C[:, 7:9] / np.where(loose[:, None], [.02, .12], .002)
    return np.concatenate([e.ravel(), lens, shift.ravel(), (X[~fixed] - X0[~fixed]).ravel() * .5,
                           (np.linalg.norm(X[PAIR[:, 0]] - X[PAIR[:, 1]], axis=1) - LONG) / .003])


def sparsity():
    """Which unknowns touch which error: a mark knows one camera and one point."""
    free = np.cumsum(~fixed) - 1
    n, m, k = C0.size + 3 * int((~fixed).sum()), len(obs), len(keys)
    S = lil_matrix((2 * m + 3 * k + n - C0.size + len(PAIR), n), dtype=int)
    for i in range(m):
        S[2 * i:2 * i + 2, 9 * cam[i]:9 * cam[i] + 9] = 1
        if not fixed[pt[i]]:
            j = C0.size + 3 * free[pt[i]]
            S[2 * i:2 * i + 2, j:j + 3] = 1
    for c in range(k):
        S[2 * m + c, 9 * c + 6] = 1
        S[2 * m + k + 2 * c, 9 * c + 7] = S[2 * m + k + 2 * c + 1, 9 * c + 8] = 1
    for j in range(n - C0.size):
        S[2 * m + 3 * k + j, C0.size + j] = 1
    for i, pair in enumerate(PAIR):
        for j in pair:
            S[2 * m + 3 * k + n - C0.size + i, C0.size + 3 * free[j]:C0.size + 3 * free[j] + 3] = 1
    return S


q = np.concatenate([C0.ravel(), X0[~fixed].ravel()])
for soft in (100, 30, 8, 2.5):
    q = least_squares(residual, q, args=(soft,), x_scale='jac', max_nfev=200, jac_sparsity=sparsity(), tr_solver='lsmr').x
C, X = unpack(q)
err = np.linalg.norm((project(C, X) - seen) * unit[:, None], axis=1)
print(f'{len(obs)} marks, median error {np.median(err):.2f} per mille of the width, 90 % below {np.percentile(err, 90):.2f}')
for c, k in enumerate(keys):
    m = np.flatnonzero(cam == c)
    print(f'{k:16} eye {C[c, 3:6].round(2).tolist()} lens {np.exp(C[c, 6]) * 36:.0f} shift {C[c, 7:9].round(3).tolist()} median {np.median(err[m]):.1f} worst', ', '.join(f'{names[pt[i]]} {err[i]:.0f}' for i in m[np.argsort(-err[m])][:6]))
B = np.array([[1., 0, 0], [0, 0, -1], [0, 1, 0]])
out = {}
for c, k in enumerate(keys):
    R, (w, h) = Rotation.from_rotvec(C[c, :3]).as_matrix(), size[c]
    e = C[c, 3:6]
    out[k] = {'R': np.stack([B @ R[0], -(B @ R[1]), -(B @ R[2])]).round(7).tolist(), 'eye': [round(float(v), 4) for v in (e[0], -e[2], e[1])], 'f': round(float(np.exp(C[c, 6])), 5),
              'c': [round(.5 + C[c, 7], 5), round(h / w / 2 + C[c, 8], 5)], 'size': [int(w), int(h)]}
points = {n: X[i].round(4).tolist() for n, i in index.items()}
text = ',\n'.join([*(f' {json.dumps(k)}: {json.dumps(v)}' for k, v in out.items()), ' "points": ' + json.dumps(points)])
(HERE / 'cameras.json').write_text('{\n' + text + '\n}\n', encoding='utf8', newline='\n')
if '-p' in sys.argv:
    for n in sorted(points):
        print(f'{n:7} {points[n]}  x{int((pt == index[n]).sum())}  err {err[pt == index[n]].round(1).tolist()}')
P = {n: np.array(p) for n, p in points.items()}
dist = lambda a, b: round(float(np.linalg.norm(P[a] - P[b])) * 1000)
print('sizes mm:', {f'{a}-{b}': dist(a, b) for a, b in (('g18TL', 'g18TR'), ('g18TR', 'g18BR'), ('g18TL', 'g18BL'), ('g23TL', 'g23TR'), ('g23TL', 'g23BL'), ('g16TL', 'g16TR'), ('g16TL', 'g16BL'), ('h16TL', 'h16TR'),
      ('h16TR', 'h16BR'), ('v18TL', 'v18TR'), ('v18TL', 'v18BL'), ('tp', 'ts'), ('gl', 'gr'), ('p1', 'p2'), ('p3', 'p4'), ('p1', 'p6'), ('swTL', 'swTR'), ('swTL', 'swBL'), ('swBL', 'swBR'))})
