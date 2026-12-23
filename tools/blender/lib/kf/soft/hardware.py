"""Deck hardware in real dimensions. Every function returns one mesh object with its origin on the mounting surface,
+Z out of the surface and +Y to the bow; `name.shell(...)` gives the raw Shell for joining. See base.part."""
import math

import numpy as np
from mathutils import Matrix

from .base import frame, part
from .shell import (Curve, Shell, ball, box_outline, cap, circle_outline, ellipse_outline, fillet, lathe, loft, plate,
                    smooth_outline, sweep, tube, turned, unit)

tau = 2 * math.pi


def move(x=0, y=0, z=0):
    return Matrix.Translation((x, y, z))


def turn(angle, axis='Z'):
    return Matrix.Rotation(angle, 4, axis)


def stadium(length, width, detail):
    """Slot outline along Y with round ends."""
    return box_outline(width, length, width / 2 - 1e-5, detail)


def fan(shell, ring, normal, mat, occ=1.):
    """Flat face from a closed ring of points to their middle."""
    q = np.asarray(ring)[:-1]
    P = np.concatenate([q, [q.mean(0)]])
    n = len(q)
    return shell.add(P, np.tile(normal, (n + 1, 1)), P[:, :2], [(i, (i + 1) % n, n) for i in range(n)], mat, occ)


def bar(shell, length, width, height, mat, d, edge=.002, z=0., arch=0., ramp=.35, axis='Y', taper=1.):
    """Soft edged bar lying on z along Y (or X). `arch` lifts the middle, `ramp` is the slope of its ends."""
    t = np.linspace(-1, 1, d.pick(14, 8, 5))
    t = np.sign(t) * (1 - (1 - np.abs(t)) ** 1.4)          # closer rings near the ends
    sec = box_outline(1, 1, edge / min(width, height), d)
    slope = max(2 * ramp * height / length, 1e-6)
    rings = []
    for k in t:
        end = float(np.clip(1 - (abs(k) - (1 - slope)) / slope, 0, 1))
        h = height * (.35 + .65 * math.sin(end * math.pi / 2)) + arch * (1 - k * k)
        w = width * (1 - (1 - taper) * k * k)
        rings.append(np.column_stack([sec[:, 0] * w, np.full(len(sec), k * length / 2), z + (sec[:, 1] + .5) * h]))
    s = Shell()
    loft(s, rings, mat, flip=True)
    for ring, sign in ((rings[0], -1), (rings[-1], 1)):
        fan(s, ring, (0, sign, 0), mat)
    shell.join(s, turn(-math.pi / 2) if axis == 'X' else None)
    return shell


# ---- screws ---------------------------------------------------------------------------------------------

def _screw(s, d, size=.012, head='pan', mat='steel'):
    r = size / 2
    n = d.pick(8, 7, 6)
    if head == 'pan':
        # Two smooth rows and a tip: a dome for 24 triangles.
        rows = np.array([(r, 0, 1, .15, 0), (r * .82, size * .17, .55, .83, r * .4), (0, size * .235, 0, 1, r * 1.3)])
        lathe(s, rows, mat, d, sides=n)
        top = size * .232
    elif head == 'flat':
        rows = np.array([(r, 0, .7, .7, 0), (r * .93, size * .03, 0, 1, r * .1), (0, size * .03, 0, 1, r)])
        lathe(s, rows, mat, d, sides=n + 2)
        top = size * .031
    elif head == 'cup':              # countersunk screw in a finishing cup washer
        lathe(s, fillet([(r, 0), (r * .72, size * .17), (r * .5, size * .10), (0, size * .12)], [0, r * .16, r * .1, 0], 'far'), mat, d,
              sides=d.pick(14, 9, 6))
        top = size * .12
    elif head == 'hex':
        lathe(s, fillet([(r * 1.12, 0), (r * 1.12, size * .06), (0, size * .06)], 0, 'far'), mat, d, sides=d.pick(14, 9, 6))
        plate(s, circle_outline(r * .92, sides=6), size * .34, mat, size * .04, 'far', z=size * .06)
        return
    elif head == 'socket':
        lathe(s, fillet([(r, 0), (r, size * .5), (r * .52, size * .5), (r * .52, size * .25), (0, size * .25)], [0, size * .05, 0, 0, 0], 'far'),
              mat, d, sides=d.pick(12, 8, 6))
        return
    else:
        raise ValueError('screw head is pan, flat, cup, hex or socket')
    if d.near:                       # cross recess
        a, b = size * .24, size * .05
        for x, y in ((a, b), (b, a)):
            P = np.array([(-x, -y, 0), (x, -y, 0), (x, y, 0), (-x, y, 0)]) + (0, 0, top + 6e-5)
            s.add(P, np.tile((0, 0, 1.), (4, 1)), P[:, :2], [(0, 1, 2, 3)], 'slot')


@part
def screw(s, d, size=.012, head='pan', mat='steel'):
    """Screw head: pan, flat, cup (finishing washer), hex or socket. At most 40 triangles for pan and flat."""
    _screw(s, d, size, head, mat)


@part
def screws(s, d, points=((0, 0, 0),), normals=(0, 0, 1), size=.012, head='pan', mat='steel', seed=3):
    """A whole row of screws in one mesh. Every head has its own turn, as real ones do."""
    one = Shell()
    _screw(one, d, size, head, mat)
    rng = np.random.default_rng(seed)
    normals = np.broadcast_to(np.asarray(normals, float), (len(points), 3))
    for p, n in zip(points, normals):
        s.join(one, frame(p, n) @ turn(rng.random() * tau))


def spaced(line, pitch, margin=0.):
    """Points at an even pitch along a 3D line, with a margin at both ends. For screw rows."""
    c = line if isinstance(line, Curve) else Curve(line)
    n = max(1, int(round((c.length - 2 * margin) / pitch)))
    return c.at(margin + (c.length - 2 * margin) * np.arange(n + 1) / n)


# ---- cleats and mooring ---------------------------------------------------------------------------------

@part
def cleat_flush(s, d, length=.18, width=.030, raised=0., mat='steel'):
    """Pull-up bar cleat. `raised` lifts the bar on its two posts (0.045 when in use)."""
    hole = stadium(length + .012, width + .008, d)
    plate(s, stadium(length + .034, width + .024, d), .0022, mat, .0010, d, holes=[hole])
    cap(s, [hole], .0004, 'black_alloy', occ=.35)
    if raised:
        for y in (-.3, .3):
            post = Shell()
            turned(post, [(.0065, 0), (.0065, raised + .002), (0, raised + .002)], [0, .001, 0], mat, d)
            s.join(post, move(0, y * length, 0))
    bar(s, length, width, .0075, mat, d, edge=.0016, z=.0007 + raised, arch=.0028, ramp=1.2, taper=.86)


