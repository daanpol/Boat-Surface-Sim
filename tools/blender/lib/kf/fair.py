"""Fair curves and surfaces as plain functions (numpy only, no Blender).

    f = batten(t, values, tolerance)      the stiffest cubic spline that stays within `tolerance` of the points,
                                          like a wooden batten on the lofting floor. f(t), f(t, 1) derivative
    f = spline(t, values)                 through the points exactly (natural cubic)
    f = pchip(t, values)                  through the points, never overshoots (for widths, offsets, fades)
    fade(a, b, t)                         0 before a, 1 after b, smooth to the third derivative
    F = Field(terms, points)              fair height field y(t, z) through scattered marks

    S = Section([...knots...])            a surface S(u, z) from longitudinal lines, see below
    normal(S, u, z)                       exact unit normals of any surface function

Section surfaces. A hull is described by the lines that run along it. Each is a function z -> (x, y):

    S = Section([
        Knot(keel),                       a hard corner with the default 4 mm rounding
        Knot(bilge, smooth=True),         the section passes here without a corner
        Knot(chine, round=.006),
        Knot(sheer, round=lambda z: .02 + .05 * fade(-4, 0, z)),
        Knot(crown, smooth=True), Knot(centre)])

Between corners the section is a cubic spline, across a corner it is blended over `round` metres, so the whole
surface has a continuous normal. u is about metres of girth. S.at[k] is u at knot k, S.lines gives the u values that a
mesh needs: both ends and the middle of every rounding, plus steps no longer than asked.
"""
import math
from dataclasses import dataclass, field
from typing import Callable

import numpy as np


# ---- curves ------------------------------------------------------------------------------------------

def _basis(t, a, b, n):
    """Cubic B-spline basis (len(t), n) on n-3 equal spans of [a, b], with first and second derivative."""
    s = np.clip((np.asarray(t, float) - a) / (b - a) * (n - 3), 0, n - 3)
    i = np.minimum(s.astype(int), n - 4)
    f = s - i
    k = (n - 3) / (b - a)
    rows = np.arange(len(s))[:, None]
    cols = i[:, None] + np.arange(4)
    values = (np.stack([(1 - f) ** 3, 3 * f ** 3 - 6 * f ** 2 + 4, -3 * f ** 3 + 3 * f ** 2 + 3 * f + 1, f ** 3], 1) / 6,
              np.stack([-(1 - f) ** 2, 3 * f ** 2 - 4 * f, -3 * f ** 2 + 2 * f + 1, f ** 2], 1) / 2 * k,
              np.stack([1 - f, 3 * f - 2, -3 * f + 1, f], 1) * k * k)
    out = np.zeros((3, len(s), n))
    for d in range(3):
        out[d][rows, cols] = values[d]
    return out


class Curve:
    """A cubic B-spline t -> value. Outside its range it continues straight."""

    def __init__(self, a, b, coefficients):
        self.a, self.b, self.c = a, b, coefficients

    def __call__(self, t, d=0):
        t = np.asarray(t, float)
        flat = t.ravel()
        inside = np.clip(flat, self.a, self.b)
        B = _basis(inside, self.a, self.b, len(self.c))
        out = B[d] @ self.c
        if d == 0:
            out = out + (B[1] @ self.c) * (flat - inside).reshape(-1, *[1] * (self.c.ndim - 1))
        return out.reshape(t.shape + self.c.shape[1:])


def batten(t, values, tolerance=.002, spans=None, weights=None, pinned=()):
    """The fairest curve within `tolerance` (largest distance) of the points. `pinned`: indices to pass exactly.
    `spans` limits the freedom, default one per point up to 60."""
    t, y = np.asarray(t, float), np.asarray(values, float)
    order = np.argsort(t)
    t, y = t[order], y[order]
    flat = y.reshape(len(t), -1)
    w = np.ones(len(t)) if weights is None else np.asarray(weights, float)[order]
    w[[int(np.flatnonzero(order == p % len(t))[0]) for p in pinned]] = 1e4
    a, b = t[0], t[-1]
    n = (spans or min(60, max(4, len(t)))) + 3
    B = _basis(t, a, b, n)[0]
    # Bending energy of the third derivative: curvature may change, but only evenly.
    g = (np.arange(8 * n) + .5) / (8 * n) * (b - a) + a
    bend = np.diff(_basis(g, a, b, n)[2], axis=0) / (g[1] - g[0])
    R = bend.T @ bend * (g[1] - g[0]) * (b - a) ** 5
    A, rhs = (B * w[:, None]).T @ B / len(t), (B * w[:, None]).T @ flat / len(t)
    ridge = np.eye(n) * 1e-12

    def fit(stiffness):
        c = np.linalg.solve(A + stiffness * R + ridge, rhs)
        return c, np.abs(B @ c - flat).max()
    low, high = -16., 4.
    if fit(10. ** low)[1] < tolerance:
        for _ in range(36):
            mid = (low + high) / 2
            low, high = (mid, high) if fit(10. ** mid)[1] < tolerance else (low, mid)
    c = fit(10. ** low)[0]
    return Curve(a, b, c.reshape(n, *y.shape[1:]))


