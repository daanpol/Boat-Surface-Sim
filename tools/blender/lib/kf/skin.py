"""Meshes of fair surfaces: exact openings, panel gaps, lids, raised pads, rims and sweeps, all with exact normals.

A surface is any function S(u, z) -> (n, 3), for example a kf.fair.Section. Curves on it are drawn in plan (x, z) or
in side view (y, z) and brought to surface coordinates with `on_surface`. Then:

    sh = sheet(S, S.lines(.1), zs, holes=[opening], gaps=[Gap(hatch)], splits=[box])
    sh.part()                       the skin outside every split and gap
    sh.part('hatch')                the lid inside the gap of that name
    gap_walls(S, gap)               rolled edges, walls and the dark floor of the gap
    panel(S, curve, lift=.006)      a raised pad (EVA, badge plate) or, with a negative lift, a recess
    pad(S, us, zs, border, channels)   a covering cut by crossing channels (SeaDek)
    rim(S, curve, profile)          a profile swept along a curve on the surface (coaming, rolled edge)
    offset(S, curve, distance)      parallel curve in metres along the surface
    sweep(path, profile)            a profile along any 3D path with a fixed up vector (rub rail, tube)
    tube(path, radius)
    closed(sections)                the closed low mesh for `proxy`

Why it never facets or ripples: vertices lie on S and normals are the normals of S, so triangles only carry the shape
between them. Meshes follow opening curves point by point (constrained Delaunay), nothing is cut with booleans.
Everything is made for the starboard side (x > 0). `both(mesh)` adds the port side. u may be in any unit, all widths,
depths and offsets are metres on the surface.
"""
from dataclasses import dataclass

import numpy as np
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt

import hz
from . import fair
from .core import Mesh, unit


# ---- curves on a surface --------------------------------------------------------------------------

def on_surface(S, curve, axis, u0, u1):
    """Plan (x, z) or side view (y, z) points to (u, z). axis 0: first column is x, axis 1: it is y.
    The coordinate must rise or fall steadily between u0 and u1."""
    c = np.asarray(curve, float)
    return np.stack([fair.locate(S, c[:, 0], axis, c[:, 1], u0, u1), c[:, 1]], 1)


def inside(points, polygon):
    """Even-odd test, vectorised over points (n, 2)."""
    p, q = np.asarray(points, float), np.asarray(polygon, float)
    a, b = q, np.roll(q, -1, 0)
    out = np.zeros(len(p), bool)
    for (ax, ay), (bx, by) in zip(a, b):
        if ay == by:
            continue
        crosses = (ay > p[:, 1]) != (by > p[:, 1])
        out ^= crosses & (p[:, 0] < ax + (p[:, 1] - ay) * (bx - ax) / (by - ay))
    return out


@dataclass
class Gap:
    """A panel gap along a closed curve in (u, z): the shut line of a hatch or lid."""
    curve: object
    name: str = 'lid'
    width: float = .006
    round: float = .003     # rolled edge on both sides
    depth: float = .018

    def edge(self, S, side):
        """The curve where the flat surface ends. side 1: outside of the gap, -1: the lid."""
        return offset(S, self.curve, side * (self.width / 2 + self.round))


@dataclass
class Sheet:
    S: object
    uz: np.ndarray
    P: np.ndarray
    N: np.ndarray
    faces: list
    label: list     # name of the part each face belongs to, '' is the main skin

    def part(self, name='', material='paint', girth=None, where=None):
        """One part as a Mesh with its own vertices. uv0 and uv1 start as (girth, z) in metres.
        where(uz) -> mask picks faces by their centre, for example the ones of one texture chart."""
        faces = [f for f, n in zip(self.faces, self.label) if n == name]
        if where is not None and faces:
            faces = [f for f, ok in zip(faces, where(np.array([self.uz[list(f)].mean(0) for f in faces]))) if ok]
        if not faces:
            hz.fail(f'sheet has no part {name!r}, only {sorted(set(self.label))}')
        used, index = np.unique(np.concatenate([np.array(f) for f in faces]), return_inverse=True)
        it = iter(index)
        faces = [tuple(int(next(it)) for _ in f) for f in faces]
        uv = self.uz[used] if girth is None else girth(self.uz[used])
        return Mesh(self.P[used], self.N[used], faces, materials=[material], uv0=uv, uv1=uv)

    def names(self):
        return sorted(set(self.label))


