"""Engine controls of the fleet: throttles, shifters, joysticks and the switches on them.

    quadrant_mercury(node, at)      MTI 340X: arched mirror plate, two throttles with satin grips, two shifters

A control is called as name(node, at, ...). `at` puts it on its console: w up out of the surface, v towards the bow.
Fixed parts go into `node`. Every lever is a child with a contract name, its origin at the pivot and its axes those of
the hull, so the game turns it about its local x, forward negative. The mesh shows the lever at rest. The empty `knob`
under it is the middle of what the palm closes on: its x axis runs along the grip, extras `radius` is its thickness.

Levers are drawn from the side, as somebody to starboard sees them: f towards the bow, h up, thickness to starboard.
"""
import math

import numpy as np

from . import mats
from .geo import (Geo, Surf, _refine, chunk, circle, grid_faces, lathe, lengths, loop, move, near, outline, rot, scale, segs, sheet, slot,
                  spline, sweep, unit)
SIDE = rot('y', 90)         # drawing plane of the levers (f, h, thickness) -> x, y, z of the hull

SATIN = mats.use('alloy_anodised_silver', '#c3c5c8', .32, 1)
INLAY = mats.use('alloy_anodised_bronze', '#c9b2a1', .34, 1)
THROAT = 'plastic_black_throat'


# ---- tools of this module --------------------------------------------------------------------------------------

def slab(shape, mat, t, bevel=.001, bseg=2, holes=()):
    """Plate of thickness t about w = 0 with both edges rounded."""
    half = sheet(shape, mat, t / 2, min(bevel, t / 2), bseg, holes=holes).moved(move(z=t / 2))
    return Geo().add(half).add(half, scale(1, 1, -1))


def side(shape, mat, x0, x1, bevel=.001, bseg=2, holes=()):
    """Plate drawn from the side in (f, h) that reaches from x0 to x1."""
    return slab(shape, mat, x1 - x0, bevel, bseg, holes).moved(move(x=(x0 + x1) / 2) @ SIDE)


def skin(f, u, v, mat, out=1):
    """Surface f(u, v) -> points over a grid of parameters, with exact normals. out = -1 turns it inside out."""
    U, V = np.meshgrid(u, v, indexing='ij')
    P, _, _, N = Surf(f).frame(U.ravel(), V.ravel(), 1e-5)
    Q = P.reshape(len(u), len(v), 3)
    a = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(Q, axis=0), axis=2).mean(1))])
    b = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(Q, axis=1), axis=2).mean(0))])
    uv = np.stack(np.meshgrid(a, b, indexing='ij'), -1)
    return chunk(mat, P, N * out, uv, grid_faces(len(u), len(v)))


def lever(node, name, at, pivot, part, knob, radius, **extras):
    """Hang `part` (console axes) on its pivot as a node with hull axes. Returns the node."""
    turn = np.array(at, float)
    turn[:3, 3] = 0
    q = node.child(name, move(*(at @ (*pivot, 1))[:3]), **extras)
    q.add(part, turn @ move(*-np.asarray(pivot, float)))
    q.child('knob', move(*(turn @ (*np.subtract(knob, pivot), 1))[:3]), radius=radius)
    return q


def button(d, mat='chrome', seg=14):
    """Low button-head screw with a small hexagon, as on all billet controls."""
    r = d / 2
    if not near():
        return lathe([(r, 0), (r * .5, r * .45), (0, r * .5)], mat, 7, smooth=80) if d > .008 else Geo()
    g = lathe([(r, 0), (r * .94, r * .22), (r * .70, r * .44), (r * .40, r * .54), (r * .34, r * .54), (r * .30, r * .20)], mat, seg, smooth=36)
    return g.add(sheet(circle(r * .34, 6), 'plastic_black', 0., 0.), move(z=r * .24))


def port(name):
    """Name of the same lever on the other side."""
    return name[:-1] + 'P'


# ---- mirror plate of the MTI -----------------------------------------------------------------------------------

