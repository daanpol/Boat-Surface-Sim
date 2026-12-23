"""Cockpit cell of the U-11: everything that is laminate, glass or bolted to it. Starboard half, mirrored by the caller.

The outer skin is shape.hood(u, z) of the exterior builder. The inner face runs `WALL` inside it, so a line of the hood can
never disagree with the line inside. Places inside come from four onboard cameras (onboard.json) and twelve outside
photos: sill edge (0.317, 0.70), strut foot (0.160, 1.088, -1.865), beam (y 0.80, z -2.07), hinge tubes (0.057, 1.022, -2.045).
"""
import math

import numpy as np

import shape
from kf import helm as H
from kf import fair
from kf.helm.geo import chunk, circle, grid_faces, lathe, lengths, move, near, outline, patch, rbox, rect, resample, rot, segs, sheet, spline, sweep, tube, unit

V = np.array
TUB = H.mats.use('gelcoat_tub', '#cdd5cf', .27)
WORN = H.mats.use('gelcoat_tub_edge', '#e4e8e2', .4)
DECK = H.mats.use('paint_satin_deck', '#8d9497', .42)
SEAL = H.mats.use('rubber_sealant', '#0c0c0d', .62)
STEEL = H.mats.use('alloy_nickel_nut', '#9a968e', .34, 1)
WASHER = H.mats.use('alloy_brushed_washer', '#a9a294', .4, 1)
DAUB = H.mats.use('paint_yellow_mark', '#e8c21a', .45)
GLASS = 'glass'
WALL, PANE = .012, .004                                       # inner face and glass, metres inside the outer skin
G = .62                                                      # metres of girth for one unit of u, near the windows


# ---- the skin, seen from inside ------------------------------------------------------------------------------------

def inside(g, z, depth):
    """Point `depth` metres inside the hood. g = u * G, so that both parameters are about metres."""
    u, z, depth = np.broadcast_arrays(np.asarray(g, float) / G, np.asarray(z, float), np.asarray(depth, float))
    e = 1e-3
    n = unit(np.cross(shape.hood(u, z + e) - shape.hood(u, z - e), shape.hood(u + e, z) - shape.hood(np.abs(u - e), z) * np.where(u < e, -1, 1)[..., None] ** V([1, 0, 0])))
    return shape.hood(u, z) - n * depth[..., None]


def g_of(y, z):
    """g of the hood at height y."""
    y, z = np.broadcast_arrays(np.asarray(y, float), np.asarray(z, float))
    return shape.on_hood(np.stack([y.ravel(), z.ravel()], 1))[:, 0].reshape(y.shape) * G


def scaled(uz):
    """A (u, z) curve of shape.py in (g, z)."""
    return np.asarray(uz, float) * (G, 1)


def bump(x, w):
    return np.exp(-(x / w) ** 2)


def _flange(g, z):
    """Inner face with the thick posts between windscreen and side window."""
    post = .017 * bump(z + 2.040, .046) * np.clip((g_low(z) - g) / .10, 0, 1) ** .5 * np.clip((g - .15) / .08, 0, 1)
    return inside(g, z, WALL + post)


LOW = [(-2.82, .765), (-2.7, .770), (-2.41, .776), (-2.1, .781), (-1.66, .788), (-1.215, .802), (-1.05, .806)]
_low = fair.pchip([-2.82, -2.7, -2.41, -2.1, -1.66, -1.215, -1.05], [float(g_of(y, z)) for z, y in LOW])


def g_low(z):
    """Lower edge of the bolted flange, where the sill begins."""
    return _low(np.clip(z, -2.82, -1.05))


FLANGE = H.Surf(_flange)
# crease between the flange and the cove under the lid, (g, z) from the front middle round to the rear middle
_side = [(1.050, -1.90), (1.049, -1.80), (1.047, -1.62), (1.042, -1.42), (1.034, -1.24)]
CREASE = spline(V([(0, -2.094), (.09, -2.091), (.17, -2.080), (.232, -2.052), (.272, -1.990)] + [(float(g_of(y, z)), z) for y, z in _side] + [(.350, -1.115), (.300, -1.030), (.190, -.962), (.09, -.944), (0, -.940)]), 160)
CREASE[0], CREASE[-1] = (0, CREASE[0, 1]), (0, CREASE[-1, 1])
SEAM = resample(scaled(shape.LID_SEAM[shape.LID_SEAM[:, 0] >= 0]), 160)
SEAM[0, 0] = SEAM[-1, 0] = 0
WINDOW = scaled(shape.SIDE_WINDOW)
SCREEN = scaled(shape.WINDSHIELD)


