"""Steering wheels and columns, measured from the photos of the real boats.

    s = wheel(node, at, 'mti', turn=0)      node Steering: rim, spokes, hub, with the empties grip_L and grip_R
    column('mti', length, lean)             fixed part between dash and wheel, standing on the dash
    helm(node, dash, 'mti', length, lean)   both at once: the column on the dash and the wheel on its end
    rim(radius, tube, mat, ...)             leather, suede or wood rim with real stitches, round or along any path
    grips('mti')                            hands for station.json: {'L': {'at', 'along'}, 'R': ...}

Frame of a wheel: the origin lies on the axis in the plane of the rim circle, u to the right, v up, w to the driver.
Steering turns about its w. depth(kind) is the distance from that plane back to the end of the column. Angles on a rim
are degrees counter-clockwise from 3 o'clock as the driver sees them.
"""
import math

import numpy as np

from .geo import (Chunk, Geo, Surf, chunk, circle, fill, frame, grid_faces, lathe, lengths, loop, move, near, outline, patch, rbox, rect,
                  ring_of, rot, segs, sheet, slot, spline, stitches, sweep, tube, unit)
from .mats import use
from .switches import nut, printed, screw

MM = .001

use('fabric_thread_black', '#0d0d0f', .7)
use('fabric_thread_pale', '#c4c5bd', .75)
use('fabric_thread_grey', '#77787a', .7)
use('plastic_cap_black', '#1f2023', .5)
use('plastic_nylon_ivory', '#d9c78f', .32)
use('rubber_soft_black', '#1b1b1e', .6)
use('fabric_tape_yellow', '#e2c21a', .5)
use('fabric_tape_red', '#b3141b', .5)


# ---- rim -------------------------------------------------------------------------------------------------------

class Ring:
    """The closed tube of a rim. radius: to the middle of the tube, or a closed path of points (u, v) counter-clockwise.
    tube: radius of the section, or (radial, axial) half axes. Places on it: arc length s from 3 o'clock, and q, degrees
    round the section from the crown (towards the driver) over the inner side."""

    def __init__(self, radius, tube):
        self.a, self.b = tube if np.ndim(tube) else (tube, tube)
        if np.ndim(radius):
            p = np.asarray(radius, float)
            p = np.roll(p, -int(np.argmin(np.abs(np.arctan2(p[:, 1], p[:, 0])))), 0)
        else:
            t = np.linspace(0, 2 * math.pi, 720, endpoint=False)
            p = np.stack([np.cos(t), np.sin(t)], 1) * radius
        self.p = np.concatenate([p, p[:1]])
        self.s = lengths(self.p)
        d = unit(np.roll(p, -1, 0) - np.roll(p, 1, 0))
        n = np.stack([d[:, 1], -d[:, 0]], 1)
        self.n = np.concatenate([n, n[:1]])
        a = np.unwrap(np.arctan2(self.p[:, 1], self.p[:, 0]))
        self.angle = np.degrees(a - round(a[0] / (2 * math.pi)) * 2 * math.pi)

    @property
    def length(self):
        return self.s[-1]

    def where(self, degrees):
        """Arc length at an angle seen from the hub."""
        turns = np.floor((np.asarray(degrees, float) - self.angle[0]) / 360)
        return np.interp(degrees - 360 * turns, self.angle, self.s) + turns * self.length

    def at(self, s, q, lift=0., shrink=0.):
        """Points and normals. lift: height above the skin, shrink: how much thinner the tube is there."""
        s, q = np.mod(np.asarray(s, float), self.length), np.radians(np.asarray(q, float))
        o = unit(np.stack([np.interp(s, self.s, self.n[:, k]) for k in (0, 1)], -1))
        c = np.stack([np.interp(s, self.s, self.p[:, k]) for k in (0, 1)], -1)
        a, b = self.a - shrink, self.b - shrink
        x, y = -np.sin(q), np.cos(q)                                # towards the outside, towards the driver
        nx, ny = x / a, y / b
        k = np.hypot(nx, ny)
        nx, ny = nx / k, ny / k
        P = np.concatenate([c + o * (x * a + nx * lift)[..., None], (y * b + ny * lift)[..., None]], -1)
        return P, np.concatenate([o * nx[..., None], ny[..., None]], -1)

    def girth(self, q):
        """Length round the section from the crown to q."""
        t = np.radians(np.linspace(0, 360, 721))
        g = lengths(np.stack([self.a * np.sin(t), self.b * np.cos(t)], 1))
        return np.interp(q, np.degrees(t), g)

    def spread(self, q):
        """Degrees round the section per metre of skin at q."""
        return 10 / float(self.girth(q + 5) - self.girth(q - 5))


def _skin(ring, s0, s1, mat, around=14, step=.019, seam=None, tuck=.0009, ends=True):
    """Cover of the tube between two arc lengths. seam: q of the joint, a dark groove. ends: the cover is turned in."""
    n = segs(math.ceil((s1 - s0) / step), 1 if s1 - s0 < .08 else 5)
    s, dip = np.linspace(s0, s1, n + 1), np.zeros(n + 1)
    if ends and near():
        s = np.concatenate([[s0], np.linspace(s0 + .0012, s1 - .0012, n + 1), [s1]])
        dip = np.concatenate([[tuck], np.zeros(n + 1), [tuck]])
    q = np.linspace(0, 360, segs(around, 6) + 1)
    groove, dark = 0 * q, 1 + 0 * q
    if seam is not None and near():
        w = .0007 * ring.spread(seam)                               # half width of the joint
        q = np.unique(np.concatenate([q[np.abs(q - seam) > 2.2 * w], [seam - w, seam, seam + w]]))
        groove, dark = np.where(np.abs(q - seam) < .1, .0006, 0.), np.where(np.abs(q - seam) < .1, .25, 1.)
    S, Q = np.meshgrid(s, q, indexing='ij')
    P, N = ring.at(S, Q, shrink=dip[:, None] + groove[None])
    uv = np.stack([np.broadcast_to(ring.girth(q), S.shape), S], -1)
    C = None
    if groove.any():
        C = np.stack([np.broadcast_to(dark, S.shape)] * 4, -1)
    return chunk(mat, P, N, uv, grid_faces(len(s), len(q)), C=C)


def _threads(ring, s, q, mat, width=.0011, height=.0008, over=0.):
    """Threads on the skin. s, q: (threads, stations) places along every thread. over: extra height in the middle, where
    it crosses another thread. The ends go down into the leather."""
    m, k = s.shape
    x = np.linspace(-1, 1, k)
    lift = np.where(np.abs(x) > .99, .0001, height + over)
    P, U = ring.at(s, q, lift=np.broadcast_to(lift, s.shape))
    r = unit(np.cross(np.gradient(P, axis=1), U))
    slim = (1 - .35 * np.abs(x) ** 3)[None, :, None] * width / 2
    V = np.stack([P - r * slim - U * height * .75, P, P + r * slim - U * height * .75], 2)
    N = np.stack([unit(U * .55 - r), U, unit(U * .55 + r)], 2)
    F = (grid_faces(k, 3)[None] + (np.arange(m) * k * 3)[:, None, None]).reshape(-1, 3)
    return chunk(mat, V, N, np.zeros((m * k * 3, 2)), F)


def stitch(ring, s0, s1, kind='cross', q=90., mat='fabric_thread_black', pitch=.0082, width=.0085, thick=.0011, clear=.004):
    """The sewn seam of a wrapped rim between two arc lengths. kind: 'cross' (an X over the joint), 'zigzag' (one
    thread from edge to edge), 'straight' (short stitches along the joint), 'twin' (two rows beside it)."""
    if not near():
        return Geo()
    n = max(1, int((s1 - s0 - 2 * clear) / pitch))
    m = (s0 + s1) / 2 + (np.arange(n) - (n - 1) / 2) * pitch                # middles of the stitches
    half = width / 2 * ring.spread(q)
    g = Geo()
    if kind in ('cross', 'zigzag'):
        for sign, over, t in ((1, 0., np.array([-1, 0, 1])), (-1, .0006, np.array([-1, 0, 1])))[:2 if kind == 'cross' else 1]:
            run = pitch * (.47 if kind == 'cross' else .5)
            g.add(_threads(ring, m[:, None] + sign * t * run, q + np.broadcast_to(t, (n, len(t))) * half, mat, thick, over=over))
    else:
        t = np.linspace(-1, 1, 3)
        for side in ((0,) if kind == 'straight' else (-1, 1)):
            g.add(_threads(ring, m[:, None] + t * pitch * .36, q + np.full((n, 3), side * half), mat, thick))
    return g


def rim(radius=.175, tube=.016, mat='leather_hide_black', gaps=(), seam='cross', thread='fabric_thread_black', seam_q=90., around=14,
        step=.019, **sewing):
    """A wrapped rim. radius: number or closed path (u, v). tube: radius or (radial, axial) half axes. gaps: (angle, half
    width in metres) where spokes interrupt the cover. seam: None or a kind of stitch(), whose arguments pass through."""
    r = Ring(radius, tube)
    if not gaps:
        g = _skin(r, 0, r.length, mat, around, step, seam and seam_q, ends=False)
        return g.add(stitch(r, 0, r.length, seam, seam_q, thread, **{'clear': 0., **sewing})) if seam else g
    cut = sorted((float(r.where(a % 360)), w) for a, w in gaps)
    g = Geo()
    for i, (s, w) in enumerate(cut):
        t, v = cut[(i + 1) % len(cut)]
        a, b = s + w, t - v + (r.length if i == len(cut) - 1 else 0)
        g.add(_skin(r, a, b, mat, around, step, seam and seam_q))
        if seam:
            g.add(stitch(r, a, b, seam, seam_q, thread, **sewing))
    return g


# ---- metal -----------------------------------------------------------------------------------------------------

