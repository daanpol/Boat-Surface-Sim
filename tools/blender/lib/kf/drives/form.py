"""Castings and cowls: skins through traced points, legs from a side view. Simulator axes, metres.

    Trace(scale, z0, y0)                pixels of a true side view photo -> (z, y) in metres
    through(points, counts, breaks)     fair curve through points with corners at the breaks
    net(ctrl, us, vs, hard_u, hard_v)   skin through a net of points [row][column] = (x, y, z)
    body(half, us, vs, ...)             the same for a symmetric body: columns run from the bow round starboard to the stern
    fair(half, rows, cols)              smooth the widths of a panel before it becomes a skin
    leg(...)                            strut, bullet and skeg of a gearcase in one skin
    Skin                                .paint() .pocket() .groove rows .geo(): creases get a real radius
    boxed(geo)                          metric UV0 for castings: every face from the side it looks to

A crease is a row or a column of the net that keeps its corner. Its radius is the bevel that catches the light.
Inside geo.detail(k) everything comes out coarser, with sharp creases but with the normals of the true surface.
"""
import math

import bmesh
import bpy
import numpy as np
from mathutils import Vector

from kf.helm.geo import Chunk, Geo, near, segs, unit
from kf.helm.node import TURN, from_object


class Trace:
    """A true side view with the bow on the left: z grows with the pixel column, y against the pixel row."""

    def __init__(self, scale, z0, y0, bow='left'):
        self.s, self.z0, self.y0, self.d = scale, z0, y0, 1 if bow == 'left' else -1

    def __call__(self, px, py, x=None):
        z, y = self.d * (px - self.z0) * self.s, (self.y0 - py) * self.s
        return (z, y) if x is None else (x, y, z)

    def z(self, px):
        return self.d * (px - self.z0) * self.s

    def y(self, py):
        return (self.y0 - py) * self.s

    def curve(self, *points):
        """Points as an array of (z, y)."""
        return np.array([self(*p) for p in points])


# ---- curves --------------------------------------------------------------------------------------------------

def _run(p, counts):
    """Cubic through the points of one run, counts[i] steps in span i. The end curvature follows its neighbour."""
    p = np.asarray(p, float)
    m = len(p)
    if m == 2:
        t = np.arange(counts[0] + 1)[:, None] / counts[0]
        return p[0] + (p[1] - p[0]) * t
    h = np.maximum(np.linalg.norm(np.diff(p, axis=0), axis=1), 1e-9)
    A, B = np.zeros((m, m)), np.zeros_like(p)
    for i in range(1, m - 1):
        A[i, i - 1:i + 2] = h[i - 1], 2 * (h[i - 1] + h[i]), h[i]
        B[i] = 6 * ((p[i + 1] - p[i]) / h[i] - (p[i] - p[i - 1]) / h[i - 1])
    A[0, :2], A[-1, -2:] = (1, -.5), (-.5, 1)
    c = np.linalg.solve(A, B)
    out = [p[:1]]
    for i in range(m - 1):
        b = h[i] * (np.arange(1, counts[i] + 1) / counts[i])[:, None]
        a = h[i] - b
        out.append((c[i] * a ** 3 + c[i + 1] * b ** 3) / (6 * h[i]) + (p[i] / h[i] - c[i] * h[i] / 6) * a
                   + (p[i + 1] / h[i] - c[i + 1] * h[i] / 6) * b)
    return np.concatenate(out)


def through(points, counts, breaks=(), closed=False):
    """Fair curve through all points. counts: steps per span (one number or a list). breaks: indices of corners."""
    p = np.asarray(points, float)
    n = len(p)
    spans = n if closed else n - 1
    counts = [counts] * spans if np.isscalar(counts) else list(counts)
    breaks = sorted(set(int(b) % n for b in breaks))
    if closed and not breaks:                      # smooth all the way round: borrow three points on both sides
        q = np.concatenate([p[-3:], p, p[:3]])
        k = [counts[(i - 3) % n] for i in range(len(q) - 1)]
        d = _run(q, k)
        a = sum(k[:3])
        return d[a:a + sum(counts)]
    if closed:
        r = breaks[0]
        q = np.concatenate([np.roll(p, -r, 0), p[r:r + 1]])
        d = through(q, counts[r:] + counts[:r], [b - r for b in breaks[1:]])[:-1]
        return np.roll(d, sum(counts[:r]), 0)
    cuts = [0] + [b for b in breaks if 0 < b < n - 1] + [n - 1]
    out = []
    for a, b in zip(cuts, cuts[1:]):
        d = _run(p[a:b + 1], counts[a:b])
        out.append(d if not out else d[1:])
    return np.concatenate(out)


