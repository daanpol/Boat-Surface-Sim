"""Lake Washington, Seattle: the two mile oval of the Seafair hydroplane race.

Inputs: geo/hydro/raw (USGS CoNED and 3DEP terrain, King County lidar 2021, NAIP 2017, Sentinel-2) and
geo/hydro/processed. How they were found and measured: design/geo-washington.md.
"""
import json
import numpy as np
from scipy import ndimage as nd
from lib import chart as C, plants as P, raster as R, tiles as T
from lib.layers import Layer, stack
from lib.sight import Sight

ID, TITLE = 'hydro', 'Lake Washington, Seattle'
# UTM 10N on NAD83, the grid of all sources. The origin is the middle of the start line.
FRAME = R.Frame('EPSG:26910', (554380.0, 5269417.0))
LAKE = 5.50                  # NAVD88 height of the lake in race week: 21.3 ft on the locks gauge less 3.25 ft
LEVEL = 'y = NAVD88 - 5.50 m, lake level in the first week of August'
GROUND = {'base': 'grass', 'cover': ['litter', 'asphalt', 'sand', 'mud'], 'steep': 'rock', 'shore': 'gravel'}
CREDITS = ['Terrain and lake bed: USGS CoNED Puget Sound, USGS 3DEP. Lidar: USGS 3DEP, King County 2021',
           'Aerial photography: USDA NAIP. Contains modified Copernicus Sentinel data 2019 and 2020',
           'Map data: OpenStreetMap contributors, ODbL']
# Race Sunday of 2026 by the clock of Seattle. north: bearing of the map's z axis (grid convergence), degrees.
EXTRA = {'water': {'color': 'washington', 'inshore': 'washington'},
         'sun': {'lat': 47.5757, 'lon': -122.2768, 'day': '2026-08-02', 'zone': -7, 'north': .54}}

# ---------------------------------------------------------------- the course
# H1 rule for two miles: straights of 3/4 mile, turns of 1/4 mile on five buoys. Place and direction fitted to
# 17 satellite passes in race weeks, 2.3 m rms. s runs along the axis towards the south turn, c to the log boom.
MILE = 1609.344
STRAIGHT, CHORD = .75 * MILE, MILE / 16
WIDTH = CHORD / np.tan(np.radians(18))          # between the inner buoy lines
AXIS = np.radians(151.695839)                   # grid heading of the front straight
CENTRE = np.array([180.94, -196.01])
ALONG = np.array([np.sin(AXIS), -np.cos(AXIS)])
ACROSS = np.array([ALONG[1], -ALONG[0]])        # to the left of the front straight, towards the log boom
START, FRONT_OUTER, BACK_OUTER = 86.85, 194.7, 135.0
LANES, LANE = 48.0, 15.0                        # half width of a gate, distance of the racing line from the buoys


def on(s, c):
    return CENTRE + s * ALONG + c * ACROSS


def turn(end):
    """The five buoys of the south (1) or north (-1) turn in racing order, with the direction to the outside."""
    a = np.radians([-90, -54, -18, 18, 54]) + np.radians(18)
    r, base = CHORD / 2 / np.sin(np.radians(18)), STRAIGHT / 2 - CHORD / 2 / np.sin(np.radians(18)) * np.sin(np.radians(18))
    return [(end * (base + r * np.cos(q)), end * r * np.sin(q), q) for q in a]


def racing_line():
    points = []
    for end in (1, -1):
        c, r, base = WIDTH / 2 + LANE, WIDTH / 2 + LANE + 11, STRAIGHT / 2 - 48
        points += [(end * s, -end * c) for s in (-440, -220, 0, 220, 440)]
        points += [(end * (base + r * np.cos(q)), end * r * np.sin(q)) for q in np.radians([-90, -60, -30, 0, 30, 60, 90])]
    return [tuple(on(*p)) for p in points]


LINE = racing_line()


def gates():
    """x, z, heading, half width: from the inner buoy outwards over the racing lanes."""
    out, half = [], LANES
    for end in (1, -1):
        for s, c, q in [(START if end == 1 else -200., -WIDTH / 2, None)] + [turn(end)[i] for i in (0, 2, 4)] + [(200., WIDTH / 2, None)] * (end == 1):
            if q is None:
                side = np.sign(c) if end == 1 else 1
                x, z = on(s, side * (WIDTH / 2 + half))
                heading = AXIS if side < 0 else AXIS + np.pi
            else:
                x, z = on(s + end * half * np.cos(q), c + end * half * np.sin(q))
                heading = AXIS - q - np.pi / 2 + (0 if end == 1 else np.pi)
            out.append([float(x), float(z), float(heading % (2 * np.pi)), half])
        if end == -1:
            x, z = on(-250., -(WIDTH / 2 + half))
            out.append([float(x), float(z), float(AXIS), half])
    return out


