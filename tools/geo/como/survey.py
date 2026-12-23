"""Land survey of the lake towns in world metres.

Sources: Database Geo-Topografico of Regione Lombardia (1:2000, CC BY 4.0), one GeoPackage per municipality, and
OpenStreetMap (ODbL) where the survey ends. Reading takes minutes, so the result is kept in <work>/survey.pkl.
"""
import collections, json, pickle, sqlite3
import numpy as np
import shapely
from pyproj import Transformer
from rasterio.features import rasterize
from rasterio.transform import Affine
from shapely import wkb

E0, N0, LAKE = 519700.0, 5092250.0, 198.0
BOX = shapely.box(-8200, -7000, 5200, 4600)
# Painted in this order, the later class lies on top.
CLASSES = ['wood', 'scrub', 'pasture', 'meadow', 'garden', 'orchard', 'olive', 'works', 'rock', 'beach', 'yard', 'track', 'paving', 'road', 'rail',
           'building', 'pool']
STOREYS_ONLY = {'TREMEZZINA', 'MENAGGIO', 'SALA_COMACINA', 'COLONNO'}     # heights there are classes 3, 6, 9 m


def _geometry(blob):
    if blob is None:
        return None
    return wkb.loads(blob[8 + {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}[blob[3] >> 1 & 7]:])


def local(g):
    """UTM to world. The z of the survey becomes height above the lake."""
    def move(c):
        c = c.copy()
        c[:, 0] -= E0
        c[:, 1] = N0 - c[:, 1]
        if c.shape[1] > 2:
            c[:, 2] -= LAKE
        return c
    return shapely.transform(g, move, include_z=shapely.has_z(g))


class Package:
    def __init__(self, file):
        self.name, self.db = file.parent.name, sqlite3.connect(file)
        self.tables = {r[0] for r in self.db.execute('select table_name from gpkg_contents')}

    def rows(self, sql):
        cursor = self.db.execute(sql)
        names = [d[0] for d in cursor.description]
        for r in cursor:
            row = dict(zip(names, r))
            g = _geometry(row.pop('Shape'))
            if g is not None:
                g = local(g)
                if g.intersects(BOX):
                    yield row, g


GROUND = [
    ('BOSCO', 'select Shape,BOSCO_TY t from BOSCO', lambda t: 'wood'),
    ('PS_INC', 'select Shape,PS_INC_TY t from PS_INC', lambda t: 'scrub' if t in ('04', '95', '0101') else 'pasture'),
    ('CL_AGR', 'select s.Shape,c.CL_AGR_TY t from CL_AGR c join CL_AGR_CL_AGR_SUP s on s.CLASSREF=c.CLASSID',
     lambda t: {'01': 'orchard', '02': 'orchard', '04': 'olive', '05': 'meadow'}.get(t, 'garden')),
    ('AR_VRD', 'select s.Shape,c.AR_VRD_TY t from AR_VRD c join AR_VRD_AR_VRD_SUP s on s.CLASSREF=c.CLASSID',
     lambda t: {'02': 'meadow', '03': 'wood'}.get(t, 'garden')),
    ('F_NTER', 'select s.Shape,c.F_NTER_TY t from F_NTER c join F_NTER_F_NTER_SU s on s.CLASSREF=c.CLASSID',
     lambda t: {'01': 'rock', '05': 'rock', '06': 'rock', '09': 'beach', '16': 'beach'}.get(t, 'works')),
    ('AATT', 'select Shape,AATT_TY t from AATT', lambda t: 'yard'),
    ('AR_VMS', 'select s.Shape,c.AR_VMS_TY t from AR_VMS c join AR_VMS_AR_VMS_SUP s on s.CLASSREF=c.CLASSID', lambda t: 'track'),
    # Code 03 of the bed is a tunnel: nothing to see on the slope above it.
    ('AC_PED', 'select Shape,AC_PED_SED t from AC_PED_AC_PED_SUP_SR', lambda t: 'paving' if t != '03' else None),
    ('AC_VEI', 'select Shape,AC_VEI_SED t from AC_VEI_AC_VEI_SUP_SR', lambda t: 'road' if t != '03' else None),
    ('SD_FER', 'select Shape,SD_FER_SED t from SD_FER_SD_FER_SUP_SR', lambda t: 'rail' if t != '03' else None),
    ('ATTR_SP', 'select Shape,ATTR_SP_TY t from ATTR_SP', lambda t: 'pool' if t == '01' else None),
    ('UN_VOL', "select Shape,'' t from UN_VOL", lambda t: 'building')]