def _spans(hard, count):
    """{index: radius | [(from, to, radius), ...]} -> function(index, position) -> radius or None."""
    table = {}
    for k, v in (hard or {}).items():
        table[k % count if k < 0 else k] = [(-1e9, 1e9, v)] if np.isscalar(v) else list(v)

    def radius(i, at):
        for a, b, r in table.get(i, ()):
            if a - 1e-9 <= at <= b + 1e-9:
                return r
        return None
    return radius, sorted(table)


# ---- skins ---------------------------------------------------------------------------------------------------

class Skin:
    """Quads of a dense grid with creases. Cells keep the control span (row, column) they came from."""

    def __init__(self, G, closed, mat, row_of, col_of):
        self.bm = bmesh.new()
        self.tag = self.bm.faces.layers.int.new('cell')
        self.weight = self.bm.edges.layers.float.new('bevel_weight_edge')
        self.mats = [mat]
        self.nv, self.nu = G.shape[:2]
        self.closed = closed
        made = {}                                    # points that coincide are one vertex: ridges close, creases find both sides
        self.V = []
        for row in G:
            self.V.append([])
            for p in row:
                key = tuple(int(round(c * 2e5)) for c in p)
                if key not in made:
                    made[key] = self.bm.verts.new(Vector(p))
                self.V[-1].append(made[key])
        self.row_of, self.col_of = row_of, col_of
        for k in range(self.nv - 1):
            for m in range(self.nu if closed else self.nu - 1):
                q = [self.V[k][m], self.V[k][(m + 1) % self.nu], self.V[k + 1][(m + 1) % self.nu], self.V[k + 1][m]]
                q = [v for i, v in enumerate(q) if v is not q[i - 1]]
                if len(set(q)) > 2 and self.bm.faces.get(q) is None:
                    f = self.bm.faces.new(q)
                    f[self.tag] = row_of[k] * 1000 + col_of[m]
                    f.smooth = True
        self.radii, self.fine = {}, None

    def crease(self, k0, m0, k1, m1, radius):
        e = self.bm.edges.get((self.V[k0][m0 % self.nu], self.V[k1][m1 % self.nu]))
        if e:
            self._soften(e, radius)

    def _soften(self, e, radius):
        self.radii[e] = radius = radius if near() else 0
        if radius <= 0:
            e.smooth = False

    def slot(self, mat):
        if mat not in self.mats:
            self.mats.append(mat)
        return self.mats.index(mat)

    def cells(self, rows=None, cols=None, where=None):
        """Faces of control spans rows=(first, last), cols=(first, last), both included, or a list of columns."""
        def within(i, want):
            return want is None or (i in want if isinstance(want, (list, set)) else want[0] <= i <= want[1])
        out = []
        for f in self.bm.faces:
            r, c = divmod(f[self.tag], 1000)
            if f[self.tag] >= 0 and within(r, rows) and within(c, cols) and (where is None or where(f.calc_center_median())):
                out.append(f)
        return out

    def paint(self, mat, rows=None, cols=None, where=None):
        s = self.slot(mat)
        for f in self.cells(rows, cols, where):
            f.material_index = s
        return self

    def pocket(self, depth, rows=None, cols=None, where=None, floor=None, wall=None, rim=.002, along=None, taper=0.):
        """Press cells inwards. along: direction for a pocket under a lip, its x points to the
        middle of the boat (else against the surface normal). taper: shrink of the floor."""
        faces = set(self.cells(rows, cols, where))
        if not faces:
            raise ValueError('pocket: no cells')
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        while faces:                                         # one island at a time (port and starboard)
            island, front = set(), [next(iter(faces))]
            while front:
                f = front.pop()
                if f not in island:
                    island.add(f)
                    front += [g for e in f.edges for g in e.link_faces if g in faces and g not in island]
            faces -= island
            self._press(island, depth, floor, wall, rim, along, taper)
        return self

    def _press(self, faces, depth, floor, wall, rim, along, taper):
        edge = {e for f in faces for e in f.edges if sum(g in faces for g in e.link_faces) == 1}
        push = {}
        for f in faces:
            for v in f.verts:
                push[v] = push.get(v, Vector()) + f.normal * f.calc_area()
        res = bmesh.ops.extrude_face_region(self.bm, geom=list(faces))
        new = [g for g in res['geom'] if isinstance(g, bmesh.types.BMVert)]
        back = {tuple(round(c, 6) for c in v.co): d.normalized() for v, d in push.items()}
        middle = sum((v.co for v in new), Vector()) / len(new)
        for v in new:
            n = Vector((-math.copysign(along[0], middle.x), *along[1:])) if along is not None else -back[tuple(round(c, 6) for c in v.co)]
            v.co += (middle - v.co) * taper + n * depth
        floors = [g for g in res['geom'] if isinstance(g, bmesh.types.BMFace)]
        for f in faces:
            if f.is_valid:
                self.bm.faces.remove(f)
        walls = {f for v in new for f in v.link_faces} - set(floors)
        for f in floors:
            f[self.tag] = -1
            if floor:
                f.material_index = self.slot(floor)
        for f in walls:
            f[self.tag] = -2
            f.smooth = True
            f.material_index = self.slot(wall or self.mats[0])
        for e in edge:
            if e.is_valid:
                self._soften(e, rim)
        for f in floors:
            for e in f.edges:
                if any(g in walls for g in e.link_faces):
                    self._soften(e, 0)

    def cap(self, row, mat=None, radius=0.):
        """Close the first (0) or last (-1) row with a flat face."""
        ring = [v for i, v in enumerate(self.V[row]) if v is not self.V[row][i - 1]]
        f = self.bm.faces.new(ring)
        f[self.tag] = -3
        f.smooth = True
        f.material_index = self.slot(mat or self.mats[0])
        for e in f.edges:
            self._soften(e, radius)
        return self

    def geo(self, steps=2, sharp=45.):
        """Bevel the creases and return the Geo with metric UVs."""
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        middle = sum((v.co for v in self.bm.verts), Vector()) / len(self.bm.verts)
        if sum((f.calc_center_median() - middle).dot(f.normal) * f.calc_area() for f in self.bm.faces) < 0:
            bmesh.ops.reverse_faces(self.bm, faces=self.bm.faces)          # an open shell can choose the wrong side
        top = max([r for r in self.radii.values()] + [0])
        for e, r in self.radii.items():
            if e.is_valid and top > 0:
                e[self.weight] = max(r, 0) / top
        me = bpy.data.meshes.new('_skin')
        self.bm.to_mesh(me)
        self.bm.free()
        for m in self.mats:
            me.materials.append(bpy.data.materials.get('~' + m) or bpy.data.materials.new('~' + m))
        ob = bpy.data.objects.new('_skin', me)
        bpy.context.scene.collection.objects.link(ob)
        if top > 0:
            b = ob.modifiers.new('b', 'BEVEL')
            b.width, b.segments, b.limit_method, b.use_clamp_overlap = top, steps, 'WEIGHT', True
            b.harden_normals, b.loop_slide = True, True
        g = from_object(ob).moved(TURN)            # it reads Blender axes, this mesh is in simulator axes already
        bpy.data.objects.remove(ob)
        bpy.data.meshes.remove(me)
        for c in g.chunks:
            c.mat = c.mat.lstrip('~')
            if self.fine:
                c.N = _exact(c.P, c.N, *self.fine)
        return boxed(g)


