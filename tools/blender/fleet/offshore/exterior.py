"""Builds assets/fleet/offshore.glb: everything of the Cigarette 42X outside the cockpit opening.

    nice -n ... node tools/blender/run.mjs tools/blender/fleet/offshore/exterior.py -- [--shots all] [--export]

shape.py holds the lines, livery.py the artwork. This file makes meshes from them: hull with steps, deck with exact
openings, engine hatch with air slots, vents and pad, transom, swim platform, hardware, occlusion, proxy, export.
"""
import sys

import numpy as np

import hz
import kf
from kf import fair, skin
from kf.core import Mesh, unit
from kf.skin import both

sys.path.insert(0, str(hz.paths.TOOLS / 'fleet' / 'offshore'))
import shape as S  # noqa: E402

SKIN, BOTTOM, BLACK, SEAL = 'paint_pearl_livery', 'gelcoat_white', 'gelcoat_black', 'rubber_seal'


def materials():
    kf.material(SKIN, '#e6e8ea', .16, .1, clearcoat=1.0)
    kf.material(BOTTOM, '#dcdfe1', .2)
    kf.material(BLACK, '#0a0b0d', .12)
    kf.material(SEAL, '#0c0d0e', .8)
    kf.material('leather_vinyl_pad', '#d3d3cf', .6)
    kf.material('alloy_polished', '#d9dcdf', .12, 1)
    kf.material('alloy_brushed', '#c9ccd0', .3, 1)


def stations(a, b, step, *extra):
    """Mesh stations from a to b, closer near the bow where the shape turns, with the given ones in place."""
    z = [a]
    while z[-1] < b:
        z.append(z[-1] + step * np.clip(.35 + (z[-1] - S.BOW) / 1.6, .35, 1))
    z = np.array([q for q in z if q < b - step * .3] + [b])
    for e in extra:
        if a < e < b:
            z = np.r_[z[np.abs(z - e) > step * .28], e]
    return np.unique(np.r_[a, z, b])


def grid(f, us, zs, material, girth=None, flip=False, **trim):
    return skin.sheet(f, us, zs, flip=flip, **trim).part('', material, girth)


# ---- hull -----------------------------------------------------------------------------------------

def hull(step=.12):
    """Topside and bottom in three lengths, one behind each step, with the faces of the steps."""
    H, parts = S.HULL, []
    chine = H.u_of('chine')
    up = H.lines(.15, bend=2, u0=chine)
    low = H.lines([.3, .3, .3, .3, .3, .2, .3][:len(H.runs)], bend=1, u1=chine)
    side = skin.Girth(H, chine, H.at[-1], S.BOW, S.STERN, zero=H.at[-1])
    cuts = [S.BOW, *S.STEPS, S.STERN]
    for a, b in zip(cuts[:-1], cuts[1:]):
        near = [s + d for s in S.STEPS for d in (.05, .13, .22, .32, .44)]
        z = stations(a, b, step, *near)
        z[0], z[-1] = a + 1e-6 * (a != S.BOW), b - 1e-6
        parts.append(grid(H, up, z, SKIN, side))
        parts.append(grid(H, low, z, BOTTOM))
    for s in S.STEPS:
        u = np.r_[low, up[1:]]
        front, back = H(u, np.full(len(u), s - 1e-6)), H(u, np.full(len(u), s + 1e-6))
        parts.append(skin.strip([front, back], np.tile([0., 0, 1], (2, len(u), 1)), False, BOTTOM))
    return Mesh.join(parts)


# ---- deck -----------------------------------------------------------------------------------------

def loop(half, radius, step=.05):
    """Closed plan curve over both sides from its starboard half (from the centreline out and back), corners rounded,
    cut a little beyond the centreline for a half mesh."""
    p = np.asarray(half, float)
    r = np.broadcast_to(np.asarray(radius, float), (len(p),))
    q = fair.rounded(p, r, closed=False, steps=5)
    return fair.densify(q, step)


def half_hole(curve_uz, beyond):
    """A hole that crosses the centreline: the starboard outline closed behind u = beyond."""
    c = np.asarray(curve_uz, float)
    return np.vstack([c, (beyond, c[-1, 1]), (beyond, c[0, 1])])


OPEN_EDGE = loop(S.OPENING, [0, 0, 0, .05, .06, .3, .5, .5, .5, .5, .2, .04, .04, 0, 0])
HOLE = np.array([(0, S.HATCH_FRONT), (S.SEAM_X, S.HATCH_FRONT), (S.SEAM_X, S.HINGE + .006), (0, S.HINGE + .006)])
HATCH_EDGE = loop(HOLE, [0, .035, .035, 0])


def deck_stations(step):
    c = S.CREASE
    return stations(S.BOW, S.STERN, step, c - .035, c - .012, c + .012, c + .035, 1.08, 1.115, 1.145, 1.18, 5.63, 5.665, 5.695, 5.73, 6.065, 6.095, 6.125, 6.155)


def deck(step=.12):
    D = S.DECK
    centre = D.u_of('centre')
    us = D.lines([.2, .2, .1, .19, .2, .2, .2, .2][:len(D.runs)], bend=2, u1=centre)
    holes = [half_hole(S.deck_uz(c), centre + .3) for c in (OPEN_EDGE, HATCH_EDGE)]
    girth = skin.Girth(D, 0, centre, S.BOW, S.STERN, zero=centre)
    sh = skin.sheet(D, us, deck_stations(step), holes=holes)
    parts = [sh.part('', SKIN, girth)]
    roll = skin.roll(.006, .05, 2)
    for c in (OPEN_EDGE, HATCH_EDGE):
        parts.append(skin.rim(D, S.deck_uz(c), roll, side=-1, closed=False, material=SKIN))
    return Mesh.join(parts)


def hatch(step=.12):
    H = S.HATCH
    centre = H.u_of('centre')
    us = H.lines([.1, .05, .03, .05, .035, .17], bend=1, u1=centre)
    z0, z1 = S.HATCH_FRONT, S.HINGE
    zs = stations(z0, z1, step, 3.96, 4.0, 4.05, 4.1, 4.16, 4.215, 4.23, 5.53, 5.60, 5.66, 5.72, 5.78, 5.84, 5.88, 5.90, 5.92)
    girth = skin.Girth(H, 0, centre, z0, z1, zero=centre)
    sh = skin.sheet(H, us, zs)
    return Mesh.join([sh.part('', SKIN, girth)])


def build():
    return {'hull': both(hull()), 'deck': both(deck()), 'hatch': both(hatch())}


def main():
    a = hz.parser('Cigarette 42X exterior')
    a.add_argument('--shots', default='')
    args = a.parse()
    hz.scene.reset()
    materials()
    with hz.timer('meshes'):
        meshes = build()
    objs = [m.object(n) for n, m in meshes.items()]
    hz.log({n: m.triangles for n, m in meshes.items()}, 'total', sum(m.triangles for m in meshes.values()))
    out = hz.paths.tmp('offshore')
    import measure  # noqa: F401  the maker's photos lie in refs/
    for v in filter(None, args.shots.split(',')):
        if v.startswith('zebra'):
            kf.view.zebra(out / f'{v}.png', objs, v[6:] or 'bow_quarter')
        elif v.startswith(('c42', 'off')):
            kf.view.compare(out / f'{v}.png', kf.view.find_photo('offshore', v), kf.view.photo('offshore', v), objs)
        else:
            kf.view.shot(out / f'{v}.png', objs, v)


main()
