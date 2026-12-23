"""Engine controls of the fleet: throttles, shifters, joysticks and the switches on them.

    quadrant_mercury(node, at)      MTI 340X: arched mirror plate, two throttles with satin grips, two shifters
    twin_livorsi(node, at)          Cigarette 42: chrome hump, two bent bars with fat black knobs     plate_slotted()
    levers_apache(node, at_port, at_starboard)    Apache 47: flat bars with red and black discs between guide strips

A control is called as name(node, at, ...). `at` puts it on its console: w up out of the surface, v towards the bow.
Fixed parts go into `node`. Every lever is a child with a contract name, its origin at the pivot and its axes those of
the hull, so the game turns it about its local x, forward negative. The mesh shows the lever at rest. The empty `knob`
under it is the middle of what the palm closes on: its x axis runs along the grip, extras `radius` is its thickness.

Levers are drawn from the side, as somebody to starboard sees them: f towards the bow, h up, thickness to starboard.
"""
import math

import numpy as np

from . import mats
from .geo import (Geo, Surf, _refine, chunk, circle, grid_faces, lathe, lengths, loop, move, near, outline, rbox, rect, rot, scale,
                  segs, sheet, slot, spline, sweep, unit)

SIDE = rot('y', 90)         # drawing plane of the levers (f, h, thickness) -> x, y, z of the hull

SATIN = mats.use('alloy_anodised_silver', '#c3c5c8', .32, 1)
INLAY = mats.use('alloy_anodised_bronze', '#c9b2a1', .34, 1)
THROAT = 'plastic_black_throat'
RED = mats.use('paint_red_hammered', '#bf0f1c', .16, 0)


# ---- tools of this module --------------------------------------------------------------------------------------

def slab(shape, mat, t, bevel=.001, bseg=2, holes=()):
    """Plate of thickness t about w = 0 with both edges rounded."""
    half = sheet(shape, mat, t / 2, min(bevel, t / 2), bseg, holes=holes).moved(move(z=t / 2))
    return Geo().add(half).add(half, scale(1, 1, -1))


def side(shape, mat, x0, x1, bevel=.001, bseg=2, holes=()):
    """Plate drawn from the side in (f, h) that reaches from x0 to x1."""
    return slab(shape, mat, x1 - x0, bevel, bseg, holes).moved(move(x=(x0 + x1) / 2) @ SIDE)


def plaque(shape, mat, x0, x1, bevel=.001, bseg=2, holes=()):
    """Like side(), but only the face at x1 and its rounded edge: for parts whose back is covered."""
    g = sheet(shape, mat, abs(x1 - x0), bevel, bseg, holes=holes)
    return g.moved(move(x=x1) @ SIDE @ scale(1, 1, 1 if x1 > x0 else -1))


def button(d, mat='chrome', seg=14):
    """Low button-head screw with a small hexagon, as on all billet controls."""
    r = d / 2
    if not near():
        return lathe([(r, 0), (r * .5, r * .45), (0, r * .5)], mat, 7, smooth=80) if d > .008 else Geo()
    g = lathe([(r, 0), (r * .94, r * .22), (r * .70, r * .44), (r * .40, r * .54), (r * .34, r * .54), (r * .30, r * .20)], mat, seg, smooth=36)
    return g.add(sheet(circle(r * .34, 6), 'plastic_black', 0., 0.), move(z=r * .24))


def stack(shape, rows, mat):
    """Casting through outlines of one family: shape(d) is the outline d inside the largest one, rows are (d, height).
    Walk up the outside and then inwards. The surface is shaded round over all rows."""
    L = [loop(shape(d)) for d, _ in rows]
    P = np.stack([np.c_[p, np.full(len(p), w)] for (p, _), (_, w) in zip(L, rows)])
    T = unit(np.gradient(P, axis=0))
    n = np.stack([np.c_[q, 0 * q[:, 0]] for _, q in L])
    N = unit(n * T[..., 2:] - np.sum(n * T, 2, keepdims=True) * (0, 0, 1))
    c = np.r_[0:P.shape[1], 0]
    v = np.cumsum(np.r_[0, np.linalg.norm(np.diff(P, axis=0), axis=2).mean(1)])
    u = lengths(P[0][c])
    return chunk(mat, P[:, c], N[:, c], np.stack(np.meshgrid(u, v), -1), grid_faces(len(rows), len(c)))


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


