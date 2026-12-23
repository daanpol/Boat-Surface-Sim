"""Builds assets/fleet/unlimited.glb: everything of the U-11 Miss FLAV-R-PAC outside the canopy glass.

    nice -n ... node tools/blender/run.mjs tools/blender/fleet/unlimited/exterior.py -- [--draft] [--shots a,b] [--plain] [--export]

shape.py holds the measured lines, art.py the livery. This file makes the meshes. Starboard halves, unless a name says
otherwise. Shots: zebra_<view>, a photo key, a name of NEAR or a view of kf.view.
"""
import contextlib
import sys
from pathlib import Path

import numpy as np

import hz
import kf
from kf import fair, skin
from kf.core import Mesh, unit
from kf.skin import both

sys.path.insert(0, str(hz.paths.TOOLS / 'fleet' / 'unlimited'))
import shape as S  # noqa: E402

LENGTH, BEAM = 9.81, 4.33
SKIN = 'paint_livery'
YELLOW, BLUE, GREY, BLACK = 'paint_yellow', 'paint_blue', 'gelcoat_grey', 'gelcoat_black'
ALU, STEEL, HOT, RUBBER, DARK = 'alloy_brushed', 'alloy_polished', 'alloy_cast_hot', 'rubber_black', 'carbon_dark'
PHOTOS = Path('C:/Claude Scratch/BoatSim/refs')


def materials():
    kf.material(SKIN, '#f2dc1e', .2)
    kf.material(YELLOW, '#f2dc1e', .2)
    kf.material(BLUE, '#1b5fb0', .2)
    kf.material(GREY, '#9a9fa0', .3)
    kf.material(BLACK, '#0c0d0f', .35)
    kf.material(ALU, '#a9adb0', .42)
    kf.material(STEEL, '#c4c8ca', .18)
    kf.material(HOT, '#4a372e', .5)
    kf.material(RUBBER, '#111214', .7)
    kf.material(DARK, '#0b0c0e', .5)
    kf.material('plastic_black', '#0e0f11', .4)
    kf.material('plastic_white', '#e9eae6', .35)


def grid(f, us, vs, material, out, trim=None, girth=None, centre=True):
    """Quads of f on us x vs. `out`: a direction, or a function of the points that gives one, on the visible side."""
    us, vs = np.asarray(us, float), np.asarray(vs, float)
    U, V = np.meshgrid((us[1:] + us[:-1]) / 2, (vs[1:] + vs[:-1]) / 2)
    P, n = f(U, V).reshape(-1, 3), fair.normal(f, U, V).reshape(-1, 3)
    o = out(P) if callable(out) else np.asarray(out, float)
    flip = (n * o).sum() < 0
    return skin.sheet(f, us, vs, flip=bool(flip), centre=centre, **(trim or {})), flip


def plain(f, us, vs, material, out, **kw):
    return grid(f, us, vs, material, out, **kw)[0].part('', material)


def away(*axis):
    """Outwards from a point or, with None for z, from a line along the boat."""
    c = np.array([0 if a is None else a for a in axis], float)
    k = np.array([a is not None for a in axis], float)
    return lambda P: (P - c) * k


def steps(a, b, step):
    return np.linspace(a, b, max(2, int(np.ceil(abs(b - a) / step)) + 1))


# ---- deck and hull --------------------------------------------------------------------------------------

def edge_curve(edge, n):
    """Even points along the deck side of an edge strip, (x, z)."""
    return edge.inset(np.linspace(0, edge.length, n))


def outer_stations():
    """s along the sponson edge: close around the nose."""
    E = S.OUTER
    z = lambda s: E.plan(s)[:, 1]
    s = np.linspace(0, E.length, 1200)
    tip = s[int(np.argmin(z(s)))]
    return np.unique(np.round(np.r_[steps(0, tip - .95, .16), steps(tip - .95, tip - .30, .06), steps(tip - .30, tip + .42, .03), steps(tip + .42, tip + .8, .06),
                                    steps(tip + .8, E.length, .18)], 6)), tip