HOUSE = {'01': 'house', '02': 'house', '04': 'villa', '05': 'house', '07': 'tower', '08': 'shed', '09': 'shed', '10': 'castle', '11': 'church',
         '18': 'house', '19': 'hall', '95': 'house'}
ANNEX = {'05': 'gate', '18': 'chapel', '04': 'chapel', '07': 'garage'}


def _pick(tree, types, point):
    hit = tree.query(point, predicate='intersects') if tree else ()
    return types[hit[0]] if len(hit) else None


def _footprints(p, main):
    """Polygons of buildings or annexes with their type."""
    t = 'EDIFC' if main else 'EDI_MIN'
    if t not in p.tables:
        return None, []
    rows = list(p.rows(f'select e.{t}_TY t,m.Shape from {t} e join {t}_CR_EDF_IS m on m.CLASSREF=e.CLASSID'))
    return shapely.STRtree([shapely.force_2d(g) for _, g in rows]) if rows else None, [r['t'] for r, _ in rows]


def _survey(files):
    ground, things = collections.defaultdict(list), collections.defaultdict(list)
    for file in files:
        p = Package(file)
        for table, sql, kind in GROUND:
            if table not in p.tables:
                continue
            try:
                for row, g in p.rows(sql):
                    if kind(row['t']):
                        ground[kind(row['t'])].append(shapely.force_2d(g))
            except sqlite3.OperationalError as e:
                print(p.name, table, e)
        main, main_type = _footprints(p, True)
        small, small_type = _footprints(p, False)
        for row, g in p.rows('select UN_VOL_AV h,UN_VOL_POR porch,Shape from UN_VOL'):
            for q in shapely.get_parts(g):
                if q.area < 2:
                    continue
                at = q.representative_point()
                kind = _pick(main, main_type, at)
                kind = HOUSE.get(kind, 'house') if kind else ANNEX.get(_pick(small, small_type, at), 'annex')
                z = shapely.get_coordinates(q, include_z=True)[:, 2]
                base = float(np.min(z)) if np.isfinite(z).all() and np.min(z) > -20 else None
                things['house'].append((shapely.force_2d(q), dict(kind=kind, h=float(row['h'] or 0), base=base, porch=row['porch'], town=p.name,
                                                                 storeys=p.name in STOREYS_ONLY)))
        for table, sql, name in [
                ('ALBERO', 'select ALBERO_TY t,Shape from ALBERO', 'tree'), ('PALO', 'select * from PALO', 'pole'), ('TRALIC', 'select t.*,b.Shape from TRALIC t join TRALIC_TRAL_BAS b on b.CLASSREF=t.CLASSID', 'pylon'),
                ('EL_DIV', 'select EL_DIV_TY t,Shape from EL_DIV', 'divide'), ('FIL_AL', 'select FIL_AL_TY t,FIL_AL_FUN f,Shape from FIL_AL', 'row'),
                ('TR_ELE', 'select TR_ELE_TY t,Shape from TR_ELE', 'wire'), ('MN_ARR', 'select MN_ARR_TY t,Shape from MN_ARR', 'fitting'),
                ('MU_SOS', 'select m.MSOS_TY t,s.Shape from MU_SOS m join MU_SOS_MSOS_SUP s on s.CLASSREF=m.CLASSID', 'wall'),
                ('MU_DIV', 'select s.Shape from MU_DIV_MU_DIV_SUP s', 'divide_wall'), ('PT_QUO', 'select Shape from PT_QUO', 'height'),
                ('OP_POR', 'select o.OPPR_TY t,s.Shape from OP_POR o join OP_POR_OPPR_SUP s on s.CLASSREF=o.CLASSID', 'pier')]:
            if table not in p.tables:
                continue
            try:
                for row, g in p.rows(sql):
                    things[name].append((g, {k: v for k, v in row.items() if k in ('t', 'f') or k.endswith('_TY')} | {'town': p.name}))
            except sqlite3.OperationalError as e:
                print(p.name, table, e)
        print(p.name, 'read', flush=True)
    return dict(ground), dict(things)


