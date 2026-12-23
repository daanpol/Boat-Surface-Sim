"""Florida Keys: Marathon, Pigeon Key and the Seven Mile Bridge.

Inputs: geo/keys/raw (lidar, CUDEM, charts, photos) and geo/keys/processed (albedo, land cover, bed kinds, bridges, houses and
tree tops worked out by the map researcher, see design/geo-keys.md).
"""
import json
import numpy as np
from rasterio.enums import Resampling
from scipy import ndimage as ndi
from lib import chart as C, photo as F, plants as P, raster as R, shelter as S, tiles as T

ID, TITLE = 'keys', 'Marathon, Florida Keys'
# UTM 17N on NAD83, the grid of the lidar and of the aerial photos. The origin is the middle of the start line,
# just past the official turn mark 5.
FRAME = R.Frame('EPSG:26917', (485760.0, 2733470.0))
SEA_LEVEL = -.251            # NAVD88 height of mean sea level, NOAA station 8723970 Vaca Key
LEVEL = 'y = NAVD88 + 0.251 m, mean sea level at Vaca Key'
GROUND = {'base': 'grass', 'cover': ['litter', 'asphalt', 'sand', 'mud'], 'steep': 'limestone', 'shore': 'coral'}
CREDITS = ['Topography and bathymetry: NOAA National Geodetic Survey, NOAA NCEI CUDEM. Charts: NOAA Office of Coast Survey',
           'Aerial photography: USDA NAIP. Contains modified Copernicus Sentinel data',
           'Map data: OpenStreetMap contributors, ODbL']
# Race day is the second Sunday of November, when the circuit is in the Keys. Eastern standard time.
EXTRA = {'water': {'color': 'gulfstream', 'inshore': 'bay'}, 'sun': {'lat': 24.71, 'lon': -81.15, 'day': '2025-11-09', 'zone': -5}}

SWELL_FROM = 120.0                               # compass degrees
BED = (-4608.0, -2880.0, 3584.0, 5312.0)          # the square of the sea bed, 8192 m
# Control points of the racing line. The pairs at 6, 7 and 16, 17 are the middles of real bridge openings: the old swing span,
# the high arch, and one span of each bridge at Knights Key Channel.
LINE = [(0, 0), (-860, 72), (-1700, 350), (-2380, 720), (-2800, 1130), (-2935, 1500), (-2921, 1707), (-2873, 1839), (-2745, 2180),
        (-2440, 2670), (-1900, 3010), (-1160, 3130), (-400, 3080), (230, 2800), (560, 2270), (604, 1743), (506.8, 1151),
        (491.4, 1056.5), (432, 680), (372, 340), (306, 130), (190, 22)]
# x, z, half width that counts, half width that is really free. The heading comes from the line, except where the opening
# of a bridge decides. At a bridge every span nearby counts, the piers are solid.
GATES = [(0, 0, 70), (-860, 72, 75), (-1700, 350, 75), (-2380, 720, 75), (-2800, 1130, 70), (-2921, 1707, 75, 25), (-2873, 1839, 75, 13.5),
         (-2440, 2670, 80), (-1160, 3130, 90), (230, 2800, 90), (604, 1743, 80), (506.8, 1151, 75, 18.5), (491.4, 1056.5, 75, 10.2),
         (400, 500, 60), (289, 57, 60)]             # the last one has the official mark T5 on its port side
OPENING = {5: 160.0, 6: 160.0, 11: 350.7, 12: 350.7}
JEWELS = [(-1600.0, 1136.0, 256.0)]               # Pigeon Key gets the finest tiles
AREA = (-9536.0, -3808.0, 4928.0, 6160.0)         # where lidar and aerial photos exist
CHAIN = (-23760.0, -24480.0, 22200.0, 21420.0)    # the skyline
AT = {}


def prepare(raw, work):
    AT.update(raw=raw, work=work, done=raw.parent / 'processed')
    line = C.line_through(LINE, 40)
    AT['line'] = np.stack([line['x'], line['z']], 1)
    # A coarse look at the whole area decides which tiles are worth having.
    file = work / 'coarse8.npy'
    if not file.exists():
        np.save(file, heights(AREA, 8.0).data)
    AT['coarse'] = R.Grid(AREA[0], AREA[1], 8.0, np.load(file))
    # The chain of keys from Big Pine to Grassy Key, bare ground on 60 m cells.
    AT['chain'] = R.read(AT['done'] / 'height_far_60m.tif', FRAME, CHAIN, 60.0, how=Resampling.bilinear, fill=-20)