def billet(shape, thick, mat, face=None, cut=.0008, holes=(), hidden=0):
    """Plate milled from the solid, standing on both sides of w = 0: flat faces (material `face`), square walls, every edge
    broken by a flat chamfer of width `cut`. shape, holes: outlines or lists of corners (x, y[, radius]).
    hidden: the side (-1, 1) where the edges of the holes stay sharp, because nobody looks there."""
    g, rims = Geo(), []
    h = thick / 2
    for i, o in enumerate([shape, *holes]):
        p, n = loop(o)
        n = n if i == 0 else -n
        m, c = len(p), np.r_[0:len(p), 0]
        s = lengths(np.concatenate([p, p[:1]]))
        N3 = np.concatenate([n, np.zeros((m, 1))], 1)

        def row(inset, z):
            return np.concatenate([p - n * inset, np.full((m, 1), z)], 1)[c]
        soft = [k for k in (-1, 1) if near() and cut and not (i and k == hidden)]
        rows = [(row(0, -h + cut * (-1 in soft)), row(0, h - cut * (1 in soft)), N3)]
        rows += [(row(0, k * (h - cut)), row(cut, k * h), unit(N3 + (0, 0, k))) for k in soft]
        for A, B, nn in rows:
            uv = np.stack([np.stack([s, A[:, 2]], 1), np.stack([s, B[:, 2]], 1)])
            g.add(chunk(mat, np.stack([A, B]), np.stack([nn[c]] * 2), uv, grid_faces(2, m + 1)))
        rims.append([p - n * cut * (k in soft) for k in (-1, 1)])
    for j, k in enumerate((-1, 1)):
        V, F = fill([r[j] for r in rims])
        P = np.concatenate([V, np.full((len(V), 1), k * h)], 1)
        g.add(chunk(face or mat, P, np.broadcast_to((0, 0, float(k)), P.shape), V, F))
    return g


def arm(angle, side=0.):
    """Places a plate drawn in (r, w) on a spoke: x runs outwards, y to the driver. side: metres to the left, looking out."""
    a = math.radians(angle)
    M = np.eye(4)
    M[:3, 0], M[:3, 1], M[:3, 2] = (math.cos(a), math.sin(a), 0), (0, 0, 1), (math.sin(a), -math.cos(a), 0)
    M[:3, 3] = -math.sin(a) * side, math.cos(a) * side, 0
    return M


def flare(ring, side, radius, w0, w1, mat):
    """Fillet between the side of a spoke, `side` metres off its middle, and a round hub: a wedge drawn in the spoke's
    frame (x outwards, y to the left) and standing from w0 to w1."""
    x = math.sqrt((ring + radius) ** 2 - (side + radius) ** 2)
    a0, a1 = -math.pi / 2, math.atan2(-(side + radius), -x) % (2 * math.pi) - 2 * math.pi
    t = np.linspace(a0, a1, segs(4, 1) + 1)
    p = [(x + radius * math.cos(k), side + radius + radius * math.sin(k)) for k in t]
    inner = ring * .93
    q = [(inner * math.cos(math.asin(side * .8 / inner)), side * .8), (x, side * .8)]
    return billet(outline(q + p, 0., smooth=40), w1 - w0, mat, cut=0.).moved(move(z=(w0 + w1) / 2))


# ---- the wheels ------------------------------------------------------------------------------------------------

WHEELS = {}


def kind(name, radius, tube, depth, held=(180, 0), **more):
    """Register a wheel: radius to the middle of the tube, tube half axes (radial, axial), depth from the plane of the
    rim back to the end of the column, held: angles of the left and the right hand on the rim."""
    def keep(f):
        WHEELS[name] = dict(build=f, radius=radius, tube=tube, depth=depth, held=held, **more)
        return f
    return keep


def depth(name):
    return WHEELS[name]['depth']


def grips(name):
    """Where the hands hold a wheel, in its frame: `at` on the axis of the tube under the middle of the palm, `along` from
    the little finger to the index finger. 9 and 3 o'clock, unless an arm of the wheel is in the way there."""
    w = WHEELS[name]
    if 'grips' in w:
        return w['grips']
    out = {}
    for side, d, up in (('L', w['held'][0], -1), ('R', w['held'][1], 1)):
        c, q = math.cos(math.radians(d)), math.sin(math.radians(d))
        out[side] = dict(at=(w['radius'] * c, w['radius'] * q, 0.), along=(-up * q, up * c, 0.))
    return out


def hands(node, places, palm=(0, 0, 1)):
    """The empties grip_L and grip_R: X towards the thumb, Z towards the outstretched fingers, Y completes the frame.
    palm: direction from the grip back to the driver. Like all empties of the contract they are only in the near set."""
    for side, p in places.items() if near() else ():
        x = unit(p['along'])
        z = -unit(np.asarray(palm, float) - x * (np.asarray(palm, float) @ x))
        M = np.eye(4)
        M[:3, 0], M[:3, 1], M[:3, 2], M[:3, 3] = x, np.cross(z, x), z, p['at']
        node.child(f'grip_{side}', M)


def wheel(node, at, name='mti', turn=0.):
    """Hang a wheel under `node` and return its node Steering. at: the middle of the rim circle, w to the driver.
    turn: degrees counter-clockwise that the spokes stand off their usual rest position; the pivot stays upright."""
    w = WHEELS[name]
    s = node.child('Steering', at)
    more = dict(node=s) if w.get('node') else {}                      # wheels that carry nodes of their own
    s.geo.add(w['build'](w['radius'], w['tube'], **more), rot('z', turn))
    hands(s, grips(name))
    return s


# ---- MTI 340X: 340 mm, oval leather rim, three pairs of milled truss plates, flat black cap ----------------------

MTI = dict(half=.0132, slot=.0031, hub=.0604, front=-.0265, back=-.060)


def _mti_plate(R, a, b):
    """Side view of one plate, (r, w): it closes round the rim, runs in along a kinked front rail and a straight rear rail,
    and is cut out between them. Measured in cat2-042, 046 and 059, within 2 mm."""
    q = np.radians(np.linspace(100, 369, segs(13, 7) + 1))
    round_rim = [(R - (a + .0004) * math.sin(k), (b + .0004) * math.cos(k)) for k in q]
    mm = [(56, -60), (92.5, -58.5, 1.5), (121.4, -2.7, 7.5)]
    front = [(102.5, 6.2, 1.5), (72.5, -25.3, 2.5), (56, -26.5)]
    shape = outline([tuple(np.array(p) * MM) for p in mm] + round_rim + [tuple(np.array(p) * MM) for p in front], 0., 2)
    holes = [[(88., -43.6), (113.5, -7.8, 1.6), (110.8, -4.4, 1.6), (99.4, -6.), (81., -32.4)],
             [(64.5, -44.5), (81.5, -44.), (76., -38.), (64.5, -35.5)]]
    return shape, [outline([tuple(np.array(p) * MM) for p in h], 0., 1) for h in holes] if near() else []


@kind('mti', .156, (.0138, .0192), .060)
def _mti(radius, tube):
    k, spokes = MTI, (0, 120, 240)
    g = rim(radius, tube, 'leather_hide_black', [(a, k['half'] + .0004) for a in spokes], 'cross')
    shape, holes = _mti_plate(radius, *tube)
    thick = k['half'] - k['slot']
    core = Ring(radius, .0105)
    if near():
        plate = billet(shape, thick, 'alloy_polished', 'alloy_machined', .0009, holes, hidden=-1)        # its +w looks to the right of the spoke
        pair = Geo().add(plate, arm(0, -(k['half'] + k['slot']) / 2)).add(plate.moved(np.diag([1., 1, -1, 1])), arm(0, (k['half'] + k['slot']) / 2))
        wedge = flare(k['hub'], k['half'], .014, k['back'] + .0012, k['front'] - .0012, 'alloy_polished')
        pair.add(wedge).add(wedge.moved(np.diag([1., -1, 1, 1])))
    else:
        pair = billet(shape, 2 * k['half'], 'alloy_polished').moved(arm(0))
    for a in spokes:
        g.add(pair, rot('z', a))
        if near():
            s = core.where(a)
            g.add(_skin(core, s - k['slot'] - .001, s + k['slot'] + .001, 'alloy_anodised_black', 12, ends=False))
            t = math.radians(a + 60)                                # grub screws in the ring, half way between the spokes
            hole = lathe([(.0030, 0), (.0030, .0003), (.0024, .0003), (.0022, -.0008)], 'alloy_polished', 10)
            hole.add(lathe([(.0023, .0001), (0, .0001)], 'plastic_black', 10))
            g.add(hole, frame((k['hub'] * math.cos(t), k['hub'] * math.sin(t), -.044), (math.cos(t), math.sin(t), 0), (0, 0, 1)))
    g.add(lathe([(.034, k['back']), (k['hub'], k['back']), (k['hub'], k['front'], .0008), (.0575, k['front'])], 'alloy_polished', 48, pseg=1))
    # cap: turned and black anodised, with a loose disc in a fine groove
    g.add(lathe([(.0581, k['front'] - .003), (.0581, -.0146), (.0588, -.0140, .0004), (.0443, -.0075), (.0440, -.0092)], 'alloy_anodised_black', 48, pseg=1))
    g.add(lathe([(.0434, -.0092), (.0433, -.0078, .0009), (.0405, -.0066, .003), (0, -.0062)], 'plastic_cap_black', 40, pseg=1))
    return g


# ---- shared parts of the simpler wheels --------------------------------------------------------------------------

def _shell(sections, mat, cap=True):
    """Closed skin through sections of equal point count, first to last, with its normals outside. cap: close the end."""
    S = np.asarray(sections, float)
    g = patch(S, mat, wrap_v=True)
    mid = np.repeat(S.mean(1), S.shape[1] + 1, 0)
    if np.einsum('ij,ij->', g.chunks[0].N, g.chunks[0].P - mid) < 0:
        g = patch(S, mat, wrap_v=True, flip=True)
    if cap:
        e, n = S[-1], unit(S[-1].mean(0) - S[-2].mean(0))
        k = len(e)
        F = np.array([(0, i, i + 1) for i in range(1, k - 1)])
        g.add(chunk(mat, e, np.broadcast_to(n, e.shape), e[:, :2], F))
    return g


def root(ring, angle, r1, half, thick, mat, w1=0., flare=.016, seg=12, steps=5):
    """The cover runs from the rim a short way onto a spoke: from the tube down to radius r1, where it is 2 x half wide
    and 2 x thick deep and its middle lies at w1. flare: how much wider it leaves the tube on both sides."""
    r0 = ring.p[0, 0] - ring.a * .2
    t = np.linspace(0, 2 * math.pi, segs(seg, 8), endpoint=False)
    c, s = (np.sign(f(t)) * np.abs(f(t)) ** .8 for f in (np.cos, np.sin))
    out = []
    for x in np.linspace(0, 1, segs(steps, 3) + 1):
        k = (1 - x) ** 2.4
        wide, deep = half + flare * k, thick + (ring.b * .92 - thick) * (1 - x) ** 1.6
        out.append(np.stack([np.full(len(t), r0 + (r1 - r0) * x), wide * c, w1 * _ease(x) + deep * s], 1))
    return _shell(out, mat).moved(rot('z', angle))


