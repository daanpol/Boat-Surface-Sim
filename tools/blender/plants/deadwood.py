"""Dead bald cypress: stumps, standing snags and fallen logs. They are the face of the flooded forests of north Florida.

Everything is wood, so nearly all of it is tubes. A broken end is a hollow tube (level 3, seen from inside) with
splinters round its rim, a sawn end is a flat lid.
"""
import math

import numpy as np

import grow
from grow import UP, Plant, bezier, flat, side_of, turn, unit

HOLLOW = 3
OPEN = np.array([1.0, 0, 0, 0])
INSIDE = np.array([0.30, 0, 0.45, 0])


def tube(plant, pts, radii, bark, level, light=OPEN, **kw):
    plant.tube(pts, radii, bark, level, **kw)
    plant.tubes[-1]['open'] = np.tile(light, (len(pts), 1))


def splinters(plant, rng, c, axis, r, bark, count, length):
    s = side_of(axis)
    for i in range(count):
        d = turn(s, axis, 2 * math.pi * (i + rng.uniform(-0.3, 0.3)) / count)
        L = length * rng.uniform(0.25, 1.0) ** 1.5
        w = min(0.45 * r, 0.05 + 0.10 * r)
        a = c + d * r * 0.86 - axis * 0.10
        tube(plant, [a, a + axis * (0.10 + 0.5 * L), a + axis * (0.10 + L) + d * rng.normal(0, 0.05) * L], np.array([1.0, 0.7, 0.05]) * w * rng.uniform(0.6, 1.2),
             bark, 1, last=2 if L > 0.6 * length and r > 0.12 else 1)


def broken(plant, rng, c, axis, r, bark, depth, length, count=8):
    """The end of a snapped stem at c."""
    tube(plant, [c, c - axis * 0.03, c - axis * depth * 0.6, c - axis * depth, c - axis * (depth + 0.01)], np.array([1.0, 0.80, 0.68, 0.55, 0.0]) * r, 'silver', HOLLOW, INSIDE)
    splinters(plant, rng, c, axis, r, bark, count, length)


def stump(rng, spec):
    plant = Plant()
    H, r = spec['height'], spec['trunk']
    lean = rng.normal(0, 0.05, 2) * H
    y = np.concatenate([[-2.2, -1.1], np.linspace(0, H, 7)])
    t = np.clip(y / H, 0, 1)
    pts = np.stack([lean[0] * t, y, lean[1] * t], axis=1)
    radii = r * (1 + spec['flare'] * np.exp(-np.maximum(y, 0) / spec['flare_height']))
    tube(plant, pts, radii, spec['bark'], 0, phase=rng.random(), flutes=spec['flutes'])
    top = pts[-1]
    axis = unit(pts[-1] - pts[-2])
    if spec.get('sawn'):
        tube(plant, [top, top + axis * 0.012, top + axis * 0.014], np.array([1.0, 0.97, 0.0]) * radii[-1], 'silver', 0)
    else:
        broken(plant, rng, top, axis, radii[-1], spec['bark'], min(0.7, 0.5 * H), spec['jag'], 9)
    for k in range(spec.get('knees', 0)):
        az, far = rng.uniform(0, 2 * math.pi), radii[2] + rng.uniform(0.2, 1.8)
        h = rng.uniform(0.15, 0.6)
        q = np.array([far * math.cos(az), h, far * math.sin(az)])
        tube(plant, bezier(q - UP * (1.7 + h), q - UP * 0.6 * h, q, 5), (0.05 + 0.12 * h) * np.array([1.7, 1.4, 1.05, 0.75, 0.08]), spec['bark'], 1, last=1)
    # Ferns, seedlings and grass take root in the rotten middle.
    for lod in (0, 1, 2):
        for i in range(spec.get('tuft', 0)):
            a = i * 2.1
            f = np.array([math.cos(a), 0, math.sin(a)])
            s = spec['tuft_size'] * rng.uniform(0.75, 1.1)
            plant.card(lod, top + f * 0.3 * radii[-1] + UP * s * 0.38, unit(UP + f * 0.3), f, s, 'fern', unit(UP + f * 0.4), 0.6, rng.random(), rng.normal(0, 0.5), 0.7)
    return plant


