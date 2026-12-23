"""boats - what lies at anchor, on moorings and in marinas, and the spectators at the race: assets/structures/boats.bin.

    node tools/blender/run.mjs tools/blender/structures/boats.py -- shot center_console [view ...]
    node tools/blender/run.mjs tools/blender/structures/boats.py -- draft center_console,bowrider       without the GPU
    node tools/blender/run.mjs tools/blender/structures/boats.py -- export

One function per boat, drawn on a Draw. Real models and dimensions: design/log/structures-boats.md.
Views: side bow stern air, with @1 or @2 for the coarser levels.
"""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from marine import *  # noqa: E402,F401,F403
from draft import draft  # noqa: E402

import boats_cruising, boats_fishing, boats_sail, boats_service, boats_small  # noqa: E401,E402

BOATS = {k: v for m in (boats_fishing, boats_sail, boats_small, boats_cruising, boats_service) for k, v in m.BOATS.items()}
SHOTS = 'C:/Claude Scratch/BoatSim/shots/structures-boats/'


def build(name):
    draw, extras = BOATS[name]
    return boat(name, draw, **extras)


PREVIEW = {'motor_yacht': 0, 'cruiser_small': 4, 'bowrider': 3, 'bowrider_covered': 0, 'patrol_boat': 1, 'center_console': 9, 'center_console_small': 1, 'sport_fisher': 0, 'sailing_yacht': 0, 'pontoon': 0}


def dressed(p, geo, name):
    """A copy with the tint of one instance, for pictures."""
    tone = np.array(hz.util.color(p.extras.get('tints', ['#ffffff'])[PREVIEW.get(name, 0)])[:3])
    g = Geo(Chunk(c.mat, c.P, c.N, c.uv, c.F, c.label, None if c.C is None else c.C.copy()) for c in geo.chunks)
    for c in g.chunks:
        if 'tint' in c.mat.split('_'):
            tinted(Geo([c]), tone)
    return g


VIEWS = {'side': {'pos': [26, 2.0, .3], 'look': [0, 1.7, .3]}, 'bow': {'pos': [11, 3., -14], 'look': [0, 1.2, -.3]},
         'stern': {'pos': [9.5, 3.8, 14], 'look': [0, 1.2, .6]}, 'air': {'pos': [7, 14, 9.5], 'look': [0, .6, .2]}}


def look(names, views, size=(1200, 700), samples=48, quick=False):
    """Pictures from the standard places, scaled with the length of the boat. quick: without the graphics card."""
    source = {f.name: f.read_text(encoding='utf8').splitlines() for f in pathlib.Path(__file__).parent.glob('*.py')}
    for name in names.split(','):
        p = build(name)
        k = p.extras['length'] / 9.8
        hz.log(name, 'triangles', p.tris(), [g.tris() for g in p.levels.values()], 'wires', len(p.wires))
        for i, top in ((0, 10), (1, 8), (2, 8)):
            for (file, line_), n in sorted(p.cost[i].items(), key=lambda x: -x[1])[:top]:
                hz.log(f'  L{i} {n:6d}  {line_}: {source[file][line_ - 1].strip()[:100]}')
        for v in views:
            v, _, n = v.partition('@')
            it = part(f'{name}_l{n}').add(dressed(p, p.levels[int(n)] if n else p, name))
            it.wires = p.wires
            up = p.extras.get('eye', 0)
            camera = {'pos': np.multiply(VIEWS[v]['pos'], k) + [0, up, 0], 'look': np.multiply(VIEWS[v]['look'], k) + [0, up, 0], 'fov': 24}
            out = SHOTS + f'{name}-{v}{n}.png'
            if quick:
                draft(out, it, camera)
            else:
                shot(out, it, camera, size=size, samples=samples)


if __name__ == '__main__':
    todo = hz.script_args()
    if todo and todo[0] in ('shot', 'draft'):
        look(todo[1], todo[2:] or ['side', 'bow', 'stern', 'air'], quick=todo[0] == 'draft')
    elif todo and todo[0] == 'export':
        export('boats', [build(n) for n in BOATS], max_kb=620)
