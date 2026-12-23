"""Sewing engine: a cover of vinyl or cloth drawn over foam.

A `Skin` lives in its own flat pattern (u right, v up, metres) and is laid over a base surface:

    skin = Skin(plane(), box_outline(.5, .45, .06), seams=pleats(.5, .45, 7), roll=.03, cover='vinyl_white')
    skin.sew(shell, 'near')            top cover, piping and thread
    skin.wall(shell, 'near', .08)      the side band below the rolled edge

What makes it look sewn and not blown up: the cover is nearly flat between seams and only dives in the last
centimetre (two exponentials), a pleat rolls over its neighbour as a lip (`fold`), the thread gathers the cloth
(`pucker`), the foam is never even (`slack`), corners pull (`pulls`), and dirt and shadow sit in the valleys
(vertex colours). Points follow the seams, so valleys stay crisp with few triangles.
"""
import math
from dataclasses import dataclass, field

import numpy as np
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt

from .base import detail_of
from .shell import Curve, box_outline, frames, sweep, unit


# ---- base surfaces: fn(u, v) -> points ------------------------------------------------------------------

def plane(origin=(0, 0, 0), right=(1, 0, 0), up=(0, 1, 0)):
    o, r, u = (np.asarray(a, float) for a in (origin, right, up))
    return lambda a, b: o + a[:, None] * r + b[:, None] * u


def draped(profile, right=(1, 0, 0), origin=(0, 0, 0)):
    """The pattern hangs over a rail: v follows a 3D profile curve, u runs along `right`."""
    c = profile if isinstance(profile, Curve) else Curve(profile)
    r, o = np.asarray(right, float), np.asarray(origin, float)
    return lambda a, b: o + c.at(b) + a[:, None] * r


def along(path, section, up=(0, 0, 1), flip=False):
    """The pattern follows a rail path with u, and a 2D section curve (out, up) with v. For coaming pads."""
    p, s = Curve(path), section if isinstance(section, Curve) else Curve(section)
    fine = np.linspace(0, p.length, max(60, int(p.length / .02)))
    P = p.at(fine)
    T, R, U = frames(P, up)
    Z = np.asarray(up, float)
    R = unit(np.cross(T, Z))          # level sideways direction, no roll along the path
    U = unit(np.cross(R, T))
    side = -1 if flip else 1

    def at(a, b):
        q = s.at(b)
        base = p.at(a)
        r = unit(np.column_stack([np.interp(a, fine, R[:, i]) for i in range(3)]))
        u = unit(np.column_stack([np.interp(a, fine, U[:, i]) for i in range(3)]))
        return base + side * r * q[:, :1] + u * q[:, 1:2]
    at.length, at.height = p.length, s.length
    return at


class Patch:
    """Smooth surface through a grid of points[row v][column u] with given pattern coordinates."""

    def __init__(self, rows, u, v):
        g = np.asarray(rows, float)
        self.u, self.v = np.asarray(u, float), np.asarray(v, float)
        self.mu = np.stack([_natural(self.u, r) for r in g])
        self.g = g

    def __call__(self, a, b):
        # Spline along u in every row first, then along v through those rows.
        cols = np.stack([_spline(self.u, self.g[j], self.mu[j], a) for j in range(len(self.v))])
        return _spline_each(self.v, cols, b)


def _natural(t, p):
    n = len(t)
    if n < 3:
        return np.zeros_like(p)
    h = np.diff(t)
    A, b = np.zeros((n, n)), np.zeros_like(p)
    A[0, 0] = A[-1, -1] = 1
    s = np.diff(p, axis=0) / h.reshape(-1, *[1] * (p.ndim - 1))
    for i in range(1, n - 1):
        A[i, i - 1:i + 2] = h[i - 1], 2 * (h[i - 1] + h[i]), h[i]
        b[i] = 6 * (s[i] - s[i - 1])
    return np.linalg.solve(A, b.reshape(n, -1)).reshape(p.shape)


def _spline(t, p, m, x):
    i = np.clip(np.searchsorted(t, x, 'right') - 1, 0, len(t) - 2)
    h = (t[i + 1] - t[i])
    a, b = ((t[i + 1] - x) / h)[:, None], ((x - t[i]) / h)[:, None]
    k = (h * h / 6)[:, None]
    return a * p[i] + b * p[i + 1] + k * ((a ** 3 - a) * m[i] + (b ** 3 - b) * m[i + 1])


