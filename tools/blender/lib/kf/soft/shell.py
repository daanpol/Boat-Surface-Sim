"""Small geometry kernel: surfaces with exact normals, gathered into one mesh.

A Shell collects vertices (position, normal, UV0 in metres, tint, occlusion) and faces with a material.
Rounded edges are part of the profiles (`fillet`), so no bevel modifier is needed and highlights stay clean.

Rules: a closed outline runs counter-clockwise and the material lies on its left, normals point to the right.
Lathe profiles are (radius, height) and run from the bottom outside to the top centre.
"""
import math

import bpy
import numpy as np
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt

from hz import scene as _scene

from .base import detail_of, finish


def unit(v):
    v = np.asarray(v, float)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def inside(Q, line):
    """Even-odd test of 2D points against a closed line."""
    p = np.asarray(line, float)
    if np.allclose(p[0], p[-1]):
        p = p[:-1]
    x, y = Q[:, 0], Q[:, 1]
    hit = np.zeros(len(Q), bool)
    for (x0, y0), (x1, y1) in zip(p, np.roll(p, -1, 0)):
        if y0 != y1:
            hit ^= ((y0 > y) != (y1 > y)) & (x < (x1 - x0) * (y - y0) / (y1 - y0) + x0)
    return hit


# Library parts are drawn with z up and y to the bow. This matrix puts them into simulator axes (y up, z aft).
TO_SIM = np.array([[1., 0, 0, 0], [0, 0, 1, 0], [0, -1, 0, 0], [0, 0, 0, 1]])