def _wall(shape, S, top, floor, mat, step=.012):
    """Upright sides from `top` below the surface down to the height floor(z)."""
    p, n = _refine(*loop(shape), step if near() else step * 4)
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
    p, n = _refine(*loop(shape), .018)
    c = np.r_[0:len(p), 0]
    _, A, B, W = S.frame(p[:, 0], p[:, 1])
    P = np.stack([S(p[:, 0], p[:, 1], np.full(len(p), -h))[c] for h in (top, deep)])
    g = chunk(mat, P, np.stack([-(A * n[:, :1] + B * n[:, 1:])[c]] * 2), np.zeros((2 * len(c), 2)), grid_faces(2, len(c)))
    half = len(p) // 2                                          # the bottom: a ladder between the two long sides
    lo, hi = P[1][:half], P[1][len(p) - half:len(p)][::-1]
    return g.add(chunk(mat, np.stack([lo, hi]), np.stack([W[:half], W[len(p) - half:][::-1]]), np.zeros((2 * half, 2)), grid_faces(2, half)))


def curved_plate(line, length, width, slots, span, floor, rim=.004, mat='chrome', wall='carbon'):
    """Polished plate bent along a side line, with long slots. slots: (x, width). span: from where to where they run
    along f. floor(z): height at which its upright sides end. wall: what the sides mirror, because a game without local
    reflections would show the sky there."""
    S = _bed(line, length)
    k = length / np.ptp(line[:, 0])
    shape = outline([(-width / 2, 0), (width / 2, 0), (width / 2, length), (-width / 2, length)], rim, 4)
    x, i = width / 2 - rim + .001, rim - .001
    if not near():                                                # slots as dark strips on a closed plate
        g = sheet(shape, mat, rim, rim * .6, 1, surf=S, step=.022)
        for u, w in slots:
            v = np.linspace(span[0] - line[0, 0], span[1] - line[0, 0], 5) * k
            P = np.concatenate([S(0 * v + u + e * w / 2, v, 0 * v + .0004) for e in (-1, 1)])
            g.add(chunk(THROAT, P, np.tile(S.frame(0 * v + u, v)[3], (2, 1)), np.zeros((10, 2)), grid_faces(2, 5)))
        return g.add(_wall(shape, S, rim, floor, wall))
    face = outline([(-x, i), (x, i), (x, length - i), (-x, length - i)], .0015, 2)
    holes = [slot((span[1] - span[0]) * k, w, 5, u, ((span[0] + span[1]) / 2 - line[0, 0]) * k, 90) for u, w in slots]
    g = sheet(shape, mat, rim, rim, 4, surf=S, step=.018, face=False)
    g.add(sheet(face, mat, .0015, .0010, 2, holes=holes, surf=S, step=.020))
    for h in holes:
        g.add(_trough(h, S, .0012, .014))
    return g.add(_wall(shape, S, rim, floor, wall))


def plate_arched(step=8., thick=.0095, wall='carbon'):
    """Plate of the MTI in hull axes about the middle of its stern edge. step: the console falls by so many degrees
    towards the stern, thick: height of the stern edge above it."""
    slots = [(-.0445, .0078), (-.0165, .0075), (.0165, .0075), (.0445, .0078)]
    return curved_plate(*_arch(), .136, slots, (.031, .178), lambda z: -thick - .005 - z * math.tan(math.radians(step)), wall=wall)


# ---- satin grips ------------------------------------------------------------------------------------------------