def aft_stations():
    return np.unique(np.r_[steps(0, .5, .035), steps(.5, 1.0, .06), steps(1.0, S.AFT.length, .2)])


WELL = np.vstack([[(-.02, -2.4), (.27, -2.4), (.29, -.35), (.42, -.10), (.455, .6), (.462, 1.9)],
                  fair.rounded([(.462, 1.9), (.462, 2.60), (.305, 2.62), (.262, 3.73)], [0, .06, .05, 0], closed=False), [(.262, 3.9), (-.02, 3.9)]])


def deck_outline():
    so, _ = outer_stations()
    a, b = S.OUTER.inset(so)[::-1], S.AFT.inset(aft_stations())
    return np.vstack([fair.densify([(-.02, S.BULLNOSE), a[0]], .1)[:-1], a, b[1:], fair.densify([(b[-1, 0], S.STERN), (1.115, S.STERN), (1.115, S.TRANSOM), (-.02, S.TRANSOM)], .12)[0:]])


def deck(step=.14):
    zs = np.unique(np.round(np.r_[steps(-4.44, -3.9, .06), steps(-3.9, 4.40, step)], 5))
    xs = np.r_[steps(0, 1.05, .15), steps(1.05, 1.38, .055), steps(1.38, 2.24, .14)]
    sh, _ = grid(S.deck_surface, xs, zs, SKIN, (0, 1, 0), trim=dict(keep=deck_outline(), holes=[fair.densify(WELL, .1, closed=True)]))
    m = sh.part('', SKIN)
    m.uv0 = m.uv1 = sh_uv(m)
    return m


def sh_uv(m):
    """Plan coordinates as texture metres."""
    return m.P[:, [0, 2]]


def strip_of(edge, stations, first, last, bends, flats, material=SKIN):
    f = lambda u, s: edge.ribbon(u, s)
    us = edge.ribbon.lines(bends, flats, first, last)
    mid = lambda P: P - np.array([1.55, .3, 0]) * [1, 1, 0] - np.array([0, 0, 1]) * 0
    sh, _ = grid(f, us, stations, material, lambda P: _outwards(edge, P))
    return sh


def _outwards(edge, P):
    """Away from the middle of the sponson or of the afterbody."""
    c = np.array([1.60 if edge is S.OUTER else 1.2, .28, 0])
    o = P - c
    o[:, 2] = np.where(P[:, 2] < -4.0, P[:, 2] + 3.9, 0)
    return o


def girth(f, u0, u1, s0, s1, zero):
    return skin.Girth(f, u0, u1, s0, s1, zero=zero, nu=240, nz=160)


def sponson():
    """Side, nose and tunnel wall of a sponson down to the running shoe: painted skin with (girth, s) as texture metres."""
    s, tip = outer_stations()
    sh = strip_of(S.OUTER, s, 0, 4, [3, 2, 1], [1, 3, 2, 1])
    return sh.part('', SKIN, girth(S.OUTER.ribbon, 0, 4, 0, S.OUTER.length, 1))


def afterbody():
    sh = strip_of(S.AFT, aft_stations(), 0, 2, [2], [1, 3])
    return sh.part('', SKIN, girth(S.AFT.ribbon, 0, 2, 0, S.AFT.length, 1))