@part
def cleat_horn(s, d, length=.20, mat='steel'):
    """Two-horn deck cleat with a hollow base."""
    L, h = length / 2, length * .235
    for y in (-1, 1):
        foot = Shell()
        plate(foot, ellipse_outline(length * .075, length * .11, d, 2.6), length * .022, mat, length * .012, d)
        s.join(foot, move(0, y * length * .17, 0))
        leg = Curve([(0, y * length * .185, length * .01), (0, y * length * .165, h * .45), (0, y * length * .15, h * .86)])
        P = leg.points(n=d.pick(7, 4, 3))
        sweep(s, ellipse_outline(length * .038, length * .062, d), P, mat, up=(0, 1, 0), scale=np.linspace(1.15, .92, len(P)))
    t = np.linspace(-1, 1, d.pick(25, 13, 7))
    P = np.column_stack([0 * t, t * L, h * (.86 + .10 * t * t)])
    r = np.sqrt(np.maximum(1 - np.abs(t) ** 2.6, .012)) * (1 - .30 * t * t)
    sweep(s, ellipse_outline(length * .042, length * .034, d), P, mat, scale=r)


@part
def cleat_riva(s, d, length=.125, double=False, mat='chrome'):
    """The Riva cleat: an oval foot from which a blade sweeps aft to a point. double=True is the bow cleat
    with a horn to both sides."""
    a, b = (length * .20, length * .30) if double else (length * .24, length * .33)
    foot = ellipse_outline(a, b, d)
    rings = [np.column_stack([foot[:, :2], 0 * foot[:, 0]])]
    for k in np.linspace(0, 1, d.pick(9, 6, 4)):       # low oval dome that flows into the stem
        shrink = 1 - .74 * k ** .8
        rings.append(np.column_stack([foot[:, :2] * shrink, np.full(len(foot), length * (.02 + .20 * k ** 2.2))]))
    loft(s, rings, mat, flip=True)

    def horn(sign, reach):
        rise = .18 if double else .07
        up = double or sign < 0
        return [(0, sign * reach * length * k, length * (.225 + rise * (k * reach) ** 1.5 * up)) for k in (0, .33, .66, 1)]
    c = Curve(horn(-1, 1.)[::-1] + horn(1, 1. if double else .26)[1:])
    q = np.linspace(0, c.length, d.pick(27, 14, 8))
    P = c.at(q)
    x = q / c.length
    mid = x[np.argmin(np.abs(P[:, 1]))]
    body = np.minimum(np.clip(x / mid, 0, 1), np.clip((1 - x) / (1 - mid), 0, 1))
    r = np.maximum(np.sin(body * math.pi / 2) ** .8, .03)
    sweep(s, ellipse_outline(length * .085, length * .052, d), P, mat, scale=np.column_stack([r, .55 * r + .45 * r ** 2]))


@part
def bow_bits(s, d, height=.13, spread=.12, mat='chrome'):
    """Classic pair of mooring bits with cross pins on one base."""
    plate(s, stadium(spread + .09, .075, d), .008, mat, .004, d)
    r = .017
    p = fillet([(r * 1.35, .008), (r, .020), (r, height * .82), (r * 1.32, height * .88), (r * 1.32, height * .95), (0, height)],
               [.002, .008, .004, .004, .006, 0], d)
    for y in (-1, 1):
        q = Shell()
        lathe(q, p, mat, d)
        tube(q, [(-.045, 0, height * .6), (.045, 0, height * .6)], .006, mat, d)
        s.join(q, move(0, y * spread / 2, 0))


@part
def fairlead(s, d, length=.13, mat='steel'):
    """Open skene chock: two horns that almost close over the line."""
    plate(s, ellipse_outline(length * .13, length * .5, d, 2.6), .006, mat, .003, d)
    for y in (-1, 1):
        c = Curve([(0, y * length * .40, .004), (0, y * length * .36, .022), (0, y * length * .22, .036), (0, y * length * .055, .034)])
        P = c.points(n=d.pick(13, 7, 5))
        sweep(s, circle_outline(.0095, d), P, mat, up=(1, 0, 0), scale=1.15 - .35 * np.linspace(0, 1, len(P)))
        ball(s, P[-1], .0095 * .80, mat, 'mid' if d.near else 'far')


# ---- latches, hinges, fillers ---------------------------------------------------------------------------

@part
def latch_round(s, d, size=.075, mat='steel'):
    """Flush quarter-turn latch with a tri-lobe key recess."""
    r = size / 2
    lathe(s, fillet([(r, 0), (r, .0024), (r * .70, .0030), (r * .60, .0010), (r * .34, .0004), (0, .0004)],
                    [0, .0011, .0012, .003, 0, 0], d), mat, d)
    t = np.linspace(0, tau, d.pick(25, 13, 10))
    k = r * (.24 + .085 * np.cos(3 * t))
    cap(s, [np.column_stack([k * np.cos(t + .5), k * np.sin(t + .5), np.cos(t), np.sin(t), k * t])], .00055, 'slot', occ=.5)
    if not d.far:
        cap(s, [circle_outline(r * .09, sides=8)], .0009, mat)


@part
def hinge_flush(s, d, leaf=(.060, .035), gap=.008, mat='steel'):
    """Two half-round leaves across a panel gap that runs along X."""
    w, h = leaf
    for y in (-1, 1):
        a = np.linspace(0, math.pi, d.pick(13, 8, 6))
        pts = [(-w / 2 * math.cos(t), y * (h * math.sin(t) + gap / 2)) for t in a]
        if y > 0:
            pts = pts[::-1]
        r = [.0015] + [h] * (len(pts) - 2) + [.0015]
        plate(s, fillet(pts, r, 'far', True), .0026, mat, .0009, d)
        if not d.far:
            for x in (-.27, .27):
                s.join(screw.shell(.0072, 'flat', detail=d), move(x * w, y * (gap / 2 + h * .42), .0026))
    tube(s, [(-w * .40, 0, .0008), (w * .40, 0, .0008)], .0032, mat, d, ends='flat')


@part
def hinge_piano(s, d, length=.4, width=.032, mat='steel'):
    """Continuous hinge along Y with a rolled knuckle."""
    for x in (-1, 1):
        plate(s, box_outline(width / 2 - .002, length, .001, d, (x * (width / 4 + .001), 0)), .0014, mat, .0005, d)
    n = max(2, int(length / .03)) if d.near else 1
    for i in range(n):
        y0, y1 = (-.5 + (i + .03) / n) * length, (-.5 + (i + .97) / n) * length
        tube(s, [(0, y0, .0022), (0, y1, .0022)], .0028, mat, d, ends='flat')
    n = max(2, int(length / .06))
    for i in range(0 if d.far else n):
        for x in (-1, 1):
            s.join(screw.shell(.006, 'flat', detail=d), move(x * width * .30, (-.5 + (i + .5) / n) * length, .0014))