def _arch(tilt=14.8, flat=.0970, radius=.128, ease=.022, reach=.1935, n=160):
    """Side line of the plate: a flat that climbs to the bow and rolls over in an arch whose curvature sets in gently,
    so that reflections run through without a kink. Points (f, h) at equal steps from the stern edge."""
    s = np.linspace(0, reach * 1.2, 1200)
    k = np.clip((s - flat) / ease, 0, 1)
    turn = math.radians(tilt) - np.concatenate([[0], np.cumsum((k * k * (3 - 2 * k) / radius)[:-1] * np.diff(s))])
    p = np.stack([np.concatenate([[0], np.cumsum(g(turn[:-1]) * np.diff(s))]) for g in (np.cos, np.sin)], 1)
    p = p[p[:, 0] <= reach]
    t = lengths(p)
    return np.stack([np.interp(np.linspace(0, t[-1], n), t, p[:, i]) for i in (0, 1)], 1), t[-1]


def _bed(line, length):
    """The top of the plate as a surface: u to starboard, v along the side line."""
    s = np.linspace(0, length, len(line))
    k = (line[-1] - line[-2]) / (s[1] - s[0]), (line[1] - line[0]) / (s[1] - s[0])

    def f(u, v):
        out = np.stack([np.interp(v, s, line[:, i]) for i in (0, 1)], 1)
        out += np.clip(v - length, 0, None)[:, None] * k[0] + np.clip(v, None, 0)[:, None] * k[1]
        return np.stack([u, out[:, 1], -out[:, 0]], 1)
    return Surf(f)


def _wall(shape, S, top, floor, mat, step=.008):
    """Upright sides from `top` below the surface down to the height floor(z)."""
    p, n = _refine(*loop(shape), step if near() else step * 3)
    P = S(p[:, 0], p[:, 1], np.full(len(p), -top))
    _, A, B, _ = S.frame(p[:, 0], p[:, 1])
    N = A * n[:, :1] + B * n[:, 1:]
    N[:, 1] = 0
    c = np.r_[0:len(p), 0]
    Q = P * (1, 0, 1) + np.stack([0 * P[:, 0], floor(P[:, 2]), 0 * P[:, 0]], 1)
    s = lengths(np.concatenate([p, p[:1]]))
    uv = np.stack([np.stack([s, P[c, 1]], 1), np.stack([s, Q[c, 1]], 1)])
    return chunk(mat, np.stack([P[c], Q[c]]), np.stack([unit(N)[c]] * 2), uv, grid_faces(2, len(c)))


def _trough(shape, S, top, deep, mat=THROAT):
    """Dark sides and bottom of a slot."""
    p, n = _refine(*loop(shape), .012)
    c = np.r_[0:len(p), 0]
    _, A, B, W = S.frame(p[:, 0], p[:, 1])
    P = np.stack([S(p[:, 0], p[:, 1], np.full(len(p), -h))[c] for h in (top, deep)])
    g = chunk(mat, P, np.stack([-(A * n[:, :1] + B * n[:, 1:])[c]] * 2), np.zeros((2 * len(c), 2)), grid_faces(2, len(c)))
    half = len(p) // 2                                          # the bottom: a ladder between the two long sides
    lo, hi = P[1][:half], P[1][len(p) - half:len(p)][::-1]
    return g.add(chunk(mat, np.stack([lo, hi]), np.stack([W[:half], W[len(p) - half:][::-1]]), np.zeros((2 * half, 2)), grid_faces(2, half)))