def star(arms, half, reach, notch, bend=.010):
    """Outline of a flat spoke plate: arms of width 2 x half that reach to `reach`, with rounded notches at radius `notch`
    between them. Wide gaps get two notches, so that the plate stays round there."""
    a = sorted(x % 360 for x in arms)
    p = []

    def polar(r, d, extra=0.):
        return (r * math.cos(math.radians(d)), r * math.sin(math.radians(d)), extra)
    for i, d in enumerate(a):
        co, si = math.cos(math.radians(d)), math.sin(math.radians(d))
        p += [(reach * co + half * si, reach * si - half * co, .001), (reach * co - half * si, reach * si + half * co, .001)]
        gap = (a[(i + 1) % len(a)] - d) % 360 or 360
        p += [polar(notch, d + gap / 2, bend)] if gap < 135 else [polar(notch, d + gap * f, bend) for f in (.3, .5, .7)]
    return outline(p, 0., 4)


def casting(shape, mat, half, bevel, bend, holes=(), seg=2, step=.03):
    """Plate with rounded edges on both faces, 2 x half thick, whose middle follows w = bend(u)."""
    g = Geo()
    for k, n in ((1, seg), (-1, max(1, seg - 1))):
        side = sheet(shape, mat, half + .0002, bevel, n, holes=holes, step=step if near() else None, surf=Surf(lambda u, v: np.stack([u, v, half + k * bend(u)], 1)))
        g.add(side, np.diag([1., 1, k, 1]))
    return g