# ---------------------------------------------------------------- terrain
CORE, BOX = (-1440., -2103., 2720., 3177.), (-5260., -6143., 7020., 6097.)
MODELS = ['topobathy_core_1m.tif', 'topobathy_12km_5m.tif', 'dem_rainier_20m.tif', 'dem_mid_25m.tif', 'dem_cascades_50m.tif',
          'dem_olympics_75m.tif', 'dem_far_100m.tif']
BED = (-2172., -2472., 3972., 3672.)
RAINIER = (40200., 80300.)
WOODS = 8.0                  # from this cell size on, tiles stand too far away for single trees: the woods are in the heights
EYES = [(20, -30, 1.5), (560, 560, 1.5), (420, -300, 1.5), (-330, -1000, 1.5), (700, 300, 1.5), (-100, -500, 1.5),
        (300, -700, 35), (500, 600, 35), (-300, -900, 35)]
AT = {}


class Model(Layer):
    """Terrain. The national model draws lakes and the Sound as flat plates: sink them, the game has its own water."""

    def load(self):
        fresh = self.levels is None
        levels = super().load()
        if fresh and self.res >= 20:
            v = levels[0][0]
            v[(np.abs(v - 4.983) < .04) | (v < 1.2)] = -8
        return levels


def sources(raw, work):
    """Name the source files. They are read when they are first asked for."""
    AT.update(raw=raw, work=work, done=raw.parent / 'processed')
    AT['models'] = [Model(raw / name, FRAME) for name in MODELS]
    AT['photos'] = [Layer(raw / name, FRAME, (1, 2, 3), lambda v: v > 0) for name in PHOTOS]
    AT['space'] = [Layer(raw / 'ring' / f'{name}.tif', FRAME, (3, 2, 1), lambda v: v > 0, 1e-4) for name in SPACE]


def prepare(raw, work):
    sources(raw, work)
    line = C.line_through(LINE, 40)
    AT['line'] = np.stack([line['x'], line['z']], 1)
    AT['coarse'] = [terrain((-5120., -6144., 7168., 6144.), 16.), terrain((-24576., -24576., 24576., 24576.), 64.),
                    terrain((-98304., -163840., 98304., 131072.), 256.)]
    AT['sight'] = Sight(outline, EYES, 190e3)


def outline(x, z):
    """Ground and woods at points, coarse: what stands in the way of the eye."""
    out = np.full(np.shape(x), np.nan)
    for g in AT['coarse']:
        x0, z0, x1, z1 = g.rect
        ok = np.isnan(out) & (x > x0) & (x < x1) & (z > z0) & (z < z1)
        if ok.any():
            out[ok] = g.sample(x[ok], z[ok])
    return np.maximum(out, 0) + np.where((out > 2) & (np.hypot(x, z) < 20e3), 16, 0)


def terrain(rect, cell):
    """Bare ground and lake bed above the lake, from the finest model that a cell of this size can use."""
    fit = [layer for layer in AT['models'] if layer.res * 9 >= cell or layer.res >= 25]
    z, seen = stack(fit, rect, cell)
    return R.Grid(rect[0], rect[1], cell, np.where(seen, z[..., 0] - LAKE, -20).astype(np.float32))


def heights(rect, cell):
    return terrain(rect, cell)


def distance(x, z, size):
    """From the racing line to a square."""
    p = AT['line']
    dx = np.maximum(0, np.maximum(x - p[:, 0], p[:, 0] - x - size))
    dz = np.maximum(0, np.maximum(z - p[:, 1], p[:, 1] - z - size))
    return float(np.hypot(dx, dz).min())


def roots():
    return [(x, z, 32768.) for x in np.arange(-98304., 98304, 32768) for z in np.arange(-163840., 131072, 32768)]


