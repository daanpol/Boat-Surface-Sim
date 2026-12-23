"""Lake Como between Varenna, Bellagio, Menaggio, Tremezzo and Villa del Balbianello.

Inputs: geo/como/raw (5 m terrain and land survey of Regione Lombardia, Copernicus GLO-30, Sentinel-2, OpenStreetMap) and
geo/como/processed (lake outline, shoreline types). See design/geo-como.md. The parts live in tools/geo/como.
"""
import numpy as np
import shapely
from lib import raster as R, tiles as T
from como import cover, flora, route, terrain, towns, view
from como.survey import Survey

ID, TITLE = 'como', 'Lake Como'
FRAME = terrain.FRAME
LEVEL = 'y = height above sea level - 198.0 m, the usual summer level of the lake'
LINE = route.LINE
GROUND = {'base': 'grass', 'cover': ['litter', 'asphalt', 'sand', 'canopy'], 'steep': 'limestone', 'shore': 'gravel'}
CREDITS = ['Terrain and land survey: Regione Lombardia, DTM 5x5 (2015) and Database Geo-Topografico, CC BY 4.0, modified',
           'Far terrain: Copernicus DEM GLO-30, (c) DLR e.V. 2010-2014 and (c) Airbus Defence and Space GmbH 2014-2018, '
           'provided under COPERNICUS by the European Union and ESA, all rights reserved',
           'Ground colour contains modified Copernicus Sentinel data 2023-2026',
           'Map data: OpenStreetMap contributors, ODbL']
EXTRA = {'canopy': True, 'sun': {'lat': 45.9874, 'lon': 9.2602, 'day': '2026-06-21', 'zone': 2, 'north': -.18}}
PLANT_Y_STEP = 10
ORTHO_QUALITY = 74
COVER_QUALITY = 42
BED = (-6920.0, -5520.0, 10240.0)          # north-west corner and side of the lake bed square
AT = {}


def prepare(raw, work):
    AT.update(raw=raw, work=work)
    survey = AT['survey'] = Survey(work, raw)
    AT['terrain'] = terrain.Terrain(raw, work, survey)
    AT['paint'] = cover.Paint(raw, work, survey, AT['terrain'], LINE)
    file = work / 'seen.npz'
    if not file.exists():
        eyes = view.eyes(LINE)
        near = AT['terrain'].bare((-14000.0, -14000.0, 12000.0, 12000.0), 20.0)
        far = AT['terrain'].bare((-51200.0, -59200.0, 47200.0, 39200.0), 100.0)
        far.data[:] = np.maximum(far.data, 0)
        a, b = view.seen(near, eyes, 16000, 20), view.seen(far, eyes[::4], 58000, 100)
        np.savez_compressed(file, near=a.data, far=b.data)
    d = np.load(file)
    AT['seen'] = [R.Grid(-14000.0, -14000.0, 20.0, d['near']), R.Grid(-51200.0, -59200.0, 100.0, d['far'])]


def distance(x, z, size):
    """From the cruise line to a square."""
    dx = np.maximum(0, np.maximum(x - LINE[:, 0], LINE[:, 0] - x - size))
    dz = np.maximum(0, np.maximum(z - LINE[:, 1], LINE[:, 1] - z - size))
    return float(np.hypot(dx, dz).min())


def visible(x, z, size):
    """Share of a square that is seen from the cruise."""
    for g in AT['seen']:
        a, b, c, d = g.rect
        if x >= a and z >= b and x + size <= c and z + size <= d:
            return float(g.window(x, z, x + size, z + size).data.mean())
    return float(AT['seen'][1].window(x, z, x + size, z + size).data.mean()) if x < 47200 and z < 39200 and x + size > -51200 and z + size > -59200 else 0.0


def dry(x, z, size):
    """Is there any land in the square?"""
    return not shapely.contains(AT['survey'].lake, shapely.box(x, z, x + size, z + size))


def roots():
    return [(-24576.0 + i * 16384, -57344.0 + j * 16384, 16384.0) for i in range(-1, 4) for j in range(6)]


def split(x, z, size):
    if size <= 8192 and not dry(x, z, size):
        return 'skip'
    share = visible(x, z, size)
    if share < .002:
        return 'skip'
    d = distance(x, z, size)
    # Metres per colour texel that the distance deserves. There is no finer photo of this place than 10 m, the shader
    # adds the structure, so the pages may stay coarse. Squares that are mostly hidden wait one level.
    texel = max(1.0, d / 340) * (1 if share > .12 else 1.8)
    return 'split' if size / 496 > texel * 1.42 and size > 256 else 'keep'


