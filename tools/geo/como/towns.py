"""Everything man-made round the cruise as lists for src/world/structures.js: houses, walls, quays, jetties, lamps, poles, bells."""
import json
import numpy as np
import shapely
from scipy.spatial import cKDTree
from pyproj import Transformer
from lib import raster as R
from .survey import E0, N0

# Plaster colours measured in photographs of Varenna, Bellagio and Tremezzo, sRGB.
PALETTE = ['#e8c982', '#d9a24f', '#e3b566', '#c98a45', '#f0dcae', '#ead2a0', '#efe3c6', '#f4eee0', '#e2c9ab', '#d8b08c', '#cf8f6a', '#c5704c', '#b8573f', '#8f3b34',
           '#d99f86', '#e6bba6', '#cbb79a', '#b7a78e', '#9d9384', '#d5cbb6', '#c7a96b', '#b98f5a', '#e9e4d8', '#a8967c']
STRONG = {0: 2, 1: 4, 2: 4, 3: 3, 4: 2, 8: 2, 9: 2, 10: 3, 11: 3, 12: 3, 13: 3, 14: 3, 16: 1, 17: 1, 18: 1, 20: 2}          # Varenna, the old cores
MILD = {0: 3, 2: 2, 4: 4, 5: 4, 6: 5, 7: 4, 8: 4, 9: 2, 15: 2, 16: 2, 19: 3, 20: 1, 22: 4, 1: 1, 10: 1, 14: 1, 23: 1}
ROOFS = ['#a5593d', '#b06a4c', '#8f4f3a', '#9b6248', '#b87a5c', '#86503f']
BELLS = [('San Giorgio, Varenna', 2290, 48, -2944), ('San Giacomo, Bellagio', 580, 42, -502), ('San Giovanni', -694, 34, 934), ('San Lorenzo, Tremezzo', -2669, 30, 160),
         ("Sant'Abbondio, Mezzegra", -3935, 100, 114), ('Santo Stefano, Menaggio', -1290, 45, -4066), ('Santa Maria Maddalena, Ossuccio', -5677, 28, 1792)]
FAR = 2600.0            # houses beyond this distance from the cruise are part of the ground colour


def _linear(hexa):
    return [round(float(v), 4) for v in R.to_linear(np.array([int(hexa[i:i + 2], 16) for i in (1, 3, 5)]))]


def _landmarks(work):
    """What structures-como models by hand: outlines and points of the volumes it replaces."""
    file = work / 'structures-landmarks.json'
    if not file.exists():
        return [], np.zeros((0, 2)), {}
    data = json.loads(file.read_text(encoding='utf-8'))
    outlines, points = [], []
    for item in data.get('items', []):
        if len(item.get('outline', [])) >= 6:
            outlines.append(shapely.Polygon(np.reshape(item['outline'], (-1, 2))).buffer(.3))
        for r in item.get('replaces', []):
            at = r[-2:] if isinstance(r, list) else (r.get('x'), r.get('z')) if isinstance(r, dict) else None
            if at and None not in at:
                points.append(at)
    return outlines, np.array(points).reshape(-1, 2), data


def _hotels(survey):
    out = []
    for g, tags in survey.osm_things['osm_tourism']:
        if tags.get('tourism') in ('hotel', 'guest_house'):
            c = g.centroid
            out.append((c.x, c.y))
    return cKDTree(out)


