"""Heights of Lake Como: 5 m laser terrain of Regione Lombardia, Copernicus GLO-30 beyond it, the surveyed shoreline between."""
import json
import numpy as np
import rasterio
import shapely
from rasterio.enums import Resampling
from rasterio.features import rasterize
from rasterio.transform import Affine
from scipy import ndimage as nd
from scipy.spatial import cKDTree
from lib import raster as R
from .survey import E0, LAKE, N0

FRAME = R.Frame('EPSG:32632', (E0, N0))
FAR = (-52000.0, -60000.0, 48000.0, 40000.0)          # what the 30 m model has to cover
REACH = 90.0                                          # how far from the shore the shoreline shapes the ground


def _fine(raw):
    with rasterio.open(raw / 'dtm5_rl_2015_24x20km.tif') as src:
        z, at = src.read(1), src.transform
    z = np.where(z < -1000, np.nan, z - LAKE)
    # The first rows of the service are empty and one corner has holes: the far model takes over there.
    return R.Grid(at.c - E0, N0 - at.f, at.a, z.astype(np.float32))


def _far(raw):
    tiles = sorted(raw.glob('Copernicus_DSM_COG_10_*_DEM.tif'))
    out = R.empty(FAR, 40.0, fill=np.nan)
    for file in tiles:
        part = R.read(file, FRAME, FAR, 40.0, how=Resampling.bilinear).data
        out.data = np.where(np.isnan(out.data), part, np.fmax(out.data, part))
    return out.like(np.nan_to_num(out.data - LAKE, nan=0).astype(np.float32))


class Terrain:
    frame = FRAME

    def __init__(self, raw, work, survey):
        store = work / 'terrain.npz'
        if not store.exists():
            fine, far = _fine(raw), _far(raw)
            np.savez(store, fine=fine.data, fine_at=(fine.x, fine.z, fine.cell), far=far.data, far_at=(far.x, far.z, far.cell))
        d = np.load(store)
        self.fine, self.far = (R.Grid(*map(float, d[k + '_at']), d[k]) for k in ('fine', 'far'))
        self.lake = survey.lake
        shore = json.loads((raw.parent / 'processed' / 'como_shoreline.json').read_text())
        points, hard = [], []
        for line in shore['lines']:
            p = np.reshape(line['xz'], (-1, 2))
            points.append(p)
            hard.append(np.array([c in 'qwh' for c in line['kind']][:len(p)]))
        self.shore, self.hard = cKDTree(np.vstack(points)), np.concatenate(hard).astype(np.float32)

    def bare(self, rect, cell):
        """Ground without the shoreline: spline between the 5 m samples, 30 m model outside with a soft seam."""
        out = R.empty(rect, cell)
        x, z = out.centres()
        fine = self.fine
        a, b, c, d = fine.rect
        rim = np.minimum(np.minimum(x - a, c - x)[None], np.minimum(z - b, d - z)[:, None])
        near = R.smoothstep(rim, 40, 400)
        if (near > 0).any():
            pad = max(20.0, 2 * cell)
            w = fine.window(rect[0] - pad, rect[1] - pad, rect[2] + pad, rect[3] + pad)
            hole = ~np.isfinite(w.data)
            data = np.where(hole, 0, w.data)
            if cell > fine.cell:
                data = nd.gaussian_filter(data, .45 * cell / fine.cell)
            gx, gz = np.meshgrid(x, z)
            value = w.like(data).sample(gx, gz, order=3 if cell < 2 * fine.cell else 1)
            if hole.any():
                near = near * (w.like(nd.binary_dilation(hole, iterations=2).astype(np.float32)).sample(gx, gz) < .01)
        if (near < 1).any():
            w = self.far
            data = w.data if cell <= w.cell else None
            gx, gz = np.meshgrid(x, z)
            if data is None:
                k = w.window(rect[0] - 4 * cell, rect[1] - 4 * cell, rect[2] + 4 * cell, rect[3] + 4 * cell)
                w, data = k, nd.gaussian_filter(k.data, .45 * cell / k.cell)
            beyond = w.like(data).sample(gx, gz)
            out.data = beyond if not (near > 0).any() else near * value + (1 - near) * beyond
        else:
            out.data = value
        return out.like(out.data.astype(np.float32))

    def offshore(self, rect, cell):
        """Metres from the shoreline, positive on the water, exact within REACH."""
        x0, z0, x1, z1 = rect
        pad = REACH + 4 * cell
        fine = min(cell, 4.0) if cell > 1 else cell
        k = max(1, round(cell / fine))
        fine = cell / k
        n = int(np.ceil(pad / cell)) * k
        shape = round((z1 - z0) / fine) + 2 * n, round((x1 - x0) / fine) + 2 * n
        window = shapely.box(x0 - n * fine, z0 - n * fine, x1 + n * fine, z1 + n * fine)
        if not self.lake.intersects(window):
            return R.empty(rect, cell, fill=-1e3)
        if shapely.contains(self.lake, window):
            return R.empty(rect, cell, fill=1e3)
        wet = rasterize([(shapely.clip_by_rect(self.lake, *window.bounds), 1)], out=np.zeros(shape, np.uint8),
                        transform=Affine(fine, 0, x0 - n * fine, 0, fine, z0 - n * fine)).astype(bool)
        d = (nd.distance_transform_edt(wet) - nd.distance_transform_edt(~wet) + np.where(wet, -.5, .5)) * fine
        d = d[n:shape[0] - n, n:shape[1] - n]
        return R.Grid(x0, z0, cell, (R.shrink(d, k) if k > 1 else d).astype(np.float32))

    def walls(self, grid, near):
        """1 where the shore is a quay, a wall or a house, 0 at a natural bank, soft between them."""
        out = np.zeros(grid.shape, np.float32)
        x, z = grid.centres()
        r, c = np.nonzero(near)
        if len(r):
            d, i = self.shore.query(np.stack([x[c], z[r]], 1), k=4, workers=2)
            w = 1 / (d + 3) ** 2
            out[r, c] = (w * self.hard[i]).sum(1) / w.sum(1)
        return R.smoothstep(out, .3, .7)

    def heights(self, rect, cell, deepest=9.0):
        ground = self.bare(rect, cell)
        s = self.offshore(rect, cell).data
        if (s < -REACH).all():
            return ground
        near = np.abs(s) < REACH
        hard = self.walls(ground, near) if near.any() and cell < 12 else np.zeros(s.shape, np.float32)
        # Land: a quay stands 1.1 m above the lake and ends 0.7 m behind its face (the wall itself is a model),
        # a bank rises gently from the water.
        t = np.maximum(0, -s)
        quay = 1.15 * R.smoothstep(t, .2, .7 + .5 * cell)
        bank = np.minimum(.16 * t, 1.2 + .02 * t)
        land = np.maximum(ground.data, hard * quay + (1 - hard) * bank)
        land = np.where(t < REACH, land, ground.data)
        # Water: a narrow shelf, then the flank of a glacier valley.
        w = np.maximum(0, s)
        deep_wall = 1.5 + .22 * np.minimum(w, 7) + .5 * np.maximum(0, w - 7)
        deep_bank = .15 * np.minimum(w, 7) + .42 * np.maximum(0, w - 7)
        water = -np.minimum(hard * deep_wall * R.smoothstep(w, 0, .4 + .5 * cell) + (1 - hard) * deep_bank, deepest)
        return ground.like(np.where(s > 0, water, land).astype(np.float32))
