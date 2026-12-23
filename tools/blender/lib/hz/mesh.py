"""bmesh geometry builders. All sizes in metres. Every builder returns a new mesh object.

Profiles and outlines are lists of 2D points; 3D points are (x, y, z). Blender is Z-up; the glTF exporter turns
that into +Y up (Blender +Y -> glTF -Z, so a vehicle modelled facing +Y faces -Z in three.js).

    to_object(bm, name, ...)            bmesh -> object (frees the bmesh)
    revolve(profile, segments, axis='X', ...)   lathe a profile [(axial, radius), ...] around an axis
    sweep(profile, path, ...)           extrude a 2D cross-section along a 3D path (roads, loops, rails, kerbs)
    prism(outline, z0, z1, axis='Z')    extrude a closed 2D outline (concave ok) between two planes
    cylinder(radius, depth, segments, axis='Z', center=(0,0,0))
    box(size, center=(0,0,0))
    grid(size_x, size_y, nx, ny)
    radial_copies(obj, count, axis='X') copy all geometry `count` times around a local axis (in place)
    smooth(obj, angle=30)               smooth shading with sharp edges above `angle` degrees
    set_crease(obj, edge_indices, value=1.0) / crease_where(obj, predicate, value)
    mark_sharp_where(obj, predicate)    predicate(edge_midpoint Vector, edge) -> bool
    merge(obj, dist=1e-5), recalc_normals(obj), flip(obj), transform(obj, Matrix)
    stats(obj) -> {'verts', 'faces', 'tris'}

Normal orientation rule for revolve and sweep: walking along the profile, the surface normal points to the LEFT
(profile drawn with the first coordinate to the right and the second up). Closed revolve profiles are oriented
automatically (outward normals); pass flip=True to invert an open profile.
"""
import math

import bmesh
import bpy
from mathutils import Matrix, Vector

from . import scene as _scene
from . import shape2d
from .util import fail

AXIS_VEC = {'X': Vector((1, 0, 0)), 'Y': Vector((0, 1, 0)), 'Z': Vector((0, 0, 1))}
# (U, V, A) right-handed bases: a point is a*A + r*(cos t * U + sin t * V)
AXIS_BASIS = {
    'X': (Vector((0, 1, 0)), Vector((0, 0, 1)), Vector((1, 0, 0))),
    'Y': (Vector((0, 0, 1)), Vector((1, 0, 0)), Vector((0, 1, 0))),
    'Z': (Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))),
}


def crease_layer(bm):
    return bm.edges.layers.float.get('crease_edge') or bm.edges.layers.float.new('crease_edge')


def to_object(bm, name, collection=None, materials=None, smooth=None, parent=None, free=True):
    """Write a bmesh into a new mesh object. smooth=None keeps per-face flags, True/False sets all faces."""
    if smooth is not None:
        for f in bm.faces:
            f.smooth = smooth
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    if free:
        bm.free()
    for m in materials or ():
        me.materials.append(m)
    me.update()
    return _scene.new_object(name, me, collection=collection, parent=parent)


