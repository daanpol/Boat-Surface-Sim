"""Fair helmet surfaces and the parts that follow them. Metres, angles in degrees, rest pose of figure.load().

SHAPE   form = Form(centre, side, width, power)   a helmet without openings. Every direction from its centre meets the
                                      surface once, so shell, trims, plates and straps all lie on one fair surface.
        polar(azimuth, elevation)     directions: azimuth 0 = ahead, 90 = starboard, 180 = behind
        form.at(d, lift)              points in the directions d, lifted along the normal; form.normal(d), form.height(p)
EDGES   form.edge(points, n)          closed symmetric edge through (azimuth, elevation) points of the starboard half
        Net(form, inner, outer)       smooth coordinates (t, s) between two edges, whose rows and columns follow creases
PARTS   shell, open_shell, visor, sheet, Edge.moulding, ribbon, strap, plate, stud, tube: see their docstrings. All return mesh objects.
        finish(name, parts, bone)     joins parts, unwraps, packs and tags them for the gear interface
"""
import math

import bmesh
import bpy
import numpy as np
from mathutils.bvhtree import BVHTree
from mathutils.geometry import delaunay_2d_cdt

import hz

MIRROR = np.array([-1.0, 1.0, 1.0])


def unit(v):
    v = np.asarray(v, float)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def polar(azimuth, elevation):
    a, e = np.radians(np.asarray(azimuth, float)), np.radians(np.asarray(elevation, float))
    return np.stack(np.broadcast_arrays(np.sin(a) * np.cos(e), np.cos(a) * np.cos(e), np.sin(e)), -1)