class Shell:
    def __init__(self):
        self.P, self.N, self.UV, self.C = [], [], [], []
        self.faces = {3: [], 4: []}
        self.slots = {3: [], 4: []}
        self.mats = []
        self.count = 0

    def slot(self, key):
        m = finish(key)
        if m not in self.mats:
            self.mats.append(m)
        return self.mats.index(m)

    def add(self, P, N, uv, faces, mat, occ=1., tint=(1., 1., 1.)):
        """Add vertices and faces (n,3) or (n,4). `mat` is one finish or one slot per face.
        The winding follows the normals, so callers only care about the normals."""
        P, N, uv = np.asarray(P, float), unit(N), np.asarray(uv, float)
        F = np.asarray(faces, int)
        if not len(F):
            return self
        a, b, c = P[F[:, 0]], P[F[:, 1]], P[F[:, 2]]
        g = np.cross(b - a, c - a)
        if F.shape[1] == 4:
            g += np.cross(c - a, P[F[:, 3]] - a)
        area = np.linalg.norm(g, axis=1)
        keep = area > 1e-13
        F, g = F[keep], g[keep]
        back = (g * N[F].sum(1)).sum(1) < 0
        F[back] = F[back][:, ::-1]
        n = len(P)
        color = np.ones((n, 4))
        color[:, :3] = tint
        color[:, 3] = np.clip(occ, 0, 1)
        slot = np.asarray(mat)[keep] if isinstance(mat, np.ndarray) else np.full(len(F), self.slot(mat))
        self.P.append(P); self.N.append(N); self.UV.append(uv); self.C.append(color)
        self.faces[F.shape[1]].append(F + self.count)
        self.slots[F.shape[1]].append(slot)
        self.count += n
        return self

    def grid(self, P, N, uv, mat, occ=1., tint=(1., 1., 1.)):
        """Quads over arrays shaped (rows, columns, 3)."""
        r, c = P.shape[:2]
        i = np.arange(r * c).reshape(r, c)
        F = np.stack([i[:-1, :-1], i[1:, :-1], i[1:, 1:], i[:-1, 1:]], -1).reshape(-1, 4)
        occ = np.asarray(occ, float)
        occ = np.broadcast_to(occ, (r, c)).ravel() if occ.ndim < 2 or occ.shape == (r, c) else occ.ravel()
        if np.ndim(tint) == 3:
            tint = np.asarray(tint).reshape(-1, 3)
        return self.add(P.reshape(-1, 3), N.reshape(-1, 3), uv.reshape(-1, 2), F, mat, occ, tint)

    def surf(self, fn, u, v, mat, flip=False, uv=None, eps=1e-5, occ=1., tint=(1., 1., 1.)):
        """Sample a vectorised surface fn(U, V) -> (n, 3) with normals from its derivatives."""
        U, V = np.meshgrid(np.asarray(u, float), np.asarray(v, float), indexing='ij')
        shape = U.shape
        a, b = U.ravel(), V.ravel()
        P = fn(a, b)

        def slope(a, b):
            return np.cross(fn(a + eps, b) - fn(a - eps, b), fn(a, b + eps) - fn(a, b - eps))
        N = slope(a, b)
        pole = np.linalg.norm(N, axis=1) < 1e-14
        if pole.any():      # look a little further inside, where the surface has two directions
            k = .02
            N[pole] = slope(a[pole] + k * (a.mean() - a[pole]), b[pole] + k * (b.mean() - b[pole]))
        N = unit(-N if flip else N).reshape(*shape, 3)
        P = P.reshape(*shape, 3)
        if uv is None:
            du = np.zeros(shape); dv = np.zeros(shape)
            du[1:] = np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=-1), 0)
            dv[:, 1:] = np.cumsum(np.linalg.norm(np.diff(P, axis=1), axis=-1), 1)
            uv = np.stack([du.mean(1, keepdims=True) + 0 * dv, dv.mean(0, keepdims=True) + 0 * du], -1)
        elif callable(uv):
            uv = np.stack(uv(U, V), -1)
        return self.grid(P, N, uv, mat, occ, tint)

    def join(self, other, M=None):
        """Add a copy of another shell, moved by a 4x4 matrix."""
        P, N, UV, C = other.arrays()
        if M is not None:
            M = np.array(M, float)
            P = P @ M[:3, :3].T + M[:3, 3]
            N = unit(N @ np.linalg.inv(M[:3, :3]))
        remap = np.array([self.slot(m) for m in other.mats], int)
        for k in (3, 4):
            if other.faces[k]:
                F = np.concatenate(other.faces[k])
                if M is not None and np.linalg.det(M[:3, :3]) < 0:
                    F = F[:, ::-1]
                self.faces[k].append(F + self.count)
                self.slots[k].append(remap[np.concatenate(other.slots[k])])
        self.P.append(P); self.N.append(N); self.UV.append(UV); self.C.append(C)
        self.count += len(P)
        return self

    def arrays(self):
        if not self.P:
            return np.zeros((0, 3)), np.zeros((0, 3)), np.zeros((0, 2)), np.zeros((0, 4))
        return tuple(np.concatenate(a) for a in (self.P, self.N, self.UV, self.C))

    @property
    def tris(self):
        return sum(len(f) for f in self.faces[3]) + 2 * sum(len(f) for f in self.faces[4])

    def geo(self):
        """The same triangles for a parts tree of kf.helm: near.add(shell.geo()). The shell must be drawn in simulator
        axes then (or moved by to_sim)."""
        from ..helm.geo import Chunk, Geo
        P, N, UV, C = self.arrays()
        T, S = [np.zeros((0, 3), int)], [np.zeros(0, int)]
        for k in (3, 4):
            for F, slot in zip(self.faces[k], self.slots[k]):
                T += [F] if k == 3 else [F[:, [0, 1, 2]], F[:, [0, 2, 3]]]
                S += [slot] * (k - 2)
        T, S = np.concatenate(T), np.concatenate(S)
        out = Geo()
        for i, m in enumerate(self.mats):
            if (S == i).any():
                used, F = np.unique(T[S == i], return_inverse=True)
                out.chunks.append(Chunk(m.name, P[used], N[used], UV[used], F.reshape(-1, 3), C=C[used]))
        return out

    def object(self, name):
        P, N, UV, C = self.arrays()
        F = [np.concatenate(self.faces[k]) if self.faces[k] else np.zeros((0, k), int) for k in (3, 4)]
        S = [np.concatenate(self.slots[k]) if self.slots[k] else np.zeros(0, int) for k in (3, 4)]
        loops = np.concatenate([F[0].ravel(), F[1].ravel()])
        size = np.concatenate([np.full(len(F[0]), 3), np.full(len(F[1]), 4)])
        start = np.concatenate([[0], np.cumsum(size)[:-1]]) if len(size) else np.zeros(0, int)
        me = bpy.data.meshes.new(name)
        me.vertices.add(len(P)); me.loops.add(len(loops)); me.polygons.add(len(size))
        me.vertices.foreach_set('co', P.astype(np.float32).ravel())
        me.loops.foreach_set('vertex_index', loops.astype(np.int32))
        me.polygons.foreach_set('loop_start', start.astype(np.int32))
        me.polygons.foreach_set('material_index', np.concatenate(S).astype(np.int32))
        for m in self.mats:
            me.materials.append(m)
        me.update(calc_edges=True)
        me.polygons.foreach_set('use_smooth', np.ones(len(size), bool))
        me.uv_layers.new(name='UVMap').data.foreach_set('uv', UV[loops].astype(np.float32).ravel())
        layer = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
        layer.data.foreach_set('color', C.astype(np.float32).ravel())
        me.color_attributes.active_color = layer
        me.color_attributes.render_color_index = 0
        me.normals_split_custom_set_from_vertices(N.astype(np.float32))
        me.update()
        return _scene.new_object(name, me)


