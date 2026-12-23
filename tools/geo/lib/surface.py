"""First return surface of a lidar survey on a grid: what the sun sees, tree tops and roofs.

Works tile by tile over an Ept source, so 100 million points need little memory. Every band is a
square grid in the local frame:
top    height of the highest first return in the cell, NaN where no pulse fell
many   share of pulses with more than one echo (leaves let the laser through, roofs do not)
shine  mean intensity of the pulses with one echo
"""
import concurrent.futures as cf, io
import laspy
import numpy as np
from pyproj import Transformer
from scipy import ndimage as nd
from . import raster as R

NOISE = (7, 18)


def first_returns(blob, box):
    """x y z, single echo flag and intensity of the first returns inside a box in the survey's grid."""
    las = laspy.read(io.BytesIO(blob))
    x, y = np.asarray(las.x), np.asarray(las.y)
    west, south, east, north = box
    keep = (np.asarray(las.return_number) == 1) & ~np.isin(np.asarray(las.classification), NOISE)
    keep &= (x >= west) & (x < east) & (y >= south) & (y < north)
    return x[keep], y[keep], np.asarray(las.z)[keep], np.asarray(las.number_of_returns)[keep] == 1, np.asarray(las.intensity)[keep]


def scan(ept, crs, frame, rect, cell, spacing, workers=12):
    """Grid the survey over a local rectangle. crs: the grid of the survey, spacing in its own metres."""
    there = Transformer.from_crs(frame.crs, crs, always_xy=True)
    back = Transformer.from_crs(crs, frame.crs, always_xy=True)
    west, south, east, north = frame.box(*rect)
    e, n = there.transform([west, east, west, east], [south, south, north, north])
    box = (min(e), min(n), max(e), max(n))
    grid = R.empty(rect, cell, np.float32, fill=-1e9)
    h, w = grid.shape
    top, pulses, single, shine = grid.data.ravel(), *(np.zeros(h * w, np.float32) for _ in range(3))

    def one(name):
        x, y, z, alone, light = first_returns(ept._get(f'ept-data/{name}.laz'), box)
        x, south_of = frame.local(*back.transform(x, y))
        c, r = np.floor((x - rect[0]) / cell).astype(int), np.floor((south_of - rect[1]) / cell).astype(int)
        ok = (c >= 0) & (c < w) & (r >= 0) & (r < h)
        return (r * w + c)[ok], z[ok].astype(np.float32), alone[ok], light[ok].astype(np.float32)

    names = ept.nodes(box, spacing)
    with cf.ThreadPoolExecutor(workers) as pool:
        for at, z, alone, light in pool.map(one, names):
            np.maximum.at(top, at, z)
            np.add.at(pulses, at, 1)
            np.add.at(single, at[alone], 1)
            np.add.at(shine, at[alone], light[alone])
    seen = pulses > 0
    return {'top': np.where(seen, top, np.nan).reshape(h, w), 'pulses': pulses.reshape(h, w),
            'many': np.where(seen, 1 - single / np.maximum(pulses, 1), 0).reshape(h, w),
            'shine': np.where(single > 0, shine / np.maximum(single, 1), 0).reshape(h, w)}, len(names)


def close_gaps(top, reach=3):
    """Fill cells without a pulse from their neighbours: the highest within one cell, then the nearest."""
    seen = np.isfinite(top)
    near = nd.maximum_filter(np.where(seen, top, -1e9), 3)
    out = np.where(seen, top, np.where(near > -1e8, near, np.nan))
    ok = np.isfinite(out)
    if ok.all():
        return out
    away, where = nd.distance_transform_edt(~ok, return_indices=True)
    return np.where(ok | (away <= reach), out[tuple(where)], np.nan)