def heights(rect, cell):
    """Ground and sea bed above mean sea level: 1 m lidar, NOAA CUDEM where the laser saw no bottom."""
    lidar = R.read(AT['raw'] / 'ngs2019_topobathy_1m_navd88.tif', FRAME, rect, cell, crs=FRAME.crs)
    seen = np.isfinite(lidar.data)
    z = lidar.data
    if not seen.all():
        model = R.read(AT['raw'] / 'cudem_ncei19_navd88.tif', FRAME, rect, cell, crs='EPSG:4269', how=Resampling.bilinear).data
        # Carry the small difference at the rim of a gap into it, then let it fade.
        both = seen & np.isfinite(model)
        shift, near = R.blur_masked(np.where(both, z - model, 0), both, 12 / cell)
        z = np.where(seen, z, model + shift * np.clip(near * 4, 0, 1))
        px, pz = lidar.centres()
        far = np.full(z.shape, -20.0)
        if not np.isfinite(z).all():
            far = AT['chain'].sample(px[None], pz[:, None]) + SEA_LEVEL
        # Out there no single plants stand. The ground carries their crowns.
        out = ~np.isfinite(z)
        z = np.where(out, far + (crown_height(px[None], pz[:, None]) * R.smoothstep(far, .1, .5) if out.any() else 0), z)
    return lidar.like((z - SEA_LEVEL).astype(np.float32))


def crown_height(x, z):
    """The uneven top of a mangrove wood or a palm lined street, seen from miles away."""
    rng = np.random.default_rng(3)
    if 'crowns' not in AT:
        a = rng.random((512, 512))
        AT['crowns'] = .55 * ndi.gaussian_filter(a, .7, mode='wrap') / .22 + .45 * ndi.gaussian_filter(a, 5, mode='wrap') / .032
        AT['crowns'] = (AT['crowns'] - AT['crowns'].mean()) / AT['crowns'].std()
    r, c = np.broadcast_arrays(z / 14.0, x / 14.0)
    bumps = ndi.map_coordinates(AT['crowns'], [r.ravel() % 512, c.ravel() % 512], order=1, mode='grid-wrap').reshape(r.shape)
    return np.clip(6.2 + 1.7 * bumps, 2.5, 12)


def distance(x, z, size):
    """From the racing line to a square."""
    p = AT['line']
    dx = np.maximum(0, np.maximum(x - p[:, 0], p[:, 0] - x - size))
    dz = np.maximum(0, np.maximum(z - p[:, 1], p[:, 1] - z - size))
    return float(np.hypot(dx, dz).min())


def roots():
    return [(-5696.0 + i * 8192, -2960.0 + j * 8192, 8192.0) for i in (-3, -2, -1, 0, 1, 2, 3) for j in (-2, -1, 0, 1)]


def split(x, z, size):
    dry = lambda grid, least: (grid.window(x, z, x + size, z + size).data > .25).sum() * grid.cell ** 2 > least
    beyond = x < AREA[0] or z < AREA[1] or x + size > AREA[2] or z + size > AREA[3]
    if not dry(AT['coarse'], 0) and not (beyond and dry(AT['chain'], 8000)):
        return 'skip'
    jewel = any(x < a + s and x + size > a and z < b + s and z + size > b for a, b, s in JEWELS)
    texel = .26 if jewel else max(.5, distance(x, z, size) / 2200)
    return 'split' if size > 4096 or (size / 496 > texel * 1.42 and size > 128) else 'keep'


def error(x, z, size):
    return float(np.clip(.05 + distance(x, z, size) * 1.2e-4, .05, .6))


def flags(x, z, size):
    beyond = x + size > AREA[2] or x < AREA[0] or z < AREA[1] or z + size > AREA[3]
    return (T.NO_SHADOW if distance(x, z, size) > 3500 else 0) | (T.CANOPY | T.NO_MIRROR if beyond else 0)


def ground(rect, cell):
    """Placeholder until geo/keys/processed has the albedo: the plain photo, roughly levelled."""
    photo = R.empty(rect, cell, np.float32, 3)
    seen = np.zeros(photo.shape, bool)
    for name in ('naip_core_0p6m_2025_wide.tif', 'naip_coarse_3m_2025.tif'):
        p = R.read(AT['raw'] / name, FRAME, rect, cell, (1, 2, 3), nodata=0, fill=0).data
        new = ~seen & (p.sum(-1) > 0)
        photo.data[new] = p[new]
        seen |= new
    colour = np.maximum(R.to_linear(photo.data) * .62 - .02, .004)
    colour[~seen] = (.034, .046, .021)          # mangrove from above
    return photo.like(colour), photo.like(np.zeros(photo.shape + (4,), np.float32))