# ---- profiles and outlines ------------------------------------------------------------------------------

def fillet(points, radius, detail='near', closed=False):
    """Polyline with rounded corners. Returns an array of rows (x, y, nx, ny, s): point, normal to the right of
    the walk, arc length. Radius 0 keeps a hard corner (two rows). `radius` is one number or one per point."""
    d = detail_of(detail)
    p = [np.asarray(q, float) for q in points]
    n = len(p)
    r = list(radius) if hasattr(radius, '__len__') else [radius] * n
    rows = []

    def side(a, b):
        t = unit(b - a)
        return np.array([t[1], -t[0]])
    for i in range(n):
        if not closed and i in (0, n - 1):
            k = side(p[0], p[1]) if i == 0 else side(p[-2], p[-1])
            rows.append((*p[i], *k))
            continue
        a, b, c = p[i - 1], p[i], p[(i + 1) % n]
        n0, n1 = side(a, b), side(b, c)
        turn = math.atan2(n0[0] * n1[1] - n0[1] * n1[0], n0 @ n1)
        if abs(turn) < 1e-5:
            rows.append((*b, *n0))
            continue
        room = .499 * min(np.linalg.norm(b - a), np.linalg.norm(c - b))
        cut = min(r[i] * abs(math.tan(turn / 2)), room)
        rad = cut / abs(math.tan(turn / 2))
        if rad < 1e-7:
            rows += [(*b, *n0), (*b, *n1)]
            continue
        s = 1 if turn > 0 else -1
        start = b - unit(b - a) * cut
        mid = start - s * n0 * rad
        steps = d.arc(rad, turn)
        for k in range(steps + 1):
            t = turn * k / steps
            q = np.array([n0[0] * math.cos(t) - n0[1] * math.sin(t), n0[0] * math.sin(t) + n0[1] * math.cos(t)])
            rows.append((*(mid + s * q * rad), *q))
    out = np.array(rows)
    if closed:
        out = np.concatenate([out, out[:1]])
    step = np.r_[0, np.cumsum(np.linalg.norm(np.diff(out[:, :2], axis=0), axis=1))]
    return np.column_stack([out, step])


def inset(poly, by):
    """A counter-clockwise polygon with every side moved inwards by the same distance (mitred). One point per point."""
    p = np.asarray(poly, float)[:, :2]
    d = unit(np.roll(p, -1, 0) - p)
    n = np.column_stack([-d[:, 1], d[:, 0]])
    m = np.roll(n, 1, 0)
    return p + (n + m) * by / np.maximum(1 + (n * m).sum(1), .15)[:, None]


def box_outline(w, h, r, detail='near', center=(0, 0)):
    x, y = center
    return fillet([(x + a * w / 2, y + b * h / 2) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))], r, detail, True)


def circle_outline(r, detail='near', center=(0, 0), sides=None):
    n = sides or detail_of(detail).sides(r)
    a = np.linspace(0, 2 * math.pi, n + 1)
    return np.column_stack([center[0] + r * np.cos(a), center[1] + r * np.sin(a), np.cos(a), np.sin(a), r * a])