def underbody():
    """Everything below the painted lines: shoes, step, tunnel, bilges, transom."""
    parts = []
    s, _ = outer_stations()
    sole = S.OUTER.sole(s)
    keep = np.vstack([sole[:, [0, 2]], fair.densify([(1.311, S.BULLNOSE), (1.311, S.STEP), (1.684, S.STEP), sole[0, [0, 2]]], .12)[1:-1]])
    split = {'shoe': np.array([(1.2, -2.50), (1.32, -2.50), (1.75, -2.02), (1.8, -.9), (1.2, -.9)])}
    sh, _ = grid(S.shoe_surface, steps(1.24, 1.74, .085), np.r_[steps(-4.42, -3.4, .07), steps(-3.4, -.9, .2)[1:]], GREY, (0, -1, 0), trim=dict(keep=keep, splits=split))
    parts += [sh.part('', GREY), sh.part('shoe', BLACK)]
    # Tunnel wall behind the bullnose and its lower edge.
    line = lambda x, y: (lambda z: np.stack(np.broadcast_arrays(x, y(z) if callable(y) else y, z), -1))
    low = S.OUTER.low(np.linspace(0, S.OUTER.length, 400))
    order = np.argsort(low[250:, 2])
    y_low = lambda z: np.interp(z, low[250:, 2][order], low[250:, 1][order]) + np.maximum(z + 1.93, 0) * .0095
    wall = S.Ribbon([line(1.102, .5), line(1.102, y_low), line(1.305, 0.), line(1.312, 0.)], [.012, .006])
    parts.append(plain(wall, wall.lines([1, 1], [1, 1, 1]), steps(S.BULLNOSE, S.STEP, .2), GREY, lambda P: (P - [1.6, .4, 0]) * [1, 1, 0]))
    # Afterbody: from the painted line around the bilge to the tunnel.
    zz = np.r_[-.93, steps(-.6, S.STERN, .45)]
    sa = np.linspace(0, S.AFT.length, 300)
    ylow = S.AFT.low(sa)
    fx = lambda z: np.interp(z, ylow[:, 2], ylow[:, 0])
    fy = lambda z: np.interp(z, ylow[:, 2], ylow[:, 1])
    hull = S.Ribbon([lambda z: np.stack([fx(z), fy(z), z], -1), lambda z: np.stack([fx(z) - .035, S._bilge(z) + .055, z], -1),
                     lambda z: np.stack([fx(z) - .15, S._bilge(z), z], -1), lambda z: np.stack([0 * z + 1.165, S._bilge(z), z], -1), lambda z: np.stack([0 * z + 1.112, S.roof(z) + .02, z], -1)],
                    [.02, .03, .015])
    parts.append(plain(hull, hull.lines([1, 1, 1], [1, 1, 1, 1]), zz, GREY, lambda P: (P - [1.35, .5, 0]) * [1, 1, 0]))
    # Step: closes the sponson behind the shoes, up to the painted line.
    k = np.linspace(0, .9, 14)
    top = np.vstack([S.AFT.low(k), [(1.40, .215, -.93), (1.165, .212, -.93), (1.112, .40, -.94)]])
    bottom = np.array([(2.040, .170, -1.035), (1.69, .0, S.STEP), (1.305, .0, S.STEP), (1.102, .075, S.STEP)])
    t = fair.arc_length(top) / fair.arc_length(top)[-1]
    b = fair.arc_length(bottom) / fair.arc_length(bottom)[-1]
    low_ = np.stack([np.interp(t, b, bottom[:, i]) for i in range(3)], 1)
    n = np.tile(unit([.05, -.25, 1.]), (len(t), 1))
    parts.append(skin.strip([low_, top], [n, n], False, BLACK))
    # Tunnel roof.
    roof = lambda x, z: np.stack(np.broadcast_arrays(x, S.roof(z), z), -1)
    parts.append(plain(roof, steps(0, 1.112, .28), steps(S.BULLNOSE, S.TRANSOM, .5), GREY, (0, -1, 0)))
    # Transom, and the ends of the afterbody.
    x = steps(.262, 1.115, .12)
    face = lambda f, lo, z: skin.strip([np.stack([x, lo(x), 0 * x + z], 1), np.stack([x, S.deck(x, z) - .001, 0 * x + z], 1)], [np.tile([0., 0, 1], (len(x), 1))] * 2, False, YELLOW)
    parts.append(face(x, lambda x: 0 * x + S.roof(S.TRANSOM), S.TRANSOM))
    u = np.linspace(0, 4, 24)
    ring = hull(u, np.full(24, S.STERN - 1e-4))
    side = S.AFT.ribbon(np.linspace(0, 2, 16), np.full(16, S.AFT.length))
    x = steps(1.115, side[0, 0], .09)
    loop = np.vstack([np.stack([x, S.deck(x, S.STERN), 0 * x], 1), side[1:], ring[1:]])
    loop[:, 2] = S.STERN
    c = np.array([[1.30, .33, S.STERN]])
    P = np.vstack([loop, c])
    parts.append(Mesh(P, np.tile([0., 0, 1], (len(P), 1)), [(i, (i + 1) % len(loop), len(loop)) for i in range(len(loop))], materials=[YELLOW], uv0=P[:, :2]).oriented())
    z = steps(S.TRANSOM, S.STERN, .32)
    parts.append(skin.strip([np.stack([0 * z + 1.115, S.deck(1.115, z), z], 1), np.stack([0 * z + 1.112, S.roof(z) + .02, z], 1)], [np.tile([-1., 0, 0], (len(z), 1))] * 2, False, YELLOW))
    # Pod and engine well bottom.
    zs = np.unique(np.round(np.r_[steps(S.HOOD_END, S.POD_END - .3, .5), S.POD_END], 5))
    parts.append(plain(S.hood, np.r_[steps(1.15, 2, .1)], np.r_[steps(-2.2, S.POD_END, .5)], GREY, (0, -1, 0)))
    return Mesh.join(parts)


