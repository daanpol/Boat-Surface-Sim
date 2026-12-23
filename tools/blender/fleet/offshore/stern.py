"""Stern of the Cigarette 42X: leaning black transom with exhausts, tabs and rams, and the billet swim platform."""
import numpy as np

from kf import fair, skin
from kf.core import Mesh, unit
from kf.fittings import Fittings
from kf.soft import hardware as W

import shape as S
from finish import BILLET, BLACK, PLATE, STEEL, full, half_of, wall

OUT = unit(np.array([0, -S.RAKE, 1.]))          # away from the transom


def on_transom(x, y, lift=0.):
    return np.array([x, y, S.rake(y)]) + OUT * lift


def transom():
    """The black face from the keel to the joint, with the bright strip over the joint."""
    ub, us = S.BOTTOM.lines([.3] * 6, bend=1), np.linspace(0, S.SIDE.at[-1], 7)[1:]
    low = np.vstack([S.raked(S.BOTTOM)(ub, np.full(len(ub), S.STERN)), S.raked(S.SIDE)(us, np.full(len(us), S.STERN))])
    y = np.maximum(S.transom_top(low[:, 0]) - .002, low[:, 1])
    top = np.stack([low[:, 0], y, S.rake(y)], 1)
    t = np.linspace(0, 1, 3)[:, None, None]
    face = skin.strip(low + (top - low) * t, np.tile(OUT, (3, len(low), 1)), False, BLACK)
    x = np.linspace(0, 1.19, 14)
    edge = np.stack([x, S.transom_top(x), 0 * x + S.STERN + .003], 1)
    p = np.array([(-.004, -.017), (.010, -.017), (.013, -.012), (.013, .008), (.010, .012), (-.004, .012)])
    strip = skin.sweep(edge, p[::-1] * [-1, 1], material=STEEL)
    return Mesh.join([face, strip if strip.N[:, 2].sum() > 0 else strip.flipped()])


# ---- swim platform --------------------------------------------------------------------------------

def slot(line, width):
    """Outline of a slot with round ends along a centre line."""
    p, r = np.asarray(line, float), width / 2
    d = unit(np.diff(p, axis=0))
    n = np.stack([-d[:, 1], d[:, 0]], 1)
    mid = [unit(a + b) / max(unit(a + b) @ b, .5) for a, b in zip(n[:-1], n[1:])]
    side = np.vstack([n[:1], *[m[None] for m in mid], n[-1:]]) * r
    turn = np.linspace(0, np.pi, 5)[1:-1]
    end = lambda c, a, b: [c + (a * np.cos(t) + b * np.sin(t)) * r for t in turn]
    return fair.densify(np.vstack([p + side, end(p[-1], n[-1], d[-1]), (p - side)[::-1], end(p[0], -n[0], -d[0])]), .12, closed=True)


THICK = .030
LOGO = (.33, 6.600, 6.930)      # field of the engraved emblem: half breadth, z, z


def platform():
    """Returns (plate over both sides, starboard half of the emblem field, starboard brackets)."""
    F = lambda x, z: np.stack([x, 0 * x + S.PLATFORM_Y, z], -1)
    G = lambda x, z: F(x, z) - [0, THICK, 0]
    outline = fair.densify(fair.rounded(full(S.PLATFORM), [0, .025, .05, .07, .05, .05, 0, .05, .05, .07, .05, .025], steps=4), .12, closed=True)
    slots = [slot(p, w) for p, w in S.SLOTS]
    slots += [slot(np.asarray(p) * [-1, 1], w) for p, w in S.SLOTS if min(q[0] for q in p) > 0]
    ex, z0, z1 = LOGO
    xs, zs = np.unique(np.r_[np.linspace(-1.14, 1.14, 9), -ex, ex]), np.r_[6.40, z0, z1, 7.10]
    r = .005
    inner, holes = skin.offset(F, outline, -r, True), [skin.offset(F, s, .003, True) for s in slots]
    sh = skin.sheet(F, xs, zs, holes=holes, keep=inner, flip=True, centre=False)
    field = lambda q: (np.abs(q[:, 0]) < ex) & (q[:, 1] > z0) & (q[:, 1] < z1)
    parts = [sh.part('', BILLET, None, lambda q: ~field(q)), skin.sheet(G, xs, zs, holes=slots, keep=outline, centre=False).part('', BILLET),
             skin.rim(F, inner, skin.roll(r, THICK, 2), side=-1, flip=True, material=BILLET)]
    parts += [skin.rim(F, h, skin.roll(.003, THICK, 1), side=1, flip=True, material=BILLET) for h in holes]
    return Mesh.join(parts), half_of(sh.part('', PLATE, None, field)), Mesh.join([bracket(x) for x in (.60, .93)])