def ring():
    """Cove from the bolted flange up to the rolled lip that carries the lid."""
    n = segs(96, 34)
    k, s = resample(CREASE, n), resample(SEAM, n)
    out = unit(k - s)
    rows = [FLANGE(k[:, 0], k[:, 1], np.zeros(n)) + V([0, 0, 0]), inside(*(k + out * -.004).T, .0165), inside(*(k + out * -.013).T, .0185)]
    for t, d in ((.30, .0150), (.55, .0125), (.78, .0160)):
        rows.append(inside(*(k + (s - k) * t).T, d))
    for o, d in ((.006, .0290), (-.004, .0345), (-.0125, .0325), (-.0165, .0255), (-.0130, .0185), (-.004, .0155), (.012, .0150), (.030, .0145)):
        q = s + out * o
        q[:, 0] = np.maximum(q[:, 0], 0)
        rows.append(inside(q[:, 0], q[:, 1], d))
    rows = np.stack(rows)
    rows[:, 0, 0] = rows[:, -1, 0] = 0
    fine = np.stack([spline(rows[:, j], segs(34, 12)) for j in range(n)], 1)
    return patch(fine, TUB, flip=False)


def _screen_border():
    """Edge of the windscreen opening from the foot, up the rear edge, to the crown, starboard half."""
    q = SCREEN[SCREEN[:, 0] >= 0][::-1].copy()
    q[0, 0] = q[-1, 0] = 0
    return q


def flange():
    """The bolted band with both openings. Its cut edge is the pale line that frames every pane."""
    z = np.linspace(-1.05, -2.80, 40)
    low = np.stack([g_low(z), z], 1)
    nose = [(.10, -2.822), (0, -2.826)]
    form = [*map(tuple, CREASE[:np.argmax(CREASE[:, 1] > -1.09) + 1]), *map(tuple, low), *nose, *map(tuple, _screen_border())]
    o = outline(form, 0., smooth=60)
    window = H.loop((WINDOW, unit(np.roll(WINDOW, -1, 0) - np.roll(WINDOW, 1, 0))[:, ::-1] * (1, -1)))
    return sheet(o, TUB, WALL - PANE + .001, .0016, 2, holes=[window], surf=FLANGE, step=.034, edge=WORN)


def panes(node):
    """Lexan of the three windows, one skin per pane, starboard half."""
    S = H.Surf(lambda g, z: inside(g, z, PANE))

    def grown(c, d):
        p, n = H.loop((c, unit(np.roll(c, -1, 0) - np.roll(c, 1, 0))[:, ::-1] * (1, -1)))
        return p + n * d, n
    g = sheet(grown(WINDOW, .008), GLASS, 0., 0., surf=S, step=.05)
    half = _screen_border()
    q, n = H.loop(outline([*map(tuple, half)], 0., smooth=80))
    q = q + n * (.008, .008)
    q[:, 0] = np.maximum(q[:, 0], 0)
    g.add(sheet((q, n), GLASS, 0., 0., surf=S, step=.05))
    node.add(g).add(g.mirrored())


def sealant(seed=3):
    """Ragged black silicone in the corner between pane and flange: thick on the upper and front edge, a trace below."""
    rng = np.random.default_rng(seed)
    g = H.Geo()
    for c, closed in ((WINDOW, True), (_screen_border(), False)):
        q = resample(np.concatenate([c, c[:1]]) if closed else c, step=.0065 if near() else .05)
        q = q[:-1] if closed else q
        m = len(q)
        noise = np.convolve(rng.random(m + 8), np.ones(3) / 3, 'same')[4:-4]
        y = shape.hood(q[:, 0] / G, q[:, 1])[:, 1]
        fat = np.clip((y - .90) / .06, 0, 1) if closed else .25 + .5 * np.clip((y - .95) / .05, 0, 1)
        fat = np.maximum(fat, np.clip((q[:, 1] + 1.52) / .1, 0, 1) * .8 if closed else 0)
        r = .0016 + .0020 * fat + .0055 * fat * noise ** 2
        g.add(tube(inside(q[:, 0], q[:, 1], PANE + .003), r, SEAL, 6, closed=closed, caps=None))
    return g


# ---- fasteners ---------------------------------------------------------------------------------------------------------