def _ease(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def band(ring, angle, width, mat, lift=.0004, around=14):
    """A band of tape round the rim: centre mark or repair."""
    s = float(ring.where(angle % 360))
    fat = Ring(ring.p[:-1], (ring.a + lift, ring.b + lift))
    return _skin(fat, s - width / 2, s + width / 2, mat, around, ends=False)


def bolts(count, radius, w, d=.0085, mat='chrome', start=90.):
    """Button head cap screws on a circle, light enough for a dozen of them."""
    if not near():
        return Geo()
    r = d / 2
    one = lathe([(r, 0), (r * .93, r * .32), (r * .60, r * .55), (0, r * .57)], mat, 12, smooth=60)
    one.add(sheet([(r * .46 * math.cos(math.radians(60 * i)), r * .46 * math.sin(math.radians(60 * i))) for i in range(6)], 'plastic_black', 0., 0.), move(z=r * .60))
    return ring_of(one, count, radius, start).moved(move(z=w))


# ---- Cigarette 42X: 350 mm, chrome twin bars at 12, 8 and 4 under polished sleeves, big chrome bezel -------------

def _one(c):
    """Badge of our own drawing: a red slab numeral over a grey band in a silver oval."""
    w, h = c.w, c.h
    t = np.linspace(0, 2 * math.pi, 64, endpoint=False)
    e = np.stack([np.cos(t) * w / 2, np.sin(t) * h / 2], 1)
    c.fill('#c9ced6')
    c.shape([e, e[::-1] * .93], '#30343c')
    c.shape([e * .93], lambda x, y: np.stack([.62 + .16 * (y / h + .5)] * 3, -1) * (1, 1.02, 1.06))
    for y in (-1, 1):
        c.rect(0, y * h * .13, w * .80, h * .035, '#5b626e')
    c.rect(0, 0, w * .80, h * .20, '#8a919d')
    one = np.array([(-.075, -.40), (.075, -.40), (.075, -.31), (.034, -.29), (.034, .40), (-.020, .40), (-.080, .30), (-.080, .24), (-.034, .26), (-.034, -.29), (-.075, -.31)])
    c.shape([one * (w * 1.05, h) * (1.30, 1.16)], '#1c1e22')
    c.shape([one * (w * 1.05, h) * (1.14, 1.08)], '#c8101c')


@kind('cigarette', .1595, (.0155, .0160), .058)
def _cigarette(radius, tube):
    spokes, ring = (90, 210, 330), Ring(radius, tube)
    g = rim(radius, tube, 'leather_hide_black', [(a, .0325) for a in spokes], 'cross')
    fat = Ring(radius, (tube[0] + .0003, tube[1] + .0003))
    # one bar: it climbs from the hub to a kink and dives under the sleeve
    path = np.array([(.052, -.030), (.066, -.0205), (.1105, .0020), (.1125, .0024), (.1150, .0018), (.148, -.0085), (.158, -.0110)])
    path = path if near() else path[[0, 3, 5]]
    wide = np.interp(path[:, 0], [.06, .112, .148], [1.55, 1.12, 1.])
    bar = outline([(-.010, -.0042, .0022), (.010, -.0042, .0022), (.010, .0042, .0022), (-.010, .0042, .0022)], 0., 2 if near() else 1)
    for a in spokes:
        s = float(ring.where(a))
        for s0, s1 in ((s - .0325, s + .0100), (s + .0104, s + .0325)) if near() else ((s - .0325, s + .0325),):      # two halves with a fine joint
            g.add(_skin(fat, s0, s1, 'chrome', 16, tuck=.0005))
        for k in (-1, 1):
            t = np.interp(path[:, 0], [.06, .112, .148], [.0300, .0245, .0210]) * k
            P = np.stack([path[:, 0], t, path[:, 1]], 1)
            g.add(sweep(bar, P, 'chrome', up=(0, 0, 1), ups=np.broadcast_to((0, 0, 1.), P.shape), size=np.stack([wide, np.ones(len(path))], 1)), rot('z', a))
        for k in (-34, 34) if near() else ():                                                     # cap nuts beside the root of the spoke
            q = math.radians(a + k)
            g.add(screw(.009, 'dome', 'chrome', 8), frame((.0605 * math.cos(q), .0605 * math.sin(q), -.036), (math.cos(q), math.sin(q), 0), (0, 0, 1)))
    if near():
        g.add(lathe([(.030, -.058), (.052, -.056, .003), (.0605, -.047, .004), (.0605, -.030, .002), (.050, -.028)], 'chrome', 36, pseg=1))
    g.add(lathe([(.060, -.028), (.0645, -.027, .0015), (.0652, -.0225, .003), (.0630, -.0130, .012), (.0530, -.0042, .003), (.0500, -.0125)], 'chrome', 48, pseg=1))
    g.add(lathe([(.0502, -.0105), (.0490, -.0098, .001), (0, -.0090)], 'leather_hide_black', 40, pseg=1))
    e = np.linspace(0, 2 * math.pi, segs(32, 14), endpoint=False)
    oval = np.stack([.0345 * np.cos(e), .0195 * np.sin(e)], 1)
    if near():
        g.add(sheet((oval, unit(oval * (1, 3.1))), 'chrome', .0014, .0006, 1), move(z=-.0078))
    return g.add(printed('cig_one', .0672, .0372, _one, False, shape=(oval * .973, unit(oval * (1, 3.1))), ppm=9), move(z=-.0077))


# ---- Windy 39: 400 mm, grey leather with pale cross stitch, U-shaped twin bars at 10, 2 and 6, leather drum ------

@kind('windy', .1845, (.0155, .0170), .064)
def _windy(radius, tube):
    spokes, half = (30, 150, 270), .0320
    g = rim(radius, tube, 'leather_hide_grey', [(a, half + .0003) for a in spokes], 'cross', 'fabric_thread_pale', step=.022, pitch=.0085, width=.0080, thick=.0010)
    fat = Ring(radius, (tube[0] + .0002, tube[1] + .0002))
    # casting: two round bars that run together in the sleeve. The panel bends from the rim back to the drum
    shape = outline([(.056, -.0305), (.150, -.0290, .05), (.166, -.0312, .010), (.178, -.0315), (.178, .0315), (.166, .0312, .010), (.150, .0290, .05), (.056, .0305)], 0., 2)
    hole = outline([(.050, -.0165), (.1655, -.0165, .011), (.1655, .0165, .011), (.050, .0165)], 0., 3)
    arm3 = casting(shape, 'chrome', .0066, .0058, lambda u: -.0200 * (1 - _ease((u - .055) / .115)), [hole], 2, .040)
    for a in spokes:
        g.add(arm3, rot('z', a))
        s = float(fat.where(a))
        g.add(_skin(fat, s - half, s + half, 'chrome', 16, tuck=.0006))
    # drum in two leather shells, chrome ring, padded cap with a faint name
    mat = 'leather_hide_grey'
    if not near():
        return g.add(lathe([(.034, -.064), (.058, -.062), (.0710, -.045), (.0710, -.014), (.0540, .0020), (.0500, .0050), (0, .0050)], mat, 30, smooth=60))
    g.add(lathe([(.034, -.064), (.058, -.062, .006), (.0690, -.048, .008), (.0712, -.0335, .0006), (.0700, -.0329)], mat, 36, pseg=1))
    g.add(lathe([(.0700, -.0325), (.0712, -.0319, .0006), (.0712, -.0150, .010), (.0625, -.0010, .012), (.0540, .0020, .004), (.0522, .0012)], mat, 40, pseg=1))
    g.add(lathe([(.0530, .0010), (.0526, .0038, .0016), (.0480, .0054, .0025), (.0435, .0040, .0014), (.0430, .0020)], 'chrome', 48, pseg=1))
    g.add(lathe([(.0431, .0022), (.0420, .0032, .001), (.025, .0048, .02), (0, .0054)], mat, 32, pseg=1, smooth=60))
    return g.add(printed('windy_name', .050, .020, lambda c: c.text('Windy', 0, 0, 9., '#4b4d4b', 'script', alpha=.4, turn=8), lift=0.), move(z=.0056))


# ---- Sea Ray SPX: 345 mm, black gloss sectors, soft grips over the ends of three slotted satin blades ------------

def _swoosh(c):
    """Embossed mark of our own on the hub: a turning wave."""
    for k, tone in ((-.35, '#85898d'), (.35, '#f0f2f4')):
        for r, x, a0, a1 in ((13., -4., 20, 135), (10., -1.5, 5, 150), (7., 1., -15, 165)):
            c.band(x + k, 1. - k, r - .7, r + .3, a0, a1, tone, .6)
            c.band(-x + k, -1. - k, r - .7, r + .3, a0 + 180, a1 + 180, tone, .6)


@kind('searay', .1585, (.0140, .0160), .052)
def _searay(radius, tube):
    spokes, ring = (30, 150, 270), Ring(radius, tube)
    soft = .0520                                                    # half length of a soft grip
    g = Geo()
    thin = Ring(radius, (tube[0] + .0004, tube[1] + .0004))
    for a in spokes:
        s, e = float(ring.where(a)), float(ring.where(a + 120))
        g.add(_skin(ring, s - soft, s + soft, 'rubber_soft_black', tuck=.0006))
        g.add(_skin(ring, s + soft + .0008, e - soft - .0008, 'plastic_gloss_black', 16, .017, tuck=.0004))
        for q in (s + soft + .0004, e - soft - .0004) if near() else ():
            g.add(_skin(thin, q - .0005, q + .0005, 'alloy_satin', 16, ends=False))
        g.add(root(ring, a, .1325, .0140, .0072, 'rubber_soft_black', -.0010, .021, 14, 6))
    blade = outline([(.030, -.0190), (.134, -.0118), (.134, .0118), (.030, .0190)], 0., 1)
    cut = outline([(.058, -.0021, .0019), (.131, -.0036, .002), (.131, .0036, .002), (.058, .0021, .0019)], 0., 3)
    if near():
        leg = casting(blade, 'alloy_satin', .00215, .0009, lambda u: -.0156 + .0125 * np.clip((u - .036) / .095, 0, 1), [cut], 2, .05)
    else:
        leg = billet(blade, .0043, 'alloy_satin', holes=[cut]).moved(move(z=-.0095))
    for a in spokes:
        g.add(leg, rot('z', a))
    g.add(lathe([(.030, -.052), (.0345, -.0505, .001), (.0350, -.020), (.0425, -.0180, .0012), (.0432, -.0165, .001), (.0436, .0010, .004), (.0405, .0052, .002), (.0382, .0040, .0008), (.0378, .0028)], 'alloy_satin', 44, pseg=1))
    g.add(lathe([(.0376, .0030), (.0372, .0046, .001), (.0280, .0066, .02), (0, .0082)], 'alloy_brushed', 40, pseg=1, smooth=60))
    return g.add(printed('searay_hub', .040, .040, _swoosh), move(z=.0083))


# ---- race wheels with a flat black plate: Apache, Batboat, U-11 --------------------------------------------------

def _race(ring, spokes, leather, dish, reach, half, seam=None, thread='fabric_thread_black', notch=.043, bolt_ring=.0475, plate='alloy_anodised_black', **sewing):
    """Round rim, cover sewn a short way onto the arms of a 4 mm plate that lies `dish` behind the rim, six bolts.
    reach: where the bare plate begins."""
    g = _skin(ring, 0, ring.length, leather, 14, .0165, seam and 90., ends=False)
    if seam:                                                        # no stitches where a spoke leaves the rim
        cut = sorted(float(ring.where(a)) for a in spokes)
        for i, s in enumerate(cut):
            e = cut[(i + 1) % 3] + (ring.length if i == 2 else 0)
            g.add(stitch(ring, s + half + .012, e - half - .012, seam, 90., thread, clear=0., **sewing))
    for a in spokes:
        g.add(root(ring, a, reach, half, .0060, leather, -dish, .015))
        if near():                                                  # sewn end of the cover
            p = np.array([(reach + .004, x, -dish + .0069) for x in (-half * .85, half * .85)]) @ rot('z', a)[:3, :3].T
            g.add(stitches(p, (0, 0, 1), thread, .0058, .0044, .0009, .0005, 0.))
    g.add(billet(star(spokes, half * .93, reach + .012, notch), .0040, plate, cut=.0007), move(z=-dish))
    return g.add(bolts(6, bolt_ring, -dish + .0020, .0095, 'alloy_nickel', 60))


def horn(w, r=.030, slats=5):
    """Round horn button with horizontal slats in a black ring."""
    g = lathe([(r * 1.12, 0), (r * 1.12, .0040, .0014), (r, .0072, .0016), (r * .86, .0068, .0010), (r * .84, .0040)], 'plastic_satin_black', 36, pseg=1)
    g.add(lathe([(r * .85, .0036), (0, .0036)], 'plastic_black_throat', 24))
    for i in range(slats if near() else 0):
        y = (i - (slats - 1) / 2) * r * 1.5 / slats
        g.add(rbox(2 * math.sqrt((r * .83) ** 2 - y * y), r * .85 / slats, .0024, 'plastic_satin_black', .0003, .0007, 1, seg=1), move(0, y, .0038))
    return g.moved(move(z=w))


@kind('apache', .1580, .0170, .060)
def _apache(radius, tube):
    ring = Ring(radius, tube)
    g = _race(ring, (30, 150, 270), 'leather_hide_black', .020, .1130, .0215, 'cross', 'fabric_thread_grey', notch=.0580, pitch=.0066, width=.0092)
    g.add(horn(-.0180, .0285, 6))
    return g.add(lathe([(.028, -.060), (.0290, -.059, .001), (.0340, -.030, .002), (.0400, -.0225)], 'plastic_black', 28, pseg=1, smooth=50))


@kind('batboat', .1390, .0160, .072, held=(145, 35))
def _batboat(radius, tube):
    ring = Ring(radius, tube)
    g = _race(ring, (0, 180, 270), 'leather_hide_black', .034, .0980, .0200, 'straight', 'fabric_thread_grey', notch=.0560, pitch=.0060, width=.0040, thick=.0008)
    g.add(band(ring, 90, .020, 'fabric_tape_red'))
    g.add(lathe([(.0330, -.0320), (.0330, -.0285, .0012), (.0300, -.0265, .0012), (0, -.0255)], 'plastic_cap_black', 36))
    return g.add(quick_release(-.036, .072))


def quick_release(w, back, r=.029):
    """Polished snap collar behind a race wheel, with its grooves and the splined boss. back: end of the column."""
    k = -w
    g = lathe([(.022, -back), (r * .92, -back, .0008), (r * .92, -back + .010), (r * 1.16, -back + .0112, .0010), (r * 1.16, -k - .012, .0010), (r, -k - .0105), (r, -k)], 'alloy_polished', 28, pseg=1)
    if near():
        for i in range(3):
            g.add(lathe([(r * 1.165, -back + .0125 + .0026 * i), (r * 1.19, -back + .0133 + .0026 * i), (r * 1.165, -back + .0141 + .0026 * i)], 'alloy_polished', 28, smooth=10))
    return g


# ---- U-11: 280 mm, suede, plate with arms at 9, 12 and 5, quick release, stopwatch and buttons on the rim ----------

def pushbutton(cap, d=.017, skirt='plastic_satin_black'):
    """Dome button in a flared black skirt, as on race wheels."""
    r = d / 2
    g = lathe([(r * 1.62, 0), (r * 1.52, .0022), (r * 1.22, .0062), (r * 1.04, .0068), (r * 1.0, .0055)], skirt, 16, smooth=50)
    return g.add(lathe([(r * .98, .005), (r * .97, .0078, .0018), (r * .6, .0102, .006), (0, .0110)], cap, 16, pseg=1, smooth=60))


def stopwatch(node, at):
    """Yellow countdown stopwatch, face up on w = 0. Its grey window is the live page screen_stopwatch."""
    if not near():
        node.add(lathe([(.0335, 0), (.0335, .0110), (.0290, .0132), (0, .0128)], 'plastic_yellow_deep', 30), at)
        return
    g = lathe([(.030, 0), (.0335, .0030, .003), (.0335, .0095, .004), (.0290, .0132, .0025), (.0268, .0126)], 'plastic_yellow_deep', 36, pseg=2)
    g.add(lathe([(.0270, .0124), (0, .0124)], 'plastic_satin_black', 32))

    def face(c):
        c.fill('#e39a12')
        c.disc(0, 0, 26.4, '#1b1b1c')
        c.disc(0, 0, 25.6, '#e39a12')
        c.rect(0, 1.2, 41, 22.5, '#17181a', 2.5)
        c.rect(0, 11.2, 30, 1.0, '#8a1f1c')
        c.text('COUNTDOWN', 0, 15.2, 2.0, '#1b1b1c', 'narrowb', track=.05)
        for x, y in ((-12, -14.5), (0, -17.6), (12, -14.5)):
            c.ring(x, y, 3.2, 3.9, '#1b1b1c')
    p = circle(.0266, 40)
    g.add(printed('stopwatch_face', .0534, .0534, face, False, shape=p), move(z=.0126))
    for x, y in ((-.012, -.0145), (0, -.0176), (.012, -.0145)):
        g.add(lathe([(.0031, .0126), (.0030, .0140, .0006), (0, .0142)], 'rubber', 10, pseg=1), move(x, y))
    for a in (62, 90, 118):                                         # crown and side keys
        t = math.radians(a)
        g.add(lathe([(.0036, -.002), (.0036, .0034, .0008), (0, .0038)], 'rubber', 10, pseg=1), frame((.0335 * math.cos(t), .0335 * math.sin(t), .0062), (math.cos(t), math.sin(t), 0), (0, 0, 1)))
    node.add(g, at)
    w, h = .036, .018
    q = node.child('screen_stopwatch', at @ move(0, .0012, .0130), page='stopwatch', px=[256, 128], size=[w, h])
    P = np.array([(-w / 2, -h / 2, 0), (w / 2, -h / 2, 0), (w / 2, h / 2, 0), (-w / 2, h / 2, 0)])
    q.add(chunk('screen', P, np.broadcast_to((0, 0, 1.), P.shape), [(0, 0), (1, 0), (1, 1), (0, 1)], [(0, 1, 2), (0, 2, 3)]))


use('plastic_yellow_deep', '#e39a12', .38)


@kind('u11', .1240, .0160, .064, held=(142, 32), node=True)
def _u11(radius, tube, node=None):
    ring = Ring(radius, tube)
    suede = 'leather_alcantara_black'
    g = _race(ring, (90, 180, 300), suede, .024, .0860, .0180, 'straight', 'fabric_thread_grey', bolt_ring=.0310, notch=.0385, pitch=.0060, width=.0040, thick=.0008)
    g.add(band(ring, 3, .010, 'fabric_tape_yellow')).add(band(ring, 62, .034, suede, .0012))
    g.add(lathe([(.0190, -.0225), (.0190, -.0180, .0010), (.0100, -.0165, .0008), (.0095, -.019), (0, -.019)], 'alloy_anodised_black', 24))
    g.add(quick_release(-.026, .064, .026))
    # stopwatch on a strapped bracket inside the rim, red radio button and blue canard button on the arm at 5 o'clock
    t = math.radians(-24)
    where = move(.0985 * math.cos(t), .0985 * math.sin(t), .0135) @ rot('z', 18) @ rot('x', -4)
    g.add(rbox(.030, .024, .010, 'plastic_black', .004, .002, 2), where @ move(.014, 0, -.0095))
    g.add(band(ring, -24, .026, 'fabric_webbing_black', .0014))
    if node is not None:
        stopwatch(node, where)
    for r, cap in ((.0800, 'plastic_red'), (.0550, 'plastic_blue')) if near() else ():
        q = math.radians(300)
        g.add(rbox(.022, .022, .0100, 'plastic_black', .005, .002, 2), move(r * math.cos(q), r * math.sin(q), -.0225) @ rot('z', 30))
        g.add(pushbutton(cap, .0150), move(r * math.cos(q), r * math.sin(q), -.0128))
    return g


# ---- DAC F1: carbon yoke with suede grips ------------------------------------------------------------------------

YOKE = {'horn': [(46, -8), (52, 16), (61, 40), (77, 57), (98, 64), (119, 58), (134, 43), (140, 33)],
        'grip': [(140, 33), (146, 14), (147.5, -6), (142.5, -29), (130, -48), (111, -61), (93, -66.5)],
        'foot': [(93, -66.5), (72, -67), (52, -60)]}
_DAC_KEYS = [('plastic_yellow', 98, 64), ('plastic_blue', 66, 46), ('plastic_green', 54.5, 21), ('plastic_white', 49, -40), ('plastic_orange', 79, -66.5),
             ('plastic_white', -104, 63), ('plastic_red', -83, 60), ('plastic_black', -55, 22), ('plastic_black', -59, -45), ('plastic_black', -78, -65)]

use('plastic_green', '#17a04a', .35)
use('leather_alcantara_rust', '#8a4236', .92)


def _limb(points, a, b, mat, side=1):
    """Oval bar in the plane of the yoke. a: half width in the plane, b: half depth; one value or (from, to)."""
    P = spline(np.array([(x * side, y, 0.) for x, y in points]) * MM, step=.0100 if near() else .030)
    k = np.linspace(0, 1, len(P))
    size = np.stack([np.interp(k, [0, 1], np.broadcast_to(v, 2)) for v in (a, b)], 1)
    return sweep(circle(1., 14), P, mat, ups=np.broadcast_to((0, 0, 1.), P.shape), size=size)


def _dac_print(c):
    """Lettering of the front: outlined maker's word, menu arrows, names beside the keys."""
    from .draw import glyphs
    ink = '#eceded'
    g = glyphs('DAC', 'bold')
    b = np.concatenate(g)
    for q in g:
        c.line((q - ((b[:, 0].min() + b[:, 0].max()) / 2, .5)) * (17., 17.) + (0, -46), 1.0, ink, closed=True)
    c.text('MENU', -14, -65, 3.4, ink, 'bold')
    for x, k in ((-25.5, -1), (-2.5, 1)):
        c.rect(x, -65, 6., .7, ink)
        c.line([(x + k * 1.2, -63.2), (x + k * 3.2, -65), (x + k * 1.2, -66.8)], .7, ink)
    for t, x, y in (('DASH', 47, -56.6), ('VIEW', 47, -59.5), ('DASH', 78, -49.2), ('MEM', 78, -52.1), ('WSWP', 100, 77.6)):
        c.text(t, x, y, 2.2, ink, 'narrowb')


@kind('dac', .1470, (.0145, .0125), .060, grips={'L': dict(at=(-.1470, .024, 0.), along=(.03, 1., 0.)), 'R': dict(at=(.1470, .024, 0.), along=(-.03, 1., 0.))}, type='yoke')
def _dac(radius, tube):
    a, b = tube
    g = Geo()
    for k in (-1, 1):
        g.add(_limb(YOKE['horn'], (.0175, a + .0010), (.0120, b + .0008), 'carbon', k))
        g.add(_limb(YOKE['grip'], a + .0012, b + .0012, 'leather_alcantara_rust', k))
        g.add(_limb(YOKE['foot'], (a + .0008, .0190), (b + .0006, .0120), 'carbon', k))
    body = [(-50, -86, 14), (50, -86, 14), (67, -64, 12), (66, -14, 10), (55, 9, 13), (-55, 9, 13), (-66, -14, 10), (-67, -64, 12)]
    g.add(sheet(outline([(x * MM, y * MM, r * MM) for x, y, r in body], 0., 4), 'carbon', .0250, .0065, 4, back=True), move(z=.0118))
    g.add(sheet(rect(.082, .074, .007, 4, 0, -.0385), 'carbon', .0011, .0005, 1), move(z=.0129))
    if near():
        for x in (-1, 1):
            for y in (-1, 1):
                g.add(bolts(1, 0, .0129, .0078, 'alloy_nickel'), move(x * .0365, -.0385 + y * .0325))
        g.add(printed('dac_yoke', .230, .176, _dac_print), move(0, 0, .0131))
        for i, (cap, x, y) in enumerate(_DAC_KEYS):
            g.add(pushbutton(cap, .0165), move(x * MM, y * MM, .0117 if abs(y) < 50 and abs(x) < 62 and y < 0 else .0108))
    # the drawing has its origin between the grips; the shaft sits lower, behind the middle of the body
    return g.moved(move(y=.030)).add(quick_release(-.0125, .060, .026))


# ---- columns ---------------------------------------------------------------------------------------------------

COLUMNS = {}


def _axis(length, lean, n=40):
    """Centre line of a column that starts square to the dash and ends turned by `lean` degrees towards the ceiling."""
    t = np.linspace(0, 1, n + 1)
    a = np.radians(lean * t * t * (3 - 2 * t))
    m = (a[1:] + a[:-1]) / 2
    return t, a, np.concatenate([[(0., 0.)], np.cumsum(np.stack([np.sin(m), np.cos(m)], 1), 0) * length / n])


def _bent(g, length, lean, sag=0.):
    """Bend a straight column along that line. sag: degrees that the steps of a soft bellows lean back in the lower half."""
    if not lean and not sag:
        return g
    t, a, c = _axis(length, lean)
    a = a + np.radians(sag) * np.sin(math.pi * np.minimum(1, t / .62)) ** 2
    out = []
    for q in g.chunks:
        k = np.clip(q.P[:, 2] / length, 0, 1)
        A = np.interp(k, t, a)
        co, si = np.cos(A), np.sin(A)
        y = np.interp(k, t, c[:, 0]) + q.P[:, 1] * co
        z = np.interp(k, t, c[:, 1]) - q.P[:, 1] * si + q.P[:, 2] - k * length
        N = np.stack([q.N[:, 0], q.N[:, 1] * co + q.N[:, 2] * si, q.N[:, 2] * co - q.N[:, 1] * si], 1)
        out.append(Chunk(q.mat, np.stack([q.P[:, 0], y, z], 1), N, q.uv, q.F, q.label, q.C))
    return Geo(out)


def column_end(length, lean=0.):
    """Frame of the free end of a column in the frame of its foot. The wheel stands depth(kind) in front of it."""
    return move(0, *_axis(length, lean)[2][-1]) @ rot('x', -lean)


def column(name='mti', length=None, lean=0.):
    """The fixed part between dash and wheel, standing on w = 0 and reaching `length`. lean: degrees that its end is turned
    towards the ceiling; negative when the wheel stands more upright than the dash. length None: as on the real boat."""
    build, usual, outline_far, mat = COLUMNS[name]
    length = length or usual
    if near():
        return build(length, lean)
    return _bent(lathe([(r, h * length) for r, h in outline_far], mat, 34, smooth=60), length, lean)


def helm(node, dash, name='mti', length=None, lean=0., turn=0.):
    """Column on the dash at `dash` (w out of the panel) and the wheel on its end. Returns Steering."""
    length = length or COLUMNS[name][1]
    node.add(column(name, length, lean), dash)
    return wheel(node, dash @ column_end(length, lean) @ move(z=depth(name)), name, turn)


def _dome(p0, p1, r0, r1, mat, seg=32, lip=.0012):
    """One moulded step of a bellows: from radius r0 at height p0 it rises straight, turns in with a round shoulder and
    ends at radius r1 and height p1 with a turned lip."""
    t = np.radians(np.linspace(0, 90, 5))
    c = [(r1 + (r0 - r1) * math.cos(k) ** .9, p0 + (p1 - p0) * math.sin(k)) for k in t]
    return lathe([(r0, p0 - .006), *c[:-1], (r1, p1), (r1 - lip, p1 - lip)], mat, seg, smooth=60)


def _column_mti(length, lean):
    """Tilt column with a moulded three-step bellows, a black adaptor and the tilt paddle below. All heights are shares of
    the real 137 mm."""
    k = length / .137
    mat = 'plastic_satin_black'
    g = lathe([(.0785, 0), (.0785, .0040, .0014), (.0710, .0050), (.0668, .0030)], mat, 32, pseg=1)
    g.add(lathe([(.0672, .000), (.0690, .036 * k)], mat, 32))
    g.add(_dome(.0405 * k, .0640 * k, .0719, .0574, mat, 36))
    g.add(_dome(.0620 * k, .0870 * k, .0562, .0440, mat))
    g.add(lathe([(.0440, .0835 * k), (.0432, .0862 * k), (.0408, .0905 * k), (.0394, .0960 * k), (.0389, .1010 * k), (.0368, .1010 * k), (.0366, .0940 * k)], mat, 24, smooth=50))
    g.add(lathe([(.0350, .090 * k), (.0350, length)], 'alloy_anodised_black', 24))
    g = _bent(g, length, lean, 7.5)
    pad = outline([(-.0155, -.0017, .0015), (.0155, -.0017, .0015), (.0155, .0017, .0015), (-.0155, .0017, .0015)], 0., 1)
    p = spline([(0, -.050, .014), (0, -.066, .0225), (0, -.078, .0285), (0, -.0865, .0325), (0, -.0905, .0375)], 7)
    return g.add(sweep(pad, p, mat, up=(0, 0, 1)))


def _column_cigarette(length, lean):
    """Mirror chrome tube that comes out of a stepped collar with three cap screws."""
    g = lathe([(.0465, 0), (.0465, .0085, .0040), (.0405, .0125, .0030), (.0345, .0135, .0010), (.0345, .0230, .0035), (.0270, .0255, .0020), (.0212, .0262)], 'chrome', 36, pseg=1)
    for i in range(3):
        t = math.radians(30 + 120 * i)
        g.add(screw(.0095, 'dome', 'chrome', 8), frame((.0462 * math.cos(t), .0462 * math.sin(t), .0058), (math.cos(t), math.sin(t), 0), (0, 0, 1)))
    g.add(lathe([(.0212, .020), (.0212, length - .014), (.0290, length - .011, .002), (.0290, length)], 'chrome', 28, pseg=1))
    return _bent(g, length, lean)


def _boot(p0, p1, r0, r1, ribs, deep, mat='rubber', seg=28):
    """Pleated rubber boot from height p0 to p1: round ribs `deep` proud of the valleys, shaded round over few rings."""
    n = 2 * ribs + 1
    x = np.linspace(0, 1, n)
    r = r0 + (r1 - r0) * x - deep * (np.arange(n) % 2 == 0)
    g = lathe(np.stack([r, p0 + (p1 - p0) * x], 1), mat, seg, smooth=179)
    return g


def _column_windy(length, lean):
    """Black rubber boot in three soft steps with the tilt lever below."""
    k, mat = length / .125, 'rubber'
    g = lathe([(.0800, 0), (.0800, .0030, .0015), (.0740, .0045), (.0715, .0040)], mat, 36, pseg=1)
    g.add(_dome(.0200 * k, .0480 * k, .0745, .0600, mat)).add(_dome(.0460 * k, .0780 * k, .0590, .0480, mat, 28)).add(_dome(.0760 * k, .1050 * k, .0470, .0385, mat, 24))
    g.add(lathe([(.0370, .095 * k), (.0370, length)], 'plastic_satin_black', 24))
    g = _bent(g, length, lean, 5.)
    g.add(tube([(.004, -.058, .012), (.010, -.082, .022), (.013, -.094, .030)], .0045, 'plastic_satin_black', 10))
    return g.add(rbox(.022, .026, .010, 'plastic_satin_black', .005, .003, 2, seg=2), move(.014, -.100, .029))


def _column_searay(length, lean):
    """Finely ribbed cone, smooth sleeve, chrome ring on the dash, tilt tab."""
    k = length / .110
    g = lathe([(.0560, 0), (.0560, .0040, .0018), (.0520, .0062, .0016), (.0490, .0045)], 'chrome', 36, pseg=1)
    g.add(_boot(.0040, .0640 * k, .0510, .0415, 9, .0030))
    g.add(lathe([(.0385, .060 * k), (.0365, .0660 * k, .002), (.0345, length)], 'plastic_satin_black', 28, pseg=1))
    g = _bent(g, length, lean, 4.)
    return g.add(rbox(.030, .020, .012, 'plastic_satin_black', .005, .003, 2, seg=2), move(.004, -.060, .014))


def _column_apache(length, lean):
    """Bright two-bolt flange, black anodised collar, and the ring of yellowed nylon that the wheel runs against."""
    ear = outline([(-.018, -.058, .014), (.018, -.058, .014), (.040, -.018, .020), (.040, .018, .020), (.018, .058, .014), (-.018, .058, .014), (-.040, .018, .020), (-.040, -.018, .020)], 0., 4)
    g = sheet(ear, 'alloy_brushed', .0065, .0012, 2).moved(move(z=.0065))
    for y in (-.046, .046):
        g.add(lathe([(.0088, 0), (.0088, .0014, .0004), (.0070, .0014)], 'alloy_nickel', 16, pseg=1), move(0, y, .0065))
        g.add(nut(.0140, .0060, 'alloy_nickel'), move(0, y, .0078) @ rot('z', 17))
    end = length - .0250
    g.add(lathe([(.0350, .0060), (.0350, .0110, .0010), (.0325, .0120, .0010), (.0325, end)], 'alloy_anodised_black', 32, pseg=1))
    g.add(screw(.0065, 'socket', 'alloy_nickel', 10), frame((.0325 * .87, .0325 * .5, end - .010), (.87, .5, 0), (0, 0, 1)))
    g.add(lathe([(.0300, end - .001), (.0372, end, .0050), (.0372, end + .0225, .0085), (.0280, end + .0235)], 'plastic_nylon_ivory', 36, pseg=2))
    return _bent(g.add(lathe([(.0250, end), (.0250, length)], 'alloy_anodised_black', 24)), length, lean)


def _column_race(length, lean, r=.0190):
    """Bare steering tube with a clamped bearing block, as in the race boats."""
    g = lathe([(r, 0), (r, length)], 'alloy_brushed', 24)
    g.add(lathe([(r * 1.75, 0), (r * 1.75, .0120, .0015), (r * 1.30, .0140, .0015), (r * 1.30, .0260, .0012), (r, .0262)], 'alloy_anodised_black', 26, pseg=1))
    g.add(bolts(4, r * 1.52, .0120, .0070, 'alloy_nickel', 45))
    return _bent(g.add(lathe([(r, length - .016), (r * 1.18, length - .0155, .0006), (r * 1.18, length)], 'alloy_polished', 24, pseg=1)), length, lean)


_TUBE_FAR = [(.0330, 0), (.0330, .09), (.0190, .13), (.0190, 1)]
# builder, length on the real boat, and for the far set the silhouette: radius and height as a share of the length
COLUMNS.update(mti=(_column_mti, .137, [(.0785, 0), (.0785, .03), (.0700, .035), (.0719, .30), (.0670, .42), (.0560, .47), (.0540, .58), (.0440, .63), (.0389, .73), (.0350, .74), (.0350, 1)], 'plastic_satin_black'),
               cigarette=(_column_cigarette, .130, [(.0465, 0), (.0465, .08), (.0345, .11), (.0345, .18), (.0212, .20), (.0212, 1)], 'chrome'),
               windy=(_column_windy, .125, [(.0800, 0), (.0745, .06), (.0745, .20), (.0600, .38), (.0580, .50), (.0480, .62), (.0385, .84), (.0370, 1)], 'rubber'),
               searay=(_column_searay, .110, [(.0560, 0), (.0560, .05), (.0500, .06), (.0410, .58), (.0360, .62), (.0345, 1)], 'plastic_satin_black'),
               apache=(_column_apache, .115, [(.0420, 0), (.0420, .06), (.0325, .10), (.0325, .78), (.0370, .82), (.0370, .95), (.0250, 1)], 'alloy_anodised_black'),
               batboat=(_column_race, .150, _TUBE_FAR, 'alloy_brushed'), u11=(_column_race, .150, _TUBE_FAR, 'alloy_brushed'), dac=(_column_race, .140, _TUBE_FAR, 'alloy_brushed'))


# ---- Sea-Doo RXP-X 325 handlebar ----------------------------------------------------------------------------------
# Frame: origin in the middle of the clamp pad, u starboard, v to the bow, w up the steering column (H.at(hub, tilt=65)
# for a column that leans 25 degrees aft). The rider looks down on w. Read from the rider's view and pwc-074, +/- 6 mm.

BAR = np.array([(0, -.016, 0), (.095, -.018, .003), (.170, -.028, .011), (.2535, -.0377, .0162), (.3775, -.0550, .0224)])
GRIP_R = .0165

use('plastic_moulded_black', '#202127', .58)
use('plastic_satin_pod', '#1b1c20', .42)
use('rubber_grip_black', '#1a1a1c', .72)
use('plastic_seadoo_red', '#c4202f', .45)


def hull(points, mat, bevel=.006, seg=3):
    """Faceted moulding: the convex body round some points with rounded edges and flat faces."""
    import bmesh
    import bpy
    from .node import from_object
    bm = bmesh.new()
    vs = [bm.verts.new((x, -z, y)) for x, y, z in np.asarray(points, float)]
    r = bmesh.ops.convex_hull(bm, input=vs)
    bmesh.ops.delete(bm, geom=list({v for v in r['geom_interior'] + r['geom_unused'] if isinstance(v, bmesh.types.BMVert)}), context='VERTS')
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(1.5), verts=bm.verts, edges=bm.edges)
    me = bpy.data.meshes.new('_hull')
    bm.to_mesh(me)
    bm.free()
    me.shade_smooth()
    ob = bpy.data.objects.new('_hull', me)
    bpy.context.scene.collection.objects.link(ob)
    try:
        b = ob.modifiers.new('b', 'BEVEL')
        b.width, b.segments, b.limit_method, b.harden_normals = bevel, seg if near() else 1, 'NONE', True
        g = from_object(ob).painted(mat)
    finally:
        bpy.data.objects.remove(ob)
        bpy.data.meshes.remove(me)
    for c in g.chunks:                                              # metric uv: every triangle seen along its main axis
        flat = np.cross(c.P[c.F[:, 1]] - c.P[c.F[:, 0]], c.P[c.F[:, 2]] - c.P[c.F[:, 0]])
        k = np.abs(flat).argmax(1)
        for axis, pick in enumerate(([1, 2], [0, 2], [0, 1])):
            f = c.F[k == axis].ravel()
            c.uv[f] = c.P[f][:, pick]
    return g


