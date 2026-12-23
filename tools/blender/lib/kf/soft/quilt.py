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
from mathutils.bvhtree import BVHTree
from mathutils.geometry import delaunay_2d_cdt
from mathutils.kdtree import KDTree

from .base import detail_of
from .shell import Curve, box_outline, frames, inset, inside, sweep, unit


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

APART = 37.13       # running length between two lines of a Net, longer than any seam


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
            s.append(APART * i + np.r_[0, np.cumsum(np.linalg.norm(d, axis=1))[:-1]])
            who.append(np.full(len(d), i))
        self.A, self.D, self.s, self.who = (np.concatenate(x) for x in (A, D, s, who))
        self.L2 = np.maximum((self.D ** 2).sum(1), 1e-18)
        # Dense quilting: only look at the four segments with the nearest middles.
        self.tree = None
        if len(self.A) > 400 and self.L2.max() < .015 ** 2:
            self.tree = KDTree(len(self.A))
            for i, m in enumerate(self.A + self.D / 2):
                self.tree.insert((m[0], m[1], 0), i)
            self.tree.balance()

    def query(self, Q, but=None):
        """Distance, signed side (+ right of the walk), arc length and foot of the nearest line.
        `but` leaves out one line per point (array of owners)."""
        n = len(Q)
        if self.tree is not None and but is None:
            k = np.array([[h[1] for h in self.tree.find_n((x, y, 0), 4)] for x, y in Q])
            A, D, L2 = self.A[k], self.D[k], self.L2[k]
            w = Q[:, None] - A
            t = np.clip((w * D).sum(-1) / L2, 0, 1)
            c = A + t[..., None] * D
            d2 = ((Q[:, None] - c) ** 2).sum(-1)
            i, j = np.argmin(d2, 1), np.arange(n)
            side = np.where(D[j, i, 0] * w[j, i, 1] - D[j, i, 1] * w[j, i, 0] > 0, -1., 1.)
            return np.sqrt(d2[j, i]), side, self.s[k[j, i]] + t[j, i] * np.sqrt(L2[j, i]), c[j, i]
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
    dirt: tuple = (.62, .56, .48)     # tint at the bottom of a valley
    seed: int = 1
    flip: bool = False                # the base normal points into the foam
    shift: tuple = (0., 0.)           # moves the grain, so neighbours differ
    holes: list = field(default_factory=list)     # outlines of openings, with the same soft edge

    def __post_init__(self):
        self.rims = [_loop(self.outline)] + [_loop(h)[::-1] for h in self.holes]     # the cloth lies left of every rim
        self._rim = Net(self.rims, [True] * len(self.rims))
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
            if seam.fold:       # thread shadow and dust sit on the low side of a lip
                dirt = np.maximum(dirt, 1.6 * seam.dirt * np.where(side > 0, np.exp(-d / .0006), np.exp(-d / .0017)))
            else:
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
        ins = inside(Q, self.rims[0])
        for h in self.rims[1:]:
            ins &= ~inside(Q, h)
        ins |= d < 1e-7
        g = Q - foot
        on = d < 1e-6
        if on.any():
            p = np.concatenate(self.rims)
            t = np.concatenate([unit(np.roll(r, -1, 0) - np.roll(r, 1, 0)) for r in self.rims])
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

    def pattern(self, d, rings=None):
        """Points and triangles in the pattern. `rings` are distances from the rim that get a row of points."""
        R = self.roll
        step = d.pick(.045, .07, .12)
        k = np.arange(1, d.pick(4, 2, 1) + 1)
        ring = R * (1 - np.cos(math.pi / 2 * k / k[-1])) if R > 1e-4 else np.zeros(0)
        ring = ring if rings is None else np.asarray(rings)
        side = d.pick([.0009, .0042, .015], [.0012, .009], [.011])
        pts, edges = [], []
        tree = _Grid(.004)

        def add(p, gap):
            """Index of a point; a point nearer than `gap` to an earlier one is that earlier one."""
            i = tree.near(p, gap)
            if i is None:
                i = len(pts)
                pts.append(tuple(p)); tree.put(p, i)
            return i

        # 1. The rims, with extra points where seams run over them.
        marks = [[0.] for _ in self.rims]
        length = []
        for i, r in enumerate(self.rims):
            c = np.r_[0, np.cumsum(np.linalg.norm(np.roll(r, -1, 0) - r, axis=1))]
            length.append(c)
            marks[i] += list(c[:-1][np.abs(_turning(r)) > .02])
        lines = []
        for seam in self.seams:
            q = _dense(seam.line, seam.closed, .004)
            e, _ = self.edge(q)
            for first, last in _runs(e > -1e-6):
                if last - first < 2:
                    continue
                part, gap = q[first:last].copy(), e[first:last]
                ends = []
                for j in (0, -1):
                    ends.append(None)
                    if not seam.closed and gap[j] < .006:
                        _, _, at, foot = self._rim.query(part[[j]])
                        ends[-1] = part[j] = foot[0]
                        i, x0 = int(at[0] // APART), at[0] % APART
                        marks[i] += [x0] + [x0 + t * x for x in side for t in (-1, 1)]
                lines.append((seam, part, np.r_[0, np.cumsum(np.linalg.norm(np.diff(part, axis=0), axis=1))], ends))
        self._loops = []
        for r, c, mark in zip(self.rims, length, marks):
            closed = np.concatenate([r, r[:1]])
            mark = _thin(np.unique(np.mod(np.round(mark, 6), c[-1])), .00055)
            loop = []
            on = lambda x: self.surface(*(np.interp(np.mod(x, c[-1]), c, closed[:, i]) for i in range(2)))
            for a, b in zip(mark, np.r_[mark[1:], c[-1] + mark[0]]):
                x = on(np.array([a, (a + b) / 2, b]))
                sag = np.linalg.norm(x[1] - (x[0] + x[2]) / 2)             # the rim bends with the surface
                m = max(1, int(math.ceil((b - a) / step)), int(math.ceil(math.sqrt(sag / d.pick(.0007, .002, .006)))))
                loop += [a + (b - a) * j / m for j in range(m)]
            loop = np.mod(np.array(loop), c[-1])
            ids = [add(p, 1e-5) for p in np.column_stack([np.interp(loop, c, closed[:, i]) for i in range(2)])]
            ids = [i for i, j in zip(ids, ids[1:] + ids[:1]) if i != j]
            edges += list(zip(ids, ids[1:] + ids[:1]))
            self._loops.append(ids)

        # 2. Seams and their shoulders.
        everything = Net([q for _, q, *_ in lines], [seam.closed for seam, *_ in lines]) if lines else None
        for who, (seam, q, s, ends) in enumerate(lines):
            L = s[-1]
            stride = self._stride(q, s, d, seam.bold)
            t = [0., L]
            if ends[0] is not None:
                t += [x for x in ring if x < L / 2]
            if ends[1] is not None:
                t += [L - x for x in ring if x < L / 2]
            t = np.unique(np.round(t, 6))
            full = []
            for a, b in zip(t[:-1], t[1:]):
                full += stride(a, b)
            full = np.array(full + [L])
            line = np.column_stack([np.interp(full, s, q[:, i]) for i in range(2)])
            tangent = unit(np.gradient(line, axis=0)) if len(line) > 2 else np.repeat(unit(line[-1:] - line[:1]), len(line), 0)
            across = np.column_stack([tangent[:, 1], -tangent[:, 0]])
            chain = [add(p, .0004) for p in line]
            if seam.closed:
                chain.append(chain[0])
            edges += [(a, b) for a, b in zip(chain, chain[1:]) if a != b]
            for off in side if seam.bold else d.pick([.0035], [.005], []):
                if off > seam.reach * 2.2 or d.far and seam.depth < .006:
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
        for ids, x in [(ids, x) for ids in self._loops for x in ring]:
            base = np.array([pts[i] for i in ids])
            _, g = self.edge(base)
            row = base + g * x
            e, _ = self.edge(row)
            chain = [add(p, max(.0006, min(x * .35, .004))) if abs(y - x) < x * .06 + 1e-5 else None for p, y in zip(row, e)]
            edges += [(a, b) for a, b in zip(chain, chain[1:] + chain[:1]) if a is not None and b is not None and a != b]

        # 4. Open cloth: a fine grid where the seat bends, a wide one where it is flat.
        lo, hi = self.rims[0].min(0), self.rims[0].max(0)
        for size in (step / 2, step):
            nx, ny = (max(1, int(math.ceil(w / size))) for w in hi - lo)
            grid = np.stack(np.meshgrid(lo[0] + (np.arange(nx) + .5) * (hi[0] - lo[0]) / nx,
                                        lo[1] + (np.arange(ny) + .5) * (hi[1] - lo[1]) / ny), -1).reshape(-1, 2)
            grid = grid[self.edge(grid)[0] > R + size * .3]
            if size < step and len(grid):
                grid = grid[self._bend(grid) > 8 * d.pick(.0012, .003, .012) / (step * .8) ** 2]
            for p in grid:
                if tree.near(p, size * .55) is None:
                    add(p, 0.)
        v, _, f, source, *_ = delaunay_2d_cdt([Vector(p) for p in pts], edges, [], 0, 1e-6)
        self._map = {o: i for i, orig in enumerate(source) for o in orig}
        Q, T = np.array([tuple(p) for p in v]), np.array([tuple(t) for t in f if len(t) == 3], int)
        mid = Q[T].mean(1)
        ok = inside(mid, self.rims[0])
        for h in self.rims[1:]:
            ok &= ~inside(mid, h)
        return Q, T[ok]

    def _bend(self, q, h=.018):
        """Curvature of the base surface (1/m) at pattern points."""
        c = self.surface(q[:, 0], q[:, 1])
        out = np.zeros(len(q))
        for x, y in ((h, 0), (0, h)):
            two = self.surface(q[:, 0] + x, q[:, 1] + y) + self.surface(q[:, 0] - x, q[:, 1] - y) - 2 * c
            out = np.maximum(out, np.linalg.norm(two, axis=1) / h ** 2)
        return out

    def _stride(self, q, s, d, bold=True):
        """Function (a, b) -> samples along a seam: close together where it bends in space, far apart where it is straight."""
        k = max(1, int(.012 / max(s[1] - s[0], 1e-6)))
        P = self.surface(q[:, 0], q[:, 1])
        i = np.arange(len(q))
        a, c = P[np.maximum(i - k, 0)], P[np.minimum(i + k, len(q) - 1)]
        span = np.maximum(np.linalg.norm(c - a, axis=1) / 2, 1e-4)
        bend = np.linalg.norm(a + c - 2 * P, axis=1) / span ** 2
        bend[:k], bend[-k:] = bend[min(k, len(q) - 1)], bend[-min(k + 1, len(q))]
        loose = 1. if bold else 2.6       # quilting lines may be a little more angular than single seams
        want = np.clip(np.sqrt(8 * loose * d.pick(.0006, .0020, .0060) / np.maximum(bend, 1e-3)), d.pick(.009, .016, .03), d.pick(.075, .12, .25))
        want = np.minimum(want, s[-1] / 3)
        done = np.r_[0, np.cumsum(np.diff(s) * (1 / want[1:] + 1 / want[:-1]) / 2)]

        def between(a, b):
            x, y = np.interp([a, b], s, done)
            m = max(1, int(math.ceil(y - x - .05)))
            return list(np.interp(np.linspace(x, y, m + 1)[:-1], done, s))
        return between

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
        self.edge_points = [Q[[self._map[i] for i in ids]] for ids in self._loops]
        self.cloth = Cloth(Q, T, P, N)
        for seam in self.seams:
            if seam.welt:
                self._piping(shell, seam, d)
            if seam.thread and d.near:
                for off in seam.thread:
                    self._thread(shell, seam, off)
        return shell

    def _piping(self, shell, seam, d):
        q = _dense(seam.line, seam.closed, d.pick(.022, .035, .08))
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
            stitches(shell, self.cloth.at, q, seam.pitch)
        else:
            stitches(shell, self.cloth.at, q, seam.pitch, seam.pitch * .72, flat=True)

    def topstitch(self, shell, line, pitch=.0085, length=.0062, mat='thread'):
        """A row of thread along any pattern line, after sew()."""
        stitches(shell, self.cloth.at, _dense(line, False, .004), pitch, length, mat=mat)

    def rim_ring(self, which=0):
        """Points, normals and pattern points along a rim (0 is the outside, 1.. are the holes), first point repeated."""
        q = self.edge_points[which] if hasattr(self, 'edge_points') else self.rims[which]
        q = np.concatenate([q, q[:1]])
        P, N, *_ = self.place(q)
        return P, N, q

    def smooth_rim(self, detail='near', which=0):
        """Like rim_ring, but without the notches of the seams and with few points: bands and cords run straight on."""
        r = self.rims[which]
        c = np.r_[0, np.cumsum(np.linalg.norm(np.roll(r, -1, 0) - r, axis=1))]
        gap = detail_of(detail).pick(.03, .05, .12)
        turn = np.abs(_turning(r))
        # Corners keep their points, straight runs get one every `gap`.
        keep, last, bent = [0], 0., 0.
        for i in range(1, len(r)):
            bent += turn[i]
            if bent > detail_of(detail).pick(.16, .30, .60) or c[i] - last > gap:
                keep.append(i)
                last, bent = c[i], 0.
        t = []
        for a, b in zip(c[keep], np.r_[c[keep][1:], c[-1]]):
            m = max(1, int(math.ceil((b - a) / gap)))
            t += [a + (b - a) * j / m for j in range(m)]
        ring = np.concatenate([r, r[:1]])
        q = np.column_stack([np.interp(t + [c[-1]], c, ring[:, i]) for i in range(2)])
        plain = Skin(self.surface, self.outline, roll=self.roll, slack=0., flip=self.flip, holes=self.holes)
        P, N, *_ = plain.place(q)
        return P, N, q

    def lining(self, q):
        """Normal of the base surface on the cloth side at pattern points."""
        n = normal_of(self.surface, q[:, 0], q[:, 1])
        return -n if self.flip else n

    def wall(self, shell, detail, height, cover=None, bulge=.004, welt=0., cord_finish=None, foot=0., which=0, floor=None, down=None):
        """Side band from a rim down (against the base normal), a little fuller in the middle. foot > 0 draws the
        lower edge in. which = 1.. lines a hole. floor: height (z) at which the band ends, for cushions that lie flat.
        down: one direction for the whole band, for covers whose rim tilts."""
        d = detail_of(detail)
        # A cord hides the little steps between the notched cloth and a clean band.
        P, N, q = self.smooth_rim(d, which) if welt or d.far else self.rim_ring(which)
        n = self.lining(q) if down is None else np.tile(-unit(np.asarray(down, float)), (len(q), 1))
        out = unit(N - n * (N * n).sum(1, keepdims=True))
        t = np.linspace(0, 1, (d.pick(5, 3, 2) if height > .04 else 1) + 1)
        swell = bulge * np.sin(math.pi * t) - foot * t
        drop = np.full(len(P), height) if floor is None else (self.surface(q[:, 0], q[:, 1])[:, 2] - self.roll - floor)
        # The band starts at the notched rim and ends level.
        level = self.surface(q[:, 0], q[:, 1]) - n * self.roll
        ease = (1 - (1 - t) ** 2)[:, None, None]
        X = (P[None] * (1 - ease) + level[None] * ease) - n[None] * (drop[None] * t[:, None])[..., None] + out[None] * swell[:, None, None]
        lean = (bulge * math.pi * np.cos(math.pi * t) - foot) / height
        M = unit(out[None] + n[None] * lean[:, None, None])
        s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
        uv = np.stack([np.broadcast_to(s, (len(t), len(s))), np.broadcast_to(-height * t[:, None], (len(t), len(s)))], -1)
        shade = np.broadcast_to((1 - .35 * t ** 3)[:, None], uv.shape[:2])
        shell.grid(X, M, uv + np.asarray(self.shift), cover or self.cover, shade)
        for x in ([P + out * welt * .1] if welt else []):
            cord(shell, x, welt, cord_finish or cover or self.cover, d, out, True)
        return X[-1], n

    def back(self, shell, detail, thick=.05, mat='carbon', wrap=0., reach=.06, step=.004, cloth=None, panel=None, raised=.010):
        """Close the cover with a hard shell behind it: it leaves the rim and swells to `thick` behind the edge roll.
        wrap > 0: `cloth` is drawn over the edge of the shell for that width, then steps down to the shell.
        panel: closed pattern line of a middle part that stands `raised` proud with a crisp edge."""
        d = detail_of(detail)
        plain = Skin(self.surface, self.outline, roll=0., slack=0., flip=self.flip)
        line = dict(closed=True, depth=0, reach=.004, pucker=0, dirt=0)
        if wrap:
            plain.seams.append(Seam(offset_loop(self.rims[0], wrap), **line))
        ridge = Net([panel], [True]) if panel is not None and not d.far else None
        if ridge:
            plain.seams.append(Seam(panel, **{**line, 'reach': .008}))
        Q, T = plain.pattern(d, rings=d.pick([.006, .018, .045], [.008, .03], [.035]))

        def at(q):
            e = np.maximum(self.edge(q)[0], 0)
            # The shell starts on the edge of the cloth, notches and creases included.
            t = self.roll + thick * np.sqrt(1 - np.exp(-e / reach)) - self.relief(q)[0] * np.exp(-e / .014)
            if wrap:
                t = t - step * .5 * (1 + np.tanh((e - wrap) / .0012))
            if ridge:
                k = ridge.query(q)[0] * np.where(inside(q, panel), 1, -1)
                t = t + raised * .5 * (1 + np.tanh(k / .0035))
            return self.surface(q[:, 0], q[:, 1]) - self.lining(q) * t[:, None]
        k = 6e-4
        Tu, Tv = (at(Q + v) - at(Q - v) for v in (np.array([k, 0]), np.array([0, k])))
        N = unit(np.cross(Tu, Tv)) * (1 if self.flip else -1)
        rim = self.edge(Q)[0] < 1e-5
        if rim.any():           # leaves the cover without a crease
            N[rim] = unit(N[rim] * .35 + self.place(Q[rim])[1])
        slot = np.full(len(T), shell.slot(mat))
        if wrap:
            slot[self.edge(Q[T].mean(1))[0] < wrap] = shell.slot(cloth or self.cover)
        return shell.add(at(Q), N, Q, T, slot)


class Cloth:
    """The drawn cover as a map from the pattern to space, so thread lies on the triangles and not in or above them."""

    def __init__(self, Q, T, P, N):
        self.Q, self.T, self.P, self.N = Q, T, P, N
        self.tree = BVHTree.FromPolygons([(x, y, 0.) for x, y in Q], T.tolist())

    def at(self, q):
        q = np.asarray(q, float)
        k = np.array([self.tree.find_nearest((x, y, 0.))[2] for x, y in q])
        t = self.T[k]
        a, b, c = (self.Q[t[:, i]] for i in range(3))

        def area(p, r, s):
            return (r[:, 0] - p[:, 0]) * (s[:, 1] - p[:, 1]) - (r[:, 1] - p[:, 1]) * (s[:, 0] - p[:, 0])
        w = np.stack([area(q, b, c), area(a, q, c), area(a, b, q)], 1) / area(a, b, c)[:, None]
        w = np.clip(w, 0, 1)
        w /= w.sum(1, keepdims=True)
        return (self.P[t] * w[..., None]).sum(1), unit((self.N[t] * w[..., None]).sum(1))


# ---- cords and thread -----------------------------------------------------------------------------------

def cord(shell, path, radius, mat, detail='near', out=None, closed=False):
    """Piping: a cord sewn into a strip of vinyl. Only the visible two thirds are built."""
    d = detail_of(detail)
    P = np.asarray(path, float)
    n = d.pick(6, 4, 3)
    a = np.linspace(math.radians(-25), math.radians(205), n)
    sec = np.column_stack([radius * np.cos(a), radius * np.sin(a), np.cos(a), np.sin(a), radius * a])[::-1]
    if closed and not np.allclose(P[0], P[-1]):
        P = np.concatenate([P, P[:1]])
        out = np.concatenate([out, out[:1]]) if out is not None else None
    shade = np.clip(.45 + .55 * (np.sin(a[::-1]) + .35) / 1.0, .4, 1)
    return sweep(shell, sec, P, mat, ups=out, closed=closed, occ=np.broadcast_to(shade, (len(P), n)))


def stitches(shell, place, line, pitch=.0062, length=.0046, width=.0010, height=.00055, mat='thread', flat=False):
    """Real thread along a line of pattern points. place(points) gives position and normal on the cloth.
    A round stitch takes 6 triangles, a flat one 2."""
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
    for x, y, z in ((-1, -1, 0), (1, -1, 0), (1, 1, 0), (-1, 1, 0), (-.58, 0, 1), (.58, 0, 1)):
        V.append(C + ax * half * x + side * w * y * (1 if z == 0 else 0) + up * h * z - sink)
        M.append(unit(ax * x * (.7 if z == 0 else .25) + side * y + up * (.3 + z)))
    V, M = np.stack(V, 1), np.stack(M, 1)
    k = len(V)
    F = (np.array([(0, 1, 5), (0, 5, 4), (1, 2, 5), (2, 3, 4), (2, 4, 5), (3, 0, 4)])[None] + 6 * np.arange(k)[:, None, None]).reshape(-1, 3)
    uv = np.tile(np.array([(-w, -length / 2), (-w, length / 2), (w, length / 2), (w, -length / 2), (0, -.001), (0, .001)]), (k, 1))
    return shell.add(V.reshape(-1, 3), M.reshape(-1, 3), uv, F, mat, np.tile([.6, .6, .6, .6, 1, 1], k))


# ---- small helpers --------------------------------------------------------------------------------------

def _loop(line):
    """Closed outline as counter-clockwise points without the repeated end."""
    o = np.asarray(line, float)[:, :2]
    if np.allclose(o[0], o[-1]):
        o = o[:-1]
    o = o[np.linalg.norm(o - np.roll(o, 1, 0), axis=1) > 1e-6]
    area = np.sum(o[:, 0] * np.roll(o[:, 1], -1) - np.roll(o[:, 0], -1) * o[:, 1])
    return o if area > 0 else o[::-1]


def offset_loop(line, by):
    """A closed outline moved inwards. Points that would cross to the other side are dropped."""
    o = _loop(line)
    q = inset(o, by)
    d = Net([o], [True]).query(q)[0]
    return q[(d > by * .985) & inside(q, o)]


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
