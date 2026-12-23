"""marine - builders for the boats of the structures kit: hull lines, decks, houses, engines, deck gear.

    h = planing(9.8, 3.1, draft=.53, free=(1., 1.02, 1.4))     hull lines of a planing boat, `rounded(...)` of a yacht
    g.add(h.skin())                                             the outside, port and starboard
    a, b = h.inset(.02), h.inset(.2)                            lines on deck, so far inboard of the sheer
    g.add(both(bands([a, b], ['plain_deck'], S)))               strips between lines
    g.add(plate(outline, .3, 'plain_sole'), slab(...), house(...), outboard(...), rail(...))

Axes of the kit: x starboard, y up from the waterline, z aft, bow at -z, metres. Half a boat is built to starboard and
doubled with both(). Curves are dense arrays (n, 3) that run from the stern to the bow. Every builder asks lv() which
level is being built (0 near, 1 middle, 2 far), so one description of a boat gives all three.
"""
import math
import pathlib
import sys

import numpy as np

from kf.helm import geo as kernel
from st import *  # noqa: F401,F403
from st import Chunk, Geo, chunk, unit

LEVELS = (1., .5, .2)


def lv():
    k = kernel._level[-1]
    return 0 if k > .75 else 1 if k > .3 else 2


def pick(*by_level):
    """The value for the level being built; the last one holds for all coarser levels."""
    return by_level[min(lv(), len(by_level) - 1)]


def both(g):
    """A starboard piece and its mirror image. The panes of the copy keep their u to the right."""
    m = g.mirrored()
    for c in m.chunks:
        if c.mat.startswith('glass'):
            c.uv = c.uv * [-1, 1] + [c.uv[:, 0].max(), 0]
    return Geo(g.chunks + m.chunks)


def double(g):
    """A thin sheet seen from both sides."""
    return Geo(g.chunks + [Chunk(c.mat, c.P, -c.N, c.uv, c.F[:, ::-1], c.label, c.C) for c in g.chunks])


# ---- curves --------------------------------------------------------------------------------------------------

def fair(*knots):
    """Function through (t, value) knots: natural cubic, so a line drawn with it has no kink."""
    x, y = np.array(knots, float).T
    n, h = len(x), np.diff(x)
    A, b = np.eye(n), np.zeros(n)
    for i in range(1, n - 1):
        A[i, i - 1:i + 2] = h[i - 1], 2 * (h[i - 1] + h[i]), h[i]
        b[i] = 6 * ((y[i + 1] - y[i]) / h[i] - (y[i] - y[i - 1]) / h[i - 1])
    m = np.linalg.solve(A, b)

    def f(t):
        t = np.asarray(t, float)
        k = np.clip(np.searchsorted(x, t, 'right') - 1, 0, n - 2)
        a, c, s = x[k + 1] - t, t - x[k], h[k]
        return (m[k] * a ** 3 + m[k + 1] * c ** 3) / (6 * s) + (y[k] / s - m[k] * s / 6) * a + (y[k + 1] / s - m[k + 1] * s / 6) * c
    return f


def along(P, S):
    """Points of a polyline at the fractions S of its length."""
    P = np.asarray(P, float)
    s = lengths(P)
    return np.stack([np.interp(np.asarray(S) * s[-1], s, P[:, k]) for k in range(P.shape[1])], 1)


def between(P, z_aft, z_fwd):
    """The part of a stern to bow curve between two stations, with exact ends."""
    P = np.asarray(P, float)
    z = -P[:, 2]
    lo, hi = -z_aft, -z_fwd
    ends = [np.array([np.interp(v, z, P[:, k]) for k in range(3)]) for v in (lo, hi)]
    return np.concatenate([[ends[0]], P[(z > lo + 1e-6) & (z < hi - 1e-6)], [ends[1]]])


def runs():
    """Fractions for a stretch of a deck line: plates and strips that meet use the same ones."""
    n = pick(13, 8, 5)
    return 1 - (1 - np.linspace(0, 1, n)) ** 1.25


def thin(P):
    return along(P, runs()) if len(P) > 24 else np.asarray(P, float)


def lifted(P, y=None, dy=0.):
    """A copy of a curve at another height: a number for `y` puts it level, `dy` moves it."""
    Q = np.array(P, float)
    Q[:, 1] = Q[:, 1] + dy if y is None else y
    return Q


def bent(points, r, seg=None):
    """Polyline with its corners rounded, for bent tube. A point may carry its own radius: (x, y, z, r)."""
    seg = seg or pick(3, 2, 1)
    P = [np.array(p[:3], float) for p in points]
    R = [p[3] if len(p) > 3 else r for p in points]
    out = [P[0]]
    for a, b, c, rr in zip(P, P[1:], P[2:], R[1:-1]):
        u, v = unit(a - b), unit(c - b)
        angle = math.acos(np.clip(u @ v, -1, 1))
        if rr <= 0 or angle > math.pi * .97 or lv() == 2:
            out.append(b)
            continue
        d = min(rr / math.tan(angle / 2), .48 * np.linalg.norm(a - b), .48 * np.linalg.norm(c - b))
        for t in np.linspace(0, 1, seg + 1):
            out.append((1 - t) ** 2 * (b + u * d) + 2 * t * (1 - t) * b + t * t * (b + v * d))
    return np.array(out + [P[-1]])


# ---- surfaces ------------------------------------------------------------------------------------------------