def _along(a, b):
    """Frame at a with u towards b and w as near as possible to the column."""
    x = unit(np.asarray(b, float) - a)
    y = unit(np.cross((0, 0, 1.), x))
    M = np.eye(4)
    M[:3, 0], M[:3, 1], M[:3, 2], M[:3, 3] = x, y, np.cross(x, y), a
    return M


def _grip():
    """Starboard grip in its own frame, u outwards from the pod: bellows, dimpled oval, flared open end."""
    turn, r, mat = rot('y', 90), GRIP_R, 'rubber_grip_black'
    p = []
    for i in range(3):
        p += [(.0178, -.0185 + .006 * i, .0008), (.0222 - .001 * i, -.0170 + .006 * i, .0014), (.0222 - .001 * i, -.0142 + .006 * i, .0014)]
    p += [(.0172, -.0005, .001), (r, .003), (r, .1130, .010), (.0225, .1190, .0022), (.0225, .1250, .0018), (.0140, .1250, .0012), (.0135, .1000), (0, .1000)]
    g = lathe(p, mat, 26, pseg=1).moved(turn)
    a, b, c = .0400, .0175, (.0500, -.0050)                         # oval of the pattern, turned towards the rider
    t = np.linspace(0, 2 * math.pi, segs(36, 14), endpoint=False)
    oval = np.stack([c[0] + a * np.cos(t), c[1] + b * np.sin(t)], 1)
    dots = []
    if near():
        d = .0074
        for i in range(-7, 8):
            for j in range(-3, 4):
                q = np.array([(i + (j % 2) * .5) * d, j * d * .866])
                if (q[0] / (a - .0042)) ** 2 + (q[1] / (b - .0042)) ** 2 < 1:
                    dots.append(circle(.0025, 8, *(q + c)))
    return g.add(_raised(oval, c, (a, b), dots, r, mat)) if near() else g