def houses(survey, terrain, line, work):
    rng = np.random.default_rng(3)
    outlines, points, _ = _landmarks(work)
    cut, hotels, to_line = shapely.STRtree(outlines) if outlines else None, _hotels(survey), cKDTree(line)
    rows = survey.things['house']
    centre = np.array([(g.centroid.x, g.centroid.y) for g, _ in rows])
    d = to_line.query(centre)[0]
    shore = shapely.distance(survey.lake, shapely.points(centre))
    ground = terrain.bare((-7600., -6400., 4680., 3840.), 5.)
    sizes = np.array([g.area for g, _ in rows])
    dense = np.array([len(n) for n in cKDTree(centre).query_ball_point(centre, 25)])
    pick = lambda table, r: list(table)[int(np.searchsorted(np.cumsum(list(table.values())) / sum(table.values()), r))]
    out = []
    for i, (g, facts) in enumerate(rows):
        if d[i] > FAR or shore[i] > 1100 or sizes[i] < (9 if d[i] < 500 else 24 if d[i] < 1200 else 45):
            continue
        at = g.representative_point()
        if cut is not None and len(cut.query(shapely.Point(centre[i]), predicate='intersects')):
            continue
        if len(points) and shapely.contains_xy(g, points[:, 0], points[:, 1]).any():
            continue
        ring = shapely.get_coordinates(shapely.simplify(g.exterior, .22))[:-1]
        if len(ring) < 3:
            continue
        if shapely.is_ccw(g.exterior):             # z points south: seen from above the ring turns the other way round
            ring = ring[::-1]
        corners = ground.sample(ring[:, 0], ring[:, 1], 1)
        y = float(min(corners.min(), facts['base'] if facts['base'] is not None else 1e9))
        kind, area = facts['kind'], sizes[i]
        # One colour and one height for the whole of a small neighbourhood would look dull, chance is tied to the place.
        r = np.random.default_rng(abs(int(centre[i, 0] * 10)) * 7919 + abs(int(centre[i, 1] * 10)))
        hotel = area > 140 and hotels.query(centre[i])[0] < 14 + .3 * np.sqrt(area)
        h = facts['h']
        if facts['storeys']:
            core = dense[i] > 9
            h = {3: 3.1, 6: 6.2}.get(round(h), 0) or float(np.clip(9.0 + .012 * min(area, 420) + (1.6 if core else 0) + (1.5 if shore[i] < 90 else 0) + r.normal(0, 1.1), 8.6, 17.5))
            if hotel:
                h = max(h, 13.5 + 4 * r.random())
            if kind == 'tower':
                h = max(h, 21 + 6 * r.random())
        h = max(2.3, h)
        use = {'annex': 'shed', 'gate': 'shed', 'chapel': 'church', 'hall': 'hotel', 'castle': 'tower'}.get(kind, kind)
        if hotel and use in ('house', 'villa'):
            use = 'hotel'
        box = shapely.get_coordinates(shapely.minimum_rotated_rectangle(g))
        a, b = sorted((np.hypot(*(box[1] - box[0])), np.hypot(*(box[2] - box[1]))))
        roof = 'flat' if (use in ('shed', 'garage') and (h < 4 and r.random() < .55)) or area > 900 and r.random() < .5 else 'gable' if use == 'shed' or (b > 1.5 * a and r.random() < .55) else 'hip'
        rise = 0 if roof == 'flat' else float(np.clip(.36 * a / 2 * (1.9 if use == 'tower' else 1), .5, 7 if use == 'tower' else 3.9))
        old = (centre[i, 0] > 1900 and centre[i, 1] < -2600) or dense[i] > 12
        wall = pick(STRONG if old else MILD, r.random()) if use not in ('tower', 'church') else int(r.choice([16, 17, 18, 19, 6]))
        out.append({'p': np.round(ring, 1).ravel().tolist(), 'y': round(y, 1), 'h': round(h + float(max(0, (facts['base'] or y) - y)), 1), 'r': round(h + rise, 1), 'roof': roof, 'use': use,
                    'wall': wall, 'top': ROOFS[int(r.integers(len(ROOFS)))], 'lit': round(float({'hotel': .55, 'shed': 0, 'garage': 0, 'tower': 0, 'church': .1}.get(use, .32) * r.uniform(.5, 1.4)), 2),
                    'd': round(float(d[i]))})
    out.sort(key=lambda q: q['d'])
    return out


def _spine(polygon):
    """The middle line of a long thin polygon."""
    ring = shapely.get_coordinates(polygon.exterior)[:-1]
    far = np.linalg.norm(ring[:, None] - ring[None], axis=-1)
    a, b = sorted(np.unravel_index(far.argmax(), far.shape))
    one, two = shapely.LineString(ring[a:b + 1]), shapely.LineString(np.vstack([ring[b:], ring[:a + 1]])[::-1])
    n = max(2, int(round(one.length / 7)) + 1)
    t = np.linspace(0, 1, n)
    mid = (shapely.get_coordinates(shapely.line_interpolate_point(one, t, normalized=True)) + shapely.get_coordinates(shapely.line_interpolate_point(two, t, normalized=True))) / 2
    return shapely.get_coordinates(shapely.simplify(shapely.LineString(mid), .35))


def walls(survey, terrain, line, limit=620.0):
    to_line, out = cKDTree(line), []
    ground = terrain.bare((-7600., -6400., 4680., 3840.), 5.)
    for g, facts in survey.things['wall']:
        for q in shapely.get_parts(shapely.force_2d(g)):
            c = q.centroid
            if q.area < 1.2 or to_line.query((c.x, c.y))[0] > limit:
                continue
            p = _spine(q)
            if len(p) < 2 or np.linalg.norm(p[-1] - p[0]) < 2.5:
                continue
            t = np.gradient(p, axis=0)
            n = np.stack([-t[:, 1], t[:, 0]], 1) / np.maximum(np.linalg.norm(t, axis=1), 1e-6)[:, None]
            sides = [ground.sample(*(p + s * 2.6 * n).T, 1) for s in (1, -1)]
            low, high = float(np.minimum(*sides).min()), float(np.median(np.maximum(*sides)))
            if high < .4:
                continue
            high = min(max(high + .25, low + .9), low + 6)
            out.append({'p': np.round(p, 1).ravel().tolist(), 'y0': round(low - .4, 1), 'y1': round(high, 1), 'kind': 'dry'})
    return out