def bed_heights():
    """The bed square on 4 m cells, the mean of the 1 m survey."""
    file = AT['work'] / 'bed4.npy'
    if not file.exists():
        np.save(file, R.shrink(heights(BED, 1.0).data, 4))
    return np.load(file)


CALM = ('2021-09-27', '2023-11-01', '2025-05-14')     # Sentinel-2 passes over a quiet sea


def bed_kinds():
    """Sand, weed, rock and mud on 4 m cells: the satellite knows the level, the aerial photo the fine pattern."""
    file = AT['work'] / 'kinds4.npy'
    if file.exists():
        return np.load(file)
    depth = np.maximum(0, -bed_heights())
    scenes = [R.read(AT['raw'] / f's2_{day}_10m.tif', FRAME, BED, 4.0, (3, 2, 1), how=Resampling.cubic).data / 1e4 for day in CALM]
    sea = np.nanmedian(np.stack(scenes), 0)
    sea = ndi.median_filter(sea, (5, 5, 1))
    # The decks of both bridges lie over the water in every picture. Close the water below them from the sides.
    span = np.ones(depth.shape, bool)
    for name, reach in (('new', 20), ('old', 17)):
        for (x0, _, z0), (x1, _, z1) in zip((surveyed('bridges') or {}).get(name, {}).get('line', []), surveyed('bridges')[name]['line'][1:]):
            k = [int((v - o) / 4) for v, o in ((min(x0, x1) - reach, BED[0]), (max(x0, x1) + reach, BED[0]), (min(z0, z1) - reach, BED[1]), (max(z0, z1) + reach, BED[1]))]
            k = np.clip(k, 0, len(depth) - 1)
            span[k[2]:k[3] + 1, k[0]:k[1] + 1] = False
    span |= depth <= 0
    sea = R.fill_nearest(sea, span)
    green = .6 * sea[..., 1] + .4 * sea[..., 2]
    # North of the bridges lies the green bay, south of them the clearer Hawk Channel.
    x, z = R.Grid(BED[0], BED[1], 4.0, depth).centres()
    side = R.smoothstep(z[:, None] - (1130 - .27 * x[None]), -500, 500)
    tone = F.bed_brightness(green, depth, side)
    photo = R.to_linear(R.read(AT['raw'] / 'naip_core_0p6m_2025_wide.tif', FRAME, BED, 4.0, (1, 2, 3), nodata=0, fill=0).data)
    grain = np.log(photo[..., 1] + photo[..., 2] + .02)
    seen = (photo.sum(-1) > 0) & span
    fine = np.where(seen, grain - R.blur(np.where(seen, grain, 0), 9) / np.maximum(R.blur(seen.astype(np.float32), 9), .2), 0)
    tone = np.clip(tone + np.clip(fine * 3.2, -.5, .5) * R.smoothstep(4.5 - depth, 0, 2.5), 0, 1)
    # Keep a share of the other kind everywhere: no meadow is closed and no sand is bare.
    tone = .06 + .86 * (.5 * tone + .5 * R.smoothstep(tone, .05, .95))
    # Brown flats that nearly fall dry are limestone with a skin of algae.
    red = R.smoothstep(sea[..., 0] / np.maximum(sea[..., 1], .01), .55, .85)
    rock = red * R.smoothstep(1.3 - depth, 0, .7) * .75
    mud = .35 * (1 - side) * R.smoothstep(depth, 2, 4)
    sand = tone * (1 - rock) * (1 - mud)
    weed = (1 - tone) * (1 - rock) * (1 - .5 * mud)
    kinds = np.stack([sand, weed, rock, np.maximum(0, 1 - sand - weed - rock)], -1).astype(np.float32)
    np.save(file, kinds)
    return kinds


def bed():
    return {'x': (BED[0] + BED[2]) / 2, 'z': (BED[1] + BED[3]) / 2, 'span': BED[2] - BED[0], 'heights': bed_heights(), 'kind': bed_kinds(),
            'shelter': sea_share()}