def _spline_each(t, cols, x):
    """Like _spline, but every sample has its own column of knot values (knots, n, 3)."""
    m = _natural(t, cols)
    i = np.clip(np.searchsorted(t, x, 'right') - 1, 0, len(t) - 2)
    j = np.arange(len(x))
    h = t[i + 1] - t[i]
    a, b, k = ((t[i + 1] - x) / h)[:, None], ((x - t[i]) / h)[:, None], (h * h / 6)[:, None]
    return a * cols[i, j] + b * cols[i + 1, j] + k * ((a ** 3 - a) * m[i, j] + (b ** 3 - b) * m[i + 1, j])


def swelled(surface, height):
    """Raise a base surface along its normal by height(u, v): crown of a cushion, hollow of a sat-in seat."""
    def at(a, b):
        return surface(a, b) + normal_of(surface, a, b) * height(a, b)[:, None]
    return at


def normal_of(surface, a, b, e=2e-4):
    return unit(np.cross(surface(a + e, b) - surface(a - e, b), surface(a, b + e) - surface(a, b - e)))


def crown(w, h, rise, power=2.4, center=(0, 0)):
    """Fullness of a w by h cushion: `rise` in the middle, falling to zero at the edges."""
    x, y = center

    def at(a, b):
        p = np.clip(np.abs(2 * (a - x) / w), 0, 1) ** power
        q = np.clip(np.abs(2 * (b - y) / h), 0, 1) ** power
        return rise * (1 - p) * (1 - q)
    return at


def hollow(center, size, depth):
    """Where someone has been sitting."""
    return lambda a, b: -depth * np.exp(-(((a - center[0]) / size[0]) ** 2 + ((b - center[1]) / size[1]) ** 2))


def total(*parts):
    return lambda a, b: sum(p(a, b) for p in parts)


# ---- noise ----------------------------------------------------------------------------------------------

def noise(a, b, size, seed=0):
    """Smooth noise in -1..1 with features of `size` metres."""
    x, y = np.asarray(a) / size + 31.7 * seed, np.asarray(b) / size - 17.3 * seed
    i, j = np.floor(x), np.floor(y)
    f, g = x - i, y - j
    f, g = f ** 3 * (f * (6 * f - 15) + 10), g ** 3 * (g * (6 * g - 15) + 10)

    def lattice(p, q):
        h = np.sin(p * 127.1 + q * 311.7 + seed * 74.7) * 43758.5453
        return 2 * (h - np.floor(h)) - 1
    top = lattice(i, j) * (1 - f) + lattice(i + 1, j) * f
    low = lattice(i, j + 1) * (1 - f) + lattice(i + 1, j + 1) * f
    return top * (1 - g) + low * g


# ---- seams ----------------------------------------------------------------------------------------------

@dataclass
class Seam:
    """A sewn line in the pattern.

    depth, reach  how deep the cover is pulled down and how far that is felt sideways
    fold          the cloth right of the line rolls over the left side as a lip of this height (pleats)
    pucker        height of the small gathers beside the thread
    welt          radius of a piping cord in the seam, `cord` its finish
    thread        side offsets of visible stitch rows, for example (-.004, .004)
    pitch         stitch pitch of those rows; `bold` threads are round, others are flat cards for long quilting
    """
    line: list
    depth: float = .0045
    reach: float = .011
    fold: float = .0
    pucker: float = .00035
    welt: float = 0.
    cord: str = None
    thread: tuple = ()
    pitch: float = .0062
    bold: bool = True
    dirt: float = .55
    closed: bool = False
    group: str = None        # seams of one group act as one net: only the nearest line counts

    def __post_init__(self):
        self.line = np.asarray(self.line, float)[:, :2]


def pleats(width, height, count, center=(0, 0), inset=(0., 0.), **style):
    """`count` equal channels need count-1 lines, plus the two outer lines when `edges` is wanted: see channel()."""
    x0, y0 = center[0] - width / 2, center[1] - height / 2
    return [Seam([(x0 + width * i / count, y0 + inset[0]), (x0 + width * i / count, y0 + height - inset[1])],
                 **{'depth': .0032, 'fold': .0014, 'group': 'pleats', **style}) for i in range(1, count)]


def channel(positions, low, high, **style):
    """Straight seams along v at the given u positions."""
    return [Seam([(x, low), (x, high)], **{'depth': .0032, 'fold': .0014, 'group': 'pleats', **style}) for x in positions]


def rows(positions, left, right, **style):
    """Straight seams along u at the given v positions."""
    return [Seam([(left, y), (right, y)], **style) for y in positions]


def border(width, height, radius=.02, center=(0, 0), **style):
    """The seam that closes a quilted field."""
    line = box_outline(width, height, radius, 'mid', center)[:-1, :2]
    return Seam(line, **{'depth': .004, 'reach': .010, 'closed': True, **style})