def _ovals(rows, turn, mat, seg=26):
    """Skin over ellipses around w. rows: (half axis a, half axis b, w, lean): lean is the angle of the normal from the
    side towards +w. The same ellipse twice with two leans is an edge. turn: direction of a, degrees from u to v."""
    t = np.linspace(0, 2 * math.pi, segs(seg, 9) + 1)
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


def _oval_bar(a, b, x0, x1, inlay, turn, bend=.0026, mat=SATIN, seg=32):
    """Straight oval bar from x0 to x1: half axes a and b, a small shoulder, a flat ring and in it a sunk plaque."""
    if not near():
        g = _ovals([(a, b, x0, 0), (a, b, x1 - bend, 0), (a - bend, b - bend, x1, 60), (inlay[0], inlay[1], x1, 90)], turn, mat, seg)
        return g.add(_ovals([(*inlay, x1, 90), (0, 0, x1, 90)], turn, INLAY))
    rows = [(a - .0010, b - .0010, x0, -80), (a, b, x0 + .0009, 0), (a, b, x1 - bend, 0)]
    rows += [(a - bend * (1 - math.cos(q)), b - bend * (1 - math.cos(q)), x1 - bend + bend * math.sin(q), math.degrees(q)) for q in np.radians((30, 60, 90))]
    c, d = inlay
    rows += [(c + .0006, d + .0006, x1, 90), (c, d, x1 - .0006, 150), (c, d, x1 - .0006, 180), (c, d, x1 - .0028, 180)]
    return _ovals(rows, turn, mat, seg).add(_knurl(c, d, turn, x1 - .0024))


def _neck(sections, mat=SATIN, seg=22, lip=.0018):
    """Casting around a lever, lofted through sections (f, h, lean, half length, half thickness, x). The last one ends in
    a rounded lip that turns in towards the lever."""
    n = segs(seg, 7)
    t = np.linspace(0, 2 * math.pi, n, endpoint=False)
    e = .78                                                     # between an ellipse and a rounded box
    c, s = np.sign(np.cos(t)) * np.abs(np.cos(t)) ** e, np.sign(np.sin(t)) * np.abs(np.sin(t)) ** e
    rows = [(q, 0., 0.) for q in sections] + [(sections[-1], lip * (1 - math.cos(a)), lip * math.sin(a)) for a in np.radians((45, 90))]
    rows.append((sections[-1], lip * 2.2, lip))
    if not near():
        rows = [(q, 0., 0.) for q in sections]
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
    if not near():
        return g.add(_neck([(-.0560, .1720, 0, .0185, .0140, .0195), (-.0515, .1560, 8, .0202, .0122, .0155)]))
    g.add(_ovals([(a - .0017, b - .0017, .0061, -90), (a - .0006, b - .0006, .0061, -90), (a - .0006, b - .0006, .0061, 0), (a - .0006, b - .0006, .0068, 0)], turn, 'chrome'), bar)
    g.add(_neck([(-.0560, .1720, 0, .0185, .0140, .0195), (-.0535, .1625, 4, .0196, .0128, .0172), (-.0515, .1560, 8, .0202, .0122, .0155)]))
    teeth = outline([(-.0480, .1545), (-.0325, .1545), (-.0275, .1565, .0012), (-.0325, .1690, .0006), (-.0318, .1655, .0006), (-.0270, .1682, .0012), (-.0345, .1845, .003), (-.0520, .1900)], 0., 2)
    return g.add(side(teeth, SATIN, .0100, .0275, .0010, 2))