def plate_arched(width=.136, slots=((-.0445, .0078), (-.0165, .0075), (.0165, .0075), (.0445, .0078)), span=(.031, .178), rim=.0040, step=8.,
                 thick=.0095, mat='chrome', wall='carbon'):
    """Polished plate with long slots, in hull axes about the middle of its stern edge. slots: (x, width). span: from
    where to where they run (f). step: the console falls by so many degrees towards the stern, thick: height of the
    stern edge above it. The upright sides mirror the console around them: `wall` gives them its look, because a game
    without local reflections would show the sky there."""
    line, length = _arch()
    S = _bed(line, length)
    k = length / line[-1, 0]
    shape = outline([(-width / 2, 0), (width / 2, 0), (width / 2, length), (-width / 2, length)], rim, 4)
    face = outline([(-width / 2 + rim - .001, rim - .001), (width / 2 - rim + .001, rim - .001), (width / 2 - rim + .001, length - rim + .001), (-width / 2 + rim - .001, length - rim + .001)], .0015, 2)
    holes = [slot((span[1] - span[0]) * k, w, 6, x, (span[0] + span[1]) / 2 * k, 90) for x, w in slots]
    g = sheet(shape, mat, rim, rim, 4, surf=S, step=.014, face=False)
    g.add(sheet(face, mat, .0015, .0010, 2, holes=holes, surf=S, step=.016))
    for h in holes:
        g.add(_trough(h, S, .0012, .014))
    return g.add(_wall(shape, S, rim, lambda z: -thick - .005 - z * math.tan(math.radians(step)), wall))


# ---- satin grips ------------------------------------------------------------------------------------------------

def _ovals(rows, turn, mat, seg=32):
    """Skin over ellipses around w. rows: (half axis a, half axis b, w, lean): lean is the angle of the normal from the
    side towards +w. The same ellipse twice with two leans is an edge. turn: direction of a, degrees from u to v."""
    t = np.linspace(0, 2 * math.pi, segs(seg, 10) + 1)
    c, s, q = np.cos(t), np.sin(t), np.array([[math.cos(math.radians(turn)), math.sin(math.radians(turn))], [-math.sin(math.radians(turn)), math.cos(math.radians(turn))]])
    P, N = [], []
    for a, b, w, lean in rows:
        l = math.radians(lean)
        n = unit(np.stack([c / max(a, 1e-6), s / max(b, 1e-6)], 1)) @ q
        P.append(np.c_[np.stack([a * c, b * s], 1) @ q, 0 * t + w])
        N.append(np.c_[n * math.cos(l), 0 * t + math.sin(l)])
    P = np.array(P)
    v = np.cumsum(np.r_[0, np.linalg.norm(np.diff(P, axis=0), axis=2).mean(1)])
    u = np.linspace(0, 1, len(t)) * np.linalg.norm(np.diff(P[0], axis=0), axis=1).sum()
    return chunk(mat, P, np.array(N), np.stack(np.meshgrid(u, v), -1), grid_faces(len(rows), len(t)))


def _knurl(a, b, turn, w, mat=INLAY, size=(.0074, .0042), high=.0011):
    """Oval plaque of raised diamonds at height w. It runs on under the ring around it."""
    if not near():
        return _ovals([(a * 1.05, b * 1.05, w, 90), (0, 0, w, 90)], turn, mat)
    u, v = size[0] / 2, size[1] / 2
    i, j = (x.ravel() for x in np.meshgrid(np.arange(-12, 13), np.arange(-12, 13)))
    c = np.stack([i * u, j * v], 1)[(i + j) % 2 == 0]
    c = c[(c[:, 0] / (a + u * .6)) ** 2 + (c[:, 1] / (b + v * .6)) ** 2 < 1]
    ring = np.array([(u, 0, 0), (0, v, 0), (-u, 0, 0), (0, -v, 0)])
    P, N, C = [], [], []
    for k in range(4):
        tri = np.stack([ring[k], ring[(k + 1) % 4], (0, 0, high)])
        n = unit(np.cross(tri[1] - tri[0], tri[2] - tri[0]))
        P.append(tri[None] + np.c_[c, 0 * c[:, 0]][:, None])
        N.append(np.broadcast_to(np.stack([n, n, unit(n + (0, 0, .6))]), (len(c), 3, 3)))
        C.append(np.broadcast_to([(.50, .38, .32, .45), (.50, .38, .32, .45), (1, 1, 1, 1)], (len(c), 3, 4)))
    P, N, C = (np.concatenate(x).reshape(-1, y) for x, y in ((P, 3), (N, 3), (C, 4)))
    return chunk(mat, P, N, P[:, :2], np.arange(len(P)).reshape(-1, 3), C=C).moved(rot('z', turn) @ move(z=w))