def split(x, z, size):
    at = (np.arange(33) + .5) * size / 33
    if not (outline(*np.meshgrid(x + at, z + at)) > .5).any() or not AT['sight'].seen(outline, x, z, size, .03):
        return 'skip'
    d = distance(x, z, size)
    mountain = max(abs(x + size / 2 - RAINIER[0]), abs(z + size / 2 - RAINIER[1])) < 9000
    want = 8192 if mountain else np.interp(d, [450, 900, 2000, 5000, 20000, 60000], [256, 512, 1024, 2048, 8192, 32768])
    return 'split' if size > 32768 or size > want * 1.5 else 'keep'


def error(x, z, size):
    return float(np.clip(.08 + distance(x, z, size) * 1.2e-4, .08, 14))


def step(x, z, size):
    """Centimetres of a height step. The relief shading shows steps, so stay below the tolerance of the triangles."""
    return int(np.clip(45 * error(x, z, size), 4, 500))


def flags(x, z, size):
    d = distance(x, z, size)
    return (T.CANOPY if size / 256 >= WOODS else 0) | (T.NO_SHADOW if d > 3500 else 0) | (T.NO_MIRROR if d > 60e3 and size > 8192 else 0)


# ---------------------------------------------------------------- colour
PHOTOS = ['naip/naip2017_core_1m.tif', 'naip/naip2017_12km_2m.tif']
SPACE = ['s2_rainier_10m', 's2_rainier_n_10m', 's2_rainier_ne_10m', 's2_mid_20m', 's2_cascades_20m', 's2_rainier_e_20m',
         's2_olympics_40m', 's2_olympics_n_40m', 's2_baker_40m']


def ground(rect, cell):
    space, far = stack(AT['space'], rect, cell)
    space[~far] = (.03, .045, .022)
    if cell < 12:
        photo, near = stack(AT['photos'], rect, cell)
        space = np.where(near[..., None], np.maximum(R.to_linear(photo) * .8 - .004, .004), space)
    colour = R.Grid(rect[0], rect[1], cell, np.clip(space, .004, .9).astype(np.float32))
    return colour, colour.like(np.zeros(colour.shape + (4,), np.float32))


# ---------------------------------------------------------------- lake bed
def bed_heights():
    file = AT['work'] / 'bed6.npy'
    if not file.exists():
        np.save(file, terrain(BED, 6.).data)
    return np.load(file)


def bed():
    z = bed_heights()
    depth = R.Grid(BED[0], BED[1], 6., -z)
    fine = np.repeat(np.repeat(depth.data, 2, 0), 2, 1)
    rng = np.random.default_rng(3)
    patches = R.blur(rng.standard_normal(fine.shape), 4)
    patches /= patches.std()
    weed = R.smoothstep(fine, 1., 1.8) * (1 - R.smoothstep(fine, 4., 6.)) * R.smoothstep(patches, -.6, .5)
    sand = (1 - R.smoothstep(fine, 1.2, 2.6)) * (1 - weed)
    kind = np.stack([sand * .7, weed, sand * .3], -1).astype(np.float32)
    water = (z < -.3).astype(np.float32)
    calm = R.shrink(R.smoothstep(R.blur(water, 14), .45, .95), 4)
    return {'x': (BED[0] + BED[2]) / 2, 'z': (BED[1] + BED[3]) / 2, 'span': BED[2] - BED[0], 'heights': z, 'kind': kind, 'shelter': calm}


# ---------------------------------------------------------------- lists
def species(t, rng):
    """Leaf or needle from the near infrared of August (leaves 200, needles 130) and the form of the crown, then by site."""
    h, nir, n = t['height'], t['aug'][:, 3], len(t['height'])
    october = t['oct'][:, :3]
    dark = (october.sum(1) > 0) & (october.mean(1) < 72) & (october[:, 0] < october[:, 1] * .8)
    needle = (nir < 158) | (nir < 182) & (t['point'] > 4.5) & (h > 15) | dark & (nir < 185)
    dice, shore = rng.random(n), t['shore']
    kind = np.full(n, 'bigleaf_maple', dtype='U24')

    def put(where, name):
        kind[where] = name
    put(~needle & (dice < .30) & (h > 8) & (h < 25), 'red_alder')
    put(~needle & (dice > .86) & (h > 8), 'oak')
    put(~needle & (t['point'] > .33 * h) & (h > 16) & (t['radius'] < .16 * h), 'lombardy_poplar')
    put(~needle & (shore < 130) & (t['slope'] > .3) & (h < 19) & (dice > .55), 'madrona')
    put(~needle & (shore < 22) & (h > 6) & (h < 17) & (dice < .45), 'weeping_willow')
    put(needle, 'red_cedar')
    put(needle & (dice < .3 + np.clip((h - 14) / 22, 0, .6)), 'douglas_fir')
    put(h < 4.6, 'garden_shrub')
    put((h < 5.5) & (shore < 18), 'bank_shrub')
    return kind


