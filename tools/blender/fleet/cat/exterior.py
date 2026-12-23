"""Builds assets/fleet/cat.glb: everything of the MTI 340X outside the cockpit opening.

    nice -n ... node tools/blender/run.mjs tools/blender/fleet/cat/exterior.py -- [--draft] [--shots all] [--export]

shape.py holds the lines. This file makes meshes from them: skin with hatches and exact openings, black coaming, sun
deck with EVA pads, transom, hardware (kf.soft.hardware), livery, occlusion, proxy, export.
"""
import contextlib
import sys

import numpy as np

import hz
import kf
from kf import fair, skin
from kf.core import Mesh, unit
from kf.fair import Knot, Section
from kf.fittings import Fittings
from kf.skin import Gap, both
from kf.soft import hardware as W

sys.path.insert(0, str(hz.paths.TOOLS / 'fleet' / 'cat'))
import art  # noqa: E402
import shape as S  # noqa: E402

BOW, STERN = S.TIP[2], 5.236
SKIN, BLACK, NAVY, EVA, PAINT_DECK = 'paint_metallic_livery', 'gelcoat_black', 'gelcoat_navy', 'rubber_eva', 'paint_metallic_deck'


def materials():
    kf.material(SKIN, '#b9c0c8', .3, .6)
    kf.material(BLACK, '#0a0f13', .16)
    kf.material(NAVY, '#0b1420', .1)
    kf.material(EVA, '#2b2e33', .82)
    kf.material('rubber_seal', '#101113', .8)
    kf.material(PAINT_DECK, '#aeb7bf', .3, .6)
    kf.material('paint_rail', '#dfe3e6', .2, .1)


# ---- hull below the joint -------------------------------------------------------------------------

# Running surface as shares: from the tunnel wall (0) to the chine (1), and from the keel (0) to the chine height (1).
PADS = ((.10, 0), (.33, .012), (.585, .36), (.615, .335), (.925, .93), (1., 1.))


def _running(share, rise, lift):
    def line(z):
        w, c, k = S.wall_x(z), S.chine(z), S.keel_y(z)
        return w + (c[..., 0] - w) * share, k + (c[..., 1] - k) * rise + S.step_lift(z) * lift
    return line


def _side(z):
    c, j = S.chine(z), S.joint(np.maximum(z, S.TIP_OUT[2]))
    return (c[..., 0] + j[..., 0]) / 2 + .010 * fair.fade(-4.8, -3.6, z), (c[..., 1] + j[..., 1]) / 2


def _joint(z):
    j = S.joint(np.maximum(z, S.TIP_OUT[2]))
    c = S.chine(z)
    front = z < S.TIP_OUT[2]
    return np.where(front, c[..., 0], j[..., 0]), np.where(front, c[..., 1] + 1e-4, j[..., 1])


HULL = Section([Knot(_running(*PADS[0], 1), round=.012, name='pad'), Knot(_running(*PADS[1], 1), round=.012),
                Knot(_running(*PADS[2], .9), round=.004), Knot(_running(*PADS[3], .9), round=.006),
                Knot(_running(*PADS[4], .1), round=.008), Knot(_running(*PADS[5], 0), round=.005, name='chine'),
                Knot(_side, smooth=True), Knot(_joint, name='joint')], BOW, STERN)


def stations(step, *extra):
    """Mesh stations from bow to stern, closer where the shape turns quickly."""
    z = np.unique(np.r_[np.linspace(BOW, -4.0, max(6, int(1.2 / step * 1.4))), np.arange(-4.0, STERN, step), STERN, extra])
    keep = np.r_[True, np.diff(z) > step * .3]
    keep[-1] = True
    for e in extra:
        keep |= np.abs(z - e) < 1e-9
        keep &= (np.abs(z - e) > step * .3) | (np.abs(z - e) < 1e-9)
    return z[keep]


def grid(f, us, zs, material, flip=False, trim=None):
    """Plain quad mesh of f on us x zs, exact normals."""
    sh = skin.sheet(f, us, zs, flip=flip, **(trim or {}))
    return sh.part('', material)


_stern = S.stern[:5][::-1]       # plan of the transom, from the inner wall to the corner


def stern_z(x, y, top):
    """Station of the transom: its edge in plan, leaning 0.05 m forward from the joint to the chine."""
    return np.interp(x, _stern[:, 0], _stern[:, 1]) - .05 * np.clip((top - y) / .34, 0, 1)


def hull_surface(u, z):
    """HULL, drawn in at the stern so that it ends in the plane of the transom."""
    P = HULL(u, z)
    t = np.clip((P[..., 2] - 4.8) / (STERN - 4.8), 0, 1)
    end = stern_z(P[..., 0], P[..., 1], S.joint(P[..., 2])[..., 1])
    return np.where((t > 0)[..., None], HULL(u, np.where(t > 0, 4.8 + (end - 4.8) * t, P[..., 2])), P)


SIDE = skin.Girth(HULL, HULL.u_of('joint'), HULL.u_of('chine'), S.TIP_OUT[2], STERN)      # metres below the joint


def box(girth, g0, g1, z0, z1):
    """Outline of a rectangle on the flat pattern, in (u, z)."""
    return girth.back(fair.densify([(g0, z0), (g1, z0), (g1, z1), (g0, z1)], .05, closed=True))


