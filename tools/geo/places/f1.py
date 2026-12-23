"""Blue Cypress Lake, Florida: old cypresses standing in the open lake before a fishing village, the course of the tunnel boats.

Inputs in geo/f1/raw: lidar_core (USGS Fort Drum survey of 2017), NAIP photos of 2025 and 2023, a wide photo of the lake.
See design/geo-florida.md.
"""
import json
import cv2
import numpy as np
from scipy import ndimage as nd
from lib import chart as C, crowns, florida as F, plants as P, raster as R, tiles as T
from lib.usgs import grid_max

ID, TITLE = 'f1', 'Blue Cypress Lake, Florida'
FRAME = R.Frame('EPSG:26917', (522260.0, 3066820.0))
WATER = 6.33                 # NAVD88 height of the lake in the lidar survey, 2017
LEVEL = 'y = NAVD88 - 6.33 m, the lake at the time of the 2017 survey'
GROUND = {'base': 'grass', 'cover': ['litter', 'asphalt', 'sand', 'mud'], 'steep': 'litter', 'shore': 'mud'}
CREDITS = ['Elevation, houses and tree heights: U.S. Geological Survey, 3D Elevation Program', 'Aerial photography: USDA NAIP']
EXTRA = {'canopy': True, 'sun': {'lat': 27.727, 'lon': -80.776, 'day': '2026-05-16', 'zone': -4, 'north': .10},
         'water': {'color': 'swamp', 'inshore': 'swamp'}}
ORTHO_QUALITY = 82
CORNER = (660.0, 880.0)      # the start line in the working map of the design, whose zero is E 521600, N 3067700


def local(points):
    return [(x - CORNER[0], z - CORNER[1], *more) for x, z, *more in points]


# Racing line. Down past the village docks, left and right through the gap into the cypress lagoon, out again by the grove,
# round the south hairpin, a fast chicane up the open lake and a stadium of two hairpins before the spectators.
LINE = local([(660, 880), (661, 950), (656, 1000), (636, 1040), (616, 1066), (612, 1092), (623, 1122), (643, 1165), (660, 1205), (664, 1240),
              (676, 1273), (706, 1293), (750, 1306), (800, 1340), (842, 1392), (888, 1420), (932, 1398), (944, 1345), (925, 1285), (898, 1215),
              (905, 1140), (930, 1060), (926, 980), (905, 900), (880, 815), (842, 772), (804, 795), (795, 860), (792, 930), (780, 975),
              (752, 985), (730, 960), (726, 890), (722, 815), (703, 772), (677, 784), (662, 825)])
GATES = local([(660, 880, 24), (656, 1000, 20), (626, 1055, 13), (617, 1108, 13), (652, 1187, 14), (664, 1240, 11), (728, 1299, 19), (842, 1392, 23),
               (944, 1345, 23), (898, 1215, 22), (930, 1060, 22), (905, 900, 23), (842, 772, 21), (793, 900, 21), (766, 985, 20), (726, 890, 21), (703, 772, 18)])
RECT = (-660.0, -880.0, 640.0, 1220.0)            # single trees, houses, ground from lidar
CELL = .5
BED = (-512.0, -896.0, 1536.0, 1152.0)
CLEAR = 7.5
AT = {}


def prepare(raw, work):
    AT.update(raw=raw, work=work, line=F.Line(LINE))
    file = work / 'masters.npz'
    if not file.exists():
        np.savez(file, **masters())
    with np.load(file) as m:
        AT.update({k: R.Grid(RECT[0], RECT[1], CELL, m[k]) for k in m.files})
    AT['away'] = AT['line'].grid(AT['canopy'])
    AT['far'] = wide()