class Girth:
    """Turns (u, z) into (metres along the section, z), so textures keep their size where a hull narrows."""

    def __init__(self, S, u0, u1, z0, z1, zero=None, nu=160, nz=240):
        self.u, self.z = np.linspace(u0, u1, nu), np.linspace(z0, z1, nz)
        U, Z = np.meshgrid(self.u, self.z)
        step = np.linalg.norm(np.diff(S(U, Z), axis=1), axis=2)
        self.g = np.concatenate([np.zeros((nz, 1)), np.cumsum(step, 1)], 1)
        if zero is not None:
            self.g -= self._at(np.stack([np.full(nz, float(zero)), self.z], 1))[:, None]

    def _at(self, uz):
        a = np.clip((uz[:, 0] - self.u[0]) / (self.u[1] - self.u[0]), 0, len(self.u) - 1.000001)
        b = np.clip((uz[:, 1] - self.z[0]) / (self.z[1] - self.z[0]), 0, len(self.z) - 1.000001)
        i, j = a.astype(int), b.astype(int)
        f, g = a - i, b - j
        G = self.g
        return (G[j, i] * (1 - f) + G[j, i + 1] * f) * (1 - g) + (G[j + 1, i] * (1 - f) + G[j + 1, i + 1] * f) * g

    def __call__(self, uz):
        uz = np.asarray(uz, float)
        return np.stack([self._at(uz), uz[:, 1]], 1)

    def back(self, gz):
        """(g, z) in metres to (u, z), to draw the outline of a chart in metres."""
        gz = np.asarray(gz, float)
        out = []
        for g, z in gz:
            row = self._at(np.stack([self.u, np.full(len(self.u), z)], 1))
            k = np.argsort(row)
            out.append((np.interp(g, row[k], self.u[k]), z))
        return np.array(out)


def sheet(S, us, zs, holes=(), gaps=(), splits=None, lines=(), keep=None, flip=False, centre=True):
    """Mesh S on the lines us x zs. All curves are (n, 2) arrays in (u, z).

    holes    closed curves, nothing is left inside
    gaps     Gap objects: a hole between their two edges, the lid becomes a part with the gap's name
    splits   {name: closed curve}: faces inside become a part of that name, without any gap
    lines    open curves the mesh must have edges along (fading creases)
    keep     closed curve, nothing is left outside
    centre   normals on x = 0 lose their sideways part, so both halves meet without a line
    """
    us, zs = np.asarray(us, float), np.asarray(zs, float)
    nu, nz = len(us), len(zs)
    splits = dict(splits or {})
    closed = [np.asarray(h, float) for h in holes] + [g.edge(S, s) for g in gaps for s in (1, -1)] \
        + [np.asarray(c, float) for c in splits.values()] + ([np.asarray(keep, float)] if keep is not None else [])
    curves = [np.vstack([c, c[:1]]) for c in closed] + [np.asarray(c, float) for c in lines]
    grid = np.stack(np.meshgrid(us, zs), -1).reshape(-1, 2)
    band = np.zeros((nz - 1, nu - 1), bool)
    near = np.zeros((nz, nu), bool)
    for c in curves:
        _mark(c, us, zs, band, near)
    quad = lambda i, j: (j * nu + i, j * nu + i + 1, (j + 1) * nu + i + 1, (j + 1) * nu + i)
    cells = [(i, j) for j, i in zip(*np.nonzero(~band))]
    points, faces = [grid], [quad(i, j) for i, j in cells]
    middle = [np.array([(us[i] + us[i + 1]) / 2, (zs[j] + zs[j + 1]) / 2]) for i, j in cells]
    if band.any():
        extra, tri, where = _triangulate(grid, us, zs, band, near, curves)
        points.append(extra)
        faces += tri
        middle += where
    uz, middle = np.concatenate(points), np.array(middle)
    label = np.full(len(faces), '', object)
    gone = np.zeros(len(faces), bool)
    for h in holes:
        gone |= inside(middle, h)
    for g in gaps:
        within = inside(middle, g.edge(S, -1))
        gone |= inside(middle, g.edge(S, 1)) & ~within
        label[within] = g.name
    for name, c in splits.items():
        label[inside(middle, c) & (label == '')] = name
    if keep is not None:
        gone |= ~inside(middle, keep)
    faces = [f for f, g in zip(faces, gone) if not g]
    label = [n for n, g in zip(label, gone) if not g]
    P = S(uz[:, 0], uz[:, 1])
    N = fair.normal(S, uz[:, 0], uz[:, 1], flip=flip)
    if centre:
        on = np.abs(P[:, 0]) < 1e-7
        N[on, 0] = 0
        N[on] = unit(N[on])
    mesh = Mesh(P, N, faces).oriented()
    return Sheet(S, uz, P, N, mesh.faces, label)