def _throttle_arm():
    """Core and cover plate of gloss black, bent back towards the driver, held together by one screw."""
    path = spline(np.array([(0, .0740, -.0190), (0, .0890, -.0025), (0, .1104, .0206), (0, .1421, .0430), (0, .1680, .0555)]), segs(10, 4))
    w = np.interp(np.linspace(0, 1, len(path)), [0, .5, 1], [1.05, 1., .90])
    ups = np.broadcast_to((1., 0, 0), path.shape)
    core = outline([(-.0196, .0030), (.0196, .0030), (.0196, .0150), (-.0196, .0150)], .0030, 2)
    cover = outline([(-.0168, .0135), (.0168, .0135), (.0168, .0188, .0032), (.0085, .0216, .02), (-.0085, .0216, .02), (-.0168, .0188, .0032)], .0004, 2)
    g = Geo()
    for shape in (core, cover) if near() else (outline([(-.019, .003), (.019, .003), (.019, .021), (-.019, .021)]),):
        g.add(sweep(shape, path, 'plastic_gloss_black', ups=ups, size=np.stack([w, 0 * w + 1], 1), caps=False))
    return g.add(button(.0118, seg=18), move(.0213, .1190, .0212) @ SIDE)


def _throttle_foot(x=.0165):
    """Satin flange with a polished dish around the arm, block with a raised pad, chrome shoe and the bar in the slot.
    The half towards the twin lever is black."""
    M = move(0, .0898, -.0040) @ rot('x', -40)                    # across the arm: v points up and to the bow

    def cup(d=0.):
        return outline([(.0076 if near() else .0022, -.0365 + d, .0005), (.0378 - d, -.0365 + d, .0300 - d), (.0378 - d, .0360 - d, .0150 - d), (.0076, .0360 - d, .0005)], 0., 9)
    g = Geo().add(stack(cup, [(.0030, -.0065), (.0009, -.0052), (0, -.0028), (0, .0026), (.0010, .0050), (.0034, .0065), (.0062, .0062), (.0142, .0014)] if near() else [(.001, -.0065), (0, .0040), (.0030, .0065), (.0140, .0030)], SATIN), M)
    g.add(sheet(cup(.0030), SATIN, 0., 0.), M @ move(z=-.0065) @ scale(1, 1, -1))
    block = outline([(-.0007, .0548), (.0072, .0418, .010), (.0155, .0345, .010), (.0293, .0334, .010), (.0383, .0421, .010), (.0415, .0544, .010), (.0392, .0700, .02), (.0376, .0840), (.0255, .0940), (.0100, .0850)], .004, 3)
    bar = outline([(.0360, .0290), (.0850, -.0260), (.0960, -.0180), (.0560, .0320)])
    if not near():
        return g.add(plaque(block, SATIN, .0022, .0325, .003, 1)).add(side(bar, 'chrome', x - .003, x + .003, 0.))
    g.add(slab(outline([(.0022, -.0340), (.0080, -.0340), (.0080, .0335), (.0022, .0335)], .0010, 1), 'plastic_gloss_black', .0115, .0010, 1), M)
    g.add(plaque(block, SATIN, .0078, .0325, .0042, 3)).add(plaque(block, 'plastic_gloss_black', .0078, .0022, .0010, 1))
    pad = outline([(.0055, .0540, .006), (.0110, .0432, .006), (.0278, .0385, .008), (.0360, .0500, .008), (.0355, .0610, .006), (.0230, .0765, .005), (.0105, .0675, .006)], .004, 3)
    g.add(plaque(pad, SATIN, .0320, .0338, .0012, 2)).add(button(.0100), move(.0337, .0585, -.0230) @ SIDE)
    shoe = outline([(.0250, .0400), (.0363, .0215, .004), (.0410, .0150, .004), (.0660, .0205, .004), (.0600, .0330, .010), (.0420, .0480)], .003, 2)
    g.add(side(shoe, 'chrome', x - .0062, x + .0062, .0012, 1, holes=[slot(.0130, .0066, 3, .0470, .0290, 135)]))
    g.add(side(bar, 'chrome', x - .0028, x + .0028, .0006, 1))
    return g.add(button(.0064, seg=9), move(x + .0062, .0245, -.0585) @ SIDE)