def wide():
    """The lake and the country round it, 5 m cells. The photo with near infrared first, the older one round it."""
    rect = (-5200., -6800., 8400., 8200.)
    p = R.read(AT['raw'] / 'bluecypress_naip_3m_2025.tif', FRAME, rect, 5.0, (1, 2, 3, 4), nodata=0, fill=0).data
    p[p.max(-1) < 1] = (72, 86, 62, 120)
    return R.Grid(rect[0], rect[1], 5.0, p)


def masters():
    file = AT['raw'] / 'lidar_core.npz'
    canopy = F.canopy(file, FRAME, RECT, CELL, WATER)
    p = np.load(file)
    box, kind = FRAME.box(*RECT), p['classification']

    def count(k):
        s = kind == k
        return np.histogram2d(box[3] - p['y'][s], p['x'][s] - box[0], bins=canopy.shape, range=[[0, box[3] - box[1]], [0, box[2] - box[0]]])[0].astype(np.float32)
    ground, water = nd.gaussian_filter(count(2), 2.5), nd.gaussian_filter(count(9), 2.5)
    s = kind == 2
    low = -grid_max(p['x'][s], p['y'][s], -p['z'][s], box, 1.0)
    ok = np.isfinite(low)
    soil = R.fill_nearest(np.where(ok, low, 0), ok) - WATER
    soil = nd.zoom(nd.gaussian_filter(nd.median_filter(soil, 5), 1.2), 2, order=1)
    lake = F.despeckle(water > ground, 400)
    lake[:, int((60 - RECT[0]) / CELL):] = True    # east of the trees there is only the lake
    photo = R.read(AT['raw'] / 'bluecypress_naip_0p3m_2025.tif', FRAME, RECT, CELL, (1, 2, 3, 4), nodata=0, fill=0).data
    return {'canopy': canopy.data, 'soil': soil.astype(np.float32), 'lake': lake, 'photo': photo.astype(np.uint8)}


def surface():
    file = AT['work'] / 'surface.npy'
    if file.exists():
        return R.Grid(RECT[0], RECT[1], CELL, np.load(file))
    lake, soil = AT['lake'].data, AT['soil'].data
    rough, fine = F.noise(lake.shape, CELL, 14, 31), F.noise(lake.shape, CELL, 3, 32, 3)
    out = nd.distance_transform_edt(lake) * CELL
    x, _ = np.meshgrid(*AT['canopy'].centres())
    # A shelf in the lagoon and between the trees, then the flat floor of the lake eight feet down.
    trees = nd.gaussian_filter((AT['canopy'].data > 5).astype(np.float32) * lake, 14 / CELL)
    h = -.30 - 1.05 * R.smoothstep(out, 0, 11) - 1.15 * R.smoothstep(out, 60, 260) + .42 * R.smoothstep(trees, .02, .30) + .10 * rough + .04 * fine
    h = np.where(lake, h, np.maximum(soil, .02) + .03 * fine)
    h = nd.gaussian_filter(h, .8)
    h = np.where(lake, np.minimum(h, -1.35 + 2.4 * R.smoothstep(AT['away'].data, 7, 20)), h).astype(np.float32)
    np.save(file, h)
    return R.Grid(RECT[0], RECT[1], CELL, h)


def far_water(p):
    """Share of water in the wide photo: dark in the near infrared."""
    return R.smoothstep(p[..., 3] / np.maximum(p[..., :3].mean(-1), 1), 1.0, .78)


def heights(rect, cell):
    g = R.empty(rect, cell)
    x, z = np.meshgrid(*g.centres())
    inside = (x > RECT[0]) & (x < RECT[2]) & (z > RECT[1]) & (z < RECT[3])
    if 'surface' not in AT:
        AT['surface'] = surface()
    s = AT['surface']
    if cell > 1.5 * CELL:
        s = s.like(nd.uniform_filter(s.data, int(cell / CELL)))
    if inside.any():
        g.data[inside] = s.sample(x[inside], z[inside])
    if not inside.all():
        p = AT['far'].sample(x[~inside], z[~inside])
        wood = np.clip(12 + 3.5 * (86 - p[..., :3].mean(-1)) / 20 + 2 * F.noise(x.shape, cell, 60, 5)[~inside], 1.0, 19)
        field = (p[..., :3].mean(-1) > 118) | (p[..., 0] > p[..., 1] + 4)
        wood = np.where(field, .6, wood)
        w = far_water(p)
        g.data[~inside] = np.where((w > .5) | (x[~inside] > RECT[2]) & (x[~inside] < 3200) & (np.abs(z[~inside]) < 2500), -2.4, wood)
    return g