def limb(plant, rng, a, d, L, r, bark, depth=0):
    """A bare branch that ends in a break. Cypress limbs run level and turn up at the end."""
    side = side_of(d)
    mid = a + d * L * 0.5 + side * rng.normal(0, 0.10) * L - UP * 0.04 * L
    end = a + d * L * 0.92 + UP * rng.uniform(-0.02, 0.22) * L + side * rng.normal(0, 0.12) * L
    n = 6
    pts = np.concatenate([bezier(a, mid, end, n), [end + unit(end - mid) * r * 0.8]])
    radii = np.concatenate([np.linspace(r, r * rng.uniform(0.30, 0.62), n), [r * 0.04]])
    tube(plant, pts, radii, bark, 1 if r > 0.022 else 2, sway=(0, 0.10), last=2 if r > 0.045 else 1 if r > 0.02 else 0)
    if depth < 2:
        for k in range(rng.integers(1, 4) if L > 0.7 else 0):
            t = rng.uniform(0.35, 0.95)
            p = bezier(a, mid, end, 11)[int(t * 10)]
            e = unit(turn(d, UP, rng.choice([-1, 1]) * rng.uniform(0.5, 1.2)) + UP * rng.uniform(-0.1, 0.6))
            limb(plant, rng, p, e, L * rng.uniform(0.25, 0.5), max(0.006, r * (1 - 0.55 * t) * 0.6), bark, depth + 1)
    return pts


def snag(rng, spec):
    plant = Plant()
    H, r = spec['height'], spec['trunk']
    lean = rng.normal(0, 0.035, 2) * H
    y = np.concatenate([[-2.2, -1.1], np.linspace(0, H ** 0.5, 12) ** 2])
    t = np.clip(y / H, 0, 1)
    bow = np.sin(t * 5 + rng.uniform(0, 6)) * 0.008 * H
    pts = np.stack([lean[0] * t ** 1.5 + bow, y, lean[1] * t ** 1.5 - bow * 0.6], axis=1)
    radii = r * (1 - 0.62 * t) * (1 + spec['flare'] * np.exp(-np.maximum(y, 0) / spec['flare_height']))
    tube(plant, pts, radii, spec['bark'], 0, phase=rng.random(), flutes=spec['flutes'])
    broken(plant, rng, pts[-1], unit(pts[-1] - pts[-2]), radii[-1], spec['bark'], 0.35, spec['jag'], 7)
    arms = []
    for k in range(spec['limbs']):
        h = 0.34 + 0.62 * ((k + rng.random()) / spec['limbs'])
        i = int(np.searchsorted(y, h * H)) - 1
        f = (h * H - y[i]) / (y[i + 1] - y[i])
        a, thick = pts[i] * (1 - f) + pts[i + 1] * f, radii[i] * (1 - f) + radii[i + 1] * f
        az = k * 2.4 + rng.normal(0, 0.4)
        d = unit(np.array([math.cos(az), rng.uniform(-0.1, 0.35), math.sin(az)]))
        L = H * 0.26 * (1.15 - 0.6 * h) * rng.choice([rng.uniform(0.12, 0.35), rng.uniform(0.6, 1.1)], p=[0.4, 0.6])
        arms.append(limb(plant, rng, a, d, L + thick, min(0.42 * thick, 0.02 + 0.035 * L), spec['bark']))
    for k in range(spec.get('moss', 0)):
        p = arms[int(rng.integers(len(arms)))]
        p = p[int(rng.integers(2, 6))]
        s, az = rng.uniform(0.5, 1.1), rng.uniform(0, 2 * math.pi)
        front = np.array([math.cos(az), 0, math.sin(az)])
        for lod in (0, 1, 2):
            f = (1.0, 1.0, 1.3)[lod]
            plant.card(lod, p - UP * s * f * 0.5, -UP, front, s * f, 'moss', unit(front + UP * 0.2), 0.9, rng.random(), rng.normal(0, 0.4))
    return plant


def log(rng, spec):
    """A fallen trunk that floats awash. It lies along x, its root end a little higher."""
    plant = Plant()
    L, r = spec['length'], spec['trunk']
    t = np.linspace(0, 1, 10)
    x = (0.5 - t) * L
    pts = np.stack([x, 0.16 * r + spec['tilt'] * L * (0.5 - t) + 0.02 * L * np.sin(3 * t), 0.03 * L * np.sin(4 * t + rng.uniform(0, 6))], axis=1)
    radii = r * (1 - 0.52 * t) * (1 + spec['flare'] * np.exp(-t * L / 0.55))
    tube(plant, pts, radii, spec['bark'], 0, phase=rng.random(), flutes=(5, 0.12))
    broken(plant, rng, pts[0], unit(pts[0] - pts[1]), radii[0], spec['bark'], 0.5, spec['jag'], 8)
    broken(plant, rng, pts[-1], unit(pts[-1] - pts[-2]), radii[-1], spec['bark'], 0.25, spec['jag'] * 0.7, 6)
    for k in range(spec['limbs']):
        i = int(rng.integers(3, 9))
        d = unit(np.array([-0.5, rng.uniform(0.35, 1.0), rng.normal(0, 0.8)]))
        limb(plant, rng, pts[i], d, radii[i] + rng.uniform(0.3, 1.5), 0.30 * radii[i], spec['bark'], 1)
    return plant