def bm_of(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    return bm


def write(bm, obj, free=True):
    bm.to_mesh(obj.data)
    obj.data.update()
    if free:
        bm.free()
    return obj


def uv_layer(bm, name='UVMap'):
    """The bmesh UV layer `name` (created if missing; glTF TEXCOORD_0 when it is the first layer)."""
    return bm.loops.layers.uv.get(name) or bm.loops.layers.uv.new(name)


_uv = uv_layer


def revolve(profile, segments=64, axis='X', name='revolve', angle=2 * math.pi, start=0.0, closed=False,
            cap=False, sharp=(), mats=None, smooth=True, uv_u=1.0, uv_v=None, v_scale=1.0, flip=False,
            seam=True, collection=None, materials=None, center=(0, 0, 0)):
    """Lathe a 2D profile [(axial, radius), ...] around `axis` through `center`.

    segments      steps around the full 360 degrees (a partial `angle` uses proportionally fewer)
    closed        the profile is a closed loop (a solid cross-section); it is auto-oriented for outward normals
    cap           for a partial revolve of a closed profile: n-gon caps at both ends; for an open profile on a
                  full revolve: n-gon caps on the first/last ring
    sharp         profile point indices where the surface creases (ring edges marked sharp)
    mats          material index per profile segment (len = n-1, or n when closed)
    uv_u          U range around the revolution (1 = one texture width around; use 2*pi*r for metric UVs)
    uv_v          explicit V per profile point (else cumulative arc length * v_scale)
    """
    pts = [(float(p[0]), float(p[1])) for p in profile]
    n = len(pts)
    if n < 2:
        fail('revolve: profile needs at least 2 points')
    sharp = set(sharp)
    if closed:
        area = shape2d.signed_area(pts)
        if area > 0:  # counter-clockwise in (axial, radius): reverse so normals face outward
            pts = pts[::-1]
            sharp = {n - 1 - i for i in sharp}
            if mats is not None:
                mats = list(mats)
                # segment i (pts i -> i+1) becomes segment n-2-i (and the closing segment stays last)
                mats = mats[:n - 1][::-1] + mats[n - 1:]
            if uv_v is not None:
                uv_v = list(uv_v)[::-1]
    elif flip:
        pts = pts[::-1]
        sharp = {n - 1 - i for i in sharp}
        if mats is not None:
            mats = list(mats)[::-1]
        if uv_v is not None:
            uv_v = list(uv_v)[::-1]

    full = abs(angle - 2 * math.pi) < 1e-9
    steps = max(3, int(round(segments * angle / (2 * math.pi))))
    cols = steps if full else steps + 1
    U, V, A = AXIS_BASIS[axis]
    c0 = Vector(center)

    if uv_v is None:
        uv_v = [0.0]
        for i in range(1, n):
            uv_v.append(uv_v[-1] + math.dist(pts[i - 1], pts[i]) * v_scale)
        if closed:
            uv_closing = uv_v[-1] + math.dist(pts[-1], pts[0]) * v_scale
    else:
        uv_closing = uv_v[-1] + (uv_v[-1] - uv_v[-2] if n > 1 else 1.0)

    bm = bmesh.new()
    uvl = _uv(bm)
    ring = []
    for i, (a, r) in enumerate(pts):
        if r < 1e-9:
            v = bm.verts.new(c0 + A * a)
            ring.append([v] * cols)
            continue
        row = []
        for j in range(cols):
            t = start + angle * j / steps
            row.append(bm.verts.new(c0 + A * a + (U * math.cos(t) + V * math.sin(t)) * r))
        ring.append(row)
    bm.verts.ensure_lookup_table()

    seg_count = n if closed else n - 1
    faces_by_seg = []
    for i in range(seg_count):
        i2 = (i + 1) % n
        va, vb = ring[i], ring[i2]
        v0 = uv_v[i]
        v1 = uv_v[i2] if i2 > i else uv_closing
        segfaces = []
        for j in range(steps):
            j2 = (j + 1) % cols
            quad = [va[j], va[j2], vb[j2], vb[j]]
            uvs = [(uv_u * j / steps, v0), (uv_u * (j + 1) / steps, v0),
                   (uv_u * (j + 1) / steps, v1), (uv_u * j / steps, v1)]
            # collapse poles
            vq, uq = [], []
            for vv, uu in zip(quad, uvs):
                if not vq or vq[-1] is not vv:
                    vq.append(vv)
                    uq.append(uu)
            if len(vq) > 1 and vq[0] is vq[-1]:
                vq.pop()
                uq.pop()
            if len(vq) < 3:
                continue
            try:
                f = bm.faces.new(vq)
            except ValueError:
                continue
            for loop, uu in zip(f.loops, uq):
                loop[uvl].uv = uu
            if mats is not None and i < len(mats):
                f.material_index = int(mats[i])
            f.smooth = smooth
            segfaces.append(f)
        faces_by_seg.append(segfaces)

    bm.edges.ensure_lookup_table()
    # sharp rings
    for i in sharp:
        row = ring[i % n]
        for j in range(steps):
            e = bm.edges.get((row[j], row[(j + 1) % cols]))
            if e:
                e.smooth = False
    # seam along the first column
    if seam and full:
        for i in range(seg_count):
            e = bm.edges.get((ring[i][0], ring[(i + 1) % n][0]))
            if e:
                e.seam = True

    if cap:
        def make_cap(verts, outward):
            verts = list(dict.fromkeys(verts))
            if len(verts) < 3:
                return
            try:
                f = bm.faces.new(verts)
            except ValueError:
                return
            f.normal_update()
            if f.normal.dot(outward) < 0:
                f.normal_flip()
            f.smooth = False
            for l in f.loops:
                l[uvl].uv = (0.0, 0.0)
            for e in f.edges:
                e.smooth = False
        if closed and not full:
            t0, t1 = start, start + angle
            make_cap([ring[i][0] for i in range(n)], -(U * -math.sin(t0) + V * math.cos(t0)))
            make_cap([ring[i][cols - 1] for i in range(n)], U * -math.sin(t1) + V * math.cos(t1))
        elif not closed and full:
            a_mean = sum(p[0] for p in pts) / n
            for idx, default in ((0, -1.0), (n - 1, 1.0)):
                if pts[idx][1] > 1e-9:
                    side = pts[idx][0] - a_mean
                    make_cap(ring[idx][:steps], A * (math.copysign(1.0, side) if abs(side) > 1e-9 else default))

    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-7)
    return to_object(bm, name, collection=collection, materials=materials)