def roots():
    return [(-3072.0 + 4096 * i, -4096.0 + 4096 * j, 4096.0) for i in (0, 1, 2) for j in (-1, 0, 1, 2)]


def gap(x, z, size):
    p = AT['line'].xz
    return float(np.hypot(np.maximum(0, np.maximum(x - p[:, 0], p[:, 0] - x - size)), np.maximum(0, np.maximum(z - p[:, 1], p[:, 1] - z - size))).min())


def split(x, z, size):
    d = gap(x, z, size)
    inside = x < RECT[2] and x + size > RECT[0] and z < RECT[3] and z + size > RECT[1]
    if size > 1024 or (inside and size > 256):
        return 'split'
    if not inside:
        if size > 512 and d < 1500:
            return 'split'
        h = heights((x, z, x + size, z + size), size / 16).data
        return 'skip' if h.max() < 0 or d > 7000 else 'keep'
    if x >= 128:
        return 'skip'                              # open lake, the bed square knows its floor
    return 'split' if size > 128 and d < 90 and x + size > -260 else 'keep'


def error(x, z, size):
    return .04 if size <= 128 else .07 if size <= 256 else 1.0


def step(x, z, size):
    return 2 if size <= 256 else 20


def flags(x, z, size):
    outside = x + size <= RECT[0] or x >= RECT[2] or z + size <= RECT[1] or z >= RECT[3]
    return T.CANOPY | T.NO_SHADOW if outside else 0


MUD, DEEP, LITTER, LAWN, SHELL = (.115, .092, .060), (.055, .044, .028), (.070, .053, .031), (.062, .092, .028), (.42, .39, .33)


def ground(rect, cell):
    h = heights(rect, cell)
    x, z = np.meshgrid(*h.centres())
    seed = int(abs(rect[0]) * 7 + abs(rect[1]) * 13) % 10007
    a, b = F.noise(h.shape, cell, 6, seed), F.noise(h.shape, cell, 1.5, seed + 1, 3)
    photo = AT['photo'].sample(x, z).astype(np.float32)
    leaf = (photo[..., 3] - photo[..., 0]) / (photo[..., 3] + photo[..., 0] + 1)
    grey = photo[..., :3].mean(-1)
    village = AT['village'].sample(x, z)[..., None] if 'village' in AT else village_mask().sample(x, z)[..., None]
    # Yards and lanes of the village in their own colour, shell and sand where the photo is bright.
    open_ = R.smoothstep(AT['canopy'].sample(x, z), 2.4, 1.2)[..., None]
    bright = R.smoothstep(grey, 150, 200)[..., None] * R.smoothstep(leaf, .16, .05)[..., None]
    green = np.clip(.5 + .9 * leaf[..., None] + .25 * a[..., None], 0, 1)
    yard = np.array(LAWN) * green + np.array((.15, .13, .085)) * (1 - green)
    yard = yard * (1 - bright * open_) + np.array(SHELL) * (bright * open_)
    wild = np.array(LITTER) * (1 - .4 * green) + np.array(LAWN) * .4 * green
    dry = yard * village + wild * (1 - village)
    up = R.smoothstep(h.data, -.12, .10)[..., None]
    deep = R.smoothstep(-h.data, .5, 1.8)[..., None]
    wet = np.array(MUD) * (1 - deep) + np.array(DEEP) * deep
    colour = (wet * (1 - up) + dry * up) * np.clip(1 + .14 * a + .10 * b, .6, 1.45)[..., None]
    sand = bright * open_ * village
    cover = np.concatenate([up * (1 - village) * .85, 0 * up, up * sand, 1 - up], -1)
    out = (x < RECT[0]) | (x > RECT[2]) | (z < RECT[1]) | (z > RECT[3])
    if out.any():
        p = AT['far'].sample(x[out], z[out])
        colour[out] = np.maximum(R.to_linear(p[:, :3]) * (.60, .60, .40) - (.008, .008, .006), .012)
        cover[out] = 0
    return h.like(colour.astype(np.float32)), h.like(cover.astype(np.float32))