class _Hermite:
    """Piecewise cubic with given slopes."""

    def __init__(self, t, y, m):
        self.t, self.y, self.m = t, y, m

    def __call__(self, t, d=0):
        t = np.asarray(t, float)
        flat = t.ravel()
        i = np.clip(np.searchsorted(self.t, flat, 'right') - 1, 0, len(self.t) - 2)
        h = self.t[i + 1] - self.t[i]
        s = (flat - self.t[i]) / h
        shape = (-1, *[1] * (self.y.ndim - 1))
        s, h = s.reshape(shape), h.reshape(shape)
        before, after = s < 0, s > 1
        q = np.clip(s, 0, 1)
        y0, y1, m0, m1 = self.y[i], self.y[i + 1], self.m[i] * h, self.m[i + 1] * h
        if d == 0:
            v = (y0 * (1 + 2 * q) * (1 - q) ** 2 + m0 * q * (1 - q) ** 2 + y1 * q * q * (3 - 2 * q) + m1 * q * q * (q - 1))
            v = v + np.where(before, m0 * s, 0) + np.where(after, m1 * (s - 1), 0)
        else:
            v = ((y1 - y0) * 6 * q * (1 - q) + m0 * (1 - q) * (1 - 3 * q) + m1 * q * (3 * q - 2)) / h
        return v.reshape(t.shape + self.y.shape[1:])


def spline(t, values):
    """Natural cubic spline through the points."""
    t, y = np.asarray(t, float), np.asarray(values, float)
    n, h = len(t), np.diff(t)
    if n == 2:
        return _Hermite(t, y, np.repeat((y[1:] - y[:1]) / h[0], 2, 0))
    A = np.zeros((n, n))
    d = np.diff(y, axis=0) / h.reshape(-1, *[1] * (y.ndim - 1))
    rhs = np.zeros_like(y)
    A[0, :2], A[-1, -2:] = (2, 1), (1, 2)
    rhs[0], rhs[-1] = 3 * d[0], 3 * d[-1]
    for i in range(1, n - 1):
        A[i, i - 1:i + 2] = 1 / h[i - 1], 2 / h[i - 1] + 2 / h[i], 1 / h[i]
        rhs[i] = 3 * (d[i - 1] / h[i - 1] + d[i] / h[i])
    return _Hermite(t, y, np.linalg.solve(A, rhs.reshape(n, -1)).reshape(y.shape))


def pchip(t, values):
    """Through the points and monotone between them."""
    t, y = np.asarray(t, float), np.asarray(values, float)
    shape = (-1, *[1] * (y.ndim - 1))
    h = np.diff(t).reshape(shape)
    d = np.diff(y, axis=0) / h
    m = np.zeros_like(y)
    m[0], m[-1] = d[0], d[-1]
    if len(t) > 2:
        w1, w2 = 2 * h[1:] + h[:-1], h[1:] + 2 * h[:-1]
        same = d[:-1] * d[1:] > 0
        with np.errstate(divide='ignore', invalid='ignore'):
            m[1:-1] = np.where(same, (w1 + w2) / (w1 / d[:-1] + w2 / d[1:]), 0)
    return _Hermite(t, y, m)


def fade(a, b, t):
    """0 at a, 1 at b, with three vanishing derivatives at both ends."""
    s = np.clip((np.asarray(t, float) - a) / (b - a), 0, 1)
    return s ** 4 * (35 - 84 * s + 70 * s ** 2 - 20 * s ** 3)


