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

from .geo import (Chunk, Geo, bezier, chunk, circle, fill, frame, grid_faces, lathe, lengths, loop, move, near, outline, rot, segs,
                  spline, sweep, tube, unit)
from .mats import use

MM = .001

use('fabric_thread_black', '#0d0d0f', .7)
use('plastic_cap_black', '#1f2023', .5)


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


def _skin(ring, s0, s1, mat, around=18, step=.0125, seam=None, tuck=.0009, ends=True):
    """Cover of the tube between two arc lengths. seam: q of the joint, a dark groove. ends: the cover is turned in."""
    n = max(3, segs(math.ceil((s1 - s0) / step), 3))
    s, dip = np.linspace(s0, s1, n + 1), np.zeros(n + 1)
    if ends and near():
        s = np.concatenate([[s0, s0 + .0006], np.linspace(s0 + .0022, s1 - .0022, n + 1), [s1 - .0006, s1]])
        dip = np.concatenate([[tuck, tuck * .35], np.zeros(n + 1), [tuck * .35, tuck]])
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
        for sign, over in ((1, 0.), (-1, .0005))[:2 if kind == 'cross' else 1]:
            t = np.array([-1, -.55, .55, 1])
            run = pitch * (.47 if kind == 'cross' else .5)
            g.add(_threads(ring, m[:, None] + sign * t * run, q + np.broadcast_to(t, (n, 4)) * half, mat, thick, over=over))
    else:
        t = np.linspace(-1, 1, 3)
        for side in ((0,) if kind == 'straight' else (-1, 1)):
            g.add(_threads(ring, m[:, None] + t * pitch * .36, q + np.full((n, 3), side * half), mat, thick))
    return g


def rim(radius=.175, tube=.016, mat='leather_hide_black', gaps=(), seam='cross', thread='fabric_thread_black', seam_q=90., around=18,
        step=.0125, **sewing):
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

def billet(shape, thick, mat, face=None, cut=.0008, holes=()):
    """Plate milled from the solid, standing on both sides of w = 0: flat faces (material `face`), square walls, every edge
    broken by a flat chamfer of width `cut`. shape, holes: outlines or lists of corners (x, y[, radius])."""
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
        rows = [(row(0, -h + cut), row(0, h - cut), N3)]
        if near() and cut:
            rows += [(row(0, k * (h - cut)), row(cut, k * h), unit(N3 + (0, 0, k))) for k in (-1, 1)]
        for A, B, nn in rows:
            uv = np.stack([np.stack([s, A[:, 2]], 1), np.stack([s, B[:, 2]], 1)])
            g.add(chunk(mat, np.stack([A, B]), np.stack([nn[c]] * 2), uv, grid_faces(2, m + 1)))
        rims.append(p - n * (cut if near() else 0))
    V, F = fill(rims)
    for k in (-1, 1):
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
    t = np.linspace(a0, a1, segs(6, 2) + 1)
    p = [(x + radius * math.cos(k), side + radius + radius * math.sin(k)) for k in t]
    inner = ring * .93
    q = [(inner * math.cos(math.asin(side * .8 / inner)), side * .8), (x, side * .8)]
    return billet(outline(q + p, 0., smooth=40), w1 - w0, mat, cut=.0008).moved(move(z=(w0 + w1) / 2))


# ---- the wheels ------------------------------------------------------------------------------------------------

WHEELS = {}


def kind(name, radius, tube, depth, **more):
    """Register a wheel: radius to the middle of the tube, tube half axes (radial, axial), depth from the plane of the
    rim back to the end of the column."""
    def keep(f):
        WHEELS[name] = dict(build=f, radius=radius, tube=tube, depth=depth, **more)
        return f
    return keep


def depth(name):
    return WHEELS[name]['depth']


def grips(name):
    """Where the hands hold a wheel, in its frame: `at` on the axis of the tube under the middle of the palm, `along` from
    the little finger to the index finger."""
    w = WHEELS[name]
    if 'grips' in w:
        return w['grips']
    r = w['radius']
    return {'L': dict(at=(-r, 0., 0.), along=(0., 1., 0.)), 'R': dict(at=(r, 0., 0.), along=(0., 1., 0.))}


def hands(node, places, palm=(0, 0, 1)):
    """The empties grip_L and grip_R: X towards the thumb, Z towards the outstretched fingers, Y completes the frame.
    palm: direction from the grip back to the driver."""
    for side, p in places.items():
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
    s.geo.add(w['build'](**{k: v for k, v in w.items() if k in ('radius', 'tube')}), rot('z', turn))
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
    shape = outline([tuple(np.array(p) * MM) for p in mm] + round_rim + [tuple(np.array(p) * MM) for p in front], 0., 3)
    holes = [[(88., -43.6, .8), (113.5, -7.8, 1.6), (110.8, -4.4, 1.6), (99.4, -6., .8), (81., -32.4, .8)],
             [(64.5, -44.5, .5), (81.5, -44., .8), (76., -38., .8), (64.5, -35.5, .5)]]
    return shape, [outline([tuple(np.array(p) * MM) for p in h], 0., 2) for h in holes] if near() else []


