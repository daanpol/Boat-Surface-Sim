"""The Dead Lakes at Wewahitchka, Florida: flooded cypress islands, the slalom of the watercraft.

Inputs in geo/jam/raw: lidar_core and lidar_wide (USGS Hurricane Michael survey of 2020, high water), photos of October 2025
(low water: the mud flats show which places are shallow) and February 2023 (high water). See design/geo-florida.md.
"""
import numpy as np
from scipy import ndimage as nd
from lib import chart as C, crowns, florida as F, plants as P, raster as R, tiles as T

ID, TITLE = 'jam', 'Dead Lakes, Wewahitchka'
FRAME = R.Frame('EPSG:26916', (675660.0, 3335658.0))
WATER = 5.28                 # NAVD88 height of the lake in the lidar survey, 2020
LEVEL = 'y = NAVD88 - 5.28 m, the lake at the time of the 2020 survey'
GROUND = {'base': 'grass', 'cover': ['litter', 'asphalt', 'sand', 'mud'], 'steep': 'litter', 'shore': 'mud'}
CREDITS = ['Elevation and tree heights: U.S. Geological Survey, 3D Elevation Program', 'Aerial photography: USDA NAIP']
# Mid October: the cypresses turn from olive to rust.
EXTRA = {'canopy': True, 'sun': {'lat': 30.128, 'lon': -85.178, 'day': '2026-10-14', 'zone': -5, 'north': .91},
         'water': {'color': 'swamp', 'inshore': 'swamp'}, 'tints': {'bald_cypress': [1.95, 1.12, .75]}}
ORTHO_QUALITY = 78

# Racing line in local metres. One lap clockwise round nine cypress islands.
LINE = [(0, 0), (-7, -27), (-17, -49), (-10, -67), (10, -63), (33, -58), (52, -68), (70, -75), (86, -72), (91, -57), (94, -40), (109, -32),
        (129, -33), (142, -18), (137, -1), (136, 17), (125, 38), (117, 56), (102, 61), (88, 52), (84, 39), (74, 33), (60, 31), (45, 35),
        (37, 48), (15, 50), (2, 42), (-1, 21)]
GATES = [(0, 0, 7), (-16, -47, 7), (10, -63, 5.5), (52, -68, 6), (88, -68, 6), (94, -40, 5.5), (129, -33, 5.5), (138, -4, 5.5), (125, 38, 6),
         (102, 61, 6), (82, 36, 5.5), (47, 34, 6), (15, 50, 6)]
RECT = (-540.0, -740.0, 820.0, 740.0)             # where photos and lidar overlap: single trees
CELL = .5
BED = (-540.0, -660.0, 740.0, 620.0)
FAR = (-2048.0, -2048.0, 2048.0, 2048.0)
CLEAR = 3.4                                       # free water on both sides of the line, metres
AT = {}


def prepare(raw, work):
    AT.update(raw=raw, work=work, line=F.Line(LINE))
    file = work / 'masters.npz'
    if not file.exists():
        np.savez(file, **masters())
    with np.load(file) as m:
        AT.update({k: R.Grid(RECT[0], RECT[1], CELL, m[k]) for k in m.files})
    AT['away'] = AT['line'].grid(AT['canopy'])
    AT['far'] = R.Grid(-2600., -2600., 2.6, nd.gaussian_filter(far_photo(raw), (2, 2, 0)))


def far_photo(raw):
    """The country around. Plain forest where the photo of 2025 has no picture."""
    p = R.read(raw / 'deadlakes_naip_2p5m_2025.tif', FRAME, (-2600, -2600, 2600, 2600), 2.6, (1, 2, 3, 4), nodata=0, fill=0).data
    p[p.max(-1) < 1] = (105, 112, 82, 140)
    return p


def masters():
    canopy = F.canopy(AT['raw'] / 'lidar_wide.npz', FRAME, RECT, CELL, WATER)
    low = R.read(AT['raw'] / 'deadlakes_naip_0p3m_2025.tif', FRAME, RECT, CELL, (1, 2, 3, 4), nodata=0, fill=0).data
    high = R.read(AT['raw'] / 'deadlakes_naip_0p3m_2023.tif', FRAME, RECT, CELL, (1, 2, 3, 4), nodata=0, fill=0).data
    grey = low[..., :3].mean(-1) + 1
    red = low[..., 3] / grey                       # near infrared: water dark, leaves bright
    green = (low[..., 3] - low[..., 0]) / (low[..., 3] + low[..., 0] + 1)
    leaf = (canopy.data > 2.2)
    flooded = F.despeckle(nd.uniform_filter((high[..., 3] < 45).astype(np.float32), 3) > .5, 60)
    # Water in October 2025, when the lake stood low, is a channel. Shadows of crowns count for neither side.
    channel = nd.uniform_filter((red < .86).astype(np.float32), 5) > .5
    channel = F.despeckle(channel & ~nd.binary_dilation(leaf, iterations=2) | (nd.uniform_filter(leaf.astype(np.float32), 9) < .02) & (red < .9), 80)
    weed = nd.gaussian_filter(((green > .17) & (canopy.data < 1.5) & (low[..., 1] > low[..., 0] + 6)).astype(np.float32), 1.5) > .45
    # Lake or woods: islands are small, so a wide mean tells them from the closed forest round the lake.
    lake = nd.gaussian_filter((canopy.data > 3).astype(np.float32), 24 / CELL, mode='nearest') < .74
    lake = F.despeckle(lake, 60000)
    return {'canopy': canopy.data.astype(np.float32), 'channel': channel, 'weed': weed, 'lake': lake, 'flooded': flooded,
            'evergreen': nd.gaussian_filter(((high[..., 3] - high[..., 0]) / (high[..., 3] + high[..., 0] + 1)).astype(np.float32), 3),
            'photo': low.astype(np.uint8)}