def _shifter():
    """Satin head with an oval end. Its inner half is an open channel, in it the chrome stem: two screws, an eye, a fork."""
    f, h, turn, a, b = .0840, .0965, math.radians(38), .0218, .0162
    g = _oval_bar(a, b, .0500, .0740, (.0161, .0077), 38).moved(move(0, h, -f) @ SIDE)
    fore, aft, low, roof, wall = .1040, .0680, .0538, h - .0040, .0042
    t = np.radians(np.linspace(-34, 146, segs(14, 6)))            # upper part of the oval, from the front to the stern side
    dome = [(f + a * math.cos(q) * math.cos(turn) - b * math.sin(q) * math.sin(turn), h + a * math.cos(q) * math.sin(turn) + b * math.sin(q) * math.cos(turn)) for q in t]
    head = outline([(aft + .0020, low, .0012), (aft + wall + .0020, low), (aft + wall, roof), (fore - wall, roof), (fore - wall + .0020, low), (fore + .0020, low, .0012), *dome], 0., 1, smooth=36)
    g.add(plaque(head, SATIN, .0530, .0388, .0011, 1))
    g.add(plaque(outline([(aft + .0020, low), (fore + .0020, low), (fore, h), (aft, h)], .0015, 1), SATIN, .0522, .0574, .0011, 2 if near() else 1))
    g.add(plaque(outline([(aft + .003, low + .001), (fore, low + .001), (fore - .003, roof + .001), (aft + .002, roof + .001)]), 'plastic_black', .0525, .0521, 0.))
    if not near():
        return g.add(side(outline([(.0790, .0920), (.0970, .0920), (.1015, -.0220), (.0800, -.0220)]), 'chrome', .0412, .0474, 0.))
    stem = outline([(.0838, .0920, .002), (.0905, .0920, .002), (.0976, .0815, .006), (.0980, .0560, .006), (.1018, .0440, .006), (.1025, .0200), (.1015, -.0220), (.0895, -.0220), (.0795, .0200), (.0785, .0440, .006), (.0845, .0560, .006), (.0785, .0830, .006)], .002, 1)
    g.add(side(stem, 'chrome', .0412, .0474, .0014, 1, holes=[slot(.0120, .0062, 3, .0918, .0555, 94), slot(.0290, .0108, 4, .0905, .0290, 92)]))
    for x, y, d in ((.0868, .0868, .0050), (.0888, .0690, .0088)):
        g.add(button(d, seg=10), move(.0412, y, -x) @ rot('y', -90))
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


# ---- Cigarette: polished hump with two levers -----------------------------------------------------------------------

def twin_livorsi(node, at, lean=8.):
    """Throttles of the Cigarette 42: flat polished base with a chrome hump and two slots, bent flat bars and two fat
    black knobs that touch, with trim switches. at: middle of the base, 118 x 190 mm. lean: degrees to the bow at idle.
    Nodes: Throttle_P, Throttle_S."""
    base = sheet(rect(.118, .190, .006), 'alloy_polished', .004, .0012, 2).moved(move(z=.004))
    for x in (-1, 1):
        for y in (-1, 1):
            base.add(button(.0095), move(x * .049, y * .0855, .004) @ rot('z', 31 * x + 57 * y))
    node.add(base, at)
    lay = at @ rot('x', 90)                                       # x to starboard, y out of the console, z to the stern
    half, high = .076, .025
    R = (half * half + high * high) / (2 * high)
    a = np.linspace(-1, 1, 120) * math.asin(half / R)
    line = np.stack([R * np.sin(a), R * np.cos(a) - R + high + .004], 1)
    node.add(curved_plate(line, R * np.ptp(a), .082, [(-.0145, .0072), (.0145, .0072)], (-.060, .060), lambda z: 0 * z + .0038, .0030, wall='alloy_polished'), lay)
    part = _livorsi_lever()
    tip = rot('x', -lean)
    for name, flip in (('Throttle_S', 1), ('Throttle_P', -1)):
        p = part if flip > 0 else part.mirrored()
        pivot = np.array([.0145 * flip, -.0300, -.0050])
        lever(node, name, lay, pivot, p.moved(move(*pivot) @ tip), pivot + (tip @ (.0008 * flip, .1580, 0, 1))[:3], .0245)