def sea_share():
    """The trade wind swell comes from 120 degrees. East of the survey the island chain goes on."""
    depth = AT['coarse'].like(-AT['coarse'].data)
    chain = lambda x, z: np.where((x > 4900) & (z < 1500 + (x - 4900) * -.45), 0, 1e3)
    share = S.shelter(depth, BED, SWELL_FROM, 2.35, outside=chain)
    n = (np.arange(256) + .5) / 256
    x, z = np.meshgrid(BED[0] + n * (BED[2] - BED[0]), BED[1] + n * (BED[3] - BED[1]))
    return share.sample(x, z, order=1)


def green():
    """Share of closed crowns on 2 m cells from the near infrared of the 2025 photo, and the ground below."""
    file = AT['work'] / 'green2.npz'
    if not file.exists():
        rect, c = (-5696.0, -1520.0, 4928.0, 4240.0), 2.0
        photo = R.read(AT['raw'] / 'naip_core_0p6m_2025_wide.tif', FRAME, rect, c, (1, 2, 3, 4), nodata=0, fill=0).data
        far = R.read(AT['raw'] / 'naip_coarse_3m_2025.tif', FRAME, rect, c, (1, 2, 3, 4), nodata=0, fill=0).data
        photo = np.where(photo.sum(-1, keepdims=True) > 0, photo, far)
        red, nir = photo[..., 0], photo[..., 3]
        index = (nir - red) / np.maximum(nir + red, 1)
        z = heights(rect, c).data
        crowns = R.smoothstep(index, .06, .2) * R.smoothstep(170 - photo[..., :3].mean(-1), 0, 40) * (z > -.35)
        np.savez(file, crowns=crowns.astype(np.float32), z=z)
    d = np.load(file)
    return R.Grid(-5696.0, -1520.0, 2.0, d['crowns']), R.Grid(-5696.0, -1520.0, 2.0, d['z'])


WOODS = [('red_mangrove', 3.1), ('black_mangrove', 3.6), ('gumbo_limbo', 4.2), ('sea_grape', 2.6), ('coconut_palm', 6.0), ('sabal_palm', 4.5)]


def woods():
    """Woods by the photo, species by the height of the ground, until surveyed tree tops arrive."""
    crowns, floor = green()
    cover, y = R.shrink(crowns.data, 4), R.shrink(floor.data, 4)
    rng = np.random.default_rng(5)
    pick = rng.random(cover.shape)
    kind = np.where(y < .3, 1, np.where(y < .75, 2, 3))
    town = y > .75
    kind = np.where(town & (pick < .3), 5, np.where(town & (pick < .5), 4, np.where(town & (pick < .6), 6, kind)))
    tall = np.choose(kind - 1, [5, 6.5, 7, 3.6, 9.5, 6.5]) * (.85 + .3 * rng.random(cover.shape))
    grid = R.Grid(crowns.x, crowns.z, 8.0, np.where(cover > .12, kind, 0))
    return {'grid': grid, 'height': tall, 'cover': cover, 'kinds': [{'name': n, 'spacing': s} for n, s in WOODS]}


def plants():
    return P.columns([-1470.], [1280.], 9, 'coconut_palm', np.random.default_rng(1))


def surveyed(name):
    """One list of the map researcher: bridges, marks, buildings, docks, walls, roads, fred ..."""
    file = AT['done'] / 'structures.json'
    if 'survey' not in AT:
        AT['survey'] = json.loads(file.read_text(encoding='utf-8')) if file.exists() else {}
    return AT['survey'].get(name)


def lists():
    surveyed('bridges')
    out = {k: v for k, v in AT['survey'].items() if k not in ('version', 'frame', 'notes') and v}
    return {**out, 'floats': fleet()}


# Length and beam of the boats that lie at anchor, for collisions.
HULLS = {'center_console': (9.8, 3.0), 'sport_fisher': (16, 5.0), 'sailing_yacht': (13, 4.0), 'trawler': (14, 4.6), 'pontoon': (8, 2.6),
         'rescue_rib': (7.5, 2.7), 'patrol_boat': (10, 3.1), 'catamaran': (13.4, 7.2)}
SPECTATORS = (209, -205), (3891, -1047)           # official buoys SP1 and SP6, the boats lie north of this line