def _mark(curve, us, zs, band, near):
    """Cells the curve runs through or close by, and grid points too close to it to be useful."""
    d = fair.densify(curve, .2 * min(np.diff(us).min(), np.diff(zs).min(), .05))
    d = d[(d[:, 0] >= us[0] - 1e-9) & (d[:, 0] <= us[-1] + 1e-9) & (d[:, 1] >= zs[0] - 1e-9) & (d[:, 1] <= zs[-1] + 1e-9)]
    i = np.clip(np.searchsorted(us, d[:, 0], 'right') - 1, 0, len(us) - 2)
    j = np.clip(np.searchsorted(zs, d[:, 1], 'right') - 1, 0, len(zs) - 2)
    fu, fz = (d[:, 0] - us[i]) / (us[i + 1] - us[i]), (d[:, 1] - zs[j]) / (zs[j + 1] - zs[j])
    for di in (-1, 0, 1):
        for dj in (-1, 0, 1):
            ok = ((di == 0) | ((fu < .3) if di < 0 else (fu > .7))) & ((dj == 0) | ((fz < .3) if dj < 0 else (fz > .7)))
            a, b = i[ok] + di, j[ok] + dj
            good = (a >= 0) & (a < band.shape[1]) & (b >= 0) & (b < band.shape[0])
            band[b[good], a[good]] = True
    a, b = i + (fu > .5), j + (fz > .5)
    close = (np.minimum(fu, 1 - fu) < .3) & (np.minimum(fz, 1 - fz) < .3)
    near[b[close], a[close]] = True


def _triangulate(grid, us, zs, band, near, curves):
    """Constrained Delaunay of the marked cells. Returns new points, faces and face centres."""
    nz, nu = near.shape
    full = np.pad(band, 1)
    around = full[:-1, :-1] & full[:-1, 1:] & full[1:, :-1] & full[1:, 1:]
    touched = full[:-1, :-1] | full[:-1, 1:] | full[1:, :-1] | full[1:, 1:]
    use = touched & ~(near & around)
    # The outline of the marked cells must survive, it is shared with the quads next to it.
    edges = []
    for j in range(nz - 1):
        for i in range(nu):
            left, right = i > 0 and band[j, i - 1], i < nu - 1 and band[j, i]
            if left != right:
                edges.append((j * nu + i, (j + 1) * nu + i))
    for j in range(nz):
        for i in range(nu - 1):
            below, above = j > 0 and band[j - 1, i], j < nz - 1 and band[j, i]
            if below != above:
                edges.append((j * nu + i, j * nu + i + 1))
    for a, b in edges:
        use.flat[a] = use.flat[b] = True
    ids = np.flatnonzero(use.ravel())
    local = {int(g): k for k, g in enumerate(ids)}
    # Work in units of a cell, so the triangles are well shaped in the mesh and not in metres.
    verts, cons = [Vector(p) for p in grid[ids]], [(local[a], local[b]) for a, b in edges]
    for c in curves:
        at = len(verts)
        verts += [Vector(p) for p in c]
        cons += [(at + k, at + k + 1) for k in range(len(c) - 1)]
    out, _, tris, origin, _, _ = delaunay_2d_cdt(verts, cons, [], 0, 1e-7)
    xy = np.array([(p.x, p.y) for p in out])
    index, extra = np.empty(len(out), int), []
    for k, source in enumerate(origin):
        known = [s for s in source if s < len(ids)]
        if known:
            index[k] = ids[known[0]]
        else:
            index[k] = len(grid) + len(extra)
            extra.append(xy[k])
    faces, middle = [], []
    for t in tris:
        c = xy[list(t)].mean(0)
        if not (us[0] <= c[0] <= us[-1] and zs[0] <= c[1] <= zs[-1]):
            continue
        i = min(max(int(np.searchsorted(us, c[0], 'right')) - 1, 0), nu - 2)
        j = min(max(int(np.searchsorted(zs, c[1], 'right')) - 1, 0), nz - 2)
        if band[j, i]:
            faces.append(tuple(int(index[k]) for k in t))
            middle.append(c)
    return np.array(extra).reshape(-1, 2), faces, middle