def side(step=.1):
    """Topside from the joint to the chine, with the fields for the lettering as parts of their own."""
    zs = stations(step)
    zs = np.unique(np.r_[S.TIP_OUT[2], zs[zs >= S.TIP_OUT[2] - 1e-9]])
    sh = skin.sheet(hull_surface, HULL.lines(.13, bend=2, u0=HULL.u_of('chine')), zs, centre=False,
                    splits={'badge': box(SIDE, *art.BADGE), 'number': box(SIDE, *art.NUMBER)})
    return {'side': sh.part('', SKIN, SIDE), 'badge': sh.part('badge', SKIN, SIDE), 'number': sh.part('number', SKIN, SIDE)}


def bottom(step=.1):
    """The black running surface: three planes behind each other with the risers of the steps."""
    parts, chine = [], HULL.u_of('chine')
    zs = stations(step)
    lower = HULL.lines([.2, .3, .1, .3, .1, .2, .2][:len(HULL.runs)], bend=1, u1=chine)
    cuts = [BOW + .002, *(s for s, _ in S.STEPS), STERN]
    for a, b in zip(cuts[:-1], cuts[1:]):
        z = np.unique(np.r_[a + 1e-7, zs[(zs > a + step * .3) & (zs < b - step * .3)], b - 1e-7])
        parts.append(grid(hull_surface, lower, z, BLACK))
    for s, _ in S.STEPS:
        front, back = HULL(lower, np.full(len(lower), s - 1e-7)), HULL(lower, np.full(len(lower), s + 1e-7))
        parts.append(skin.strip([front, back], [np.tile([0., 0, 1], (len(lower), 1))] * 2, False, BLACK))
    return Mesh.join(parts)


def tunnel(step=.14):
    """Inner walls of the sponsons and the roof of the tunnel."""
    parts = []

    def wall(top):
        def f(u, z):
            x1, y1 = _running(*PADS[0], 1)(z)
            x0, y0 = top(z)
            t = np.maximum(u, 0) ** .8
            return np.stack([x0 + (x1 - x0) * (.35 * u + .65 * u ** 6), y0 + (y1 - y0) * t, z], -1)
        return f

    def lip(z):
        x = np.interp(z, S.mouth[::-1, 1][:-6], S.mouth[::-1, 0][:-6])
        return x - .006, S.deck(x, z) - .006
    corner = S.mouth[7, 1]
    parts.append(grid(wall(lip), np.linspace(0, 1, 7), np.linspace(BOW + .004, corner, 12), BLACK, flip=False))
    parts.append(grid(wall(lambda z: (S.wall_x(z), S.roof_y(z) + .02)), np.linspace(0, 1, 7), np.linspace(corner - .02, STERN, 40), BLACK))
    roof = lambda u, z: np.stack([u * S.wall_x(np.minimum(z, 5.2)), S.roof_y(z) + .02 * u ** 6, z], -1)
    front = np.array([(x / S.wall_x(-4.1), z + .004) for x, z in S.mouth[:7]])
    rear = np.array([(x / S.wall_x(5.2), z) for x, z in S.stern[3:]][::-1])
    hole_f = np.vstack([front, [(1.2, -4.13), (1.2, -4.6), (-.2, -4.6), (-.2, front[0, 1])]])
    hole_r = np.vstack([rear, [(1.2, rear[-1, 1]), (1.2, 6), (-.2, 6), (-.2, rear[0, 1])]])
    parts.append(grid(roof, np.linspace(0, 1, 7), np.linspace(-4.3, 5.66, 60), BLACK, flip=True, trim={'holes': [hole_f, hole_r]}))
    return Mesh.join([p.moved(N=p.N) for p in parts])


# ---- deck -----------------------------------------------------------------------------------------

def deck_uz(plan):
    p = np.asarray(plan, float)
    return np.stack([S.deck_u(p[:, 0], p[:, 1]), p[:, 1]], 1)


def _nose_cut():
    """Where the bevel of the nose leaves the deck, from the inner edge to the joint, in (u, z)."""
    us = np.linspace(-.02, 1.6, 90)
    lo, hi = np.full(len(us), BOW - .1), np.full(len(us), -4.4)
    for _ in range(40):
        mid = (lo + hi) / 2
        ahead = S.nose(S.deck_surface(np.clip(us, 0, 2), mid)) > 0
        lo, hi = np.where(ahead, mid, lo), np.where(ahead, hi, mid)
    return np.stack([us, hi], 1)


NOSE = _nose_cut()


def deck_edge():
    """Front edge of the deck in (u, z): centreline, tunnel mouth, inner edge of the sponson, up to the nose bevel."""
    m = deck_uz(fair.densify(fair.rounded(S.mouth, .022, closed=False, steps=4), .06))
    cut = np.interp(m[:, 0], NOSE[:, 0], NOSE[:, 1])
    ahead = (m[:, 1] < cut) & (m[:, 1] < -4.8)
    first = int(np.argmax(ahead))
    a, b = m[first - 1], m[first]
    f = (a[1] - cut[first - 1]) / ((a[1] - cut[first - 1]) - (b[1] - cut[first]))
    corner = a + (b - a) * f
    return np.vstack([m[:first], corner])


FRONT = deck_edge()
OUT = 2.25          # beyond the centreline, where trimming curves are closed


def front_hole():
    nose = NOSE[NOSE[:, 0] < FRONT[-1, 0] - 1e-6][::-1]
    nose = nose[nose[:, 0] >= 0]
    end = np.array([0, np.interp(0, NOSE[:, 0], NOSE[:, 1])])
    return np.vstack([FRONT, nose, end, (-.1, end[1]), (-.1, -6), (OUT, -6), (OUT, FRONT[0, 1])])


