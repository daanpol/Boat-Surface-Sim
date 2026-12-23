"""Hard-surface workflow: modifiers (bevel, weighted normals, subdivision, solidify, mirror, boolean, array along
curve) and real-geometry panel gaps.

Every modifier helper adds a named modifier (prefix HZ_) and returns it; pass apply=True (or call
hz.scene.apply_modifiers(obj) later) to bake the stack. The glTF export applies modifiers anyway.

    bevel(obj, width=0.002, segments=3, angle=30)        angle-limited bevel (classic hard-surface edges)
    weighted_normal(obj, weight=50, keep_sharp=True)     face-area weighted custom normals (flat faces stay flat)
    hard_surface(obj, width, segments, angle)            smooth shading + bevel + weighted normals in one call
    subdivide(obj, levels=2, creases=True)               Catmull-Clark with edge creases (see hz.mesh.set_crease)
    solidify(obj, thickness, offset=-1)                  give sheet panels real thickness
    mirror(obj, axis='X', bisect=False, clip=True)       model half a car, mirror across X
    boolean(obj, cutter, operation='DIFFERENCE', solver='EXACT')      single cutter, applied by default
    boolean_many(obj, cutters, ...)                      many cutters in one pass (joined first)
    curve_from_points(points, closed=False, kind='POLY') a curve object (for array_along_curve / sweeps)
    array_along_curve(obj, curve, fit='FIT_CURVE')       repeat a segment along a curve (rails, fences, kerbs)
    groove(obj, edge_indices, width, depth)              panel gap along existing edges (real geometry)
    cut_groove(obj, points, direction, width, depth)     panel gap along a polyline projected onto the surface
"""
import math

import bmesh
import bpy
from mathutils import Vector
from mathutils.geometry import intersect_point_line

from . import mesh as _mesh
from . import scene as _scene
from .util import fail, log


def _maybe_apply(obj, mod, apply):
    if apply:
        _scene.apply_modifiers(obj, upto=mod.name)
        return None
    return mod


def bevel(obj, width=0.002, segments=3, angle=30.0, limit='ANGLE', profile=0.5, harden=False, clamp=True,
          miter_outer='MITER_ARC', offset_type='OFFSET', name='HZ_Bevel', apply=False):
    m = obj.modifiers.new(name, 'BEVEL')
    m.width = width
    m.segments = segments
    m.limit_method = limit
    m.angle_limit = math.radians(angle)
    m.profile = profile
    m.harden_normals = harden
    m.use_clamp_overlap = clamp
    m.miter_outer = miter_outer
    m.offset_type = offset_type
    m.loop_slide = True
    return _maybe_apply(obj, m, apply)


def weighted_normal(obj, weight=50, keep_sharp=True, mode='FACE_AREA', thresh=0.01, face_influence=False,
                    name='HZ_WeightedNormal', apply=False):
    m = obj.modifiers.new(name, 'WEIGHTED_NORMAL')
    m.weight = weight
    m.keep_sharp = keep_sharp
    m.mode = mode
    m.thresh = thresh
    m.use_face_influence = face_influence
    return _maybe_apply(obj, m, apply)


def hard_surface(obj, width=0.002, segments=3, angle=30.0, weight=50, apply=False):
    """Smooth shading + angle-limited bevel + face-area weighted normals: crisp, highlight-catching edges with
    perfectly flat shading on flat faces. The standard look for machined/cast parts."""
    obj.data.shade_smooth()
    bevel(obj, width=width, segments=segments, angle=angle)
    weighted_normal(obj, weight=weight, keep_sharp=True)
    if apply:
        _scene.apply_modifiers(obj)
    return obj


def subdivide(obj, levels=2, render_levels=None, creases=True, quality=3, boundary='ALL', uv_smooth='PRESERVE_BOUNDARIES',
              name='HZ_Subsurf', apply=False):
    m = obj.modifiers.new(name, 'SUBSURF')
    m.levels = levels
    m.render_levels = levels if render_levels is None else render_levels
    m.use_creases = creases
    m.quality = quality
    m.boundary_smooth = boundary
    m.uv_smooth = uv_smooth
    return _maybe_apply(obj, m, apply)


def solidify(obj, thickness=0.002, offset=-1.0, even=True, rim=True, quality_normals=True, crease_rim=0.0,
             name='HZ_Solidify', apply=False):
    m = obj.modifiers.new(name, 'SOLIDIFY')
    m.thickness = thickness
    m.offset = offset
    m.use_even_offset = even
    m.use_rim = rim
    m.use_quality_normals = quality_normals
    m.edge_crease_rim = crease_rim
    return _maybe_apply(obj, m, apply)


def mirror(obj, axis='X', bisect=False, clip=True, merge=True, merge_threshold=1e-4, mirror_object=None,
           name='HZ_Mirror', apply=False):
    m = obj.modifiers.new(name, 'MIRROR')
    idx = 'XYZ'.index(axis)
    m.use_axis = [i == idx for i in range(3)]
    m.use_bisect_axis = [bisect and i == idx for i in range(3)]
    m.use_clip = clip
    m.use_mirror_merge = merge
    m.merge_threshold = merge_threshold
    if mirror_object is not None:
        m.mirror_object = mirror_object
    return _maybe_apply(obj, m, apply)