def surface():
    """Bed and islands as one height field, metres above the water, on the master grid."""
    file = AT['work'] / 'surface.npy'
    if file.exists():
        return R.Grid(RECT[0], RECT[1], CELL, np.load(file))
    canopy, channel, lake = AT['canopy'].data, AT['channel'].data, AT['lake'].data
    shape = canopy.shape
    rough = F.noise(shape, CELL, 9, 11)
    fine = F.noise(shape, CELL, 2.2, 12, 3)
    # Flats of old leaves and mud under half a metre of water, channels cut into them.
    into = nd.distance_transform_edt(channel) * CELL
    h = -.52 + .09 * rough - .17 * np.minimum(into, 9) - .05 * np.minimum(np.maximum(into - 9, 0), 12)
    # Where big cypresses stand close, roots and litter build a low island.
    crowd = nd.gaussian_filter((canopy > 6).astype(np.float32), 5 / CELL)
    h += .86 * R.smoothstep(crowd, .42, .86) * (into < .5) + .05 * fine * R.smoothstep(crowd, .3, .6) * R.smoothstep(AT['away'].data, 120, 70)
    # The woods round the lake stand on wet ground just above it.
    shore = nd.distance_transform_edt(~lake) * CELL
    h = np.where(lake, h, np.maximum(h, -.45 + .16 * np.minimum(shore, 8) + .006 * np.minimum(shore, 120) + .14 * rough + .06 * fine))
    h = nd.gaussian_filter(h, 1.0)
    calm = R.smoothstep(AT['away'].data, 90, 160)
    h = h * (1 - calm) + nd.gaussian_filter(h, 5) * calm
    # The course is dredged: 1.2 m of water on the line.
    h = np.minimum(h, -1.2 + 2.2 * R.smoothstep(AT['away'].data, 3.0, 12.0))
    np.save(file, h.astype(np.float32))
    return R.Grid(RECT[0], RECT[1], CELL, h.astype(np.float32))


def heights(rect, cell):
    g = R.empty(rect, cell)
    x, z = np.meshgrid(*g.centres())
    inside = (x > RECT[0]) & (x < RECT[2]) & (z > RECT[1]) & (z < RECT[3])
    s = AT.setdefault('surface', None) or AT.__setitem__('surface', surface()) or AT['surface']
    if cell > 1.5 * CELL:
        s = s.like(nd.uniform_filter(s.data, int(cell / CELL)))
    if inside.any():
        g.data[inside] = s.sample(x[inside], z[inside])
    if not inside.all():
        g.data[~inside] = wood_height(x[~inside], z[~inside])
    return g


def far_water(x, z):
    p = AT['far'].sample(x, z)
    return p[..., 3] < .80 * p[..., :3].mean(-1)


def wood_height(x, z):
    """Beyond the single trees: the top of the forest, or the lake bed."""
    p = AT['far'].sample(x, z)
    grey = p[..., :3].mean(-1)
    water = R.smoothstep(p[..., 3] / np.maximum(grey, 1), .95, .80)
    crowns_ = 13 + 3.2 * (grey - 95) / 25 + 1.5 * np.sin(x * .031) * np.cos(z * .027)
    return np.where(water > .5, -1.6, np.clip(crowns_, 9, 21)).astype(np.float32)


def roots():
    return [(FAR[0], FAR[1], 4096.0)]


def gap(x, z, size):
    p = AT['line'].xz
    return float(np.hypot(np.maximum(0, np.maximum(x - p[:, 0], p[:, 0] - x - size)), np.maximum(0, np.maximum(z - p[:, 1], p[:, 1] - z - size))).min())


def split(x, z, size):
    inside = x < RECT[2] and x + size > RECT[0] and z < RECT[3] and z + size > RECT[1]
    if size > 1024 or (inside and size > 256):
        return 'split'
    if inside and size > 128 and gap(x, z, size) < 40:
        return 'split'
    return 'keep' if inside or gap(x, z, size) < 1500 else 'skip'