def surface(f, U, V, mat, e=8e-4, stem=False):
    """Mesh of f(u, v) at the given parameters with the normals of the exact surface, so highlights do not depend on
    the number of triangles. u runs to the bow and v upwards, the outside is to starboard.
    stem: the last column lies on the centreline and is shaded as a round stem."""
    U, V = np.asarray(U, float), np.asarray(V, float)
    u, v = (x.ravel() for x in np.meshgrid(U, V, indexing='ij'))
    P = f(u, v)
    a, b = np.clip(u, e, 1 - 2.5 * e), np.clip(v, e, 1 - e)
    N = np.cross(f(a + e, b) - f(a - e, b), f(a, b + e) - f(a, b - e))
    if stem:
        N[u > 1 - 1e-9, 0] = 0
    G = P.reshape(len(U), len(V), 3)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(G[:, len(V) // 2], axis=0), axis=1))])
    w = np.concatenate([np.zeros((len(U), 1)), np.cumsum(np.linalg.norm(np.diff(G, axis=1), axis=2), 1)], 1)
    uv = np.stack([np.repeat(s[:, None], len(V), 1), w], -1)
    return chunk(mat, P, unit(N), uv, grid_faces(len(U), len(V)))


def bands(curves, mats, S, toward=(0, 1, 0), smooth=False):
    """Strips between neighbouring curves, smooth along the boat. One material per strip (None: open).
    toward: the side the strips face, one direction for all or one per strip. smooth: round across the strips too."""
    C = [along(c, S) for c in curves]
    toward = np.broadcast_to(np.asarray(toward, float), (len(mats), 3)) if np.ndim(toward) == 1 else np.asarray(toward, float)
    normals = []
    for a, b, to in zip(C, C[1:], toward):
        t = np.gradient((a + b) / 2, axis=0)
        n = np.cross(t, b - a)
        size = np.linalg.norm(n, axis=1)
        good = size > 1e-9
        n[~good] = to                                   # the two curves meet: any normal does
        n = unit(n)
        n[(n @ to) < 0] *= -1
        normals.append(n)
    g = Geo()
    for i, (a, b, m) in enumerate(zip(C, C[1:], mats)):
        if m is None:
            continue
        na = nb = normals[i]
        if smooth:
            na = unit(normals[max(i - 1, 0)] + normals[i])
            nb = unit(normals[min(i + 1, len(mats) - 1)] + normals[i])
        s = lengths(a)
        w = np.linalg.norm(b - a, axis=1)
        uv = np.stack([np.stack([s, 0 * s], 1), np.stack([s, w], 1)], 1)
        g.add(chunk(m, np.stack([a, b], 1), np.stack([na, nb], 1), uv, grid_faces(len(a), 2)))
    return g


def cut(geo, field, below=None, above=None, near=.0015):
    """Cut triangles along field(points) = 0 and paint both sides. None keeps the material, False drops the piece."""
    out = Geo()
    for c in geo.chunks:
        f = np.array(field(c.P), float)
        f[np.abs(f) < near] = 0
        P, N, uv, C = list(c.P), list(c.N), list(c.uv), None if c.C is None else list(c.C)
        made, sides = {}, {-1: [], 1: []}

        def middle(i, j):
            key = (min(i, j), max(i, j))
            if key not in made:
                k = f[i] / (f[i] - f[j])
                P.append(c.P[i] + (c.P[j] - c.P[i]) * k)
                N.append(unit(c.N[i] + (c.N[j] - c.N[i]) * k))
                uv.append(c.uv[i] + (c.uv[j] - c.uv[i]) * k)
                if C is not None:
                    C.append(c.C[i] + (c.C[j] - c.C[i]) * k)
                made[key] = len(P) - 1
            return made[key]
        for tri in c.F:
            s = f[tri]
            if (s <= 0).all() or (s >= 0).all():
                sides[-1 if s.min() < 0 else 1].append(tuple(tri))
                continue
            for keep in (-1, 1):
                q = []
                for a, b in zip(tri, np.roll(tri, -1)):
                    if f[a] * keep >= 0:
                        q.append(a)
                    if f[a] * f[b] < 0:
                        q.append(middle(a, b))
                sides[keep] += [(q[0], q[i], q[i + 1]) for i in range(1, len(q) - 1)]
        for keep, m in ((-1, below), (1, above)):
            if sides[keep] and m is not False:
                out.add(chunk(m or c.mat, P, N, uv, sides[keep], c.label, C))
    return out


def carve(geo, *fields):
    """Take away the part where all fields are above 0."""
    out, rest = Geo(), geo
    for f in fields:
        out.add(cut(rest, f, above=False))
        rest = cut(rest, f, below=False)
    return out


def repaint(geo, where, mat):
    """Other material for the triangles whose middle fulfils where(points). None takes them away."""
    g = Geo()
    for c in geo.chunks:
        on = where(c.P[c.F].mean(1))
        for k, m in ((on, mat), (~on, c.mat)):
            if k.any() and m:
                g.add(chunk(m, c.P, c.N, c.uv, c.F[k], c.label, c.C))
    return g


def warp(geo, f):
    """Bend a piece with a map of points; normals follow."""
    e, out = 1e-3, Geo()
    for c in geo.chunks:
        J = np.stack([(f(c.P + d) - f(c.P - d)) / (2 * e) for d in np.eye(3) * e], -1)
        N = np.einsum('nji,nj->ni', np.linalg.inv(J), c.N)
        out.add(chunk(c.mat, f(c.P), unit(N), c.uv, c.F, c.label, c.C))
    return out


def level(y, rise=0., z0=0., power=2.):
    """Field for cut(): height above y, a line that sweeps up by `rise` per metre^power ahead of z0."""
    return lambda P: P[:, 1] - y - rise * np.maximum(z0 - P[:, 2], 0) ** power


def plate(loop_, y, mat, holes=(), step=None, down=False):
    """Deck over an outline in plan, (x, z) points. y: height, or a function (x, z) -> height for camber and sheer."""
    V, F = fill([np.asarray(q, float) for q in (loop_, *holes)], step if lv() == 0 else None)
    x, z = V[:, 0], V[:, 1]
    h = y if callable(y) else (lambda x, z: np.full(len(x), float(y)))
    e = 1e-3
    N = unit(np.stack([-(h(x + e, z) - h(x - e, z)) / (2 * e), np.ones(len(x)), -(h(x, z + e) - h(x, z - e)) / (2 * e)], 1))
    return chunk(mat, np.stack([x, h(x, z), z], 1), -N if down else N, V, F)


def plan(P):
    """(x, z) of a curve."""
    return np.asarray(P, float)[:, [0, 2]]


def full(P):
    """Closed outline in plan from a starboard curve that runs from the stern to the bow. Dense curves are thinned."""
    p = plan(thin(P))
    q = p[::-1] * [-1, 1]
    if abs(p[-1, 0]) < 1e-6:
        q = q[1:]
    if abs(p[0, 0]) < 1e-6:
        q = q[:-1]
    return np.concatenate([p, q])


LAY = rot('x', -90)


def slab(points, top, depth, mat, r=0., bevel=.012, bseg=1, seg=None, **kw):
    """Horizontal board or cushion with rounded edges. points: (x, z[, corner radius]) seen from above, or a ready
    outline of full(). top: height of its upper face."""
    o = outline([(p[0], -p[1], *p[2:]) for p in points], r, seg or pick(4, 2, 1))
    return sheet(o, mat, depth, bevel if lv() < 2 else 0, bseg, **kw).moved(move(0, top, 0) @ LAY)


def box(x, y, z, w, h, d, mat, r=.02, seg=1, taper=1., **kw):
    """block() at a place: the middle of its foot at (x, y, z)."""
    return block(w, h, d, mat, r if lv() == 0 else 0, seg, taper, **kw).moved(move(x, y, z))


def pipe(points, r, mat, bend=.1, seg=None, caps=None, closed=False):
    """Bent tube. A curve of the hull (many points) is thinned out first."""
    if len(points) > 24:
        points = along(points, np.linspace(0, 1, pick(12, 6, 3)))
        bend = 0
    return tube(bent(points, bend), r, mat, seg or pick(6, 4, 3), closed=closed, caps=caps)


# ---- hulls ---------------------------------------------------------------------------------------------------

class Hull:
    """The outside of a boat as smooth panels f(t, v): t from the transom (0) to the stem (1), v upwards from the
    keel. `sheer` is the top edge: a function of t. Everything on board is placed by asking the hull."""

    def __init__(self, L, panels, sheer, corner=.0, bunch=1.7):
        self.L, self.panels, self.sheer, self.corner, self.bunch = L, panels, sheer, corner, bunch
        self.fine = sheer(1 - (1 - np.linspace(0, 1, 401)) ** 1.6)

    def stations(self, *n):
        """Fractions from stern to bow, closer where the bow curves and round the corners of the transom."""
        n = pick(*(n or (21, 11, 6)))
        s = 1 - (1 - np.linspace(0, 1, n)) ** self.bunch
        c = self.corner / self.L
        if c and lv() < 2:
            s = np.concatenate([np.array(pick((0, .12, .45, 1), (0, .5))) * c, s[1:]])
        return s

    def skin(self, *mats, transom=None):
        """Bottom, sides and transom. mats: one per panel from the keel up, the last one holds for the rest."""
        mats, S, g = mats or ('plain_hull_tint',), self.stations(), Geo()
        for i, (f, rows, *_) in enumerate(self.panels):
            g.add(surface(f, S, np.linspace(0, 1, pick(*rows)), mats[min(i, len(mats) - 1)], stem=True))
        return both(g).add(self.transom(transom or mats[-1]))

    def section(self, t, *rows):
        """Points of the frame at t from the keel to the sheer."""
        out = []
        for i, (f, r, *_) in enumerate(self.panels):
            v = np.linspace(0, 1, pick(*(rows or r)))
            out.append(f(np.full(len(v), t), v)[1 if i else 0:])
        return np.concatenate(out)

    def transom(self, mat):
        p = self.section(0.)
        o = np.concatenate([p, p[::-1] * [-1, 1, 1]])
        o = o[np.linalg.norm(o - np.roll(o, 1, 0), axis=1) > 1e-5]
        V, F = fill([o[:, :2]])
        near_ = np.argmin(np.linalg.norm(V[:, None] - o[None, :, :2], axis=2), 1)
        P = np.column_stack([V, o[near_, 2]])
        n = np.array([0, 0, 1.])
        lean = np.polyfit(p[:, 1], p[:, 2], 1)[0]
        return chunk(mat, P, np.tile(unit(n - [0, lean, 0]), (len(P), 1)), V, F)

    def inset(self, d, dy=0., y=None):
        """The sheer moved inwards by d (a number or a function of the fraction 0..1), from the transom to where it
        meets the centreline."""
        P = self.fine
        t = unit(np.gradient(plan(P), axis=0))
        k = np.linspace(0, 1, len(P))
        dd = d(k) if callable(d) else np.full(len(P), float(d))
        Q = P.copy()
        Q[:, 0] += t[:, 1] * dd
        Q[:, 2] -= t[:, 0] * dd
        out = np.flatnonzero(Q[1:, 0] <= 0)
        if len(out):
            i = out[0] + 1
            a = Q[i - 1, 0] / (Q[i - 1, 0] - Q[i, 0]) if Q[i - 1, 0] != Q[i, 0] else 0
            Q = np.concatenate([Q[:i], [Q[i - 1] + (Q[i] - Q[i - 1]) * a]])
        Q[-1, 0] = 0
        return lifted(Q, y, dy)

    def liner(self, d, y, gap=.07):
        """Foot of an inner side below the line inset(d): at height y, but never closer than `gap` to the skin, which
        narrows towards the water under a flared bow."""
        f = self.panels[-1][0]
        t, v = np.meshgrid(np.linspace(0, 1, 161), np.linspace(0, 1, 61), indexing='ij')
        G = f(t.ravel(), v.ravel()).reshape(161, 61, 3)
        skin = np.array([[np.interp(y, g[:, 1], g[:, k]) for k in (0, 2)] for g in G if g[0, 1] <= y])
        Q = self.inset(d, y=y)
        Q[:, 0] = np.minimum(Q[:, 0], np.maximum(np.interp(-Q[:, 2], -skin[:, 1], skin[:, 0], right=0) - gap, 0))
        end = np.flatnonzero(Q[:, 0] <= 1e-4)
        return Q[:end[0] + 1] if len(end) else Q

    def inner(self, width, sole, deck, y):
        """Inner side of the well at height y: where a seat or a step meets the wall that gunwale() built."""
        a, b = thin(self.inset(width + .015, deck - .02)), thin(self.liner(width + .015, sole))
        k = np.clip((y - sole) / (a[:, 1:2] - sole), 0, 1)
        return lifted(b + (a - b) * k, y)

    def half(self, z):
        """Half breadth at the sheer."""
        return np.interp(-np.asarray(z, float), -self.fine[:, 2], self.fine[:, 0])

    def top(self, z):
        """Height of the sheer."""
        return np.interp(-np.asarray(z, float), -self.fine[:, 2], self.fine[:, 1])

    def side(self, z, y, out=0., panel=-1):
        """Point of the topsides at station z and height y, moved outwards by `out`. Returns point and normal."""
        f = self.panels[panel][0]
        t, v = np.array([(self.L / 2 - z) / self.L]), np.array([.5])
        for _ in range(30):
            e = 1e-4
            p = f(t, v)[0]
            a = (f(np.minimum(t + e, 1), v)[0] - f(np.maximum(t - e, 0), v)[0]) / (2 * e)
            b = (f(t, np.minimum(v + e, 1))[0] - f(t, np.maximum(v - e, 0))[0]) / (2 * e)
            J = np.array([[a[2], b[2]], [a[1], b[1]]])
            d = np.linalg.lstsq(J, [z - p[2], y - p[1]], rcond=None)[0]
            t, v = np.clip(t + d[0], 0, 1), np.clip(v + d[1], 0, 1)
        n = unit(np.cross(a, b))
        return f(t, v)[0] + n * out, n

    def on_side(self, z0, z1, y0, y1, mat, out=None, nz=None, ny=2, slope=0., unit_uv=False):
        """A pane, a name or a stripe on the starboard topsides, z0 aft and z1 ahead of it. slope: how far its top
        leans ahead. Returns (starboard, port): text must not be mirrored."""
        nz, out = nz or pick(4, 2, 2), out or pick(.008, .02, .05)
        g = []
        for flip in (False, True):
            P, N, uv = [], [], []
            for i in range(nz):
                for j in range(ny):
                    a, b = i / (nz - 1), j / (ny - 1)
                    y = y0 + (y1 - y0) * b
                    p, n = self.side(z0 + (z1 - z0) * a - slope * b, y, out)
                    P.append(p), N.append(n)
                    u = 1 - a if flip else a
                    uv.append((u, b) if unit_uv else (u * abs(z1 - z0), b * (y1 - y0)))
            P, N = np.array(P), np.array(N)
            m = [-1, 1, 1] if flip else [1, 1, 1]
            g.append(chunk(mat, P * m, N * m, uv, grid_faces(nz, ny)))
        return g


def breadth(t, half, wide=.42, p=2.4, q=1.25, stern=.05):
    """Half breadth of a line in plan: full width at `wide`, closing to the stem as a superellipse. p: how long it
    stays wide, q: 1 = wedge, 2 = round bow. stern: share lost towards the transom."""
    a = np.clip((t - wide) / (1 - wide), 0, 1)
    b = np.clip((wide - t) / wide, 0, 1)
    return half * np.maximum(1 - a ** p, 0) ** (1 / q) * (1 - stern * b ** 2)


def _corner(x, t, r, L):
    """Round corners of the transom with radius r."""
    if not r:
        return x
    k = np.clip(1 - t * L / r, 0, 1)
    return x - r * (1 - np.sqrt(1 - k ** 2)) * np.clip(x / (2 * r), 0, 1)


def planing(L, B, draft, free, deadrise=22., chine=.86, rake=.95, meet=.35, flare=.09, full_=.015, stem=.05, tumble=.03,
            bow=1.45, sharp=1.12, wide=.42, flat=.06, lean=12., corner=.12, crown=0., forefoot=.55, belly=.02, hold=2.5,
            chine_mid=None, foot=1.05):
    """Hard chine hull at rest. L, B: hull length and beam at the sheer. free: height of the sheer at the transom,
    amidships and at the stem, or a list of (t, height). deadrise at the transom. chine: its beam as a share of B. rake: how far the chine meets
    the stem behind the stemhead, `meet`: how high above the water. flare: hollow of the bow sections, full_: fullness
    aft. stem: curve of the stem. bow, sharp: roundness in plan of the sheer and of the chine. lean: rake of the
    transom in degrees. corner: radius of its corners. crown: how far it bows aft. forefoot: where the keel lifts."""
    knots = [(0, free[0]), (.5, free[1]), (1, free[2])] if np.isscalar(free[0]) else list(free)
    low, high = knots[0][1], knots[-1][1]
    zt, zb = L / 2, -L / 2
    tan = math.tan(math.radians(lean))
    half_c = B / 2 * chine

    def xc(t):
        return _corner(breadth(t, half_c, wide * .9, hold - .3, sharp, .04), t, corner, L)
    y0 = -draft + (half_c * .96 - flat) * math.tan(math.radians(deadrise))
    yc = fair((0, y0), (.38, y0 + .005 if chine_mid is None else chine_mid), (.72, y0 + .34 * (meet - y0)), (1, meet))
    ys = fair(*knots)
    zc_end = zb + rake
    # The keel: level, then one curve up to where the chines meet, arriving at the slope of the stem.
    run = zt - zc_end
    a, d = np.array([zt - run * forefoot, -draft]), np.array([zc_end, meet])
    slope = unit(np.array([-rake * foot, high - meet]))
    b = np.array([a[0] - run * (1 - forefoot) * .62, -draft])
    c = d - slope * (meet + draft) * .55
    t_ = np.linspace(0, 1, 80)[:, None]
    q = a * (1 - t_) ** 3 + 3 * b * t_ * (1 - t_) ** 2 + 3 * c * t_ ** 2 * (1 - t_) + d * t_ ** 3
    keel_z, keel_y = np.concatenate([[-zt - 1], -q[:, 0]]), np.concatenate([[-draft], q[:, 1]])

    def aft(z, x, y, t):
        """Lean and crown of the transom, fading out within a fifth of the hull."""
        k = np.clip(1 - t / .2, 0, 1) ** 2
        return z - (low - y) * tan * k + crown * (1 - (x / (B / 2)) ** 2) * k

    def bottom(t, v):
        z = zt + (zc_end - zt) * t
        ky = np.interp(-z, keel_z, keel_y)
        x = (xc(t) - flat * np.clip((1 - t) * 6, 0, 1)) * v
        y = ky + (yc(t) - ky) * v - belly * 4 * v * (1 - v) * np.clip(t * 1.6 - .5, 0, 1) * np.clip((1 - t) * 8, 0, 1)
        return np.stack([x, y, aft(z, x, y, t)], -1)

    def step(t, v):
        x = xc(t) - flat * np.clip((1 - t) * 6, 0, 1) * (1 - v)
        y = yc(t) - .012 * v * np.clip((1 - t) * 6, 0, 1)
        return np.stack([x, y, aft(zt + (zc_end - zt) * t, x, y, t)], -1)

    side_ = fair((0, full_), (.35, full_), (.72, -flare * .75), (.9, -flare), (1, 0))

    def xs(t):
        return _corner(breadth(t, B / 2, wide, hold, bow, tumble), t, corner, L)

    def topsides(t, v):
        c0, c1 = xc(t), xs(t)
        a0, a1 = yc(t) - .012 * np.clip((1 - t) * 6, 0, 1), ys(t)
        e0, e1 = zt + (zc_end - zt) * t, zt + (zb - zt) * t
        k0, k1, k2 = (1 - v) ** 2, 2 * v * (1 - v), v * v
        x = k0 * c0 + k1 * ((c0 + c1) / 2 + side_(t)) + k2 * c1
        y = k0 * a0 + k1 * (a0 + a1) / 2 + k2 * a1
        z = k0 * e0 + k1 * ((e0 + e1) / 2 - stem * t ** 5) + k2 * e1
        return np.stack([np.maximum(x, 0), y, aft(z, x, y, t)], -1)

    def sheer(t):
        t = np.atleast_1d(np.asarray(t, float))
        return topsides(t, np.ones(len(t)))
    return Hull(L, [(bottom, (4, 3, 2)), (step, (2, 2, 2)), (topsides, (6, 4, 3))], sheer, corner)


def rounded(L, B, draft, free, stern_y=-.03, foot=-.12, rake=.25, wide=.45, hold=2.1, bow=1.12, stern=.14, bilge=(.86, .92, .16),
            wall_=(.45, .5, .62), lean=-14., crown=.05, sweep_=0.):
    """Round bilge hull (sailing yacht, launch, trawler). stern_y: height of the hull bottom at the transom, foot: where
    the stem starts. bilge: fullness of the bottom at the transom, amidships and ahead (1 = flat and wide).
    wall_: how far down the sides stay upright. sweep_: hollow of the stem."""
    knots = [(0, free[0]), (.5, free[1]), (1, free[2])] if np.isscalar(free[0]) else list(free)
    zt, zb, low = L / 2, -L / 2, knots[0][1]
    yk = fair((0, stern_y), (.22, stern_y - (draft + stern_y) * .62), (.5, -draft), (.8, foot - (draft + foot) * .72), (1, foot))
    ys = fair(*knots)
    k1, k2 = fair((0, bilge[0]), (.42, bilge[1]), (.8, .55 * bilge[1] + .2 * bilge[2]), (1, bilge[2])), fair((0, wall_[0]), (.5, wall_[1]), (1, wall_[2]))
    tan = math.tan(math.radians(lean))

    def f(t, v):
        x1, y0, y1 = breadth(t, B / 2, wide, hold, bow, stern), yk(t), ys(t)
        a, b, c, e = (1 - v) ** 3, 3 * v * (1 - v) ** 2, 3 * v * v * (1 - v), v ** 3
        x = b * x1 * k1(t) + c * x1 * (1 + .015 * (1 - t)) + e * x1
        y = a * y0 + b * (y0 + .06 * (y1 - y0)) + c * (y1 - (y1 - y0) * k2(t)) + e * y1
        h_ = (y - y0) / (y1 - y0)
        z = zt + (zb + rake * (1 - h_) + sweep_ * h_ * (1 - h_) - zt) * t
        k = np.clip(1 - t / .2, 0, 1) ** 2
        return np.stack([x, y, z - (low - y) * tan * k + crown * (1 - (x / (B / 2)) ** 2) * k], -1)

    def sheer(t):
        t = np.atleast_1d(np.asarray(t, float))
        return f(t, np.ones(len(t)))
    return Hull(L, [(f, (10, 6, 4))], sheer)


# ---- a boat on three levels ----------------------------------------------------------------------------------

class Draw:
    """What a boat function draws on: the triangles of one level, and what exists once for all levels."""

    def __init__(self):
        self.geo, self.wires, self.extras, self.cost = Geo(), [], {}, {}

    def add(self, g, M=None, sides=False, upto=2):
        """sides: also the mirror image. upto: coarsest level that still has this piece."""
        if lv() > upto:
            return self
        g = g if M is None else g.moved(M)
        g = both(g) if sides else g
        f = sys._getframe(1)
        line_ = (pathlib.Path(f.f_code.co_filename).name, f.f_lineno)
        self.cost[line_] = self.cost.get(line_, 0) + g.tris()
        self.geo.add(g)
        return self

    def wire(self, points, r, colour='#d8dadb', sides=False):
        """A thin line: antenna, stay, rope, fishing rod. sides: also its mirror image."""
        points = np.asarray(points, float)
        for m in ((1, 1, 1), (-1, 1, 1))[:2 if sides else 1]:
            if lv() == 0:
                self.wires.append((points * m, r, colour))
        return self

    def spot(self, kind, *places):
        """Places for things of others, [x, y, z, yaw in degrees]: fender, flag, stand, sit, line."""
        self.extras.setdefault('spots', {}).setdefault(kind, []).extend([round(float(v), 3) for v in p] for p in places)
        return self


def boat(name, draw, **extras):
    """Part of the kit from draw(Draw): the same description built three times with less detail."""
    p = part(name, float=True, **extras)
    p.cost = []                                             # triangles per line of the boat function, per level
    for i, k in enumerate(LEVELS):
        d = Draw()
        with kernel.detail(k):
            draw(d)
        p.cost.append(d.cost)
        if i:
            p.lod(i, d.geo)
            continue
        p.add(d.geo)
        for w in d.wires:
            p.wire(*w)
        p.extras.update(d.extras)
    return p


# ---- paint ---------------------------------------------------------------------------------------------------

for name_, *look in (
        ('plain_hull_tint', '#f0f1ef', .16), ('plain_gel', '#e9eae7', .22), ('plain_deck', '#dcdbd4', .55),
        ('plain_sole', '#cbc9c0', .62), ('plain_cream', '#e4dfd0', .3), ('plain_black', '#121416', .3),
        ('plain_rubber', '#1b1c1e', .75), ('plain_grey', '#8d9296', .4), ('plain_dark', '#2b2f33', .5),
        ('plain_foul_blue', '#1c3552', .8), ('plain_foul_black', '#17191b', .8), ('plain_foul_red', '#6a2820', .8),
        ('plain_boot', '#14181c', .3), ('plain_cowl', '#e8eaea', .2), ('plain_cowl_black', '#15171a', .22),
        ('plain_vinyl', '#e3ded2', .5), ('plain_vinyl_tan', '#b59a78', .5), ('plain_vinyl_grey', '#7e8184', .5),
        ('plain_teak', '#a07b52', .7), ('plain_void', '#0c0f11', .9), ('plain_varnish', '#7c3a14', .12), ('plain_orange', '#e2571e', .5), ('plain_collar', '#3b4046', .7), ('light_blue', '#2f62d8', .3), ('light_red', '#d8362f', .3), ('plain_hull_dark', '#22303f', .18), ('plain_stripe_tint', '#e9e9e6', .3), ('plain_panel_tint', '#eceded', .25),
        ('fabric_navy', '#1d2c47', .85), ('fabric_tint', '#e9e9e6', .85), ('fabric_sand', '#b9a684', .85), ('plain_mast', '#d3d6d8', .35), ('metal_tube', '#c6cacc', .38, 1), ('plain_carpet', '#77746f', .9), ('plain_vinyl_dark', '#3a3d41', .5), ('metal_steel', '#c9cdd0', .22, 1), ('metal_alu', '#b4b8bb', .42, 1), ('metal_gold', '#a98544', .35, 1),
        ('glass_dark', '#10191f', .05), ('glass_smoke', '#1b2327', .05)):
    mat(name_, *look)


# ---- turned and lofted things --------------------------------------------------------------------------------

def egg(y, z0, z1, x, p=3., n=16):
    """Closed ring in plan between z0 (front) and z1 with half width x. p: 2 = ellipse, 4 and more = rounded box."""
    a = 2 * math.pi * (np.arange(n) + .5) / n
    c, s = np.cos(a), np.sin(a)
    k = 2 / p
    return np.stack([x * np.sign(c) * np.abs(c) ** k, np.full(n, float(y)), (z0 + z1) / 2 + (z1 - z0) / 2 * np.sign(s) * np.abs(s) ** k], 1)


def tower(rings, mat, top=True, bottom=False, sharp=()):
    """Skin over closed rings from the bottom up, shaded round. sharp: numbers of rings that stay an edge."""
    R = np.asarray(rings, float)
    g, start = Geo(), 0
    for stop in [*sorted(sharp), len(R) - 1]:
        part_ = R[start:stop + 1]
        q = patch(np.swapaxes(part_, 0, 1), mat, wrap_u=True)
        c = q.chunks[0]
        out = c.P - np.repeat(part_.mean(1)[None], R.shape[1] + 1, 0).reshape(-1, 3)
        if np.sum(out * c.N) < 0:
            q = chunk(mat, c.P, -c.N, c.uv, c.F)
        g.add(q)
        start = stop
    for on, r, up in ((top, R[-1], 1), (bottom, R[0], -1)):
        if on:
            c = r.mean(0)
            F = [(len(r), i, (i + 1) % len(r)) for i in range(len(r))]
            V = np.concatenate([r, [c]])
            n = unit(np.cross(r[1] - r[0], r[len(r) // 3] - r[0]))
            g.add(chunk(mat, V, np.tile(n * (up if n[1] > 0 else -up), (len(V), 1)), V[:, [0, 2]], F))
    return g


def turned(profile, mat, pos=(0, 0, 0), axis='y', seg=None, **kw):
    """lathe() standing on an axis: profile in (radius, height)."""
    M = {'y': LAY, 'x': rot('y', 90), 'z': np.eye(4)}[axis]
    return lathe(profile, mat, seg or pick(12, 8, 5), **kw).moved(move(*pos) @ M)


# ---- cabins, consoles, hard tops -----------------------------------------------------------------------------

class Ring:
    """Outline of a cabin at one height, seen from above, as a function of U: 0..1 the front from the centreline to the
    side, 1..2 the side from front to back, 2..3 the back to the centreline. y: height, or a function of z.
    w: half width, one number or several spaced from front to back. nose, tail: (depth of the curved end, boxiness)."""

    def __init__(self, y, z0, z1, w, nose=(.12, 3.), tail=(.08, 3.)):
        w = np.atleast_1d(np.asarray(w, float))
        w = np.repeat(w, 2) if len(w) == 1 else w
        a = np.linspace(0, math.pi / 2, 49)

        def end(half, depth, p):
            return np.stack([half * np.sin(a) ** (2 / p), depth * (1 - np.cos(a) ** (2 / p))], 1)
        f, b = end(w[0], *nose), end(w[-1], *tail)[::-1]
        f[:, 1] += z0
        b[:, 1] = z1 - b[:, 1]
        z = np.linspace(f[-1, 1], b[0, 1], len(w))
        s = np.stack([w, z], 1) if len(w) == 2 else spline(np.stack([w, z], 1), 33)
        self.y, self.runs = y, (f, s, b)

    def __call__(self, U):
        U = np.asarray(U, float)
        out = np.empty((len(U), 3))
        for k, run in enumerate(self.runs):
            on = (U >= k) & (U <= k + 1)
            q = along(run, U[on] - k)
            y = self.y(q[:, 1]) if callable(self.y) else np.full(on.sum(), self.y)
            out[on] = np.stack([q[:, 0], y, q[:, 1]], 1)
        return out

    def at_z(self, z):
        """U of the side at station z."""
        s = self.runs[1]
        t = lengths(s) / lengths(s)[-1]
        return 1 + float(np.interp(z, s[:, 1], t))

    def at_x(self, x):
        """U of the back at distance x from the centreline."""
        b = self.runs[2][::-1]
        t = lengths(b) / lengths(b)[-1]
        return 3 - float(np.interp(x, b[:, 0], t))


class House:
    """Walls between rings, from the bottom up. Windows are parts of a wall, so nothing lies on top of anything."""

    def __init__(self, *rings):
        self.rings = rings

    def wall(self, i, mat, panes=(), glass='glass_dark', post=None, to=None, inside=False):
        """The wall from ring i up to ring `to` (i + 1), both sides. panes: ('front', a, b) in fractions from the
        centreline, ('side', z0, z1[, z0 at the top, z1 at the top]) in metres, ('back', x0, x1).
        post: material of narrow gaps between panes. inside: turn it to face inwards."""
        lo, hi = self.rings[i], self.rings[i + 1 if to is None else to]
        marks = []
        for where, a, b, *up in panes:
            c, d = up or (a, b)
            if where == 'front':
                marks.append(((a, c), (b, d)))
            elif where == 'side':
                marks.append(((lo.at_z(a), hi.at_z(c)), (lo.at_z(b), hi.at_z(d))))
            else:
                marks.append(((lo.at_x(b), hi.at_x(d)), (lo.at_x(a), hi.at_x(c))))
        marks.sort()
        runs, end = [], (0., 0.)
        for a, b in marks:
            if a[0] > end[0] + 1e-6 or a[1] > end[1] + 1e-6:
                runs.append((end, a, post if post and end[0] > 0 and a[0] - end[0] < .13 else mat))
            runs.append((a, b, glass))
            end = b
        if end[0] < 3 - 1e-6:
            runs.append((end, (3., 3.), mat))
        g = Geo()
        for a, b, m in runs:
            g.add(self._run(lo, hi, a, b, m, inside))
        return both(g)

    @staticmethod
    def _run(lo, hi, a, b, mat, inside):
        curved = pick(np.array([.3, .55, .72, .84, .93]), np.array([.55, .85]), np.array([.7]))
        steps = np.concatenate([[1.], curved, 2 + (1 - curved), [2.]] + ([np.linspace(1, 2, 7)[1:-1]] if len(lo.runs[1]) > 2 and lv() < 2 else []))
        steps = steps[(steps > a[0] + .02) & (steps < b[0] - .02)] if b[0] - a[0] > .02 else np.zeros(0)
        U0 = np.sort(np.concatenate([[a[0]], steps, [b[0]]]))
        k = (U0 - a[0]) / max(b[0] - a[0], 1e-9)
        U1 = a[1] + (b[1] - a[1]) * k
        U1[1:-1] = np.where(np.abs(a[1] - a[0]) + np.abs(b[1] - b[0]) < 1e-9, U0[1:-1], U1[1:-1])
        P, Q = lo(U0), hi(U1)

        def tangent(ring, U):
            e = 1e-3
            u0, u1 = np.maximum(U - e, np.where(U > 1.0005, np.floor(U - 1e-6), 0)), np.minimum(U + e, 3)
            t = unit(ring(u1) - ring(u0))
            t[U <= 1e-9], t[U >= 3 - 1e-9] = (1, 0, 0), (-1, 0, 0)
            return t
        up = Q - P
        n0, n1 = np.cross(up, tangent(lo, U0)), np.cross(up, tangent(hi, U1))
        s = lengths((P + Q) / 2)
        h = np.linalg.norm(up, axis=1)
        G = np.stack([P, Q], 1)
        N = np.stack([unit(n0), unit(n1)], 1)
        N *= np.sign(np.sum(N[..., [0, 2]] * (G - [0, 0, (lo.runs[1][0, 1] + lo.runs[1][-1, 1]) / 2])[..., [0, 2]])) or 1
        uv = np.stack([np.stack([s[-1] - s, 0 * s], 1), np.stack([s[-1] - s, h], 1)], 1)
        return chunk(mat, G, -N if inside else N, uv, grid_faces(len(U0), 2))

    def cap(self, mat, i=-1, crown=.04, down=False, flat_=False):
        """Roof over a ring, higher by `crown` along the middle."""
        U = np.array(pick([0, .3, .55, .72, .84, .93, 1, 1.33, 1.66, 2, 2.07, 2.16, 2.28, 2.45, 2.7, 3],
                          [0, .55, .85, 1, 1.5, 2, 2.15, 2.45, 3], [0, .7, 1, 2, 2.3, 3]), float)
        p = self.rings[i](U)
        w = max(p[:, 0].max(), 1e-6)
        k = np.array([1, 0] if flat_ else pick([1, .66, .33, 0], [1, .5, 0], [1, 0]), float)
        G = np.stack([np.stack([p[:, 0] * a, p[:, 1] + crown * ((p[:, 0] / w) ** 2 * (1 - a * a)), p[:, 2]], 1) for a in k], 1)
        n = np.stack([2 * crown * G[..., 0] / w ** 2, np.ones(G.shape[:2]), 0 * G[..., 0]], -1)
        return both(chunk(mat, G, unit(n) * (-1 if down else 1), G[..., [0, 2]], grid_faces(len(U), len(k))))


def board(z0, z1, w, y, thick, mat, under=None, nose=(.35, 3.), tail=(.2, 3.5), crown=.05, edge=.03, lip=None):
    """Hard top, roof or table: a thin body with rounded edge. y: height of its edge line. under: colour below."""
    def ring(h, d):
        ww = np.atleast_1d(w) - d
        return Ring(h, z0 + d, z1 - d, ww, nose, tail)
    if lv() == 2:
        h = House(ring(y - thick / 2, 0), ring(y + thick / 2, 0))
        return h.wall(0, lip or mat).add(h.cap(mat, crown=crown)).add(h.cap(under or mat, 0, 0, down=True))
    h = House(ring(y - thick / 2, edge), ring(y - thick * .1, 0), ring(y + thick * .15, 0), ring(y + thick / 2, edge))
    g = h.wall(0, under or mat).add(h.wall(1, lip or mat)).add(h.wall(2, mat))
    return g.add(h.cap(mat, crown=crown)).add(h.cap(under or mat, 0, crown * .6, down=True, flat_=True))


# ---- engines -------------------------------------------------------------------------------------------------

# Rings of a modern big outboard: height, front, back, half width, boxiness, height of the crest of the hood.
COWL = ((-.62, .22, .60, .085, 3, 0), (-.40, .20, .68, .16, 3.6, 0), (-.12, .19, .78, .235, 4.4, 0), (.03, .06, .83, .285, 4.8, 0),
        (.30, .02, .885, .30, 5, .03), (.47, .035, .87, .288, 5, .10), (.575, .085, .80, .25, 4.6, .17), (.62, .17, .71, .185, 4, .175))


def outboard(cowl='plain_cowl', leg='plain_grey', spine=None, tilt=0., size=1.):
    """Outboard engine of about 300 hp at size 1. Origin: top edge of the transom at the back, engine at +z.
    spine: colour of the band over the hood and down the back. tilt: degrees the leg is swung up out of the water."""
    rings = []
    for y, a, b, x, p, roof in [COWL[i] for i in pick(range(8), (0, 2, 3, 4, 6, 7), (0, 3, 6))]:
        r = egg(y, a, b, x, p, pick(12, 8, 4))
        u = (r[:, 2] - a) / (b - a)
        r[:, 1] += roof * np.minimum(u / .6, (1 - u) / .4)
        rings.append(r)
    g = tower(rings, cowl, sharp=(3,) if lv() == 0 else ())
    if spine and lv() < 2:
        for side in (1, -1):
            g = cut(g, lambda P: P[:, 0] * side - .09)
        g = repaint(g, lambda M: (np.abs(M[:, 0]) < .09) & (M[:, 2] > .5 - .25 * M[:, 1]) & (M[:, 1] > -.45), spine)
    if lv() < 2 and tilt < 20:                                  # the rest is under water
        g.add(tower([egg(y, .25, .55, .04, 2.2, 6) for y in (-.95, -.62)], leg, top=False))
    elif lv() < 2:
        g.add(slab([(.03, .12), (.15, .36), (.13, .76), (-.13, .76), (-.15, .36), (-.03, .12)], -.63, .02, leg, bevel=0, back=True))
        g.add(tower([egg(y, a, b, x, 2.2, pick(8, 6)) for y, a, b, x in (
            (-1.13, .46, .54, .008), (-.98, .32, .57, .02), (-.90, .26, .58, .05), (-.80, .31, .54, .03), (-.64, .25, .55, .04))], leg, top=False))
        g.add(turned([(0, .16), (.045, .22), (.07, .34), (.068, .54), (.05, .68), (0, .70)], leg, (0, -.90, 0), 'z', pick(10, 6)))
        blade = sheet([(.03, .0), (.12, .035), (.19, .02), (.2, -.03), (.14, -.075), (.03, -.05)], 'metal_steel', .006, 0, back=True)
        for i in range(3):
            g.add(blade, move(0, -.90, .62) @ rot('z', 120 * i) @ rot('x', 28))
    out = g.moved(scale(size) @ move(0, 0, .03) @ rot('x', -tilt) @ move(0, 0, -.03))
    if lv() < 2:                                                # clamp and swivel bracket stay on the transom
        b = both(box(.13, -.40, .05, .035, .43, .10, 'plain_dark', 0)).add(box(0, -.36, .11, .2, .34, .13, 'plain_dark', 0))
        out.add(b, scale(size))
    return out


# ---- gear ----------------------------------------------------------------------------------------------------

def cleat(pos, yaw=0., mat='metal_steel', size=.24):
    """Mooring cleat along z."""
    if lv():
        return Geo()
    g = tube([(0, .055, -size / 2), (0, .055, size / 2)], .013, mat, 4).add(box(0, 0, 0, .025, .05, size * .4, mat, 0, bottom=False))
    return g.moved(move(*pos) @ rot('y', yaw))


def pipes(d, lines, r=.025, colour='#c3c7ca', bend=0., sides=True):
    """Thin pipe work as lines: rails, towers, frames. The engine draws them as round bars that never flicker."""
    for p in lines if lv() == 0 else ():
        d.wire(bent(p, bend, 3) if bend else p, r, colour, sides)


def seat(w=.52, mat='plain_vinyl', back=.62, depth=.5, lean=14, base=None, arms=True):
    """Helm chair or bench: cushion and back rest, origin at the front edge of the cushion's underside, facing -z."""
    g = slab([(-w / 2, 0), (w / 2, 0), (w / 2, depth), (-w / 2, depth)], .13, .13, mat, .07, .035, seg=pick(2, 1))
    b = sheet(rect(w, back, .1 if lv() == 0 else .04, pick(2, 1)), mat, .11, .035 if lv() < 1 else 0, 1, back=True)
    g.add(b, at((0, .08 + back / 2, depth - .01), lean))
    if arms and lv() == 0:
        g.add(both(box(w / 2 + .03, .27, depth * .55, .05, .05, depth * .7, mat, 0)))
    if base:
        g.add(box(0, -.28, depth * .55, w * .5, .28, depth * .6, base, .02, bottom=False))
    return g


def whip(d, pos, length, lean=(0, 0), r=.011, colour='#e8eaea'):
    """Radio antenna: a line with a foot."""
    p = np.asarray(pos, float)
    d.wire([p, p + np.array([lean[0], 1, lean[1]]) * length], r, colour)
    if lv() == 0:
        d.add(turned([(.022, 0), (.02, .10), (.012, .16)], 'metal_steel', pos, seg=6))


def rods(d, spots, length=2.0, lean=(0, .32), colour='#20252b'):
    """Fishing rods standing in holders."""
    for p in spots:
        p = np.asarray(p, float)
        t = np.array([-.06, .3, .6, .82, 1.])[:, None] * length
        d.wire(p + t * [lean[0], 1, lean[1]] + (t / length) ** 3 * [lean[0] * .3, -.05 * length, lean[1] * .4 * length], .009, colour)
        if lv() == 0:
            d.add(turned([(.0, -.05), (.035, -.03), (.035, .03), (0, .05)], 'metal_gold', p + np.array([.0, .14, .05]), 'x', 6))


def holder(pos, lean=25, length=.24, mat='plain_gel', yaw=0.):
    """Rod holder tube."""
    if lv():
        return Geo()
    return tube([(0, 0, 0), (0, length, 0)], .026, mat, 6, caps=None).moved(move(*pos) @ rot('y', yaw) @ rot('x', lean))


def radar_dome(pos, r=.3, mat='plain_gel'):
    return turned([(r * .55, 0), (r * .98, .05), (r, .12), (r * .86, .21), (r * .45, .245), (0, .25)], mat, pos, seg=pick(14, 8, 5), smooth=50)


def radar_bar(pos, yaw=25., w=1.2, mat='plain_gel'):
    """Open array radar."""
    g = turned([(.17, 0), (.16, .08), (.10, .20), (.09, .24)], mat, pos, seg=pick(12, 6, 4), smooth=50)
    return g.add(box(0, .24, 0, w, .10, .13, mat, .03), move(*pos) @ rot('y', yaw))


def anchor(pos, tilt=20.):
    """Plough anchor hanging in its roller, shank along z."""
    if lv() == 2:
        return Geo()
    g = bar((0, 0, .5), (0, .02, 0), .02, .05, 'metal_alu')
    for s in (1, -1):
        g.add(double(chunk('metal_alu', [(0, .02, -.02), (0, -.16, .30), (s * .16, -.07, .26)], [[s * .5, -.8, 0]] * 3, [(0, 0), (.3, 0), (.3, .2)], [[0, 1, 2]])))
    return g.moved(move(*pos) @ rot('x', tilt))


def rail(d, path, height, posts, r=.0145, lean=0., mid=(), colour='#d3d6d8', sides=True, ends=True):
    """Hand rail or guard line on posts above a curve on deck, as lines. lean: how far the top stands inboard. mid:
    further lines at these shares of the height. ends: the rail comes down to the deck at both ends."""
    if lv():
        return                                              # lines exist once for all levels
    P = np.asarray(path, float)
    m = min(max(int(lengths(P)[-1] / .45), 2), 14)
    S = np.linspace(0, 1, m)
    A = along(P, S)
    T = A + np.where(A[:, :1] < .02, [0, height, 0], [-lean, height, 0])
    d.wire(np.concatenate([A[:1], T, A[-1:]]) if ends else T, r, colour, sides)
    for k in mid:
        d.wire(A + (T - A) * k, r * .7, colour, sides)
    for s in np.linspace(0, 1, posts)[1:-1] if ends else np.linspace(0, 1, posts):
        a, b = along(P, [s])[0], along(T, [s])[0]
        d.wire([a, b], r * .9, colour, sides and a[0] > .03)


def cooler(pos, w=.75, yaw=0., mat='plain_gel', lid=None):
    x, y, z = pos
    g = box(0, 0, 0, w, .34, .40, mat, .03, taper=1.05).add(box(0, .345, 0, w * 1.06, .06, .43, lid or mat, .02))
    return g.moved(move(x, y, z) @ rot('y', yaw))


def rub_rail(h, z0=None, r=.026, mat='plain_black', drop=.012):
    """Rub rail on the starboard sheer, from station z0 (the transom) to the stem."""
    P = h.sheer(h.stations())
    P = P if z0 is None else np.concatenate([[[h.half(z0), h.top(z0), z0]], P[P[:, 2] < z0 - .01]])
    return tube(P + [.004, -drop, 0], r if lv() < 2 else r * 1.3, mat, pick(5, 3, 3), caps=None)


def side_line(d, h, z0, z1, drop, r=.006, colour='#30363b', n=10):
    """Fine line along the topsides, `drop` below the sheer: a knuckle, a pinstripe."""
    if lv() == 0:
        d.wire([h.side(z, float(h.top(z)) - drop, r)[0] for z in np.linspace(z0, z1, n)], r, colour, sides=True)


def fender_spots(d, h, stations, y=.42):
    """Places for fenders, clear of the side of the hull."""
    for z in stations:
        p, _ = h.side(z, y, .13)
        d.spot('fender', *((p[0] * s, p[1], p[2], 90 * s) for s in (1, -1)))


# ---- whole parts of a boat -----------------------------------------------------------------------------------

def gunwale(h, width, sole, z0, z1, deck=.065, cap='plain_gel', top='plain_deck', inner='plain_gel', floor='plain_sole', edge=.045, only=False):
    """Cap on the sheer with side decks `width` wide, and the well inside from station z0 (aft) to z1 (ahead): its
    sides down to the sole and the sole. only: no side deck ahead of z1, where another deck lies."""
    S = h.stations()
    a, b, c = h.inset(edge / 3, deck * .75), h.inset(edge, deck), h.inset(width, deck)
    g = bands([h.fine, a, b], [cap, cap], S, [(1, .3, 0), (1, 1, 0)]) if lv() < 2 else bands([h.fine, b], [cap], S, [(1, 1, 0)])
    g.add(bands([between(b, h.L / 2, z1), between(c, h.L / 2, z1)], [top], runs()) if only else bands([b, c], [top], S))
    e, f = between(h.inset(width + .015, deck - .02), z0, z1), between(h.liner(width + .015, sole), z0, z1)
    g.add(bands([between(c, z0, z1), e, f], [cap, inner], runs(), [(-1, 1, 0), (-1, 0, 0)]))
    return both(g).add(plate(full(f), sole, floor, step=1.2))


def foredeck(h, width, z1, sole, deck=.065, mat='plain_deck', step='plain_gel', camber=0.):
    """The deck ahead of the well that ends at station z1, with the wall down to its sole."""
    f = between(h.inset(width, deck), z1, -h.L / 2)
    g = plate(full(f), lambda x, z: h.top(z) + deck + camber * (1 - (x / np.maximum(h.half(z), .05)) ** 2), mat, step=.7 if camber else None)
    return g.add(bulkhead(h, width, sole, deck, z1, f[0, 1], step))


def bulkhead(h, width, sole, deck, z, y, mat, aft=True):
    """Wall across the well of gunwale() at station z, from the sole up to height y, as wide as the well is there."""
    lo, hi = ((between(h.inner(width, sole, deck, v), h.L / 2 - .4, z)[-1, 0], v) for v in (sole, y))
    P = [(-lo[0], sole, z), (lo[0], sole, z), (hi[0], y, z), (-hi[0], y, z)]
    return chunk(mat, P, [(0, 0, 1 if aft else -1)] * 4, [p[:2] for p in P], [[0, 1, 2], [0, 2, 3]])


def wall(a, b, y0, y1, mat, face):
    """Upright rectangle between two (x, z) points, seen from the side `face`."""
    P = [(a[0], y0, a[1]), (b[0], y0, b[1]), (b[0], y1, b[1]), (a[0], y1, a[1])]
    w = math.dist(a, b)
    return chunk(mat, P, [face] * 4, [(0, 0), (w, 0), (w, y1 - y0), (0, y1 - y0)], [[0, 1, 2], [0, 2, 3]])


def canopy(z0, z1, w, y, mat, crown=.16, sag=.02, hoops=3, skirt=.05):
    """Canvas stretched over hoops (bimini, awning), seen from both sides."""
    nz, nx = pick(2 * hoops - 1, hoops, 2), pick(9, 5, 3)
    s, a = np.linspace(0, 1, nz), np.linspace(-1, 1, nx)
    G = np.empty((nx, nz, 3))
    for j, t in enumerate(s):
        k = abs(math.sin(math.pi * t * (hoops - 1)))
        x = np.sign(a) * np.abs(a) ** .85
        G[:, j] = np.stack([w * x, y + crown * (1 - np.abs(a) ** 2.6) - skirt * (np.abs(a) > .99) - sag * k, np.full(nx, z1 + (z0 - z1) * t)], 1)
    return double(patch(G[:, ::-1], mat, flip=True))


def bimini(d, z0, z1, w, y, foot, mat='fabric_navy', crown=.16, colour='#c3c7ca'):
    """Folding canvas top: three hoops from a foot (x, y, z) on each side."""
    d.add(canopy(z0, z1, w, y, mat, crown))
    pipes(d, [[foot, (w * .985, y - .05, z)] for z in (z0 + .02, (z0 + z1) / 2, z1 - .02)], .0135, colour)


def aft_deck(h, z1, mat, deck=.065, crown=0., inner=None, sole=0.):
    """Deck from station z1 to the transom, which bows aft by `crown`; with the wall down to the sole ahead of it."""
    P = between(h.inset(.01), h.L / 2, z1)
    n, w = pick(7, 5, 2), P[0, 0]
    x = np.linspace(w, 0, n)
    back = np.stack([x, 0 * x, h.L / 2 - .01 + crown * (1 - (x / w) ** 2)], 1)[::-1]
    g = plate(full(np.concatenate([back[:-1], along(P, np.linspace(0, 1, 4))])), h.top(z1) + deck, mat)
    if inner:
        foot = between(h.liner(.2, sole), h.L / 2, z1)[-1, 0]
        g.add(wall((-foot, z1), (foot, z1), sole, h.top(z1) + deck, inner, (0, 0, -1)))
    return g


def splash_well(w, y, z0, z1, top, mat='plain_gel', lean=0.):
    """Open box in front of the engine: floor at y, from the transom z0 forward to z1, walls up to `top`. lean: how far the
    transom stands aft at its top."""
    g = plate([(-w, z0), (w, z0), (w, z1), (-w, z1)], y, mat)
    side = wall((w, z0), (w, z1), y, top, mat, (-1, 0, 0))
    side.chunks[0].P[3, 2] += lean
    g.add(both(side))
    return g.add(wall((-w, z1), (w, z1), y, top, mat, (0, 0, 1)))


def frame_(points, r, mat, sides=True, seg=None, bend=.1):
    """Several bent pipes in one go: lists of points to starboard."""
    g = Geo()
    for p in points:
        g.add(pipe(p, r, mat, bend, seg))
    return both(g) if sides else g


def fin(y0, y1, z0, z1, z2, z3, x, mat='plain_foul_blue'):
    """Keel or rudder blade: from its root at y1 (z0 to z1) down to y0 (z2 to z3), half as thick there."""
    return tower([egg(y0, z2, z3, x * .6, 2, pick(8, 6, 4)), egg(y1, z0, z1, x, 2, pick(8, 6, 4))], mat, top=False, bottom=True)


def inflatable(L=2.7, B=1.45, r=.19, mat='plain_grey', floor='plain_dark'):
    """Tender: a tube round the bow, a transom and a floor. Origin amidships at the waterline."""
    k = pick(5, 3, 2)
    side = [(B / 2 - r, r * .7, L / 2), (B / 2 - r, r * .7, -L / 2 + B * .55)]
    turn = [((B / 2 - r) * math.cos(a), r * .7 + .16 * math.sin(a) ** 2, -L / 2 + B * .55 - (B * .55 - r) * math.sin(a)) for a in np.linspace(0, math.pi, 2 * k + 1)[1:-1]]
    path = [*side, *turn, *[(-x, y, z) for x, y, z in side[::-1]]]
    g = tube(path, r, mat, pick(8, 5, 4))
    w = B / 2 - 1.5 * r
    g.add(plate([(-w, L / 2 - .15), (w, L / 2 - .15), (w, -L / 2 + B * .5), (.2, -L / 2 + .4), (-.2, -L / 2 + .4), (-w, -L / 2 + B * .5)], .04, floor))
    g.add(plate([(-w, L / 2 - .15), (w, L / 2 - .15), (w, -L / 2 + B * .5), (.2, -L / 2 + .4), (-.2, -L / 2 + .4), (-w, -L / 2 + B * .5)], -.08, mat, down=True))
    return g.add(box(0, -.08, L / 2 - .17, 2 * w + .1, .42, .05, floor, 0))


def hood(z0, z1, z2, w, y0, y1, h, mat='fabric_tint', window='glass_smoke'):
    """Spray hood: from its low front edge at z0 over a hoop at z1 to the open back at z2. h: height of the hoops."""
    a = np.linspace(0, math.pi, pick(13, 7, 5))

    def arch(z, y, half, up, lean_):
        s = np.sin(a) ** .62
        return np.stack([-half * np.cos(a), y + up * s, z + lean_ * s], 1)
    A, B_, C = arch(z0, y0, w * .96, .10, 0), arch(z1, y1, w, h * .92, .06), arch(z2, y1, w * .99, h, .12)
    g = Geo()
    for P, Q, m in ((A, B_, window), (B_, C, mat)):
        q = patch(np.stack([P, Q], 1), m, flip=True)
        g.add(q)
    n = g.chunks[0]
    if np.mean(n.N[:, 1]) < 0:
        g = Geo([Chunk(c.mat, c.P, -c.N, c.uv, c.F[:, ::-1]) for c in g.chunks])
    g = repaint(g, lambda M: (M[:, 2] < (z1 + z0) / 2 + 9) & (np.abs(M[:, 0]) > w * .72) & (M[:, 2] < z1), mat)
    return double(g)


def sign(key, w, h, M=None):
    """Printed name or word, w x h metres, facing +z before M."""
    P = [(-w / 2, -h / 2, 0), (w / 2, -h / 2, 0), (w / 2, h / 2, 0), (-w / 2, h / 2, 0)]
    g = chunk('decal_' + key, P, [(0, 0, 1)] * 4, [(0, 0), (1, 0), (1, 1), (0, 1)], [[0, 1, 2], [0, 2, 3]])
    return g if M is None else g.moved(M)


def side_signs(key, w, h, x, y, z):
    """The same word on both sides of a boat, readable on both."""
    return sign(key, w, h, move(x, y, z) @ rot('y', 90)).add(sign(key, w, h, move(-x, y, z) @ rot('y', -90)))


def boot(g, foul='plain_foul_blue', y=.05, stripe=None, up=.10, rise=.0010):
    """Antifouling up to y, and a stripe of height `up` in another colour above it."""
    a, b = level(y, rise, 0), level(y + up, rise, 0)
    g = cut(g, a, foul)
    return repaint(cut(g, b), lambda M: (b(M) < 0) & (a(M) > 0), stripe) if stripe and lv() < 2 else g


def sofa(path, vinyl, w=.6, y=.45, back=.84, flip=False):
    """Upholstered bench along a line on the floor. The back rest stands on the left as one walks along the line."""
    p = [(-w / 2, 0), (w / 2, 0), (w / 2, y - .05), (w / 2 - .04, y), (-w / 2 + .2, y), (-w / 2 + .15, back - .04), (-w / 2 + .1, back), (-w / 2, back - .02)]
    return sweep([(-x, v) for x, v in p[::-1]] if flip else p, path, vinyl)


def radar_arch(points, depth, thick, mat, lean=0.):
    """Flat band, `depth` along the boat, over (x, y, z) points from the starboard foot to the middle of the top."""
    half = bent(points, .35, pick(4, 2, 1))
    path = np.concatenate([half, half[::-1][1:] * [-1, 1, 1]])
    return sweep(rect(thick, depth, thick * .4 if lv() == 0 else 0, 1), path, mat, ups=(0, lean, 1))


def cover(h, ridge, drop=.14, out=.012, mat='fabric_tint'):
    """Canvas over an open boat, tied below the rub rail. ridge: (z, height) knots of its middle line."""
    f = fair(*sorted(ridge))
    E = h.sheer(h.stations())
    cols = [E + [out, -drop, 0], E + [out, .02, 0]]
    for a in pick((.06, .3, .6, .85, 1), (.1, .55, 1), (.1, 1)):
        k = (1 - (1 - a) ** 1.7) * np.clip(E[:, 0] / .5, 0, 1) ** .8
        cols.append(np.stack([E[:, 0] * (1 - a), E[:, 1] + .02 + (f(E[:, 2]) - E[:, 1] - .02) * k, E[:, 2]], 1))
    g = both(patch(np.stack(cols, 1), mat))
    if np.mean(g.chunks[0].N[:, 1]) < 0:
        g = both(patch(np.stack(cols, 1), mat, flip=True))
    end = np.array([c[0] for c in cols])                    # the piece that hangs over the transom
    P = np.concatenate([end, end[::-1][1:] * [-1, 1, 1]]) + [0, 0, .012]
    low = P.copy()
    low[:, 1] = E[0, 1] - drop
    Q = np.stack([low, P], 1)
    return g.add(chunk(mat, Q, np.tile([0, 0, 1], (len(P) * 2, 1)), Q[..., :2], grid_faces(len(P), 2)))


def collar(h, r, mat, out=.35, drop=.35, cone=.5):
    """Inflated or foam collar along the sheer. out, drop: where its middle lies, in radii outboard and below.
    cone: length of the tapered ends at the stern."""
    P = h.sheer(h.stations(17, 9, 6))
    t = unit(np.gradient(plan(P), axis=0))
    P = P + np.stack([-t[:, 1] * r * out, 0 * t[:, 0] - r * drop, t[:, 0] * r * out], 1)
    P[:, 0] = np.maximum(P[:, 0], 0)
    P[-1, 0] = 0
    line_ = np.concatenate([P, P[::-1][1:] * [-1, 1, 1]])
    s = lengths(line_)
    k = np.minimum(np.minimum(s, s[-1] - s) / cone, 1) if cone else np.ones(len(s))
    return tube(line_, r * (.35 + .65 * np.sqrt(k)), mat, pick(9, 6, 4))


def wheel(d, pos, r=.18, tilt=30., colour='#17191c', rim=.013):
    """Steering wheel as a line. tilt: degrees its top leans away from the helmsman."""
    if lv() == 0:
        t = np.linspace(0, 2 * math.pi, 12)
        c, s = math.cos(math.radians(tilt)), math.sin(math.radians(tilt))
        d.wire(np.stack([r * np.cos(t), r * np.sin(t) * c, -r * np.sin(t) * s], 1) + pos, rim, colour)


# ---- colours of the instances and names ----------------------------------------------------------------------

WHITES = ['#f3f4f2', '#eeeae0', '#e9edef', '#f1ede4']
TINTS = [*WHITES, *WHITES, '#1b2f4a', '#a9cfe0', '#a7d3c6', '#8f989f', '#2b3138', '#7fb2cf', '#7d1f22', '#e6cf86']
CANVAS = ['#1d2c47', '#6f675d', '#8b857b', '#5b1f27', '#22463c', '#c9bda2', '#a9adb1', '#26292d', '#2f5f86']


def name(text, colour='#1c2b47'):
    """Boat's name as cut-out letters, for the decals of a part."""
    return {'text': text, 'colour': colour, 'back': None, 'w': 512, 'h': 80, 'font': 'italic 700 {h}px Georgia, serif'}
