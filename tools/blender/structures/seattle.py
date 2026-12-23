"""seattle.bin - landmarks of Lake Washington: I-90 bridges, skyline, shore buildings, log boom, lake houses.

    run.mjs tools/blender/structures/seattle.py                      export, and the places as JSON
    run.mjs tools/blender/structures/seattle.py -- <sheet> [level]   pictures: skyline near bridge ends houses shore water
"""
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from st import *  # noqa: E402,F401,F403
import floating  # noqa: E402
import shore  # noqa: E402
import towers  # noqa: E402
from lake import *  # noqa: E402,F401,F403

WORK = pathlib.Path('C:/Claude Scratch/BoatSim/geo/washington/work')
WALLS = ['#e8e4da', '#c9c5ba', '#8d9690', '#6f7f8b', '#a99c88', '#5c6468', '#d8cfb9']
HOUSE = dict(tints=WALLS)

PARTS = {
    'i90_murrow': (floating.murrow_module, dict(length=floating.MURROW, deck=floating.ROW_M)), 'i90_hadley': (floating.hadley_module, dict(length=floating.HADLEY, deck=floating.ROW_H)),
    **{n: ((lambda lv, n=n: floating.bridge_end(n, lv)), dict(at=list(e['at']))) for n, e in floating.END.items()},
    **{f'tower_{n}': ((lambda lv, n=n: towers.tower(n, lv)), dict(at=p)) for n, p in towers.PLACES.items()},
    'log_boom': (shore.log_boom, dict(float=True, draft=.27)), 'log_boom_pipe': (shore.log_boom_pipe, dict(float=True, draft=.24)), 'log_dolphin': (shore.log_dolphin, {}),
    'moorage_covered': (shore.moorage_covered, {}), 'mbrsc': (shore.mbrsc, {}), 'mbrsc_shed': (shore.mbrsc_shed, {}), 'bathhouse_seward': (shore.bathhouse_seward, {}), 'tunnel_portal': (shore.tunnel_portal, {}),
    **{f'house_{i}': (getattr(shore, f'house_{i}'), HOUSE) for i in range(1, 7)},
    'house_boathouse': (shore.house_boathouse, HOUSE), 'house_dock': (shore.house_dock, {}), 'house_lift': (shore.house_lift, dict(tints=['#274b7a', '#2f5d3a', '#8a8f92', '#7a2f2a', '#c9b893'])),
}


def piece(name):
    make, extras = PARTS[name]
    g = make(0)
    lo, hi = g.bounds()
    p = part(name, **{**dict(length=round(float(hi[2] - lo[2]), 2), beam=round(float(hi[0] - lo[0]), 2), height=round(float(hi[1]), 2)), **extras})
    p.add(g)
    far = name.startswith(('tower', 'i90'))
    p.reach = 14. if name.startswith('tower') else 8. if far else 3.
    p.floor = 0 if name.startswith('tower') else None if far else -1.5 if extras.get('float') or name in ('house_dock', 'house_lift', 'log_dolphin', 'moorage_covered', 'house_boathouse') else 0 if not name.startswith('house') else -2.4
    if name == 'i90_hadley':
        w = floating.Way([(0, floating.ROW_H, 0), (0, floating.ROW_H, -floating.HADLEY)])
        for pts in floating.wires_hadley(w, floating.HADLEY, (25.1, 75.4), .1):
            p.wire(pts, .012, '#2b2f33')
    return p.lod(1, make(1)).lod(2, make(2))


def dressed(name, L, colour=None):
    make, extras = PARTS[name]
    g = make(L)
    lo, hi = g.bounds()
    print(f'[seattle] {name} level {L}: {g.tris()} triangles, size {np.round(hi - lo, 1)}')
    out = Geo()
    for c in g.chunks:
        C = np.ones((len(c.P), 4)) if c.C is None else c.C.copy()
        if '_tint' in c.mat and colour:
            C[:, :3] *= rgb(colour)
        out.chunks.append(Chunk(c.mat, c.P, c.N, c.uv, c.F, c.label, C))
    p = part(f'{name}_{L}')
    p.add(out)
    return p


def skyline(level, near=False):
    """Downtown from the lake, or from the air next to it."""
    items = [(dressed(f'tower_{n}', level), move(*p)) for n, p in towers.PLACES.items()]
    if near:
        return items, {'pos': (-3450, 330, -2600), 'look': (-4330, 120, -3560), 'fov': 34}
    return items, {'pos': (100, 3, 0), 'look': (-4500, 150, -3680), 'fov': 13}


