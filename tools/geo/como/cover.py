"""Ground colour of Lake Como. No free photo of the lake is finer than 10 m, so the colour is composed: the surveyed land use gives
the borders, Sentinel-2 the hue of every wood and meadow, measured albedos the level. The shader adds structure below 2 m."""
import concurrent.futures as cf
import cv2
import numpy as np
import shapely
from rasterio.features import rasterize
from rasterio.transform import Affine
from scipy import ndimage as nd
from scipy.spatial import cKDTree
from lib import raster as R
from .survey import CLASSES

K = {name: i + 1 for i, name in enumerate(CLASSES)}
# Linear albedo of the bare surface, no trees, no houses.
ALBEDO = {'wood': (.060, .050, .030), 'scrub': (.074, .084, .040), 'pasture': (.100, .104, .048), 'meadow': (.062, .092, .030),
          'garden': (.057, .086, .028), 'orchard': (.085, .090, .045), 'olive': (.095, .095, .052), 'works': (.22, .20, .17),
          'rock': (.265, .255, .235), 'beach': (.260, .248, .222), 'yard': (.190, .176, .150), 'track': (.215, .195, .160),
          'paving': (.225, .212, .195), 'road': (.088, .088, .090), 'rail': (.140, .130, .118), 'building': (.180, .170, .152),
          'pool': (.050, .270, .330)}
WALL = (.235, .215, .185)
LAKE_BED = (.115, .118, .072)
# Crowns seen from above as the plants kit draws them, so that the relief forest meets the single trees in one colour.
CROWNS = {'chestnut': (.080, .130, .031), 'oak': (.064, .101, .028), 'beech': (.074, .125, .031), 'fir': (.040, .068, .032)}
PAVED = {'paving', 'road', 'rail', 'building', 'yard', 'works', 'pool'}
LOOSE = {'beach', 'track'}
LIFT = 11.0              # height of the closed forest above the soil
SINGLE = (430.0, 560.0)  # up to here from the cruise every tree is a plant of its own


def noise(x, z, size, seed=0):
    """Smooth value noise 0..1 in world metres, the same in every tile."""
    u, v = np.asarray(x) / size, np.asarray(z) / size
    i, j = np.floor(u).astype(np.int64), np.floor(v).astype(np.int64)
    a, b = u - i, v - j
    a, b = a * a * (3 - 2 * a), b * b * (3 - 2 * b)

    def h(p, q):
        n = (p * 374761393 + q * 668265263 + seed * 1442695041) & 0xffffffff
        n = ((n ^ (n >> 13)) * 1274126177) & 0xffffffff
        return ((n ^ (n >> 16)) & 0xffff) / 65535.0
    return ((1 - a) * h(i, j) + a * h(i + 1, j)) * (1 - b) + ((1 - a) * h(i, j + 1) + a * h(i + 1, j + 1)) * b