OSM = {'natural': {'wood': 'wood', 'scrub': 'scrub', 'grassland': 'pasture', 'bare_rock': 'rock', 'scree': 'rock', 'beach': 'beach'},
       'landuse': {'forest': 'wood', 'meadow': 'meadow', 'grass': 'garden', 'orchard': 'orchard', 'vineyard': 'orchard', 'farmland': 'meadow', 'residential': 'garden'},
       'leisure': {'garden': 'garden', 'park': 'garden', 'swimming_pool': 'pool'}}


def _street_map(file):
    """Polygons, lines and points of OpenStreetMap that the survey lacks."""
    move = Transformer.from_crs(4326, 32632, always_xy=True)
    ground, things = collections.defaultdict(list), collections.defaultdict(list)
    for e in json.load(open(file, encoding='utf-8'))['elements']:
        tags = e.get('tags', {})
        if e['type'] == 'node':
            x, y = move.transform(e['lon'], e['lat'])
            g = shapely.Point(x - E0, N0 - y)
        elif e['type'] == 'way' and len(e.get('geometry', ())) > 1:
            c = np.stack(move.transform([q['lon'] for q in e['geometry']], [q['lat'] for q in e['geometry']]), 1)
            c = np.stack([c[:, 0] - E0, N0 - c[:, 1]], 1)
            closed = len(c) > 3 and np.allclose(c[0], c[-1])
            g = shapely.make_valid(shapely.Polygon(c)) if closed and 'highway' not in tags else shapely.LineString(c)
        else:
            continue
        if not g.intersects(BOX):
            continue
        kind = next((OSM[k][tags[k]] for k in OSM if tags.get(k) in OSM[k]), None)
        if kind and g.geom_type in ('Polygon', 'MultiPolygon'):
            ground[kind].append(g)
        for key in ('highway', 'route', 'man_made', 'amenity', 'tourism', 'historic', 'building', 'barrier', 'natural', 'leisure', 'place'):
            if key in tags and tags.get(key) not in ('wood', 'residential_area'):
                things['osm_' + key].append((g, tags))
                break
    return dict(ground), dict(things)


class Survey:
    def __init__(self, work, raw):
        cache = work / 'survey.pkl'
        if not cache.exists():
            work.mkdir(parents=True, exist_ok=True)
            data = {'dbt': _survey(sorted((raw / 'dbgt').glob('*/dbgt.gpkg'))), 'osm': _street_map(raw / 'osm_core.json')}
            cache.write_bytes(pickle.dumps(data, protocol=5))
        data = pickle.loads(cache.read_bytes())
        self.ground, self.things = data['dbt']
        self.osm_ground, self.osm_things = data['osm']
        self.lake = lake(raw.parent / 'processed' / 'lake_utm32.wkb')
        self._trees = {}

    def _index(self, source, kind):
        key = source, kind
        if key not in self._trees:
            polygons = (self.ground if source == 'dbt' else self.osm_ground).get(kind, [])
            self._trees[key] = shapely.STRtree(polygons), np.array(polygons, object)
        return self._trees[key]

    def classes(self, rect, cell):
        """Grid of class numbers: 0 = nothing mapped, 1 + index in CLASSES."""
        x0, z0, x1, z1 = rect
        shape = round((z1 - z0) / cell), round((x1 - x0) / cell)
        out, at = np.zeros(shape, np.uint8), Affine(cell, 0, x0, 0, cell, z0)
        window = shapely.box(*rect)
        for source in ('osm', 'dbt'):
            for k, kind in enumerate(CLASSES):
                tree, polygons = self._index(source, kind)
                hits = tree.query(window)
                if len(hits):
                    rasterize([(g, k + 1) for g in polygons[np.sort(hits)]], out=out, transform=at)
        return out


def lake(file):
    g = shapely.transform(wkb.loads(file.read_bytes()), lambda c: np.stack([c[:, 0] - E0, N0 - c[:, 1]], 1))
    g = shapely.simplify(g, .1)
    return shapely.Polygon(g.exterior, [r for r in g.interiors if shapely.Polygon(r).area > 150])