def lengths(p):
    """Distance along a polyline, 0 at its start."""
    return np.concatenate([[0.0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])


def spaced(values, at, want):
    """Rows of `values`, known at the increasing positions `at`, looked up at `want`."""
    return np.stack([np.interp(want, at, values[:, k]) for k in range(values.shape[1])], -1)


class Closed:
    """Cubic spline through values on a circle. Its curvature is continuous, so highlights run through the knots."""

    def __init__(self, at, values, period):
        self.t, self.v, self.period = np.asarray(at, float), np.asarray(values, float), period
        self.h = np.diff(np.append(self.t, self.t[0] + period))
        n, wide = len(self.h), self.h.reshape(-1, *[1] * (self.v.ndim - 1))
        slope = (np.roll(self.v, -1, 0) - self.v) / wide
        a = np.zeros((n, n))
        for i in range(n):
            a[i, i - 1] += self.h[i - 1]
            a[i, i] += 2 * (self.h[i - 1] + self.h[i])
            a[i, (i + 1) % n] += self.h[i]
        self.m = np.linalg.solve(a, 6 * (slope - np.roll(slope, 1, 0)))

    def __call__(self, t):
        t = np.mod(np.asarray(t, float) - self.t[0], self.period) + self.t[0]
        i = np.clip(np.searchsorted(self.t, t, side='right') - 1, 0, len(self.t) - 1)
        j = (i + 1) % len(self.t)
        shape = t.shape + (1,) * (self.v.ndim - 1)
        h = self.h[i].reshape(shape)
        b = (t - self.t[i]).reshape(shape) / h
        a = 1 - b
        return a * self.v[i] + b * self.v[j] + ((a ** 3 - a) * self.m[i] + (b ** 3 - b) * self.m[j]) * h * h / 6


def ring(knots):
    """Closed curve over the angle in degrees from (angle, value) pairs."""
    t, v = np.array(sorted(knots), float).T
    return Closed(t, v, 360.0)


class Form:
    """A helmet without openings.

    side    (angle, radius) of its outline seen from the side, about `centre`: 0 ahead, 90 up, 180 behind, 270 down
    width   half the width at the temples
    power   (angle, exponent) of the sections from the outline to the temple: 2 an ellipse, less pointed, more full
    relief  function of directions, metres to add
    """

    def __init__(self, centre, side, width, power, relief=None):
        self.c, self.width, self.relief = np.asarray(centre, float), width, relief
        self.side, self.power = ring(side), ring(power)

    def radius(self, d):
        d = np.asarray(d, float)
        angle = np.degrees(np.arctan2(d[..., 2], d[..., 1]))
        n = self.power(angle)
        r = ((np.hypot(d[..., 1], d[..., 2]) / self.side(angle)) ** n + (np.abs(d[..., 0]) / self.width) ** n) ** (-1 / n)
        return r if self.relief is None else r + self.relief(d)

    def height(self, p):
        """Distance of points above the surface, measured from the centre."""
        q = np.asarray(p, float) - self.c
        r = np.linalg.norm(q, axis=-1)
        return r - self.radius(q / np.maximum(r, 1e-9)[..., None])

    def normal(self, d):
        d = unit(d)
        p, e = self.c + d * self.radius(d)[..., None], 1e-4
        return unit(np.stack([self.height(p + e * k) - self.height(p - e * k) for k in np.eye(3)], -1))

    def at(self, d, lift=0.0):
        d, lift = unit(d), np.asarray(lift, float)
        p = self.c + d * self.radius(d)[..., None]
        return p + lift[..., None] * self.normal(d) if np.any(lift) else p

    def toward(self, p):
        return unit(np.asarray(p, float) - self.c)

    def space(self, d, n):
        """n directions at equal distances along the closed curve d."""
        d = np.concatenate([d, d[:1]])
        s = lengths(self.at(d))
        return unit(spaced(d, s, np.linspace(0, s[-1], n + 1)[:-1]))

    def edge(self, points, n):
        """Closed edge, mirrored to port. The points run from one crossing of the middle plane to the other."""
        half = polar(*np.array(points, float).T)
        d = np.concatenate([half, half[-2:0:-1] * MIRROR])
        t = lengths(np.concatenate([d, d[:1]]))
        return self.space(unit(Closed(t[:-1], d, t[-1])(np.linspace(0, t[-1], 1441)[:-1])), n)

    def track(self, points, n, lifts=None):
        """Open path through (azimuth, elevation) points: n directions at equal distances and the lift at each."""
        d = unit(np.array(hz.shape2d.catmull_rom([tuple(p) for p in polar(*np.array(points, float).T)], 24)))
        s = lengths(self.at(d))
        want = np.linspace(0, s[-1], n)
        lift = np.zeros(n) if lifts is None else np.interp(want, s[::24], lifts)
        return unit(spaced(d, s, want)), lift


def refine(values, k):
    """Every interval of an increasing list cut into k equal parts."""
    v = np.asarray(values, float)
    return np.interp(np.arange((len(v) - 1) * k + 1) / k, np.arange(len(v)), v)


def ramp(x, low, high):
    """0 below low, 1 above high, rounded at both ends."""
    f = np.clip((np.asarray(x, float) - low) / (high - low), 0, 1)
    return f * f * (3 - 2 * f)


class Net:
    """Smooth coordinates on a form between two edges.

    t = 0 on the inner edge (eye port), 1 on the outer edge (neck). s = 0 in the middle plane above, .5 below, running
    round over starboard; s and 1 - s are mirror images. A Moebius map turns the two edges into nearly concentric circles.
    Straight lines there are a smooth grid with right angles on the helmet, over the crown as well as down the short chin.
    Rows and columns can be led along drawn lines, so that creases of the shell fall on edges of the mesh.

    even    0: cells close to square, 1: equal steps along every column
    across  the same for the columns along the outer edge
    """
    T, S = 120, 360

    def __init__(self, form, inner, outer, even=.75, across=.5):
        self.form, self.rows, self.columns = form, [], []
        n = 2 * self.S
        inner, outer = form.edge(inner, n), form.edge(outer, 2 * n)
        ahead, side = unit(inner.mean(0) * [0, 1, 1]), np.array([1.0, 0, 0])
        up = np.cross(ahead, side)
        plane = lambda d: (d @ side + 1j * (d @ up)) / (1 - d @ ahead)
        t0, b0, t1, b1 = (plane(e[k]).imag for e, k in ((inner, 0), (inner, n // 2), (outer, 0), (outer, n)))
        total = 2 * (t0 * b0 - t1 * b1) / (t0 + b0 - t1 - b1)
        half = math.sqrt(total ** 2 / 4 - (t0 + b0) * total / 2 + t0 * b0)
        a, b = 1j * (total / 2 - half), 1j * (total / 2 + half)

        def flat(d):
            w = np.log((plane(d) - a) / (plane(d) - b))
            return w.real + 1j * np.unwrap(w.imag)

        w0, w1 = flat(inner), flat(outer)
        turn = lambda w: np.abs(w.imag - w.imag[0]) / (2 * math.pi)
        key = across * np.arange(2 * n) / (2 * n) + (1 - across) * turn(w1)
        want = across * np.arange(n) / n + (1 - across) * turn(w0)
        w1 = np.interp(want, key, w1.real) + 1j * np.interp(want, key, w1.imag)
        w1 += 2j * math.pi * np.round((w0[0] - w1[0]).imag / (2 * math.pi))
        t = np.linspace(0, 1, self.T + 1)
        w = np.exp(w0 + (w1 - w0) * t[:, None])[:, :self.S + 1]
        z = (a - b * w) / (1 - w)
        size = np.abs(z) ** 2
        d = ((2 * z.real)[..., None] * side + (2 * z.imag)[..., None] * up + (size - 1)[..., None] * ahead) / (size + 1)[..., None]
        for j in range(self.S + 1):
            s = lengths(form.at(d[:, j]))
            d[:, j] = unit(spaced(d[:, j], even * s / s[-1] + (1 - even) * t, t))
        self.table = d

    def find(self, d):
        """(t, s) of directions on the starboard half."""
        flat = self.table.reshape(-1, 3)
        k = np.argmax(np.asarray(d) @ flat.T, 1)
        i, j = np.clip(k // (self.S + 1), 0, self.T - 1), np.clip(k % (self.S + 1), 0, self.S - 1)
        o = self.table[i, j]
        a, b = self.table[i + 1, j] - o, self.table[i, j + 1] - o
        g = np.array([np.linalg.lstsq(np.stack([a[m], b[m]], 1), d[m] - o[m], rcond=None)[0] for m in range(len(d))])
        return (i + g[:, 0]) / self.T, .5 * (j + g[:, 1]) / self.S

    def lead(self, points, row=None, column=None):
        """Lead the row t = `row` or the column s = `column` along (azimuth, elevation) points on starboard."""
        t, s = self.find(self.form.track(points, 90)[0])
        along, off = (t, s) if row is None else (s, t)
        o = np.argsort(along)
        lines = self.columns if row is None else self.rows
        lines.append((column if row is None else row, along[o], off[o]))
        lines.sort(key=lambda line: line[0])
        return self

    @staticmethod
    def _warp(x, along, lines, last):
        """Piecewise linear map of x that takes every led line to its place at `along`."""
        knots = [0.0] + [k for k, _, _ in lines] + [last]
        places = [np.zeros_like(along)] + [np.interp(along, a, b) for _, a, b in lines] + [np.full_like(along, last)]
        out = np.zeros_like(x)
        for k in range(len(knots) - 1):
            f = (x - knots[k]) / (knots[k + 1] - knots[k])
            out = np.where((f >= 0) & (x <= knots[k + 1] + 1e-12), places[k] + f * (places[k + 1] - places[k]), out)
        return out

    def at(self, t, s):
        """Directions at coordinates (any shape)."""
        t, s = np.broadcast_arrays(np.asarray(t, float), np.asarray(s, float))
        u = np.minimum(s, 1 - s)
        t0, v = t, u
        for _ in range(4 if self.rows and self.columns else 1):     # each kind of line is known along the other coordinate
            t = self._warp(t0, v, self.rows, 1.0) if self.rows else t0
            v = self._warp(u, t, self.columns, .5) if self.columns else u
        i, j = np.clip(t, 0, 1) * self.T, np.clip(v / .5, 0, 1) * self.S
        i0, j0 = np.minimum(i.astype(int), self.T - 1), np.minimum(j.astype(int), self.S - 1)
        f, g = (i - i0)[..., None], (j - j0)[..., None]
        q = self.table
        d = (q[i0, j0] * (1 - f) + q[i0 + 1, j0] * f) * (1 - g) + (q[i0, j0 + 1] * (1 - f) + q[i0 + 1, j0 + 1] * f) * g
        return unit(d * np.where((s > .5)[..., None], MIRROR, 1.0))


def around(half):
    """Columns for the whole circle from those of the starboard half, 0 .. .5."""
    half = np.asarray(half, float)
    return np.concatenate([half, 1 - half[-2:0:-1]])


# ---- parts ----------------------------------------------------------------------------------------------------------

def sheet(name, points, *materials, closed=True, face='auto', cuts=(0,), slot=None, creases=((), ())):
    """Mesh of a grid of points (rows, columns, 3), to be unwrapped along the columns `cuts`.
    face    'auto' away from the middle, 'keep' the side from which columns run right when rows run up, 'flip' the other
    slot    function (row, column) -> material number
    creases (columns, rows) with a break in the shading"""
    lf = hz.loft.loft([[tuple(p) for p in row] for row in points], name=name, samples_u=1, samples_v=1, closed_u=closed,
                      orient=face, materials=materials)
    me, columns = lf.obj.data, len(points[0])
    for c in cuts if closed or cuts != (0,) else ():
        for e in lf.u_line(c):
            me.edges[e].use_seam = True
    for e in [e for c in creases[0] for e in lf.u_line(c)] + [e for r in creases[1] for e in lf.v_line(r)]:
        me.edges[e].use_edge_sharp = True
    if slot:
        for f in me.polygons:
            f.material_index = slot(f.index // columns, f.index % columns)
    lf.obj['unwrap'] = True
    return lf.obj


def shell(net, half, rows, inner, outer, relief, *materials, few=(), beyond=.31, cuts=(), creases=((), ()), slot=None, k=1):
    """The painted shell between the mouldings of its two edges.

    half, rows    coordinates of the columns of the starboard half and of the rows in the middle plane
    inner, outer  width of the mouldings at the eye port and at the neck, metres
    relief        function (t, s) -> metres above the fair form
    few           numbers of the rows that also run over the short chin guard, which begins behind the column `beyond`
    cuts          columns of the starboard half to unwrap along, creases: (columns, rows) with a break in the shading
    slot          function (row number, middle column) -> material number
    k             subdivisions, for the dense twin
    """
    s, fine = around(refine(half, k)), refine(rows, k)
    first, last = Edge(net, s).t(inner), Edge(net, s, neck=True).t(outer)
    f = np.clip((fine - first[0]) / (last[0] - first[0]), 0, 1)
    f[0], f[-1] = 0, 1
    f, n, u = np.repeat(f[:, None], len(s), 1), len(s), np.minimum(s, 1 - s)
    if k == 1 and few:
        kept = np.array([max(r for r in few if r <= i) for i in range(len(f))])
        f = np.where(u > beyond, f[kept], f)
    both_sides = lambda columns: [c for v in columns for c in {half.index(v) * k, (n - half.index(v) * k) % n}]
    t = first + (last - first) * f
    o = sheet('shell', net.form.at(net.at(t, s), relief(t, s)), *materials, cuts=both_sides(cuts),
              creases=(both_sides(creases[0]), creases[1]) if k == 1 else ((), ()),
              slot=slot and (lambda r, c: slot(r // k, (u[c] + u[(c + 1) % n]) / 2)))
    return hz.mesh.merge(o, 1e-6)


class Edge:
    """The rim of an opening as a moving frame, for mouldings and linings that follow it."""

    def __init__(self, net, s, neck=False):
        self.net, self.s, self.neck = net, s, neck
        d = net.at(1.0 if neck else 0.0, s)
        self.p, self.n = net.form.at(d), net.form.normal(d)
        along = unit(np.roll(self.p, -1, 0) - np.roll(self.p, 1, 0))
        self.b = unit(np.cross(along, self.n)) * (-1 if neck else 1)
        columns = net.form.at(net.at(np.linspace(0, 1, 41)[:, None], np.asarray(s)[None]))
        self.length = np.linalg.norm(np.diff(columns, axis=0), axis=2).sum(0)

    def t(self, across):
        """Net coordinate of the line `across` metres from the edge."""
        f = np.asarray(across, float) / self.length
        return 1 - f if self.neck else f

    def at(self, across, up=0.0):
        """Points `across` metres from the edge on the shell (negative: in the opening) and `up` metres above it."""
        across, up = np.broadcast_to(across, self.length.shape), np.broadcast_to(up, self.length.shape)
        on = self.net.form.at(self.net.at(self.t(np.maximum(across, 0)), self.s), up.copy())
        off = self.p + across[:, None] * self.b + up[:, None] * self.n
        return np.where((across > 0)[:, None], on, off)

    def moulding(self, name, profile, material, more=()):
        """A strip with the cross-section [(across, up), ...], listed from the shell to the inside of the opening, and
        `more` rows of points."""
        n = len(self.s)
        return sheet(name, [*(self.at(a, u) for a, u in profile), *more], material, face='flip' if self.neck else 'keep',
                     cuts=(0, n // 4, n // 2, n - n // 4))


class Rim:
    """The single edge of an open helmet, round the face and the nape, as a moving frame. The loop starts in the middle of
    the brow and runs to starboard. across: metres onto the shell, negative in the opening; up: metres above it."""

    def __init__(self, form, loop):
        self.form, self.p, self.n = form, form.at(loop), form.normal(loop)
        self.b = unit(np.cross(unit(np.roll(self.p, -1, 0) - np.roll(self.p, 1, 0)), self.n))

    def at(self, across, up=0.0):
        across, up = (np.broadcast_to(v, len(self.p)).astype(float) for v in (across, up))
        on = self.form.at(self.form.toward(self.p + across[:, None] * self.b), up)
        return np.where((across > 0)[:, None], on, self.p + across[:, None] * self.b + up[:, None] * self.n)

    def moulding(self, name, profile, material):
        n = len(self.p)
        return sheet(name, [self.at(a, u) for a, u in profile], material, face='keep', cuts=(0, n // 4, n // 2, n - n // 4))


def open_shell(net, corner, columns, rows, lower, relief, *materials, few=(), beyond=.8, cuts=(), k=1):
    """Shell without a chin guard: the net of a full helmet up to the column through `corner` (azimuth, elevation).

    columns  steps from the middle to the corner
    rows     positions 0..1 from the brow to the nape
    lower    [(share of the way to the corner, last position)] raises the lower edge towards the corner and rounds it
    few      numbers of the rows that go on behind the share `beyond`; cuts: column numbers to unwrap along
    Returns the mesh and a function n -> n directions along its edge, for a Rim."""
    last = net.find(polar(*corner)[None])[1][0]

    def grid(share, t):
        u = np.abs(share) * last
        return net.at(t * np.interp(np.abs(share), *np.array(lower, float).T), np.where(share < 0, 1 - u, u) % 1.0)

    def edge(n):
        x, y = np.linspace(0, 1, 200), np.linspace(0, 1, 60)
        parts = [grid(x, 0 * x), grid(0 * y + 1, y), grid(np.linspace(1, -1, 400), np.ones(400)), grid(0 * y - 1, y[::-1]), grid(x - 1, 0 * x)]
        return net.form.space(np.concatenate([q[:-1] for q in parts]), n)

    near = np.linspace(0, 1, columns * k + 1) ** 1.5        # the columns fan out over the crown: closer steps in the middle
    share, t = np.concatenate([-near[:0:-1], near]), refine(rows, k)
    t = np.repeat(t[:, None], len(share), 1)
    if k == 1 and few:
        kept = np.array([max(r for r in few if r <= i) for i in range(len(t))])
        t = np.where(np.abs(share) > beyond, t[kept], t)
    u = np.abs(share) * last
    o = sheet('shell', net.form.at(grid(share, t), relief(t, u)), *materials, closed=False, cuts=[c * k for c in cuts])
    return hz.mesh.merge(o, 1e-6), edge


def ribbon(name, path, ups, profile, material, closed=False, cap=False, sharp=(), closed_profile=False, scales=None):
    """A strip along a path. Profile (across, up) in metres, walked so that `up` is outside. Seen along the path,
    `across` points to its right."""
    return hz.mesh.sweep(profile, [tuple(p) for p in path], name=name, ups=[tuple(u) for u in ups], closed_path=closed,
                         closed_profile=closed_profile, cap=cap, sharp=sharp, materials=[material], scales=scales)


def strap(name, form, points, lifts, width, material, n=24, thick=.0018, lanes=3):
    """A band that hugs the shell along (azimuth, elevation) points, also across its width."""
    d, lift = form.track(points, n, lifts)
    p, up = form.at(d), form.normal(d)
    along = np.gradient(p, axis=0)
    b = unit(np.cross(along, up))
    offsets = np.linspace(-.5, .5, lanes + 1) * width
    top = [form.at(form.toward(p + a * b), lift + thick) for a in offsets]
    sides = [form.at(form.toward(p + a * b), lift - .0006) for a in offsets[[0, -1]]]
    return hz.mesh.smooth(sheet(name, [sides[0], *top, sides[1]], material, closed=False, face='flip'), 40)


def inside(polygon, points):
    """Which 2D points lie in a polygon."""
    a, b = np.asarray(polygon, float), np.roll(np.asarray(polygon, float), -1, 0)
    x, y = np.asarray(points, float)[:, None, 0], np.asarray(points, float)[:, None, 1]
    crosses = (a[:, 1] > y) != (b[:, 1] > y)
    with np.errstate(divide='ignore', invalid='ignore'):
        left = x < (b[:, 0] - a[:, 0]) * (y - a[:, 1]) / (b[:, 1] - a[:, 1]) + a[:, 0]
    return (crosses & left).sum(1) % 2 == 1


def fill(outlines, step):
    """Triangles over the region inside outlines[0] and outside the others: (points, triangles)."""
    pts, edges = [], []
    for o in outlines:
        k = len(pts)
        pts += [tuple(p) for p in o]
        edges += [(k + i, k + (i + 1) % len(o)) for i in range(len(o))]
    if step:
        o = np.array(outlines[0])
        lo, hi = o.min(0), o.max(0)
        x, y = (np.linspace(lo[k], hi[k], max(2, int(round((hi[k] - lo[k]) / step)) + 1)) for k in (0, 1))
        grid = np.stack(np.meshgrid(x, y), -1).reshape(-1, 2)
        rim = np.concatenate([hz_resample(o, step * .3) for o in outlines])
        clear = np.min(np.linalg.norm(grid[:, None] - rim[None], axis=2), axis=1) > step * .45
        keep = clear & inside(outlines[0], grid) & ~np.any([inside(o, grid) for o in outlines[1:]] or [np.zeros(len(grid), bool)], 0)
        pts += [tuple(p) for p in grid[keep]]
    co, _, faces, *_ = delaunay_2d_cdt([hz.mesh.Vector(p) for p in pts], edges, [], 0, 1e-7)
    co = np.array([tuple(c) for c in co])
    faces = np.array([tuple(f) for f in faces])
    middle = co[faces].mean(1)
    keep = inside(outlines[0], middle)
    for o in outlines[1:]:
        keep &= ~inside(o, middle)
    return co, faces[keep]


def hz_resample(outline, step):
    return np.array(hz.shape2d.resample([tuple(p) for p in outline], step=step, closed=True))


def soften(outline, r, n=1):
    """Round the corners of a 2D outline: every corner becomes n + 1 points."""
    o, out = np.asarray(outline, float), []
    for k in range(len(o)):
        v, a, b = o[k], o[k - 1] - o[k], o[(k + 1) % len(o)] - o[k]
        a, b = (v + e * min(r / np.linalg.norm(e), .45) for e in (a, b))
        out += [tuple((1 - t) ** 2 * a + 2 * t * (1 - t) * v + t * t * b) for t in np.linspace(0, 1, n + 1)]
    return out


def whole(half):
    """Both halves of an outline whose right half runs from the middle above to the middle below."""
    return [tuple(p) for p in half] + [(-x, y) for x, y in half[::-1] if x > 1e-6]


class Patch:
    """Flat drawing on a curved shell: (right, up) in metres around a direction, seen from outside."""

    def __init__(self, form, centre, up=(0, 0, 1)):
        self.form, self.o = form, form.at(np.asarray(centre, float))
        n = form.normal(centre)
        self.up = unit(np.asarray(up, float) - n * np.dot(up, n))
        self.right = np.cross(self.up, n)

    def to(self, uv, lift=0.0):
        uv = np.atleast_2d(np.asarray(uv, float))
        q = self.o + uv[:, :1] * self.right + uv[:, 1:2] * self.up
        return self.form.at(self.form.toward(q), np.broadcast_to(lift, len(uv)).copy())

    def flat(self, p):
        """Drawing coordinates of points on the shell; far away for those that look elsewhere."""
        n, d = np.cross(self.right, self.up), self.form.toward(p)
        facing = d @ n
        q = self.form.c + d * ((self.o - self.form.c) @ n / np.maximum(facing, .2))[..., None] - self.o
        return np.where((facing > .2)[..., None], np.stack([q @ self.right, q @ self.up], -1), 9.0)


def plate(name, patch, outline, height, bevel, material, holes=(), step=.014, base=-.0006, floor=None, floor_lift=.0006,
          back=False):
    """A moulded part on the shell: raised by `height`, with bevelled edges and holes that show `floor` underneath.
    Outlines are drawn on `patch`. back: close the underside at `base`."""
    ccw = lambda o: list(o) if hz.shape2d.signed_area(o) > 0 else list(o)[::-1]
    outline, holes = ccw(outline), [ccw(h) for h in holes]
    inset = lambda o, by: np.array(hz.shape2d.offset_polyline([tuple(p) for p in o], by, closed=True))
    tops = [inset(outline, bevel)] + [inset(h, -bevel) for h in holes]
    co, tris = fill(tops, step)
    bm = bmesh.new()
    uvl = hz.mesh.uv_layer(bm)
    top = [bm.verts.new(p) for p in patch.to(co, height)]

    def face(verts, uvs, slot=0):
        f = bm.faces.new(verts)
        f.smooth, f.material_index = True, slot
        for loop, uv in zip(f.loops, uvs):
            loop[uvl].uv = uv

    for t in tris:
        t = t if np.cross(co[t[1]] - co[t[0]], co[t[2]] - co[t[0]]) > 0 else t[::-1]
        face([top[i] for i in t], [co[i] for i in t])
    first = 0
    for k, o in enumerate([outline, *holes]):
        out = 1 if k == 0 else -1
        n = len(o)
        low = base if k == 0 else floor_lift
        rows = [(np.arange(first, first + n), tops[k])]
        for lift, by in ((height - bevel, 0.0), (low, -(height - bevel - low))):
            p = patch.to(np.array(o), lift)
            rows.append(([bm.verts.new(q) for q in p], inset(o, out * by)))
        rows[0] = ([top[i] for i in rows[0][0]], tops[k])
        for (va, ua), (vb, ub) in zip(rows, rows[1:]):
            for i in range(n):
                j = (i + 1) % n
                quad, uvs = [va[i], vb[i], vb[j], va[j]], [ua[i], ub[i], ub[j], ua[j]]
                face(quad if out > 0 else quad[::-1], uvs if out > 0 else uvs[::-1])
        if k and floor:
            fc, ft = fill([o], step)
            fv = [bm.verts.new(q) for q in patch.to(fc, floor_lift)]
            for t in ft:
                t = t if np.cross(fc[t[1]] - fc[t[0]], fc[t[2]] - fc[t[0]]) > 0 else t[::-1]
                face([fv[i] for i in t], [fc[i] for i in t], 1)
        first += n
    if back:
        bc, bt = fill([outline, *holes], step)
        bv = [bm.verts.new(q) for q in patch.to(bc, base)]
        for t in bt:
            t = t[::-1] if np.cross(bc[t[1]] - bc[t[0]], bc[t[2]] - bc[t[0]]) > 0 else t
            face([bv[i] for i in t], [bc[i] for i in t])
    o = hz.mesh.smooth(hz.mesh.to_object(bm, name, materials=[material] + ([floor] if floor else [])), 60)
    hz.hardsurface.weighted_normal(o)
    return o


def open_under(shell, patch, outline, reach):
    """Cut a hole in the shell for a part that covers it. Vertices closer than `reach` to the outline move onto it, so the
    cut needs no new triangles; the border of the part hides it."""
    ring = hz_resample(np.array(outline), .002)
    bm = hz.mesh.bm_of(shell)
    bm.verts.ensure_lookup_table()
    uv = patch.flat(np.array([v.co for v in bm.verts]))
    away = np.linalg.norm(uv[:, None] - ring[None], axis=2)
    close = np.flatnonzero(away.min(1) < reach)
    if len(close):
        uv[close] = ring[away[close].argmin(1)]
        for i, p in zip(close, patch.to(uv[close])):
            bm.verts[i].co = p
    within = inside(np.array(outline) * .999, uv)
    within[close] = True
    gone = [f for f in bm.faces if all(within[v.index] for v in f.verts)
            and inside(outline, [np.mean([uv[v.index] for v in f.verts], 0)])[0]]
    bmesh.ops.delete(bm, geom=gone, context='FACES')
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    hz.mesh.write(bm, shell)


def stud(name, at, axis, profile, material, sides=12):
    """A turned part (screw, post, button). Profile (along the axis, radius) from the surface outwards."""
    o = hz.mesh.revolve(profile, sides, axis='Z', name=name, materials=[material], smooth=True, flip=True,
                        uv_u=2 * math.pi * max(r for _, r in profile))
    turn = hz.mesh.Vector((0, 0, 1)).rotation_difference(hz.mesh.Vector(axis)).to_matrix().to_4x4()
    turn.translation = hz.mesh.Vector(at)
    return hz.mesh.smooth(hz.mesh.transform(o, turn), 40)


def visor(form, outline, material, columns, rows, lift=0.0, thick=.003, turn=lambda p: p):
    """A see-through shield: a zip between the upper and the lower edge of its outline that closes at the pivots, and its rim.

    outline  (azimuth, elevation) points of the starboard half, from the middle above over the pivot to the middle below
    turn     moves the points, for a raised visor"""
    d = form.edge(outline, 720)[:361]
    s = lengths(form.at(d))
    tip = s[np.argmin(d[:, 1])]
    f = np.concatenate([np.linspace(0, .87, columns - 3), [.93, .975, 1]])
    top, low = unit(spaced(d, s, f * tip)), unit(spaced(d, s, s[-1] - f * (s[-1] - tip)))
    t = np.linspace(0, 1, rows + 1)[:, None, None]
    half = unit(top * (1 - t) + low * t)
    grid = np.concatenate([half[:, :0:-1] * MIRROR, half], 1)
    m = columns - 1
    rim = np.concatenate([grid[0, m:], grid[-1, -2:0:-1], grid[0, :m]])
    at = lambda d, h: turn(form.at(d, np.full(d.shape[:-1], lift + h)))
    return [sheet('visor_face', at(grid, 0.0), material, closed=False, face='keep'),
            sheet('visor_rim', [at(rim, -thick), at(rim, 0.0)], material, face='keep')]


def tube(name, path, radius, material, sides=10, cap=False, scales=None):
    return hz.mesh.sweep(hz.shape2d.circle(radius, sides)[::-1], [tuple(p) for p in path], name=name, closed_profile=True,
                         cap=cap, materials=[material], scales=scales)


def mirrored(obj, name=None):
    """The port copy of a starboard part. It keeps the UV, so both share their piece of the texture."""
    o = hz.scene.duplicate(obj, name or obj.name + '_port')
    o.data.transform(hz.mesh.Matrix.Scale(-1, 4, (1, 0, 0)))
    o.data.flip_normals()
    return o


def both(obj):
    return [obj, mirrored(obj)]


class Skin:
    """The body as a surface to fit on."""

    def __init__(self, fig):
        import figure
        o = figure.surface(fig.body, 2)
        self.co = figure.coordinates(o.data)
        self.tree = BVHTree.FromPolygons([tuple(p) for p in self.co], [tuple(p.vertices) for p in o.data.polygons])
        hz.scene.delete(o)

    def near(self, p):
        """Closest point and its normal."""
        q, n, _, _ = self.tree.find_nearest(tuple(p))
        return np.array(q), np.array(n)

    def hit(self, p, d, far=.2):
        q, n, _, _ = self.tree.ray_cast(tuple(p), tuple(unit(d)), far)
        return None if q is None else np.array(q)


# ---- finishing ------------------------------------------------------------------------------------------------------

def unwrap(obj, rounds=80):
    """Unwrap along the marked seams with little stretch."""
    with hz.scene.edit_mode([obj]):
        bpy.ops.uv.unwrap(method='MINIMUM_STRETCH', fill_holes=False, no_flip=True, iterations=rounds, margin=.002)
    return obj


def boxed(obj, angle=50):
    """Apply the modifiers of a part that got its thickness from them, and unwrap it by its flat sides."""
    hz.scene.apply_modifiers(obj)
    obj['unwrap'] = False
    hz.uv.smart_project(obj, angle=angle)
    return obj


def dense(name, parts):
    """The high twin '<name>_hi' that is baked into the normal map of '<name>'."""
    for p in parts:
        hz.scene.apply_modifiers(p)
    return hz.scene.join(parts, name + '_hi')


def finish(name, parts, bone='head', layer=1, detail=1.2, margin=.004):
    """One object of all parts, with equal texture density, packed UV and the tags of the gear interface."""
    parts = [p for p in parts if p is not None]
    for p in parts:
        if p.modifiers:
            hz.scene.apply_modifiers(p)
        if p.get('unwrap'):
            unwrap(p)
    obj = hz.scene.join(parts, name)
    hz.uv.atlas(obj, margin=margin)
    hz.scene.props(obj, bone=bone, layer=layer, detail=detail)
    return obj