@part
def latch_lever(s, d, length=.078, width=.028, mat='chrome'):
    """Recessed floor latch: a plate with a trough and a small swinging handle (Riva sole hatches)."""
    trough = stadium(length * .74, width * .44, d)
    plate(s, box_outline(width, length, .0015, d), .0018, mat, .0007, d, holes=[trough])
    cap(s, [trough], .0003, 'black_alloy', occ=.35)
    tube(s, [(0, -length * .30, .0022), (0, length * .14, .0022)], .0026, mat, d)
    knob = Shell()
    turned(knob, [(.0068, 0), (.0068, .0036), (0, .0042)], [0, .0014, 0], mat, d)
    s.join(knob, move(0, length * .20, 0))


@part
def filler(s, d, size=.085, mat='steel'):
    """Deck filler cap with a low dome, a raised rim and two key slots."""
    r = size / 2
    lathe(s, fillet([(r, 0), (r, .0030), (r * .80, .0042), (r * .77, .0026), (r * .74, .0044), (r * .30, .0066), (0, .0070)],
                    [0, .0016, .0012, .0006, .0014, r * .3, 0], d), mat, d)
    if not d.far:
        for x in (-1, 1):
            cap(s, [box_outline(size * .035, size * .13, size * .016, d, (x * size * .19, 0))], .0068, 'slot', occ=.5)


@part
def vent_round(s, d, size=.050, mat='steel'):
    """Small round vent or drain: polished ring, low dome, dark slots."""
    r = size / 2
    lathe(s, fillet([(r, 0), (r, .0022), (r * .74, .0036), (r * .66, .0018), (0, .0036)], [0, .001, .001, .002, 0], d), mat, d)
    for x in d.pick((-1, 0, 1), (0,), ()):
        cap(s, [box_outline(r * .11, r * math.sqrt(1 - (x * .42) ** 2), r * .05, 'mid', (x * r * .34, 0))], .0036, 'slot', occ=.5)


@part
def vent_turbine(s, d, size=.090, blades=9, mat='alloy'):
    """Round air vent with turbine blades, for dashboards."""
    r = size / 2
    lathe(s, fillet([(r, 0), (r, .010), (r * .80, .012), (r * .76, -.012)], [0, .003, .003, 0], d), mat, d)
    cap(s, [circle_outline(r * .77, d)], -.010, 'slot', occ=.3)
    lathe(s, fillet([(r * .20, -.010), (r * .20, .006), (0, .009)], [0, .002, 0], d), mat, d)
    w = .4 * tau / blades

    def blade(a, b, drop=0.):
        return np.column_stack([a * np.cos(b * w), a * np.sin(b * w), .001 + b * .0055 - drop])
    one = Shell()
    u, v = np.linspace(r * .16, r * .79, d.pick(5, 3, 2)), np.linspace(-1, 1, 3)
    one.surf(blade, u, v, mat)
    one.surf(lambda a, b: blade(a, b, .0008), u, v, mat, flip=True)
    for i in range(blades):
        s.join(one, turn(tau * i / blades))


@part
def louvre(s, d, width=.30, height=.10, slats=6, mat='steel'):
    """Rectangular louvred vent with rounded frame. Slats run along X."""
    hole = box_outline(width - .026, height - .026, .006, d)
    plate(s, box_outline(width, height, .012, d), .004, mat, .0018, d, holes=[hole])
    cap(s, [hole], .0003, 'slot', occ=.3)
    pitch = (height - .028) / slats
    x = (width - .027) / 2
    for i in range(slats):
        y = (i + .5 - slats / 2) * pitch
        sec = np.array([(y - pitch * .42, .0008), (y - pitch * .05, .0052), (y + pitch * .30, .0072)])
        P = np.stack([np.column_stack([np.full(3, k), sec]) for k in (-x, x)])
        N = np.tile(unit(np.array([0, -(sec[2, 1] - sec[0, 1]), sec[2, 0] - sec[0, 0]])), (2, 3, 1))
        s.grid(P, N, P[..., :2], mat)
        s.grid(P - N * .0009, -N, P[..., :2], mat, .4)
        s.grid(np.concatenate([P[:, 2:], P[:, 2:] - N[:, 2:] * .0009], 1), np.tile((0, .8, .6), (2, 2, 1)), P[:, :2, :2], mat)


@part
def vent_clam(s, d, length=.24, width=.16, height=.075, mat='chrome'):
    """Shell shaped scoop. The mouth looks aft (-Y), as on the Riva quarter decks."""
    def scoop(u, v, shrink=0.):
        w = width / 2 * np.sin(np.clip(u, 0, 1) * math.pi / 2) ** .62 * (1 - shrink)
        h = height * np.sin(np.clip(u, 0, 1) * math.pi / 2) ** 1.25 * (1 - shrink)
        a = np.clip(v, 0, 1) * math.pi
        y = length * (.56 - u) - .10 * length * (np.sin(a) - .35) * u ** 3
        return np.column_stack([-w * np.cos(a), y, h * np.sin(a) ** .82])
    u = np.linspace(.004, 1, d.pick(22, 12, 7)) ** 1.5
    v = np.linspace(0, 1, d.pick(17, 9, 6))
    s.surf(scoop, u, v, mat)
    s.surf(lambda a, b: scoop(a, b, .045), u[2:], v, 'slot', flip=True, occ=.3)
    n = d.pick(40, 20, 9)
    tube(s, scoop(np.ones(n), np.linspace(0, 1, n)), .0032, mat, 'mid' if d.near else d, ends=None)
    side = [scoop(u, np.full(len(u), k)) * (1.02, 1, 0) + (0, 0, .001) for k in (0., 1.)]
    tube(s, np.concatenate([side[0][::-1], side[1][1:]]), .0030, mat, 'far', ends=None)


# ---- eyes, bolts, plugs ---------------------------------------------------------------------------------

@part
def u_bolt(s, d, width=.075, rod=.010, height=.045, mat='steel'):
    """Bow eye or tow eye on a backing plate, the loop stands in the Y-Z plane."""
    r = width / 2
    if height <= r:
        raise ValueError('u_bolt: height must be more than half the width')
    plate(s, stadium(width + rod * 3.4, rod * 3.2, d), .004, mat, .0015, d)
    a = np.linspace(0, math.pi, d.pick(15, 9, 7))
    P = [(0, -r, 0)] + [(0, -r * math.cos(t), height - r + r * math.sin(t)) for t in a] + [(0, r, 0)]
    tube(s, P, rod / 2, mat, d, ends=None, up=(1, 0, 0))
    nut = Shell()
    lathe(nut, fillet([(rod * .95, .004), (rod * .8, .0065), (rod * .5, .0065)], [0, .001, 0], d), mat, d)
    for y in (-r, r):
        s.join(nut, move(0, y, 0))


