"""DRAFT, NEVER RUN (pause of 23 December). First half of exterior.py for the Apache: hull, rail, transom, deck with shut
lines. Rename to exterior.py when it runs. Missing: cowl, flaps, engine boxes, fittings, livery, occlusion, proxy, export.
Surfaces and all sizes come from shape.py; the order of work is in tools/blender/README-kf.md.
"""
import sys

import numpy as np

import hz
import kf
from kf import fair, skin
from kf.core import Mesh
from kf.skin import both

sys.path.insert(0, str(hz.paths.TOOLS / 'fleet' / 'warpath'))
import shape as S  # noqa: E402

SKIN, NAVY, COWL, TAN, BLACK = 'gelcoat_livery', 'gelcoat_navy', 'gelcoat_cowl', 'gelcoat_tan', 'gelcoat_black'
RUBBER, SEAL = 'rubber_rail', 'rubber_seal'


def materials():
    for name, colour, rough in ((SKIN, '#edc49b', .10), (NAVY, '#0b2466', .09), (COWL, '#0c3576', .10), (TAN, '#d2a56b', .10),
                                (BLACK, '#0b0c0f', .16), (RUBBER, '#15171b', .42), (SEAL, '#101113', .8)):
        kf.material(name, colour, rough)


def stations(step, z0, z1, *extra):
    z = np.r_[np.linspace(z0, -5.3, 14), np.arange(-5.3 + step, z1 - step * .4, step), z1]
    for e in extra:
        z = z[np.abs(z - e) > step * .3]
    return np.unique(np.r_[z, extra])


def beyond_transom(f, us, back=0.):
    """Closed curve in (u, z) around everything aft of the raked transom, for `holes`, and the cut itself."""
    lo, hi = np.full(len(us), 5.2), np.full(len(us), 6.6)
    for _ in range(40):
        mid = (lo + hi) / 2
        P = f(us, mid)
        aft = P[:, 2] > S.transom_z(P[:, 1]) - back
        lo, hi = np.where(aft, lo, mid), np.where(aft, mid, hi)
    cut = np.stack([us, hi], 1)
    return np.vstack([[(us[0] - 1, hi[0])], cut, [(us[-1] + 1, hi[-1]), (us[-1] + 1, 8), (us[0] - 1, 8)]]), cut


EDGE = .006
STRAKE, RAIL_U = S.BOTTOM.u_of('strake'), S.TOPSIDE.u_of('rail')
SIDE = skin.Girth(S.TOPSIDE, RAIL_U, 0, S.BOW + .035, S.STERN + .02)        # metres below the rail
DECK = skin.Girth(S.deck_surface, 2, 0, S.BOW + .045, S.STERN)              # metres from the centreline outwards


def topside(step=.11):
    us = np.unique(np.r_[S.TOPSIDE.lines(.17, bend=1), .015])
    hole, cut = beyond_transom(S.TOPSIDE, us, EDGE)
    sh = skin.sheet(S.TOPSIDE, us, stations(step, S.BOW + .045, S.STERN + .02), holes=[hole])
    return [sh.part('', SKIN, SIDE), skin.rim(S.TOPSIDE, cut, skin.roll(EDGE, EDGE + .004, 2), side=-1, closed=False, material=NAVY)]


def bottom(step=.11):
    """The V inside the outer strake ends 55 mm in front of the navy transom board (photo 445)."""
    us = S.BOTTOM.lines([.2, .1, .2, .1, .2], bend=1)
    zs = np.unique(np.r_[S.STEM + .014, -5.72, -5.6, np.arange(-5.5, 6.3, step), S.STERN])
    out = []
    for part, back in ((us[us <= STRAKE + 1e-9], .055), (us[us >= STRAKE - 1e-9], EDGE)):
        out.append(skin.sheet(S.BOTTOM, part, zs, holes=[beyond_transom(S.BOTTOM, part, back)[0]]).part('', TAN))
    return out