def _oval_bar(a, b, x0, x1, inlay, turn, ring=.0034, bend=.0026, mat=SATIN, seg=36):
    """Straight oval bar from x0 to x1: half axes a and b, a small shoulder, a flat ring and in it a sunk plaque."""
    rows = [(a - .0010, b - .0010, x0, -80), (a, b, x0 + .0009, 0), (a, b, x1 - bend, 0)]
    rows += [(a - bend * (1 - math.cos(q)), b - bend * (1 - math.cos(q)), x1 - bend + bend * math.sin(q), math.degrees(q)) for q in np.radians(np.linspace(0, 90, segs(4, 2) + 1))[1:]]
    c, d = inlay
    rows += [(c + .0006, d + .0006, x1, 90), (c, d, x1 - .0006, 150), (c, d, x1 - .0006, 180), (c, d, x1 - .0028, 180)]
    return _ovals(rows, turn, mat, seg).add(_knurl(c, d, turn, x1 - .0024))


def _neck(sections, mat=SATIN, seg=26, lip=.0018):
    """Casting around a lever, lofted through sections (f, h, lean, half length, half thickness, x). The last one ends in
    a rounded lip that turns in towards the lever."""
    n = segs(seg, 10)
    t = np.linspace(0, 2 * math.pi, n, endpoint=False)
    e = .78                                                     # between an ellipse and a rounded box
    c, s = np.sign(np.cos(t)) * np.abs(np.cos(t)) ** e, np.sign(np.sin(t)) * np.abs(np.sin(t)) ** e
    rows = [(q, 0., 0.) for q in sections] + [(sections[-1], lip * (1 - math.cos(a)), lip * math.sin(a)) for a in np.radians((45, 90))]
    rows.append((sections[-1], lip * 2.2, lip))
    P = []
    for (f, h, lean, a, b, x), inset, down in rows:
        l = math.radians(lean)
        across, along = np.array([0, math.sin(l), -math.cos(l)]), np.array([0, math.cos(l), math.sin(l)])     # hull axes
        P.append((x, h, -f) + np.outer(c * (a - inset), across) + np.outer(s * (b - inset), (1, 0, 0)) - along * down)
    P = np.array(P)
    N = np.cross(np.roll(P, -1, 1) - np.roll(P, 1, 1), np.gradient(P, axis=0))
    N = unit(N * np.sign(np.sum(N[0] * (P[0] - P[0].mean(0)), axis=1).mean()))
    k = np.r_[0:n, 0]
    v = np.cumsum(np.r_[0, np.linalg.norm(np.diff(P, axis=0), axis=2).mean(1)])
    u = np.linspace(0, 1, n + 1) * np.linalg.norm(np.diff(P[0], axis=0), axis=1).sum()
    return chunk(mat, P[:, k], N[:, k], np.stack(np.meshgrid(u, v), -1), grid_faces(len(P), n + 1))


# ---- levers of the MTI -------------------------------------------------------------------------------------------

def _throttle_grip():
    """Oval satin bar, black joint towards its twin, neck around the arm and the two wedges of the trim switch."""
    bar = move(0, .1795, .0598) @ SIDE
    a, b, turn = .0215, .0155, 62
    g = _oval_bar(a, b, .0066, .0412, (.0163, .0080), turn).moved(bar)
    g.add(_ovals([(a - .0026, b - .0026, .0012, -90), (a - .0016, b - .0016, .0020, 0), (a - .0016, b - .0016, .0070, 0)], turn, 'plastic_gloss_black'), bar)
    g.add(_ovals([(a - .0017, b - .0017, .0057, -90), (a - .0006, b - .0006, .0057, -90), (a - .0006, b - .0006, .0057, 0), (a - .0006, b - .0006, .0068, 0)], turn, 'chrome'), bar)
    g.add(_neck([(-.0560, .1720, 0, .0185, .0140, .0195), (-.0535, .1625, 4, .0196, .0128, .0172), (-.0515, .1560, 8, .0202, .0122, .0155)]))
    teeth = outline([(-.0480, .1545), (-.0325, .1545), (-.0275, .1565, .0012), (-.0325, .1690, .0006), (-.0318, .1655, .0006), (-.0270, .1682, .0012), (-.0345, .1845, .003), (-.0520, .1900)], 0., 2)
    return g.add(side(teeth, SATIN, .0100, .0275, .0010, 2))