class Paint:
    def __init__(self, raw, work, survey, terrain, line):
        self.survey, self.terrain = survey, terrain
        frame = terrain.frame
        store = work / 'sentinel.npz'
        if not store.exists():
            near = R.read(raw / 's2_median_summer_10m.tif', frame, (-13700., -10750., 10300., 9250.), 10., (1, 2, 3, 4), nodata=0)
            wide = R.read(raw / 's2_median_summer_80m_wide.tif', frame, (-52000., -60000., 48000., 40000.), 80., (1, 2, 3, 4), nodata=0)
            np.savez(store, near=near.data / 1e4, wide=wide.data / 1e4)
        d = np.load(store)
        fill = lambda a: R.fill_nearest(a, np.isfinite(a).all(-1))
        self.near, self.wide = R.Grid(-13700., -10750., 10., fill(d['near'])), R.Grid(-52000., -60000., 80., fill(d['wide']))
        self.line = cKDTree(line)
        walls = [g.buffer(.55) for g, _ in survey.things['wall']] + [shapely.force_2d(g).buffer(.3) for g, _ in survey.things.get('divide_wall', [])]
        self.walls = shapely.STRtree(walls)
        self.woods(work)
        self.crowns = np.array([(g.x, g.y) for g, _ in survey.things['tree']])

    def sentinel(self, rect, cell):
        """Reflectance R, G, B, NIR with the last veil of air taken off."""
        out = R.empty(rect, cell, np.float32, 4)
        x, z = out.centres()
        gx, gz = np.meshgrid(x, z)
        a, b, c, d = self.near.rect
        inner = R.smoothstep(np.minimum(np.minimum(x - a, c - x)[None], np.minimum(z - b, d - z)[:, None]), 0, 600)[..., None]
        if (inner > 0).any():
            w = self.near.window(rect[0] - 60, rect[1] - 60, rect[2] + 60, rect[3] + 60)
            data = R.blur(w.data, .45 * cell / 10) if cell > 10 else w.data
            out.data = w.like(data).sample(gx, gz, order=1 if cell > 6 else 2)
        if (inner < 1).any():
            out.data = out.data * inner + (1 - inner) * self.wide.sample(gx, gz)
        return out.like(np.maximum(out.data - np.array([.003, .004, .009, .0]), .002).astype(np.float32))

    def far_from_course(self, rect, cell):
        """Metres to the cruise line, on a coarse lattice."""
        step = max(16., cell)
        coarse = R.empty((rect[0] - step, rect[1] - step, rect[2] + step, rect[3] + step), step)
        x, z = coarse.centres()
        d = self.line.query(np.stack(np.meshgrid(x, z), -1))[0].astype(np.float32)
        out = R.empty(rect, cell)
        x, z = out.centres()
        return coarse.like(d).sample(*np.meshgrid(x, z))

    def slope(self, rect, cell):
        c = max(cell, 5.)
        pad = 3 * c
        g = self.terrain.bare((rect[0] - pad, rect[1] - pad, rect[2] + pad, rect[3] + pad), c) if cell >= 5 else None
        if g is None:
            x0, z0 = np.floor((rect[0] - pad) / 5) * 5, np.floor((rect[1] - pad) / 5) * 5
            x1, z1 = np.ceil((rect[2] + pad) / 5) * 5, np.ceil((rect[3] + pad) / 5) * 5
            g = self.terrain.bare((x0, z0, x1, z1), 5.)
        gz, gx = np.gradient(g.data, g.cell)
        out = R.empty(rect, cell)
        x, z = out.centres()
        mesh = np.meshgrid(x, z)
        return g.like(np.hypot(gx, gz).astype(np.float32)).sample(*mesh), g.sample(*mesh)

    def ground(self, rect, cell):
        """Albedo and cover of a rectangle. Coarse cells are means of finer ones."""
        k = 1 if cell <= 4 else max(1, round(cell / 4)) if cell < 9 else 2
        colour, cover = self._ground(rect, cell / k)
        if k > 1:
            colour, cover = R.shrink(colour, k), R.shrink(cover, k)
        at = R.empty(rect, cell)
        return at.like(colour.astype(np.float32)), at.like(cover.astype(np.float32))

    def _shares(self, grid):
        """What covers the ground: share of every class, of the woods, and the helpers that the colours need."""
        big, cell = grid.rect, grid.cell
        x, z = np.meshgrid(*grid.centres())
        x, z = x.astype(np.float32), z.astype(np.float32)
        s2 = self.sentinel(big, cell).data
        ndvi = (s2[..., 3] - s2[..., 0]) / (s2[..., 3] + s2[..., 0])
        kind = self.survey.classes(big, cell) if cell < 9 else np.zeros(grid.shape, np.uint8)
        # Where nobody surveyed the land use, the satellite decides.
        guess = np.where(ndvi > .66, np.where((s2[..., 1] < .056) & (ndvi > .74), K['wood'], K['meadow']), np.where(ndvi > .42, K['scrub'], np.where(s2[..., :3].mean(-1) > .10, K['yard'], K['rock'])))
        kind = np.where(kind == 0, guess, kind)
        # Parks that are closed woodland in the picture are drawn as wood.
        kind = np.where((kind == K['garden']) & (ndvi > .78) & (s2[..., 1] < .055), K['wood'], kind).astype(np.uint8)
        slope, high = self.slope(big, cell)
        natural = np.isin(kind, [K[n] for n in ('wood', 'scrub', 'pasture', 'meadow', 'rock')])
        # Limestone comes out where the slope is too steep for soil: broken bands and patches with bushes on every ledge.
        broad = noise(x + .4 * high, z + .7 * high, 120, 3)
        ledge = .5 * noise(x + .3 * high, z + 1.1 * high, 38, 5) + .3 * noise(x, z + 2 * high, 13, 4) + .2 * noise(x, z + 1.7 * high, 5, 6)
        steep = R.smoothstep(slope + .9 * (ledge - .5) + .7 * (broad - .5), 1.45, 1.75)
        mapped = (kind == K['rock']) * R.smoothstep(ledge + .45 * (broad - .5) + .35 * (slope - 1.1), .46, .62)
        bare = np.where(natural, np.maximum(steep, mapped), 0).astype(np.float32)
        weights = np.zeros(grid.shape + (len(CLASSES) + 1,), np.float32)
        for i in np.unique(kind):
            weights[..., i] = cv2.GaussianBlur((kind == i).astype(np.float32), (0, 0), .7)
        weights *= (1 - bare)[..., None]
        weights[..., K['rock']] += bare
        weights /= np.maximum(weights.sum(-1, keepdims=True), 1e-6)
        trees = weights[..., K['wood']] * (1 - .85 * R.smoothstep(slope, 1.05, 1.5))
        return x, z, s2, slope, high, weights, trees

    def _ground(self, rect, cell):
        m = 4
        big = tuple(v + s * m * cell for v, s in zip(rect, (-1, -1, 1, 1)))
        grid = R.empty(big, cell)
        x, z, s2, slope, high, weights, trees = self._shares(grid)
        w = lambda name: weights[..., K[name]]
        base = np.zeros((len(CLASSES) + 1, 3), np.float32)
        for name, v in ALBEDO.items():
            base[K[name]] = v
        # Hue and brightness of the meadows and woods from the satellite, relative to the usual value of their kind.
        tone = np.clip(s2[..., :3] / np.array([.0262, .0420, .0165], np.float32), .5, 2.2)
        grass = np.clip(s2[..., :3] / np.array([.0455, .0620, .0285], np.float32), .55, 1.9)
        fields = w('meadow') + w('pasture') + w('scrub') + .5 * w('garden') + w('orchard') + w('olive')
        rgb = weights @ base
        rgb *= 1 + (fields[..., None] * (grass ** .7 - 1))
        patch = noise(x, z, 23, 7) * .5 + noise(x, z, 6, 8) * .5
        rgb *= (1 + (.34 * (patch - .5)) * (fields + w('garden')))[..., None]
        # Strata: pale and grey bands, rust and black water marks.
        band = noise(x * .02, high * 1.0 + .16 * x + .1 * z, 7, 11) * .6 + noise(x * .1, high + .1 * x, 2.6, 12) * .4
        stain = noise(x, z, 17, 13)
        rock = np.array(ALBEDO['rock']) * (.62 + .62 * band)[..., None] * np.where((stain > .66)[..., None], np.array([1.02, .90, .74]), 1.0)
        rgb += w('rock')[..., None] * (rock - np.array(ALBEDO['rock']))
        # Where a mapped cliff is not bare it carries bushes, not litter.
        bush = w('wood') * R.smoothstep(slope, 1.05, 1.5) * .85
        rgb += bush[..., None] * (np.array([.050, .072, .024]) * (.7 + .6 * patch)[..., None] - rgb)

        # Dry stone walls of the terraces: narrow from above, but the whole face of a step from the lake.
        window = shapely.box(*big)
        near = self.walls.query(window) if cell < 5 else ()
        wall = np.zeros(grid.shape, np.float32)
        if len(near):
            at = Affine(cell / 2, 0, big[0], 0, cell / 2, big[1])
            wall = R.shrink(rasterize([(self.walls.geometries[i], 1) for i in near], out=np.zeros((2 * grid.shape[0], 2 * grid.shape[1]), np.uint8), transform=at).astype(np.float32), 2)
            wall *= 1 - np.clip(w('building') + w('road'), 0, 1)
            rgb += wall[..., None] * (np.array(WALL) * (.8 + .4 * patch)[..., None] - rgb)

        # Forest: single plants near the course stand on leaf litter, the relief forest behind them is seen from above.
        beyond = R.smoothstep(self.far_from_course(big, cell), *SINGLE)
        canopy = trees * beyond
        # Oak and chestnut below, beech from 700 m above the lake, firs where the near infrared is dark.
        up = R.smoothstep(high + 260 * (noise(x, z, 420, 21) - .5), 620, 900)[..., None]
        nut = R.smoothstep(noise(x, z, 260, 22) * .7 + noise(x, z, 60, 23) * .3, .38, .62)[..., None]
        crown = (1 - up) * (nut * np.array(CROWNS['chestnut']) + (1 - nut) * np.array(CROWNS['oak'])) + up * np.array(CROWNS['beech'])
        fir = R.smoothstep(.30 - s2[..., 3], -.02, .06)[..., None]
        crown = crown * (1 - fir) + fir * np.array(CROWNS['fir'])
        crown = crown * (tone / tone.mean(-1, keepdims=True)) ** .55 * np.clip(tone.mean(-1, keepdims=True), .6, 1.55) ** .8
        rgb += canopy[..., None] * (crown - rgb)
        # Trees that stand alone beyond the plants: a dark crown in the meadow.
        spots = self._crowns(big, cell)
        alone = spots * beyond * (1 - canopy)
        rgb += (alone * .92)[..., None] * (.45 * np.array(CROWNS['oak']) * (.8 + .5 * patch)[..., None] - rgb)

        off = self.terrain.offshore(big, cell).data
        wet = R.smoothstep(off, -.4, .6)
        rgb += wet[..., None] * (np.array(LAKE_BED) * (.7 + .6 * patch)[..., None] - rgb)
        # A dark line of wet stone and algae just above the water.
        rgb *= 1 - .45 * (R.smoothstep(off, -1.6, -.5) * (1 - wet))[..., None]

        cover = np.zeros(grid.shape + (4,), np.float32)
        cover[..., 0] = np.clip(trees * (1 - beyond) + spots * (1 - canopy) * .8, 0, 1)
        cover[..., 1] = np.clip(sum(w(n) for n in PAVED) + wall, 0, 1)
        cover[..., 2] = np.clip(sum(w(n) for n in LOOSE), 0, 1)
        cover[..., 3] = canopy
        cover *= (1 - wet)[..., None]
        keep = slice(m, -m), slice(m, -m)
        return np.clip(rgb, .004, .9)[keep], np.clip(cover, 0, 1)[keep]

    def _crowns(self, rect, cell):
        """Soft discs of the surveyed trees."""
        x0, z0, x1, z1 = rect
        out = np.zeros((round((z1 - z0) / cell), round((x1 - x0) / cell)), np.float32)
        if cell > 9:
            return out
        p = self.crowns[(self.crowns[:, 0] > x0) & (self.crowns[:, 0] < x1) & (self.crowns[:, 1] > z0) & (self.crowns[:, 1] < z1)]
        if len(p):
            np.add.at(out, (((p[:, 1] - z0) / cell).astype(int), ((p[:, 0] - x0) / cell).astype(int)), 1)
            r = 3.1
            sigma = max(.6, r / cell * .62)
            out = np.clip(nd.gaussian_filter(out, sigma) * 2 * np.pi * sigma ** 2 * 1.6, 0, 1.4)
            out = R.smoothstep(out, .25, .95)
        return out

    def woods(self, work):
        """Share of closed wood on 8 m cells for the whole 5 m terrain, kept in the work folder."""
        file = work / 'woods8.npy'
        x, z = -13696., -10744.
        if not file.exists():
            out = np.zeros((2496, 2992), np.float32)
            jobs = [(r, c) for r in range(0, out.shape[0], 416) for c in range(0, out.shape[1], 374)]

            def one(job):
                r, c = job
                g = R.empty((x + (c - 4) * 8, z + (r - 4) * 8, x + (c + 378) * 8, z + (r + 420) * 8), 8.)
                out[r:r + 416, c:c + 374] = self._shares(g)[-1][4:-4, 4:-4]
            with cf.ThreadPoolExecutor(6) as pool:
                list(pool.map(one, jobs))
            np.save(file, out)
        self.wood = R.Grid(x, z, 8., np.load(file))
        self.wood.data = cv2.GaussianBlur(self.wood.data, (0, 0), .8)

    def lift(self, rect, cell):
        """Height of the relief forest above the soil. The far terrain model already contains its trees."""
        x, z = np.meshgrid(*R.empty(rect, cell).centres())
        a, b, c, d = self.wood.rect
        rim = np.minimum(np.minimum(x - a, c - x), np.minimum(z - b, d - z))
        if rim.max() < 0:
            return np.zeros(x.shape, np.float32)
        beyond = R.smoothstep(self.far_from_course(rect, cell), *SINGLE)
        if beyond.max() <= 0:
            return beyond
        g = self.wood if cell <= 12 else self.wood.like(cv2.GaussianBlur(self.wood.data, (0, 0), .4 * cell / 8))
        return LIFT * g.sample(x, z) * beyond * R.smoothstep(rim, 40, 400)