def rail():
    """Black rubber rail, 53 mm high and 12 mm proud, along the side and across the transom."""
    z = np.r_[np.linspace(S.BOW + .05, -5.3, 14), np.linspace(-5.15, S.STERN - .02, 106)]
    s = S.sheer(z)
    x = np.linspace(1.150, 0, 14)
    path = np.vstack([[(0, 1.432, S.BOW - .002), (.009, 1.4325, S.BOW + .006), (.018, 1.434, S.BOW + .020)], np.stack([s[:, 0], s[:, 1], z], 1)[1:],
                      np.stack([x, 1.200 + .066 * (1 - (x / 1.155) ** 2), S.STERN + .030 * (1 - (x / 1.155) ** 2)], 1)])
    p = np.array([(-.010, .0012), (-.002, .0030), (.006, .0024), (.0105, -.002), (.0125, -.009), (.0128, -.024), (.0110, -.031), (.0122, -.036),
                  (.0118, -.046), (.0085, -.0525), (.001, -.0545), (-.006, -.052)])
    return [skin.sweep(path, p[::-1] * [-1, 1], material=RUBBER)]


def deck_uz(plan):
    p = np.asarray(plan, float).reshape(-1, 2)
    return np.stack([S.deck_u(p[:, 0], p[:, 1]), p[:, 1]], 1)


def opening():
    """Hole for cowl and cockpit: 30 mm behind the cowl's foot, 45 mm inside the crease, aft edge at z = 3.31."""
    x = np.linspace(0, 1.03, 14)
    z = np.linspace(1.16, 3.31, 24)
    q = deck_uz(np.vstack([np.stack([x, S.cowl_foot(x)[1] + .030], 1), np.stack([S.crease_x(z) - .045, z], 1)]))
    return np.vstack([[(2.2, q[0, 1])], q, [(2.2, 3.31)]])


def hatch_line():
    h = S.HATCH
    c = [(0, h['front']), (h['corner_f'], h['front']), (h['corner_a'], h['aft']), (0, h['aft'])]
    return fair.densify(fair.rounded(c, [0, .018, .018, 0], steps=4), .07, closed=True)


def deck(step=.11):
    us = np.unique(np.r_[0, .02, .12, .4, .75, np.linspace(.88, 1, 5), 1.01, 1.02, np.linspace(1.06, 2, 13)])
    zs = stations(step, S.BOW + .045, S.STERN, S.BREAK - .012, S.BREAK - .004, S.BREAK + .004, S.BREAK + .012, *np.arange(-.24, .33, .06).round(3))
    plan = lambda x, z: np.stack([x, 0 * x, z], -1)
    outer, inner = skin.offset(plan, hatch_line(), .0055), skin.offset(plan, hatch_line(), -.0055)
    outer[outer[:, 0] < .01, 0] = -.05          # the shut line between both hatches is the centreline
    roll = skin.roll(.0025, .016, 2)
    return [skin.sheet(S.deck_surface, us, zs, holes=[opening(), deck_uz(outer)]).part('', SKIN, DECK),
            skin.sheet(S.deck_surface, us, zs, keep=deck_uz(inner)).part('', SKIN, DECK),
            skin.rim(S.deck_surface, deck_uz(outer[outer[:, 0] > 0]), roll, side=-1, closed=False, material=SKIN),
            skin.rim(S.deck_surface, deck_uz(inner), roll, side=-1, material=SKIN)]


def main():
    a = hz.parser('Apache 41 Warpath exterior')
    a.add_argument('--shots', default='zebra_bow_quarter,zebra_side')
    args = a.parse()
    hz.scene.reset()
    materials()
    out = hz.paths.tmp('warpath')
    meshes = {'topside': both(*topside()), 'bottom': both(*bottom()), 'deck': both(*deck()), 'rail': both(*rail())}
    objs = [m.object(n) for n, m in meshes.items()]
    hz.log({n: m.triangles for n, m in meshes.items()})
    for v in filter(None, args.shots.split(',')):
        kf.view.zebra(out / f'{v}.png', objs, v[6:])


if __name__ == '__main__':
    main()