def _throttle_arm():
    """Core and cover plate of gloss black, bent back towards the driver, held together by one screw."""
    path = spline(np.array([(0, .0740, -.0190), (0, .0890, -.0025), (0, .1104, .0206), (0, .1421, .0430), (0, .1680, .0555)]), segs(12, 5))
    w = np.interp(np.linspace(0, 1, len(path)), [0, .5, 1], [1.05, 1., .90])
    ups = np.broadcast_to((1., 0, 0), path.shape)
    core = outline([(-.0196, .0030), (.0196, .0030), (.0196, .0150), (-.0196, .0150)], .0030, 2)
    cover = outline([(-.0168, .0135), (.0168, .0135), (.0168, .0188, .0032), (.0085, .0216, .02), (-.0085, .0216, .02), (-.0168, .0188, .0032)], .0004, 2)
    g = Geo()
    for shape in (core, cover):
        g.add(sweep(shape, path, 'plastic_gloss_black', ups=ups, size=np.stack([w, 0 * w + 1], 1), caps=False))
    return g.add(button(.0118, seg=18), move(.0213, .1190, .0212) @ SIDE)


def _throttle_foot(x=.0165):
    """Satin flange with a polished dish around the arm, block with a raised pad, chrome shoe and the bar in the slot.
    The half towards the twin lever is black."""
    M = move(0, .0898, -.0040) @ rot('x', -40)                    # across the arm: v points up and to the bow

    def cup(x0, d=0.):
        return outline([(x0, -.0365 + d, .001), (.0378 - d, -.0365 + d, .0300 - d), (.0378 - d, .0360 - d, .0150 - d), (x0, .0360 - d, .001)], 0., 6)
    g = Geo().add(slab(cup(.0076), SATIN, .0130, .0046, 3, holes=[cup(.0085, .0095)] if near() else ()), M)
    if near():
        g.add(sheet(cup(.0085, .0090), 'chrome', 0., 0.), M @ move(z=.0030))
    g.add(slab(outline([(.0022, -.0340), (.0080, -.0340), (.0080, .0335), (.0022, .0335)], .0010, 1), 'plastic_gloss_black', .0115, .0010, 1), M)
    line = [(-.0007, .0548), (.0072, .0418, .010), (.0155, .0345, .010), (.0293, .0334, .010), (.0383, .0421, .010), (.0415, .0544, .010), (.0392, .0700, .02), (.0376, .0840), (.0255, .0940), (.0100, .0850)]
    block = outline(line, .004, 3)
    g.add(side(block, SATIN, .0078, .0325, .0042, 3))
    g.add(sheet(block, 'plastic_gloss_black', .0056, .0010, 1), move(x=.0022) @ SIDE @ scale(1, 1, -1))
    if near():
        pad = outline([(.0055, .0540, .006), (.0110, .0432, .006), (.0278, .0385, .008), (.0360, .0500, .008), (.0355, .0610, .006), (.0230, .0765, .005), (.0105, .0675, .006)], .004, 3)
        g.add(side(pad, SATIN, .0300, .0338, .0012, 2))
        g.add(button(.0100, seg=16), move(.0337, .0585, -.0230) @ SIDE)
    shoe = outline([(.0250, .0400), (.0363, .0215, .004), (.0410, .0150, .004), (.0660, .0205, .004), (.0600, .0330, .010), (.0420, .0480)], .003, 2)
    g.add(side(shoe, 'chrome', x - .0062, x + .0062, .0012, 1, holes=[slot(.0130, .0066, 4, .0470, .0290, 135)] if near() else ()))
    bar = outline([(.0440, .0190), (.0850, -.0260), (.0960, -.0180), (.0600, .0220)])
    g.add(side(bar, 'chrome', x - .0028, x + .0028, .0006, 1))
    if near():
        g.add(button(.0064, seg=10), move(x + .0062, .0245, -.0585) @ SIDE)
    return g