@part
def lifting_eye(s, d, size=.060, mat='steel'):
    """Eye bolt with a collar."""
    r = size * .36
    lathe(s, fillet([(size * .42, 0), (size * .42, .004), (size * .24, .008), (size * .16, .016), (size * .16, .022)],
                    [0, .0015, .003, .004, 0], d), mat, d)
    a = np.linspace(0, tau, d.pick(29, 17, 11))
    tube(s, np.column_stack([0 * a, r * np.sin(a), .020 + r - r * np.cos(a)]), size * .12, mat, d, closed=True, up=(1, 0, 0))


@part
def drain_plug(s, d, size=.035, mat='steel'):
    """Garboard drain plug with a square key."""
    r = size / 2
    lathe(s, fillet([(r, 0), (r, .003), (r * .62, .005), (0, .005)], [0, .0012, .001, 0], d), mat, d)
    plate(s, box_outline(size * .32, size * .32, .001, d), .008, mat, .001, d, z=.005)


@part
def socket_round(s, d, size=.038, mat='chrome'):
    """Ring with a dark hole: staff socket, drain or light well."""
    r = size / 2
    lathe(s, fillet([(r, 0), (r * .93, .0030), (r * .66, .0036), (r * .56, .0004)], [0, .0014, .0016, 0], d), mat, d)
    cap(s, [circle_outline(r * .57, d)], .0005, 'slot', occ=.3)


# ---- lights ---------------------------------------------------------------------------------------------

@part
def nav_side(s, d, color='red', length=.105, height=.034, mat='steel'):
    """Flush LED side light, looks along +Z, long side along Y."""
    lens = box_outline(height * .62, length * .80, height * .28, d)
    plate(s, box_outline(height, length, height * .42, d), .0035, mat, .0016, d, holes=[lens])
    plate(s, lens, .0042, 'lamp', .0014, d, z=.0004, wall=False)
    cap(s, [box_outline(height * .50, length * .72, height * .2, d)], .0012, color + '_light')
    if d.near:
        for y in (-1, 1):
            s.join(screw.shell(.0055, 'flat', detail=d), move(0, y * length * .452, .0035))


@part
def nav_bow(s, d, size=.085, mat='steel'):
    """Two-colour bow light: red to port (-X), green to starboard, chrome cap."""
    r = size / 2
    arc = math.radians(112.5)
    bow = math.pi / 2
    lathe(s, fillet([(r * 1.1, 0), (r * 1.1, .006), (r * .92, .010)], [0, .002, 0], d), mat, d)
    drum = fillet([(r * .84, .010), (r * .84, size * .46)], 0, d)
    lathe(s, drum, 'green_light', d, sweep=arc, start=bow - arc)
    lathe(s, drum, 'red_light', d, sweep=arc, start=bow)
    lathe(s, drum, 'gloss_black', d, sweep=tau - 2 * arc, start=bow + arc)
    lathe(s, fillet([(r * .92, .010), (r * .92, size * .46)], 0, d), 'lamp', d, sweep=2 * arc, start=bow - arc)
    lathe(s, fillet([(r * .96, size * .46), (r * .96, size * .56), (r * .4, size * .72), (0, size * .74)], [0, .003, .012, 0], d), mat, d)


@part
def stern_light(s, d, height=.60, mat='steel'):
    """All-round white light on a pole."""
    h = height
    lathe(s, fillet([(.024, 0), (.024, .006), (.013, .018), (.011, .030)], [0, .002, .005, 0], d), mat, d)
    tube(s, [(0, 0, .02), (0, 0, h)], .0095, mat, d, ends=None)
    lathe(s, fillet([(.0095, h), (.021, h + .004), (.021, h + .010)], [0, .003, 0], d), 'black', d)
    lathe(s, fillet([(.013, h + .010), (.013, h + .036)], 0, d), 'white_light', d)
    lathe(s, fillet([(.0195, h + .010), (.0195, h + .040)], 0, d), 'lamp', d)
    lathe(s, fillet([(.021, h + .038), (.021, h + .044), (.012, h + .052), (0, h + .053)], [0, .002, .005, 0], d), 'black', d)


@part
def nav_riva(s, d, length=.30, height=.36, mat='chrome'):
    """Riva bow light: chrome drop on the deck, ribbed red and green lens in its nose and a raked mast with the
    white lamp. The nose looks to the bow (+Y)."""
    W, H = length * .155, length * .30
    foot = smooth_outline([(0, length * .36), (W * .95, length * .22), (W * 1.02, 0), (W * .62, -length * .30), (0, -length * .62),
                           (-W * .62, -length * .30), (-W * 1.02, 0), (-W * .95, length * .22)], d)
    plate(s, foot, .007, mat, .003, d)

    def tail(u, v):
        w = W * .74 * np.sin(np.clip((1 - u) * 1.02, 0, 1) * math.pi / 2) ** .75
        h = H * (.80 * np.clip(1 - u, 0, 1) ** 1.7 + .06 * (1 - u))
        a = np.clip(v, 0, math.pi)
        return np.column_stack([-w * np.cos(a), length * (.10 - .68 * u), .006 + h * np.sin(a) ** .8])
    s.surf(tail, np.linspace(0, 1, d.pick(26, 15, 9)), np.linspace(0, math.pi, d.pick(17, 11, 7)), mat)
    # Lens drum in front, with fine ribs.
    r = W * .70
    z0, z1 = .014, H * .56
    drum = Shell()
    lathe(drum, fillet([(r * 1.10, 0), (r * 1.10, .010), (r * .98, z0)], [0, .003, 0], d), mat, d)
    ribs = d.pick(9, 0, 0)
    pts = [(r, z0)]
    for i in range(ribs):
        a = z0 + (z1 - z0) * (i + .5) / ribs
        pts += [(r * 1.045, a), (r * .97, a + (z1 - z0) * .5 / ribs)]
    pts.append((r, z1))
    for key, start in (('green_light', 0.), ('red_light', math.pi / 2)):
        lathe(drum, fillet(pts, .0012 if ribs else 0, 'far'), key, d, sweep=math.pi / 2, start=start)
    lathe(drum, fillet([(r, z0), (r, z1)], 0, d), mat, d, sweep=math.pi, start=math.pi)
    lathe(drum, fillet([(r * 1.08, z1 - .001), (r * 1.08, z1 + .006), (r * .80, H * .82), (0, H * .95)], [0, .003, .02, 0], d), mat, d)
    s.join(drum, move(0, length * .13, 0))
    base, top = np.array([0, length * .09, H * .75]), np.array([0, length * -.13, height])
    P = Curve([base, (base + top) / 2 + (0, .004, 0), top]).points(n=d.pick(9, 5, 3))
    sweep(s, ellipse_outline(.0085, .012, d), P, mat, up=(0, 1, 0), scale=np.linspace(1.5, .8, len(P)))
    head = Shell()
    plate(head, box_outline(.030, .034, .008, d), .006, mat, .002, d, bottom=True)
    lathe(head, fillet([(.0125, .006), (.0125, .026)], 0, d), 'white_light', d)
    lathe(head, fillet([(.0140, .006), (.0140, .027)], 0, d), 'lamp', d)
    plate(head, box_outline(.032, .036, .008, d), .010, mat, .004, d, z=.026, bottom=True)
    s.join(head, move(*top))


