"""What the two fresh water places share: masters from lidar and photos, trunks as obstacles, gates on a line."""
import json, pathlib
import numpy as np
from scipy import ndimage as nd
from scipy.spatial import cKDTree
from . import chart as C, crowns, plants as P, raster as R
from .usgs import grid_max

KIT = pathlib.Path(__file__).resolve().parents[3] / 'assets' / 'plants' / 'plants.json'


def canopy(file, frame, rect, cell, level):
    """Highest return above the water level, from the saved points of a lidar survey."""
    p = np.load(file)
    keep = (p['z'] > level - 2) & (p['z'] < level + 40)
    top = grid_max(p['x'][keep], p['y'][keep], p['z'][keep], frame.box(*rect), cell)
    return R.Grid(rect[0], rect[1], cell, np.maximum(0, crowns.close_gaps(top) - level))


def despeckle(mask, cells):
    """Drop islands and holes smaller than a number of cells."""
    for value in (True, False):
        label, n = nd.label(mask == value)
        small = np.flatnonzero(np.bincount(label.ravel(), minlength=n + 1) < cells)
        mask = np.where(np.isin(label, small[small > 0]), not value, mask)
    return mask


def noise(shape, cell, size, seed, octaves=4, gain=.5):
    """Smooth random field with zero mean and about unit range, features of `size` metres."""
    rng, out, total = np.random.default_rng(seed), np.zeros(shape, np.float32), 0
    for o in range(octaves):
        step = max(1., size / 2 ** o / cell)
        coarse = rng.standard_normal((int(shape[0] / step) + 4, int(shape[1] / step) + 4)).astype(np.float32)
        r, c = np.arange(shape[0]) / step + 1, np.arange(shape[1]) / step + 1
        out += gain ** o * nd.map_coordinates(coarse, np.meshgrid(r, c, indexing='ij'), order=2, mode='nearest')
        total += gain ** (2 * o)
    return out / (1.6 * np.sqrt(total))


class Line:
    """The racing line, sampled every metre."""

    def __init__(self, points):
        self.at = C.line_through(points, 1.0)
        self.xz = np.stack([self.at['x'], self.at['z']], 1)
        self.tree = cKDTree(self.xz)

    def distance(self, x, z):
        return self.tree.query(np.stack([np.ravel(x), np.ravel(z)], 1))[0].reshape(np.shape(x))

    def grid(self, like):
        """Distance to the line for every cell of a grid."""
        x, z = like.centres()
        return like.like(self.distance(*np.meshgrid(x, z)).astype(np.float32))

    def gate(self, x, z, half):
        k = self.tree.query((x, z))[1]
        return [round(float(self.xz[k, 0]), 2), round(float(self.xz[k, 1]), 2), float(self.at['heading'][k]), half]


def kit():
    return json.loads(KIT.read_text(encoding='utf-8'))['species'] if KIT.exists() else {}


def trunk(height, species='bald_cypress'):
    """Radius of a trunk at the waterline. The kit knows its own stems, the formula is the mean of the old cypresses."""
    v = [v for v in kit().get(species, {}).get('variants', ()) if v.get('trunk')]
    ratio = np.mean([a['trunk'] / a['height'] for a in v]) if v else .055
    return ratio * np.asarray(height)


def solids(plants, line, reach, species=('bald_cypress', 'cypress_stump', 'cypress_snag')):
    """Stems near the course that a boat can hit: x, z, radius. A little thinner than the wood, for fairness."""
    x, z, h = plants['x'], plants['z'], plants['height']
    near = np.isin(plants['species'], species)
    near[near] = line.distance(x[near], z[near]) < reach
    out = []
    for i in np.flatnonzero(near):
        out.append([round(float(x[i]), 2), round(float(z[i]), 2), round(float(.92 * trunk(h[i], plants['species'][i])), 2)])
    return out


def known(plants):
    """Drop the plants whose species the kit does not have yet."""
    have = kit()
    keep = np.isin(plants['species'], list(have))
    gone = sorted(set(plants['species'][~keep]))
    if gone:
        print('  not in the plants kit yet:', ', '.join(f'{n} ({int((plants["species"] == n).sum())})' for n in gone), flush=True)
    return {k: v[keep] for k, v in plants.items()}


def scatter(mask, per_m2, rng, spacing=0.0):
    """Random points in the cells of a Grid of probabilities (or booleans)."""
    share = np.clip(mask.data.astype(np.float32) * per_m2 * mask.cell ** 2, 0, 1)
    r, c = np.nonzero(rng.random(share.shape, np.float32) < share)
    x = mask.x + (c + rng.random(len(c))) * mask.cell
    z = mask.z + (r + rng.random(len(r))) * mask.cell
    if spacing and len(x):
        keep, tree = np.ones(len(x), bool), cKDTree(np.stack([x, z], 1))
        for i, j in tree.query_pairs(spacing):
            if keep[i] and keep[j]:
                keep[j] = False
        x, z = x[keep], z[keep]
    return x, z


def apart(x, z, others, reach):
    """True where a point stays clear of the points of another set."""
    return np.isinf(cKDTree(others).query(np.stack([x, z], 1), distance_upper_bound=reach)[0]) if len(x) and len(others) else np.ones(len(x), bool)


__all__ = ['canopy', 'despeckle', 'noise', 'Line', 'trunk', 'solids', 'known', 'scatter', 'apart', 'P', 'R', 'C']