def village_mask():
    """Lanes and yards: the ground above the flood between the canals, and the park with the boat ramp."""
    g = AT['canopy']
    x, z = np.meshgrid(*g.centres())
    m = ((x < -105) & (z > -60) & (z < 145)) | ((x > -260) & (x < -145) & (z > -260) & (z < -50))
    AT['village'] = g.like(nd.gaussian_filter((m & ~AT['lake'].data).astype(np.float32), 3))
    return AT['village']


def bed():
    n = 1024
    h = heights(BED, 2.0)
    kind = np.zeros((n, n, 4), np.float32)
    away = nd.gaussian_filter((AT['canopy'].data > 4).astype(np.float32), 40)
    t = R.empty(BED, 8.0)
    tx, tz = np.meshgrid(*t.centres())
    inside = tx < RECT[2]
    lee = np.where(inside, AT['canopy'].like(R.smoothstep(away, .30, .02)).sample(tx, tz), 1)
    return {'x': (BED[0] + BED[2]) / 2, 'z': (BED[1] + BED[3]) / 2, 'span': BED[2] - BED[0], 'heights': h.data, 'kind': kind,
            'shelter': np.clip(.35 + .65 * lee, 0, 1).astype(np.float32), 'mud': [.10, .08, .05]}


# ---------------------------------------------------------------- plants

def trees():
    file = AT['work'] / 'trees.npz'
    if file.exists():
        with np.load(file) as t:
            return {k: t[k] for k in t.files}
    rng = np.random.default_rng(6)
    canopy = AT['canopy']
    roofs = R.Grid(canopy.x, canopy.z, CELL, roof_mask())
    x, z, h, r, area, _ = crowns.find(canopy.like(np.where(roofs.data, 0, canopy.data)), lambda t: 1.1 + .14 * t)
    lake = AT['lake'].sample(x, z, 0) > .5
    village = village_mask().sample(x, z) > .4
    away = AT['line'].distance(x, z)
    leaf = AT['photo'].sample(x, z)
    bright = leaf[:, 1] > 118                      # the cypresses are yellow green in May, the other trees dark
    kind = np.where(lake, 'bald_cypress', np.where(village, 'live_oak', np.where(bright & (h > 7) | (rng.random(len(x)) < .55), 'bald_cypress', 'live_oak')))
    kind = np.where(~lake & (h < 5), 'bank_shrub', kind)
    kind = np.where(~lake & (h >= 5) & (rng.random(len(x)) < .13), 'sabal_palm', kind)
    kind = np.where(lake & (h < 4), 'cypress_stump', kind)
    kind = np.where(lake & (h >= 4) & (h < 6.5) & (r < .2 * h), 'cypress_snag', kind)
    keep = (h > 1.6) & np.where(np.isin(kind, ('cypress_stump', 'cypress_snag')), away > 13, away > CLEAR)
    keep &= ~(roofs.sample(x, z, 0) > .5)
    # Far inland nobody sees a single tree: thin the wood behind its edge.
    edge = nd.distance_transform_edt(~AT['lake'].data) * CELL
    deep = AT['lake'].like(edge.astype(np.float32)).sample(x, z)
    keep &= (deep < 130) | (rng.random(len(x)) < .55)
    for i in np.flatnonzero(~keep & (h > 6) & (away < CLEAR)):
        print(f'  tree {h[i]:.1f} m at {x[i]:.1f}, {z[i]:.1f} stands on the line and was left out')
    out = P.columns(x[keep], z[keep], h[keep], kind[keep], rng)
    np.savez(file, **out)
    return out


