"""What can be seen from the cruise: no detail is spent on the far side of a ridge."""
import numpy as np
from scipy import ndimage as nd
from lib import raster as R

BEND = 2 * 6371000 * 1.17


def seen(ground, eyes, reach, step):
    """Grid of booleans: cells that at least one eye (x, y, z) sees over the ridges. ground: Grid of heights."""
    out = np.zeros(ground.shape, bool)
    d = np.arange(60, reach, step)
    turns = np.arange(0, 2 * np.pi, step / reach * .8)
    for x, y, z in eyes:
        gx, gz = x + np.outer(np.sin(turns), d), z - np.outer(np.cos(turns), d)
        r, c = (np.round(v).astype(int) for v in ground.index(gx, gz))
        inside = (r >= 0) & (c >= 0) & (r < out.shape[0]) & (c < out.shape[1])
        h = np.full(gx.shape, -1e4)
        h[inside] = ground.data[r[inside], c[inside]]
        slope = (h - y - d * d / BEND) / d
        horizon = np.maximum.accumulate(slope, 1)
        # A crown or a gable reaches over the ridge in front of it.
        hit = inside & (slope + 14 / d >= horizon)
        out[r[hit], c[hit]] = True
    return ground.like(nd.binary_dilation(out, iterations=2))


def eyes(line, every=600, heights=(3, 60)):
    step = max(1, round(every / np.linalg.norm(line[1] - line[0])))
    return [(p[0], h, p[1]) for p in line[::step] for h in heights]