def nut(d=.0125, washer=.0105, daub=False):
    """Washer, lock nut and the end of the bolt, on w = 0. daub: the crew's yellow paint mark over the lower half."""
    if not near():
        return lathe([(washer, 0), (d * .5, .0025), (d * .42, .0105), (0, .011)], STEEL, 7, smooth=80)
    g = lathe([(washer, 0), (washer, .0014, .0004), (d * .4, .0016)], WASHER, 18, pseg=1)
    n = H.nut(d, .0072, STEEL).moved(move(z=.0015))
    if daub:
        g.add(_daubed(n))
    else:
        g.add(n)
    return g.add(lathe([(d * .36, .0085), (d * .34, .0108, .0012), (d * .27, .0112), (d * .27, .0128, .0008), (0, .0129)], STEEL, 12, pseg=1))


def _daubed(g):
    """The faces that look down take the paint."""
    out = H.Geo()
    for c in g.chunks:
        low = (c.P[c.F].mean(1)[:, 1] < -.0008) & (c.N[c.F].mean(1)[:, 2] < .95)
        for keep, mat, lift in ((~low, c.mat, 0.), (low, DAUB, .0002)):
            if keep.any():
                out.add(chunk(mat, c.P + c.N * lift, c.N, c.uv, c.F[keep]))
    return out


def nuts(seed=5):
    """A nut behind every bolt of the exterior (shape.bolts). The upper row of the side window has bigger ones with paint."""
    rng = np.random.default_rng(seed)
    g = H.Geo()
    for c in (shape.SIDE_WINDOW, shape.WINDSHIELD):
        for u, z in shape.bolts(c):
            y = shape.hood(u, z)[1]
            big = c is shape.SIDE_WINDOW and y > .99
            if u < .02:
                continue
            with H.detail(1. if near() and z > -2.12 else .5 if near() else .3):
                part = nut(.0190, .0135, daub=True) if big else nut()
            g.add(part, FLANGE.at(u * G, z, .0004, roll=rng.uniform(0, 60) + (0 if big else 90)))
    return g


# ---- sill, wall, floor ---------------------------------------------------------------------------------------------------

def sill_x(z):
    """Inner edge of the sill: 62 mm inside the widest line of the pod."""
    return shape.hood(1., z)[..., 0] - .066 + .012 * np.clip((-1.95 - z) / .1, 0, 1)


def sill():
    """Box sill under the side window: narrow bolt strip, sloping panel with a soft groove, fat rolled edge."""
    z = np.linspace(-2.075, -1.05, segs(40, 14))
    g0 = g_low(z)
    a = FLANGE.f(g0, z)
    x = sill_x(z)
    o = np.zeros(len(z))
    P = lambda px, py: np.stack([px, py + o, z], 1)
    rows = [FLANGE.f(g0 - .004, z), a, P(a[:, 0] - .004, a[:, 1] - .006), P(a[:, 0] - .0085, a[:, 1] - .012), P(a[:, 0] * .72 + x * .28, a[:, 1] * .66 + .738 * .34), P(a[:, 0] * .35 + x * .65, a[:, 1] * .30 + .738 * .70),
            P(x + .012, .7315), P(x + .003, .7225), P(x - .0005, .710), P(x + .002, .697), P(x + .010, .687), P(x + .024, .682), P(x + .040, .682)]
    s = np.stack([spline(r, segs(30, 9)) for r in np.stack(rows, 1)])
    return patch(s, TUB, flip=True)


FLOOR = [(-2.62, .392), (-2.35, .345), (-2.1, .318), (-1.8, .292), (-1.4, .276), (-1.0, .268)]


def floor_y(z):
    z = np.asarray(z, float)
    return np.interp(z, *V(FLOOR).T)


def wall():
    """Bare laminate from the sill down to the floor, and the closed end of the footwell."""
    z = np.linspace(-2.66, -1.02, segs(26, 10))
    rows = []
    for t in np.linspace(0, 1, segs(16, 7)):
        g = g_low(z) + (1.78 * G - g_low(z)) * t
        rows.append(inside(g, z, .013))
    g = patch(np.stack(rows), TUB, flip=True)
    S = H.Surf(lambda x, v: np.stack([x, floor_y(-v), -v], 1))
    edge = np.stack([inside(1.62 * G, z, .013)[:, 0], -z], 1)
    g.add(sheet(outline([(0, 1.02), *map(tuple, edge[::-1]), (0, 2.66)][::-1], 0., smooth=60), TUB, 0., 0., surf=S, step=.10))
    return g