def rear_edge():
    p = fair.densify(S.stern, .05)
    inner = p[:, 0] < S.shoulder_start(np.minimum(p[:, 1], 5.236))
    q = deck_uz(p)
    # On the round shoulder u is found from x by search.
    u = fair.locate(S.deck_surface, p[~inner, 0], 0, p[~inner, 1], 0, 1)
    q[~inner, 0] = u
    q[0, 0] = -.001
    return q


REAR = rear_edge()


def hole_rear():
    return np.vstack([REAR, (OUT, REAR[-1, 1]), (OUT, 6.2), (-.1, 6.2), (-.1, REAR[0, 1])])


def opening():
    """The hole for coaming, cockpit and sun deck: just inside the outer edge of the coaming."""
    s = np.linspace(0, 1, 150)
    p = S.foot(s)[:, [0, 2]]
    q = deck_uz(p)
    q[0, 0] = 2
    end = q[-1]
    return np.vstack([q, (OUT, end[1]), (OUT, q[0, 1])])


def rounded(points, radius, step=.06, steps=5):
    return fair.densify(fair.rounded(np.array(points) * [S.WIDE, 1], radius, steps=steps), step, closed=True)


HATCHES = {
    'hatch_fwd': rounded([(.812, -1.909), (1.421, -1.909), (1.421, -.892), (.812, -.892)], .062),
    'hatch_aft': rounded([(.978, 3.521), (1.402, 3.521), (1.408, 4.183), (.772, 4.183)], [.05, .06, .06, .05]),
}
# The small access lid inside the forward hatch: a seam, not a gap with depth.
SEAM = rounded([(.899, -1.845), (1.355, -1.845), (1.355, -1.572), (1.129, -1.505), (.899, -1.572)], [.035, .035, .02, .012, .02], .08, 3)


def gaps():
    return [Gap(deck_uz(c), name, .008, .003, .018) for name, c in HATCHES.items()] + [Gap(deck_uz(SEAM), 'access', .003, .0015, .008)]


DECK = skin.Girth(S.deck_surface, 2, 0, BOW, 5.66)      # metres from the centreline outwards


def plan_uv(P):
    """Place on the flat pattern of the deck for points on or just under it: rims, gap walls, nose."""
    x, z = np.abs(P[:, 0]), P[:, 2]
    e = S.shoulder_start(z)
    u = np.where(x < e, S.deck_u(np.minimum(x, e), z), 1 - np.arcsin(np.clip((x - e) / (S.joint(z)[:, 0] - e), 0, 1) ** (1 / .86)) / (np.pi / 2))
    return DECK(np.stack([u, z], 1))


def deck(step=.1):
    """Silver deck with hatches. Returns the painted parts and the small walls that take their colour from beside them."""
    zs = stations(step)
    zs = np.r_[zs[zs < STERN - .02], np.linspace(STERN, 5.66, 5)]
    us = np.r_[np.linspace(0, 1, 9)[:-1], np.linspace(1, 2, 15)]
    lines = []
    fwd = np.linspace(-4.05, S.CREASE_END - .1, 24)
    for c in (S.crease_a, S.crease_b, S.crease_c):
        lines.append(np.stack([S.deck_u(c(fwd)[:, 0], fwd), fwd], 1))
    z = np.linspace(4.46, 5.20, 12)
    for edge in (S.BED_OUT, S.BED_IN):
        for low in (False, True):
            zz = z if edge is S.BED_OUT else np.linspace(4.56, 5.17, 10)
            x = S.bed_edge(edge, zz, low)
            lines.append(np.stack([S.deck_u(x, zz), zz], 1))
    g = gaps()
    x1, z0, z1 = art.LETTERS
    letters = deck_uz(fair.densify([(-.03, z0), (x1, z0), (x1, z1), (-.03, z1)], .05, closed=True))
    sh = skin.sheet(S.deck_surface, us, zs, holes=[front_hole(), hole_rear(), opening()], gaps=g, lines=lines, splits={'letters': letters})
    top = Mesh.join([sh.part(n, SKIN, DECK) for n in ('', *(x.name for x in g))])
    walls = Mesh.join([skin.gap_walls(S.deck_surface, x, SKIN) for x in g] + [deck_rims()])
    return {'deck': top, 'letters': sh.part('letters', SKIN, DECK)}, walls


def deck_rims():
    """Rolled front edge over the tunnel mouth, nose bevel, and the rear edge with its wall."""
    front = skin.rim(S.deck_surface, FRONT, skin.roll(.008, .028, 3), side=1, closed=False, material=SKIN)
    # Over the transom only a rolled edge, the notch between the engines and the tail gets a wall.
    x = S.deck_surface(REAR[:, 0], REAR[:, 1])[:, 0]
    rear = [skin.rim(S.deck_surface, REAR[m], skin.roll(.008, d, 3), side=-1, closed=False, material=SKIN)
            for m, d in ((x > .635, .014), (x < .665, .10))]
    # Nose: flat face between the cut on the deck and the lower edge.
    keep = (NOSE[:, 0] >= 0) & (NOSE[:, 0] <= FRONT[-1, 0])
    top = np.vstack([S.deck_surface(NOSE[keep, 0], NOSE[keep, 1]), S.deck_surface(FRONT[-1:, 0], FRONT[-1:, 1])])[::-1]
    t = fair.arc_length(top) / fair.arc_length(top)[-1]
    low = S.TIP + (S.TIP_OUT - S.TIP) * t[:, None]
    n = np.tile(S._nose, (len(t), 1))
    return Mesh.join([front, *rear, skin.strip([low, top], [n, n], False, SKIN)])