def bridge(level):
    rows = [r for r in floating.module_places()]
    kinds = {k: dressed(k, level) for k in ('i90_murrow', 'i90_hadley')}
    items = [(kinds[k], move(x, y, z) @ rot('y', -h)) for k, x, y, z, h in rows if x < 700]
    items += [(dressed(n, level), move(*floating.END[n]['at'])) for n in ('i90_murrow_west', 'i90_hadley_west')]
    return items


def sheet_of(name, level=0):
    tag = f'seattle-{name}' + (f'-{level}' if level else '')
    if name in ('skyline', 'near'):
        items, view = skyline(level, name == 'near')
        pictures(tag, items, view, (1600, 700), on='water' if name == 'skyline' else 'ground', sun=(150, 42))
    elif name == 'bridge':
        items = bridge(level)
        pictures(tag, items, {'pos': (60, 24, -1430), 'look': (-160, 2, -1560), 'fov': 50}, (1600, 760), on='water', sun=(170, 42))
        pictures(tag + '-low', items, {'pos': (-200, 2.2, -1290), 'look': (-420, 8, -1550), 'fov': 42}, (1600, 700), on='water', sun=(170, 42))
    elif name == 'ends':
        items = bridge(level) + [(dressed(n, level), move(*floating.END[n]['at'])) for n in ('i90_murrow_east', 'i90_hadley_east')]
        pictures(tag + '-arch', items, {'pos': (-430, 5, -1420), 'look': (-570, 14, -1555), 'fov': 45}, (1600, 760), on='water', sun=(170, 42))
        pictures(tag + '-east', items, {'pos': (1420, 40, -1330), 'look': (1580, 8, -1530), 'fov': 50}, (1600, 760), on='water', sun=(170, 42))
    elif name == 'houses':
        items = [(dressed(f'house_{i + 1}', level, WALLS[i]), move(-55 + i * 25 - (6 if i < 3 else 0), 0, (i % 2) * 5) @ rot('y', 14 - i * 5)) for i in range(6)]
        pictures(tag, items, {'pos': (-4, 9, -92), 'look': (-1, 2.5, 0), 'fov': 36}, (1900, 620), sun=(30, 40))
    elif name == 'shore':
        items = [(dressed('mbrsc', level), move(-46, 0, 6) @ rot('y', 16)), (dressed('mbrsc_shed', level), move(-12, 0, 16)), (dressed('bathhouse_seward', level), move(32, 0, 22) @ rot('y', -14)), (dressed('tunnel_portal', level), move(-10, 0, 62))]
        pictures(tag, items, {'pos': (-6, 15, -76), 'look': (-4, 4, 12), 'fov': 50}, (1900, 760), sun=(30, 40))
    elif name == 'water':
        items = [(dressed('moorage_covered', level), move(-24, 0, 16) @ rot('y', 30)), (dressed('house_boathouse', level, WALLS[1]), move(9, 0, 6) @ rot('y', 12)), (dressed('house_dock', level), move(20, 0, 2) @ rot('y', 8)), (dressed('house_lift', level, '#274b7a'), move(27, 0, -6)),
                 (dressed('log_dolphin', level), move(8, 0, -17)), *[(dressed('log_boom', level), move(-9 + 12.3 * i, 0, -17.5 + i * .5) @ rot('y', 90 + 3 * i)) for i in range(3)], (dressed('log_boom_pipe', level), move(-22, 0, -16) @ rot('y', 84))]
        pictures(tag, items, {'pos': (2, 6.5, -46), 'look': (1, 1.8, 0), 'fov': 50}, (1900, 760), on='water', sun=(30, 40))


def write_places():
    """Rows [kind, x, y, z, heading] in the frame of the lake for everything that stands at one place."""
    rows = floating.module_places() + [[n, *e['at'], 0] for n, e in floating.END.items()] + [[f'tower_{n}', *p, 0] for n, p in towers.PLACES.items()]
    rows += [['mbrsc', -55, None, 603, 110], ['mbrsc_shed', -51, None, 569, 67], ['bathhouse_seward', 1506, None, 2694, 103.5]]
    note = 'x = E - 554380, z = 5269417 - N (EPSG 26910), y above the lake (NAVD88 - 5.50), heading clockwise from grid north, the front of a part looks there. y null: take it from the ground.'
    (WORK / 'structures-seattle.json').write_text(json.dumps(dict(note=note, rows=rows), indent=1))
    return len(rows)


if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if args:
        level = int(args[-1]) if args[-1].isdigit() else 0
        for a in [a for a in args if not a.isdigit()]:
            sheet_of(a, level)
    else:
        print('[seattle] places', write_places())
        print(save('seattle', [piece(n) for n in PARTS], max_kb=700, rays=24, shades=12))
