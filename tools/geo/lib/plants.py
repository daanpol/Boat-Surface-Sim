"""Plant lists: tree tops from a canopy model, filling of woods, hedges, and the writer of trees.bin."""
import numpy as np
from . import pack

CELL = 128.0
RECORD = np.dtype([('x', '<u2'), ('z', '<u2'), ('y', '<i2'), ('height', '<u2'),
                   ('yaw', 'u1'), ('tint', 'u1'), ('species', 'u1'), ('spare', 'u1')])


def columns(x, z, height, species, rng, yaw=None, tint=None):
    """One group of plants as columns. species is a name or an array of names."""
    n = len(x)
    return {'x': np.asarray(x, float), 'z': np.asarray(z, float), 'height': np.broadcast_to(height, n).astype(float),
            'yaw': rng.random(n) * 2 * np.pi if yaw is None else np.broadcast_to(yaw, n).astype(float),
            'tint': rng.random(n) if tint is None else np.asarray(tint, float),
            'species': np.broadcast_to(np.asarray(species, dtype='U24'), n)}


def join(groups):
    return {k: np.concatenate([g[k] for g in groups]) for k in ('x', 'z', 'height', 'yaw', 'tint', 'species')}


def pack_woods(woods):
    """woods: {grid: Grid of kind + 1 (0 = open), height: metres, cover: 0..1, kinds: [{name, spacing}]} on the same cells."""
    grid = woods['grid']
    rows, cols = grid.shape
    planes = np.concatenate([np.asarray(a, np.uint8).ravel() for a in (
        grid.data, np.clip(woods['height'] * 4 + .5, 0, 255) * (grid.data > 0), np.clip(woods['cover'] * 255 + .5, 0, 255) * (grid.data > 0))])
    return planes, {'x': grid.x, 'z': grid.z, 'cell': grid.cell, 'cols': cols, 'rows': rows, 'kinds': woods['kinds']}


def write(file, plants, surface, y_step=1, woods=None, seed=7):
    """surface.sample(x, z) gives the ground, plants off the tiles are dropped. y_step: centimetres per unit of y.
    woods: closed woods as a raster, see pack_woods."""
    rng = np.random.default_rng(seed)
    y = surface.sample(plants['x'], plants['z'])
    plants = {k: v[np.isfinite(y)] for k, v in plants.items()}
    y = y[np.isfinite(y)]
    x, z = plants['x'], plants['z']
    names, kind = np.unique(plants['species'], return_inverse=True)
    cx, cz = np.floor(x / CELL).astype(int), np.floor(z / CELL).astype(int)
    order = np.lexsort((rng.random(len(x)), kind, cx, cz))
    out = np.zeros(len(x), RECORD)
    out['x'] = np.round((x / CELL - cx) * 65535)
    out['z'] = np.round((z / CELL - cz) * 65535)
    out['height'] = np.clip(np.round(plants['height'] * 100), 10, 65535)
    out['yaw'] = np.floor(plants['yaw'] / (2 * np.pi) * 256).astype(int) & 255
    out['tint'] = np.clip(plants['tint'] * 255 + .5, 0, 255)
    out['species'] = kind
    out['y'] = np.round(y * 100 / y_step)
    out = out[order]
    cx, cz = cx[order], cz[order]
    first = np.flatnonzero(np.concatenate([[True], (np.diff(cx) != 0) | (np.diff(cz) != 0)])) if len(x) else np.zeros(0, int)
    cells = []
    for a, b in zip(first, np.concatenate([first[1:], [len(x)]])):
        cells.append([cx[a] * CELL, cz[a] * CELL, int(a), int(b - a)])
    # Column order compresses better than records.
    planes = np.concatenate([np.frombuffer(out[k].tobytes(), np.uint8) for k in RECORD.names[:-1]])
    sections, facts, text = {'trees': (planes, {'count': len(out)})}, {}, ''
    if woods:
        planes, facts['woods'] = pack_woods(woods)
        sections['woods'] = (planes, {})
        text = f', {int((woods["grid"].data > 0).sum() * woods["grid"].cell ** 2 / 1e4)} ha of woods'
    pack.write_pack(file, sections, species=[str(n) for n in names], cell=CELL, yStep=y_step, cells=cells, **facts)
    return f'{len(out)} plants, {len(names)} species, {len(cells)} cells{text}'


def scatter(rect, spacing, density, rng, jitter=.42):
    """Points on a shaken triangular grid. density(x, z) -> 0..1 decides which stay."""
    x0, z0, x1, z1 = rect
    rows = np.arange(z0, z1, spacing * .866)
    cols = np.arange(x0, x1 + spacing, spacing)
    x = cols[None] + (np.arange(len(rows)) % 2)[:, None] * spacing / 2
    z = np.broadcast_to(rows[:, None], x.shape)
    x = (x + rng.uniform(-jitter, jitter, x.shape) * spacing).ravel()
    z = (z + rng.uniform(-jitter, jitter, z.shape) * spacing).ravel()
    keep = (x >= x0) & (x < x1) & (z >= z0) & (z < z1)
    x, z = x[keep], z[keep]
    keep = rng.random(len(x)) < density(x, z)
    return x[keep], z[keep]


def along(line, spacing, rng, shake=.3):
    """Points along a polyline [[x, z], ...] for hedges and rows of palms."""
    p = np.asarray(line, float)
    s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])
    at = np.arange(spacing / 2, s[-1], spacing)
    at = at + rng.uniform(-shake, shake, len(at)) * spacing
    return np.interp(at, s, p[:, 0]), np.interp(at, s, p[:, 1])
