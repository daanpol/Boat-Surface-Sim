"""Cockpit of the Riva Aquarama Special (hull 616), near and far, as one GLB.

    run.mjs tools/blender/fleet/aquarama/helm.py -- [--shots DIR] [--views helm,p01,...] [--no-glb] [--samples 96]

Order of work: station.json (the driver's place), then dash, instruments, controls, screen, upholstery, floor.
Shapes come from helm_shape.py (measured lines); this file only says what stands where and what it is made of.
"""
import argparse
import json
import math
import sys
from pathlib import Path

import bpy
import numpy as np

import hz
from kf import helm as H, station as ST
from kf.helm import draw, switches as SW
from kf.soft.base import detail_of, frame
from kf.soft.shell import Curve, Shell, box_outline, fillet, lathe, loft, plate, sweep, tube, turned, unit

sys.path.insert(0, str(Path(__file__).parent))
import helm_screen  # noqa: E402
import helm_seats  # noqa: E402
import helm_shape as A  # noqa: E402

MM = .001
OUT = 'assets/fleet/aquarama-helm.glb'
AFT, UP = np.array([0, 0, 1.]), np.array([0, 1., 0])

# ---- the driver's place ---------------------------------------------------------------------------------------
HUB, TILT, RIM = (-.610, 1.495, -1.172), math.radians(18.5), .2065
THROTTLE = {'P': ((-1.142, 1.302, -1.180), (-.958, 1.302, -1.119)), 'S': ((-1.134, 1.243, -1.205), (-.949, 1.243, -1.149))}
GEAR = {'P': ((-.691, 1.358, -1.379), (-.897, 1.404, -1.245)), 'S': ((-.531, 1.359, -1.391), (-.334, 1.448, -1.199))}
OPENING = [(0, -1.88), (.46, -1.80), (.65, -1.72), (.80, -1.63), (.92, -1.565), (1.03, -1.51), (1.03, -1.2), (1.02, -.5), (.96, 0), (.88, .4), (.80, .65), (.60, .82), (.30, .89), (0, .90)]
STATION = {
    'eye': [-.62, 1.79, -.86],
    'crew': [{'role': 'driver', 'posture': 'seated', 'hip': [-.62, 1.073, -.833], 'torsoLean': 6, 'yaw': 0, 'feet': [[-.74, .76, -1.44], [-.50, .76, -1.44]], 'outfit': 'linen'},
             {'role': 'passenger', 'posture': 'seated', 'hip': [.50, 1.075, -.800], 'torsoLean': 10, 'yaw': 0, 'feet': [[.40, .76, -1.44], [.62, .76, -1.44]], 'outfit': 'linen'}],
    'wheel': {'hub': list(HUB), 'tilt': -round(TILT, 4), 'radius': RIM, 'tube': .0135, 'turns': 11.0, 'type': 'round'},
    'levers': [{'name': f'Throttle_{k}', 'pivot': list(p), 'knob': list(q), 'travel': .62, 'hand': 'L', 'axis': [0, -1, 0]} for k, (p, q) in THROTTLE.items()] +
              [{'name': f'Shift_{k}', 'pivot': list(p), 'knob': list(q), 'travel': .52, 'hand': 'L' if k == 'P' else 'R', 'axis': 'lever'} for k, (p, q) in GEAR.items()],
    'pedals': [], 'opening': [], 'sole': A.FLOOR, 'roof': None}


def opening():
    """Hole in the deck: the exterior owns it (shape.py), until then the agreed line."""
    try:
        import shape
        return [[round(float(x), 3), round(float(z), 3)] for x, z in shape.opening()]
    except ImportError:
        return [list(p) for p in OPENING] + [[-x, z] for x, z in OPENING[-2:0:-1]]


def lever_axis(k):
    """Turning axis of a gear rod: level, across the rod, so that ahead (negative) lifts the knob."""
    p, q = (np.array(v, float) for v in GEAR[k])
    r = q - p
    return unit(np.cross(r * (1, 0, 1), UP)) * -1


def pivot(p, axis, arm):
    """Node placement with local X along the real axis and local Z against the lever."""
    x = unit(np.asarray(axis, float))
    y = unit(arm - x * (arm @ x))
    z = np.cross(x, y)
    M = np.eye(4)
    M[:3, 0], M[:3, 1], M[:3, 2], M[:3, 3] = x, y, z, p
    return M


# ---- dash -----------------------------------------------------------------------------------------------------