# ---- coaming --------------------------------------------------------------------------------------

_mid = S.band(np.full(400, .5), np.linspace(0, 1, 400))
_run = fair.arc_length(_mid)


def band_uv(ts):
    """(t, s) on the band to metres: up from the deck, and along it from the bow."""
    t, s = ts.T
    return np.stack([t * np.linalg.norm(S.crest(s) - S.foot(s), axis=1), np.interp(s, np.linspace(0, 1, 400), _run)], 1)


def logo_field():
    """The part of the band that carries the maker's logo, in (t, s)."""
    s0, s1 = np.interp(art.LOGO[1], S.crest(np.linspace(0, 1, 400))[60:, 2], np.linspace(0, 1, 400)[60:])
    return fair.densify([(.10, s0), (.86, s0), (.86, s1), (.10, s1)], .05, closed=True)


def coaming(ns=120):
    """Black band around the cockpit and the ridges beside the sun deck. Returns the logo field and the rest."""
    s = np.linspace(0, 1, ns)

    def f(t, q):
        P = S.band(np.clip(t, -1e-3, 1.001), np.clip(q, 0, 1))
        P[..., 0] = np.where(np.asarray(q) <= 0, 0, P[..., 0])        # meets its mirror image
        return P
    sh = skin.sheet(f, [0, .12, .3, .5, .7, .86, .96, 1.], s, splits={'logo': logo_field()})
    N = fair.normal(f, np.ones(ns), s)
    N[N[:, 1] < 0] *= -1
    N[0, 0] = 0
    # Over the crest and down on the inside: a round edge, then the inner face.
    c = S.crest(s)
    c[0, 0] = 0
    tangent = unit(np.gradient(c, axis=0))
    up = unit(N)
    inward = unit(np.cross(tangent, up))
    inward = np.where(((inward * np.stack([-c[:, 0], 0 * s, 1.35 - c[:, 2]], 1)).sum(1) < 0)[:, None], -inward, inward)
    inward[0, 0] = 0        # both halves meet on the centreline
    inward = unit(inward)
    r = .012
    rows, normals = [], []
    for a in np.radians([0, 30, 60, 90, 120]):
        rows.append(c - up * r + (up * np.cos(a) + inward * np.sin(a)) * r)
        normals.append(up * np.cos(a) + inward * np.sin(a))
    low = c.copy()
    zdeck = c[:, 2] > 2.75
    depth = np.where(zdeck, c[:, 1] - S.sundeck(np.minimum(c[:, 0], 1), c[:, 2]) - .004, .05)
    x_in = np.where(zdeck, np.minimum(S.eva_edge(c[:, 2]) + .004, c[:, 0] - .012), c[:, 0])
    flat = unit(inward * [1, 0, 1])
    low = np.where(zdeck[:, None], np.stack([x_in, c[:, 1] - depth, c[:, 2]], 1), rows[-1] - np.array([0, .05, 0]) + flat * .004)
    n = unit(np.cross(tangent, rows[-1] - low))
    n = np.where(((n * flat).sum(1) < 0)[:, None], -n, n)
    rows += [rows[-1], low]
    normals += [n, n]
    # The open end at the tail: from the outer face over the round edge to the inner face.
    ring_ = np.vstack([f(np.linspace(0, 1, 8), np.ones(8)), np.array(rows)[1:, -1]])
    ring_ = np.vstack([ring_, ring_.mean(0)])
    k = len(ring_) - 1
    end = Mesh(ring_, np.tile([0., 0, 1], (k + 1, 1)), [(i, i + 1, k) for i in range(k - 1)] + [(k - 1, 0, k)], materials=[NAVY]).oriented()
    return sh.part('logo', SKIN, band_uv), Mesh.join([sh.part('', NAVY, band_uv), skin.strip(rows, normals, False, NAVY), end])


# ---- sun deck -------------------------------------------------------------------------------------

def sun_base(x, z):
    return np.stack([x, S.sundeck(x, z), z], -1)


def _px(*points):
    """Marks in cat2-030 (original pixels) to plan metres on the sun deck."""
    p = np.array(points, float)
    z = np.interp(p[:, 0], (1674, 1725, 1836, 1877, 1986, 2122, 2206), (2.853, 3.114, 3.691, 3.903, 4.483, 5.215, 5.641))
    k = np.interp(z, (2.85, 5.64), (.00512, .00517))        # a pixel is larger on the lower tail
    return np.stack([(944 - p[:, 1]) * k * S.WIDE, z], 1)


def mirrored_loop(half):
    """Closed curve from its starboard half, given from the centreline (or beyond it) outwards and back."""
    h = np.asarray(half, float)
    return np.vstack([h, (h * [-1, 1])[::-1]])


def ribs(z):
    """Half breadth of the two painted ribs that run down the sun deck."""
    return np.interp(z, (2.853, 5.215), (.276, .163)) * S.WIDE


def _hatch(front, corner, slant, aft, r):
    """Outline of a sun deck hatch: square in front, slanted sides."""
    a, b, c, d = _px((front, 944), (front, corner), (aft, slant), (aft, 944))
    loop = mirrored_loop([a * [0, 1] + [1e-3, 0], b, c, d * [0, 1] + [1e-3, 0]])
    return fair.densify(fair.rounded(loop, [0, r, r, 0, 0, r, r, 0], steps=5), .05, closed=True)