def ellipse_outline(a, b, detail='near', power=2., center=(0, 0)):
    """Superellipse. power 2 is an ellipse, 3 to 5 a soft rectangle."""
    n = detail_of(detail).sides(max(a, b), most=72)
    t = np.linspace(0, 2 * math.pi, n + 1)

    def at(t):
        c, s = np.cos(t), np.sin(t)
        return np.column_stack([a * np.sign(c) * np.abs(c) ** (2 / power), b * np.sign(s) * np.abs(s) ** (2 / power)])
    x, y = at(t).T
    gx, gy = np.sign(x) * (np.abs(x) / a) ** (power - 1) / a, np.sign(y) * (np.abs(y) / b) ** (power - 1) / b
    k = unit(np.column_stack([gx, gy]))
    step = np.r_[0, np.cumsum(np.hypot(np.diff(x), np.diff(y)))]
    return np.column_stack([x + center[0], y + center[1], k, step])


def smooth_outline(points, detail='near', step=None):
    """Closed smooth outline through a few points (periodic cubic spline), as rows like fillet()."""
    c = Curve(points, closed=True)
    n = max(12, int(round(c.length / (step or detail_of(detail).pick(.006, .012, .03)))))
    s = np.linspace(0, c.length, n + 1)
    p, t = c.at(s), c.tangent(s)
    k = np.column_stack([t[:, 1], -t[:, 0]])
    area = np.sum(p[:-1, 0] * p[1:, 1] - p[1:, 0] * p[:-1, 1])
    if area < 0:
        p, k = p[::-1], -k[::-1]
    return np.column_stack([p, k, s])


class Curve:
    """Cubic spline through points in 2D or 3D, addressed by arc length in metres."""

    def __init__(self, points, closed=False):
        p = np.asarray(points, float)
        if closed:
            p = np.concatenate([p, p[:1]])
        self.closed = closed
        self.p = p
        t = np.r_[0, np.cumsum(np.sqrt(np.maximum(np.linalg.norm(np.diff(p, axis=0), axis=1), 1e-12)))]
        self.t, self.m = t, self._moments(t, p, closed)
        fine = np.linspace(0, t[-1], max(200, 60 * len(p)))
        q = self._eval(fine)
        self._s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]
        self._f = fine
        self.length = self._s[-1]

    @staticmethod
    def _moments(t, p, closed):
        n = len(t)
        h = np.diff(t)[:, None]
        slope = np.diff(p, axis=0) / h
        if n == 2 and not closed:
            return np.zeros_like(p)
        A, b = np.zeros((n, n)), np.zeros_like(p)
        for i in range(1, n - 1):
            A[i, i - 1:i + 2] = h[i - 1, 0], 2 * (h[i - 1, 0] + h[i, 0]), h[i, 0]
            b[i] = 6 * (slope[i] - slope[i - 1])
        if closed:
            A[0, 0], A[0, 1] = 2 * (h[-1, 0] + h[0, 0]), h[0, 0]
            A[0, n - 2] = h[-1, 0]
            b[0] = 6 * (slope[0] - slope[-1])
            A[-1, 0], A[-1, -1] = 1, -1
        else:
            A[0, 0] = A[-1, -1] = 1
        return np.linalg.solve(A, b)

    def _eval(self, t, order=0):
        i = np.clip(np.searchsorted(self.t, t, 'right') - 1, 0, len(self.t) - 2)
        h = (self.t[i + 1] - self.t[i])[:, None]
        a, b = (self.t[i + 1][:, None] - t[:, None]) / h, (t[:, None] - self.t[i][:, None]) / h
        p0, p1, m0, m1 = self.p[i], self.p[i + 1], self.m[i], self.m[i + 1]
        if order:
            return (p1 - p0) / h + h / 6 * ((3 * b ** 2 - 1) * m1 - (3 * a ** 2 - 1) * m0)
        return a * p0 + b * p1 + h * h / 6 * ((a ** 3 - a) * m0 + (b ** 3 - b) * m1)

    def _param(self, s):
        s = np.atleast_1d(np.asarray(s, float))
        return np.interp(np.mod(s, self.length) if self.closed and np.any(s > self.length + 1e-9) else s, self._s, self._f)

    def at(self, s):
        """Points at arc length s. An open curve continues straight past its ends."""
        s = np.atleast_1d(np.asarray(s, float))
        p = self._eval(self._param(s))
        if not self.closed:
            for past, end in ((np.minimum(s, 0), 0.), (np.maximum(s - self.length, 0), self.length)):
                if np.any(past != 0):
                    p = p + past[:, None] * unit(self._eval(self._param(end), 1))
        return p

    def tangent(self, s):
        return unit(self._eval(self._param(s), 1))

    def points(self, step=None, n=None):
        n = n or max(2, int(round(self.length / step)) + 1)
        return self.at(np.linspace(0, self.length, n))


