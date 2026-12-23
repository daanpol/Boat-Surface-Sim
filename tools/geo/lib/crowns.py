"""Single trees from a canopy height model: tops, heights, crown radius and how pointed they are."""
import numpy as np
from scipy import ndimage as nd
from . import raster as R


def tops(canopy, lowest=3., reach=(1.3, .05)):
    """Tree tops of a Grid of metres above ground (cells of about 1 m).

    A top is the highest cell within reach[0] + reach[1] * height metres. Returns columns x z height radius point:
    radius of the crown in metres, point = metres that the crown falls within 3 m of the top (a fir falls 5, a maple 1).
    """
    c = canopy.data
    smooth = nd.gaussian_filter(c, .8)
    peaks = np.zeros(c.shape, bool)
    # The window grows with the tree, so look at bands of heights one after the other.
    for low, high in ((lowest, 8), (8, 14), (14, 22), (22, 32), (32, 90)):
        r = (reach[0] + reach[1] * .5 * (low + min(high, 45))) / canopy.cell
        k = int(np.ceil(r))
        y, x = np.mgrid[-k:k + 1, -k:k + 1]
        disc = x * x + y * y <= r * r + .5
        peaks |= (smooth >= low) & (smooth < high) & (smooth == nd.maximum_filter(smooth, footprint=disc))
    # Equal neighbours count once.
    label, n = nd.label(peaks, np.ones((3, 3)))
    if not n:
        return {k: np.zeros(0) for k in ('x', 'z', 'height', 'radius', 'point')}
    row, col = np.array(nd.center_of_mass(peaks, label, np.arange(1, n + 1))).T
    i, j = np.round(row).astype(int), np.round(col).astype(int)
    height = nd.maximum_filter(c, 3)[i, j]
    ring = [(np.round(3 / canopy.cell * np.sin(a)).astype(int), np.round(3 / canopy.cell * np.cos(a)).astype(int))
            for a in np.linspace(0, 2 * np.pi, 12, endpoint=False)]
    h, w = c.shape
    around = np.stack([smooth[np.clip(i + a, 0, h - 1), np.clip(j + b, 0, w - 1)] for a, b in ring])
    # Crown area: every canopy cell belongs to the nearest top, up to a third of its height away.
    seeds = np.ones(c.shape, bool)
    seeds[i, j] = False
    away, (ni, nj) = nd.distance_transform_edt(seeds, return_indices=True)
    owner = np.full(c.shape, -1)
    owner[i, j] = np.arange(n)
    own = owner[ni, nj]
    inside = (smooth > .45 * height[own]) & (away * canopy.cell < 1.5 + .3 * height[own])
    area = np.bincount(own[inside], minlength=n) * canopy.cell ** 2
    return {'x': canopy.x + (col + .5) * canopy.cell, 'z': canopy.z + (row + .5) * canopy.cell, 'height': height,
            'radius': np.sqrt(np.maximum(area, 1) / np.pi), 'point': smooth[i, j] - np.median(around, 0)}