def lathe(*a, **kw):
    return revolve(*a, **kw)


def _rmf_frames(path, up, closed):
    """Rotation-minimising frames (double reflection) along a 3D path. Returns [(T, R, Up)]."""
    P = [Vector(p) for p in path]
    n = len(P)
    T = []
    for i in range(n):
        if closed:
            d = P[(i + 1) % n] - P[i - 1]
        elif i == 0:
            d = P[1] - P[0]
        elif i == n - 1:
            d = P[-1] - P[-2]
        else:
            d = P[i + 1] - P[i - 1]
        T.append(d.normalized())
    up = Vector(up).normalized()
    r = T[0].cross(up)
    if r.length < 1e-6:
        r = T[0].orthogonal()
    r.normalize()
    frames = [r]
    for i in range(n - 1):
        v1 = P[i + 1] - P[i]
        c1 = v1.dot(v1)
        if c1 < 1e-20:
            frames.append(frames[-1].copy())
            continue
        rL = frames[-1] - (2 / c1) * v1.dot(frames[-1]) * v1
        tL = T[i] - (2 / c1) * v1.dot(T[i]) * v1
        v2 = T[i + 1] - tL
        c2 = v2.dot(v2)
        rn = rL - (2 / c2) * v2.dot(rL) * v2 if c2 > 1e-20 else rL
        frames.append(rn.normalized())
    if closed and n > 2:
        # distribute the closing twist
        r_end = frames[-1]
        r0 = frames[0]
        u_end = T[-1].cross(r_end)
        ang = math.atan2(r0.dot(u_end), r0.dot(r_end))
        for i in range(n):
            frames[i] = Matrix.Rotation(ang * i / n, 3, T[i]) @ frames[i]
    out = []
    for i in range(n):
        R = frames[i] - T[i] * frames[i].dot(T[i])
        R.normalize()
        out.append((T[i], R, R.cross(T[i]).normalized()))
    return out


