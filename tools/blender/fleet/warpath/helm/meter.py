"""Measuring in the calibrated cockpit photos, plain Python. A pixel is given in a crop picture: ('343b', px, py).

    ray(('343b', 120, 885))              origin and direction, hull axes
    tri(a, b, ...)                       point nearest to the rays, and the largest distance in mm
    meet(p, y=1.69)                      the ray at x, y or z = value;  meet(p, on=lambda x, z: y) on a height field
    lift(plan, line)                     a point seen from above in `plan`, its height where it crosses the polyline of another crop
"""
import json
from pathlib import Path

import numpy as np

HERE = Path(__file__).parent
CAM = json.loads((HERE / 'cameras.json').read_text(encoding='utf8'))
PTS = {k: np.array(v) for k, v in CAM['points'].items()}
# crop name -> photo, corner, scale of the picture as it is shown
CROP = {'147a': (147, 950, 130, 3.1148), '147b': (147, 950, 620, 3.1148), '147c': (147, 400, 180, 3.1148), '147d': (147, 400, 680, 3.1148), '365a': (365, 0, 480, 1.9), '365b': (365, 620, 420, 2.2619), '365c': (365, 1200, 420, 2.2406),
        '365d': (365, 0, 180, .9277), '355a': (355, 0, 560, 2.375), '355b': (355, 300, 380, 1.5833), '343a': (343, 700, 60, 2.5333), '343b': (343, 1240, 60, 2.3515), '343c': (343, 0, 280, 1.843), '357a': (357, 150, 260, 1.7273),
        '357b': (357, 1000, 380, 1.813), '351a': (351, 380, 180, 1.6964), '351b': (351, 1040, 160, 1.8849), '361a': (361, 0, 560, 1.9), '361b': (361, 780, 0, 1.4984), '345a': (345, 860, 640, 1.5993), '345b': (345, 0, 440, 1.5833),
        '347a': (347, 0, 0, .9277), '349a': (349, 0, 0, .9277), '369a': (369, 0, 460, 1.9), '369b': (369, 900, 220, 1.6551), '359a': (359, 0, 380, .9277), '377a': (377, 180, 560, 1.6964), '141a': (141, 1100, 540, 4.1304),
        '149a': (149, 0, 330, 2.6389), '351c': (351, 860, 440, 3.124), '343d': (343, 1240, 440, 2.6389), '359b': (359, 0, 0, 1.5833)}
B = np.array([[1., 0, 0], [0, 0, -1], [0, 1, 0]])


def pixel(p):
    """Picture point -> photo key and pixel of the original. A bare number as crop: pixels of the 2000 px wide view."""
    k, u, v = p
    if isinstance(k, int):
        return f'apache-{k}', np.array([u, v]) * 1.024
    ph, x0, y0, s = CROP[k]
    return f'apache-{ph}', np.array([x0 + u / s, y0 + v / s])


def ray(p):
    key, uv = pixel(p)
    c = CAM[key]
    q = (uv / c['size'][0] - c['c']) / c['f']
    d = np.array([q[0], -q[1], -1.]) @ np.array(c['R']) @ B
    return B.T @ np.array(c['eye']), d / np.linalg.norm(d)


def project(key, X):
    """Hull points -> pixels of the original file."""
    c = CAM[f'apache-{key}' if isinstance(key, int) else key]
    q = (np.atleast_2d(X) @ B.T - c['eye']) @ np.array(c['R']).T
    return (np.stack([-q[:, 0] / q[:, 2], q[:, 1] / q[:, 2]], 1) * c['f'] + c['c']) * c['size'][0]


def tri(*ps):
    A, b, R = np.zeros((3, 3)), np.zeros(3), [ray(p) for p in ps]
    for e, d in R:
        M = np.eye(3) - np.outer(d, d)
        A, b = A + M, b + M @ e
    X = np.linalg.solve(A, b)
    return X.round(4), round(1000 * max(np.linalg.norm(np.cross(X - e, d)) for e, d in R), 1)


def meet(p, x=None, y=None, z=None, on=None):
    e, d = ray(p)
    if on is not None:
        t = np.linspace(.2, 9, 4000)
        q = e + d * t[:, None]
        s = q[:, 1] - on(q[:, 0], q[:, 2])
        i = np.flatnonzero(s[:-1] * s[1:] <= 0)[0]
        return (q[i] + (q[i + 1] - q[i]) * s[i] / (s[i] - s[i + 1])).round(4)
    a, v = next((i, v) for i, v in enumerate((x, y, z)) if v is not None)
    return (e + d * (v - e[a]) / d[a]).round(4)


def lift(plan, line, low=.2, high=2.4, pick=0):
    """See above. line: list of picture points of one crop along the curve. pick: which crossing when there are several."""
    e, d = ray(plan)
    h = np.linspace(low, high, 900)
    P = e + d * ((h - e[1]) / d[1])[:, None]
    key = pixel(line[0])[0]
    q, L = project(key, P), np.array([pixel(p)[1] for p in line])
    out = []
    for a, b in zip(L[:-1], L[1:]):
        n = np.array([-(b - a)[1], (b - a)[0]])
        s = (q - a) @ n
        for i in np.flatnonzero(s[:-1] * s[1:] <= 0):
            t = s[i] / (s[i] - s[i + 1]) if s[i] != s[i + 1] else 0
            c = q[i] + (q[i + 1] - q[i]) * t
            u = (c - a) @ (b - a) / ((b - a) @ (b - a))
            if -.02 <= u <= 1.02:
                out.append(P[i] + (P[i + 1] - P[i]) * t)
    return out[pick].round(4) if len(out) > pick else None
