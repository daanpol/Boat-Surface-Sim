"""Scene, object and hierarchy helpers (context-free where possible, so they work in --background).

    reset()                                   empty factory scene, metric units (1 BU = 1 m), returns the scene
    metric(scene)                             metres / kilograms / seconds, scale_length 1
    collection(name, parent=None)             get or create a collection linked under the scene (or parent)
    link(obj, coll=None)                      link an object into a collection (scene collection by default)
    new_object(name, data, collection=None, parent=None, location=None)
    empty(name, location=(0,0,0), parent=None, size=0.1)     glTF node without a mesh (pivots, anchors, sockets)
    set_parent(child, parent, keep_world=True)
    rename(obj, name)                         force an exact object (and data) name
    duplicate(obj, name, linked=False)
    join(objs, name=None)                     join meshes into the first one
    apply_transform(obj, location=False, rotation=True, scale=True)
    apply_modifiers(obj, upto=None)           bake the modifier stack (or the stack up to a named modifier) into the mesh
    set_origin(obj, point)                    move the origin to a world point without moving the geometry
    bounds(objs) -> (min Vector, max Vector)  world AABB of evaluated geometry (modifiers included)
    props(obj, **kw)                          custom properties -> glTF "extras"
    select(objs, active=None)                 set selection and active object (for operators)
    edit_mode(objs)                           context manager: enter edit mode on objs (all selected), back to object mode
    delete(objs), purge()
    save_blend(path)                          save a copy of the current file (debugging; keep .blend files out of HZ)
"""
import contextlib
import math

import bpy
from mathutils import Matrix, Quaternion, Vector

from .util import fail, log, warn


def metric(scene=None):
    scene = scene or bpy.context.scene
    us = scene.unit_settings
    us.system = 'METRIC'
    us.scale_length = 1.0
    us.length_unit = 'METERS'
    us.mass_unit = 'KILOGRAMS'
    us.time_unit = 'SECONDS'
    return scene


def reset():
    """Start from an empty factory scene in metres. Call at the top of every build script."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    metric(scene)
    scene.render.engine = 'BLENDER_EEVEE'
    scene.view_settings.view_transform = 'AgX'
    return scene


def collection(name, parent=None):
    coll = bpy.data.collections.get(name)
    if coll is None:
        coll = bpy.data.collections.new(name)
        (parent or bpy.context.scene.collection).children.link(coll)
    return coll


def link(obj, coll=None):
    coll = coll or bpy.context.scene.collection
    if obj.name not in coll.objects:
        coll.objects.link(obj)
    return obj


def rename(obj, name, data=True):
    """Give obj exactly this name (renaming any other datablock that holds it), and its data too."""
    if obj.name != name:
        other = bpy.data.objects.get(name)
        if other is not None and other != obj:
            other.name = name + '_prev'
        obj.name = name
    if data and obj.data is not None and obj.data.name != name:
        coll = {'MESH': bpy.data.meshes, 'CURVE': bpy.data.curves, 'FONT': bpy.data.curves}.get(obj.type)
        if coll is not None:
            other = coll.get(name)
            if other is not None and other != obj.data:
                other.name = name + '_prev'
        obj.data.name = name
    return obj


def new_object(name, data=None, collection=None, parent=None, location=None):
    obj = bpy.data.objects.new(name, data)
    rename(obj, name, data=data is not None)
    link(obj, collection)
    if location is not None:
        obj.location = location
    if parent is not None:
        obj.parent = parent
    return obj


def empty(name, location=(0, 0, 0), parent=None, size=0.1, display='PLAIN_AXES', collection=None):
    obj = new_object(name, None, collection=collection, parent=parent, location=location)
    obj.empty_display_type = display
    obj.empty_display_size = size
    return obj


def set_parent(child, parent, keep_world=True):
    bpy.context.view_layer.update()
    mw = child.matrix_world.copy()
    child.parent = parent
    child.matrix_parent_inverse = Matrix.Identity(4)
    if keep_world:
        if parent is not None:
            child.matrix_basis = parent.matrix_world.inverted() @ mw
        else:
            child.matrix_basis = mw
    return child


def duplicate(obj, name, linked=False, collection=None):
    new = obj.copy()
    if obj.data is not None and not linked:
        new.data = obj.data.copy()
    link(new, collection or (obj.users_collection[0] if obj.users_collection else None))
    rename(new, name, data=not linked)
    return new


def select(objs, active=None):
    vl = bpy.context.view_layer
    vl.update()             # removed objects stay in the list as None until then
    for o in vl.objects:
        o.select_set(False)
    objs = list(objs)
    for o in objs:
        o.select_set(True)
    vl.objects.active = active or (objs[0] if objs else None)


@contextlib.contextmanager
def edit_mode(objs, select_all=True):
    objs = [objs] if isinstance(objs, bpy.types.Object) else list(objs)
    if bpy.context.object and bpy.context.object.mode != 'OBJECT':
        bpy.ops.object.mode_set(mode='OBJECT')
    select(objs)
    bpy.ops.object.mode_set(mode='EDIT')
    if select_all:
        bpy.ops.mesh.select_all(action='SELECT')
    try:
        yield objs
    finally:
        bpy.ops.object.mode_set(mode='OBJECT')


def join(objs, name=None):
    objs = [o for o in objs if o is not None and o.type == 'MESH']
    if not objs:
        fail('join: no mesh objects')
    target = objs[0]
    if len(objs) > 1:
        if bpy.context.object and bpy.context.object.mode != 'OBJECT':
            bpy.ops.object.mode_set(mode='OBJECT')
        select(objs, active=target)
        with bpy.context.temp_override(active_object=target, object=target,
                                       selected_objects=objs, selected_editable_objects=objs):
            bpy.ops.object.join()
    if name:
        rename(target, name)
    return target


def apply_transform(obj, location=False, rotation=True, scale=True):
    """Bake the chosen parts of the object transform into its mesh/curve data (children keep their world pose)."""
    mb = obj.matrix_basis.copy()
    loc, rot, sca = mb.decompose()
    new_basis = Matrix.LocRotScale(Vector() if location else loc,
                                   Quaternion() if rotation else rot,
                                   Vector((1, 1, 1)) if scale else sca)
    A = new_basis.inverted() @ mb
    if obj.data is not None and hasattr(obj.data, 'transform'):
        if obj.data.users > 1:
            obj.data = obj.data.copy()
        obj.data.transform(A)
        if A.determinant() < 0 and obj.type == 'MESH':
            obj.data.flip_normals()
        obj.data.update()
    for c in obj.children:
        c.matrix_parent_inverse = A @ c.matrix_parent_inverse
    obj.matrix_basis = new_basis
    return obj


def apply_modifiers(obj, upto=None):
    """Replace obj's mesh with its evaluated mesh. With upto='Name', apply the stack up to and including that
    modifier and keep the later ones."""
    if obj.type != 'MESH' or not obj.modifiers:
        return obj
    mods = list(obj.modifiers)
    keep = []
    if upto is not None:
        names = [m.name for m in mods]
        if upto not in names:
            fail(f'apply_modifiers: {obj.name} has no modifier {upto!r}')
        keep = mods[names.index(upto) + 1:]
    saved = [(m, m.show_viewport) for m in keep]
    for m in keep:
        m.show_viewport = False
    dg = bpy.context.evaluated_depsgraph_get()
    dg.update()
    ev = obj.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=dg)
    old = obj.data
    for m in mods:
        if m not in keep:
            obj.modifiers.remove(m)
    for m, vis in saved:
        m.show_viewport = vis
    obj.data = me
    name = old.name
    if old.users == 0:
        bpy.data.meshes.remove(old)
    me.name = name
    return obj


def set_origin(obj, point):
    """Move obj's origin to a world-space point; geometry stays where it is."""
    point = Vector(point)
    mw = obj.matrix_world.copy()
    delta = mw.inverted() @ point          # in local coordinates
    T = Matrix.Translation(-delta)
    if obj.data is not None and hasattr(obj.data, 'transform'):
        obj.data.transform(T)
        obj.data.update()
    for c in obj.children:
        c.matrix_parent_inverse = T @ c.matrix_parent_inverse
    obj.matrix_world = mw @ Matrix.Translation(delta)
    return obj