# ---- solids -------------------------------------------------------------------------------------------

def lathe(shell, profile, mat, detail='near', sides=None, sweep=2 * math.pi, start=0., occ=1., axis_uv=None):
    """Turn a profile (rows of fillet() in (radius, height)) about Z."""
    d = detail_of(detail)
    r, z, nr, nz, s = np.asarray(profile).T
    n = sides or max(3, round(d.sides(r.max()) * abs(sweep) / (2 * math.pi)))
    a = start + np.linspace(0, sweep, n + 1)
    c, q = np.cos(a), np.sin(a)
    P = np.stack([np.outer(r, c), np.outer(r, q), np.outer(z, np.ones_like(c))], -1)
    N = np.stack([np.outer(nr, c), np.outer(nr, q), np.outer(nz, np.ones_like(c))], -1)
    ring = axis_uv or r.max()
    uv = np.stack(np.meshgrid(s, a * ring, indexing='ij')[::-1], -1)
    occ = np.asarray(occ, float)
    return shell.grid(P, N, uv, mat, occ[:, None] * np.ones(n + 1) if occ.ndim == 1 else occ)


def turned(shell, points, radius, mat, detail='near', **kw):
    """lathe() from plain (radius, height) corners with one edge radius."""
    return lathe(shell, fillet(points, radius, detail), mat, detail, **kw)


def cap(shell, loops, z, mat, up=1, M=None, occ=1., uv=None):
    """Flat face at height z bounded by outlines (rows of fillet()): the first is the edge, others are holes."""
    pts, edges, rims = [], [], []
    for loop in loops:
        q = np.asarray(loop)[:, :2]
        q = q[:-1] if np.allclose(q[0], q[-1]) else q
        q = q[np.linalg.norm(q - np.roll(q, 1, 0), axis=1) > 1e-7]
        i = np.arange(len(q)) + len(pts)
        pts += [tuple(v) for v in q]
        edges += list(zip(i.tolist(), np.roll(i, -1).tolist()))
        rims.append(q)
    v, _, f, *_ = delaunay_2d_cdt([Vector(p) for p in pts], edges, [], 0, 1e-7)
    P = np.array([(p[0], p[1], z) for p in v])
    F = np.array([tuple(t) for t in f])
    mid = P[F][:, :, :2].mean(1)
    F = F[inside(mid, rims[0]) & ~np.any([inside(mid, r) for r in rims[1:]] or [np.zeros(len(mid), bool)], axis=0)]
    N = np.tile((0., 0., float(up)), (len(P), 1))
    return shell.add(P, N, P[:, :2] if uv is None else uv(P[:, :2]), F, mat, occ)


def plate(shell, outline, height, mat, edge=.001, detail='near', holes=(), bottom=False, z=0., wall=True, dome=0.):
    """Flat part with a rounded upper edge standing on z. `outline` comes from box_outline() and friends.
    `dome` raises the middle for pressed covers (round and oval outlines)."""
    d = detail_of(detail)
    out = np.asarray(outline)
    k = d.arc(edge)
    turn = np.linspace(0, math.pi / 2, k + 1)
    inset = np.r_[0., edge * (1 - np.cos(turn))]
    rise = np.r_[z, z + height - edge + edge * np.sin(turn)]
    na, nz = np.r_[1., np.cos(turn)], np.r_[0., np.sin(turn)]
    if not wall:
        inset, rise, na, nz = (a[1:] for a in (inset, rise, na, nz))
    for loop, sign in [(out, 1)] + [(np.asarray(h), -1) for h in holes]:
        p, q, s = loop[:, :2], loop[:, 2:4], loop[:, 4]
        P = np.concatenate([p[None] - sign * q[None] * inset[:, None, None],
                            np.broadcast_to(rise[:, None, None], (len(rise), len(p), 1))], -1)
        N = np.concatenate([sign * q[None] * na[:, None, None], np.broadcast_to(nz[:, None, None], (len(rise), len(p), 1))], -1)
        t = np.r_[0, np.cumsum(np.hypot(np.diff(inset), np.diff(rise)))]
        shell.grid(P, N, np.stack(np.meshgrid(t, s, indexing='ij')[::-1], -1), mat)
    top = [np.column_stack([l[:, :2] - (1 if i == 0 else -1) * l[:, 2:4] * edge, l[:, 2:]])
           for i, l in enumerate([out] + [np.asarray(h) for h in holes])]
    if dome and not holes:
        ring = top[0][:, :2]
        mid = ring[:-1].mean(0)
        f = np.linspace(1, 0, d.pick(6, 4, 2) + 1)
        P = np.stack([np.column_stack([mid + (ring - mid) * t, np.full(len(ring), z + height + dome * (1 - t * t))]) for t in f])
        slope = 2 * dome * f[:, None] / np.maximum(np.linalg.norm(ring - mid, axis=1), 1e-6)[None]
        N = np.concatenate([unit(ring - mid)[None] * slope[..., None], np.ones((len(f), len(ring), 1))], -1)
        shell.grid(P, unit(N), P[..., :2], mat)
    else:
        cap(shell, top, z + height, mat)
    if bottom:
        cap(shell, [out] + [np.asarray(h) for h in holes], z, mat, -1)
    return shell