# ---- profiles along curves ------------------------------------------------------------------------

def frame(S, curve, flip=False, closed=True):
    """Along a curve in (u, z): points, unit tangent, surface normal, and the sideways vector normal x tangent."""
    c = np.asarray(curve, float)
    P, n = S(c[:, 0], c[:, 1]), fair.normal(S, c[:, 0], c[:, 1], flip=flip)
    if closed:
        t = np.roll(P, -1, 0) - np.roll(P, 1, 0)
    else:
        t = np.gradient(P, axis=0)
    t = unit(t - n * (t * n).sum(1, keepdims=True))
    return P, t, n, np.cross(n, t)


def profile_normals(profile):
    """Normals (left of the walking direction) of a 2D profile. A repeated point is a hard edge."""
    p = np.asarray(profile, float)
    d = np.diff(p, axis=0)
    size = np.linalg.norm(d, axis=1)
    n = np.stack([-d[:, 1], d[:, 0]], 1) / np.maximum(size, 1e-12)[:, None]
    n[size < 1e-9] = np.nan
    before, after = np.vstack([n[:1], n]), np.vstack([n, n[-1:]])
    w0, w1 = np.r_[size[0], size], np.r_[size, size[-1]]
    a = np.where(np.isnan(before), after, before) * w1[:, None] + np.where(np.isnan(after), before, after) * w0[:, None]
    return unit(np.where(np.isnan(before), after, np.where(np.isnan(after), before, a)))


def arc(centre, radius, a0, a1, n=3):
    """Points of a circular arc, degrees, both ends included."""
    a = np.radians(np.linspace(a0, a1, n + 1))
    return np.stack([centre[0] + radius * np.cos(a), centre[1] + radius * np.sin(a)], 1)


def strip(rows, normals, closed, material='paint', flip=False, slots=None, materials=None, skip=None):
    """Quads between consecutive rows (points along the curve). rows: (profile points, curve points, 3).
    skip: mask of curve segments that get no faces."""
    R, N = np.asarray(rows, float), np.asarray(normals, float)
    m, n = R.shape[:2]
    faces, used = [], []
    for a in range(m - 1):
        if np.abs(R[a] - R[a + 1]).max() < 1e-9:
            continue  # the doubled point of a hard edge
        for k in range(n if closed else n - 1):
            if skip is not None and skip[k]:
                continue
            l = (k + 1) % n
            f = (a * n + k, a * n + l, (a + 1) * n + l, (a + 1) * n + k)
            faces.append(f)
            used.append(0 if slots is None else slots[a])
    along = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(R[0], axis=0), axis=1))])
    across = np.r_[0, np.cumsum(np.linalg.norm(np.diff(R, axis=0), axis=2).mean(1))]
    uv = np.stack(np.broadcast_arrays(across[:, None], along[None]), -1).reshape(-1, 2)
    mesh = Mesh(R.reshape(-1, 3), unit(N).reshape(-1, 3), faces, used, materials or [material], uv0=uv, uv1=uv)
    return mesh.flipped() if flip else mesh.oriented()


def sideways(S, curve, flip=False, closed=True):
    """Frame of a curve on S with the sideways vector pointing out of a closed curve (left of the walk, seen from
    outside the boat, for an open one), and the (u, z) step of one metre in that direction."""
    P, t, n, b = frame(S, curve, flip=flip, closed=closed)
    step = _tangent_step(S, curve, b)
    if closed and inside(curve + 1e-4 * step, curve).mean() > .5:
        b, step = -b, -step
    return P, t, n, b, step


def offset(S, curve, distance, flip=False):
    """Parallel curve at a distance in metres along the surface, positive outwards. The curve is closed, in (u, z)."""
    c = np.asarray(curve, float)
    return c + sideways(S, c, flip)[4] * distance