def plants():
    """Every tree of the lidar that can be seen from the race, tops found by geo/washington/scripts/make_trees.py."""
    rng = np.random.default_rng(5)
    t = dict(np.load(AT['done'] / 'tops.npz'))
    lake = AT['coarse'][0]
    dry = nd.distance_transform_edt(lake.data > .2) * lake.cell
    t['shore'] = lake.like(dry.astype(np.float32)).sample(t['x'], t['z'])
    kind = species(t, rng)
    p = AT['line']
    away = np.min([np.hypot(t['x'] - x, t['z'] - z) for x, z in p[::3]], 0)
    free = AT['sight'].clearance(t['x'], t['z'], t['y'] + t['height'])
    keep = (free > np.interp(away, [500, 1200, 2500], [-1.6, -.5, -.12])) & (t['height'] > np.interp(away, [600, 1500, 3000], [3, 5, 9]))
    return P.columns(t['x'][keep], t['z'][keep], t['height'][keep], kind[keep], rng)


def lists():
    """Houses, docks and bridges, measured by geo/washington/scripts/make_houses.py and make_bridges.py."""
    return json.loads((AT['done'] / 'lists.json').read_text(encoding='utf-8'))


def marks():
    """The buoys of the course as the race site rules want them: kind of mark, place, colour."""
    out = []

    def put(kind, s, c, name='', outer=False):
        x, z = on(s, c)
        out.append({'kind': 'race', 'shape': kind[0], 'colour': kind[1], 'x': float(x), 'z': float(z), 'name': name, **({'outer': 1} if outer else {})})
    course, gate, line = ('tetrahedron', 'orange'), ('tetrahedron', 'yellow'), ('cylinder', 'white')
    for end, first, last in ((1, 'Turn 1 entry', 'Turn 1 exit'), (-1, 'Turn 2 entry', 'Turn 2 exit')):
        for i, (s, c, q) in enumerate(turn(end)):
            put(gate if i in (0, 4) else course, s, c, first if i == 0 else last if i == 4 else '')
            wide = (FRONT_OUTER, BACK_OUTER)[(i > 2) == (end == 1)] if i != 2 else (FRONT_OUTER + BACK_OUTER) / 2
            put(course, s + end * wide * np.cos(q), c + end * wide * np.sin(q), outer=True)
    for s in (-362., -121., 362.):
        put(course, s, -WIDTH / 2)
        put(course, s, -WIDTH / 2 - FRONT_OUTER, outer=True)
    for s in (-362., -121., 121., 362.):
        put(course, s, WIDTH / 2)
        put(course, s, WIDTH / 2 + BACK_OUTER, outer=True)
    put(line, START, -WIDTH / 2, 'Start and finish')
    put(line, START, -WIDTH / 2 - FRONT_OUTER, 'Start and finish')
    return out


def chart():
    line = C.line_through(LINE, 40)
    x, z = on(START, -WIDTH / 2 - LANE)
    return {'start': {'x': float(x), 'z': float(z), 'heading': float(AXIS)}, 'laps': 3, 'gates': gates(), 'length': 2 * MILE,
            'line': np.round(np.stack([line['x'], line['z']], 1), 1).tolist(),
            'names': [[60, 560, 'Stan Sayres Park', 'town'], [1950, 1700, 'Seward Park', 'island'], [500, -1545, 'I-90', 'bridge'],
                      [2300, -300, 'Mercer Island', 'island'], [-500, 900, 'Genesee', 'town'], [-760, -900, 'Mount Baker', 'town']],
            'lines': [{'kind': 'bridge', 'points': [[-865, -1558], [-677, -1554], [1659, -1498], [1798, -1504]]},
                      {'kind': 'bridge', 'points': [[-893, -1608], [-399, -1597], [1456, -1553], [1803, -1554]]}],
            'marks': marks(), 'credit': 'USGS, King County, OpenStreetMap contributors',
            'heights': R.Grid(BED[0], BED[1], 24., R.shrink(bed_heights(), 4))}