def boolean(obj, cutter, operation='DIFFERENCE', solver='EXACT', apply=True, delete_cutter=True,
            self_intersection=False, hole_tolerant=False, material_mode='INDEX', name='HZ_Boolean'):
    """Boolean with one cutter object (or a collection). solver: 'EXACT' (robust), 'MANIFOLD' (fast, needs
    closed manifold inputs), 'FLOAT' (fast, fragile). Cutter faces inherit the target's material by slot index
    (material_mode='INDEX') or keep their own material ('TRANSFER')."""
    m = obj.modifiers.new(name, 'BOOLEAN')
    m.operation = operation
    m.solver = solver
    if isinstance(cutter, bpy.types.Collection):
        m.operand_type = 'COLLECTION'
        m.collection = cutter
    else:
        m.object = cutter
        cutter.hide_render = True
        cutter.display_type = 'WIRE'
    if solver == 'EXACT':
        m.use_self = self_intersection
        m.use_hole_tolerant = hole_tolerant
    m.material_mode = material_mode
    if apply:
        _scene.apply_modifiers(obj, upto=m.name)
        from .materials import remove_empty_slots
        remove_empty_slots(obj)
        if delete_cutter:
            if isinstance(cutter, bpy.types.Collection):
                for o in list(cutter.objects):
                    _scene.delete(o)
                bpy.data.collections.remove(cutter)
            else:
                _scene.delete(cutter)
        return None
    return m


def boolean_many(obj, cutters, operation='DIFFERENCE', solver='EXACT', **kw):
    """Join all cutters into one object and apply a single boolean (much faster than one per cutter)."""
    cutters = [c for c in cutters if c is not None]
    if not cutters:
        return None
    tool = _scene.join(cutters, name=f'{obj.name}_cutters')
    return boolean(obj, tool, operation=operation, solver=solver, **kw)


def curve_from_points(points, name='curve', closed=False, kind='POLY', resolution=12, tilt=None, bevel=0.0,
                      collection=None):
    """Curve object through 3D points. kind: 'POLY' (exact polyline), 'NURBS' (smooth, endpoint-clamped) or
    'BEZIER' (auto handles, passes through the points). tilt: optional per-point tilt in radians."""
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    cu.resolution_u = resolution
    cu.bevel_depth = bevel
    cu.use_stretch = True
    cu.use_deform_bounds = True
    pts = [Vector(p) for p in points]
    if kind == 'BEZIER':
        sp = cu.splines.new('BEZIER')
        sp.bezier_points.add(len(pts) - 1)
        for i, p in enumerate(pts):
            bp = sp.bezier_points[i]
            bp.co = p
            bp.handle_left_type = bp.handle_right_type = 'AUTO'
            if tilt is not None:
                bp.tilt = tilt[i]
    else:
        sp = cu.splines.new(kind)
        sp.points.add(len(pts) - 1)
        for i, p in enumerate(pts):
            sp.points[i].co = (p.x, p.y, p.z, 1.0)
            if tilt is not None:
                sp.points[i].tilt = tilt[i]
        if kind == 'NURBS':
            sp.use_endpoint_u = not closed
            sp.order_u = min(4, len(pts))
    sp.use_cyclic_u = closed
    return _scene.new_object(name, cu, collection=collection)


def array_along_curve(obj, curve, fit='FIT_CURVE', count=2, spacing=1.0, merge=True, merge_dist=1e-4,
                      axis='X', apply=False):
    """Repeat obj along `curve` (local +X of obj runs along the curve) with an Array + Curve modifier pair.
    obj is moved to the curve's origin, which the Curve modifier requires."""
    obj.location = curve.location
    obj.rotation_euler = curve.rotation_euler
    arr = obj.modifiers.new('HZ_Array', 'ARRAY')
    arr.fit_type = fit
    if fit == 'FIT_CURVE':
        arr.curve = curve
    else:
        arr.count = count
    off = [0.0, 0.0, 0.0]
    off['XYZ'.index(axis)] = spacing
    arr.use_relative_offset = True
    arr.relative_offset_displace = off
    arr.use_merge_vertices = merge
    arr.merge_threshold = merge_dist
    cm = obj.modifiers.new('HZ_Curve', 'CURVE')
    cm.object = curve
    cm.deform_axis = 'POS_' + axis
    if apply:
        _scene.apply_modifiers(obj)
    return obj


# ---- panel gaps ------------------------------------------------------------------------------------

