"""Cycles pictures of the Keys bridges from the angles of the reference photos: run.mjs keys_look.py -- <name>"""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from st import *  # noqa: E402,F403
import keys_bridges as K  # noqa: E402

NEW, OLD = K.NEW, K.OLD


def stretched(p, height):
    """What the engine does with a pier that is taller than its model."""
    q = Part(p.name, **p.extras)
    for c in p.chunks:
        P = c.P.copy()
        up = P[:, 1] > p.extras['stretch']
        P[up, 1] += height - p.extras['top']
        q.chunks.append(Chunk(c.mat, P, c.N, c.uv, c.F, None, c.C))
    return q


def row_new(deck, count, start=0, kinds=('smb_pier',)):
    by = {p.name: p for p in K.parts()}
    out = []
    for i in range(count):
        z = start - NEW * i
        out.append((by['smb_span'], move(0, deck, z)))
        kind = 'smb_pier_high' if deck > 11 else kinds[i % len(kinds)]
        out.append((stretched(by[kind], deck - 2.26), move(0, 0, z)))
    return out, by


def row_old(by, x, count, start=0, kinds=('old_pier_oval',)):
    out = []
    for i in range(count):
        z = start - OLD * i
        out.append((by['old_span'], move(x, 9.2, z)))
        out.append((by[kinds[i % len(kinds)]], move(x, 0, z)))
    return out


def scene(name):
    if name == 'knights':                      # TZ5_pics_24: between the bridges, looking west
        a, by = row_new(8.85, 7, 14)
        b = row_old(by, 15.5, 12, 6)
        shot('bridges-knights', a + b, {'pos': (6.8, 7.2, 24), 'look': (5.6, 3.2, -40), 'fov': 52}, (1400, 1050), sun=(150, 50), bake=True)
    elif name == 'pier':                       # Pigeon_Key old_bridge_under06
        a, by = row_new(8.85, 1)
        b = row_old(by, 0, 8, 12, ('old_pier_rect', 'old_pier_rect2', 'old_pier_rect', 'old_pier_oval'))
        shot('bridges-pier', b, {'pos': (1.0, 2.35, 24), 'look': (.6, 3.1, 0), 'fov': 42}, (1400, 1050), sun=(120, 55), bake=True)
    elif name == 'under':                      # what the driver sees when he races through
        a, by = row_new(8.85, 5, 80)
        b = row_old(by, 17, 8, 90, ('old_pier_oval2', 'old_pier_rect'))
        shot('bridges-under', a + b, {'pos': (30, 2.2, 21), 'look': (0, 4.5, 14), 'fov': 62}, (1400, 800), sun=(150, 50), bake=True)
    elif name == 'high':                       # channel span
        a, by = row_new(22.0, 4, 60)
        shot('bridges-high', a, {'pos': (52, 3, 46), 'look': (0, 10, 0), 'fov': 50}, (1400, 900), sun=(130, 45), bake=True)
    elif name == 'gap':
        a, by = row_new(8.85, 1)
        b = row_old(by, 0, 3, 0, ('old_pier_oval',))
        b += [(by['old_draw_end'], move(0, 0, 4)), (by['tx_pole'], move(-20, 0, -20))] + [(by['timber_fender'], move(9 + .4 * i * i * .2, 0, 24 - 6 * i)) for i in range(6)]
        shot('bridges-gap', b, {'pos': (26, 2.5, 34), 'look': (0, 5, 0), 'fov': 50}, (1400, 900), sun=(130, 45), bake=True)


for n in sys.argv[sys.argv.index('--') + 1:]:
    scene(n)
