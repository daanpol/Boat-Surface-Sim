"""The race table src/world/<id>-chart.js: course, start pose, depth classes, marks and names."""
import json
import numpy as np
from scipy.interpolate import splev, splprep

# Upper limits of the depth classes in metres. Class 0 is dry land. Keep in step with src/world/chart.js.
LIMITS = [0, .5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 15, 25]


def line_through(points, step=60, closed=True):
    """A smooth racing line through control points: x, z, heading, turn radius and distance of every sample."""
    p = np.asarray(points, float)
    if closed:
        p = np.vstack([p, p[:1]])
    tck, _ = splprep(p.T, s=0, per=closed, k=3)
    fine = np.linspace(0, 1, 20001)
    x, z = splev(fine, tck)
    s = np.concatenate([[0], np.cumsum(np.hypot(np.diff(x), np.diff(z)))])
    count = int(round(s[-1] / step))
    at = np.interp(np.linspace(0, s[-1], count + 1)[:-1 if closed else None], s, fine)
    x, z = splev(at, tck)
    dx, dz = splev(at, tck, der=1)
    ax, az = splev(at, tck, der=2)
    radius = np.hypot(dx, dz) ** 3 / np.maximum(1e-9, np.abs(np.asarray(dx) * az - np.asarray(dz) * ax))
    return {'x': np.asarray(x), 'z': np.asarray(z), 'heading': np.arctan2(dx, -np.asarray(dz)) % (2 * np.pi),
            'radius': radius, 'length': s[-1]}


def classes(heights):
    """Class index of every cell from heights in metres (negative under water)."""
    return np.where(heights >= 0, 0, 1 + np.searchsorted(LIMITS[1:], -np.asarray(heights), side='right')).astype(np.uint8)


def run_length(index):
    """Runs over the row major cells: a letter for the class, then the length when it is not 1."""
    flat = index.ravel()
    cuts = np.flatnonzero(np.diff(flat)) + 1
    starts = np.concatenate([[0], cuts])
    lengths = np.diff(np.concatenate([starts, [flat.size]]))
    return ''.join(chr(97 + flat[a]) + (str(n) if n > 1 else '') for a, n in zip(starts, lengths))


def write(file, place):
    chart = place.chart()
    grid = chart.pop('heights')                # a Grid of metres
    rows, cols = grid.shape
    table = {'id': place.ID, 'origin': list(place.FRAME.origin), 'crs': place.FRAME.crs, **chart,
             'grid': {'x': grid.x, 'z': grid.z, 'cell': grid.cell, 'cols': cols, 'rows': rows}}
    rounded = json.loads(json.dumps(table), parse_float=lambda v: round(float(v), 4))
    body = ',\n  '.join(f'{k}:{json.dumps(v, separators=(",", ":"))}' for k, v in rounded.items())
    text = (f'// {place.TITLE}. Written by tools/geo/build.py {place.ID} --only chart. Do not edit.\n'
            f'// Read with openChart() of chart.js. Fields: see tools/geo/README.md.\n'
            f"export default {{\n  {body},\n  depth:'{run_length(classes(grid.data))}'\n}};\n")
    with open(file, 'w', encoding='utf-8', newline='\n') as f:
        f.write(text)