def quays(survey, raw, line, limit=1500.0):
    """The faces of the shore that are built: the lake outline between the kinds quay, wall and house."""
    shore = json.loads((raw.parent / 'processed' / 'como_shoreline.json').read_text())
    to_line, out = cKDTree(line), []
    for part in shore['lines']:
        p = np.reshape(part['xz'], (-1, 2))
        kind = np.array(list(part['kind'][:len(p)]))
        built = np.isin(kind, list('qwh'))
        # Close single gaps and drop crumbs of a few metres.
        built[1:-1] |= built[:-2] & built[2:]
        edge = np.flatnonzero(np.diff(np.concatenate([[0], built.astype(int), [0]])))
        for a, b in zip(edge[::2], edge[1::2]):
            q = p[a:min(b + 1, len(p))]
            if b - a < 3 or to_line.query(q[len(q) // 2])[0] > limit:
                continue
            q = shapely.get_coordinates(shapely.simplify(shapely.LineString(q), .25))
            out.append({'p': np.round(q, 1).ravel().tolist(), 'y0': -2.6, 'y1': 1.2, 'kind': 'quay' if (kind[a:b] == 'q').mean() > .4 else 'garden'})
    return out


def docks(survey, line, limit=2600.0):
    to_line, out = cKDTree(line), []
    for g, facts in survey.things['pier']:
        for q in shapely.get_parts(g):
            if to_line.query((q.centroid.x, q.centroid.y))[0] > limit or q.area < 4:
                continue
            z = shapely.get_coordinates(q, include_z=True)[:, 2]
            y = float(np.median(z)) if np.isfinite(z).all() and -1 < np.median(z) < 4 else 1.0
            out.append({'p': np.round(shapely.get_coordinates(shapely.simplify(shapely.force_2d(q), .2))[:-1], 1).ravel().tolist(), 'y': round(min(max(y, .55), 1.6), 2),
                        'kind': 'mole' if facts['t'] == '04' else 'jetty'})
    return out


def lamps(survey, terrain, raw, line):
    """Street lamps: the surveyed poles in the streets near the shore and a row along every paved quay."""
    to_line, out = cKDTree(line), []
    ground = terrain.bare((-7600., -6400., 4680., 3840.), 5.)
    inland = lambda p: shapely.distance(survey.lake, shapely.points(p))
    poles = np.array([(g.centroid.x, g.centroid.y) for g, _ in survey.things['pole']])
    keep = (to_line.query(poles)[0] < 2200) & (inland(poles) < 420)
    spots = list(poles[keep])
    shore = json.loads((raw.parent / 'processed' / 'como_shoreline.json').read_text())
    for part in shore['lines']:
        p = np.reshape(part['xz'], (-1, 2))
        kind = np.array(list(part['kind'][:len(p)]))
        t = np.gradient(p, axis=0)
        n = np.stack([-t[:, 1], t[:, 0]], 1) / np.maximum(np.linalg.norm(t, axis=1), 1e-6)[:, None]
        for i in range(0, len(p), 4):
            if kind[i] == 'q':
                side = [p[i] + s * 2.6 * n[i] for s in (1, -1)]
                spots.append(max(side, key=lambda q: float(inland(np.array([q]))[0])))
    spots = np.array(spots)
    spots = spots[(inland(spots) > .8) & (to_line.query(spots)[0] < 2600)]
    from .flora import _thin
    spots = spots[_thin(spots, 9, np.random.default_rng(5))]
    y = np.maximum(ground.sample(spots[:, 0], spots[:, 1], 1), 1.15)
    return [[round(float(a), 1), round(float(c) + 4.2, 1), round(float(b), 1)] for (a, b), c in zip(spots, y)]


def ferries(survey):
    """The real lines of the car ferry and of the fast boats, with their names."""
    out = []
    for g, tags in survey.osm_things['osm_route']:
        if tags.get('route') != 'ferry' or g.geom_type != 'LineString':
            continue
        p = shapely.get_coordinates(shapely.simplify(g, 2))
        out.append({'name': tags.get('name', ''), 'cars': tags.get('motorcar') == 'yes' or 'Traghetto' in tags.get('name', ''), 'p': np.round(p, 0).ravel().tolist()})
    return out


def lists(survey, terrain, line, raw, work):
    _, _, marks = _landmarks(work)
    made = {'palette': [_linear(c) for c in PALETTE], 'buildings': houses(survey, terrain, line, work), 'walls': quays(survey, raw, line) + walls(survey, terrain, line),
            'docks': docks(survey, line), 'lamps': lamps(survey, terrain, raw, line), 'ferries': ferries(survey), 'bells': [[x, y, z, n] for n, x, y, z in BELLS]}
    # In the order of the services in src/world/como/traffic.js.
    made['vessels'] = [['car_ferry', None, .2], ['car_ferry', None, .5], ['car_ferry', None, .8], ['hydrofoil', None, .4], ['passenger_boat', None, .6]]
    if marks:
        made['props'] = [[i['part'], i['x'], i['y'], i['z'], i['heading']] for i in marks.get('items', []) if i.get('part')] + marks.get('rows', [])
    return made