def frames(path, up=(0, 0, 1), closed=False):
    """Rotation minimising frames: tangent, right, up per path point."""
    P = np.asarray(path, float)
    T = np.empty_like(P)
    T[1:-1] = P[2:] - P[:-2]
    T[0], T[-1] = (P[1] - P[-2], P[1] - P[-2]) if closed else (P[1] - P[0], P[-1] - P[-2])
    T = unit(T)
    up = np.asarray(up, float)
    U = np.empty_like(P)
    u = up - T[0] * (up @ T[0])
    if np.linalg.norm(u) < 1e-6:
        u = np.cross(T[0], (1, 0, 0)) if abs(T[0][0]) < .9 else np.cross(T[0], (0, 1, 0))
    U[0] = unit(u)
    for i in range(1, len(P)):
        v = P[i] - P[i - 1]
        c = max(v @ v, 1e-18)
        a = U[i - 1] - 2 / c * (v @ U[i - 1]) * v
        t = T[i - 1] - 2 / c * (v @ T[i - 1]) * v
        w = T[i] - t
        c = w @ w
        U[i] = unit(a - 2 / c * (w @ a) * w if c > 1e-18 else a)
    if closed:
        R = np.cross(T[-1], U[-1])
        turn = math.atan2(U[0] @ R, U[0] @ U[-1])
        a = turn * np.linspace(0, 1, len(P))[:, None]
        U = U * np.cos(a) + np.cross(T, U) * np.sin(a)
    return T, np.cross(T, U), U


def sweep(shell, section, path, mat, up=(0, 0, 1), ups=None, scale=None, closed=False, ends=(False, False), occ=1., roll=None):
    """Move a section (rows of fillet() in right, up) along a path of 3D points. `scale` is one factor or (x, y)
    per path point. `ends` closes the first and the last section with a flat face (closed sections only)."""
    sec = np.asarray(section)
    P = np.asarray(path, float)
    if ups is not None:
        T, _, _ = frames(P, closed=closed)
        U = np.asarray(ups, float)
        U = unit(U - T * (U * T).sum(1, keepdims=True))
        R = np.cross(T, U)
    else:
        T, R, U = frames(P, up, closed)
    if roll is not None:
        c, s = np.cos(roll)[:, None], np.sin(roll)[:, None]
        R, U = R * c + U * s, U * c - R * s
    k = np.ones((len(P), 2)) if scale is None else np.asarray(scale, float)
    k = np.repeat(k[:, None], 2, 1) if k.ndim == 1 else k
    X = P[:, None] + R[:, None] * (sec[None, :, 0, None] * k[:, None, :1]) + U[:, None] * (sec[None, :, 1, None] * k[:, None, 1:])
    n2 = np.stack([sec[None, :, 2] / k[:, None, 0].clip(1e-6), sec[None, :, 3] / k[:, None, 1].clip(1e-6)], -1)
    N = R[:, None] * n2[..., :1] + U[:, None] * n2[..., 1:]
    along = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
    if scale is not None and len(P) > 2:
        # The taper tilts the normal against the direction of travel.
        grow = np.gradient(X, along.clip(0) + np.arange(len(P)) * 1e-9, axis=0) - T[:, None]
        N = unit(N) - T[:, None] * (unit(N) * grow).sum(-1, keepdims=True)
    uv = np.stack(np.meshgrid(along, sec[:, 4], indexing='ij')[::-1], -1)
    shell.grid(X, unit(N), uv, mat, occ)
    for i, want in ((0, ends[0]), (-1, ends[1])):
        if want and not closed:
            side = Shell()
            cap(side, [sec * np.r_[k[i], 1, 1, 1]], 0, mat, 1)
            M = np.eye(4)
            z = -T[0] if i == 0 else T[-1]
            M[:3, 0], M[:3, 1], M[:3, 2], M[:3, 3] = R[i], U[i], np.cross(R[i], U[i]), P[i]
            q, nn, tex, _ = side.arrays()
            shell.add(q @ M[:3, :3].T + M[:3, 3], np.tile(z, (len(q), 1)), tex, np.concatenate(side.faces[3]), mat)
    return shell