def _exact(P, N, centre, normal, near=.022, alike=.90):
    """Normals of the true surface: the mean of the small faces of a finer net round every point. Creases stay apart
    because only faces that look the same way count."""
    out = N.copy()
    for i in range(0, len(P), 256):
        d = np.linalg.norm(P[i:i + 256, None] - centre[None], axis=2)
        w = np.maximum(1 - d / near, 0) * (N[i:i + 256] @ normal.T > alike)
        some = w.sum(1) > 1e-9
        out[i:i + 256][some] = unit(w @ normal)[some]
    return out


def fair(half, rows, cols, degree=(3, 3)):
    """Widths read from photos are a few millimetres off, and a glossy panel shows that as a fold. Replace the widths of
    a block of control points (rows and columns both included) by the smooth surface that fits them best. Fore and aft
    it runs over the root of the distance to the stem of each row, so it can round the bow tightly."""
    H = np.array(half, float)
    r, c = np.arange(rows[0], rows[1] + 1), np.arange(cols[0], cols[1] + 1)
    Q = H[np.ix_(r, c)]
    s = np.sqrt(np.maximum(Q[..., 2] - H[r, 0, 2][:, None], 0)).ravel()
    t = Q[..., 1].ravel()
    s, t = s / s.max(), (t - t.min()) / np.ptp(t)
    n = max(degree)
    A = np.stack([s ** i * t ** j for i in range(degree[0] + 1) for j in range(min(degree[1], len(r) - 1) + 1) if i + j <= n], 1)
    x = Q[..., 0].ravel()
    k, *_ = np.linalg.lstsq(A, x, rcond=None)
    new = (A @ k).reshape(Q.shape[:2])
    print(f'fair: widths moved {np.abs(new - Q[..., 0]).mean() * 1000:.1f} mm on average, {np.abs(new - Q[..., 0]).max() * 1000:.1f} mm at most')
    H[np.ix_(r, c, [0])] = new[..., None]
    return H