def bracket(x, half=.006):
    """Drilled plate between transom and platform."""
    y1 = S.PLATFORM_Y - THICK
    a, b, c = np.array([.90, S.rake(.90) + .004]), np.array([y1, 6.84]), np.array([y1, S.STERN + .06])
    side = fair.rounded([a, a + [.115, .034], c + [-.06, .16], c + [0, .16], b, b + [-.045, .02]], [.02, .02, .03, .005, .01, .02], steps=3)
    side = fair.densify(side, .09, closed=True)
    ax, t = unit(b - a), np.linspace(0, 2 * np.pi, 9)[:-1]
    drill = [a + ax * s + [.030, .010] + r * np.stack([np.cos(t), np.sin(t)], 1) for s, r in ((.12, .022), (.21, .022), (.30, .021), (.39, .018))]
    lo, hi = side.min(0) - .01, side.max(0) + .01
    parts = []
    for s in (1, -1):
        B = lambda y, z, s=s: np.stack([0 * y + x + s * half, y, z], -1)
        m = skin.sheet(B, np.linspace(lo[0], hi[0], 3), np.linspace(lo[1], hi[1], 4), holes=drill, keep=side, centre=False).part('', BILLET)
        parts.append(m if m.N[:, 0].sum() * s > 0 else m.flipped())
    for q in (side, *drill):
        w = wall(np.c_[np.full(len(q), x + half), q], np.c_[np.full(len(q), x - half), q], np.r_[x, q.mean(0)], BILLET, True)
        parts.append(w.flipped() if q is side else w)
    return Mesh.join(parts)


# ---- on the transom -------------------------------------------------------------------------------

def tab(x0=.585, x1=.985, long=.34):
    """Trim tab hinged on the lower edge of the transom, with upright fins and its ram."""
    under = lambda x: float(S.BOTTOM(fair.locate(S.BOTTOM, np.array([x]), 0, np.array([6.2]), 0, S.BOTTOM.at[-1]), np.array([6.2]))[0, 1])
    ya, yb = under(x0) + .042, under(x1) + .042
    T = lambda x, s: np.stack([x, ya + (yb - ya) * (x - x0) / (x1 - x0) - .05 * s, S.rake(ya) - .01 + long * s], -1)
    outline = fair.densify(fair.rounded([(x0, 0), (x1, 0), (x1 - .03, 1), (x0 + .02, 1)], [0, 0, .03, .03], steps=3), .2, closed=True)
    up, parts = np.array([0, .006, 0]), []
    for s in (1, -1):
        m = skin.sheet(lambda x, q, s=s: T(x, q) + up * s, np.linspace(x0, x1, 4), np.linspace(0, 1, 3), keep=outline, centre=False).part('', BLACK)
        parts.append(m if m.N[:, 1].sum() * s > 0 else m.flipped())
    P = T(outline[:, 0], outline[:, 1])
    parts.append(wall(P + up, P - up, P - P.mean(0), BLACK, True))
    for x in (x0 + .06, x1 - .06):
        a = T(np.array([x, x, x]), np.array([.02, .92, .02])) + np.array([[0, .006, 0], [0, .006, 0], [0, .085, 0]])
        for s in (1, -1):
            parts.append(Mesh(a + [s * .004, 0, 0], np.tile([s, 0., 0], (3, 1)), [(0, 1, 2)], materials=[BLACK]).oriented())
        parts.append(skin.strip([a[1:] + [.004, 0, 0], a[1:] - [.004, 0, 0]], np.tile(unit(np.array([0, 1., .25])), (2, 2, 1)), False, BLACK))
    foot, head = T(np.array([.785]), np.array([.72]))[0] + [0, .02, 0], on_transom(.785, .80, .03)
    mid = foot + (head - foot) * .45
    parts.append(skin.tube([head, mid], .021, 10, up=(1, 0, 0), caps=True, material=BLACK))
    parts.append(skin.tube([mid, foot], .009, 8, up=(1, 0, 0), material=STEEL))
    return Mesh.join(parts)


def underwater():
    """Exhausts, tabs, backing plates and lamps, starboard (places from o16_14641930364)."""
    f = Fittings()
    for x in (.495, .655):
        f.at(W.exhaust_tip.shell(.127, .20, detail='mid'), on_transom(x, 1.010, -.03), unit(np.array([0, -.10, 1.])), (0, 1, 0))
    for y in (.985, 1.125):
        f.at(W.screw.shell(.014, 'flat', detail='far'), on_transom(.795, y, .007), OUT, (0, 1, 0))
    f.at(W.nav_side.shell('white', .16, .055, detail='far'), on_transom(.66, .60, .001), OUT, (1, 0, 0))
    f.at(W.socket_round.shell(.05, 'steel', detail='far'), on_transom(.785, .80), OUT, (0, 1, 0))
    plate = fair.rounded([(.768, .955), (.822, .955), (.822, 1.155), (.768, 1.155)], .026, steps=4)
    F = lambda x, y: np.stack([x, y, S.rake(y)], -1) + OUT * .006
    face = skin.sheet(F, [.76, .83], np.linspace(.94, 1.17, 3), keep=plate, centre=False).part('', STEEL)
    return Mesh.join([f.mesh(), tab(), face, skin.rim(F, plate, skin.roll(.002, .007, 1), side=-1, material=STEEL)])