def understory():
    rng = np.random.default_rng(7)
    if 'surface' not in AT:
        AT['surface'] = surface()
    s, away = AT['surface'], AT['away'].data
    h, canopy, lake, photo = s.data, AT['canopy'].data, AT['lake'].data, AT['photo'].data
    x, z = np.meshgrid(*s.centres())
    clear = away > 15
    patch, small = F.noise(h.shape, CELL, 22, 41) > .05, F.noise(h.shape, CELL, 7, 42) > 0
    shore = nd.distance_transform_edt(~lake) * CELL
    off = nd.distance_transform_edt(lake) * CELL
    village = village_mask().data > .3
    # The rusty cloud round the outer trees in the photo is maidencane and bulrush.
    rusty = nd.gaussian_filter(((photo[..., 0] > photo[..., 2] + 2) & lake & (canopy < 3)).astype(np.float32), 3) > .5
    groups = []

    def add(name, where, density, low, high, spacing=0.0):
        a, b = F.scatter(s.like(where & clear), density, rng, spacing)
        groups.append(P.columns(a, b, rng.uniform(low, high, len(a)), name, rng))
    add('reeds', rusty & (x > -130) & patch, .20, 1.3, 2.1, .9)
    add('sawgrass', lake & (off < 7) & small & ~village, .22, 1.2, 1.9, .9)
    add('water_lily', lake & (off < 55) & (x < 25) & (z > 130) & (z < 560) & small & patch, .06, .05, .06, 2.2)
    add('spatterdock', lake & (off < 24) & small & ~patch & ~village, .10, .4, .65, 1.2)
    add('bank_shrub', ~lake & (shore < 14) & ~village & patch, .05, 1.4, 3.2, 1.7)
    add('tropic_shrub', ~lake & (shore < 9) & ~village & ~patch, .05, 1.2, 2.6, 1.7)
    add('lawn_edge', ~lake & (shore < 1.5) & village, .5, .2, .42)
    return groups


def plants():
    return F.known(P.join([trees()] + understory()))


# ---------------------------------------------------------------- village

def roof_mask():
    """Roofs: higher than a man, no leaves, flat on top."""
    if 'roofs' in AT:
        return AT['roofs']
    canopy, photo = AT['canopy'].data, AT['photo'].data.astype(np.float32)
    leaf = (photo[..., 3] - photo[..., 0]) / (photo[..., 3] + photo[..., 0] + 1)
    rough = nd.generic_gradient_magnitude(nd.median_filter(canopy, 3), nd.sobel) / 8
    calm = nd.uniform_filter((rough < .55).astype(np.float32), 5) > .55
    m = (canopy > 2.1) & (canopy < 8.5) & (leaf < .13) & calm
    m = nd.binary_opening(m, iterations=3)
    AT['roofs'] = F.despeckle(nd.binary_closing(m, iterations=2), 70)
    return AT['roofs']