def arc_length(points):
    p = np.asarray(points, float)
    return np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]


def resample(points, step=None, n=None, closed=False):
    """Even spacing along a polyline. Corners between samples are lost: use `densify` to keep them."""
    p = np.asarray(points, float)
    if closed:
        p = np.vstack([p, p[:1]])
    s = arc_length(p)
    n = n or max(2, int(math.ceil(s[-1] / step)) + (0 if closed else 1))
    t = np.linspace(0, s[-1], n + (1 if closed else 0))[:n]
    return np.stack([np.interp(t, s, p[:, k]) for k in range(p.shape[1])], 1)


def densify(points, step, closed=False):
    """Add points on long edges, keep every given point."""
    p = np.asarray(points, float)
    q = np.vstack([p, p[:1]]) if closed else p
    out = []
    for a, b in zip(q[:-1], q[1:]):
        n = max(1, int(math.ceil(np.linalg.norm(b - a) / step)))
        out += [a + (b - a) * i / n for i in range(n)]
    return np.array(out if closed else out + [q[-1]])


def rounded(points, radius, closed=True, steps=6):
    """Polygon with circular corners. `radius` is one number or one per corner."""
    p = np.asarray(points, float)
    n = len(p)
    r = np.broadcast_to(np.asarray(radius, float), (n,))
    out = []
    for i in range(n):
        if r[i] <= 0 or (not closed and i in (0, n - 1)):
            out.append(p[i])
            continue
        a, b = p[i - 1] - p[i], p[(i + 1) % n] - p[i]
        la, lb = np.linalg.norm(a), np.linalg.norm(b)
        a, b = a / la, b / lb
        half = math.acos(np.clip(a @ b, -1, 1)) / 2
        if half > math.pi / 2 - 1e-3:
            out.append(p[i])
            continue
        reach = min(r[i] / math.tan(half), la * .49, lb * .49)
        rr = reach * math.tan(half)
        mid = (a + b) / np.linalg.norm(a + b)
        centre = p[i] + mid * rr / math.sin(half)
        start, end = p[i] + a * reach - centre, p[i] + b * reach - centre
        turn = math.pi - 2 * half
        k = max(2, int(math.ceil(steps * turn / (math.pi / 2))))
        for j in range(k + 1):
            f = j / k
            out.append(centre + (start * math.sin((1 - f) * turn) + end * math.sin(f * turn)) / math.sin(turn))
    return np.array(out)


def offset(points, distance):
    """Parallel curve of a closed 2D polygon, positive outwards. Meant for small offsets of smooth curves."""
    p = np.asarray(points, float)
    e = np.roll(p, -1, 0) - p
    area = (p[:, 0] * np.roll(p[:, 1], -1) - np.roll(p[:, 0], -1) * p[:, 1]).sum()
    n = np.stack([e[:, 1], -e[:, 0]], 1) * (1 if area > 0 else -1)
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    m = n + np.roll(n, 1, 0)
    m /= np.maximum((m * m).sum(1, keepdims=True) / 2, .25)
    return p + m * distance


class Field:
    """A fair height field from scattered measurements: y(t, z) = sum of f_k(z) * terms[k](t), every f_k a stiff spline.

        deck = Field([lambda t: t ** 0, lambda t: t ** 2, lambda t: t ** 6], points, stiffness=1e-3)
        deck(t, z)                      t is a share of the half breadth, points are rows (t, z, y) or (t, z, y, weight)

    Even powers keep both halves of a boat tangent on the centreline. Marks from photos scatter by a centimetre; a glossy
    deck shows a tenth of a millimetre. So the surface gets few degrees of freedom and `deck.error` says what is left.
    stiffness may be a function of z: high on a long foredeck, low where the sheer has a real wave. Judge it with a zebra."""

    def __init__(self, terms, points, stiffness=1e-3, spans=24, z0=None, z1=None, robust=.012):
        p = np.asarray(points, float)
        t, z, y = p[:, :3].T
        w = given = p[:, 3] if p.shape[1] > 3 else np.ones(len(p))
        self.terms, n = terms, spans + 3
        self.a, self.b = z.min() if z0 is None else z0, z.max() if z1 is None else z1
        B = _basis(z, self.a, self.b, n)[0]
        A = np.concatenate([B * f(t)[:, None] for f in terms], 1)
        g = (np.arange(8 * n) + .5) / (8 * n) * (self.b - self.a) + self.a
        bend = np.diff(_basis(g, self.a, self.b, n)[2], axis=0) / (g[1] - g[0])
        hard = np.broadcast_to(stiffness(g[1:]) if callable(stiffness) else stiffness, len(g) - 1)
        R = np.kron(np.eye(len(terms)), (bend * hard[:, None]).T @ bend * (g[1] - g[0]))
        for _ in range(12):                 # marks that disagree with their neighbours lose weight
            M = A * w[:, None]
            c = np.linalg.solve(M.T @ A + R + np.eye(len(R)) * 1e-9, M.T @ y)
            e = A @ c - y
            w = given / (1 + (e / robust) ** 2)
        self.c, self.residual = c.reshape(len(terms), n), e
        self.error = float(np.sqrt((e ** 2).mean()))

    def __call__(self, t, z):
        t, z = np.broadcast_arrays(np.asarray(t, float), np.asarray(z, float))
        q = np.clip(z.ravel(), self.a, self.b)
        B = _basis(q, self.a, self.b, self.c.shape[1])[0]
        return sum(f(t) * (B @ c).reshape(t.shape) for f, c in zip(self.terms, self.c))