def _raised(oval, c, ab, dots, r, mat, h=.0009):
    """The pattern: a skin that lies `h` on the grip, with round holes through to it."""
    over = Surf(lambda u, v: np.stack([u, (r + h) * np.sin(v / r), (r + h) * np.cos(v / r)], 1))
    n = unit((oval - c) / (ab[0] ** 2, ab[1] ** 2))
    return sheet((oval, n), mat, h, 0., 0, holes=dots, surf=over, step=.011)


def _finger_lever(side):
    """Curved finger lever in the frame of its pivot: X is the pivot pin (squeezing is a negative turn), and the blade
    runs outwards in front of the grip. side: 1 starboard, -1 port."""
    p = spline(np.array([(0, 0, 0), (.018, .004, .004), (.052, .001, .014), (.095, -.006, .022), (.128, -.011, .025)]) * (side, 1, 1), segs(18, 6))
    k = np.linspace(0, 1, len(p))
    wide = np.interp(k, [0, .15, .5, .92, 1], [1.05, .95, .82, 1.0, .55])
    g = sweep(outline([(-.0085, -.0048, .003), (.0085, -.0048, .003), (.0085, .0048, .003), (-.0085, .0048, .003)], 0., 2), p, 'plastic_moulded_black', up=(0, 1, 0), size=np.stack([wide, np.interp(k, [0, .2, 1], [1.4, 1., .8])], 1))
    g.add(lathe([(.0105, -.010), (.0105, .010, .002), (.0045, .0112, .001), (0, .0112)], 'plastic_moulded_black', 18, pseg=1))
    return g, p[-4] if len(p) > 6 else p[-1]


