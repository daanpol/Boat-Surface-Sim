"""Cross-section lofting (curves -> surface) for car bodies, fuselages, bodywork panels, rocks, animal torsos.

    lf = hz.loft.loft(sections, samples_u=6, samples_v=8, sharp_u=[4], sharp_v=[2], mirror_x=True, subdivision=1)
    lf.obj                        the mesh object (dense quad grid; optional Mirror + Subsurf modifiers)
    lf.assign(slot, u0, u1, v0, v1)   material slot for the faces between control columns u0..u1 and stations v0..v1
    lf.u_line(k, v0, v1)          edge indices along the dense grid line through control column k (between stations)
    lf.v_line(k, u0, u1)          edge indices along the station line k (between control columns)
    lf.groove_u(k, v0, v1, width=0.004, depth=0.005)   real-geometry panel gap along a control column
    lf.groove_v(k, u0, u1, ...)                        ... along a station (do grooves last: they change topology)

`sections` is a list of K stations, each a list of C control points (x, y, z); every station must have the same C.
Each station is interpolated with a centripetal Catmull-Rom spline (samples_u points per span), then the dense
columns are interpolated across stations (samples_v per span). Indices listed in sharp_u / sharp_v break the
spline there (C0 corner, e.g. a shoulder line or the windscreen base) and those grid lines are marked sharp and
creased (so a Subsurf modifier keeps them crisp).

Conventions for a vehicle body (Blender: +Y forward, +X right, +Z up, ground at Z=0):
  * model the right half (x >= 0) and use mirror_x=True; the first and last control point of each station sit on
    x = 0 (bottom centre and roof centre);
  * control points in a station run bottom -> side -> top; stations run front -> rear. Normals then face
    outward (orient='auto' also flips the surface if most faces point inward).

    half_superellipse(y, z_center, half_width, half_height, exponent=2.5, n=9, tumblehome=0.0, flat_bottom=0.0)
        a ready-made station: bottom centre -> right side -> roof centre, superellipse cross-section.
"""
import math

import bmesh
import bpy
from mathutils import Vector

from . import hardsurface as _hs
from . import mesh as _mesh
from . import shape2d
from .util import fail


def _spline_with_breaks(points, samples, breaks, closed):
    """Interpolate a control polyline with Catmull-Rom, restarting at break indices. Returns (dense points,
    knot index of every control point in the dense list)."""
    P = [tuple(map(float, p)) for p in points]
    n = len(P)
    breaks = sorted({b % n for b in breaks})
    if samples <= 1:
        return list(P), list(range(n))
    if closed and not breaks:
        dense = shape2d.catmull_rom(P, samples=samples, closed=True)
        return dense, [k * samples for k in range(n)]
    if closed:
        # rotate so the first break is at index 0, close the loop, interpolate as open, drop the duplicate end
        r = breaks[0]
        Q = P[r:] + P[:r] + [P[r]]
        rb = sorted({(b - r) % n for b in breaks} | {n})
        dense, knots = _open_runs(Q, samples, rb)
        dense = dense[:-1]
        knots = knots[:-1]
        # map back to original control indices
        out_knots = [0] * n
        for k_rot, kd in enumerate(knots):
            out_knots[(k_rot + r) % n] = kd
        return dense, out_knots
    return _open_runs(P, samples, [b for b in breaks if 0 < b < n - 1])


def _open_runs(P, samples, breaks):
    """Each run between breaks is its own spline with `samples` points per span, so control point k always lands
    on dense index k * samples."""
    n = len(P)
    cuts = [0] + [b for b in breaks if 0 < b < n - 1] + [n - 1]
    dense = []
    for a, b in zip(cuts[:-1], cuts[1:]):
        run = P[a:b + 1]
        pts = shape2d.catmull_rom(run, samples=samples, closed=False) if len(run) > 2 else _lerp_run(run, samples)
        dense += pts[1:] if dense else pts
    return dense, [k * samples for k in range(n)]