# ---- surfaces ----------------------------------------------------------------------------------------

@dataclass
class Knot:
    line: Callable          # z -> (n, 2) array or a pair (x, y)
    smooth: bool = False
    round: object = .004    # metres from the corner to where the rounding starts, number or function of z
    name: str = ''


def _cardinal(q):
    """Value matrix function of the natural cubic spline through unit vectors at q."""
    return spline(q, np.eye(len(q)))


@dataclass
class Section:
    """S(u, z) -> points (n, 3) from longitudinal lines."""
    knots: list
    z0: float = None
    z1: float = None
    at: list = field(default_factory=list)

    def __post_init__(self):
        zs = [k.line for k in self.knots]
        ends = [(getattr(f, 'a', None), getattr(f, 'b', None)) for f in zs]
        self.z0 = self.z0 if self.z0 is not None else max(a for a, _ in ends if a is not None)
        self.z1 = self.z1 if self.z1 is not None else min(b for _, b in ends if b is not None)
        sample = np.linspace(self.z0, self.z1, 41)
        C = self.controls(sample)
        chord = np.linalg.norm(np.diff(C, axis=1), axis=2).mean(0)
        self.at = np.r_[0, np.cumsum(np.maximum(chord, 1e-3))]
        self.corner = [i for i, k in enumerate(self.knots) if not k.smooth or i in (0, len(self.knots) - 1)]
        self.runs = []
        for a, b in zip(self.corner[:-1], self.corner[1:]):
            q = self.at[a:b + 1] - self.at[a]
            self.runs.append((a, b, q[-1], _cardinal(q)))
        # The rounding of a corner takes this much of u on both sides.
        self.half = np.zeros(len(self.knots))
        for i in self.corner[1:-1]:
            mean = float(np.mean(self._round(i, sample)))
            room = min(self.at[i] - self.at[self.corner[self.corner.index(i) - 1]],
                       self.at[self.corner[self.corner.index(i) + 1]] - self.at[i])
            self.half[i] = min(mean, .4 * room)

    def _round(self, i, z):
        r = self.knots[i].round
        return np.asarray(r(z) if callable(r) else np.full(np.shape(z), float(r)), float)

    def controls(self, z):
        """Points of all lines at the stations: (n, knots, 2)."""
        z = np.atleast_1d(np.asarray(z, float))

        def point(line):
            p = line(z)         # an (n, 2) array or a pair (x, y)
            return np.stack(np.broadcast_arrays(*(p if isinstance(p, tuple) else np.moveaxis(p, -1, 0)), z)[:2], -1)
        return np.stack([point(k.line) for k in self.knots], 1).astype(float)

    def _run(self, r, s, C):
        """Point and derivative on run r at its own parameter s."""
        a, b, _, f = self.runs[r]
        return np.einsum('nk,nkc->nc', f(s), C[:, a:b + 1]), np.einsum('nk,nkc->nc', f(s, 1), C[:, a:b + 1])

    def _trim(self, r, end, z, C):
        """Run parameter where the rounding at one end begins."""
        a, b, length, _ = self.runs[r]
        i = b if end else a
        if i in (0, len(self.knots) - 1):
            return np.full(len(z), length if end else 0.)
        _, d = self._run(r, np.full(len(z), length if end else 0.), C)
        cut = np.minimum(self._round(i, z) / np.maximum(np.linalg.norm(d, axis=1), 1e-6), .45 * length)
        return length - cut if end else cut

    def __call__(self, u, z):
        u, z = np.broadcast_arrays(np.asarray(u, float), np.asarray(z, float))
        shape, u, z = u.shape, np.clip(u.ravel(), self.at[0], self.at[-1]), z.ravel()
        C = self.controls(z)
        out = np.zeros((len(u), 2))
        done = np.zeros(len(u), bool)
        for i in self.corner[1:-1]:
            on = np.abs(u - self.at[i]) < self.half[i]
            if not on.any():
                continue
            r = self.corner.index(i) - 1
            c, zz = C[on], z[on]
            P0, _ = self._run(r, self._trim(r, 1, zz, c), c)
            P3, _ = self._run(r + 1, self._trim(r + 1, 0, zz, c), c)
            X, h = c[:, i], .62
            t = ((u[on] - self.at[i]) / self.half[i] / 2 + .5)[:, None]
            P1, P2 = P0 + (X - P0) * h, P3 + (X - P3) * h
            out[on] = P0 * (1 - t) ** 3 + 3 * P1 * t * (1 - t) ** 2 + 3 * P2 * t * t * (1 - t) + P3 * t ** 3
            done |= on
        for r, (a, b, length, _) in enumerate(self.runs):
            lo, hi = self.at[a] + self.half[a], self.at[b] - self.half[b]
            on = ~done & (u >= lo - 1e-12) & (u <= hi + 1e-12)
            if not on.any():
                continue
            c, zz = C[on], z[on]
            s0, s1 = self._trim(r, 0, zz, c), self._trim(r, 1, zz, c)
            out[on] = self._run(r, s0 + (s1 - s0) * (u[on] - lo) / (hi - lo), c)[0]
            done |= on
        return np.concatenate([out, z[:, None]], 1).reshape(*shape, 3)

    def lines(self, step, bend=1, u0=None, u1=None):
        """u values for a mesh: ends and `bend` inner points of every rounding, steps of at most `step` between.
        `step` may be a list with one value per run."""
        steps = step if hasattr(step, '__len__') else [step] * len(self.runs)
        out = [self.at[0]]
        for r, (a, b, length, _) in enumerate(self.runs):
            lo, hi = self.at[a] + self.half[a], self.at[b] - self.half[b]
            n = max(1, int(math.ceil((hi - lo) / steps[r])))
            out += list(np.linspace(lo, hi, n + 1))
            if b != len(self.knots) - 1:
                out += list(np.linspace(hi, self.at[b] + self.half[b], bend + 2)[1:-1])
        out = np.unique(np.round(out, 9))
        lo, hi = self.at[0] if u0 is None else u0, self.at[-1] if u1 is None else u1
        return np.unique(np.r_[lo, out[(out > lo + 1e-6) & (out < hi - 1e-6)], hi])

    def u_of(self, name):
        return self.at[[k.name for k in self.knots].index(name)]


def normal(S, u, z, h=2e-5, flip=False):
    """Unit normals of any surface function, by central differences."""
    u, z = np.broadcast_arrays(np.asarray(u, float), np.asarray(z, float))
    du = S(u + h, z) - S(u - h, z)
    dz = S(u, z + h) - S(u, z - h)
    n = np.cross(du, dz)
    size = np.linalg.norm(n, axis=-1, keepdims=True)
    n = n / np.maximum(size, 1e-30)
    return -n if flip else n


def locate(S, target, axis, z, u0, u1, steps=40):
    """u where coordinate `axis` of S(u, z) equals target. The coordinate must run one way between u0 and u1."""
    target, z = np.asarray(target, float), np.asarray(z, float)
    lo, hi = np.full(target.shape, float(u0)), np.full(target.shape, float(u1))
    up = S(hi, z)[..., axis] > S(lo, z)[..., axis]
    for _ in range(steps):
        mid = (lo + hi) / 2
        above = (S(mid, z)[..., axis] > target) == up
        lo, hi = np.where(above, lo, mid), np.where(above, mid, hi)
    return (lo + hi) / 2