def _livorsi_lever(reach=.158):
    """Starboard lever about its pivot, upright: bent flat bar with a boss, black knob with its switches."""
    spine = spline(np.array([(0, -.004), (-.0010, .040), (-.0045, .085), (-.0030, .125), (0, reach)]), segs(14, 6))
    t = unit(np.gradient(spine, axis=0))
    n = np.stack([t[:, 1], -t[:, 0]], 1)
    w = np.interp(np.linspace(0, 1, len(spine)), [0, .35, 1], [.0105, .0090, .0070])[:, None]
    bar = outline([tuple(p) for p in np.concatenate([spine + n * w, (spine - n * w)[::-1]])], 0., 1, smooth=40)
    g = side(bar, 'chrome', -.0028, .0028, .0011, 2)
    if near():
        g.add(lathe([(.0062, 0), (.0062, .0030, .0010), (.0040, .0044, .0010), (0, .0046)], 'chrome', 16), move(.0028, .0720, .0036) @ SIDE)
    r, x0, x1 = .0245, -.0138, .0150
    knob = lathe([(r - .003, x0), (r, x0, .0028), (r, .0085, .0005), (r - .0007, .0088), (r - .0007, .0100), (r, .0103, .0005), (r, x1, .0040), (.0120, x1 + .0006, .0010), (.0112, x1 - .0006), (0, x1 - .0004)], 'plastic_gloss_black', 32, pseg=3 if near() else 1)
    g.add(knob, move(0, reach, 0) @ SIDE)
    g.add(sheet(circle(r - .003, 24), 'plastic_gloss_black', 0., 0.), move(x0, reach, 0) @ rot('y', -90))
    if near():                                                    # trim rocker towards the driver, cap on the end
        M = move(0, reach, 0) @ rot('x', -24)
        g.add(rbox(.0105, .0200, .0030, 'plastic_satin_black', .0015, .0008, 1), M @ move(-.0020, 0, r - .0012))
        g.add(sweep(outline([(-.0085, 0), (.0085, 0), (.0085, .0040, .001), (0, .0016, .02), (-.0085, .0040, .001)], 0., 2), [(-.0064, 0, 0), (.0024, 0, 0)], 'rubber', up=(0, 0, 1)), M @ move(z=r + .0012))
        g.add(button(.0090, 'plastic_satin_black'), move(x1 - .0005, reach, 0) @ SIDE)
    return g


def plate_slotted(w=.088, l=.195, slots=((-.013, .104), (.013, .104)), mat='alloy_polished'):
    """Polished plate with two slots and four screws, as beside the steering column of the Cigarette. Lies on w = 0."""
    holes = [slot(n, .0085, 5, x, -.008, 90) for x, n in slots]
    g = sheet(rect(w, l, .006), mat, .0045, .0014, 2, holes=holes).moved(move(z=.0045))
    for x, n in slots:
        g.add(sheet(slot(n + .004, .012, 4, x, -.008, 90), THROAT, 0., 0.), move(z=.0004))
        if near():
            g.add(rbox(.0050, .0150, .0125, 'plastic_satin_black', .0020, .0018, 2), move(x, -.030, .0004))
    for x in (-1, 1):
        for y in (-1, 1):
            g.add(button(.0085), move(x * (w / 2 - .010), y * (l / 2 - .010), .0045) @ rot('z', 25 * x + 70 * y))
    return g


# ---- Apache: bare flat bars between guide strips -------------------------------------------------------------------

def _hammered(g, deep=.13, size=.0042):
    """Hammer finish: the flat faces that look along +w get dented normals. Points must lie close enough together."""
    for c in g.chunks:
        k = c.N[:, 2] > .999
        p = c.P[k, :2] / size
        c.N[k] = unit(np.c_[deep * (np.sin(p[:, 0] * 1.9 + 2.1 * np.sin(p[:, 1] * 1.3)) + .7 * np.sin(p[:, 1] * 3.1 + p[:, 0])),
                            deep * (np.sin(p[:, 1] * 2.2 + 1.7 * np.sin(p[:, 0] * 1.1)) + .7 * np.sin(p[:, 0] * 2.7 - p[:, 1])), np.ones(k.sum())])
    return g