def _speaker_icon(c, x, y, plus, k='#e9eceb'):
    c.shape([np.array([(-2.6, -.9), (-1.2, -.9), (.6, -2.3), (.6, 2.3), (-1.2, .9), (-2.6, .9)]) + (x, y)], k)
    c.band(x, y, 1.7, 2.3, 50, 130, k)
    c.rect(x + 4.3, y, 2.0, .55, k)
    if plus:
        c.rect(x + 4.3, y, .55, 2.0, k)


def _gauge_icon(c, x, y, k='#e9eceb'):
    c.band(x, y, 2.4, 2.95, -130, 130, k)
    c.line([(x - .2, y - .4), (x + 1.6, y + 1.3)], .6, k)
    for a in (-90, -45, 0, 45, 90):
        c.tick(a, 1.7, 2.2, .35, k, x, y)


def _key(w, h, name, draw, M, mat='rubber', d=.0032):
    """Soft key with a printed sign, on a face."""
    g = rbox(w, h, d, mat, min(w, h) * .38, .0011, 2).moved(M)
    return g.add(printed(name, w * .92, h * .92, draw), M @ move(z=d))


def _pod(side):
    """Switch pod, drawn for starboard: neck round the bar, body with a flat face for the keys, hand guard ahead of it."""
    top, low = .0335, -.0390
    face = np.array([(.166, .016), (.206, .028), (.228, .014), (.2365, -.022), (.232, -.064), (.214, -.088), (.178, -.083), (.160, -.052), (.157, -.012)])
    mid = face.mean(0)
    body = [(*q, top) for q in face] + [(*(mid + (q - mid) * 1.045), .006) for q in face] + [(*(mid + (q - mid) * (.90, .80)), low) for q in face]
    g = hull(body, 'plastic_satin_pod', .0065, 3)
    neck = []
    for x, r, dv, dw in ((.112, .0215, -.0195, .0045), (.135, .0245, -.022, .006), (.182, .034, -.031, .000)):
        for a in range(8):
            t = math.radians(22.5 + 45 * a)
            neck.append((x, dv + r * math.cos(t), dw + r * math.sin(t) * .92))
    g.add(hull(neck, 'plastic_satin_pod', .0045, 2))
    guard = [(.150, .020, .020), (.196, .040, .029), (.230, .034, .024), (.244, .018, .012), (.140, .030, -.012), (.196, .066, .002), (.238, .058, -.004), (.252, .034, -.012),
             (.158, .028, -.044), (.200, .052, -.046), (.236, .042, -.044), (.242, .000, -.036), (.170, -.010, -.046)]
    g.add(hull(guard, 'plastic_moulded_black', .0055, 2))
    # lid seam of the guard and the plug of the loom
    g.add(lathe([(.0125, 0), (.0125, .010, .0012), (.0112, .0115)], 'plastic_moulded_black', 18, pseg=1), frame((.158, -.020, -.030), (-.75, .05, -.66), (0, 1, 0)))
    return g if side > 0 else g.mirrored()


def _keys_starboard():
    """Volume keys, menu rocker in its tray and the cruise key."""
    f = move(z=.0335)
    turn = rot('z', 28)
    g = sheet(rect(.0560, .0300, .0100, 4), 'plastic_satin_black', .0006, .0003, 1).moved(f @ move(.2015, -.0050, .0006) @ rot('z', 58))
    g.add(_key(.0235, .0165, 'pwc_vol_up', lambda c: _speaker_icon(c, -1.2, 0, True), f @ move(.2080, .0050) @ turn))
    g.add(_key(.0235, .0165, 'pwc_vol_down', lambda c: _speaker_icon(c, -1.2, 0, False), f @ move(.1960, -.0145) @ turn))
    g.add(sheet(rect(.0660, .0350, .0100, 4, .1980, -.0530), 'plastic_black', .0008, .0004, 1), f @ move(z=.0008))
    r = f @ move(.1870, -.0520, .0006)
    q = [(-.0100, 0), (.0100, 0), (.0100, .0052, .0022), (0, .0036, .02), (-.0100, .0052, .0022)]
    g.add(sweep(outline(q, 0., 3), [(-.0155, 0, 0), (-.0145, 0, 0), (.0145, 0, 0), (.0155, 0, 0)], 'rubber', up=(0, 0, 1), size=[(.9, .8), (1, 1), (1, 1), (.9, .8)]), r)

    def tray(c):
        for y, k in ((14.2, 1), (-14.2, -1)):
            c.shape([np.array([(-1.5, -k * 1.1), (1.5, -k * 1.1), (0, k * 1.3)]) + (-11, y)], '#e9eceb')
    g.add(printed('pwc_tray', .064, .034, tray), f @ move(.1980, -.0530, .0010))
    return g.add(_key(.0150, .0225, 'pwc_cruise', lambda c: _gauge_icon(c, 0, 0), f @ move(.2205, -.0535, .0006)))


def _keys_port():
    """Red start and stop button over the diamond of four keys."""
    f = move(z=.0335)
    g = lathe([(.0150, 0), (.0150, .0010, .0005), (.0132, .0014, .0004), (.0128, .0002)], 'plastic_black', 28, pseg=1).moved(f @ move(-.2100, -.0020))
    g.add(lathe([(.0124, 0), (.0122, .0038, .0014), (.004, .0036, .01), (0, .0036)], 'plastic_seadoo_red', 28, pseg=2).moved(f @ move(-.2100, -.0020)))

    def start(c):
        c.text('START', 0, 2.6, 2.3, '#7a0f18', 'bold')
        c.rect(0, 0, 15, .45, '#7a0f18')
        c.text('STOP', 0, -2.6, 2.3, '#7a0f18', 'bold')
    g.add(printed('pwc_start', .022, .012, start), f @ move(-.2100, -.0020, .0038))
    M = f @ move(-.2020, -.0480) @ rot('z', 45)
    g.add(sheet(rect(.0440, .0440, .0110, 5), 'rubber', .0030, .0012, 2), M @ move(z=.0030))

    def pad(c):
        k = '#e9eceb'
        for turn, x, y in ((-45, 11.5, 11.5), (135, -11.5, -11.5)):       # up and down, in the turned frame of the pad
            a = math.radians(turn)
            R = np.array([[math.cos(a), math.sin(a)], [-math.sin(a), math.cos(a)]])
            c.line(np.array([(-2.4, -1.2), (0, 1.4), (2.4, -1.2)]) @ R + (x, y), .9, k)
        c.text('VTS', 8.3, 8.3, 2.7, k, 'bold', turn=-45)
        c.text('MODE', -10.6, 10.6, 2.7, k, 'bold', turn=-45)
        c.band(10.6, -10.6, 2.6, 3.2, -175, 85, k)
        c.line([(10.4, -11.0), (11.9, -9.2)], .7, k)
        c.rect(0, 13, .5, 9, '#050506'), c.rect(0, -13, .5, 9, '#050506'), c.rect(13, 0, 9, .5, '#050506'), c.rect(-13, 0, 9, .5, '#050506')
    return g.add(printed('pwc_pad', .042, .042, pad), M @ move(z=.0032))


def _clamp_pad():
    """Two stacked shells over the clamp; the upper one carries the red insert, red strips show between them."""
    shell = [(.050, .032), (.080, .006), (.077, -.036), (.058, -.052), (-.058, -.052), (-.077, -.036), (-.080, .006), (-.050, .032)]
    lower = [(.052, .036), (.083, .004), (.083, -.040), (.056, -.077), (-.056, -.077), (-.083, -.040), (-.083, .004), (-.052, .036)]
    g = hull([(*q, -.0090) for q in lower] + [(*(np.array(q) * (.80, .74) + (0, .002)), -.0560) for q in lower], 'plastic_moulded_black', .0060, 3)
    window = rect(.1100, .0200, .0035, 4, 0, -.0020)
    g.add(sheet(outline([(x, y, .014) for x, y in shell], 0., 6), 'plastic_moulded_black', .0360, .0115, 5, holes=[window]), move(z=.0290))
    if near():
        for x, y, a in ((.0782, -.0130, 86), (.0672, -.0436, 40)):
            for k in (-1, 1):
                g.add(rbox(.0200, .0065, .0060, 'plastic_seadoo_red', .0014, .0010, 1), move(k * x, y, -.0105) @ rot('z', k * a) @ rot('x', 90) @ move(z=-.0030))

    def word(c):
        c.fill('#c4202f')
        for dx, ink in ((.35, '#8c121d'), (-.2, '#dd4450'), (0, '#bb1b29')):
            c.text('SEA-DOO', dx, -dx, 11.0, ink, 'heavy', sx=1.12, fit=101)
    return g.add(printed('pwc_insert', .1096, .0196, word, False, shape=rect(.1096, .0196, .0034)), move(0, -.0020, .0262))


def _column_cover(length):
    """Faceted moulded arm that turns with the bars, from the pad down to the deck."""
    ring = [(1, -.62), (1, .30), (.62, 1), (-.62, 1), (-1, .30), (-1, -.62), (-.55, -1), (.55, -1)]

    def cut(w, x, back, front):
        return [(a * x, b * (front if b > 0 else back), w) for a, b in ring]
    waist = -.045 - (length - .045) * .52
    g = hull(cut(-.045, .044, .040, .036) + cut(waist, .036, .030, .034), 'plastic_moulded_black', .0060, 2)
    return g.add(hull(cut(waist + .002, .0365, .0305, .0345) + cut(-length, .062, .046, .082), 'plastic_moulded_black', .0070, 2))


