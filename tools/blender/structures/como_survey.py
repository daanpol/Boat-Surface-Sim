"""What the official survey (Regione Lombardia, DBGT, CC-BY 4.0) knows about a landmark: volumes with heights,
walls, steps, piers. Prints them in the world frame of the lake and draws a plan to look at.

    geo/venv/Scripts/python tools/blender/structures/como_survey.py carlotta -1822 -314 70 --town TREMEZZINA

World frame: x = E - 519700, z = 5092250 - N (EPSG 32632), y = height above sea level - 198.
"""
import argparse
import json
import os
import sqlite3
import sys
from pathlib import Path

import numpy as np
import rasterio
import shapely
from PIL import Image, ImageDraw
from shapely import wkb

GEO = Path(os.environ.get('KEEL_GEO', 'C:/Claude Scratch/BoatSim/geo'))
E0, N0, LAKE = 519700., 5092250., 198.
# table with shapes, table with facts, colour of the plan, name
LAYERS = [('MU_SOS_MSOS_SUP', 'MU_SOS', 'MSOS_TY', (120, 90, 60), 'retaining wall'),
          ('MU_DIV_MU_DIV_SUP', 'MU_DIV', 'MU_DIV_CPE', (90, 90, 90), 'wall'),
          ('MAN_TR_MAN_TR_SUP', 'MAN_TR', 'MAN_TR_TY', (200, 120, 0), 'steps or ramp'),
          ('MN_MAU_MN_MAU_SUP', 'MN_MAU', 'MN_MAU_EX', (160, 0, 160), 'monument'),
          ('OP_POR_OPPR_SUP', 'OP_POR', 'OPPR_TY', (0, 90, 200), 'pier')]
LINES = [('EL_DIV', 'EL_DIV_TY', (150, 150, 150), 'fence'), ('BRK_LN', 'BRK_LN_TY', (210, 180, 150), 'break line'), ('MN_ARR', 'MN_ARR_TY', (160, 0, 160), 'arch')]


def geometry(b):
    env = (b[3] >> 1) & 7
    return wkb.loads(b[8 + {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}[env]:])


def rows(db, sql, box):
    """Rows whose shape touches the box. Shapes come back flat, with their mean height above the lake."""
    c = sqlite3.connect(db)
    try:
        cur = c.execute(sql)
    except sqlite3.OperationalError:
        return
    names = [d[0] for d in cur.description]
    for r in cur:
        d = dict(zip(names, r))
        b = d.pop('Shape')
        if b is None:
            continue
        g = geometry(b)
        z = shapely.get_coordinates(g, include_z=True)[:, 2]
        g = shapely.transform(shapely.force_2d(g), lambda p: np.stack([p[:, 0] - E0, N0 - p[:, 1]], 1))
        if g.intersects(box):
            z = z[np.isfinite(z) & (z > 150)]
            d['y'] = [round(float(v) - LAKE, 2) for v in (z.min(), z.max())] if len(z) else None
            yield d, g


def ground(x, z):
    with rasterio.open(GEO / 'como/raw/dtm5_rl_2015_24x20km.tif') as f:
        return round(float(next(f.sample([(x + E0, N0 - z)]))[0]) - LAKE, 1)


def survey(town, x, z, half):
    db = GEO / 'como/raw/dbgt' / town / 'dbgt.gpkg'
    box = shapely.box(x - half, z - half, x + half, z + half)
    out = []
    for d, g in rows(db, 'select CLASSID, UN_VOL_AV, UN_VOL_POR, UN_VOL_EX, UN_VOL_QE, Shape from UN_VOL', box):
        for q in getattr(g, 'geoms', [g]):
            c = q.representative_point()
            out.append(dict(layer='volume', id=d['CLASSID'], height=round(float(d['UN_VOL_AV'] or 0), 2), portico=d['UN_VOL_POR'], eaves=d['UN_VOL_QE'],
                            y=d['y'], ground=ground(c.x, c.y), area=round(q.area), at=[round(c.x, 1), round(c.y, 1)], shape=q))
    for shapes, facts, kind, colour, name in LAYERS:
        for d, g in rows(db, f'select f.CLASSID, f.{kind} as kind, s.Shape from {facts} f join {shapes} s on s.CLASSREF=f.CLASSID', box):
            for q in getattr(g, 'geoms', [g]):
                out.append(dict(layer=name, id=d['CLASSID'], kind=d['kind'], y=d['y'], area=round(q.area), shape=q, colour=colour))
    for table, kind, colour, name in LINES:
        for d, g in rows(db, f'select CLASSID, {kind} as kind, Shape from {table}', box):
            for q in getattr(g, 'geoms', [g]):
                out.append(dict(layer=name, id=d['CLASSID'], kind=d['kind'], y=d['y'], shape=q, colour=colour))
    return out