def bounds(objs, evaluated=True):
    """World-space AABB (min, max) of the given objects' geometry, modifiers included."""
    objs = [objs] if isinstance(objs, bpy.types.Object) else list(objs)
    dg = bpy.context.evaluated_depsgraph_get() if evaluated else None
    lo = Vector((math.inf,) * 3)
    hi = Vector((-math.inf,) * 3)
    found = False
    for o in objs:
        if o.type not in ('MESH', 'CURVE', 'FONT', 'SURFACE'):
            continue
        ob = o.evaluated_get(dg) if dg else o
        for corner in ob.bound_box:
            w = o.matrix_world @ Vector(corner)
            lo = Vector(map(min, lo, w))
            hi = Vector(map(max, hi, w))
            found = True
    if not found:
        return Vector(), Vector()
    return lo, hi


def props(obj, **kw):
    """Set custom properties; they are exported as glTF node extras (export uses export_extras=True)."""
    for k, v in kw.items():
        obj[k] = v
    return obj


def delete(objs):
    objs = [objs] if isinstance(objs, bpy.types.Object) else list(objs)
    for o in objs:
        data = o.data
        bpy.data.objects.remove(o, do_unlink=True)
        if data is not None and getattr(data, 'users', 1) == 0:
            for coll in (bpy.data.meshes, bpy.data.curves):
                if data.name in coll and coll[data.name] == data:
                    coll.remove(data)
                    break


def purge():
    bpy.data.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)


def save_blend(path):
    from .paths import ensure_parent
    p = ensure_parent(path)
    bpy.ops.wm.save_as_mainfile(filepath=str(p), copy=True, compress=True)
    log(f'saved {p}')
    return p


def descendants(obj):
    out = []
    stack = list(obj.children)
    while stack:
        o = stack.pop()
        out.append(o)
        stack.extend(o.children)
    return out


def mesh_objects(objs=None):
    objs = bpy.context.scene.objects if objs is None else objs
    return [o for o in objs if o.type == 'MESH']


def hide(obj, viewport=True, render=True):
    obj.hide_set(viewport) if obj.name in bpy.context.view_layer.objects else None
    obj.hide_render = render
    return obj


def warn_unapplied(obj):
    if any(abs(s - 1) > 1e-6 for s in obj.scale):
        warn(f'{obj.name}: unapplied scale {tuple(round(s, 4) for s in obj.scale)}')