def ring(curve, width):
    """A channel along a closed curve: outer and inner parallel as two loops joined by a slit."""
    f = lambda x, z: np.stack([x, 0 * x, z], -1)
    out, inn = skin.offset(f, curve, width / 2), skin.offset(f, curve, -width / 2)
    return np.vstack([out, out[:1], inn[:1], inn[1:][::-1], inn[:1], out[:1] + 1e-6])


def bar(p, q, width):
    """A straight channel between two plan points."""
    p, q = np.asarray(p, float), np.asarray(q, float)
    d = unit(q - p)
    n = np.array([-d[1], d[0]]) * width / 2
    return fair.densify([p + n, p - n, q - n, q + n], .06, closed=True)


HATCH_A, HATCH_B = _hatch(1704, 784.6, 818, 1836, .055), _hatch(1876.5, 842, 874, 2002, .055)
# Foot wells in the hatches: front, starboard corner, aft corner, aft. Deepest in front, level with the deck aft.
WELLS = [(_px((1739, 811), (1821, 837)), .042), (_px((1896, 862), (1977, 889)), .038)]


def well_depth(well, depth):
    z0, z1 = well[0, 1], well[1, 1]
    return lambda z: depth * np.clip((z1 - z) / (z1 - z0), 0, 1) + .0015


def pockets(well):
    """The three parts of a foot well between the ribs: plan outlines."""
    (x0, z0), (x1, z1) = well
    w = .017
    side = [(ribs(z0) + w, z0), (x0, z0), (x1, z1), (ribs(z1) + w, z1)]
    mid = [(-ribs(z0) + w, z0), (ribs(z0) - w, z0), (ribs(z1) - w, z1), (-ribs(z1) + w, z1)]
    loop = lambda p: fair.densify(fair.rounded(p, .006, steps=2), .06, closed=True)
    return [loop(side), loop(mid), loop([(-x, z) for x, z in side][::-1])]


END = 5.215          # aft end of the main covering


def sundeck():
    z0, z1 = S.BULKHEAD - .035, 5.655
    zs = np.r_[np.arange(z0, z1 - .05, .12), z1]
    xs = np.linspace(-.96, .96, 17)
    edge = np.linspace(z0, z1, 40)
    out = np.stack([np.maximum(S.eva_edge(edge), .09) + .012, edge], 1)
    border = np.vstack([out, (out * [-1, 1])[::-1]])
    wells = [(p, w, d) for w, d in WELLS for p in pockets(w)]
    base = skin.sheet(sun_base, xs, zs, holes=[p for p, _, _ in wells], keep=border, flip=True, centre=False)
    parts = [base.part('', PAINT_DECK)]
    # Foam covering with its channels.
    zz = np.linspace(S.BULKHEAD + .012, END, 30)
    foam = np.stack([S.eva_edge(zz) - .010, zz], 1)
    foam = np.vstack([foam, (foam * [-1, 1])[::-1]])
    rib = lambda s: fair.densify([(s * ribs(2.7) - .014, 2.7), (s * ribs(5.4) - .014, 5.4), (s * ribs(5.4) + .014, 5.4), (s * ribs(2.7) + .014, 2.7)], .1, closed=True)
    slot = lambda px: fair.densify(fair.rounded(np.vstack([_px((px, 949.5), (px + 30, 949.5), (px + 30, 938.5), (px, 938.5))]), [0, .024, .024, 0], steps=5), .03, closed=True)
    cross = bar(_px((1876.5, 800))[0], _px((1876.5, 1088))[0], .012)
    margin = [skin.offset(lambda x, z: np.stack([x, 0 * x, z], -1), p, .003) for p, _, _ in wells]
    channels = [rib(1), rib(-1), ring(HATCH_A, .012), ring(HATCH_B, .012), slot(1836), slot(2002), cross, *margin]
    parts.append(skin.pad(sun_base, np.linspace(-.93, .93, 13), np.arange(2.7, 5.4, .14), foam, channels, .006, .0015, EVA, flip=True))
    for loop, well, depth in wells:
        d = well_depth(well, depth)
        floor = lambda x, z, d=d: sun_base(x, z) - np.stack([0 * x, d(z), 0 * x], -1)
        pad = lambda x, z, d=d: sun_base(x, z) - np.stack([0 * x, d(z) - .005, 0 * x], -1)
        P = sun_base(loop[:, 0], loop[:, 1])
        low = floor(loop[:, 0], loop[:, 1])
        c = loop.mean(0)
        inward = unit(np.stack([c[0] - loop[:, 0], 0 * loop[:, 0], c[1] - loop[:, 1]], 1))
        e = np.roll(P, -1, 0) - np.roll(P, 1, 0)
        n = unit(np.cross(e, [0, 1, 0]))
        n = np.where(((n * inward).sum(1) < 0)[:, None], -n, n)
        parts.append(skin.strip([P, low], [n, n], True, PAINT_DECK))
        inner = skin.offset(lambda x, z: np.stack([x, 0 * x, z], -1), loop, -.004)
        lo, hi = loop.min(0), loop.max(0)
        parts.append(skin.sheet(pad, np.linspace(lo[0] - .02, hi[0] + .02, 4), np.linspace(lo[1] - .02, hi[1] + .02, 5), keep=inner, flip=True, centre=False).part('', EVA))
        parts.append(skin.sheet(floor, np.linspace(lo[0] - .02, hi[0] + .02, 3), np.linspace(lo[1] - .02, hi[1] + .02, 3), keep=loop, flip=True, centre=False).part('', PAINT_DECK))
    # Small step pad on the tail.
    tail = fair.densify(fair.rounded(mirrored_loop(_px((2141, 917), (2199, 922.5))), .012, steps=3), .05, closed=True)
    parts.append(skin.pad(sun_base, np.linspace(-.2, .2, 5), np.linspace(5.2, 5.7, 5), tail, (), .006, .0015, EVA, flip=True))
    # Front edge: rolled over the bulkhead behind the seats.
    x = np.linspace(-S.eva_edge(2.83) - .01, S.eva_edge(2.83) + .01, 14)
    front = np.stack([x, np.full(14, z0)], 1)
    parts.append(skin.rim(sun_base, front, skin.roll(.012, .10, 3), side=1, closed=False, flip=True, material=PAINT_DECK))
    return Mesh.join(parts)