def lake():
    g = wkb.loads((GEO / 'como/processed/lake_utm32.wkb').read_bytes())
    return shapely.transform(shapely.force_2d(g), lambda p: np.stack([p[:, 0] - E0, N0 - p[:, 1]], 1))


def plan(items, x, z, half, out, scale):
    n = int(2 * half * scale)
    im = Image.new('RGB', (n, n), (244, 242, 236))
    d = ImageDraw.Draw(im)
    p = lambda c: [((a - x + half) * scale, (b - z + half) * scale) for a, b in np.asarray(c)[:, :2]]
    w = lake().intersection(shapely.box(x - half, z - half, x + half, z + half))
    for q in getattr(w, 'geoms', [w]):
        if q.geom_type == 'Polygon' and not q.is_empty:
            d.polygon(p(q.exterior.coords), fill=(190, 215, 232))
            for r in q.interiors:
                d.polygon(p(r.coords), fill=(244, 242, 236))
    for it in items:
        if it['layer'] == 'volume':
            h = it['height']
            d.polygon(p(it['shape'].exterior.coords), fill=(255, int(235 - min(h, 25) * 6), int(190 - min(h, 25) * 6)), outline=(60, 20, 0))
    for it in items:
        if it['layer'] != 'volume':
            s = it['shape']
            if s.geom_type == 'Polygon':
                d.polygon(p(s.exterior.coords), outline=it['colour'])
            else:
                d.line(p(s.coords), fill=it['colour'])
    for i, it in enumerate(items):
        if it['layer'] == 'volume' and it['area'] > 6:
            a, b = p([it['at']])[0]
            d.text((a - 10, b - 6), f"{i}:{it['height']:.0f}", fill=(0, 0, 160))
    step = 10 if half <= 80 else 50
    for k in range(int(np.ceil((x - half) / step)), int((x + half) // step) + 1):
        a = (k * step - x + half) * scale
        d.line([(a, 0), (a, 6)], fill=(0, 0, 0))
        if k % 2 == 0:
            d.text((a + 2, 6), str(k * step), fill=(0, 0, 0))
    for k in range(int(np.ceil((z - half) / step)), int((z + half) // step) + 1):
        a = (k * step - z + half) * scale
        d.line([(0, a), (6, a)], fill=(0, 0, 0))
        if k % 2 == 0:
            d.text((8, a - 5), str(k * step), fill=(0, 0, 0))
    im.save(out)


if __name__ == '__main__':
    a = argparse.ArgumentParser()
    a.add_argument('name'), a.add_argument('x', type=float), a.add_argument('z', type=float), a.add_argument('half', type=float)
    a.add_argument('--town', default='TREMEZZINA'), a.add_argument('--scale', type=float, default=0)
    a.add_argument('--min', type=float, default=8, help='smallest area to print')
    o = a.parse_args(sys.argv[1:])
    items = survey(o.town, o.x, o.z, o.half)
    work = GEO / 'como/work/survey'
    work.mkdir(parents=True, exist_ok=True)
    for i, it in enumerate(items):
        if it['layer'] == 'volume' and it['area'] >= o.min:
            s = shapely.simplify(it['shape'], .25)
            print(f"{i:3} {it['id']} h {it['height']:5.1f} por {it['portico']} qe {it['eaves']} y {it['y']} ground {it['ground']} area {it['area']:5} {[(round(p, 1), round(q, 1)) for p, q in s.exterior.coords[:-1]]}")
    plan(items, o.x, o.z, o.half, work / f'{o.name}.png', o.scale or max(2., 1100 / (2 * o.half)))
    (work / f'{o.name}.json').write_text(json.dumps([{**{k: v for k, v in it.items() if k not in ('shape', 'colour')},
                                                      'xz': [[round(p, 2) for p in c] for c in (it['shape'].exterior if it['shape'].geom_type == 'Polygon' else it['shape']).coords]} for it in items]))
    print(work / f'{o.name}.png', len(items))