def _groove_profile(shape, t):
    t = min(max(t, 0.0), 1.0)
    if shape == 'round':      # rolled edges dropping into a deep slit (real panel gap look)
        return 1.0 - math.sqrt(max(0.0, 1.0 - t * t))
    if shape == 'v':
        return t
    if shape == 'box':
        return 1.0 if t > 1e-4 else 0.0
    if shape == 'soft':       # shallow rounded channel (shut lines on hoods, trim seams)
        return 0.5 - 0.5 * math.cos(math.pi * t)
    fail(f'unknown groove shape {shape!r}')


def _groove_bm(bm, edges, width, depth, segments, shape, material=None):
    edges = [e for e in edges if e.is_valid]
    if not edges:
        return []
    path = [(e.verts[0].co.copy(), e.verts[1].co.copy()) for e in edges]
    res = bmesh.ops.bevel(bm, geom=edges, offset=width / 2, offset_type='OFFSET', profile_type='SUPERELLIPSE',
                          segments=max(2, segments), profile=0.5, affect='EDGES', clamp_overlap=True,
                          loop_slide=True, miter_outer='SHARP', miter_inner='SHARP')
    strip = res['faces']
    bm.normal_update()
    verts = {v for f in strip for v in f.verts}
    half = width / 2
    moves = []
    for v in verts:
        d = min((_dist_seg(v.co, a, b) for a, b in path), default=half)
        t = 1.0 - d / half if half > 0 else 0.0
        f = _groove_profile(shape, t)
        if f > 0:
            moves.append((v, v.normal.copy() * (-depth * f)))
    for v, mv in moves:
        v.co += mv
    for f in strip:
        f.smooth = True
        if material is not None:
            f.material_index = material
    return strip


def _dist_seg(p, a, b):
    ab = b - a
    l2 = ab.length_squared
    if l2 < 1e-20:
        return (p - a).length
    t = max(0.0, min(1.0, (p - a).dot(ab) / l2))
    return (p - (a + ab * t)).length


def groove(obj, edge_indices, width=0.004, depth=0.005, segments=6, shape='round', material=None):
    """Turn a connected path/loop of existing edges into a panel-gap groove: the edges are bevelled into a strip of
    `width` and the strip is pressed `depth` into the surface with the given cross-section shape
    ('round' rolled edges + deep slit, 'soft' channel, 'v', 'box'). Works on the final (subdivided) mesh."""
    bm = _mesh.bm_of(obj)
    bm.edges.ensure_lookup_table()
    strip = _groove_bm(bm, [bm.edges[i] for i in edge_indices], width, depth, segments, shape, material)
    _mesh.write(bm, obj)
    return len(strip)


def cut_groove(obj, points, direction=(1, 0, 0), width=0.004, depth=0.005, segments=6, shape='round',
               side=None, reach=None, material=None):
    """Cut a panel gap along a polyline seen along `direction` (e.g. a door shut line drawn in side view with
    direction=X). Each polyline segment slices the surface with the plane containing the segment and `direction`;
    only faces whose centre projects inside that segment's span are cut, and side='+'/'-' limits the cut to
    faces on the positive/negative side of `direction` (cut the right flank only, for example). Then the new
    edges are grooved like groove(). Points are in the object's local space."""
    D = Vector(direction).normalized()
    pts = [Vector(p) for p in points]
    bm = _mesh.bm_of(obj)
    cut = set()
    for p0, p1 in zip(pts[:-1], pts[1:]):
        seg = p1 - p0
        seg_p = seg - D * seg.dot(D)          # segment projected onto the view plane
        L = seg_p.length
        if L < 1e-9:
            continue
        u = seg_p / L
        plane_no = u.cross(D).normalized()
        margin = reach if reach is not None else max(width * 4, L * 0.02)

        def in_span(co):
            q = co - p0
            q = q - D * q.dot(D)
            s = q.dot(u)
            return -margin <= s <= L + margin

        def straddles(f):
            ds = [(v.co - p0).dot(plane_no) for v in f.verts]
            return min(ds) < 1e-9 and max(ds) > -1e-9

        faces = [f for f in bm.faces if straddles(f) and in_span(f.calc_center_median())
                 and (side is None or (f.calc_center_median().dot(D) > 0) == (side == '+'))]
        if not faces:
            continue
        geom = list({v for f in faces for v in f.verts}) + list({e for f in faces for e in f.edges}) + faces
        res = bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-7, plane_co=p0, plane_no=plane_no,
                                     clear_inner=False, clear_outer=False)
        for g in res['geom_cut']:
            if isinstance(g, bmesh.types.BMEdge):
                mid = (g.verts[0].co + g.verts[1].co) / 2
                q = mid - p0
                q = q - D * q.dot(D)
                s = q.dot(u)
                if -1e-6 <= s <= L + 1e-6:
                    cut.add(g)
    if not cut:
        bm.free()
        fail(f'cut_groove: the polyline does not cross {obj.name}')
    strip = _groove_bm(bm, list(cut), width, depth, segments, shape, material)
    _mesh.write(bm, obj)
    log(f'cut_groove {obj.name}: {len(cut)} edges -> {len(strip)} groove faces')
    return len(strip)