def _shifter():
    """Satin head with an oval end. Its inner half is an open channel, in it the chrome stem: two screws, an eye, a fork."""
    f, h, turn, a, b = .0840, .0965, math.radians(38), .0218, .0162
    g = _oval_bar(a, b, .0500, .0740, (.0161, .0077), 38).moved(move(0, h, -f) @ SIDE)
    fore, aft, low, roof, wall = .1040, .0680, .0538, h - .0040, .0042
    t = np.radians(np.linspace(-34, 146, segs(18, 7)))            # upper part of the oval, from the front to the stern side
    dome = [(f + a * math.cos(q) * math.cos(turn) - b * math.sin(q) * math.sin(turn), h + a * math.cos(q) * math.sin(turn) + b * math.sin(q) * math.cos(turn)) for q in t]
    head = outline([(aft + .0020, low, .0012), (aft + wall + .0020, low), (aft + wall, roof), (fore - wall, roof), (fore - wall + .0020, low), (fore + .0020, low, .0012), *dome], 0., 2, smooth=30)
    g.add(side(head, SATIN, .0388, .0530, .0011, 2))
    g.add(side(outline([(aft + .0020, low), (fore + .0020, low), (fore, h), (aft, h)], .0015, 2), SATIN, .0522, .0574, .0011, 2))
    g.add(sheet(outline([(aft + .003, low + .001), (fore, low + .001), (fore - .003, roof + .001), (aft + .002, roof + .001)]), 'plastic_black', 0., 0.), move(x=.0521) @ SIDE @ scale(1, 1, -1))
    stem = outline([(.0838, .0920, .002), (.0905, .0920, .002), (.0976, .0815, .006), (.0980, .0560, .006), (.1018, .0440, .006), (.1025, .0200), (.1015, -.0220), (.0895, -.0220), (.0795, .0200), (.0785, .0440, .006), (.0845, .0560, .006), (.0785, .0830, .006)], .002, 2)
    eyes = [slot(.0120, .0062, 4, .0918, .0555, 94), slot(.0290, .0108, 4, .0905, .0290, 92)]
    g.add(side(stem, 'chrome', .0412, .0474, .0014, 1, holes=eyes if near() else ()))
    if near():
        for x, y, d in ((.0868, .0868, .0050), (.0888, .0690, .0088)):
            g.add(button(d, seg=12), move(.0412, y, -x) @ rot('y', -90))
    return g


def quadrant_mercury(node, at, plate=True):
    """Four-lever digital control of the MTI 340X. at: middle of the plate's stern edge (its upper edge, 9.5 mm above the
    console), w normal to the console, which falls 8 degrees to the stern: at((0, .817, .889), tilt=82).
    Nodes: Throttle_P, Throttle_S, Shift_P, Shift_S with their knobs. plate=False leaves the levers alone."""
    lay = at @ rot('x', 82)                                       # measured in the axes of the MTI's hull
    if plate:
        node.add(plate_arched(), lay)
    throttle = _throttle_grip().add(_throttle_arm()).add(_throttle_foot())
    flip = np.array([-1., 1, 1])
    for name, part, pivot, knob, r in (('Throttle_S', throttle, (.0165, -.0172, -.0890), (.0215, .1795, .0598), .0190),
                                       ('Shift_S', _shifter(), (.0445, -.0172, -.0970), (.0560, .0965, -.0840), .0190)):
        lever(node, name, lay, pivot, part, knob, r)
        lever(node, port(name), lay, pivot * flip, part.mirrored(), knob * flip, r)