def _disc_knob(d, t, mat, off=.0085, hammer=True):
    """Round knob about w = 0: rolled rim, sunk hammered face, slotted screw in a recess below its middle."""
    r = d / 2
    g = lathe([(r - .0052, t / 2 - .0014), (r - .0040, t / 2, .0012), (r, t / 2, .0036), (r, -t / 2, .0036), (r - .0040, -t / 2, .0012), (r - .0052, -t / 2 + .0014)][::-1], mat, 34, pseg=3 if near() else 1)
    rim = circle(r - .0051, 34)
    hole = circle(.0098, 16, 0, -off)
    face = sheet(rim, mat, 0., 0., holes=[hole] if near() else (), step=.0040 if near() and hammer else None)
    g.add(_hammered(face) if near() and hammer else face, move(z=t / 2 - .0014))
    g.add(sheet(rim, mat, 0., 0.), move(z=-t / 2 + .0014) @ rot('y', 180))
    if near():
        g.add(lathe([(.0072, -.0050), (.0098, -.0042), (.0098, 0), (.0104, .0004)][::-1], mat, 18), move(0, -off, t / 2 - .0014) @ scale(1, 1, 1))
        s = lathe([(.0078, -.0045), (.0078, -.0022, .0008), (0, -.0016)], 'alloy_brushed', 18)
        s.add(sheet(rect(.0150, .0018), 'plastic_black', 0., 0.), move(z=-.0014) @ rot('z', 12))
        g.add(s, move(0, -off, t / 2 - .0014))
    return g


def _flat_bar(reach, width=.032, holes=0, pitch=.027, first=.034, mat='alloy_polished', t=.0060):
    """Flat bar about its pivot, upright, with lightening holes counted from the knob down."""
    w = width / 2
    rounds = [circle(.0080, 14, 0, reach - first - pitch * i) for i in range(holes)] if near() else []
    return side(outline([(-w, -.010, .006), (w, -.010, .006), (w, reach + .010, .012), (-w, reach + .010, .012)], 0., 3), mat, -t / 2, t / 2, .0006, 1, holes=rounds)


def levers_apache(node, at_port, at_starboard, idle=38.):
    """Levers of the Apache 47 on the two blue dividers: port two throttles with six holes and red hammered discs, leaning
    aft at idle, starboard two plain shifters with black discs, upright in neutral. at_*: middle of the three bright
    guide strips (0.30 m long, 52 mm wide) on top of each divider. Nodes: Throttle_P, Throttle_S, Shift_P, Shift_S."""
    sets = ((at_port, 'Throttle', _flat_bar(.200, holes=6).add(_disc_knob(.065, .0186, RED), move(0, .200, 0) @ SIDE), -idle, .200, .0325, -.050),
            (at_starboard, 'Shift', _flat_bar(.165).add(_disc_knob(.050, .0186, 'plastic_gloss_black', .0060, False), move(0, .165, 0) @ SIDE), 0., .165, .025, 0.))
    for at, name, part, lean, reach, r, z in sets:
        strips = Geo()
        for x in (-.020, 0, .020):
            strips.add(sheet(rect(.0125, .300, .0008, 1), 'alloy_brushed', .012, .0007, 1), move(x, 0, .0060))
        strips.add(sheet(rect(.050, .296), THROAT, 0., 0.), move(z=-.0040))
        node.add(strips, at)
        lay, tip = at @ rot('x', 90), rot('x', -lean)
        for side_name, x in (('_P', -.010), ('_S', .010)):
            pivot = np.array([x, -.045, -.01 + z * .5])
            p = part if x > 0 else part.mirrored()
            lever(node, name + side_name, lay, pivot, p.moved(move(*pivot) @ tip), pivot + (tip @ (0, reach, 0, 1))[:3], r)