# ---- transom --------------------------------------------------------------------------------------

def transom():
    """Black faces that close the sponsons, and the end of the tail."""
    x = np.r_[np.linspace(S.wall_x(5.2), 1.28, 10), np.linspace(1.30, S.joint(5.19)[0] - .002, 5)]
    edge = S.stern[:5][::-1]
    z_top = np.interp(x, edge[:, 0], edge[:, 1])
    u = fair.locate(S.deck_surface, x, 0, np.minimum(z_top, 5.236), 0, 2)
    top = S.deck_surface(u, z_top) - [0, .010, 0]
    ring_ = HULL(np.linspace(HULL.at[0], HULL.at[-1], 160), np.full(160, 5.19))
    low_y = np.interp(x, ring_[:, 0], ring_[:, 1])
    low = np.stack([x, low_y, stern_z(x, low_y, S.joint(5.19)[1])], 1)
    t = np.linspace(0, 1, 4)[:, None, None]
    rows = top + (low - top) * t
    n = np.broadcast_to(np.array([0, -.14, .99]), rows.shape)
    return skin.strip(rows, n, False, BLACK)


def rail():
    """Rub rail over the joint of hull and deck, with its dark seam under it."""
    z = np.r_[np.linspace(S.TIP_OUT[2] + .02, -4, 14), np.linspace(-3.8, 5.17, 60)]
    j = S.joint(z)
    path = np.stack([j[:, 0], j[:, 1], z], 1)
    k = np.clip((z - z[0]) / .25, .15, 1)
    p = np.vstack([skin.arc((.003, .001), .0065, 100, -60, 5), [(.0052, -.0062), (-.004, -.0068)]])
    q = np.array([(.0, -.0068), (-.0005, -.013)])
    bright = skin.sweep(path, p[::-1] * [-1, 1], scale=k, material='paint_rail')
    return Mesh.join([bright])


# ---- hardware -------------------------------------------------------------------------------------

def on_deck(x, z):
    return deck_uz([(x, z)])


def hardware():
    """Cleats, latches, hinges, caps. Marks x, z from the calibrated photos, starboard; forward is the +Y of the part."""
    f, sun = Fittings(S.deck_surface, on_deck), Fittings(sun_base, lambda x, z: (x, z), flip=True)
    w, d = S.WIDE, 'mid'
    for x, z in ((1.364, -2.475), (1.419, .961), (1.386, 4.356)):
        f.put(W.cleat_flush.shell(length=.215, width=.036, detail='far'), x * w, z)
    for x, z, size in ((1.128, -1.579, .070), (1.331, -1.395, .070), (1.095, 4.091, .072)):
        f.put(W.latch_round.shell(size, detail=d), x * w, z)
    for x, z in ((.812, -1.776), (.812, -1.023)):          # hinge line along z: the leaves lie across x
        f.put(W.hinge_flush.shell((.055, .050), detail='far'), x * w, z, forward=(1, 0, 0))
    for x, z in ((1.26, -1.843), (.997, -1.843)):
        f.put(W.hinge_flush.shell((.045, .036), .003, detail='far'), x * w, z)
    for x, z in ((1.29, 3.521), (1.057, 3.521)):
        f.put(W.hinge_flush.shell((.055, .046), detail='far'), x * w, z)
    for x, z in ((1.328, -.367), (1.299, 3.173)):
        f.put(W.vent_round.shell(.058, detail=d), x * w, z)
    f.put(W.filler.shell(.085, detail=d), 1.187 * w, 3.047)
    sun.put(W.latch_round.shell(.085, detail=d), .516 * w, 3.114, lift=.0065)
    for z in (3.691, 3.903):
        sun.put(W.hinge_flush.shell((.048, .044), .012, detail='far'), .408 * w, z, lift=.0065)
    centre = Fittings(sun_base, lambda x, z: (x, z), flip=True)
    centre.put(W.latch_round.shell(.085, detail=d), 0, 4.483, lift=.0065)
    dome = Fittings(S.deck_surface, on_deck)
    dome.put(_round_lamp('white', .062), 0, -2.572)       # dome light in the M
    # Where the rigging of each engine leaves the deck: boot of the 70 mm loom, plate of the steering lines.
    f.put(W.hose_flange.shell(.130, .072, detail='far'), 1.08 * w, 5.02)
    f.put(W.vent_round.shell(.085, detail=d), .92 * w, 4.86)
    # Black handle beside the tail, to climb out of the water.
    f.put(W.grab_rail.shell(.17, .042, .0075, 'black', detail='far'), .245 * w, 5.44)
    # Towing eye in the stem of each sponson.
    z = -4.93
    n = unit(np.array([0, -.02, S.keel_y(z + .01) - S.keel_y(z - .01)]))
    stem = np.array([S.wall_x(z) + .02, S.keel_y(z), z])
    f.at(W.u_bolt.shell(.062, .010, .042, detail='far'), stem + n * .001, n, (0, 1, -.4))
    # Screws of the joint, one every 0.2 m through the rail.
    zs = np.arange(-4.6, 5.15, .20)
    j = S.joint(zs)
    f.shell.join(W.screws.shell(kf.core.to_blender(np.stack([j[:, 0] + .0092, j[:, 1] + .001, zs], 1)), kf.core.to_blender(np.tile([1., 0, 0], (len(zs), 1))), .0075, detail='far'))
    return Mesh.join([both(f.mesh(), sun.mesh()), centre.mesh(), dome.mesh()])