@part
def searchlight(s, d, size=.165, mat='chrome', stem=.16):
    """Chrome hand searchlight on a swivel stem, as on the port post of the Riva. The lens looks to the bow (+Y),
    a grip hangs under the back of the bowl."""
    r = size / 2
    z = stem + r * .95
    q = Shell()                       # built along local Z = beam direction, then turned to the bow
    t = np.linspace(0, 1, d.pick(17, 10, 7))
    c = Curve(np.column_stack([r * np.sin(t * math.pi / 2) ** .92, -r * 1.12 * np.cos(t * math.pi / 2) ** 1.12 + r * .10]))
    k = np.linspace(0, c.length, len(t))
    p, g = c.at(k), c.tangent(k)
    lathe(q, np.column_stack([p, g[:, 1], -g[:, 0], k]), mat, d)
    lathe(q, fillet([(r, r * .10), (r * 1.055, r * .13), (r * 1.055, r * .24), (r * .97, r * .31), (r * .87, r * .30), (r * .86, r * .24)],
                    [0, .0015, .003, .003, .002, 0], d), mat, d)
    a = np.linspace(0, 1, d.pick(9, 6, 4))
    g = unit(np.column_stack([np.full(len(a), .86), 1.32 * a]))
    lathe(q, np.column_stack([r * .86 * a, r * (-.42 + .66 * a ** 2), -g[:, 1], g[:, 0], a * r]), 'steel', d, occ=.55 + .45 * a)
    ball(q, (0, 0, -r * .20), r * .10, 'white_light', 'mid' if d.near else 'far')
    b = a[::-1]
    lens = np.column_stack([r * .87 * b, r * (.25 + .07 * (1 - b ** 2))])
    g = unit(np.gradient(lens, axis=0))
    lathe(q, np.column_stack([lens, g[:, 1], -g[:, 0], (1 - b) * r]), 'lamp', d)
    s.join(q, move(0, 0, z) @ turn(-math.pi / 2, 'X'))
    ball(s, (0, 0, z - r * 1.04), r * .17, mat, d)
    lathe(s, fillet([(.017, 0), (.017, .006), (.0105, .012), (.0095, stem * .42), (.0150, stem * .46), (.0150, stem * .60), (.0095, stem * .64),
                     (.0085, stem * .95)], [0, .002, .003, .002, .003, .003, .002, 0], d), mat, d)
    P = Curve([(0, -r * .30, z - r * .98), (0, -r * .72, z - r * 1.10), (0, -r * 1.12, z - r * 1.32), (0, -r * 1.42, z - r * 1.66)]).points(n=d.pick(11, 6, 4))
    k = np.linspace(0, 1, len(P))
    sweep(s, ellipse_outline(.0085, .0065, d), P, mat, up=(1, 0, 0), scale=.75 + .75 * np.sin(k * math.pi * .74))
    ball(s, P[-1], .0066, mat, 'mid' if d.near else 'far')


# ---- rails ----------------------------------------------------------------------------------------------

def rail_foot(s, d, radius, mat, bolts=True):
    lathe(s, fillet([(radius * 2.5, 0), (radius * 2.5, .0028), (radius * 1.45, .0060), (radius * 1.12, .014), (radius * 1.02, .020)],
                    [0, .0012, .003, .006, 0], d), mat, d)
    for i in range(3 if bolts and d.near else 0):
        a = tau * i / 3 + .5
        s.join(screw.shell(.0058, 'flat', detail=d), move(radius * 1.95 * math.cos(a), radius * 1.95 * math.sin(a), .0040))


@part
def grab_rail(s, d, length=.40, height=.055, radius=.0125, mat='steel', feet=True):
    """Straight handrail along Y with bent ends on round feet."""
    L, b = length / 2, min(height * .7, .035)
    pts = fillet([(-L, .004), (-L, height), (L, height), (L, .004)], [0, b, b, 0], d)
    tube(s, np.column_stack([0 * pts[:, 0], pts[:, 0], pts[:, 1]]), radius, mat, d, ends=None, up=(1, 0, 0))
    if feet:
        foot = Shell()
        rail_foot(foot, d, radius, mat)
        for y in (-L, L):
            s.join(foot, move(0, y, 0))


@part
def grab_oval(s, d, length=.20, width=.11, radius=.011, mat='chrome'):
    """Oval grab handle on two short posts (MTI side handles). Lies parallel to the surface."""
    a = np.linspace(0, tau, d.pick(45, 25, 15))
    c, q = np.sign(np.cos(a)) * np.abs(np.cos(a)) ** .71, np.sign(np.sin(a)) * np.abs(np.sin(a)) ** .71
    tube(s, np.column_stack([width / 2 * c, length / 2 * q, 0 * a + .034]), radius, mat, d, closed=True)
    foot = Shell()
    rail_foot(foot, d, radius * .8, mat, False)
    tube(foot, [(0, 0, .015), (0, 0, .032)], radius * .8, mat, d, ends=None)
    for y in (-1, 1):
        s.join(foot, move(-width / 2 + .004, y * length * .22, 0))


@part
def rail(s, d, path=((0, -1, .5), (0, 0, .55), (0, 1, .5)), feet=(), radius=.0125, mat='steel', closed=False, smooth=True, normals=None):
    """Bow rail along a 3D path. `feet` is a list of deck points; a stanchion runs from each to the nearest rail point."""
    c = Curve(path, closed) if smooth and len(path) > 2 else None
    P = c.points(step=d.pick(.05, .09, .18)) if c else np.asarray(path, float)
    tube(s, P, radius, mat, d, closed=closed)
    base = Shell()
    rail_foot(base, d, radius * .88, mat)
    for i, foot in enumerate(feet):
        f = np.asarray(foot, float)
        near = P[np.argmin(((P - f) ** 2).sum(1))]
        tube(s, [f, near], radius * .88, mat, d, ends=None)
        s.join(base, frame(f, normals[i] if normals is not None else (0, 0, 1)))
        ball(s, near, radius * 1.18, mat, 'mid' if d.near else 'far')