def sweep(profile, path, name='sweep', up=(0, 0, 1), ups=None, twist=None, scales=None, closed_path=False,
          closed_profile=False, uv_scale=(1.0, 1.0), sharp=(), mats=None, smooth=True, cap=False,
          collection=None, materials=None):
    """Sweep a 2D cross-section along a 3D path.

    profile  [(x, y), ...] in the cross-section plane: x = right of travel, y = up (frame up)
    path     [(x, y, z), ...] (sample it densely, e.g. with shape2d.catmull_rom / resample)
    ups      optional per-point up vectors (banking, loops); otherwise rotation-minimising frames from `up`
    twist    optional per-point roll in radians about the tangent (corkscrews, banked turns)
    scales   optional per-point (sx, sy) scale of the profile
    uv       u = metres across the profile * uv_scale[0], v = metres along the path * uv_scale[1]
    Normals face the left of the profile direction: walk the profile left -> right for an upward-facing road top.
    """
    prof = [(float(p[0]), float(p[1])) for p in profile]
    P = [Vector(p) for p in path]
    n, m = len(P), len(prof)
    if n < 2 or m < 2:
        fail('sweep: need at least 2 path points and 2 profile points')
    if ups is not None:
        frames = []
        for i in range(n):
            if closed_path:
                d = P[(i + 1) % n] - P[i - 1]
            else:
                d = P[min(i + 1, n - 1)] - P[max(i - 1, 0)]
            Tn = d.normalized()
            R = Tn.cross(Vector(ups[i]))
            if R.length < 1e-9:
                R = Tn.orthogonal()
            R.normalize()
            frames.append((Tn, R, R.cross(Tn).normalized()))
    else:
        frames = _rmf_frames(P, up, closed_path)

    # u along the profile
    us = [0.0]
    for j in range(1, m):
        us.append(us[-1] + math.dist(prof[j - 1], prof[j]))
    if closed_profile:
        u_close = us[-1] + math.dist(prof[-1], prof[0])
    vs = [0.0]
    for i in range(1, n):
        vs.append(vs[-1] + (P[i] - P[i - 1]).length)
    if closed_path:
        v_close = vs[-1] + (P[0] - P[-1]).length

    bm = bmesh.new()
    uvl = _uv(bm)
    rows = []
    for i in range(n):
        Tn, R, Up = frames[i]
        if twist is not None:
            rot = Matrix.Rotation(twist[i], 3, Tn)
            R, Up = rot @ R, rot @ Up
        sx, sy = scales[i] if scales is not None else (1.0, 1.0)
        rows.append([bm.verts.new(P[i] + R * (x * sx) + Up * (y * sy)) for x, y in prof])

    seg_i = n if closed_path else n - 1
    seg_j = m if closed_profile else m - 1
    for i in range(seg_i):
        i2 = (i + 1) % n
        v0 = vs[i] * uv_scale[1]
        v1 = (vs[i2] if i2 > i else v_close) * uv_scale[1]
        for j in range(seg_j):
            j2 = (j + 1) % m
            u0 = us[j] * uv_scale[0]
            u1 = (us[j2] if j2 > j else u_close) * uv_scale[0]
            f = bm.faces.new([rows[i][j], rows[i][j2], rows[i2][j2], rows[i2][j]])
            for loop, uv in zip(f.loops, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]):
                loop[uvl].uv = uv
            f.smooth = smooth
            if mats is not None:
                f.material_index = int(mats[j])
    bm.edges.ensure_lookup_table()
    for j in sharp:
        for i in range(seg_i):
            e = bm.edges.get((rows[i][j], rows[(i + 1) % n][j]))
            if e:
                e.smooth = False
    if cap and not closed_path and closed_profile:
        for row, sign in ((rows[0], -1), (rows[-1], 1)):
            f = bm.faces.new(row)
            f.normal_update()
            Tn = frames[0][0] if sign < 0 else frames[-1][0]
            if f.normal.dot(Tn * sign) < 0:
                f.normal_flip()
            f.smooth = False
            for e in f.edges:
                e.smooth = False
    return to_object(bm, name, collection=collection, materials=materials)


def prism(outline, z0, z1, axis='Z', name='prism', cap=True, smooth=False, collection=None, materials=None,
          center=(0, 0, 0)):
    """Extrude a closed 2D outline [(u, v), ...] (concave allowed) between axial positions z0 and z1.
    For axis='X' the outline is in (Y, Z); 'Y' -> (Z, X); 'Z' -> (X, Y)."""
    U, V, A = AXIS_BASIS[axis]
    c0 = Vector(center)
    pts = [(float(p[0]), float(p[1])) for p in outline]
    if shape2d.signed_area(pts) < 0:
        pts = pts[::-1]
    bm = bmesh.new()
    uvl = _uv(bm)
    lo = [bm.verts.new(c0 + U * u + V * v + A * z0) for u, v in pts]
    hi = [bm.verts.new(c0 + U * u + V * v + A * z1) for u, v in pts]
    n = len(pts)
    acc = 0.0
    for i in range(n):
        i2 = (i + 1) % n
        seg = math.dist(pts[i], pts[i2])
        f = bm.faces.new([lo[i], lo[i2], hi[i2], hi[i]])
        for loop, uv in zip(f.loops, [(acc, z0), (acc + seg, z0), (acc + seg, z1), (acc, z1)]):
            loop[uvl].uv = uv
        f.smooth = smooth
        acc += seg
    if cap:
        fb = bm.faces.new(lo[::-1])
        ft = bm.faces.new(hi)
        for f in (fb, ft):
            for loop in f.loops:
                co = loop.vert.co - c0
                loop[uvl].uv = (co.dot(U), co.dot(V))
            f.smooth = False
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if z1 < z0:
        pass
    return to_object(bm, name, collection=collection, materials=materials)