def bullnose():
    xs = np.r_[.20, steps(.33, 1.102, .16)]
    f = lambda u, x: S.bullnose(u, x)
    return plain(f, np.r_[steps(0, .5, .125), steps(.5, 1.5, .125)[1:], steps(1.5, 2, .25)[1:]], xs, YELLOW, (0, .2, -1))


# ---- pod -------------------------------------------------------------------------------------------------

def pod_stations(end):
    t = np.r_[0.006, .03, .06, .1, .14, .18, .23, .28, .34]
    return np.unique(np.round(np.r_[S.NOSE + t ** 2 * 1.0, steps(S.NOSE + .34 ** 2, end, .085)], 6))


def pod():
    """Hood and nose with the clear openings cut out and the lid as a part of its own. (girth from the crown, z)."""
    zs = pod_stations(S.HOOD_END)
    us = np.r_[steps(0, 1.1, .1), steps(1.1, 2, .15)[1:]]
    ws = np.vstack([S.WINDSHIELD, (-.05, S.WINDSHIELD[-1, 1]), (-.05, S.WINDSHIELD[0, 1])])
    lid = np.vstack([S.LID_SEAM, (-.05, S.LID_SEAM[-1, 1]), (-.05, S.LID_SEAM[0, 1])])
    gap = skin.Gap(S.LID_SEAM, 'lid', .004, .0016, .008)
    sh, _ = grid(S.hood, us, zs, SKIN, lambda P: (P - [0, .72, 0]) * [1, 1, 0] - [0, 0, .01], trim=dict(holes=[S.SIDE_WINDOW, ws], lines=[S.LID_SEAM[1:-1]]))
    g = girth(S.hood, 0, 2, S.NOSE + 1e-3, S.HOOD_END, 0)
    return sh.part('', SKIN, g)


# ---- cowl ------------------------------------------------------------------------------------------------