def skin(G, hard_u=None, hard_v=None, closed=True, mat='paint_gloss', row_of=None, col_of=None):
    """Skin of a dense grid. hard_u, hard_v: creases at dense columns and rows, {index: radius}."""
    G = np.asarray(G, float)
    nv, nu = G.shape[:2]
    s = Skin(G, closed, mat, row_of or list(range(nv)), col_of or list(range(nu)))
    for m, r in (hard_u or {}).items():
        for k in range(nv - 1):
            s.crease(k, m, k + 1, m, r)
    for k, r in (hard_v or {}).items():
        for m in range(nu if closed else nu - 1):
            s.crease(k % nv, m, k % nv, m + 1, r)
    return s


def net(ctrl, us, vs, hard_u=None, hard_v=None, closed=True, grooves=None, mat='paint_gloss'):
    """Skin through control points ctrl[row][column]. us, vs: steps per span. hard_u, hard_v: {column or row: radius}
    or {.. : [(from, to, radius), ...]} for a crease that covers only some rows or columns.
    grooves: {row: (width, depth)}, a real gap along a control row (panel split)."""
    C = np.asarray(ctrl, float)
    R, K = C.shape[:2]
    vs = [segs(n, 1) for n in ([vs] * (R - 1) if np.isscalar(vs) else vs)]
    us = [segs(n, 1) for n in ([us] * (K if closed else K - 1) if np.isscalar(us) else us)]
    hu, cols = _spans(hard_u, K)
    hv, rows = _spans(hard_v, R)

    def surface(k):
        """The spline surface with k times the steps. Points of k = 1 are among those of every other k."""
        v = [k * n for n in vs]
        D = np.stack([through(C[:, j], v, [i for i in rows if hv(i, j) is not None]) for j in range(K)], 1)
        at = np.concatenate([[i + t / v[i] for t in range(v[i])] for i in range(R - 1)] + [[R - 1]])
        return np.stack([through(D[m], [k * n for n in us], [j for j in cols if hu(j, at[m]) is not None], closed) for m in range(len(D))]), at
    G, pos = surface(1)
    knot_u = np.concatenate([[0], np.cumsum(us)]).astype(int)
    span_u = np.repeat(np.arange(len(us)), us)
    span_v = [min(int(p), R - 2) for p in pos]
    knot_v = {i: int(np.searchsorted(pos, i - 1e-9)) for i in range(R)}
    sharp = set()
    if grooves and near():
        G, pos, span_v, knot_v, sharp = _cut(G, pos, span_v, knot_v, grooves, closed)
    s = Skin(G, closed, mat, list(span_v), list(span_u) + ([] if closed else [len(us) - 1]))
    nv, nu = G.shape[:2]
    for j in cols:
        m = knot_u[j]
        for k in range(nv - 1):
            r = hu(j, (pos[k] + pos[k + 1]) / 2)
            if r is not None:
                s.crease(k, m, k + 1, m, r)
    for i in rows:
        k = knot_v[i]
        for m in range(nu if closed else nu - 1):
            a, b = hv(i, span_u[m]), hv(i, (span_u[m] + 1) % K)
            if a is not None and b is not None:          # the crease needs both ends of the span
                s.crease(k, m, k, m + 1, a)
    for k in sharp:
        for m in range(nu if closed else nu - 1):
            s.crease(k, m, k, m + 1, 0)
    F, _ = surface(4)
    F = np.concatenate([F, F[:, :1]], 1) if closed else F
    a, b, c, d = F[:-1, :-1], F[:-1, 1:], F[1:, 1:], F[1:, :-1]
    n = np.cross(c - a, d - b)
    flat = np.linalg.norm(n, axis=2) > 1e-10
    middle, n = ((a + b + c + d) / 4)[flat], unit(n[flat])
    if np.sum((middle - middle.mean(0)) * n) < 0:
        n = -n
    s.fine = middle, n
    return s


