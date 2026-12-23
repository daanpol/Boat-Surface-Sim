"""Houses from footprints: heights, form and direction of the roof from a lidar surface, colour from an aerial photo."""
import cv2
import numpy as np
from scipy import ndimage as nd
from . import raster as R


def box(ring):
    """Smallest rectangle around a ring: middle, length, width, heading of the long side (0 = north, clockwise)."""
    (cx, cz), (w, h), turn = cv2.minAreaRect(ring.astype(np.float32))
    a = np.radians(turn)
    along = np.array([np.cos(a), np.sin(a)]) if w >= h else np.array([-np.sin(a), np.cos(a)])
    return np.array([cx, cz]), max(w, h), min(w, h), float(np.arctan2(along[0], -along[1]) % np.pi)


def roof(u, v, h, length, width):
    """Form of a roof from cells at u along and v across the middle (-1..1) with heights h above the lowest eave.

    A gable keeps its height along the ridge, a hip loses it at both ends. The ridge can run either way.
    """
    top = np.percentile(h, 95)
    if top < 1.1 or len(h) < 12:
        return 'flat', 0, top
    best = None
    for turned, (a, b) in enumerate(((u, v), (v, u))):
        fall = np.polyfit(np.abs(b), h, 1)
        rest = np.std(h - np.polyval(fall, np.abs(b)))
        if best is None or rest < best[0]:
            best = rest, turned, fall[0], a, b
    _, turned, slope, a, b = best
    lean = np.polyfit(b, h, 1)[0]
    if slope > -.35 * top:
        return ('shed', turned, top) if abs(lean) > .3 * top else ('flat', 0, top)
    ridge = np.abs(b) < .35
    ends, middle = ridge & (np.abs(a) > .72), ridge & (np.abs(a) < .4)
    hip = ends.sum() > 2 and middle.sum() > 2 and np.median(h[ends]) < np.median(h[middle]) - .3 * top
    return 'hip' if hip else 'gable', turned, top


def measure(ring, surface, ground, split, photo):
    """One record for the structures builder. surface, ground: Grids above the water, split: share of split pulses."""
    middle, length, width, heading = box(ring)
    x0, z0 = np.floor(ring.min(0)) - 1
    x1, z1 = np.ceil(ring.max(0)) + 1
    rect = (x0, z0, x1, z1)
    inside = R.empty(rect, 1.)
    cv2.fillPoly(inside.data, [np.round((ring - (x0, z0) - .5) * 16).astype(np.int32)], 1, shift=4)
    row, col = np.nonzero(inside.data)
    x, z = x0 + col + .5, z0 + row + .5
    base = float(np.percentile(ground.sample(x, z), 20))
    top = surface.sample(x, z, 0) - base
    clear = np.isfinite(top) & (split.sample(x, z, 0) < .3) & (top > 1.8) & (top < 220)
    rgb = photo.sample(x, z)
    colour = np.median(rgb[clear] if clear.sum() > 6 else rgb, 0)
    out = {'ring': np.round(ring, 1).tolist(), 'base': round(base, 1), 'roofColour': '#%02x%02x%02x' % tuple(R.to_srgb8(colour))}
    if clear.sum() < max(8, .25 * len(x)):       # trees hide it: an ordinary house
        eave = 5.6 if length * width > 70 else 2.7
        return {**out, 'eave': round(base + eave, 1), 'ridge': round(base + eave + .28 * width, 1), 'roof': 'gable',
                'ridgeDir': round(heading, 2), 'seen': 0}
    s, c = np.sin(heading), np.cos(heading)
    dx, dz = x[clear] - middle[0], z[clear] - middle[1]
    u, v = (dx * s - dz * c) / (length / 2), (dx * c + dz * s) / (width / 2)
    h = top[clear]
    eave = np.percentile(h, 12)
    form, turned, rise = roof(u, v, h - eave, length, width)
    if form == 'flat':
        eave, rise = np.percentile(h, 60), 0
    return {**out, 'eave': round(base + float(eave), 1), 'ridge': round(base + float(eave + rise), 1), 'roof': form,
            'ridgeDir': round(float((heading + turned * np.pi / 2) % np.pi), 2), 'seen': 1}