def rim(S, curve, profile, side=1, closed=True, flip=False, scale=None, **kw):
    """Sweep a profile [(sideways, up), ...] along a curve on S. For a closed curve sideways > 0 points into it with
    side=1 and out of it with side=-1. For an open curve it points left of the walk with side=1. up is the surface normal.
    scale: optional function of the running index 0..1 for the profile height (a coaming that fades out)."""
    c = np.asarray(curve, float)
    P, t, n, b, _ = sideways(S, c, flip, closed)
    b = b * (-side if closed else side)
    p, q = np.asarray(profile, float), profile_normals(profile)
    h = np.ones(len(c)) if scale is None else np.asarray(scale(np.linspace(0, 1, len(c))), float)
    rows = P[None] + p[:, None, :1] * b[None] + (p[:, 1:, None].reshape(-1, 1, 1) * h[None, :, None]) * n[None]
    normals = q[:, None, :1] * b[None] + q[:, 1:].reshape(-1, 1, 1) * n[None]
    # The profile is walked from the surface into the opening, its left side is the outside of the boat.
    return strip(rows, normals, closed, **kw)


def _tangent_step(S, c, b, h=1e-4):
    """The (u, z) direction that moves a point along the 3D vector b."""
    u, z = c[:, 0], c[:, 1]
    du, dz = (S(u + h, z) - S(u - h, z)) / 2 / h, (S(u, z + h) - S(u, z - h)) / 2 / h
    a11, a12, a22 = (du * du).sum(1), (du * dz).sum(1), (dz * dz).sum(1)
    r1, r2 = (du * b).sum(1), (dz * b).sum(1)
    det = np.maximum(a11 * a22 - a12 ** 2, 1e-12)
    return np.stack([(a22 * r1 - a12 * r2) / det, (a11 * r2 - a12 * r1) / det], 1)


def roll(radius, depth, n=2):
    """Edge profile: from the surface over a quarter circle down a wall."""
    return np.vstack([arc((0, -radius), radius, 90, 0, n), [(radius, -radius), (radius, -depth)]])


def gap_walls(S, gap, material='paint', floor='rubber_seal', flip=False, bends=2):
    """The rolled edges of a panel gap, on the hull side and on the lid, and the dark floor between them."""
    p = roll(gap.round, gap.depth, bends)
    out = rim(S, gap.edge(S, 1), p, 1, flip=flip, material=material)
    lid = rim(S, gap.edge(S, -1), p, -1, flip=flip, material=material)
    bottom = rim(S, gap.edge(S, 1), [(gap.round, -gap.depth), (gap.round + gap.width, -gap.depth)], 1, flip=flip, material=floor)
    return Mesh.join([out, lid, bottom])


def lifted(S, height, flip=False):
    """The surface parallel to S at a distance."""
    return lambda u, z: S(u, z) + fair.normal(S, u, z, flip=flip) * height


def pad(S, us, zs, border, channels=(), lift=.006, round=.0015, material='rubber_eva', flip=False, bends=1, depth=None, centre=True):
    """A soft deck covering of thickness `lift` inside `border`, cut by channels that may cross each other.
    All curves are closed, in (u, z). The channels show the surface underneath."""
    T = lifted(S, lift, flip)
    border = offset(S, border, -round, flip)
    cuts = [offset(S, c, round, flip) for c in channels]
    top = sheet(T, us, zs, holes=cuts, keep=border, flip=flip, centre=centre)
    parts, edge = [top.part('', material)], roll(round, depth or lift + .001, bends)
    for i, c in enumerate([border, *cuts]):
        middle = (c + np.roll(c, -1, 0)) / 2
        hidden = np.zeros(len(c), bool) if i == 0 else ~inside(middle, border)
        for j, other in enumerate(cuts):
            if j != i - 1:
                hidden |= inside(middle, other)
        if not hidden.all():
            parts.append(rim(T, c, edge, 1 if i else -1, flip=flip, material=material, skip=hidden))
    return Mesh.join(parts)


def panel(S, curve, lift=.006, round=.002, us=None, zs=None, material='rubber_eva', edge=None, flip=False, bends=2,
          drop=None, girth=None, lines=(), gaps=(), holes=()):
    """A pad with rolled edges that stands `lift` proud of S inside a closed curve. Negative lift: a recess whose
    floor is `material` and whose walls are `edge`."""
    c = np.asarray(curve, float)
    lo, hi = c.min(0), c.max(0)
    us = _within(us, lo[0], hi[0])
    zs = _within(zs, lo[1], hi[1])
    T, inner = lifted(S, lift, flip), offset(S, c, -round, flip)
    if lift >= 0:
        side = rim(T, inner, roll(round, drop or lift + .001, bends), -1, flip=flip, material=edge or material)
    else:
        side = rim(S, offset(S, c, round, flip), roll(round, -lift, bends), 1, flip=flip, material=edge or material)
    top = sheet(T, us, zs, keep=inner, flip=flip, lines=lines, gaps=gaps, holes=holes)
    parts = [top.part(n, material, girth) for n in top.names()]
    return Mesh.join(parts + [side])