def cowl():
    parts = []
    w = np.unique(np.round(np.r_[steps(S.MOUTH, -.3, .05), steps(-.3, .5, .1), steps(.5, S.TAIL, .13)], 5))
    us = steps(0, 1, .1)
    c, _ = grid(S.crown, us, w, SKIN, lambda P: (P - [0, 1.2, 0]) * [1, 1, 0])
    top = c.part('', SKIN, girth(S.crown, 0, 1, S.MOUTH, S.TAIL, 0))
    reach = skin.Girth(S.crown, 0, 1, S.MOUTH, S.TAIL, zero=0)
    vs = steps(0, 1, .1)
    w2 = w[w >= S.NECK - 1e-9]
    k, _ = grid(S.skirt, vs, w2, SKIN, lambda P: (P - [0, 1.2, 0]) * [1, 0, 0])
    g = skin.Girth(S.skirt, 0, 1, S.NECK, S.TAIL, zero=0)
    low = k.part('', SKIN, lambda uz: g(uz) + np.stack([reach(np.stack([0 * uz[:, 0] + 1, uz[:, 1]], 1))[:, 0], 0 * uz[:, 0]], 1))
    d, _ = grid(S.saddle, steps(0, 1, .1), steps(0, 1, .08), SKIN, lambda P: (P - [0, .8, 0]) * [1, 1, 0])
    front = d.part('', SKIN)
    front.uv0 = front.uv1 = _saddle_uv(front.P)
    under, _ = grid(S.duct, steps(0, 1, .1), steps(S.MOUTH, S.NECK + .1, .08), BLUE, (0, -1, 0))
    return {'cowl': Mesh.join([top, low]), 'saddle': front, 'duct': under.part('', BLUE)}


def _saddle_uv(P):
    """Girth of the saddle from the crown line, straight enough to be taken from its section."""
    y = np.maximum(1.2 - P[:, 1], 0)
    return np.stack([P[:, 0] * .55 + y * .95, P[:, 2]], 1)


def shapes():
    """The painted and unpainted starboard halves of the hull and superstructure."""
    c = cowl()
    return {'deck': deck(), 'side': sponson(), 'after': afterbody(), 'under': underbody(), 'bullnose': bullnose(), 'pod': pod(), **c}


def main():
    a = hz.parser('U-11 exterior')
    a.add_argument('--shots', default='')
    a.add_argument('--plain', action='store_true', help='shapes only')
    a.add_argument('--draft', action='store_true')
    a.add_argument('--export', action='store_true')
    args = a.parse()
    hz.scene.reset()
    materials()
    out = hz.paths.tmp('unlimited')
    with hz.timer('meshes'):
        parts = shapes()
    hz.log({n: m.triangles for n, m in parts.items()}, 'half total', sum(m.triangles for m in parts.values()))
    objs = [both(m).object(n) for n, m in parts.items()]
    pictures(args, out, objs)


NEAR = {'near_nose': dict(pos=(3.2, 1.3, -6.6), look=(1.5, .35, -4.0), fov=34), 'near_pod': dict(pos=(1.6, 1.7, -4.6), look=(.1, .8, -2.0), fov=38),
        'near_cowl': dict(pos=(2.6, 1.7, -2.8), look=(.2, 1.2, -.2), fov=42), 'near_tail': dict(pos=(3.0, 2.0, 6.6), look=(.6, .9, 3.2), fov=42),
        'below': dict(pos=(2.8, -2.6, -6.5), look=(.2, .3, -.6), fov=45)}


def pictures(args, out, objs):
    shots = list(filter(None, args.shots.split(',')))
    with hz.gpu_slot() if shots else contextlib.nullcontext():
        for v in shots:
            if v.startswith('zebra'):
                kf.view.zebra(out / f'{v}.png', objs, NEAR.get(v[6:], v[6:] or 'bow_quarter'))
            elif v.startswith(('urg25', 'u11_')):
                kf.view.compare(out / f'{v}.png', find(v), kf.view.photo('unlimited', v), objs, water=None if v in ASHORE else .02)
            else:
                kf.view.shot(out / f'{v}.png', objs, NEAR.get(v, v), water=None if v == 'below' else .02)


ASHORE = ('urg25-130', 'urg25-226', 'urg25-378', 'u11_diagram_bottom')


def find(key):
    for folder in (kf.view.REFERENCES / 'unlimited', PHOTOS / 'unlimited'):
        for f in folder.rglob(key + '.*'):
            return f
    hz.fail(f'no photo {key}')


if __name__ == '__main__':
    main()