def error(x, z, size):
    return .03 if size <= 128 else .08 if size <= 256 else 1.6


def step(x, z, size):
    return 2 if size <= 128 else 4 if size <= 256 else 60


def flags(x, z, size):
    outside = x + size <= RECT[0] or x >= RECT[2] or z + size <= RECT[1] or z >= RECT[3]
    return T.CANOPY | T.NO_SHADOW if outside else 0


MUD, BLACK, LITTER, MOSS, FLOOR = ((.150, .118, .078), (.060, .046, .030), (.078, .056, .033), (.055, .072, .022), (.062, .052, .030))


def ground(rect, cell):
    """Albedo from the materials: nothing here lies open to the sky, so a photo shows only crowns."""
    h = heights(rect, cell)
    shape = h.shape
    rng = int(abs(rect[0]) * 7 + abs(rect[1]) * 13) % 10007
    a, b = F.noise(shape, cell, 5, rng), F.noise(shape, cell, 1.4, rng + 1, 3)
    up = R.smoothstep(h.data, -.10, .12)[..., None]
    deep = R.smoothstep(-h.data, .5, 1.6)[..., None]
    wet = np.array(MUD) * (1 - deep) + np.array(BLACK) * deep
    green = np.clip(.35 + .5 * a + .3 * b, 0, 1)[..., None]
    dry = np.array(LITTER) * (1 - green) + np.array(MOSS) * green
    colour = (wet * (1 - up) + dry * up) * np.clip(1 + .16 * a + .12 * b, .55, 1.5)[..., None]
    cover = np.concatenate([.85 * up, 0 * up, 0 * up, 1 - up], -1)
    x, z = np.meshgrid(*h.centres())
    far = (x < RECT[0]) | (x > RECT[2]) | (z < RECT[1]) | (z > RECT[3])
    if far.any():
        p = R.to_linear(AT['far'].sample(x[far], z[far])[:, :3])
        colour[far] = np.maximum(p * (.62, .60, .42) - (.012, .012, .010), .012)
        cover[far] = 0
    return h.like(colour.astype(np.float32)), h.like(cover.astype(np.float32))


def bed_heights():
    n = 1024
    return heights(BED, (BED[2] - BED[0]) / n).data


def bed():
    h = R.Grid(BED[0], BED[1], 1.25, bed_heights())
    kind = np.zeros((1024, 1024, 4), np.float32)
    x, z = np.meshgrid(*h.centres())
    kind[..., 1] = np.clip(AT['weed'].like(nd.gaussian_filter(AT['weed'].data.astype(np.float32), 2)).sample(x, z), 0, 1) * .5
    # Waves live only on the open lake. Between the islands the water is a mirror.
    open_ = nd.gaussian_filter((AT['canopy'].data < 1).astype(np.float32), 30 / CELL)
    calm = AT['canopy'].like(R.smoothstep(open_, .80, .99))
    t = R.empty(BED, 5.0)
    tx, tz = np.meshgrid(*t.centres())
    return {'x': (BED[0] + BED[2]) / 2, 'z': (BED[1] + BED[3]) / 2, 'span': BED[2] - BED[0], 'heights': h.data, 'kind': kind,
            'shelter': .16 + .84 * calm.sample(tx, tz).astype(np.float32), 'weed': duckweed().sample(x, z), 'mud': [.042, .032, .019]}


def duckweed():
    """Cover of the floating skin, 0 to 1: quiet corners at the islands and the green patches of the photo."""
    s = AT['surface'] if 'surface' in AT else surface()
    still = nd.gaussian_filter((AT['canopy'].data > 3).astype(np.float32), 6 / CELL)
    c = .9 * R.smoothstep(still, .30, .62) * R.smoothstep(-s.data, .0, .12) + .8 * nd.gaussian_filter(AT['weed'].data.astype(np.float32), 3)
    c = c + .55 * F.noise(c.shape, CELL, 16, 51) - .35
    return s.like(np.clip(c, 0, 1) * R.smoothstep(AT['away'].data, 3.5, 7.5) * AT['lake'].data)