def _lerp_run(run, samples):
    a, b = run
    return [tuple(a[i] + (b[i] - a[i]) * s / samples for i in range(len(a))) for s in range(samples)] + [tuple(b)]


class Loft:
    def __init__(self, obj, nu, nv, u_knots, v_knots, closed_u, closed_v):
        self.obj = obj
        self.nu, self.nv = nu, nv
        self.u_knots, self.v_knots = u_knots, v_knots
        self.closed_u, self.closed_v = closed_u, closed_v

    def vid(self, i, j):
        return (j % self.nv) * self.nu + (i % self.nu)

    def _span(self, knots, k0, k1, closed, count):
        a = 0 if k0 is None else knots[k0]
        b = (count - (0 if closed else 1)) if k1 is None else knots[k1]
        return a, b

    def _edges(self, pairs):
        me = self.obj.data
        lookup = {tuple(sorted(e.vertices)): e.index for e in me.edges}
        out = []
        for a, b in pairs:
            idx = lookup.get(tuple(sorted((a, b))))
            if idx is not None:
                out.append(idx)
        return out

    def u_line(self, k, v0=None, v1=None):
        """Edges along the stations direction through control column k, from station v0 to v1 (control indices)."""
        i = self.u_knots[k]
        a, b = self._span(self.v_knots, v0, v1, self.closed_v, self.nv)
        return self._edges([(self.vid(i, j), self.vid(i, j + 1)) for j in range(a, b)])

    def v_line(self, k, u0=None, u1=None):
        """Edges across a section at control station k, from control column u0 to u1."""
        j = self.v_knots[k]
        a, b = self._span(self.u_knots, u0, u1, self.closed_u, self.nu)
        return self._edges([(self.vid(i, j), self.vid(i + 1, j)) for i in range(a, b)])

    def faces(self, u0=None, u1=None, v0=None, v1=None):
        a, b = self._span(self.u_knots, u0, u1, self.closed_u, self.nu)
        c, d = self._span(self.v_knots, v0, v1, self.closed_v, self.nv)
        wanted = set()
        for j in range(c, d):
            for i in range(a, b):
                wanted.add(frozenset((self.vid(i, j), self.vid(i + 1, j), self.vid(i + 1, j + 1), self.vid(i, j + 1))))
        return [p.index for p in self.obj.data.polygons if frozenset(p.vertices) in wanted]

    def assign(self, slot, u0=None, u1=None, v0=None, v1=None):
        polys = self.obj.data.polygons
        for fi in self.faces(u0, u1, v0, v1):
            polys[fi].material_index = slot
        self.obj.data.update()
        return self

    def groove_u(self, k, v0=None, v1=None, **kw):
        return _hs.groove(self.obj, self.u_line(k, v0, v1), **kw)

    def groove_v(self, k, u0=None, u1=None, **kw):
        return _hs.groove(self.obj, self.v_line(k, u0, u1), **kw)