def fleet():
    """[kind, x, z, heading, scale]: spectators in the official zone, locals who watch from the lee, and the officials.
    Everybody lies with the bow to the trade wind and swings a little."""
    if 'fleet' in AT:
        return AT['fleet']
    rng = np.random.default_rng(1935)
    placed, kinds = [], ['center_console'] * 9 + ['sport_fisher'] * 3 + ['sailing_yacht'] * 3 + ['trawler'] * 2 + ['pontoon'] * 3 + ['catamaran'] * 2

    def anchor(kind, x, z, room=1.15, swing=14):
        reach = HULLS[kind][0] * room
        if any(np.hypot(x - a, z - b) < reach + HULLS[k][0] * room * .55 for k, a, b, *_ in placed):
            return False
        if float(-AT['coarse'].sample(x, z)) < (2.0 if kind in ('sport_fisher', 'sailing_yacht', 'trawler') else 1.2):
            return False
        placed.append([kind, round(float(x), 1), round(float(z), 1), round(float(np.radians(118 + rng.normal(0, swing))), 3), 1])
        return True

    # Officials first: committee boat at the starboard end of the line, rescue at the turns and at the bridges.
    for kind, x, z in (('trawler', -14, -112), ('patrol_boat', 40, -128), ('rescue_rib', -3010, 1180), ('rescue_rib', 415, 60), ('rescue_rib', 860, 1700),
                       ('patrol_boat', -2660, 1560), ('patrol_boat', 640, 1240), ('rescue_rib', -2320, 2830), ('rescue_rib', 430, 2890)):
        anchor(kind, x, z, swing=8)
    a, b = np.array(SPECTATORS[0], float), np.array(SPECTATORS[1], float)
    along = (b - a) / np.linalg.norm(b - a)
    north = np.array([along[1], -along[0]])
    north = north if north[1] < 0 else -north
    while len(placed) < 9 + 46:
        # Rafted up close to the start, thinner towards Marathon.
        s, off = rng.exponential(420) if rng.random() < .8 else rng.uniform(0, 3400), 12 + rng.exponential(38)
        p = a + along * min(s, 3500) + north * off
        anchor(rng.choice(kinds), *p)
    for x0, z0, n in ((-700, -330, 5), (-1450, -190, 4), (-2050, 60, 3), (-1650, 860, 3), (-1330, 1010, 3), (-700, 2520, 2)):
        todo, tries = n, 0
        while todo and tries < 60:
            tries += 1
            todo -= anchor(rng.choice(kinds), x0 + rng.normal(0, 90), z0 + rng.normal(0, 45))
    AT['fleet'] = placed
    return placed


# Outlines of the piers: across the road and along it, metres. Taken from the lidar and the 0.3 m photo.
PIERS = {'new': (9.0, 2.4), 'old': (8.0, 3.0)}


def solids(reach=420):
    """Piers, fenders and decks near the racing line, for the race and for the cameras."""
    data, near = surveyed('bridges'), lambda x, z: np.hypot(AT['line'][:, 0] - x, AT['line'][:, 1] - z).min() < reach
    if not data:
        return []
    out = []
    for name, (wide, deep) in PIERS.items():
        for p in data[name]['piers']:
            if p.get('kind') != 'abutment' and near(p['x'], p['z']):
                out.append({'x': p['x'], 'z': p['z'], 'w': wide, 'l': deep, 'heading': p['heading']})
        line = data[name]['line'][::3]
        for (x0, y0, z0), (x1, y1, z1) in zip(line, line[1:]):
            x, z, span = (x0 + x1) / 2, (z0 + z1) / 2, float(np.hypot(x1 - x0, z1 - z0))
            in_gap = name == 'old' and span > 90
            if near(x, z) and not in_gap:
                out.append({'x': x, 'z': z, 'w': 11.6 if name == 'new' else 7.6, 'l': span, 'heading': float(np.arctan2(x1 - x0, z0 - z1) % (2 * np.pi)),
                            'y0': (y0 + y1) / 2 - 2.6, 'y1': max(y0, y1) + 1.1, 'deck': True})
    for f in data['fenders']:
        for (x0, z0), (x1, z1) in zip(f['line'][::2], f['line'][2::2]):
            if near(x0, z0):
                out.append({'x': (x0 + x1) / 2, 'z': (z0 + z1) / 2, 'w': .9, 'l': float(np.hypot(x1 - x0, z1 - z0)),
                            'heading': float(np.arctan2(x1 - x0, z0 - z1) % (2 * np.pi))})
    for p in data.get('poles', []):
        if near(p['x'], p['z']):
            out.append({'x': p['x'], 'z': p['z'], 'r': 1.9})
    out += [{'x': m['x'], 'z': m['z'], 'r': .35, 'name': 'Hit a channel mark'} for m in surveyed('marks') or [] if near(m['x'], m['z'])]
    out += [{'x': x, 'z': z, 'w': HULLS[kind][1], 'l': HULLS[kind][0], 'heading': heading, 'name': 'Collision'} for kind, x, z, heading, _ in fleet() if near(x, z)]
    return [{k: round(v, 2) if isinstance(v, float) else v for k, v in o.items()} for o in out]


