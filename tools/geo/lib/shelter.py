"""How much of the open sea reaches a place: 0 = none, 1 = all.

For every cell, rays run towards the incoming waves over a fan of directions. On its way a wave cannot be higher than a
share of the water depth, so shoals cut it and land stops it. The energies of all directions add up. The directional
spread fills the lee behind an island, which stands in for diffraction and refraction.
"""
import numpy as np
from scipy import ndimage as nd
from . import raster as R

BREAKER = .60              # wave height over depth at breaking, as in src/ocean.js


def shelter(depth, rect, came_from, height, spread=32.0, cells=128, reach=9000.0, step=30.0, floor=.12, outside=None):
    """depth: Grid of water depth (land <= 0). rect: the square of the answer. came_from: compass degrees.
    outside(x, z) -> depth beyond the grid (default: open sea)."""
    x0, z0, x1, z1 = rect
    size = (x1 - x0) / cells
    px, pz = np.meshgrid(x0 + (np.arange(cells) + .5) * size, z0 + (np.arange(cells) + .5) * size)
    # A narrow gut does not carry a long wave: use the mean depth over a few boat lengths.
    smooth = depth.like(nd.gaussian_filter(np.clip(depth.data, 0, 12), 25 / depth.cell))
    gx0, gz0, gx1, gz1 = depth.rect
    energy, total = np.zeros_like(px), 0.0
    for off in np.arange(-84, 84.1, 6):
        weight = np.exp(-.5 * (off / spread) ** 2)
        a = np.radians(came_from + off)
        dx, dz = np.sin(a), -np.cos(a)
        low = np.full_like(px, 1e3)
        for s in np.arange(step, reach, step):
            x, z = px + s * dx, pz + s * dz
            d = smooth.sample(x, z)
            away = (x < gx0) | (x > gx1) | (z < gz0) | (z > gz1)
            if away.any():
                d = np.where(away, outside(x, z) if outside else 1e3, d)
            low = np.minimum(low, d)
            if s > 3000 and away.all():
                break
        energy += weight * np.minimum(1, BREAKER * low / height) ** 2
        total += weight
    share = np.sqrt(energy / total)
    return R.Grid(x0, z0, size, np.clip(nd.gaussian_filter(share, 1.1), floor, 1).astype(np.float32))