def cylinder(radius, depth, segments=48, axis='Z', center=(0, 0, 0), name='cylinder', collection=None,
             materials=None, smooth=True):
    """Closed cylinder with n-gon caps, centred on `center`, `depth` along `axis`."""
    obj = prism(shape2d.circle(radius, segments), -depth / 2, depth / 2, axis=axis, name=name,
                collection=collection, materials=materials, center=center)
    if smooth:
        bm = bm_of(obj)
        for f in bm.faces:
            f.smooth = len(f.verts) == 4
        for e in bm.edges:
            if len(e.link_faces) == 2 and (len(e.link_faces[0].verts) != 4) != (len(e.link_faces[1].verts) != 4):
                e.smooth = False
        write(bm, obj)
    return obj


def box(size, center=(0, 0, 0), name='box', collection=None, materials=None):
    sx, sy, sz = size if hasattr(size, '__len__') else (size, size, size)
    bm = bmesh.new()
    uv_layer(bm)
    bmesh.ops.create_cube(bm, size=1.0, calc_uvs=True)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    bmesh.ops.translate(bm, vec=center, verts=bm.verts)
    return to_object(bm, name, collection=collection, materials=materials, smooth=False)


def grid(size_x, size_y, nx=1, ny=1, center=(0, 0, 0), name='grid', collection=None, materials=None):
    bm = bmesh.new()
    uv_layer(bm)
    bmesh.ops.create_grid(bm, x_segments=max(1, nx), y_segments=max(1, ny), size=0.5, calc_uvs=True)
    bmesh.ops.scale(bm, vec=(size_x, size_y, 1), verts=bm.verts)
    bmesh.ops.translate(bm, vec=center, verts=bm.verts)
    return to_object(bm, name, collection=collection, materials=materials, smooth=False)


def radial_copies(obj, count, axis='X', center=(0, 0, 0), angle_offset=0.0, merge_dist=None):
    """Replace obj's geometry with `count` copies rotated evenly around a local axis (spokes, bolts, holes)."""
    bm = bm_of(obj)
    geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
    c = Vector(center)
    if angle_offset:
        bmesh.ops.rotate(bm, verts=bm.verts, cent=c, matrix=Matrix.Rotation(angle_offset, 3, AXIS_VEC[axis]))
    for k in range(1, count):
        dup = bmesh.ops.duplicate(bm, geom=geom)
        verts = [g for g in dup['geom'] if isinstance(g, bmesh.types.BMVert)]
        bmesh.ops.rotate(bm, verts=verts, cent=c, matrix=Matrix.Rotation(2 * math.pi * k / count, 3, AXIS_VEC[axis]))
    if merge_dist:
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=merge_dist)
    return write(bm, obj)


def smooth(obj, angle=30.0, keep_sharp=True):
    """Smooth shading; edges whose faces meet at more than `angle` degrees become sharp."""
    me = obj.data
    if keep_sharp and 'sharp_edge' in me.attributes:
        old = [bool(v.value) for v in me.attributes['sharp_edge'].data]
    else:
        old = None
    me.shade_smooth()
    me.set_sharp_from_angle(angle=math.radians(angle))
    if old is not None:
        attr = me.attributes['sharp_edge']
        for i, v in enumerate(old):
            if v:
                attr.data[i].value = True
    me.update()
    return obj