def outlines():
    data = surveyed('bridges')
    thin = lambda line: [[round(p[0]), round(p[-1])] for p in line[::12] + line[-1:]]
    return [{'kind': 'bridge', 'points': thin(data[k]['line'])} for k in ('new', 'old')] if data else []


def cameras():
    """Places where a television crew would really stand. y = height of the lens above the water."""
    out = [{'name': 'Pigeon Key dock', 'x': -1501, 'z': 1162, 'y': 3.4, 'kind': 'shore'}, {'name': 'Turn mark 5', 'x': 244, 'z': 96, 'y': 2.2, 'kind': 'buoy'},
           {'name': 'Start mark', 'x': 0, 'z': -70, 'y': 2.2, 'kind': 'buoy'}, {'name': 'Spectator fleet', 'x': 209, 'z': -216, 'y': 4.2, 'kind': 'boat'},
           {'name': 'Pigeon Key south beach', 'x': -1440, 'z': 1398, 'y': 2.6, 'kind': 'shore'}, {'name': 'Atlantic turn mark', 'x': -1163, 'z': 3040, 'y': 2.2, 'kind': 'buoy'}]
    data = surveyed('bridges')
    # Name, bridge, a point near it, metres to the side of the middle of the road (positive = Atlantic side), height over the crown.
    for name, bridge, x, z, side, up in (('High arch, Gulf side', 'new', -2850, 1830, -5.4, 1.7), ('High arch, Atlantic side', 'new', -2900, 1846, 5.4, 1.7),
                                         ('Old swing span', 'old', -2880, 1690, -3.2, 1.7), ('Knights Key Channel bridge', 'old', 470, 1060, 3.2, 1.7)):
        if data:
            line = np.array(data[bridge]['line'])
            i = int(np.clip(np.argmin(np.hypot(line[:, 0] - x, line[:, 2] - z)), 1, len(line) - 2))
            dx, dz = line[i + 1, [0, 2]] - line[i - 1, [0, 2]]
            south = np.array([-dz, dx]) / np.hypot(dx, dz)
            south = south if south[1] > 0 else -south
            out.append({'name': name, 'x': round(float(line[i, 0] + side * south[0]), 1), 'z': round(float(line[i, 2] + side * south[1]), 1),
                        'y': round(float(line[i, 1] + up), 1), 'kind': 'bridge'})
    return out


def buoyage(reach=1500):
    """Channel marks near the course with their real names, for the chart in the cockpit."""
    near = lambda m: np.hypot(AT['line'][:, 0] - m['x'], AT['line'][:, 1] - m['z']).min() < reach
    return [{'x': round(m['x'], 1), 'z': round(m['z'], 1), 'name': m['name'], 'number': m['number'], 'colour': m['colour'],
             'shape': m['shape'], 'kind': 'channel'} for m in surveyed('marks') or [] if near(m)]


def chart():
    line = C.line_through(LINE, 100)
    gates = []
    for i, (x, z, half, *clear) in enumerate(GATES):
        near = np.argmin(np.hypot(line['x'] - x, line['z'] - z))
        gates.append([x, z, float(np.radians(OPENING[i]) if i in OPENING else line['heading'][near]), half, *clear])
    return {'start': {'x': 0, 'z': 0, 'heading': gates[0][2]}, 'laps': 2, 'length': float(line['length']), 'gates': gates,
            'line': np.round(np.stack([line['x'], line['z']], 1), 1).tolist(),
            'names': [[-1470, 1280, 'Pigeon Key', 'island'], [2000, 1000, 'Knight Key', 'island'], [-2873, 1839, 'Moser Channel', 'channel'],
                      [3700, 2300, 'Boot Key', 'island'], [500, 1700, 'Knights Key Channel', 'channel'], [4300, 200, 'Marathon', 'town'],
                      [-700, 1240, 'Seven Mile Bridge', 'bridge']],
            'marks': buoyage(), 'solids': solids(), 'lines': outlines(), 'cameras': cameras(), 'credit': 'NOAA NGS, NOAA NCEI CUDEM. © OpenStreetMap contributors',
            'heights': R.Grid(BED[0], BED[1], 16.0, R.shrink(bed_heights(), 4))}