@kind('mti', .156, (.0138, .0192), .060)
def _mti(radius, tube):
    k, spokes = MTI, (0, 120, 240)
    g = rim(radius, tube, 'leather_hide_black', [(a, k['half'] + .0004) for a in spokes], 'cross', step=.0165, around=16)
    shape, holes = _mti_plate(radius, *tube)
    thick = k['half'] - k['slot']
    plate = billet(shape, thick, 'alloy_polished', 'alloy_machined', .0009, holes)
    core = Ring(radius, .0105)
    for a in spokes:
        for side in (-1, 1):
            g.add(plate, arm(a, side * (k['half'] + k['slot']) / 2))
            wedge = flare(k['hub'], k['half'], .014, k['back'] + .0012, k['front'] - .0012, 'alloy_polished')
            g.add(wedge if side > 0 else wedge.moved(np.diag([1., -1, 1, 1])), rot('z', a))
        s = core.where(a)
        g.add(_skin(core, s - k['slot'] - .001, s + k['slot'] + .001, 'alloy_anodised_black', 12, ends=False))
    g.add(lathe([(k['hub'], k['back'], .0008), (k['hub'], k['front'], .0008), (.0575, k['front'])], 'alloy_polished', 60, pseg=1))
    g.add(lathe([(.034, k['back']), (k['hub'], k['back'], .0008)], 'alloy_polished', 32, pseg=1))
    if near():
        hole = lathe([(.0030, 0), (.0030, .0003), (.0024, .0003), (.0022, -.0008)], 'alloy_polished', 10)
        hole.add(lathe([(.0023, .0001), (0, .0001)], 'plastic_black', 10))
        for a in (60, 180, 300):
            t = math.radians(a)
            g.add(hole, frame((k['hub'] * math.cos(t), k['hub'] * math.sin(t), -.044), (math.cos(t), math.sin(t), 0), (0, 0, 1)))
    # cap: turned and black anodised, with a loose disc in a fine groove
    g.add(lathe([(.0581, k['front'] - .003), (.0581, -.0146), (.0588, -.0140, .0004), (.0443, -.0075, .0004), (.0440, -.0092)], 'alloy_anodised_black', 60, pseg=1))
    g.add(lathe([(.0434, -.0092), (.0433, -.0078, .0009), (.0405, -.0066, .003), (0, -.0062)], 'plastic_cap_black', 48, pseg=2))
    return g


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


def column(name='mti', length=.14, lean=0., **k):
    """The fixed part between dash and wheel, standing on w = 0 and reaching `length`. lean: degrees that its end is turned
    towards the ceiling; negative when the wheel stands more upright than the dash."""
    return COLUMNS[name](length, lean, **k)


def helm(node, dash, name='mti', length=.14, lean=0., turn=0.):
    """Column on the dash at `dash` (w out of the panel) and the wheel on its end. Returns Steering."""
    node.add(column(name, length, lean), dash)
    return wheel(node, dash @ column_end(length, lean) @ move(z=depth(name)), name, turn)


def _dome(p0, p1, r0, r1, mat, seg=44, lip=.0012):
    """One moulded step of a bellows: from radius r0 at height p0 it rises straight, turns in with a round shoulder and
    ends at radius r1 and height p1 with a turned lip."""
    t = np.radians(np.linspace(0, 90, segs(6, 3) + 1))
    c = [(r1 + (r0 - r1) * math.cos(k) ** .9, p0 + (p1 - p0) * math.sin(k)) for k in t]
    return lathe([(r0, p0 - .006), *c[:-1], (r1, p1, lip * .5), (r1 - lip, p1 - lip)], mat, seg, pseg=1, smooth=50)


def _column_mti(length, lean, flange=True):
    """Tilt column with a moulded three-step bellows, a black adaptor and the tilt paddle below. All heights are shares of
    the real 137 mm."""
    k = length / .137
    mat = 'plastic_satin_black'
    g = Geo()
    if flange:
        g.add(lathe([(.0785, 0), (.0785, .0036, .0014), (.0735, .0050, .0012), (.0700, .0032, .0006), (.0668, .0032)], mat, 48, pseg=1))
    g.add(lathe([(.0672, .000), (.0688, .012 * k), (.0690, .036 * k)], mat, 40, smooth=50))
    g.add(_dome(.0405 * k, .0640 * k, .0719, .0574, mat, 48))
    if near():
        g.add(lathe([(.0716, .0395 * k), (.0724, .0400 * k, .0003), (.0724, .0408 * k, .0003), (.0716, .0413 * k)], mat, 48, pseg=1))
    g.add(_dome(.0620 * k, .0870 * k, .0562, .0440, mat))
    g.add(lathe([(.0440, .0835 * k), (.0432, .0862 * k), (.0408, .0905 * k), (.0394, .0960 * k), (.0389, .1010 * k, .0008), (.0369, .1010 * k, .0008), (.0366, .0940 * k)], mat, 40, smooth=50, pseg=1))
    g.add(lathe([(.0350, .090 * k), (.0350, length)], 'alloy_anodised_black', 24))
    g = _bent(g, length, lean, 7.5)
    pad = outline([(-.0155, -.0017, .0015), (.0155, -.0017, .0015), (.0155, .0017, .0015), (-.0155, .0017, .0015)], 0., 2)
    p = spline([(0, -.050, .014), (0, -.066, .0225), (0, -.078, .0285), (0, -.0865, .0325), (0, -.0905, .0375)], segs(10, 3))
    return g.add(sweep(pad, p, mat, up=(0, 0, 1)))


COLUMNS['mti'] = _column_mti