def error(x, z, size):
    return float(np.clip(.07 + distance(x, z, size) * 5e-4, .07, 16))


def step(x, z, size):
    """Height step in cm: less than the triangle error, coarse enough for the 2,000 m of a far tile."""
    return int(np.clip(round(100 * error(x, z, size) / 1.6), 3, 400))


def flags(x, z, size):
    return (T.NO_SHADOW if distance(x, z, size) > 2500 else 0)


def heights(rect, cell):
    """Ground, lake bed and, beyond the single plants, the crowns of the forest."""
    ground = AT['terrain'].heights(rect, cell)
    return ground.like(ground.data + AT['paint'].lift(rect, cell))


def ground(rect, cell):
    return AT['paint'].ground(rect, cell)


def plants():
    return flora.plants(AT['survey'], AT['terrain'], AT['paint'], LINE)


def lists():
    return towns.lists(AT['survey'], AT['terrain'], LINE, AT['raw'], AT['work'])


def bed_heights():
    """The flanks of the lake on 5 m cells."""
    x, z, span = BED
    return AT['terrain'].heights((x, z, x + span, z + span), 5.0, 120.0).data


def bed():
    x, z, span = BED
    h = bed_heights()
    gx, gz = np.meshgrid(*(a + (np.arange(2048) + .5) * 5 for a in (x, z)))
    mix = cover.noise(gx, gz, 40, 31)
    kind = np.zeros(h.shape + (4,), np.float32)
    kind[..., 0], kind[..., 1] = .30 * mix, .30 + .35 * R.smoothstep(-h, 1, 5)
    kind[..., 2] = 1 - kind[..., 0] - kind[..., 1]
    # The evening breeze: ripples everywhere, quiet water along the banks.
    lee = R.smoothstep(R.shrink(AT['terrain'].offshore((x, z, x + span, z + span), 5.0).data, 8), 0, 160)
    return {'x': x + span / 2, 'z': z + span / 2, 'span': span, 'heights': h, 'kind': kind, 'shelter': .45 + .55 * lee}


# x, z, name, kind and one line of fact for the caption (at most 30 characters).
NAMES = [(2250, -2960, 'Varenna', 'town', 'First mentioned in 769'), (2600, -2690, 'Villa Monastero', 'villa', 'Convent, 12th century'),
         (2495, -3024, 'Castello di Vezio', 'villa', 'Medieval watchtower'), (860, -930, 'Punta Spartivento', 'cape', 'Where the lake divides'),
         (560, -480, 'Bellagio', 'town', 'Between two arms of the lake'), (-88, 497, 'Villa Melzi', 'villa', 'Villa, 1810'),
         (-694, 934, 'San Giovanni', 'town', 'Hamlet of Bellagio'), (-1822, -314, 'Villa Carlotta', 'villa', 'Villa, about 1690'),
         (-2008, -151, 'Grand Hotel Tremezzo', 'villa', 'Hotel, 1910'), (-2669, 160, 'Tremezzo', 'town', 'Church of San Lorenzo'),
         (-1300, -4000, 'Menaggio', 'town', 'Port on the west shore'), (-1300, -900, 'Cadenabbia', 'town', 'Car ferry to Bellagio'),
         (-4350, 1150, 'Lenno', 'town', 'Bay of Venus'), (-4008, 2062, 'Villa del Balbianello', 'villa', 'Villa, 1787'),
         (-6034, 2101, 'Isola Comacina', 'island', 'The only island of the lake')]
CAMERAS = [('Varenna', 2142, -3052, 3.4, 40, 'shore'), ('Bellagio pier', 452, -436, 3.2, 42, 'pier'), ('San Giacomo', 566, -500, 41, 34, 'shore'), ('Villa del Balbianello', -3988, 2070, 17, 40, 'shore'),
           ('Punta Spartivento', 838, -968, 3.0, 45, 'shore'), ('Villa Carlotta', -1762, -262, 3.4, 42, 'shore')]


def chart():
    x, z, span = BED
    return {'start': route.START, 'laps': 0, 'gates': [], 'line': np.round(LINE[::4], 1).tolist(), 'length': 10.0 * (len(LINE) - 1),
            'names': [list(n) for n in NAMES], 'marks': [],
            'cameras': [dict(name=n, x=a, z=b, y=y, fov=f, kind=k) for n, a, b, y, f, k in CAMERAS],
            'credit': 'Regione Lombardia CC BY 4.0, OpenStreetMap',
            'heights': R.Grid(x, z, 20.0, R.shrink(bed_heights(), 4))}