def _damper(node, at, length):
    """Fixed foot: ribbed base, milled damper block with three screws and the lime knob ahead of the column."""
    M = at @ move(z=-length)
    foot = outline([(-.075, -.060, .02), (.075, -.060, .02), (.092, .060, .02), (.055, .150, .02), (-.055, .150, .02), (-.092, .060, .02)], 0., 4)
    g = sheet(foot, 'plastic_moulded_black', .022, .004, 3).moved(move(z=.004))
    for i in range(5 if near() else 0):                             # pockets between the ribs
        x = -.048 + .024 * i
        g.add(sheet(outline([(x - .009, .118, .002), (x + .009, .118, .002), (x + .009, .138, .002), (x - .009, .138, .002)], 0., 1), 'plastic_black_throat', .0003, 0.), move(z=.0042))
    block = outline([(-.046, .062, .003), (.046, .062, .003), (.046, .098, .004), (.026, .122, .004), (-.026, .122, .004), (-.046, .098, .004)], 0., 2)
    g.add(sheet(block, 'alloy_brushed', .026, .0012, 2), move(z=.031)).add(sheet(block, 'alloy_brushed', .009, .0012, 2), move(z=.0405))
    for x, y in ((-.034, .096), (0, .114), (.034, .096)):
        g.add(screw(.0080, 'button', 'alloy_nickel', 10), move(x, y, .0405))
    k = []
    for i in range(4):
        a = 45 + 90 * i
        for d, r in ((-30, .0215), (-17, .033), (17, .033), (30, .0215)):
            k.append((r * math.cos(math.radians(a + d)), r * math.sin(math.radians(a + d)), .003))
    g.add(sheet(outline(k, 0., 2), 'plastic_lime', .012, .0022, 2), move(0, .066, .0530))
    node.add(g.add(screw(.0085, 'socket', 'alloy_nickel', 10), move(0, .066, .0530)), M)


def handlebar(node, at, length=.28, damper=True):
    """Handlebar of the Sea-Doo RXP-X 325. at: middle of the clamp pad, w up the steering column, v to the bow. Returns
    Steering, which turns the bars, pods, pad, looms and the column cover about the column, with the children Throttle
    (starboard) and Brake (port): finger levers whose local X is their pin, squeezed by a negative turn (extras travel),
    grip_L and grip_R. length: from the pad to the deck. damper: the fixed foot with the steering damper goes to `node`."""
    s = node.child('Steering', at)
    path = spline(np.concatenate([BAR[:0:-1] * (-1, 1, 1), BAR]), 60)
    s.add(tube(path[np.abs(path[:, 0]) < .13][::1 if near() else 4], .0140, 'plastic_gloss_black', 18, caps=None, up=(0, 0, 1)))       # the rest is covered
    M = _along(BAR[3], BAR[4])
    grip = _grip().moved(M)
    s.add(grip).add(grip.mirrored())
    s.add(_pod(1)).add(_pod(-1)).add(_clamp_pad()).add(_column_cover(length))
    if near():
        s.add(_keys_starboard()).add(_keys_port())
    loom = spline([(.152, -.021, -.036), (.128, -.018, -.060), (.096, -.006, -.098), (.066, .004, -.140), (.046, .008, -.185)], segs(16, 6))
    loom = tube(loom, .0108, 'fabric_braid_black', 12, caps=None)
    s.add(loom).add(loom.mirrored())
    for name, k in (('Throttle', 1), ('Brake', -1)):
        P = np.eye(4)                                               # X along the pin, so that squeezing is negative
        P[:3, 0], P[:3, 1], P[:3, 2], P[:3, 3] = (0, 0, k), (0, 1, 0), (-k, 0, 0), (k * .222, .010, -.030)
        lever, tip = _finger_lever(k)
        q = s.child(name, P, travel=.42)
        q.add(lever, np.linalg.inv(P) @ move(*P[:3, 3]))
        if near():
            q.child('knob', np.linalg.inv(P) @ move(*(P[:3, 3] + tip)))
    hands(s, bar_grips(), palm=(0, -.55, .83))
    if damper:
        _damper(node, at, length)
    return s


def bar_grips():
    """Hands for station.json in the frame of the handlebar (u starboard, v to the bow, w up the column)."""
    a, b = BAR[3], BAR[4]
    mid, along = a + (b - a) * .47, unit(a - b)                     # the thumb is at the pod
    f = lambda v, k: tuple(float(round(x, 4)) for x in v * (k, 1, 1))
    return {'L': dict(at=f(mid, -1), along=f(along, -1)), 'R': dict(at=f(mid, 1), along=f(along, 1))}


# ---- foot pedals --------------------------------------------------------------------------------------------------
# Frame of a pedal: the origin is the hinge at the heel, u starboard, v up along the plate, w to the sole of the foot.
# The node turns about its local X; pressing is a negative turn. No footwell of either boat was photographed: estimate.

def _tread(w, h, rows, mat='alloy_brushed', lip=True, plain=0):
    """Milled foot plate: slots, toothed grip bars across, turned-up heel stop and an edge that keeps the shoe on.
    plain: rows at the top without a slot, for a name."""
    y0 = .012
    holes = [slot(w * .52, .0085, 6, 0, y0 + h * (i + .5) / rows) for i in range(rows - plain)] if near() else []
    g = sheet(rect(w, h, .012, 4, 0, y0 + h / 2), mat, .0050, .0010, 1, holes=holes, back=True).moved(move(z=.0050))
    teeth = 6
    for i in range(rows + 1 if near() else 0):
        y = y0 + .0065 + (h - .013) * i / rows
        x = np.linspace(-w * .43, w * .43, 2 * teeth + 1)
        z = np.where(np.arange(len(x)) % 2, .0024, .0006)           # saw teeth, flat shaded
        for a, b, za, zb in zip(x, x[1:], z, z[1:]):
            n = unit((-(zb - za), 0, b - a))
            P = [(a, y - .0018, za), (b, y - .0018, zb), (b, y + .0018, zb), (a, y + .0018, za)]
            g.add(chunk(mat, np.array(P) + (0, 0, .0050), np.broadcast_to(n, (4, 3)), np.array(P)[:, :2], [(0, 1, 2), (0, 2, 3)]))
        for k in (-1, 1):
            P = np.stack([np.stack([x, 0 * x + y + k * .0018, 0 * x + .0050], 1), np.stack([x, 0 * x + y + k * .0018, z + .0050], 1)])
            g.add(chunk(mat, P, np.broadcast_to((0, float(k), 0), P.shape), P[..., [0, 2]], grid_faces(2, len(x))))
    if lip:
        g.add(rbox(.0035, h * .55, .020, mat, .0016, .0014, 2), move(-w / 2 + .0020, y0 + h * .34, .001))
    return g


def _pedal(node, at, name, w, h, rows, floor, label=None, lip=True):
    """Hinged pedal: plate on a node of its own, bracket with pin and spring in `node`. floor: degrees between plate and
    floor."""
    B = rot('x', floor - 90)                                         # the floor under the hinge
    g = rbox(w * .96, .056, .005, 'alloy_brushed', .006, .001, 1).moved(B @ move(z=-.018))
    for k in (-1, 1):
        ear = sheet(outline([(-.013, -.016), (.013, -.016), (.010, .002, .009), (-.010, .002, .009)], 0., 3), 'alloy_brushed', .004, .0008, 1, back=True)
        g.add(ear, move(k * w * .40 + .002, 0, .001) @ rot('y', 90) @ rot('z', 90 - floor))
        g.add(screw(.0075, 'button', 'alloy_nickel', 8), B @ move(k * w * .24, .016, -.013))
    g.add(tube([(-w * .45, 0, 0), (w * .45, 0, 0)], .0040, 'alloy_nickel', 12))
    if near():                                                       # return spring round the pin
        t = np.linspace(0, 1, 40)
        a = t * 2 * math.pi * 5
        g.add(tube(np.stack([-.016 + .032 * t, .0068 * np.cos(a), .0068 * np.sin(a)], 1), .0011, 'alloy_polished', 4, caps=None))
    node.add(g, at)
    q = node.child(name, at, travel=.44)
    q.add(_tread(w, h, rows, lip=lip, plain=bool(label)))
    q.add(tube([(-w * .32, 0, 0), (w * .32, 0, 0)], .0068, 'alloy_brushed', 12))
    q.add(rbox(w * .30, h * .62, .010, 'alloy_brushed', .004, .002, 1), move(0, h * .34, -.0095))           # rib behind the plate
    if near():
        q.add(tube([(0, h * .60, -.004), (0, h * .56, -.030), (0, h * .42, -.060)], .0032, 'alloy_nickel', 8))
        q.add(rbox(.012, .018, .014, 'alloy_anodised_black', .003, .001, 1), move(0, h * .60, -.0150))      # clevis of the cable
        if label:
            q.add(printed(f'pedal_{label}', w * .5, .010, lambda c: c.text(label, 0, 0, 5., '#16171a', 'bold')), move(0, .012 + h * (rows - .5) / rows, .0051))
    return q


def throttle_pedal(node, at, w=.090, h=.180, floor=58):
    """Foot throttle of the race boats: node Pedal_throttle, hinged at the heel, travel 25 degrees."""
    return _pedal(node, at, 'Pedal_throttle', w, h, 6, floor)


def canard_pedals(node, at, gap=.092, w=.070, h=.120, floor=58):
    """The two left pedals of an unlimited hydroplane: Pedal_down (outer) and Pedal_up (inner). at: midway between the
    hinges. Returns both nodes."""
    return tuple(_pedal(node, at @ move(k * gap / 2), name, w, h, 4, floor, label, lip=False) for k, name, label in ((-1, 'Pedal_down', 'DOWN'), (1, 'Pedal_up', 'UP')))


def foot_rest(w=.110, h=.240, strips=5):
    """Fixed foot rest: folded alloy plate with strips of grip tape and four screws, on w = 0."""
    g = sheet(rect(w, h, .010, 4), 'alloy_brushed', .004, .001, 2).moved(move(z=.004))
    for i in range(strips):
        g.add(sheet(rect(w * .80, h * .62 / strips, .003, 2, 0, h * .80 * ((i + .5) / strips - .5)), 'nonskid', .0008, 0.), move(z=.0048))
    for x in (-1, 1):
        for y in (-1, 1):
            g.add(screw(.0080, 'button', 'alloy_nickel', 10), move(x * (w / 2 - .009), y * (h / 2 - .009), .004))
    return g.add(rbox(w, .0042, .026, 'alloy_brushed', .0018, .001, 1), move(0, -h / 2 + .002, 0))