def diamonds(width, height, cell, center=(0, 0), ratio=1.35, **style):
    """Diamond quilting. `cell` is the width of one diamond, `ratio` its height over width."""
    style = {'depth': .0035, 'reach': .013, 'pucker': .0003, **style}
    w, h = width / 2, height / 2
    k = ratio
    out = []
    span = w + h / k
    n = int(math.ceil(span / cell)) + 1
    for i in range(-n, n + 1):
        for s in (1, -1):
            c = (i + .5) * cell
            pts = [(center[0] + s * (c + y / k), center[1] + y) for y in (-h, h)]
            line = clip_box(pts, center, w, h)
            if line is not None and math.dist(*line) > .3 * cell:
                out.append(Seam(line, **{'group': 'quilt%d' % s, **style}))
    return out


def clip_box(line, center, w, h):
    (x0, y0), (x1, y1) = line
    lo, hi = 0., 1.
    for p, d, m in ((x0 - center[0], x1 - x0, w), (y0 - center[1], y1 - y0, h)):
        if abs(d) < 1e-12:
            if abs(p) > m:
                return None
            continue
        a, b = sorted(((-m - p) / d, (m - p) / d))
        lo, hi = max(lo, a), min(hi, b)
    if hi - lo < 1e-3:
        return None
    return [(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t) for t in (lo, hi)]


def ogee(width, height, cell=(.075, .040), center=(0, 0), swing=.23, thread=True, **style):
    """Wavy diamonds: opposed waves that nearly touch (MTI and other modern race seats). cell is one onion."""
    style = {'depth': .0036, 'reach': .012, 'pucker': .0003, 'thread': (0.,) if thread else (), 'pitch': .0075, 'bold': False, **style}
    w, h = cell
    x = np.linspace(-width / 2, width / 2, max(8, int(width / .006)))
    out = []
    n = int(math.ceil(height / h)) + 1
    for k in range(-n, n + 1):
        y = k * h / 2 + (-1) ** k * swing * h * np.cos(2 * math.pi * x / w)
        ok = np.abs(y) <= height / 2 - .001
        for a, b in _runs(ok):
            if b - a > 5:
                line = np.column_stack([x[a:b] + center[0], y[a:b] + center[1]])
                out.append(Seam(line, **{'group': 'wave%d' % (k % 2), **style}))
    return out


def _runs(ok):
    """Start and end of every True stretch."""
    edge = np.flatnonzero(np.diff(np.r_[0, ok.astype(int), 0]))
    return list(zip(edge[::2], edge[1::2]))


# ---- distances ------------------------------------------------------------------------------------------