def lamps():
    """Round side lights on the shoulder, a small white light at the end of the tail."""
    out = {}
    z = np.array([-2.198])
    u = fair.locate(S.deck_surface, np.array([1.016]), 1, z, .02, .98)
    P, n = S.deck_surface(u, z)[0], fair.normal(S.deck_surface, u, z)[0]
    for name, colour, side_ in (('lamp_starboard', 'green', 1), ('lamp_port', 'red', -1)):
        flip = np.array([side_, 1, 1])
        out[name] = Fittings().at(_round_lamp(colour), P * flip, n * flip).mesh(), P * flip
    P = np.array([0, S.sundeck(0, 5.60) + .012, 5.60])
    out['lamp_white'] = Fittings().at(_round_lamp('white', .045), P, (0, .55, .83)).mesh(), P
    return out


def _round_lamp(colour, size=.075):
    s, r = W.Shell(), size / 2
    W.lathe(s, W.fillet([(r, 0), (r, .0035), (r * .74, .0050), (r * .70, .0020)], [0, .0016, .0012, 0], 'mid'), 'steel', 'mid')
    W.lathe(s, W.fillet([(r * .71, .0016), (r * .60, .0048), (r * .3, .0066), (0, .0070)], [0, r * .2, r * .2, 0], 'mid'), colour + '_light', 'mid')
    return s


# ---- far away -------------------------------------------------------------------------------------

def proxy(colours):
    """Closed low mesh for reflections and ray traced shadows, coloured by the average livery."""
    zs = np.r_[-5.16, -4.9, -4.5, -4.12, np.linspace(-3.6, 4.8, 12), 5.2]
    parts = []
    # One sponson with its deck.
    rows = []
    for z in zs:
        x = np.linspace(S.wall_x(z), S.joint(max(z, S.TIP_OUT[2]))[0], 6) if z > S.TIP_OUT[2] else np.linspace(S.wall_x(z), S.wall_x(z) + .02 + (z - BOW), 6)
        e = np.minimum(x, S.shoulder_start(z))
        top = S.deck(e, z) - np.array([0, 0, 0, 0, .02, .16])
        u = np.linspace(HULL.at[0], HULL.at[-1], 8)
        low = HULL(u, np.full(8, z))
        rows.append(np.vstack([np.stack([x, np.maximum(top, low[-1, 1]), np.full(6, z)], 1)[::-1], low]))
    parts.append(skin.closed(rows, colour=colours['side'], whole=True))
    # Bridge between them and the superstructure on top.
    bridge = []
    for z in np.r_[-4.2, np.linspace(-3.6, 5.2, 10)]:
        x = np.linspace(-1, 1, 7) * (S.wall_x(z) + .03)
        bridge.append(np.vstack([np.stack([x, S.deck(np.abs(x), z), 0 * x + z], 1), np.stack([x[::-1], 0 * x + S.roof_y(z), 0 * x + z], 1)]))
    top = []
    for z in np.r_[-.35, -.1, .2, .7, 1.4, 2.0, 2.5, 2.84, 3.4, 4.2, 5.0, 5.6]:
        s = np.linspace(0, 1, 300)
        c, f = S.crest(s), S.foot(s)
        xf, xc = np.interp(z, f[:, 2], f[:, 0]), np.interp(z, c[:, 2], c[:, 0]) if z > c[0, 2] else .02
        yc = np.interp(z, c[:, 2], c[:, 1]) if z > c[0, 2] else S.deck(0, z) + .03
        yf = S.deck(xf, z)
        ring_ = np.array([(-xf, yf), (-xc, yc), (-xc * .5, yc), (xc * .5, yc), (xc, yc), (xf, yf), (xf, yf - .08), (-xf, yf - .08)])
        top.append(np.c_[ring_, np.full(len(ring_), z)])
    return Mesh.join([both(*parts), skin.closed(bridge, colour=colours['deck'], whole=True), skin.closed(top, colour=colours['black'], whole=True)])


# ---- the boat -------------------------------------------------------------------------------------

CUT = .35       # long charts are cut beside the cockpit, where the deck is narrow