def loft(sections, name='loft', samples_u=6, samples_v=6, sharp_u=(), sharp_v=(), closed_u=False, closed_v=False,
         mirror_x=False, subdivision=0, crease=1.0, smooth=True, orient='auto', uv_scale=1.0, collection=None,
         materials=None):
    K = len(sections)
    if K < 2:
        fail('loft: need at least two sections')
    C = len(sections[0])
    if any(len(s) != C for s in sections):
        fail(f'loft: every section needs the same number of control points ({[len(s) for s in sections]})')

    dense_sections = []
    u_knots = None
    for sec in sections:
        pts, knots = _spline_with_breaks(sec, samples_u, sharp_u, closed_u)
        dense_sections.append(pts)
        u_knots = knots
    nu = len(dense_sections[0])
    columns = []
    v_knots = None
    for i in range(nu):
        col = [dense_sections[k][i] for k in range(K)]
        pts, knots = _spline_with_breaks(col, samples_v, sharp_v, closed_v)
        columns.append(pts)
        v_knots = knots
    nv = len(columns[0])

    bm = bmesh.new()
    uvl = _mesh.uv_layer(bm)
    crease_l = _mesh.crease_layer(bm)
    verts = [[bm.verts.new(columns[i][j]) for i in range(nu)] for j in range(nv)]
    # metric UVs: u = arc length along the section, v = arc length along the column
    U = [[0.0] * nu for _ in range(nv)]
    V = [[0.0] * nu for _ in range(nv)]
    for j in range(nv):
        for i in range(1, nu):
            U[j][i] = U[j][i - 1] + (verts[j][i].co - verts[j][i - 1].co).length
    for i in range(nu):
        for j in range(1, nv):
            V[j][i] = V[j - 1][i] + (verts[j][i].co - verts[j - 1][i].co).length
    iu = nu if closed_u else nu - 1
    jv = nv if closed_v else nv - 1
    for j in range(jv):
        j2 = (j + 1) % nv
        for i in range(iu):
            i2 = (i + 1) % nu
            f = bm.faces.new([verts[j][i], verts[j][i2], verts[j2][i2], verts[j2][i]])
            u0 = U[j][i]
            u1 = U[j][i2] if i2 > i else U[j][i] + (verts[j][i2].co - verts[j][i].co).length
            v0 = V[j][i]
            v1 = V[j2][i] if j2 > j else V[j][i] + (verts[j2][i].co - verts[j][i].co).length
            for loop, uv in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
                loop[uvl].uv = (uv[0] * uv_scale, uv[1] * uv_scale)
            f.smooth = smooth
    bm.edges.ensure_lookup_table()
    for k in sharp_u:
        i = u_knots[k % C]
        for j in range(jv):
            e = bm.edges.get((verts[j][i], verts[(j + 1) % nv][i]))
            if e:
                e.smooth = False
                e[crease_l] = crease
    for k in sharp_v:
        j = v_knots[k % K]
        for i in range(iu):
            e = bm.edges.get((verts[j][i], verts[j][(i + 1) % nu]))
            if e:
                e.smooth = False
                e[crease_l] = crease
    if orient == 'auto':
        bm.normal_update()
        center = sum((v.co for v in bm.verts), Vector()) / len(bm.verts)
        if mirror_x:
            center.x = 0.0
        score = sum((f.calc_center_median() - center).dot(f.normal) * f.calc_area() for f in bm.faces)
        if score < 0:
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
    elif orient == 'flip':
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    obj = _mesh.to_object(bm, name, collection=collection, materials=materials)
    if mirror_x:
        _hs.mirror(obj, axis='X', clip=True, merge=True, merge_threshold=1e-4)
    if subdivision:
        _hs.subdivide(obj, levels=subdivision, creases=True)
    return Loft(obj, nu, nv, u_knots, v_knots, closed_u, closed_v)


def half_superellipse(y, z_center, half_width, half_height, exponent=2.5, n=9, tumblehome=0.0, flat_bottom=0.0,
                      x_offset=0.0):
    """One station for loft(): n control points from the bottom centre (x=0) round the right side to the roof
    centre (x=0) of a superellipse |x/a|^e + |z/b|^e = 1. tumblehome (0..0.5) narrows the upper half like a car
    greenhouse; flat_bottom (0..1) flattens the underside."""
    pts = []
    for k in range(n):
        t = -math.pi / 2 + math.pi * k / (n - 1)     # -90 deg (bottom) .. +90 deg (top)
        c, s = math.cos(t), math.sin(t)
        x = half_width * math.copysign(abs(c) ** (2 / exponent), c)
        z = half_height * math.copysign(abs(s) ** (2 / exponent), s)
        if s > 0:
            x *= 1.0 - tumblehome * s
        elif flat_bottom > 0:
            z = z * (1 - flat_bottom) - half_height * flat_bottom * (1 if s < -0.2 else -s / 0.2)
        if k == 0 or k == n - 1:
            x = 0.0
        pts.append((x + (x_offset if 0 < k < n - 1 else 0.0), y, z_center + z))
    return pts
