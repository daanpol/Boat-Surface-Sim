"""Single trees from a lidar canopy model.

Every crown is a hill of the canopy model. The hills are found from the top
down, a tall tree claims a wide circle. The trunk stands below the middle of
the crown, not below its highest twig. Used where trees are obstacles.
"""
import numpy as np
from scipy import ndimage as nd


def close_gaps(top, reach=2):
    """Fill the cells no pulse hit, but only between hits."""
    seen = np.isfinite(top)
    filled = nd.grey_dilation(np.where(seen, top, -99), size=(3, 3))
    out = np.where(seen, top, np.where(nd.uniform_filter(seen.astype(np.float32), 2 * reach + 1) > .4, filled, 0))
    return np.where(out < -50, 0, out).astype(np.float32)


def find(canopy, reach, lowest=1.0, smooth=.7):
    """canopy: Grid of heights above the water or the soil. reach(h) = radius a tree of height h claims, metres.
    Returns x, z, height, crown radius, area in m2 and the label image."""
    cell, a = canopy.cell, nd.gaussian_filter(canopy.data, smooth)
    peak = np.zeros(a.shape, bool)
    # One pass per height band, so that the window follows the height.
    edges = np.array([lowest, 2, 3.5, 5, 7, 9, 12, 15, 19, 24, 60])
    for lo, hi in zip(edges[:-1], edges[1:]):
        r = max(1, int(round(reach((lo + min(hi, 30)) / 2) / cell)))
        y, x = np.ogrid[-r:r + 1, -r:r + 1]
        peak |= (a == nd.maximum_filter(a, footprint=x * x + y * y <= r * r)) & (a >= lo) & (a < hi)
    seeds, n = nd.label(peak, np.ones((3, 3)))
    if not n:
        return (np.zeros(0),) * 5 + (seeds,)
    # A crown ends where the hill drops below half of its height.
    tops = nd.maximum(a, seeds, np.arange(n + 1))
    ground = canopy.data <= .6
    slope = np.clip((a.max() - a) * 200, 0, 65535).astype(np.uint16)
    label = nd.watershed_ift(slope, np.where(ground & (seeds == 0), n + 1, seeds).astype(np.int32), np.ones((3, 3)))
    label[(label > n) | ground] = 0
    label[canopy.data < .38 * tops[label]] = 0
    k = np.arange(1, n + 1)
    area = nd.sum(np.ones_like(a), label, k) * cell * cell
    mid = np.array(nd.center_of_mass(np.maximum(canopy.data, .1), label, k), float).reshape(-1, 2)
    peaks = np.array(nd.maximum_position(a, seeds, k), float).reshape(-1, 2)
    bad = ~np.isfinite(mid).all(1)
    mid[bad] = peaks[bad]
    at = .65 * mid + .35 * peaks
    height = nd.maximum(canopy.data, label, k)
    height = np.where(height > 0, height, tops[1:])
    x, z = canopy.x + (at[:, 1] + .5) * cell, canopy.z + (at[:, 0] + .5) * cell
    return x, z, height, np.sqrt(np.maximum(area, cell * cell) / np.pi), area, label