def _cut(G, pos, span_v, knot_v, grooves, closed):
    """Insert the two lips and the bottom of every groove."""
    nu = G.shape[1]
    N = np.cross(np.roll(G, -1, 1) - np.roll(G, 1, 1) if closed else np.gradient(G, axis=1), np.gradient(G, axis=0))
    N = unit(N)
    middle = G.reshape(-1, 3).mean(0)
    if np.sum((G - middle) * N) < 0:
        N = -N
    rows, where, spans, sharp, knots = [], [], [], set(), {}
    for k in range(len(G)):
        i = next((i for i in grooves if knot_v[i] == k), None)
        if i is None:
            knots[k] = len(rows)
            rows.append(G[k]), where.append(pos[k]), spans.append(span_v[k])
            continue
        w, d = grooves[i]
        up, down = unit(G[min(k + 1, len(G) - 1)] - G[k]), unit(G[k] - G[max(k - 1, 0)])
        for q, p, sp in ((G[k] - down * w / 2, pos[k] - 1e-3, span_v[k - 1]), (G[k] - N[k] * d, pos[k], span_v[k]), (G[k] + up * w / 2, pos[k] + 1e-3, span_v[k])):
            sharp.add(len(rows))
            if len(rows) and sp is not None and p == pos[k]:
                knots[k] = len(rows)
            rows.append(q), where.append(p), spans.append(sp)
    return np.stack(rows), np.array(where), spans, {i: knots[k] for i, k in knot_v.items()}, sharp


def body(half, us, vs, hard_u=None, hard_v=None, ends=(1, 1), **kw):
    """Symmetric net. half[row][column]: starboard side, from the bow round to the stern. A first or last column on
    x = 0 belongs to both sides. ends: steps across the bow and stern strip when they do not reach x = 0.
    Port spans carry the numbers of their starboard twins, the bow strip is 900. Use where= for one side only."""
    H = np.asarray(half, float)
    n = H.shape[1]
    us = [us] * (n - 1) if np.isscalar(us) else list(us)
    bow, stern = abs(H[:, 0, 0]).max() < 1e-9, abs(H[:, -1, 0]).max() < 1e-9
    back = list(range(n - 1 - stern, bow - 1, -1))
    C = np.concatenate([H, H[:, back] * (-1, 1, 1)], 1)
    U = us + ([] if stern else [ends[1]]) + us[::-1] + ([] if bow else [ends[0]])
    hard = {}
    for j, r in (hard_u or {}).items():
        j %= n
        hard[j] = r
        if j in back:
            hard[n + back.index(j)] = r
    m = len(C[0])
    wide = {}
    for i, v in (hard_v or {}).items():               # column ranges are given for the starboard half
        if np.isscalar(v):
            wide[i] = v
        else:
            out = list(v)
            for a, b, r in v:
                port = [n + back.index(j) for j in range(int(a), int(b) + 1) if j in back]
                if port:
                    out.append((min(port), max(port), r))
            wide[i] = out
    s = net(C, U, vs, hard, wide, closed=True, **kw)
    # name the port spans after their starboard twins, so that paint() and pocket() treat both sides alike
    count = len(U)
    twin = {}
    for j in range(count):
        a, b = j, (j + 1) % m
        k = [x if x < n else back[x - n] for x in (a, b)]
        twin[j] = min(k) if abs(k[0] - k[1]) == 1 else (n - 1 if max(k) == n - 1 else 900)
    for f in s.bm.faces:
        r, c = divmod(f[s.tag], 1000)
        f[s.tag] = r * 1000 + twin[c]
    return s


# ---- gearcases -----------------------------------------------------------------------------------------------

def _fin(u, tmax, te):
    """Half thickness along the chord, 0..1: elliptic nose, parabolic run to a cut-off trailing edge."""
    front = np.sqrt(np.clip(1 - ((tmax - np.minimum(u, tmax)) / tmax) ** 2, 0, 1))
    return np.where(u < tmax, front, 1 - (1 - te) * (np.maximum(u - tmax, 0) / (1 - tmax)) ** 2)