def dash(near, d):
    """Mahogany face with its holes, chrome edge, nosing with the step, shelf, cream lip."""
    a = np.concatenate([np.linspace(-.470, -.355, 6), np.linspace(-.340, .52, d.pick(60, 34, 18)), np.linspace(.56, 1.70, d.pick(26, 14, 8))])
    fine = np.linspace(0, A.LOWER.length, 400)
    bend = float(np.interp(.52, A.LOWER.at(fine)[:, 0], fine))          # arch, belly and S-curve get most points
    s_ = np.r_[np.linspace(0, bend, d.pick(82, 44, 20)), np.linspace(bend, A.LOWER.length, d.pick(18, 11, 8))[1:]]
    low = A.LOWER.at(s_)
    top = [(x, float(level_top(x))) for x in np.linspace(1.70, -.470, d.pick(60, 30, 12))]
    outline = np.concatenate([low[:, :2], top])
    holes = []
    for (_, _), (u, v, D) in A.GAUGES.items():
        holes.append(H.circle(D / 2 - .0022, d.pick(44, 24, 14), u * MM, v * MM))
    g = H.sheet(outline, 'mahogany_face', depth=.014, bevel=.002, holes=holes if not d.far else (), surf=A.DASH, step=.05 if d.near else .10)
    for c in g.chunks:
        c.uv = c.uv[:, ::-1]                     # the grain of the panel is level
    near.add(g)
    s = Shell()
    # Chrome half round along the lower edge and the cream lip of the lining behind it.
    P, _, _, n = A.DASH.frame(low[:, 0], low[:, 1])
    t = unit(np.gradient(P, axis=0))
    side = np.cross(n, t)                        # away from the panel
    side *= np.sign(-side[len(side) // 2, 1])
    from kf.soft.glazing import extrude
    bead = fillet([(-.0045, -.0052), (.0050, -.0052), (.0050, .0040), (-.0045, .0040)], [.0008, .004, .004, .0008], 'far' if d.far else 'mid', True)
    extrude(s, bead, P + side * .0012, n, side, 'chrome')
    lip = fillet([(-.052, -.004), (-.012, -.004), (-.008, .006), (-.014, .018), (-.052, .016)], [.001, .002, .006, .006, .002], 'far' if d.far else 'mid', True)
    k = (low[:, 0] > .20) & (low[:, 0] < 1.12) if d.far is False else np.zeros(len(low), bool)
    if k.any():
        extrude(s, lip, P[k], n[k], side[k], 'cream')
    nosing(s, d)
    shelf(s, d)
    near.add(s.geo())


def level_top(a):
    """b where the face disappears under the nosing."""
    lo, hi = A.brow(a)
    k = A.step(a)
    return A.level(lo * (1 - k) + hi * k - .030)


def nosing(s, d):
    """Rounded wood nosing over the face: 55 mm proud and 40 mm high over the instruments, slimmer to starboard."""
    a = np.unique(np.concatenate([np.linspace(-.475, -.41, d.pick(4, 3, 2)), np.linspace(-.40, .20, d.pick(22, 14, 7)), np.linspace(.20, .33, d.pick(15, 9, 4)), np.linspace(.33, 1.62, d.pick(26, 16, 9))]))
    lo, hi = A.brow(a)
    k = A.step(a)
    y1 = lo * (1 - k) + hi * k
    end = np.clip((a + .405) / .075, 0, 1)            # the thick part ends in a rounded nose, a slim edge runs on to the pad
    end = np.sqrt(1 - (1 - end) ** 2)
    out = (.052 * (1 - k) + .034 * k) * (.30 + .70 * end)
    deep = (.044 * (1 - k) + .034 * k)
    crown = .010 * (1 - k) + .004 * k
    x, z, n = A.plan(a)
    back = -(y1 - A.FOOT[1]) * math.tan(A.LEAN)
    # section: (outwards from the face line, height), rounded with quadratic corners of fixed count
    m = d.pick(7, 5, 3)
    rows = []
    for i in range(len(a)):
        o, h, f, c = out[i], y1[i], back[i], crown[i] * end[i]
        pts = [(f - .004, h - deep[i]), (f + o, h - deep[i] + .004), (f + o + .002, h + c * .4), (f - .030, h + c + .002), (f - .078, h - .004), (f - .082, h - .016)]
        rows.append(soft(pts, [.012, .020, .030, .012], m))
    S = np.array(rows)
    P = np.stack([x[:, None] + n[:, :1] * S[..., 0], S[..., 1], z[:, None] + n[:, 2:] * S[..., 0]], -1)
    du, dv = np.gradient(P, axis=0), np.gradient(P, axis=1)
    N = unit(np.cross(du, dv))
    N *= np.sign(N[len(a) // 2, P.shape[1] // 2, 1])
    w = np.r_[0, np.cumsum(np.linalg.norm(np.diff(S[len(a) // 2], axis=0), axis=1))]
    uv = np.stack(np.meshgrid(a, w, indexing='ij')[::-1], -1)
    occ = np.interp(np.arange(S.shape[1]), [0, m, S.shape[1]], [.45, .9, 1])
    s.grid(P, N, uv, 'nose', occ[None] * np.ones((len(a), 1)))
    for i, turn in ((0, -1), (-1, 1)):                # end faces
        c = P[i].mean(0)
        t = unit(P[i] - P[i - 1 if i else 1]).mean(0)
        q = np.concatenate([P[i], [c]])
        s.add(q, np.tile(unit(t), (len(q), 1)), q[:, :2], [(j, (j + 1) % len(P[i]), len(P[i])) for j in range(len(P[i]))], 'nose')


def soft(pts, radii, m):
    """Open polyline with rounded inner corners, always the same number of points."""
    p = np.asarray(pts, float)
    out = [p[0]]
    for i in range(1, len(p) - 1):
        a, b = p[i - 1] - p[i], p[i + 1] - p[i]
        la, lb = np.linalg.norm(a), np.linalg.norm(b)
        r = min(radii[i - 1], la * .48, lb * .48)
        q0, q1 = p[i] + a / la * r, p[i] + b / lb * r
        for t in np.linspace(0, 1, m):
            out.append(q0 * (1 - t) ** 2 + p[i] * 2 * t * (1 - t) + q1 * t * t)
    return np.array(out + [p[-1]])


SHELF_AFT = Curve([(-1.005, 1.500, -1.335), (-.93, 1.545, -1.430), (-.80, 1.575, -1.470), (-.60, 1.597, -1.475), (-.30, 1.612, -1.475), (0, 1.622, -1.475), (.30, 1.620, -1.480), (.60, 1.600, -1.475),
                   (.80, 1.572, -1.430), (.93, 1.540, -1.340), (1.010, 1.505, -1.250)])


def shelf_point(x, z):
    """Height of the wood shelf under the glass."""
    foot = A.GLASS_FOOT
    p = SHELF_AFT.points(n=60)
    y0, z0 = np.interp(x, p[:, 0], p[:, 1]), np.interp(x, p[:, 0], p[:, 2])
    y1, z1 = np.interp(x, foot[:, 0], foot[:, 1]) - .012, np.interp(x, foot[:, 0], foot[:, 2])
    t = np.clip((z0 - z) / np.maximum(z0 - z1, .02), 0, 1.1)
    return y0 + (y1 - y0) * t + .004 * np.sin(np.pi * np.clip(t, 0, 1))


def shelf(s, d):
    """Pale veneer between the nosing and the glass foot, grain across the boat."""
    n, m = d.pick(49, 25, 13), d.pick(9, 6, 3)
    t = np.linspace(0, 1, n)
    q = SHELF_AFT.at(t * SHELF_AFT.length)
    foot = Curve(A.GLASS_FOOT * (.985, 1, 1) + (0, -.012, 0))
    f = foot.at(t * foot.length)
    P = np.stack([q + (f - q) * k + UP * (.004 * math.sin(math.pi * k)) for k in np.linspace(0, 1, m)])
    du, dv = np.gradient(P, axis=0), np.gradient(P, axis=1)
    N = unit(np.cross(du, dv))
    N *= np.sign(N[m // 2, n // 2, 1])
    s.grid(P, N, np.stack([-P[..., 2], P[..., 0]], -1), 'shelf', np.interp(np.linspace(0, 1, m), [0, .12, .9, 1], [.75, 1, 1, .7])[:, None] * np.ones(n))


# ---- instruments ------------------------------------------------------------------------------------------------
MINT, DIAL, PALE = '#74c09f', '#121c1a', '#a5cdb9'


def tach_face(c, R):
    c.fill(DIAL)
    ang = lambda v: 90 - (203.7 - 236 * v / 4500)
    for i in range(46):
        big = i % 5 == 0
        c.tick(ang(i * 100), (.80 if big else .85) * R, .945 * R, .85 if big else .42, MINT)
    for v in range(0, 46, 5):
        a = math.radians(ang(v * 100) + (7 if v == 0 else -4 if v == 45 else 0))
        c.text(str(v), .665 * R * math.sin(a), .665 * R * math.cos(a), 4.6, MINT, 'gothicb')
    c.text('Riva', 0, .26 * R, 3.6, PALE, 'scriptb')
    c.text('x 100', .06 * R, -.50 * R, 2.5, MINT, 'gothicb')
    c.band(0, 0, 0, 0, 0, 1, MINT)
    c.ring(-.21 * R, -.50 * R, 1.25, 1.60, MINT)
    c.text('VDO', 0, -.80 * R, 1.7, PALE, 'gothicb', track=.1)


def pair_face(top, bottom, marks_top, marks_low):
    """Two half scales in one dial with a dark bar over the pivots."""
    def paint(c, R):
        c.fill(DIAL)
        for lo, items in ((False, marks_top), (True, marks_low)):
            n = (len(items) - 1) * 2
            for i in range(n + 1):
                a = (-46 + 92 * i / n)
                a = 180 - a if lo else a
                c.tick(a, (.80 if i % 2 == 0 else .86) * R, .94 * R, .75 if i % 2 == 0 else .42, MINT)
            for i, t in enumerate(items):
                a = math.radians(-46 + 92 * i / (len(items) - 1))
                if t:
                    c.text(t, .66 * R * math.sin(a), (-1 if lo else 1) * .66 * R * math.cos(a), 3.0, MINT, 'gothicb')
        c.rect(0, 0, 1.86 * R, .30 * R, '#0d1413', .8)
        c.text('Riva', 0, 0, 3.0, PALE, 'scriptb')
        for kind, y in ((top, .40 * R), (bottom, -.40 * R)):
            sign(c, kind, 0, y)
        c.text('VDO', 0, -.86 * R, 1.3, PALE, 'gothicb', track=.1)
    return paint


def sign(c, kind, x, y):
    """Small pictograms of the VDO faces."""
    k = MINT
    if kind == 'therm':
        c.line([(x, y - .6), (x, y + 2.4)], .8, k), c.disc(x, y - 1.2, 1.0, k)
        for i in range(3):
            c.line([(x + .6, y + .4 + i * .8), (x + 1.5, y + .4 + i * .8)], .3, k)
    elif kind == 'oil':
        c.shape([np.array([(-2, -1), (1.2, -1), (1.8, .2), (3.0, .9), (2.7, 1.2), (1.2, .7), (-2, .7)]) + (x, y)], k), c.line([(x - 1.2, y + 1.3), (x + .4, y + 1.3)], .4, k)
    elif kind == 'bolt':
        c.shape([np.array([(.5, 2.2), (-1.1, -.2), (.0, -.2), (-.5, -2.2), (1.1, .4), (.1, .4)]) + (x, y)], k)
    else:
        c.rect(x - .2, y - .2, 2.4, 2.8, k, .3), c.rect(x - .2, y + .4, 1.5, 1.0, DIAL), c.line([(x + 1.0, y - .9), (x + 1.8, y - .7), (x + 1.8, y + .9)], .35, k)


def hour_face(c, R):
    c.fill(DIAL)
    for i in range(60):
        big = i % 5 == 0
        c.tick(i * 6, (.80 if big else .86) * R, .94 * R, .7 if big else .38, MINT)
    for i in range(1, 7):
        a = math.radians(i * 60)
        c.text(str(i * 10), .64 * R * math.sin(a), .64 * R * math.cos(a), 3.0, MINT, 'gothicb')
    c.text('Riva', 0, .30 * R, 2.6, PALE, 'scriptb')
    c.rect(0, -.32 * R, .92 * R, .24 * R, '#060808', .4)
    for i, q in enumerate('01318'):
        x = (i - 2) * .175 * R
        c.rect(x, -.32 * R, .16 * R, .20 * R, '#e9e6da' if i == 4 else '#0b0d0d', .2)
        c.text(q, x, -.32 * R, 3.0, '#101010' if i == 4 else '#e9e6da', 'narrowb')


def bar_needle(tip, root, w=.0021, z=.0028, mat='plastic_satin_needle'):
    """Flat cream bar from root (may be negative, the tail) to tip along +v."""
    g = H.sheet([(-w / 2, root), (w / 2, root), (w / 2 * .82, tip), (-w / 2 * .82, tip)], mat, .0006, .0002, 1)
    return g.moved(H.move(z=z))


def instrument(near, kind, side, M, D, d):
    """VDO instrument of the Aquarama: chrome ring 3 mm wide, deep matt cone, flat glass over the dial."""
    R = D / 2
    big = D > .1
    face, w = (.044 if big else .030), -.024
    n = d.pick(42 if big else 32, 24, 14)
    ring = H.lathe([(R, 0), (R, .0030, .0016), (R - .0034, .0036, .0010), (R - .0040, .0010)], 'chrome', n, pseg=3 if d.near else 2)
    cone = H.lathe([(R - .0038, .0014), (R - .0060, .0004, .0010), (face + .0016, w + .0030, .0016), (face, w)], 'plastic_satin_cone', n, pseg=2)
    near.add(ring, M), near.add(cone, M)
    R1 = face / MM
    paint = {'rpm': tach_face, 'hours': hour_face,
             'temp': pair_face('therm', 'oil', ['30', '60', '90'], ['0', '1', '2', '3', '4', '5']),
             'amps': pair_face('bolt', 'fuel', ['50', '', '0', '', '50'], ['0', '', '1/2', '', '1/1'])}[kind]
    key = f'riva_{kind}'

    def make():
        c = draw.Canvas(2 * R1 + 1, 2 * R1 + 1, ppm=(12 if big else 15) if d.near else 4)
        paint(c, R1)
        return c
    H.label(key, make)
    p, _ = H.circle(face, n)
    F_ = np.array([(0, i, i + 1) for i in range(1, len(p) - 1)])
    near.add(H.geo.chunk('plastic_dial', np.concatenate([p, np.full((len(p), 1), w)], 1), np.broadcast_to((0, 0, 1.), (len(p), 3)), p / MM / (2 * R1 + 1) + .5, F_, key), M)
    if d.near:
        near.add(H.lathe([(face + .0004, w + .0052), (0, w + .0052)], 'glass_dial', 32), M)
    base = M @ H.move(z=w)

    def pointer(signal, lo, hi, start, sweep, unit_, tip, root):
        q = near.child(f'gauge_{signal}_{side}', base, min=float(lo), max=float(hi), start=math.radians(start), sweep=math.radians(sweep), unit=unit_)
        q.child('needle', H.rot('z', -start)).add(bar_needle(tip * face, root * face))
    if kind == 'rpm':
        pointer('rpm', 0, 4500, 90 - 203.7, 236, 'rpm', .88, -.52)
    elif kind == 'temp':
        pointer('water', 30, 90, -46, 92, 'C', .80, .30)
        pointer('oil', 0, 5, 226, -92, 'bar', .80, .30)
    elif kind == 'amps':
        pointer('amps', 0, 50, 0, 46, 'A', .80, .30)
        pointer('fuel', 0, 1, 226, -92, '', .80, .30)
    else:
        near.add(bar_needle(.80 * face, -.34 * face), base @ H.rot('z', -(58 if side == 'P' else 250)))


def at_dash(u, v, w=0., roll=0.):
    return A.DASH.at(u * MM, v * MM, w, roll)


# ---- switches ----------------------------------------------------------------------------------------------------

def pull_knob(s, d):
    """Pull-and-turn switch: chrome base and stem, knurled black rim, turned face."""
    lathe(s, fillet([(.0125, 0), (.0125, .004), (.0065, .009), (.0062, .022)], [0, .0015, .003, 0], d), 'chrome', d)
    lathe(s, fillet([(.0112, .021), (.0126, .023), (.0126, .036), (.0108, .039)], [0, .001, .001, 0], d), 'knob_black', d)
    lathe(s, fillet([(.0110, .0386), (.0088, .0398), (.0034, .0388), (0, .0394)], [0, .0004, .0006, 0], d), 'chrome', d)


def starter(s, d):
    """Domed rubber button in a chrome cup."""
    lathe(s, fillet([(.0142, 0), (.0142, .0045), (.0118, .0070), (.0108, .0050)], [0, .0015, .001, 0], d), 'chrome', d)
    a = np.linspace(0, math.pi / 2, d.pick(8, 5, 3))
    r = np.column_stack([.0110 * np.cos(a), .0050 + .0105 * np.sin(a), np.cos(a), np.sin(a), .011 * a])
    lathe(s, r, 'boot', d)


def lock(s, d):
    """Chrome ignition lock with a black-handled key."""
    lathe(s, fillet([(.0145, 0), (.0145, .003), (.0092, .011), (.0088, .013), (0, .013)], [0, .001, .0012, .0008, 0], d), 'chrome', d)
    q = Shell()
    plate(q, box_outline(.0036, .010, .0008, 'far'), .014, 'steel', .0004, 'far')
    bow = fillet([(-.0052, .012), (.0052, .012), (.0068, .020), (.0062, .046), (-.0062, .046), (-.0068, .020)], [.002, .002, .004, .006, .006, .004], d, True)
    t = Shell()
    plate(t, bow, .0062, 'knob_black', .0022, d, bottom=True)
    q.join(t, frame((0, -.0031, .0), (0, 1, 0), (0, 0, 1)))
    s.join(q, frame((0, 0, .0125), (0, 0, 1), (0, 1, 0)))


def fobs(s, d):
    """What hangs from the keys: a brass ring with a leather tag, and a chain with a blue float and a white label."""
    if d.far:
        return
    for (u, v), kind in (((319, 41), 'tag'), ((368, 41), 'float')):
        p0 = A.DASH.at(u * MM, v * MM, .052)[:3, 3]
        end = p0 + np.array([.002, -.105, .012])
        P = np.linspace(p0, end, 40)
        P[:, 0] += .0016 * np.sin(np.arange(40) * 1.9)
        P[:, 2] += .0016 * np.cos(np.arange(40) * 1.9)
        tube(s, P, .0013, 'brass' if kind == 'tag' else 'chrome', 'far', ends=None, sides=4)
        a = np.linspace(0, 2 * math.pi, 22)[:-1]
        tube(s, np.column_stack([p0[0] + .009 * np.cos(a), p0[1] - .010 + .011 * np.sin(a), np.full(21, p0[2])]), .0011, 'brass' if kind == 'tag' else 'chrome', 'far', closed=True, sides=5)
        if kind == 'tag':
            t = Shell()
            plate(t, H_outline(.026, .044), .004, 'cane_frame', .0018, d, bottom=True)
            plate(t, H_outline(.010, .022), .001, 'brass', .0005, d, z=.004)
            s.join(t, frame(end + (0, -.022, 0), (.3, .05, 1), UP))
        else:
            a = np.linspace(0, 2 * math.pi, 26)[:-1]
            c = end + (.004, -.026, 0)
            R = np.array(frame(c, (.35, .1, 1), UP))
            ring = np.column_stack([.020 * np.cos(a), .020 * np.sin(a), 0 * a, 1 + 0 * a]) @ R.T
            tube(s, ring[:, :3], .0078, 'float', 'mid', closed=True, sides=9)
            t = Shell()
            plate(t, box_outline(.019, .040, .002, d), .0008, 'ivory', .0002, d, bottom=True)
            s.join(t, frame(p0 + (.012, -.060, .010), (.5, 0, 1), (.12, 1, 0)))


def H_outline(w, h):
    from kf.soft.shell import ellipse_outline
    return ellipse_outline(w / 2, h / 2, 'mid', 2.4)


def switches(near, d):
    s = Shell()
    if d.far:
        return
    for u, v in ((219, 131), (269, 131), (316, 131), (365, 131), (2, 129), (3, 73), (-294, -10), (7, -102)):
        near.add(SW.toggle('boot', throw=-14 + (u * 7) % 9, turn=(u * 13) % 20 - 10), at_dash(u, v))
    for u, v, part in ((412, 135, pull_knob), (417, 89, pull_knob), (316, 85, starter), (364, 85, starter), (319, 41, lock), (368, 41, lock)):
        q = Shell()
        part(q, d)
        s.join(q, at_dash(u, v))
    fobs(s, d)
    near.add(s.geo())
    M = at_dash(173, 130)
    near.add(H.lathe([(.0112, 0), (.0112, .0036, .0014), (.0078, .0050, .0010), (.0070, .0030)], 'chrome', 24, pseg=3), M)
    q = near.child('lamp_start', M)
    q.add(H.lathe([(.0074, .0028), (.0058, .0048), (.0030, .0058), (0, .0061)], 'light_green', 18, smooth=70))
    # gold script on the starboard side, laid on the curved face
    def script(c):
        for dx, dy, gold, pale in ((.7, -.8, '#3a1a08', '#3a1a08'), (0, 0, '#d9a945', '#e8c36a')):      # raised metal throws a small shadow
            letters(c, dx, dy, gold, pale)

    def letters(c, x, y, gold, pale):
        c.text('Aquarama', 4 + x, -1 + y, 17, gold, 'scriptb', sx=1.45)
        c.text('SPECIAL', 26 + x, 1 + y, 8.5, pale, 'gothicb', sx=1.1, track=.12)
        c.line([(-112 + x, -5 + y), (-84 + x, -5 + y)], 1.7, gold), c.line([(-103 + x, -12 + y), (-99 + x, 3 + y)], 1.7, gold)
        c.line([(78 + x, -10 + y), (112 + x, -10 + y)], 1.7, gold), c.line([(112 + x, -10 + y), (104 + x, -6 + y)], 1.5, gold)
    near.add(SW.printed('riva_script', .235, .045, script, surf=(A.DASH, 1.080, .095), lift=.0008))


# ---- wheel ---------------------------------------------------------------------------------------------------------

def wheel(near, d):
    """Turquoise and ivory wheel with finger waves, ribbed grips, two chrome spokes and a chrome dome."""
    tilt = math.degrees(TILT)
    M = H.at(HUB, tilt=tilt)
    node = near.child('Steering', M)
    s = Shell()
    joint = math.radians(16)
    sides = d.pick(14, 10, 7)
    phi = np.linspace(0, 2 * math.pi, sides + 1)

    def rim(a0, a1, n, mat, shape):
        a = np.linspace(a0, a1, n)
        P, N = [], []
        for t in a:
            c, r1, r2, wave = np.array([math.cos(t), math.sin(t), 0]), *shape(t)
            q = np.cos(phi)[:, None] * c * r1 + np.sin(phi)[:, None] * np.array([0, 0, 1.]) * r2
            hollow = wave * np.clip(-np.cos(phi) * .75 - np.sin(phi) * .65, 0, 1) ** 1.5       # fingers feel it inside and behind
            m = np.cos(phi)[:, None] * c / r1 + np.sin(phi)[:, None] * np.array([0, 0, 1.]) / r2
            m = unit(m)
            P.append(c * RIM + q - m * hollow[:, None])
            N.append(m)
        P, N = np.array(P), np.array(N)
        du, dv = np.gradient(P, axis=0), np.gradient(P, axis=1)
        dv[:, 0] = dv[:, -1] = (P[:, 1] - P[:, -2]) / 2
        G = unit(np.cross(du, dv))
        G *= np.sign((G * N).sum(-1, keepdims=True))
        s.grid(P, G, np.stack(np.meshgrid(a * RIM, phi * .0135, indexing='ij')[::-1], -1), mat)
    waves = lambda t: (.0128, .0138, .0034 * (.5 - .5 * math.cos(t * RIM * 2 * math.pi / .025)) * max(0., min(1, (t - joint - .04) / .12, (math.pi - joint - .04 - t) / .12)))
    rim(joint, math.pi - joint, d.pick(110, 50, 22), 'turq_gloss', waves)

    def ivory(t):
        """Boss at the joint, ribbed grip below it, then the plain slim rim."""
        g = min(abs(math.remainder(t - joint, 2 * math.pi)), abs(math.remainder(t - (math.pi - joint), 2 * math.pi)))
        boss = math.exp(-(g / .085) ** 4) * min(1., .40 + g / .07)          # a clean step out of the turquoise rim
        grip = np.clip((g - .10) / .03, 0, 1) * np.clip((.50 - g) / .10, 0, 1)
        rib = grip * .0011 * (.5 - .5 * math.cos(g * RIM * 2 * math.pi / .0036)) if d.near else 0.
        return .0128 + .0052 * boss + .0022 * grip - rib, .0135 + .0030 * boss + .0018 * grip - rib, 0.
    if d.near:       # dense where the ribs are
        g = np.concatenate([np.linspace(0, .10, 9), np.linspace(.10, .50, 133)[1:], np.linspace(.50, (math.pi + 2 * joint) / 2, 34)[1:]])
        a = np.concatenate([joint - g, (joint - g[::-1][1:] - 0) * 0 + (-math.pi - joint + g[::-1][1:])])
    else:
        a = np.linspace(joint, -math.pi - joint, d.pick(0, 70, 22))
    keep = a
    old = np.linspace
    P_, N_ = [], []
    for t in keep:
        c, r1, r2, _ = np.array([math.cos(t), math.sin(t), 0]), *ivory(t)
        P_.append(c * RIM + np.cos(phi)[:, None] * c * r1 + np.sin(phi)[:, None] * AFT * r2)
        N_.append(unit(np.cos(phi)[:, None] * c / r1 + np.sin(phi)[:, None] * AFT / r2))
    P_, N_ = np.array(P_), np.array(N_)
    du, dv = np.gradient(P_, axis=0), np.gradient(P_, axis=1)
    dv[:, 0] = dv[:, -1] = (P_[:, 1] - P_[:, -2]) / 2
    G = unit(np.cross(du, dv))
    G *= np.sign((G * N_).sum(-1, keepdims=True))
    s.grid(P_, G, np.stack(np.meshgrid(keep * RIM, phi * .0135, indexing='ij')[::-1], -1), 'ivory')
    for i in (0, -1):                  # the step itself: a flat ring
        c = np.array([math.cos(keep[i]), math.sin(keep[i]), 0]) * RIM
        q = np.stack([P_[i], c + (P_[i] - c) * .6])
        t = np.array([-math.sin(keep[i]), math.cos(keep[i]), 0]) * (1 if i == 0 else -1)
        s.grid(q, np.broadcast_to(t, q.shape), q[..., :2], 'ivory')
    # Spokes: an ivory shoulder at the rim, then a flat tapered chrome bar down to the hub.
    n = d.pick(11, 7, 4)
    for k in (-1, 1):
        a, b = np.array([k * (RIM - .004) * math.cos(joint), (RIM - .004) * math.sin(joint) - .003, 0]), np.array([k * .030, .010, -.052])
        t = np.linspace(0, 1, n)[:, None]
        line = a + (b - a) * t + AFT * (.010 * np.sin(math.pi * t))
        sec = box_outline(1, 1, .30, 'far' if d.far else 'mid')
        loft(s, [p + np.array([0, 1., 0]) * sec[:, :1] * w + AFT * sec[:, 1:2] * h for p, w, h in zip(line, np.interp(t[:, 0], [0, .2, 1], [.024, .022, .036]), np.interp(t[:, 0], [0, 1], [.011, .017]))],
             'chrome')
        c = a + (b - a) * np.linspace(-.02, .24, d.pick(8, 5, 3))[:, None] + AFT * .001
        w = np.linspace(1, 0, len(c)) ** .7
        c = c - np.array([0, .0165, 0]) * w[:, None] ** 1.5              # its top is flush with the step in the rim
        loft(s, [p + np.array([0, 1., 0]) * sec[:, :1] * (.012 + .024 * q) + AFT * sec[:, 1:2] * (.010 + .015 * q) for p, q in zip(c, w)], 'ivory')
    q = Shell()
    a = math.pi / 2 * (1 - np.linspace(1, 0, d.pick(16, 9, 5)) ** 1.5)
    r, h = .0425, .030
    dome = np.column_stack([r * np.cos(a), -.050 + h * np.sin(a) ** 1.0, np.cos(a) / r, np.sin(a) / h, r * a])
    dome[:, 2:4] = unit(dome[:, 2:4])
    lathe(q, dome, 'chrome', d)
    lathe(q, fillet([(.036, -.086), (.0465, -.080), (.0465, -.054), (.0425, -.049)], [0, .004, .004, 0], d), 'chrome', d)
    s.join(q)
    node.add(s.geo())
    for name, t in (('grip_R', math.radians(-4)), ('grip_L', math.radians(184))):
        c = np.array([math.cos(t), math.sin(t), 0])
        F = np.eye(4)
        F[:3, 1], F[:3, 2], F[:3, 3] = c, -AFT, c * RIM
        F[:3, 0] = np.cross(F[:3, 1], F[:3, 2])
        node.child(name, F)
    col = Shell()                      # column from the panel to the hub
    foot = A.FOOT
    top = np.array(HUB) + M[:3, :3] @ np.array([0, 0, -.080])
    L = np.linalg.norm(top - foot)
    lathe(col, fillet([(.0560, -.02), (.0560, .008), (.0470, .012), (.0460, L - .012), (.0410, L)], [0, .004, .003, .006, 0], d), 'chrome', d)
    c = Shell()
    c.join(col, frame(foot, top - foot, UP))
    near.add(c.geo())


# ---- levers ---------------------------------------------------------------------------------------------------------

def ivory_knob(s, d, tip=.060):
    """Ivory cone along +Y with a turned metal insert in its end; starts at y = 0."""
    q = Shell()
    lathe(q, fillet([(.0072, 0), (.0100, .002), (.0148, tip - .004), (.0122, tip)], [0, .001, .003, 0], d), 'ivory', d)
    lathe(q, fillet([(.0122, tip), (.0104, tip - .0015), (.0030, tip - .010), (0, tip - .010)], [0, .0006, .001, 0], d), 'steel', d)
    s.join(q, frame((0, 0, 0), (0, 1, 0), AFT))


def gear(near, k, d):
    p, q = (np.array(v, float) for v in GEAR[k])
    # escutcheon on the dash with three lettered lenses
    u, v = (-77, -66) if k == 'P' else (83, -66)
    E = at_dash(u, v)
    s = Shell()
    t = Shell()
    lathe(t, fillet([(.031, 0), (.031, .0035), (.024, .0060), (.013, .0062), (.0115, .0125), (0, .0145)], [0, .0016, .002, .002, .003, 0], d), 'chrome', d)
    s.join(t, E)
    near.add(s.geo())
    if d.near:
        for x, y, c in ((0, .0195, 'F'), (.0 + (.0195 if k == 'P' else -.0195), 0, 'N'), (0, -.0195, 'R')):
            near.add(H.lathe([(.0058, .0050), (.0054, .0070, .0006), (0, .0074)], 'plastic_amber', 14), E @ H.move(x, y))
            near.add(SW.printed(f'gear_{c}', .008, .008, lambda cv, c=c: cv.text(c, 0, 0, 5.0, '#1a1208', 'gothicb')), E @ H.move(x, y, .0075))
    node = near.child(f'Shift_{k}', pivot(p, lever_axis(k), q - p), travel=.52)
    L = np.linalg.norm(q - p)
    r = Shell()
    out = np.linalg.inv(node.M)[:3, :3] @ E[:3, 2]        # panel normal in lever axes
    P = Curve([np.zeros(3), out * .020 + (0, .004, 0), out * .026 + (0, .030, 0), (0, L * .45, 0) + out * .008, (0, L, 0)]).points(n=d.pick(17, 9, 5))
    tube(r, P, .0055, 'chrome', d, ends=None)
    lathe(b := Shell(), fillet([(.0085, 0), (.0085, .012), (.006, .016)], [0, .002, 0], d), 'chrome', d)
    r.join(b, frame((0, .0, .0) + out * .004, out, (0, 1, 0)))
    kn = Shell()
    ivory_knob(kn, d)
    r.join(kn, frame((0, L - .058, 0)))
    node.add(r.geo())
    node.child('knob', H.move(0, L - .02, 0))


def throttles(near, d):
    """Chrome plate "MIN GAS MAX" on the port side wall with two slots and two short levers."""
    c = np.array([A.wall_x(1.281, -1.186) * -1 + .001, 1.281, -1.186])
    M = np.array(frame(c, (1, .076, 0), (0, .105, -1)))        # +Y of the plate runs forward
    s = Shell()
    w, h = .100, .172
    slots = [fillet([(x - .0050, -.066), (x + .0050, -.066), (x + .0050, .066), (x - .0050, .066)], .0048, d, True) for x in (-.031, .031)]
    plate(s, box_outline(w, h, .008, d), .0035, 'chrome', .0012, d, holes=slots)
    for q in slots:
        from kf.soft.shell import cap
        cap(s, [q], .0004, 'void', occ=.1)
    if not d.far:
        from kf.soft.hardware import screw
        for x in (-.043, .043):
            for y in (-.078, 0, .078):
                s.join(screw.shell(.0075, 'flat', detail=d), frame((x, y, .0035)))
        plate(s, box_outline(.026, .104, .0125, d), .0052, 'ivory', .0012, d)
    near.add(s.geo(), M)
    if d.near:
        def gas(c_):
            k = '#16130f'
            c_.text('GAS', 0, 0, 11, k, 'gothicb', skew=.25)
            c_.text('MIN', -33, 0, 6, k, 'gothicb', skew=.25), c_.text('MAX', 32, 0, 6, k, 'gothicb', skew=.25)
            c_.line([(43, 0), (49, 0)], 1.1, k), c_.shape([np.array([(49, 2), (52, 0), (49, -2)])], k)
        near.add(SW.printed('gas', .104, .024, gas), M @ H.move(z=.0055) @ H.rot('z', 90))
    for k, (p, q) in THROTTLE.items():
        p, q = np.array(p, float), np.array(q, float)
        node = near.child(f'Throttle_{k}', pivot(p, (0, -1, 0), q - p), travel=.62)
        L = np.linalg.norm((q - p) * (1, 0, 1))
        r = Shell()
        t = np.linspace(.35, 1, 5)[:, None]
        sweep(r, box_outline(.0050, .0135, .0018, d), np.array([0, L - .040, 0]) * t, 'chrome', up=(1, 0, 0))
        kn = Shell()
        ivory_knob(kn, d)
        r.join(kn, frame((0, L - .050, 0)))
        node.add(r.geo())
        node.child('knob', H.move(0, L - .015, 0))


# ---- on the shelf -----------------------------------------------------------------------------------------------------

def compass(near, d):
    x, z = -.628, -1.618
    y = float(shelf_point(x, z))
    M = H.frame((x, y - .001, z), UP, -AFT)
    s = Shell()
    lathe(s, fillet([(.080, -.004), (.080, .003), (.066, .026), (.060, .028)], [0, .003, .004, 0], d), 'ivory', d)
    lathe(s, fillet([(.0610, .026), (.0610, .034), (.0480, .040), (.0450, .038)], [0, .003, .003, 0], d), 'knob_black', d)
    near.add(s.geo(), M)
    r, base = .0445, .038
    dome = [(r * math.cos(t), base + r * math.sin(t)) for t in np.linspace(0, math.pi / 2, d.pick(13, 7, 4))]
    if d.far:
        near.add(H.lathe(dome, 'plastic_gloss_black', 14, smooth=60), M)
        return
    near.add(H.lathe(dome, 'glass_dial', 40, smooth=60), M)
    near.add(H.lathe([(r * .96, base), (0, base)], 'plastic_gloss_black', 32), M)
    # half hood over the dome, as in the photos
    q = Shell()
    a = np.linspace(-1.25, 1.25, 15)
    e = np.linspace(.0, 1.30, 9)
    G = np.stack([np.stack([1.015 * r * np.cos(e) * math.sin(t), 1.015 * r * np.cos(e) * math.cos(t), base + 1.015 * r * np.sin(e)], -1) for t in a])
    q.grid(G, unit(G - (0, 0, base)), G[..., :2], 'knob_black')
    near.add(q.geo(), M)
    c = near.child('compass', M @ H.move(z=base) @ H.rot('x', 90))
    rc = r * .80
    key = H.label('card_riva', lambda: H.gauges._card(rc / MM))
    n = 40
    t = np.linspace(0, 2 * math.pi, n + 1)
    hh = .42 * rc
    P = np.concatenate([np.stack([f * np.sin(t), 0 * t + yy, -f * np.cos(t)], 1) for f, yy in ((rc, .004), (rc * .80, .004 + hh))])
    N = np.concatenate([np.stack([np.sin(t) * .9, 0 * t + .43, -np.cos(t) * .9], 1)] * 2)
    uv = np.stack([np.tile(t / (2 * math.pi), 2), np.repeat([0., 1.], n + 1)], 1)
    card = H.geo.chunk('plastic_dial', P, N, uv, H.geo.grid_faces(2, n + 1), key)
    card.add(H.lathe([(rc * .80, 0), (rc * .30, .004), (0, .004)], 'plastic_gloss_black', 24), H.move(y=.004 + hh) @ H.rot('x', -90))
    c.child('card').add(card)


def mirror(near, d):
    """Rear view mirror on a curved chrome rod, and the frosted fence round its foot."""
    s = Shell()
    foot = np.array([0, float(shelf_point(0, -1.600)), -1.600])
    c = np.array([.004, 1.912, -1.527])
    rod = Curve([foot, foot + (0, .10, .004), foot + (0, .20, .022), c + (0, -.022, -.030), c + (0, .0, -.026)]).points(n=d.pick(17, 9, 5))
    tube(s, rod, .0062, 'chrome', d)
    b = Shell()
    lathe(b, fillet([(.0215, 0), (.0215, .003), (.0100, .0075), (.0066, .020)], [0, .0015, .003, 0], d), 'chrome', d)
    s.join(b, frame(foot - (0, .001, 0), UP, AFT))
    M = np.array(frame(c, unit(np.array([-.30, -.06, 1.])), UP))
    out = box_outline(.211, .060, .022, d)
    q = Shell()
    plate(q, out, .014, 'chrome', .006, d)
    plate(q, box_outline(.211, .060, .022, d), .004, 'chrome', .0015, d, z=.014, holes=[box_outline(.200, .049, .017, d)])
    s.join(q, M @ np.diag([1, 1, -1, 1.]) @ np.array(H.move(z=-.006)))
    # the plate was built away from the driver: close the front with the glass
    near.add(s.geo())
    m = near.child('mirror_1', M @ H.move(z=.0085))
    g = H.sheet(H.rect(.203, .052, .018, 6), 'glass_mirror', 0., 0.)
    m.add(g)
    rim = Shell()
    path = np.asarray(box_outline(.206, .055, .019, d))[:-1]
    tube(rim, np.column_stack([path[:, :2], np.full(len(path), .0080)]), .0030, 'chrome', d, closed=True, sides=d.pick(8, 5, 4))
    near.add(rim.geo(), M)
    fence(near, d)


def fence(near, d):
    """Low frosted acrylic fence, a half circle in front of the mirror foot, held by four chrome clips."""
    a = np.linspace(math.radians(8), math.radians(172), d.pick(41, 17, 9))
    r, zc = .245, -1.888
    x, z = r * np.cos(a), zc + r * np.sin(a)
    y = shelf_point(x, z) + .006
    P = np.stack([np.column_stack([x, y, z]), np.column_stack([x, y + .058, z])])
    N = np.stack([np.column_stack([np.cos(a), 0 * a, np.sin(a)])] * 2)
    uv = np.stack(np.meshgrid([0, .058], a * r, indexing='ij'), -1)
    g = Shell()
    for w in (.0018, -.0018):
        g.grid(P + N * w, N * np.sign(w), uv, 'acrylic')
    top = np.stack([P[1] + N[1] * .0018, P[1] - N[1] * .0018])
    g.grid(top, np.broadcast_to(UP, top.shape), np.stack(np.meshgrid([0, .004], a * r, indexing='ij'), -1), 'acrylic')
    near.add(g.geo())
    if d.far:
        return
    s = Shell()
    for t in np.radians((24, 68, 112, 156)):
        p = np.array([(r + .004) * math.cos(t), 0, zc + (r + .004) * math.sin(t)])
        p[1] = float(shelf_point(p[0], p[2]))
        q = Shell()
        lathe(q, fillet([(.0085, 0), (.0085, .002), (.0045, .004), (.0045, .030), (.0030, .032), (0, .032)], [0, .001, .001, .001, .0005, 0], 'mid'), 'chrome', 'mid')
        s.join(q, frame(p, UP, AFT))
    near.add(s.geo())


# ---- assembly -----------------------------------------------------------------------------------------------------------

def cockpit(name, level):
    d = detail_of(level)
    top = H.Node(name)
    with H.geo.detail({'near': 1., 'mid': .6, 'far': .3}[level]):
        panel, glass, liner, seats = (top.child(n) for n in ('dash', 'glass', 'liner', 'seats'))
        dash(panel, d)
        for (kind, side), (u, v, D) in A.GAUGES.items():
            if not d.far or kind != 'hours':
                instrument(top, kind, side, at_dash(u, v, .0004), D, d)
        switches(top, d)
        wheel(top, d)
        for k in 'PS':
            gear(top, k, d)
        throttles(top, d)
        compass(top, d)
        mirror(top, d)
        panes, frame_ = helm_screen.windscreen(level)
        glass.add(panes.geo())
        liner.add(frame_.geo())
        if not d.far:
            helm_screen.wipers(top, d)
        liner.add(helm_seats.liner(level).geo())
        seats.add(helm_seats.upholstery(level).geo())
        for w, h, mid, M in helm_seats.CANES:
            seats.add(SW.printed(f'cane_{round(w * 100)}', w - .05, h - .05, helm_seats.cane_label(w / MM, h / MM), clear=False, ppm=2.2),
                      np.array(M) @ H.move(0, mid, .004))
        for x, foot in ((-.74, 'foot_L'), (-.50, 'foot_R')):
            if level == 'near':
                top.child(foot, H.frame((x, .76, -1.44), unit(np.array([0, .55, .83])), (0, .83, -.55)))
    return top


def forget_materials():
    """The kit made plain materials for the finishes; the helm library builds its own under the same names."""
    for m in [m for m in bpy.data.materials if m.users == 0]:
        bpy.data.materials.remove(m)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--shots')
    ap.add_argument('--views', default='helm')
    ap.add_argument('--samples', type=int, default=64)
    ap.add_argument('--scale', type=float, default=1.)
    ap.add_argument('--level', default='near')
    ap.add_argument('--no-glb', action='store_true')
    a = ap.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
    hz.scene.reset()
    A.register()
    H.mats.use('plastic_amber', '#d08a1c', .25)
    STATION['opening'] = opening()
    ST.save('aquarama', STATION)
    problems = ST.check(STATION)
    with hz.timer('parts'):
        roots = [cockpit('near', 'near'), cockpit('far', 'far')] if not a.no_glb else [cockpit(a.level, a.level)]
    for r in roots:
        by = {}
        for n in r.walk():
            for c in n.geo.chunks:
                by[n.name.split('_')[0]] = by.get(n.name.split('_')[0], 0) + len(c.F)
        hz.log(f'{r.name}: {r.tris()} triangles ' + ', '.join(f'{k} {v}' for k, v in sorted(by.items(), key=lambda x: -x[1])))
    hz.log('triangles ' + ', '.join(f'{k} {v}' for k, v in helm_seats.COUNT.items()))
    H.share(roots)
    hz.log(f'materials: {sorted({c.mat for r in roots for n in r.walk() for c in n.geo.chunks})}')
    forget_materials()
    tops = H.scene(roots)
    if a.shots:
        import helm_view
        for t in tops[1:]:
            hz.scene.hide(t) if hasattr(hz.scene, 'hide') else None
        helm_view.shots(a.shots, a.views.split(','), a.samples, a.scale, STATION)
    if not a.no_glb:
        H.build(roots, OUT, objects=tops)
    hz.result(station=problems, triangles=[r.tris() for r in roots])


if __name__ == '__main__':
    main()