@part
def ladder(s, d, steps=4, width=.30, drop=.26, mat='steel', folded=False):
    """Telescopic swim ladder. Unfolded it hangs along -Z from its hinge, folded it lies along +Y on the platform."""
    q = Shell()
    for x in (-1, 1):
        for i in range(steps):
            tube(q, [(x * width / 2, 0, -i * drop), (x * width / 2, 0, -(i + 1) * drop)], .0140 - .0016 * i, mat, d, ends='flat')
    for i in range(steps):
        z = -(i + 1) * drop + .012
        tube(q, [(-width / 2, 0, z), (width / 2, 0, z)], .0125, mat, d, ends=None)
        tube(q, [(-width * .40, 0, z), (width * .40, 0, z)], .0165, 'rubber', d, ends='flat')
    s.join(q, move(0, 0, .018) @ turn(math.pi / 2, 'X') if folded else None)
    for x in (-1, 1):
        plate(s, box_outline(.05, .07, .008, d, (x * width / 2, .01)), .006, mat, .002, d)


# ---- hatches --------------------------------------------------------------------------------------------

@part
def hatch(s, d, width=.50, length=.50, radius=.05, pane='smoke', mat='alloy', latches=2):
    """Low deck hatch: extruded frame, gasket, acrylic lid, hinges forward (+Y) and quarter-turn knobs."""
    def box(inset, r):
        return box_outline(width - inset, length - inset, r, d)
    plate(s, box(0, radius), .009, mat, .004, d, holes=[box(.055, radius - .02)])
    plate(s, box(.056, radius - .02), .0055, 'gasket', .001, d, holes=[box(.066, radius - .024)])
    plate(s, box(.068, radius - .026), .010, pane, .002, d)
    for x in (-1, 1):
        q = Shell()
        bar(q, .045, .030, .014, mat, d, edge=.003)
        s.join(q, move(x * width * .28, length / 2 - .012, 0))
    knob = Shell()
    lathe(knob, fillet([(.014, .010), (.014, .014), (0, .015)], [0, .002, 0], d), 'black', d)
    for i in range(latches):
        s.join(knob, move((i - (latches - 1) / 2) * width * .52, -length / 2 + .055, 0))


@part
def porthole_riva(s, d, size=.285, bars=5, mat='chrome'):
    """Round deck light of the Riva: chrome ring, thick glass, five blade bars that run fore and aft."""
    r = size / 2
    lathe(s, fillet([(r, 0), (r, .005), (r * .955, .009), (r * .94, .0085), (r * .925, .016), (r * .80, .018), (r * .775, .004)],
                    [0, .002, .002, .0006, .004, .004, 0], d), mat, d)
    lathe(s, fillet([(r * .79, .010), (0, .010)], 0, d), 'glass', d)
    cap(s, [circle_outline(r * .79, d)], .0006, 'slot', occ=.5)
    sec = fillet([(-.0040, -.012), (.0040, -.012), (.0012, .003), (-.0012, .003)], [0, 0, .0011, .0011], 'mid' if d.near else 'far', True)
    t = np.linspace(-1, 1, d.pick(19, 9, 5))
    for i in range(bars):
        x = (i - (bars - 1) / 2) * size * .173
        L = math.sqrt((r * .905) ** 2 - x * x)
        P = np.column_stack([0 * t + x, t * L, .017 + .008 * np.sqrt(1 - t ** 6)])
        sweep(s, sec, P, mat, scale=np.maximum(np.sqrt(1 - t ** 8), .15))


# ---- horns, staffs, fenders -----------------------------------------------------------------------------

@part
def siren_riva(s, d, length=.30, size=.105, mat='chrome'):
    """Torpedo shaped horn of the Riva foredeck: open mouth to the bow (+Y), slotted neck, pointed tail."""
    r = size / 2
    z = r * 1.55
    y = np.array([-.50, -.43, -.30, -.12, .06, .20, .28, .34, .42, .47, .50])
    k = np.array([.0, .34, .66, .93, 1.0, .97, .90, .84, .84, .80, .70])
    c = Curve(np.column_stack([k * r, y * length]))
    t = np.linspace(0, c.length, d.pick(26, 15, 9))
    p, g = c.at(t), c.tangent(t)
    p[:, 0] = np.maximum(p[:, 0], 0)
    q = Shell()                       # built along local Z, mouth up
    lathe(q, np.column_stack([p, g[:, 1], -g[:, 0], t]), mat, d)
    lathe(q, fillet([(r * .70, .50 * length), (r * .60, .515 * length), (r * .50, .49 * length), (r * .44, .20 * length)], [0, .003, .003, 0], d), mat, d)
    cap(q, [circle_outline(r * .45, d)], .21 * length, 'slot', occ=.3)
    for i in range(8 if d.near else 0):
        a = tau * i / 8
        out = (math.cos(a), math.sin(a), 0)
        for row in (.345, .305):
            slot = Shell()
            plate(slot, box_outline(.018, .0032, .0014, 'far'), .0008, 'slot', .0002, 'far')
            q.join(slot, frame((r * .868 * out[0], r * .868 * out[1], row * length), out, (0, 0, 1)))
    s.join(q, move(0, 0, z) @ turn(-math.pi / 2, 'X'))
    stem = Shell()
    lathe(stem, fillet([(.034, 0), (.034, .004), (.016, .014), (.013, z - r * .8)], [0, .0015, .006, 0], d), mat, d)
    s.join(stem, Matrix.Diagonal((.75, 1.15, 1, 1)))


@part
def horn_trumpet(s, d, length=.40, size=.09, mat='chrome'):
    """Air horn trumpet along +Y on two feet."""
    r = size / 2
    t = np.linspace(0, 1, d.pick(18, 11, 7))
    c = Curve(np.column_stack([.010 + .006 * t + (r - .016) * t ** 7, length * t]))
    k = np.linspace(0, c.length, len(t))
    p, g = c.at(k), c.tangent(k)
    out = np.column_stack([g[:, 1], -g[:, 0]])
    z = r + .012
    q = Shell()
    lathe(q, np.column_stack([p, out, k]), mat, d)
    lathe(q, np.column_stack([p - out * .0012, -out, k])[::-1], mat, d, occ=.5)
    lathe(q, fillet([(0, -.030), (.024, -.030), (.024, 0), (.010, .004)], [0, .004, .004, 0], d), mat, d)
    s.join(q, move(0, -length / 2, z) @ turn(-math.pi / 2, 'X'))
    for y in (-.32, .12):
        foot = Shell()
        bar(foot, .035, .018, z - .008, mat, d, edge=.003, axis='X')
        s.join(foot, move(0, y * length, 0))