def build(step=.1, size=4096, samples=128):
    """All meshes with livery and occlusion. Returns ({node: Mesh}, {lamp: (Mesh, pivot)}, (picture, occlusion), colours)."""
    top, walls = deck(step)
    topside = side(step)
    badge, band_ = coaming()
    paint = kf.livery.Skin(size)
    # Stripes run fore and aft: more pixels across them than along them. Deck and side are the same on both sides.
    paint.add('deck', top['deck'], (1.5, .72), cut=(CUT,), shared=True)
    paint.add('side', topside['side'], (1.5, .72), cut=(CUT,), shared=True)
    paint.add('letters', top['letters'], 1.5, across=True)
    paint.add('badge', topside['badge'], 1.4)
    paint.add('number', topside['number'], 2.)
    paint.add('logo', badge, 2.)
    paint.edge('deck', walls, plan_uv(walls.P))
    paint.place()
    with hz.timer('livery'):
        marks = art.Marks(Mesh.join(list(top.values())), Mesh.join(list(topside.values())), lambda p: DECK(deck_uz(p)))
        picture = art.paint(paint.atlas, marks)
        art.logo(picture, badge, marks)
    under = Mesh.join([both(bottom(step)), both(tunnel(), transom()), both(rail())])
    # Plain parts take their colour from a spot of the livery: one material less, and no edge around the logo.
    band_, sun = both(band_), sundeck()
    for m, old, spot in ((band_, NAVY, paint.atlas['logo_s'].uv(badge.uv0.max(0) - [.05, .03])), (sun, PAINT_DECK, paint.atlas['deck_0'].uv((.35, -1.2)))):
        m.materials = [SKIN if n == old else n for n in m.materials]
        m.uv1 = np.tile(spot, (len(m.P), 1))
    ware = Mesh.join([band_, sun, hardware()])
    with hz.timer('occlusion'):
        ao = kf.bake.occlusion(paint.painted, [*paint.edges, under, ware], size=2048, samples=samples)
    colours = {k: kf.bake.average(paint.named(k), picture.colour) for k in ('deck', 'side')}
    colours['black'] = (.004, .006, .009)
    nodes = {'hull': Mesh.join([*paint.named('deck', 'side', 'letters', 'badge', 'number'), *paint.edges, under]),
             'deckware': Mesh.join([ware, *paint.named('logo')])}
    return nodes, lamps(), (picture, ao), colours


# Close looks, about two metres away, for facets, gaps and lettering.
NEAR = {'near_hatch': dict(pos=(2.5, 2.1, -2.6), look=(1.0, 1.08, -1.4), fov=42), 'near_name': dict(pos=(3.0, 1.1, -3.9), look=(1.4, .85, -2.75), fov=30),
        'near_logo': dict(pos=(3.0, 1.9, 1.2), look=(1.15, 1.2, 2.6), fov=38), 'near_stern': dict(pos=(2.5, 1.9, 6.6), look=(.9, .8, 4.5), fov=42),
        'near_side': dict(pos=(3.6, .9, 4.2), look=(1.5, .75, 2.9), fov=45), 'near_bow': dict(pos=(1.6, 1.5, -7.4), look=(.55, .8, -4.6), fov=40)}


def report():
    """Distance of the skin below the joint to the KEEL 41 hull and to the closed shell the physics uses."""
    old = kf.legacy.load('cat')
    wet = Mesh.join([*side().values(), bottom()])
    for name, ref in (('KEEL 41 skin', old.skin_mesh()), ('pressure shell', kf.legacy.pressure('cat'))):
        for part, top, fore in (('below the joint', 9., -5.), ('below the static waterline', .36, -5.), ('planing surface, aft of z -2.5', .36, -2.5)):
            hz.log(name, part)
            kf.view.deviation(wet, ref, lambda P: (P[:, 1] < top) & (P[:, 2] > fore) & (P[:, 2] < 5.15))


def main():
    a = hz.parser('MTI 340X exterior')
    a.add_argument('--shots', default='')
    a.add_argument('--engine', default='CYCLES')
    a.add_argument('--export', action='store_true')
    a.add_argument('--draft', action='store_true', help='half the texture size')
    a.add_argument('--report', action='store_true', help='only the distance to the old hull')
    args = a.parse()
    hz.scene.reset()
    materials()
    if args.report:
        return report()
    out = hz.paths.tmp('cat')
    with hz.timer('meshes'):
        nodes, lights, (picture, ao), colours = build(size=2048 if args.draft else 4096)
    livery_, rough, metal = picture.save(out, 'cat')
    kf.bake.textured(SKIN, livery_, kf.bake.orm(out, 'cat', ao, rough, metal))
    top = kf.pack.root('cat', id='cat', length=S.LENGTH, beam=S.BEAM)
    objs = [m.object(n, parent=top) for n, m in nodes.items()]
    objs += [m.object(n, origin=p, parent=top) for n, (m, p) in lights.items()]
    hz.log({n: m.triangles for n, m in nodes.items()}, 'total', sum(m.triangles for m in nodes.values()) + sum(m.triangles for m, _ in lights.values()))
    far = proxy(colours).object('proxy', parent=top)
    far.hide_render = True
    hz.log('proxy', sum(len(p.vertices) - 2 for p in far.data.polygons), 'triangles')
    if args.export:
        kf.pack.lods(*objs[:2])
        kf.pack.export([top, *objs, far], 'assets/fleet/cat.glb', max_kb=1600, max_tris=60000)
    shots = list(filter(None, args.shots.split(',')))
    with hz.gpu_slot() if shots else contextlib.nullcontext():
        for v in shots:
            if v.startswith('zebra'):
                kf.view.zebra(out / f'{v}.png', objs, v[6:] or 'bow_quarter')
            elif v.startswith('cat2'):
                # In cat2-041 the boat hangs in a lift, afloat it lies at 0.42 m.
                kf.view.compare(out / f'{v}.png', kf.view.find_photo('cat', v), kf.view.photo('cat', v), objs, water=None if v == 'cat2-041' else .42)
            else:
                kf.view.shot(out / f'{v}.png', objs, NEAR.get(v, v), water=.42)


if __name__ == '__main__':
    main()