def houses():
    """Every roof as its smallest rectangle, with floor, eaves and ridge from the lidar and the colour of the photo."""
    canopy, photo, soil = AT['canopy'].data, AT['photo'].data, AT['soil'].data
    label, n = nd.label(roof_mask())
    rows = []
    for i, where in enumerate(nd.find_objects(label), 1):
        m = label[where] == i
        if m.sum() * CELL ** 2 < 14:
            continue
        ys, xs = np.nonzero(m)
        (cx, cy), (w, l), angle = cv2.minAreaRect(np.stack([xs, ys], 1).astype(np.float32))
        w, l = (w + 1) * CELL, (l + 1) * CELL
        if min(w, l) < 2.6:
            continue
        fill = m.sum() * CELL ** 2 / (w * l)
        if fill < .5:
            continue
        x0, z0 = AT['canopy'].x + (where[1].start + cx + .5) * CELL, AT['canopy'].z + (where[0].start + cy + .5) * CELL
        t = np.radians(angle)
        k = .5 * np.sqrt(min(1, fill * 1.06))
        ring = [[round(float(x0 + a * w * k * np.cos(t) - b * l * k * np.sin(t)), 2), round(float(z0 + a * w * k * np.sin(t) + b * l * k * np.cos(t)), 2)]
                for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        tops = canopy[where][m]
        floor = float(np.median(soil[where][m]))
        wet = AT['lake'].data[where][m].mean() > .5
        roof = R.to_linear(np.median(photo[where][m][:, :3], 0)) * .72
        row = {'ring': ring, 'base': round(max(floor, .15) + .35, 2), 'eave': round(float(np.percentile(tops, 12)), 2), 'ridge': round(float(np.percentile(tops, 97)), 2),
               'roofColour': '#%02x%02x%02x' % tuple(R.to_srgb8(np.clip(roof, .04, .74))), 'd': round(float(AT['line'].distance(x0, z0)), 0)}
        if row['ridge'] - row['eave'] < .35:
            row['roof'] = 'flat' if min(w, l) > 9 else 'gable'
            row['ridge'] = round(row['eave'] + .4, 2)
        row['eave'] = max(row['eave'], round(row['base'] + 2.2, 2))
        row['ridge'] = max(row['ridge'], round(row['eave'] + .3, 2))
        if wet:
            row['use'] = 'boathouse'
        rows.append(row)
    return rows


def lists():
    rows = houses()
    return {'buildings': [r for r in rows if r.get('use') != 'boathouse'], 'boathouses': [r for r in rows if r.get('use') == 'boathouse']}


def chart():
    line = AT['line']
    at = C.line_through(LINE, 12)
    grid = R.Grid(BED[0], BED[1], 8.0, heights(BED, 8.0).data)
    return {'start': {'x': 0, 'z': 0, 'heading': line.gate(0, 0, 0)[2]}, 'laps': 3, 'length': float(line.at['length']),
            'gates': [line.gate(*g) for g in GATES], 'line': np.round(np.stack([at['x'], at['z']], 1), 1).tolist(),
            'solids': [], 'names': [[-300, 45, 'Blue Cypress Village', 'town'], [-40, 330, 'Cypress lagoon', 'channel']], 'marks': [], 'heights': grid}


def look(folder, out):
    from PIL import Image, ImageDraw
    s = AT['surface'].window(-420, -260, 320, 620)
    rgb = np.stack([np.interp(s.data, [-2.6, -1.4, -.5, -.05, 0, .5, 2], v) for v in ([10, 25, 60, 110, 60, 90, 170], [20, 40, 70, 95, 100, 120, 160], [45, 60, 70, 75, 45, 60, 130])], -1)
    im = Image.fromarray(rgb.astype(np.uint8))
    d = ImageDraw.Draw(im)
    at = lambda x, z: ((x - s.x) / CELL, (z - s.z) / CELL)
    for r in houses():
        d.polygon([at(*p) for p in r['ring']], outline=(255, 255, 255), fill=tuple(int(r['roofColour'][i:i + 2], 16) for i in (1, 3, 5)))
    t = trees()
    for x, z, k in zip(t['x'], t['z'], t['species']):
        d.point(at(x, z), fill={'bald_cypress': (240, 90, 60), 'live_oak': (60, 200, 60), 'sabal_palm': (250, 220, 80)}.get(k, (160, 160, 255)))
    d.line([at(*p) for p in AT['line'].xz], fill=(90, 255, 160))
    im.save(folder / 'surface.png')
    print(len(houses()), 'houses')