def flat(obj):
    obj.data.shade_flat()
    return obj


def mark_sharp_where(obj, predicate, value=True):
    bm = bm_of(obj)
    for e in bm.edges:
        mid = (e.verts[0].co + e.verts[1].co) / 2
        if predicate(mid, e):
            e.smooth = not value
    return write(bm, obj)


def set_crease(obj, edge_indices, value=1.0):
    bm = bm_of(obj)
    layer = crease_layer(bm)
    bm.edges.ensure_lookup_table()
    for i in edge_indices:
        bm.edges[i][layer] = value
    return write(bm, obj)


def crease_where(obj, predicate, value=1.0):
    bm = bm_of(obj)
    layer = crease_layer(bm)
    for e in bm.edges:
        mid = (e.verts[0].co + e.verts[1].co) / 2
        if predicate(mid, e):
            e[layer] = value
    return write(bm, obj)


def merge(obj, dist=1e-5):
    bm = bm_of(obj)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=dist)
    return write(bm, obj)


def recalc_normals(obj, inside=False):
    bm = bm_of(obj)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if inside:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    return write(bm, obj)


def flip(obj):
    obj.data.flip_normals()
    obj.data.update()
    return obj


def transform(obj, matrix):
    obj.data.transform(Matrix(matrix))
    obj.data.update()
    return obj


def triangulate(obj, quad_method='BEAUTY', ngon_method='BEAUTY'):
    bm = bm_of(obj)
    bmesh.ops.triangulate(bm, faces=bm.faces, quad_method=quad_method, ngon_method=ngon_method)
    return write(bm, obj)


def set_material_where(obj, index, predicate):
    """Assign material slot `index` to faces whose centre satisfies predicate(center Vector, face)."""
    for p in obj.data.polygons:
        if predicate(Vector(p.center), p):
            p.material_index = index
    obj.data.update()
    return obj


def stats(obj):
    me = obj.data
    me.calc_loop_triangles()
    return {'verts': len(me.vertices), 'faces': len(me.polygons), 'tris': len(me.loop_triangles)}


def evaluated_stats(obj):
    dg = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(dg)
    me = ev.to_mesh()
    me.calc_loop_triangles()
    out = {'verts': len(me.vertices), 'faces': len(me.polygons), 'tris': len(me.loop_triangles)}
    ev.to_mesh_clear()
    return out


def from_pydata(name, verts, faces, collection=None, materials=None, smooth=False):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces])
    me.validate()
    for m in materials or ():
        me.materials.append(m)
    if smooth:
        me.shade_smooth()
    me.update()
    return _scene.new_object(name, me, collection=collection)


def text_mesh(text, size=0.05, depth=0.001, font=None, bevel=0.0, bevel_resolution=2, align='CENTER',
              name='text', resolution=8, collection=None, materials=None, spacing=1.0):
    """Text as a mesh lying in the XY plane (reads along +X, up = +Y), extruded `depth` along +Z from z=0.
    font: path to a .ttf/.otf (e.g. C:/Windows/Fonts/ariblk.ttf) or None for Blender's built-in font."""
    cu = bpy.data.curves.new(name + '_curve', 'FONT')
    cu.body = text
    cu.size = size
    cu.extrude = depth / 2
    cu.bevel_depth = bevel
    cu.bevel_resolution = bevel_resolution
    cu.resolution_u = resolution
    cu.align_x = align
    cu.align_y = 'CENTER'
    cu.space_character = spacing
    if font:
        cu.font = bpy.data.fonts.load(str(font), check_existing=True)
    tmp = bpy.data.objects.new(name + '_tmp', cu)
    bpy.context.scene.collection.objects.link(tmp)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(dg), depsgraph=dg)
    bpy.data.objects.remove(tmp, do_unlink=True)
    bpy.data.curves.remove(cu)
    me.transform(Matrix.Translation((0, 0, depth / 2 + bevel)))
    me.name = name
    for m in materials or ():
        me.materials.append(m)
    obj = _scene.new_object(name, me, collection=collection)
    bm = bm_of(obj)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-7)
    return write(bm, obj)