def leg(le, te, thick, bullet, axis_y, tail, bottom, cols=13, rows=None, tmax=.42, edge=.003, power=2.6, mat='alloy_cast', radius=.0015):
    """Strut, bullet and skeg from the side view, one closed skin with fillets where the bullet meets the fin.

    le, te    (z, y) points of the leading and trailing edge, from the top to the tip of the skeg
    thick     (y, half thickness) points
    bullet    (z, radius) points of the bullet from its nose to its end at z = tail
    axis_y    height of the propeller shaft, tail: aft end of the bullet
    rows      heights of the grid (made from the bullet when missing)
    """
    le, te, thick, bullet = (np.asarray(a, float) for a in (le, te, thick, bullet))
    R = bullet[:, 1].max()
    top = le[:, 1].max()
    if rows is None:
        above = np.linspace(top, axis_y + R * 1.12, max(4, int((top - axis_y - R) / .028)))
        ring = axis_y + R * np.sin(np.radians([82, 62, 44, 27, 10, -8, -25, -42, -60, -76]))
        below = np.linspace(axis_y - R * 1.04, bottom, max(4, int((axis_y - R - bottom) / .04)))
        rows = np.concatenate([above, ring, below])
    rows = np.asarray(rows, float)
    if not near():
        cols = segs(cols, 4)
        rows = rows[sorted({0, len(rows) - 1, *np.linspace(0, len(rows) - 1, segs(len(rows), 5)).round().astype(int)})]

    def at(curve, y, k):
        o = np.argsort(curve[:, 1 - k])
        return np.interp(y, curve[o, 1 - k], curve[o, k])
    fine = through(bullet, 12)
    bz, br = fine[:, 0], np.maximum(fine[:, 1], 0)
    fine_le, fine_te = through(le, 10), through(te, 10)
    fine_t = through(thick, 10)
    u = 1 - np.cos(np.linspace(0, math.pi / 2, cols))
    u = .75 * u + .25 * np.linspace(0, 1, cols) ** 1.5
    G = []
    for y in rows:
        d = abs(y - axis_y)
        zl, zt = at(fine_le, y, 0), at(fine_te, y, 0)
        t = float(at(fine_t[:, ::-1], y, 0))
        z0, z1 = zl, zt
        if d < R:
            reach = bz[np.argmax(br >= d)]                       # where the bullet starts at this height
            z0, z1 = min(zl, reach), tail
        z = z0 + (z1 - z0) * u
        a = np.where((z >= zl) & (z <= zt + 1e-9), t * _fin(np.clip((z - zl) / (zt - zl), 0, 1), tmax, min(1, edge / t)), 0)
        if d < R:                                              # the fin fades out aft of its trailing edge
            a = np.where(z > zt, 0, a)
        b = np.sqrt(np.maximum(np.interp(z, bz, br, left=0) ** 2 - d * d, 0)) if d < R else 0 * z
        x = (a ** power + b ** power) ** (1 / power)
        x[0] = 0
        G.append(np.stack([x, np.full(cols, y), z], 1))
    G = np.array(G)
    ring = np.concatenate([G[:, ::-1], G[:, 1:] * (-1, 1, 1)], 1)       # stern starboard, nose, stern port
    s = skin(ring, {0: radius, ring.shape[1] - 1: radius}, {}, True, mat)
    s.cap(-1, radius=min(radius, .001))
    return s


# ---- UVs -----------------------------------------------------------------------------------------------------

def boxed(g):
    """UV0 in metres for parts without a direction: each face is projected from the side it looks to."""
    out = Geo()
    for c in g.chunks:
        n = np.cross(c.P[c.F[:, 1]] - c.P[c.F[:, 0]], c.P[c.F[:, 2]] - c.P[c.F[:, 0]])
        side = np.argmax(np.abs(n), 1)
        for k in range(3):
            F = c.F[side == k]
            if not len(F):
                continue
            used, inv = np.unique(F, return_inverse=True)
            P = c.P[used]
            uv = P[:, [(2, 1), (0, 2), (0, 1)][k]]
            out.chunks.append(Chunk(c.mat, P, c.N[used], uv, inv.reshape(-1, 3), c.label))
    return out