class Net:
    """Segments of one or many polylines with their owner and running length."""

    def __init__(self, lines, closed=()):
        A, D, s, who = [], [], [], []
        for i, line in enumerate(lines):
            p = np.asarray(line, float)
            if i < len(closed) and closed[i] and not np.allclose(p[0], p[-1]):
                p = np.concatenate([p, p[:1]])
            d = np.diff(p, axis=0)
            A.append(p[:-1]); D.append(d)
            # Far apart lengths keep the gathers of two seams from looking alike.
            s.append(37.13 * i + np.r_[0, np.cumsum(np.linalg.norm(d, axis=1))[:-1]])
            who.append(np.full(len(d), i))
        self.A, self.D, self.s, self.who = (np.concatenate(x) for x in (A, D, s, who))
        self.L2 = np.maximum((self.D ** 2).sum(1), 1e-18)

    def query(self, Q, but=None):
        """Distance, signed side (+ right of the walk), arc length and foot of the nearest line.
        `but` leaves out one line per point (array of owners)."""
        n = len(Q)
        dist, side, s, foot = np.empty(n), np.empty(n), np.empty(n), np.empty((n, 2))
        size = max(1, int(3e6 // max(1, len(self.A))))
        for k in range(0, n, size):
            q = Q[k:k + size]
            w = q[:, None] - self.A[None]
            t = np.clip((w * self.D[None]).sum(-1) / self.L2, 0, 1)
            c = self.A[None] + t[..., None] * self.D[None]
            d2 = ((q[:, None] - c) ** 2).sum(-1)
            if but is not None:
                d2 = np.where(self.who[None] == but[k:k + size, None], 1e9, d2)
            i = np.argmin(d2, 1)
            j = np.arange(len(q))
            dist[k:k + size] = np.sqrt(d2[j, i])
            side[k:k + size] = np.where(self.D[i, 0] * w[j, i, 1] - self.D[i, 1] * w[j, i, 0] > 0, -1., 1.)
            s[k:k + size] = self.s[i] + t[j, i] * np.sqrt(self.L2[i])
            foot[k:k + size] = c[j, i]
        return dist, side, s, foot


def nearest(Q, line, closed=False):
    """Net.query for a single line."""
    return Net([line], [closed]).query(Q)


def inside(Q, line):
    p = np.asarray(line, float)
    if np.allclose(p[0], p[-1]):
        p = p[:-1]
    x, y = Q[:, 0], Q[:, 1]
    hit = np.zeros(len(Q), bool)
    a = p
    b = np.roll(p, -1, 0)
    for (x0, y0), (x1, y1) in zip(a, b):
        if y0 == y1:
            continue
        cross = (y0 > y) != (y1 > y)
        hit ^= cross & (x < (x1 - x0) * (y - y0) / (y1 - y0) + x0)
    return hit


# ---- the cover ------------------------------------------------------------------------------------------

@dataclass
class Skin:
    surface: object
    outline: np.ndarray
    seams: list = field(default_factory=list)
    cover: str = 'vinyl_white'
    roll: float = .02                 # radius of the soft edge
    slack: float = .0012              # unevenness of the foam
    pulls: list = field(default_factory=list)     # (u, v, length, height): folds that fan out from a corner
    regions: list = field(default_factory=list)   # (closed line, finish): other cloth inside a line
    dirt: tuple = (.80, .74, .66)     # tint at the bottom of a valley
    seed: int = 1
    flip: bool = False                # the base normal points into the foam
    shift: tuple = (0., 0.)           # moves the grain, so neighbours differ

    def __post_init__(self):
        o = np.asarray(self.outline, float)[:, :2]
        if np.allclose(o[0], o[-1]):
            o = o[:-1]
        o = o[np.linalg.norm(o - np.roll(o, 1, 0), axis=1) > 1e-6]
        if np.sum(o[:, 0] * np.roll(o[:, 1], -1) - np.roll(o[:, 0], -1) * o[:, 1]) < 0:
            o = o[::-1]
        self.rim = o
        self._rim = Net([o], [True])
        self._nets = {}

    # -- height of the cover above the base surface --

    def nets(self, skip=None):
        """Seams by group: (style seam, net)."""
        groups = {}
        for i, seam in enumerate(self.seams):
            if seam is not skip:
                groups.setdefault(seam.group or i, []).append(seam)
        key = id(skip)
        if key not in self._nets:
            self._nets[key] = [(g[0], Net([x.line for x in g], [x.closed for x in g])) for g in groups.values()]
        return self._nets[key]

    def relief(self, Q, skip=None):
        """Height without the edge roll, occlusion (1 open) and dirt weight."""
        n = len(Q)
        h, shade, dirt = np.zeros(n), np.ones(n), np.zeros(n)
        calm = np.ones(n)
        for i, (seam, net) in enumerate(self.nets(skip)):
            d, side, s, _ = net.query(Q)
            r = seam.reach
            near = np.exp(-d / (r * .24))
            wide = np.exp(-(d / r) ** 1.25)
            deep = min(1., seam.depth / .0045)
            if seam.fold:
                # Right of the line the cloth rolls over as a lip, left of it the neighbour dives under.
                lip = np.exp(-d / .0009)
                over = -seam.depth * lip + seam.fold * (1 - lip) * np.exp(-d / (r * .75))
                h += np.where(side > 0, over, -seam.depth * (.55 * np.exp(-d / .0028) + .45 * wide))
                dark = np.where(side > 0, .85 * np.exp(-d / .0007), .85 * np.exp(-d / .0022) + .12 * wide)
            else:
                h -= seam.depth * (.52 * near + .48 * wide)
                dark = .80 * deep * np.exp(-d / .0016) + .16 * deep * np.exp(-d / (r * .55))
            shade = shade * (1 - np.minimum(dark, .95))
            if seam.pucker:
                # Gathers run across the seam, at about three stitches each, and never repeat evenly.
                g = noise(s, side * .11 + i * 1.7, .0135, self.seed + 5) + .6 * noise(s, side * .23 + i, .031, self.seed + 9)
                h += seam.pucker * g * np.exp(-d / (r * .9)) * (1 - np.exp(-d / .0022))
            calm = calm * (1 - .75 * np.exp(-d / (r * 1.5)))
            dirt = np.maximum(dirt, seam.dirt * deep * np.exp(-d / .0021))
        if self.slack:
            a, b = Q.T
            h += self.slack * calm * (.75 * noise(a, b, .145, self.seed) + .45 * noise(a, b, .061, self.seed + 3))
        for u, v, length, height in self.pulls:
            # A few folds that start a little away from the corner and die out in the open cloth.
            x, y = Q[:, 0] - u, Q[:, 1] - v
            r = np.hypot(x, y)
            turn = np.arctan2(y, x)
            t = np.clip(r / length, 0, None)
            fan = noise(turn * .06, t * .013 + u, .017, self.seed) + .55 * noise(turn * .06, t * .02 + v, .009, self.seed + 2)
            h += height * fan * (t * np.exp(1 - t * 3.2) * 3.2) * np.clip((r - .006) / .02, 0, 1)
        return h, shade, dirt

    def _roll(self, e):
        """Drop of the soft edge at distance e from the rim, and its slope."""
        R = max(self.roll, 1e-5)
        t = np.clip(1 - e / R, 0, 1)
        c = np.sqrt(np.maximum(1 - t * t, 0))
        return -R * (1 - c), np.where(e < R, np.minimum(t / np.maximum(c, 1e-3), 1e3), 0.)

    def edge(self, Q):
        """Signed distance to the rim (inside positive) and its gradient."""
        d, _, _, foot = self._rim.query(Q)
        ins = inside(Q, self.rim) | (d < 1e-7)
        g = Q - foot
        on = d < 1e-6
        if on.any():
            p, q = self.rim, np.roll(self.rim, -1, 0)
            t = unit(np.roll(self.rim, -1, 0) - np.roll(self.rim, 1, 0))
            k = np.argmin(((Q[on][:, None] - p[None]) ** 2).sum(-1), 1)
            g[on] = np.column_stack([-t[k, 1], t[k, 0]])
        g = unit(g) * np.where(ins, 1, -1)[:, None]
        return np.where(ins, d, -d), g

    def place(self, Q, skip=None, lift=0.):
        """Points and normals of the finished cover at pattern points."""
        Q = np.asarray(Q, float)
        e, g = self.edge(Q)
        drop, slope = self._roll(np.maximum(e, 0))
        eps = .00035

        def soft(q):
            h, shade, dirt = self.relief(q, skip)
            n = normal_of(self.surface, q[:, 0], q[:, 1])
            n = -n if self.flip else n
            return self.surface(q[:, 0], q[:, 1]) + n * h[:, None], n, shade, dirt
        P, n, shade, dirt = soft(Q)
        a, b = np.array([eps, 0]), np.array([0, eps])
        Tu = (soft(Q + a)[0] - soft(Q - a)[0]) / (2 * eps) + n * (slope * g[:, 0])[:, None]
        Tv = (soft(Q + b)[0] - soft(Q - b)[0]) / (2 * eps) + n * (slope * g[:, 1])[:, None]
        N = np.cross(Tu, Tv)
        N = unit(-N if self.flip else N)
        return P + n * (drop + lift)[:, None], N, shade, dirt

    # -- triangulation that follows the seams --

    def pattern(self, d):
        """Points, triangles and boundary order in the pattern."""
        R = self.roll
        step = d.pick(.030, .045, .09)
        k = np.arange(1, d.pick(5, 3, 2) + 1)
        ring = R * (1 - np.cos(math.pi / 2 * k / k[-1])) if R > 1e-4 else np.zeros(0)
        side = d.pick([.0008, .0032, .0095, .021], [.0012, .008], [.011])
        pts, edges = [], []
        tree = _Grid(.004)

        def add(p, gap):
            """Index of a point; a point nearer than `gap` to an earlier one is that earlier one."""
            i = tree.near(p, gap)
            if i is None:
                i = len(pts)
                pts.append(tuple(p)); tree.put(p, i)
            return i

        # 1. The rim, with extra points where seams run over it.
        rim = np.concatenate([self.rim, self.rim[:1]])
        c = np.r_[0, np.cumsum(np.linalg.norm(np.diff(rim, axis=0), axis=1))]
        turn = np.abs(_turning(self.rim))
        marks = [0.]
        for i in range(len(self.rim)):
            if turn[i] > .02:
                marks.append(c[i])
        lines = []
        for seam in self.seams:
            q = _dense(seam.line, seam.closed, .004)
            e, _ = self.edge(q)
            keep = e > -1e-6
            if not keep.any():
                continue
            first, last = np.argmax(keep), len(keep) - 1 - np.argmax(keep[::-1])
            q, e = q[first:last + 1], e[first:last + 1]
            s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]
            ends = []
            for j in (0, -1):
                touches = not seam.closed and e[j] < .006
                if touches:
                    _, _, at, foot = nearest(q[j:j + 1] if j == 0 else q[-1:], self.rim, True)
                    ends.append(foot[0])
                    marks += [at[0]] + [at[0] + t * x for x in side for t in (-1, 1)]
                else:
                    ends.append(None)
            if ends[0] is not None:
                q[0] = ends[0]
            if ends[1] is not None:
                q[-1] = ends[1]
            lines.append((seam, q, s, ends))
        marks = np.unique(np.mod(np.round(marks, 6), c[-1]))
        marks = _thin(np.sort(marks), .00055)
        loop = []
        for a, b in zip(marks, np.r_[marks[1:], c[-1] + marks[0]]):
            m = max(1, int(math.ceil((b - a) / step)))
            loop += [a + (b - a) * j / m for j in range(m)]
        loop = np.mod(np.array(loop), c[-1])
        P = np.column_stack([np.interp(loop, c, rim[:, i]) for i in range(2)])
        ids = [add(p, 1e-5) for p in P]
        ids = [i for i, j in zip(ids, ids[1:] + ids[:1]) if i != j]
        edges += list(zip(ids, ids[1:] + ids[:1]))
        self._loop = ids

        # 2. Seams and their shoulders.
        everything = Net([q for _, q, *_ in lines], [seam.closed for seam, *_ in lines]) if lines else None
        for who, (seam, q, s, ends) in enumerate(lines):
            L = s[-1]
            # A chord may leave the curve by about a millimetre in the pattern.
            most = min(step, L / 3, math.sqrt(8 * d.pick(.0011, .003, .008) / max(_curviness(q), 1e-3)))
            t = [0., L]
            if ends[0] is not None:
                t += [x for x in ring if x < L / 2]
            if ends[1] is not None:
                t += [L - x for x in ring if x < L / 2]
            t = np.unique(np.round(t, 6))
            full = []
            for a, b in zip(t[:-1], t[1:]):
                m = max(1, int(math.ceil((b - a) / most)))
                full += [a + (b - a) * j / m for j in range(m)]
            full = np.array(full + [L])
            line = np.column_stack([np.interp(full, s, q[:, i]) for i in range(2)])
            tangent = unit(np.gradient(line, axis=0)) if len(line) > 2 else np.repeat(unit(line[-1:] - line[:1]), len(line), 0)
            across = np.column_stack([tangent[:, 1], -tangent[:, 0]])
            chain = [add(p, .0004) for p in line]
            if seam.closed:
                chain.append(chain[0])
            edges += [(a, b) for a, b in zip(chain, chain[1:]) if a != b]
            for off in side if seam.bold else d.pick([.0012, .0065], [.006], []):
                if off > seam.reach * 2.2:
                    continue
                for sign in (1, -1):
                    row = line + across * off * sign
                    e, _ = self.edge(row)
                    ok = e > off * .02 - 1e-6
                    if len(lines) > 1:      # A shoulder must not run into the next seam.
                        ok &= everything.query(row, np.full(len(row), who))[0] > off * .9
                    chain = [add(p, min(off * .45, .004)) if k else None for p, k in zip(row, ok)]
                    edges += [(a, b) for a, b in zip(chain, chain[1:]) if a is not None and b is not None and a != b]

        # 3. Rings of the soft edge.
        base = np.array([pts[i] for i in ids])
        _, g = self.edge(base)
        for x in ring:
            row = base + g * x
            e, _ = self.edge(row)
            chain = [add(p, max(.0006, min(x * .35, .004))) if abs(y - x) < x * .06 + 1e-5 else None for p, y in zip(row, e)]
            edges += [(a, b) for a, b in zip(chain, chain[1:] + chain[:1]) if a is not None and b is not None and a != b]

        # 4. Open cloth.
        lo, hi = self.rim.min(0), self.rim.max(0)
        nx, ny = (max(1, int(math.ceil(w / step))) for w in hi - lo)
        grid = np.stack(np.meshgrid(lo[0] + (np.arange(nx) + .5) * (hi[0] - lo[0]) / nx,
                                    lo[1] + (np.arange(ny) + .5) * (hi[1] - lo[1]) / ny), -1).reshape(-1, 2)
        e, _ = self.edge(grid)
        for p in grid[e > R + step * .3]:
            if tree.near(p, step * .55) is None:
                add(p, 0.)
        v, _, f, source, *_ = delaunay_2d_cdt([Vector(p) for p in pts], edges, [], 1, 1e-6)
        self._map = {o: i for i, orig in enumerate(source) for o in orig}
        return np.array([tuple(p) for p in v]), np.array([tuple(t) for t in f if len(t) == 3], int)

    def sew(self, shell, detail='near'):
        """Add cover, piping and thread to a shell."""
        d = detail_of(detail)
        Q, T = self.pattern(d)
        P, N, shade, dirt = self.place(Q)
        tint = 1 - dirt[:, None] * (1 - np.asarray(self.dirt))
        slot = np.full(len(T), shell.slot(self.cover))
        mid = Q[T].mean(1)
        for line, cloth in self.regions:
            slot[inside(mid, np.asarray(line, float)[:, :2])] = shell.slot(cloth)
        shell.add(P, N, Q + np.asarray(self.shift), T, slot, shade, tint)
        self.edge_points = Q[[self._map[i] for i in self._loop]]
        for seam in self.seams:
            if seam.welt:
                self._piping(shell, seam, d)
            if seam.thread and d.near:
                for off in seam.thread:
                    self._thread(shell, seam, off)
        return shell

    def _piping(self, shell, seam, d):
        q = _dense(seam.line, seam.closed, d.pick(.012, .02, .05))
        e, _ = self.edge(q)
        q = q[e > -1e-6]
        P, N, *_ = self.place(q, skip=seam)
        cord(shell, P - N * seam.welt * .15, seam.welt, seam.cord or self.cover, d, N, seam.closed)

    def _thread(self, shell, seam, off):
        L = _dense(seam.line, seam.closed, .004)
        t = unit(np.gradient(L, axis=0))
        q = L + np.column_stack([t[:, 1], -t[:, 0]]) * off
        e, _ = self.edge(q)
        q = q[e > .0015]
        if seam.bold:
            stitches(shell, lambda x: self.place(x)[:2], q, seam.pitch)
        else:
            stitches(shell, lambda x: self.place(x)[:2], q, seam.pitch, seam.pitch * .72, flat=True)

    def rim_ring(self, detail='near'):
        """Points, outward normals and cloth normals along the rim, for a wall or a back shell."""
        q = self.edge_points if hasattr(self, 'edge_points') else self.rim
        q = np.concatenate([q, q[:1]])
        P, N, *_ = self.place(q)
        return P, N, q

    def wall(self, shell, detail, height, cover=None, bulge=.004, welt=0., cord_finish=None, foot=0.):
        """Side band from the rim down (against the base normal), a little fuller in the middle."""
        d = detail_of(detail)
        P, N, q = self.rim_ring(d)
        n = normal_of(self.surface, q[:, 0], q[:, 1])
        n = -n if self.flip else n
        out = unit(N - n * (N * n).sum(1, keepdims=True))
        t = np.linspace(0, 1, d.pick(5, 3, 2) + 1)
        swell = bulge * np.sin(math.pi * t) - foot * t
        # The band starts at the notched rim and ends level.
        level = self.surface(q[:, 0], q[:, 1]) - n * self.roll
        ease = (1 - (1 - t) ** 2)[:, None, None]
        X = (P[None] * (1 - ease) + level[None] * ease) - n[None] * (height * t)[:, None, None] + out[None] * swell[:, None, None]
        lean = (bulge * math.pi * np.cos(math.pi * t) - foot) / height
        M = unit(out[None] + n[None] * lean[:, None, None])
        s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
        uv = np.stack([np.broadcast_to(s, (len(t), len(s))), np.broadcast_to(-height * t[:, None], (len(t), len(s)))], -1)
        shade = np.broadcast_to((1 - .35 * t ** 3)[:, None], uv.shape[:2])
        shell.grid(X, M, uv + np.asarray(self.shift), cover or self.cover, shade)
        for x in ([P + out * welt * .1] if welt else []):
            cord(shell, x, welt, cord_finish or cover or self.cover, d, out, True)
        return X[-1], n


# ---- cords and thread -----------------------------------------------------------------------------------

def cord(shell, path, radius, mat, detail='near', out=None, closed=False):
    """Piping: a cord sewn into a strip of vinyl. Only the visible two thirds are built."""
    d = detail_of(detail)
    P = np.asarray(path, float)
    n = d.pick(7, 5, 3)
    a = np.linspace(math.radians(-25), math.radians(205), n)
    sec = np.column_stack([radius * np.cos(a), radius * np.sin(a), np.cos(a), np.sin(a), radius * a])[::-1]
    if closed and not np.allclose(P[0], P[-1]):
        P = np.concatenate([P, P[:1]])
        out = np.concatenate([out, out[:1]]) if out is not None else None
    shade = np.clip(.45 + .55 * (np.sin(a[::-1]) + .35) / 1.0, .4, 1)
    return sweep(shell, sec, P, mat, ups=out, closed=closed, occ=np.broadcast_to(shade, (len(P), n)))


def stitches(shell, place, line, pitch=.0062, length=.0046, width=.0010, height=.00055, mat='thread', flat=False):
    """Real thread along a line of pattern points. place(points) gives position and normal on the cloth.
    A round stitch takes 8 triangles, a flat one 2."""
    p = np.asarray(line, float)
    if len(p) < 2:
        return shell
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    n = int(s[-1] / pitch)
    if n < 1:
        return shell
    mid = (np.arange(n) + .5) * s[-1] / n
    ends = [np.column_stack([np.interp(mid + k * length / 2, s, p[:, i]) for i in range(p.shape[1])]) for k in (-1, 1)]
    A, NA = place(ends[0])
    B, NB = place(ends[1])
    up = unit(NA + NB)
    ax = unit(B - A)
    side = unit(np.cross(ax, up))
    w, h = width / 2, height
    if flat:
        lift = up * .00045
        V = np.stack([A - side * w, B - side * w, B + side * w, A + side * w], 1) + lift[:, None]
        M = np.stack([up - side * .5, up - side * .5, up + side * .5, up + side * .5], 1)
        F = np.array([(0, 1, 2, 3)]) + 4 * np.arange(len(A))[:, None]
        uv = np.tile(np.array([(-w, 0), (-w, length), (w, length), (w, 0)]), (len(A), 1))
        return shell.add(V.reshape(-1, 3), M.reshape(-1, 3), uv, F, mat)
    sink = up * .00025
    C = (A + B) / 2
    half = np.linalg.norm(B - A, axis=1)[:, None] / 2
    V, M = [], []
    # Six corners: a flat base that dips into the cloth and a short ridge.
    for x, y, z in ((-1, 0, 0), (-.55, -1, 0), (.55, -1, 0), (1, 0, 0), (.55, 1, 0), (-.55, 1, 0), (-.5, 0, 1), (.5, 0, 1)):
        V.append(C + ax * half * x + side * w * y + up * h * z - sink)
        M.append(unit(ax * x * .8 * (z == 0) + side * y + up * (.25 + z)))
    V, M = np.stack(V, 1), np.stack(M, 1)
    F = np.array([(0, 1, 6), (1, 2, 7), (1, 7, 6), (2, 3, 7), (3, 4, 7), (4, 5, 6), (4, 6, 7), (5, 0, 6)])
    k = len(V)
    F = (F[None] + 8 * np.arange(k)[:, None, None]).reshape(-1, 3)
    uv = np.tile(np.array([(0, -length / 2), (-w, -.001), (-w, .001), (0, length / 2), (w, .001), (w, -.001), (0, -.001), (0, .001)]), (k, 1))
    occ = np.tile([.6, .6, .6, .6, .6, .6, 1, 1], k)
    return shell.add(V.reshape(-1, 3), M.reshape(-1, 3), uv, F, mat, occ)


# ---- small helpers --------------------------------------------------------------------------------------

class _Grid:
    """Neighbour search for the point set while it grows."""

    def __init__(self, size):
        self.size, self.cells = size, {}

    def put(self, p, i):
        self.cells.setdefault((int(p[0] // self.size), int(p[1] // self.size)), []).append((p[0], p[1], i))

    def near(self, p, gap):
        if gap <= 0:
            return None
        r = int(gap // self.size) + 1
        x, y = int(p[0] // self.size), int(p[1] // self.size)
        best, hit = gap * gap, None
        for i in range(x - r, x + r + 1):
            for j in range(y - r, y + r + 1):
                for a, b, k in self.cells.get((i, j), ()):
                    d = (a - p[0]) ** 2 + (b - p[1]) ** 2
                    if d < best:
                        best, hit = d, k
        return hit


def _turning(p):
    a, b = unit(p - np.roll(p, 1, 0)), unit(np.roll(p, -1, 0) - p)
    return np.arctan2(a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0], (a * b).sum(1))


def _curviness(q):
    """Largest curvature of a dense line, 1/m."""
    if len(q) < 5:
        return 0.
    a, b = q[2:-2] - q[:-4], q[4:] - q[2:-2]
    turn = np.abs(np.arctan2(a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0], (a * b).sum(1)))
    return float(np.max(turn / np.maximum(np.linalg.norm(a, axis=1), 1e-6)))


def _dense(line, closed, step):
    p = np.asarray(line, float)
    if closed and not np.allclose(p[0], p[-1]):
        p = np.concatenate([p, p[:1]])
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    n = max(2, int(math.ceil(s[-1] / step)) + 1)
    t = np.unique(np.concatenate([np.linspace(0, s[-1], n), s if len(p) < n else s[:0]]))
    q = np.column_stack([np.interp(t, s, p[:, i]) for i in range(2)])
    return q[:-1] if closed else q


def _thin(x, gap):
    out = []
    for v in x:
        if not out or v - out[-1] > gap:
            out.append(v)
    return np.array(out)