def _within(lines, lo, hi):
    """Grid lines that cover [lo, hi] with a margin on both sides."""
    m = (hi - lo) * .05 + 1e-3
    if lines is None:
        return np.linspace(lo - m, hi + m, 6)
    mid = np.asarray(lines, float)
    mid = mid[(mid > lo) & (mid < hi)]
    return np.r_[lo - m, mid, hi + m]


# ---- free sweeps ----------------------------------------------------------------------------------

def sweep(path, profile, up=(0, 1, 0), closed=False, scale=None, twist=None, caps=False, **kw):
    """Sweep a 2D profile [(right, up), ...] along a 3D path (hull-local). Walk the profile so that its left side is
    the outside. `up` is one vector or one per point. scale: per point number or (right, up)."""
    P = np.asarray(path, float)
    t = np.roll(P, -1, 0) - np.roll(P, 1, 0) if closed else np.gradient(P, axis=0)
    t = unit(t)
    up = np.broadcast_to(np.asarray(up, float), P.shape)
    right = unit(np.cross(t, up))
    top = np.cross(right, t)
    if twist is not None:
        c, s = np.cos(twist)[:, None], np.sin(twist)[:, None]
        right, top = right * c + top * s, top * c - right * s
    p, q = np.asarray(profile, float), profile_normals(profile)
    k = np.ones((len(P), 2)) if scale is None else np.broadcast_to(np.asarray(scale, float).reshape(len(P), -1), (len(P), 2))
    rows = P[None] + p[:, None, :1] * k[None, :, :1] * right[None] + p[:, None, 1:] * k[None, :, 1:] * top[None]
    normals = q[:, None, :1] * right[None] + q[:, None, 1:] * top[None]
    body = strip(rows, normals, closed, **kw)
    if not caps:
        return body
    ends = []
    for k, sign in ((0, -1), (-1, 1)):
        ring = rows[:, k]
        face = tuple(range(len(ring)))
        ends.append(Mesh(ring, np.repeat(t[k][None] * sign, len(ring), 0), [face], materials=body.materials,
                         uv0=p * k * 0 + p, uv1=p * 0 + p).oriented())
    return Mesh.join([body, *ends])


def tube(path, radius, segments=10, closed=False, up=(0, 1, 0), caps=False, **kw):
    """Round bar along a path. The seam vertex is doubled, normals are exact."""
    return sweep(path, arc((0, 0), radius, 0, 360, segments), up=up, closed=closed, caps=caps, **kw)


def both(*meshes):
    """Starboard parts plus their mirror image."""
    out = []
    for m in meshes:
        out += [m, m.mirrored()]
    return Mesh.join(out)


# ---- the far proxy --------------------------------------------------------------------------------

def closed(sections, material='proxy', colour=None, whole=False):
    """A closed low mesh from transverse rings: each section is (n, 3), starboard half from the keel to the deck
    centre, with x = 0 or an open end that is joined to the port side. whole: the sections are complete rings (a sponson
    of a catamaran), an even number of points. `colour`: rgb or a function P -> rgba per vertex."""
    R = np.asarray(sections, float)
    m = len(R)
    ring = R if whole else np.concatenate([R, (R * [-1, 1, 1])[:, ::-1]], 1)
    k = ring.shape[1]
    n = k // 2
    faces = [(a * k + i, a * k + (i + 1) % k, (a + 1) * k + (i + 1) % k, (a + 1) * k + i) for a in range(m - 1) for i in range(k)]
    P = ring.reshape(-1, 3)
    ends = []
    for a in (0, m - 1):
        base = a * k
        ends += [(base + i, base + i + 1, base + k - 2 - i, base + k - 1 - i) for i in range(n - 1)]
    N = np.zeros_like(P)
    centre = ring.mean(1)
    for f in faces + ends:
        a, b, c, d = (P[i] for i in f)
        N[list(f)] += np.cross(c - a, d - b)
    out = P - np.repeat(centre, k, 0)
    if (N * out).sum() < 0:
        N = -N
    mesh = Mesh(P, unit(N), faces + ends, materials=[material]).oriented()
    if colour is not None:
        mesh.color = np.asarray(colour(P), float) if callable(colour) else np.tile([*colour[:3], 1.], (len(P), 1))
    return mesh
