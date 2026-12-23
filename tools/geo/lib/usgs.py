"""Lidar of the USGS 3D Elevation Program as point tiles (public domain).

The bucket keeps every survey in web mercator. This wrapper takes and returns
coordinates in the projected grid of a place, heights stay metres (NAVD88).
"""
import numpy as np
from pyproj import Transformer
from lib.points import Ept, NOISE

BUCKET = 'https://s3-us-west-2.amazonaws.com/usgs-lidar-public/'
HIGH_NOISE = 18


class Survey:
    def __init__(self, name, crs, cache):
        self.name, self.crs = name, crs
        self.cloud = Ept(BUCKET + name, cache)
        self.there = Transformer.from_crs(crs, 3857, always_xy=True)
        self.back = Transformer.from_crs(3857, crs, always_xy=True)

    def stretch(self, box):
        """Web mercator units per metre on the ground, about 1.13 in Florida."""
        west, south, east, north = box
        x, _ = self.there.transform([west, east], [(south + north) / 2] * 2)
        return (x[1] - x[0]) / (east - west)

    def fetch(self, box, spacing, classes=None, workers=16):
        west, south, east, north = box
        x, y = self.there.transform([west, east, west, east], [south, south, north, north])
        p = self.cloud.fetch((min(x), min(y), max(x), max(y)), spacing * self.stretch(box), classes, workers)
        p['x'], p['y'] = self.back.transform(p['x'], p['y'])
        keep = (p['x'] >= west) & (p['x'] < east) & (p['y'] >= south) & (p['y'] < north)
        keep &= (p['classification'] != HIGH_NOISE) & (p['classification'] != NOISE)
        return {k: v[keep] for k, v in p.items()}


def grid_max(x, y, z, box, cell):
    """Highest point per cell, row 0 in the north, NaN where nothing was hit."""
    west, south, east, north = box
    w, h = round((east - west) / cell), round((north - south) / cell)
    c, r = ((x - west) / cell).astype(int), ((north - y) / cell).astype(int)
    ok = (c >= 0) & (c < w) & (r >= 0) & (r < h)
    out = np.full(w * h, -np.inf, np.float32)
    np.maximum.at(out, r[ok] * w + c[ok], z[ok])
    out[out == -np.inf] = np.nan
    return out.reshape(h, w)