@part
def flag_staff(s, d, height=.62, rake=20, flag=None, size=(.42, .28), mat='chrome'):
    """Raked staff in a socket. `flag` is a finish for a softly waving cloth."""
    lathe(s, fillet([(.026, 0), (.026, .005), (.015, .016), (.0125, .050)], [0, .002, .006, 0], d), mat, d)
    a = math.radians(rake)
    ax = np.array([0, -math.sin(a), math.cos(a)])
    top = ax * height
    tube(s, [(0, 0, .01), top], .0080, mat, d, ends=None)
    ball(s, top, .013, mat, d)
    if flag:
        w, h = size

        def cloth(u, v):
            wave = (.035 * np.sin(u / w * 7.5 + v * 5) + .02 * np.sin(u / w * 13 + v * 9)) * u / w
            return top - ax * .02 - np.outer(v, ax) + np.column_stack([wave, -u, -.35 * u * u / w])
        U, V = np.linspace(0, w, d.pick(25, 13, 6)), np.linspace(0, h, d.pick(9, 5, 3))
        s.surf(cloth, U, V, flag)
        s.surf(cloth, U, V, flag, flip=True)


@part
def fender(s, d, length=.55, size=.15, mat='gelcoat'):
    """Hanging inflatable fender along -Z with moulded ends and an eye."""
    r = size / 2
    lathe(s, fillet([(.012, -length), (.030, -length * .98), (r, -length * .84), (r, -length * .16), (.030, -length * .02), (.016, 0), (.016, .020), (0, .022)],
                    [0, .01, r * .8, r * .8, .01, .003, .004, 0], d), mat, d)
    a = np.linspace(0, tau, d.pick(17, 11, 8))
    tube(s, np.column_stack([.016 * np.cos(a), 0 * a, .034 + .016 * np.sin(a)]), .005, mat, d, closed=True, up=(0, 1, 0))


@part
def antenna(s, d, length=1.2, mat='gelcoat'):
    """Whip antenna on a ratchet foot."""
    lathe(s, fillet([(.030, 0), (.030, .006), (.018, .012), (.016, .060), (0, .060)], [0, .002, .004, .003, 0], d), 'steel', d)
    tube(s, [(0, 0, z) for z in np.linspace(.05, length, 4)], .009, mat, d, scale=np.linspace(1.2, .35, 4))


@part
def puck(s, d, size=.09, height=.05, mat='gelcoat'):
    """GPS mushroom."""
    r = size / 2
    lathe(s, fillet([(r * .62, 0), (r * .62, height * .22), (r, height * .30), (r, height * .42)], [0, .003, .005, 0], d), mat, d)
    t = np.linspace(0, math.pi / 2, d.pick(9, 6, 4))         # the cap is a quarter of a soft ellipse
    h = height * .58
    k = unit(np.column_stack([np.cos(t) / r, np.sin(t) / h]))
    lathe(s, np.column_stack([r * np.cos(t), height * .42 + h * np.sin(t), k, r * t]), mat, d)


# ---- mirrors --------------------------------------------------------------------------------------------

@part
def mirror_pod(s, d, length=.22, size=.13, mat='gelcoat', stalk=.10):
    """Teardrop racing mirror on a stalk, glass to the stern (-Y). For the B24 and the F1 boat."""
    r = size / 2
    z = stalk + r * .7
    a = np.linspace(0, tau, d.pick(33, 19, 11))
    c, q = np.sign(np.cos(a)) * np.abs(np.cos(a)) ** .8, np.sign(np.sin(a)) * np.abs(np.sin(a)) ** .8
    rings = []
    for t in np.linspace(0, 1, d.pick(16, 10, 6)):
        k = max(math.sin(t * math.pi / 2) ** .7, .002)
        rings.append(np.column_stack([r * k * c, np.full(len(a), length * (.62 - t)), z + r * .66 * k * q]))
    loft(s, rings, mat)
    edge = rings[-1]
    tube(s, edge, .0035, 'gloss_black', 'mid' if d.near else 'far', closed=True)
    mid = edge[:-1].mean(0)
    fan(s, (edge - mid) * .97 + mid + (0, .001, 0), (0, -1, 0), 'mirror')
    P = Curve([(0, 0, 0), (0, -.006, stalk * .5), (0, 0, stalk + r * .2)]).points(n=d.pick(7, 4, 3))
    sweep(s, ellipse_outline(.010, .020, d), P, 'black', up=(0, 1, 0))
    plate(s, ellipse_outline(.024, .036, d), .005, 'black', .002, d)


@part
def mirror_riva(s, d, width=.235, height=.075, stalk=.33, lean=12, mat='chrome'):
    """Rear view mirror of the Riva: rounded trapezoid head on a bent chrome post with an oval foot on the dash.
    The glass looks aft (-Y)."""
    plate(s, ellipse_outline(.021, .029, d), .006, mat, .003, d)
    a = math.radians(lean)
    top = np.array([0, stalk * math.sin(a), stalk * math.cos(a)])
    P = Curve([(0, 0, .003), (0, .010 + top[1] * .30, stalk * .36), (0, top[1] * .74, stalk * .74), top]).points(n=d.pick(13, 7, 4))
    tube(s, P, .0085, mat, d, up=(1, 0, 0), scale=1.15 - .40 * np.linspace(0, 1, len(P)))
    ball(s, top + (0, -.006, 0), .0125, mat, d)
    w, h = width / 2, height / 2
    head = fillet([(-w * .93, -h), (w * .93, -h), (w, h * .30), (w * .72, h), (-w * .72, h), (-w, h * .30)], [.016, .016, .03, .03, .03, .03], d, True)
    q = Shell()                       # a shallow tray: glass in front, softly crowned back
    plate(q, head, .010, mat, .0035, d)
    cap(q, [np.column_stack([head[:, :2] - head[:, 2:4] * .0052, head[:, 2:]])], .0101, 'mirror')
    rings = [np.column_stack([head[:, :2] * k, np.full(len(head), -.020 * (1 - k ** 3))]) for k in np.linspace(1, .001, d.pick(7, 4, 3))]
    loft(q, rings, mat)
    s.join(q, move(*(top + (0, -.018, .004))) @ turn(math.pi / 2, 'X'))


# ---- pipes and hoses ------------------------------------------------------------------------------------