def trees():
    """Every cypress, snag and stump of the survey. The course crew has pulled the stumps out of the lane."""
    file = AT['work'] / 'trees.npz'
    if file.exists():
        with np.load(file) as t:
            return {k: t[k] for k in t.files}
    rng = np.random.default_rng(4)
    canopy = AT['canopy']
    x, z, h, r, area, _ = crowns.find(canopy, lambda t: 1.0 + .13 * t)
    lake = AT['lake'].sample(x, z, 0) > .5
    away = AT['line'].distance(x, z)
    green = AT['evergreen'].sample(x, z)
    # A thin tall hill is a dead trunk, a low one a stump. Bushes are wide for their height.
    dead = (r < .16 * h) & (h > 2.6) & (h < 13) | (h >= 2.6) & (h < 5)
    kind = np.where(h < 2.6, 'cypress_stump', np.where(dead, 'cypress_snag', 'bald_cypress'))
    kind = np.where(~lake & (h < 5), 'bank_shrub', kind)
    kind = np.where(~lake & (green > .12) & (h > 13), 'slash_pine', kind)
    kind = np.where(~lake & (green > .12) & (h <= 13) & (h >= 5), 'live_oak', kind)
    keep = np.where(kind == 'cypress_stump', away > 5.2, np.where(kind == 'cypress_snag', away > 4.4, away > CLEAR))
    keep &= ~(lake & (kind == 'cypress_stump') & (rng.random(len(x)) < .15))
    lost = np.flatnonzero(~keep & (h > 5))
    for i in lost:
        print(f'  tree {h[i]:.1f} m at {x[i]:.1f}, {z[i]:.1f} stands on the line and was left out')
    first = P.columns(x[keep], z[keep], h[keep], kind[keep], rng)
    # The laser sees the tops only. Younger trunks stand below them.
    s = R.Grid(canopy.x, canopy.z, 1.0, R.shrink(canopy.data, 2))
    ux, uz = F.scatter(s.like(s.data > 7), .055, rng, 2.6)
    ok = F.apart(ux, uz, np.stack([x, z], 1)[h > 5], 2.4) & (AT['line'].distance(ux, uz) > 6)
    ux, uz = ux[ok], uz[ok]
    uh = canopy.sample(ux, uz) * rng.uniform(.62, .92, len(ux))
    second = P.columns(ux, uz, np.maximum(uh, 6), 'bald_cypress', rng)
    out = P.join([first, second])
    np.savez(file, **out)
    return out


def understory():
    """Bushes on the islands, sedges at their edges, lilies where the photo shows floating leaves."""
    rng = np.random.default_rng(5)
    s, away = AT['surface'], AT['away'].data
    h, canopy, lake = s.data, AT['canopy'].data, AT['lake'].data
    near = R.smoothstep(-away, -300, -200)
    patch = F.noise(h.shape, CELL, 14, 21) > .1
    groups = []

    def add(name, where, density, low, high, spacing=0.0, clear=5.0):
        x, z = F.scatter(s.like(where * near * (away > clear)), density, rng, spacing)
        groups.append(P.columns(x, z, rng.uniform(low, high, len(x)), name, rng))
    add('bank_shrub', (h > -.05) & patch, .05, 1.1, 2.7, 1.6)
    add('sawgrass', (h > -.30) & (h < .10) & ~patch & (canopy < 9), .20, .9, 1.7, .9)
    add('lawn_edge', (h > .02) & patch, .5, .25, .5)
    add('water_lily', AT['weed'].data & lake & (h < -.25), .16, .05, .06, 1.6, 4.2)
    return groups


def plants():
    return F.known(P.join([trees()] + understory()))


def lists():
    return {}


def chart():
    line = AT['line']
    at = C.line_through(LINE, 6)
    n = 512
    grid = R.Grid(BED[0], BED[1], 2.5, heights(BED, 2.5).data)
    assert grid.shape == (n, n)
    everything = F.known(trees())
    return {'start': {'x': 0, 'z': 0, 'heading': line.gate(0, 0, 0)[2]}, 'laps': 3, 'length': float(line.at['length']),
            'gates': [line.gate(*g) for g in GATES], 'line': np.round(np.stack([at['x'], at['z']], 1), 1).tolist(),
            'solids': F.solids(everything, line, 60), 'names': [], 'marks': [], 'heights': grid}


def look(folder, out):
    """Plan of the surface with trunks, for a check by eye."""
    from PIL import Image
    s = AT['surface'].window(-220, -260, 280, 240)
    rgb = np.stack([np.interp(s.data, [-2.5, -.6, -.05, 0, .3, 1], v) for v in ([10, 60, 120, 60, 90, 160], [20, 60, 100, 90, 120, 160], [40, 50, 80, 40, 60, 120])], -1)
    t = trees()
    for x, z, k in zip(t['x'], t['z'], t['species']):
        c, r = int((x - s.x) / s.cell), int((z - s.z) / s.cell)
        if 1 < c < rgb.shape[1] - 2 and 1 < r < rgb.shape[0] - 2:
            rgb[r - 1:r + 2, c - 1:c + 2] = (230, 60, 50) if k == 'bald_cypress' else (240, 200, 60)
    for x, z in AT['line'].xz:
        rgb[int((z - s.z) / s.cell), int((x - s.x) / s.cell)] = (90, 255, 160)
    Image.fromarray(rgb.astype(np.uint8)).save(folder / 'surface.png')