def tube(shell, path, radius, mat, detail='near', closed=False, ends='round', sides=None, up=(0, 0, 1), scale=None):
    """Round bar along a path. ends: 'round', 'flat' or None."""
    d = detail_of(detail)
    n = sides or d.sides(radius)
    sec = circle_outline(radius, sides=n)
    P = np.asarray(path, float)
    sweep(shell, sec, P, mat, up, scale=scale, closed=closed, ends=(ends == 'flat',) * 2)
    if ends == 'round' and not closed:
        T, R, U = frames(P, up)
        a = np.linspace(0, 2 * math.pi, n + 1)
        for i, sign in ((0, -1), (-1, 1)):
            k = 1. if scale is None else float(np.ravel(np.asarray(scale)[i])[0])
            ring = R[i] * np.cos(a)[:, None] + U[i] * np.sin(a)[:, None]
            b = np.linspace(0, math.pi / 2, d.pick(4, 3, 2))
            N = ring[None] * np.cos(b)[:, None, None] + sign * T[i] * np.sin(b)[:, None, None]
            uv = np.stack(np.meshgrid(b * radius, a * radius, indexing='ij')[::-1], -1)
            shell.grid(P[i] + N * radius * k, N, uv, mat)
    return shell


def loft(shell, rings, mat, flip=False, uv=None, occ=1., closed=True):
    """Skin over rings of equal point counts, shaped (rings, points, 3). Normals from the grid itself, so use it
    for smooth bodies. A closed ring repeats its first point at the end."""
    P = np.asarray(rings, float)
    du = np.gradient(P, axis=0)
    dv = np.gradient(P, axis=1)
    if closed:
        dv[:, 0] = dv[:, -1] = (P[:, 1] - P[:, -2]) / 2
    N = np.cross(du, dv)
    flat = np.linalg.norm(N, axis=-1) < 1e-14
    N = unit(-N if flip else N)
    if flat.any():      # poles: use the mean of the neighbour ring
        for i in np.where(flat.any(1))[0]:
            j = 1 if i == 0 else i - 1
            N[i][flat[i]] = unit(N[j].mean(0))
    if uv is None:
        a, b = np.zeros(P.shape[:2]), np.zeros(P.shape[:2])
        a[1:] = np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=-1), 0)
        b[:, 1:] = np.cumsum(np.linalg.norm(np.diff(P, axis=1), axis=-1), 1)
        uv = np.stack([b, a], -1)
    return shell.grid(P, N, uv, mat, occ)


def ball(shell, center, radii, mat, detail='near', lower=-math.pi / 2, upper=math.pi / 2):
    """Ellipsoid or a zone of it (latitudes in radians, Z is the axis)."""
    r = np.broadcast_to(np.asarray(radii, float), 3)
    d = detail_of(detail)
    n = d.sides(r.max())
    m = max(3, int(math.ceil(n * (upper - lower) / (2 * math.pi))))
    a, b = np.linspace(0, 2 * math.pi, n + 1), np.linspace(lower, upper, m + 1)
    A, B = np.meshgrid(a, b)
    k = np.stack([np.cos(B) * np.cos(A), np.cos(B) * np.sin(A), np.sin(B)], -1)
    return shell.grid(np.asarray(center) + k * r, unit(k / r), np.stack([A * r[0], B * r[2]], -1), mat)
