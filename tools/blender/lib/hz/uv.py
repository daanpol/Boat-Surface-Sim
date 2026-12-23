"""UV helpers with consistent texel density.

Two kinds of UVs are used in Stunts Horizon:
  * tiling materials (asphalt, concrete, grass, rubber, paint flake): metric UVs, 1 UV unit = 1 metre, the texture
    size is set per material with a texture transform (hz.materials uv_scale). Use box_project() or the metric
    UVs that hz.mesh.revolve/sweep and hz.loft already generate.
  * unique atlases (baked AO, decals, lettering): smart_project() / unwrap() + atlas(), which equalises island
    scale across all given objects and packs them into 0..1.

    smart_project(objs, angle=66, margin=0.004)       angle-based automatic seams + unwrap
    unwrap(objs, method='ANGLE_BASED', margin=0.004)  unwrap using marked seams
    atlas(objs, margin=0.004, rotate=True)            average island scale + pack into 0..1 (one shared texel density)
    box_project(obj, tile=1.0)                        triplanar-style metric box mapping (object space, scale applied)
    texel_density(obj, tex_px=2048) -> px per metre   (median over faces)
    scale_uv(obj, su, sv, origin=(0,0))
    ensure_uv(obj, name='UVMap'), add_uv(obj, name='UV1', copy=True)   second set -> glTF TEXCOORD_1
"""
import math
import statistics

import bmesh
import bpy
from mathutils import Vector

from . import scene as _scene
from .util import log


def _objs(objs):
    return [objs] if isinstance(objs, bpy.types.Object) else list(objs)


def ensure_uv(obj, name='UVMap'):
    me = obj.data
    if not me.uv_layers:
        me.uv_layers.new(name=name)
    return me.uv_layers.active


def add_uv(obj, name='UV1', copy=True):
    me = obj.data
    if name in me.uv_layers:
        return me.uv_layers[name]
    active = me.uv_layers.active
    layer = me.uv_layers.new(name=name, do_init=copy)
    if active is not None:
        me.uv_layers.active = active
    return layer


def _set_active(objs, uv_name):
    for o in objs:
        ensure_uv(o)
        if uv_name and uv_name in o.data.uv_layers:
            o.data.uv_layers.active = o.data.uv_layers[uv_name]


def smart_project(objs, angle=66.0, margin=0.004, area_weight=0.0, correct_aspect=True, uv_name=None):
    objs = _objs(objs)
    _set_active(objs, uv_name)
    with _scene.edit_mode(objs):
        bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=margin, area_weight=area_weight,
                                 correct_aspect=correct_aspect, scale_to_bounds=False)
    return objs


def unwrap(objs, method='ANGLE_BASED', margin=0.004, fill_holes=True, uv_name=None):
    objs = _objs(objs)
    _set_active(objs, uv_name)
    with _scene.edit_mode(objs):
        bpy.ops.uv.unwrap(method=method, fill_holes=fill_holes, correct_aspect=True, margin=margin)
    return objs


def atlas(objs, margin=0.004, rotate=True, uv_name=None, shape='CONCAVE'):
    """Give every island the same texel density (across all objs) and pack them into 0..1."""
    objs = _objs(objs)
    _set_active(objs, uv_name)
    with _scene.edit_mode(objs):
        bpy.ops.uv.select_all(action='SELECT')
        bpy.ops.uv.average_islands_scale()
        bpy.ops.uv.pack_islands(rotate=rotate, scale=True, margin=margin, shape_method=shape)
    return objs


def box_project(obj, tile=1.0, offset=(0.0, 0.0), uv_name=None):
    """Metric box mapping in object space (object scale included): 1 UV unit = `tile` metres. Each face uses the
    plane of its dominant normal axis, oriented so textures are not mirrored."""
    me = obj.data
    ensure_uv(obj)
    layer_name = uv_name or me.uv_layers.active.name
    if layer_name not in me.uv_layers:
        me.uv_layers.new(name=layer_name)
    sc = obj.scale
    bm = bmesh.new()
    bm.from_mesh(me)
    uvl = bm.loops.layers.uv[layer_name]
    for f in bm.faces:
        n = f.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for loop in f.loops:
            co = Vector((loop.vert.co.x * sc.x, loop.vert.co.y * sc.y, loop.vert.co.z * sc.z))
            if ax == 0:
                u, v = (co.y if n.x > 0 else -co.y), co.z
            elif ax == 1:
                u, v = (-co.x if n.y > 0 else co.x), co.z
            else:
                u, v = (co.x if n.z > 0 else -co.x), co.y
            loop[uvl].uv = (u / tile + offset[0], v / tile + offset[1])
    bm.to_mesh(me)
    bm.free()
    me.update()
    return obj


def scale_uv(obj, su, sv=None, origin=(0.0, 0.0), uv_name=None):
    sv = su if sv is None else sv
    me = obj.data
    layer = me.uv_layers[uv_name] if uv_name else me.uv_layers.active
    ox, oy = origin
    for d in layer.data:
        d.uv = (ox + (d.uv[0] - ox) * su, oy + (d.uv[1] - oy) * sv)
    me.update()
    return obj


def texel_density(obj, tex_px=2048, uv_name=None):
    """Median texel density in pixels per metre for a texture of tex_px x tex_px (object scale included)."""
    me = obj.data
    if not me.uv_layers:
        return 0.0
    layer = me.uv_layers[uv_name] if uv_name else me.uv_layers.active
    sc = obj.scale
    vals = []
    for p in me.polygons:
        if p.loop_total < 3:
            continue
        uvs = [layer.data[li].uv for li in p.loop_indices]
        cos = [me.vertices[me.loops[li].vertex_index].co for li in p.loop_indices]
        a3 = 0.0
        a2 = 0.0
        for k in range(1, len(uvs) - 1):
            e1 = cos[k] - cos[0]
            e2 = cos[k + 1] - cos[0]
            e1 = Vector((e1.x * sc.x, e1.y * sc.y, e1.z * sc.z))
            e2 = Vector((e2.x * sc.x, e2.y * sc.y, e2.z * sc.z))
            a3 += e1.cross(e2).length / 2
            u1 = uvs[k] - uvs[0]
            u2 = uvs[k + 1] - uvs[0]
            a2 += abs(u1.x * u2.y - u1.y * u2.x) / 2
        if a3 > 1e-12 and a2 > 0:
            vals.append(math.sqrt(a2 / a3) * tex_px)
    return statistics.median(vals) if vals else 0.0


def report(objs, tex_px=2048):
    for o in _objs(objs):
        log(f'{o.name}: texel density {texel_density(o, tex_px):.0f} px/m at {tex_px}px')