@part
def exhaust_tip(s, d, size=.13, length=.26, cut=0., wall=.0022, mat='steel', flange=True):
    """Polished exhaust pipe that leaves the surface along +Z. `cut` slants the end in degrees (longer at +Y)."""
    r = size / 2
    n = d.sides(r)
    a = np.linspace(0, tau, n + 1)
    c, q = np.cos(a), np.sin(a)
    end = length + r * math.tan(math.radians(cut)) * q
    out = np.column_stack([c, q, 0 * a])

    def ring(radius, z):
        return np.column_stack([radius * c, radius * q, z + 0 * a])
    uv = np.stack([np.column_stack([a * r, 0 * a]), np.column_stack([a * r, end])])
    s.grid(np.stack([ring(r, 0), ring(r, end - .001)]), np.stack([out, out]), uv, mat)
    lip = np.stack([ring(r, end - .001), ring(r - wall / 2, end + .0003), ring(r - wall, end - .001)])
    s.grid(lip, np.stack([out, np.tile((0, 0, 1.), (n + 1, 1)), -out]), np.zeros((3, n + 1, 2)), mat)
    deep = np.maximum(end - size * 1.1, .004)
    s.grid(np.stack([ring(r - wall, end - .001), ring(r - wall, deep)]), np.stack([-out, -out]), uv, 'exhaust',
           np.stack([np.full(n + 1, .6), np.full(n + 1, .08)]))
    fan(s, ring(r - wall, deep), (0, 0, 1), 'slot', .05)
    if flange:
        lathe(s, fillet([(r * 1.32, 0), (r * 1.32, .004), (r * 1.04, .007), (r, .014)], [0, .0015, .003, 0], d), mat, d)


@part
def hose(s, d, path=((0, 0, 0), (0, 0, .2), (0, .15, .33), (0, .35, .33)), radius=.035, pitch=.0085, mat='rubber'):
    """Corrugated rigging hose along a 3D path."""
    c = Curve(path)
    if d.far:
        tube(s, c.points(step=.07), radius, mat, d, ends=None)
        return
    per = d.pick(3, 2, 2)
    t = np.arange(int(c.length / pitch) * per + 1) / per
    ridge = .5 + .5 * np.cos(tau * t)
    sec = circle_outline(radius, sides=d.pick(16, 10, 8))
    sweep(s, sec, c.at(t * pitch), mat, scale=.925 + .075 * ridge, occ=np.repeat((.35 + .65 * ridge)[:, None], len(sec), 1))


@part
def hose_flange(s, d, size=.130, hose=.070, mat='rubber'):
    """Rubber deck boot that closes round a hose."""
    r, h = size / 2, hose / 2
    lathe(s, fillet([(r, 0), (r, .005), (r * .84, .007), (h * 1.30, .012), (h * 1.16, .032), (h * 1.12, .040), (h * .98, .040)],
                    [0, .002, .002, .008, .006, .002, 0], d), mat, d)
    for i in range(0 if d.far else 6):
        a = tau * i / 6
        s.join(screw.shell(.009, 'pan', detail=d), move(r * .90 * math.cos(a), r * .90 * math.sin(a), .006))


# ---- cockpit fittings -----------------------------------------------------------------------------------

@part
def cup_holder(s, d, size=.090, depth=.055, mat='steel'):
    """Drop-in cup holder with a rolled rim. The well reaches below the surface, so give it a hole or a dark place."""
    r = size / 2
    rows = fillet([(r * 1.14, 0), (r * 1.14, .0022), (r * .98, .0040), (r * .95, -.004), (r * .93, -depth), (0, -depth)],
                  [0, .001, .002, .002, .006, 0], d)
    lathe(s, rows, mat, d, occ=np.clip(1 + rows[:, 1] / depth * .75, .2, 1))
    if not d.far:
        for i in range(4):
            a = tau * i / 4 + .4
            cap(s, [circle_outline(.004, center=(r * .5 * math.cos(a), r * .5 * math.sin(a)), sides=8)], -depth + .0004, 'slot', occ=.4)


@part
def speaker(s, d, size=.195, spokes=6, mat='black_alloy', cone='black'):
    """Marine speaker: ring, split spokes, tweeter bullet and cone."""
    r = size / 2
    lathe(s, fillet([(r, 0), (r, .008), (r * .84, .013), (r * .80, .006)], [0, .003, .004, 0], d), mat, d)
    k = np.linspace(0, 1, d.pick(8, 5, 3))
    p = np.column_stack([r * .82 * (1 - k * .72), .004 - .030 * k ** .7])
    g = unit(np.gradient(p, axis=0))
    lathe(s, np.column_stack([p, g[:, 1], -g[:, 0], k * r]), cone, d, occ=1 - .65 * k)
    lathe(s, fillet([(r * .24, -.026), (r * .22, .004), (r * .16, .013), (0, .016)], [0, .004, .006, 0], d), mat, d)
    for i in range(spokes):
        for off in (-.10, .10) if d.near else (0,):
            a = tau * i / spokes + off
            x = np.array([math.cos(a), math.sin(a), 0]) * r
            tube(s, [x * .20 + (0, 0, .010), x * .82 + (0, 0, .010)], .0030, mat, 'mid' if d.near else 'far', ends=None)
        if d.near:
            a = tau * (i + .5) / spokes
            s.join(screw.shell(.006, 'socket', detail='mid', mat=mat), move(r * .92 * math.cos(a), r * .92 * math.sin(a), .0105))


@part
def speaker_grille(s, d, size=.165, mat='gelcoat'):
    """White speaker with concentric rings."""
    r = size / 2
    lathe(s, fillet([(r, 0), (r, .010), (r * .90, .014)], [0, .004, 0], d), mat, d)
    n = d.pick(8, 5, 2)               # rings as a smooth wave, four rows each
    k = np.arange(n * 4 + 1) / 4
    rows = np.column_stack([r * (.90 - .66 * k / n), .0118 + .0025 * np.cos(tau * k)])
    slope = unit(np.column_stack([-.0025 * tau * np.sin(tau * k), np.full(len(k), r * .66 / n)]))
    lathe(s, np.column_stack([rows, -slope[:, 0], slope[:, 1], k * r * .66 / n]), mat, d, occ=.62 + .38 * np.cos(tau * k))
    lathe(s, fillet([(r * .24, .012), (r * .20, .017), (0, .019)], [0, .003, 0], d), mat, d)


@part
def snap_stud(s, d, size=.016, mat='steel'):
    """Snap stud for carpets and canvas."""
    r = size / 2
    lathe(s, fillet([(r, 0), (r, .0012), (r * .62, .0020), (r * .55, .0050), (r * .30, .0062), (0, .0062)], [0, .0005, .0005, .001, .001, 0],
                    'mid' if d.near else 'far'), mat, d, sides=d.pick(16, 10, 7))
