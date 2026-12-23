"""Occlusion and normal baking for the livery texture, with Cycles on the GPU.

    ao = kf.bake.occlusion([skin_s, skin_p], [walls, coaming, hardware], size=2048)
    orm = kf.bake.orm(folder, 'cat', ao, rough, metal)          R occlusion, G roughness, B metalness
    kf.bake.textured('paint_metallic_livery', livery_png, orm)  material the exporter understands

Everything works on kf Meshes before they become objects. Occlusion goes two ways:
  painted   meshes with their own place in the livery texture (uv1): into the picture
  others    all the rest: into the alpha of the vertex colour. What a kit part brought along is kept and multiplied.
All meshes shade each other, both lists. Normals are never touched.

`normal(low, high, ...)` bakes a detailed mesh into a normal map for uv1. `unique_uv(meshes)` gives small parts a place
of their own when they need one.
"""
import bpy
import numpy as np

import hz
from .core import Mesh, tris

DISTANCE = .7       # metres: how far a surface shades another one


def _object(mesh, name):
    """A plain Blender object, one vertex per vertex of the Mesh. Returns it with the numbers of the used vertices."""
    used = np.unique(np.fromiter((i for f in mesh.faces for i in f), int))
    ob = mesh.painted(*[_blank()] * len(mesh.materials)).object(name)
    return ob, used


def _blank():
    return bpy.data.materials.get('_kf_bake') or bpy.data.materials.new('_kf_bake')


def _run(ob, kind, target, samples, **kw):
    scene = bpy.context.scene
    scene.world = scene.world or bpy.data.worlds.new('World')
    hz.bake.cycles(scene, samples=samples)
    hz.scene.select([ob], active=ob)
    with hz.timer(f'bake {kind} {ob.name}'):
        bpy.ops.object.bake(type=kind, target=target, use_clear=True, **kw)


def occlusion(painted, others=(), size=2048, distance=DISTANCE, samples=128, floor=.0):
    """Occlusion of all meshes. Returns the picture for uv1 (row 0 = v 0) and writes the vertex colours of `others`."""
    painted, others = [m for m in painted if m], [m for m in others if m]
    scene = bpy.context.scene
    scene.world = scene.world or bpy.data.worlds.new('World')
    scene.world.light_settings.distance = distance
    hidden = [o for o in scene.objects if o.type == 'MESH' and not o.hide_render]
    for o in hidden:
        o.hide_render = True
    ao, made = np.ones((size, size), np.float32), []
    try:
        # Two objects are two baking jobs, whatever the number of parts.
        skin = _object(Mesh.join(painted), '_kf_ao_skin')[0] if painted else None
        rest, used = _object(Mesh.join(others), '_kf_ao_rest') if others else (None, None)
        made += [o for o in (skin, rest) if o]
        with hz.gpu_slot():
            if skin:
                img = hz.bake.new_image('_kf_ao', size, float_buffer=True)
                skin.data.uv_layers.active = skin.data.uv_layers['UV1']
                with hz.bake._bake_targets(skin, img):
                    _run(skin, 'AO', 'IMAGE_TEXTURES', samples, margin=8, margin_type='EXTEND', uv_layer='UV1', save_mode='INTERNAL')
                px = np.empty(size * size * 4, np.float32)
                img.pixels.foreach_get(px)
                ao = px.reshape(size, size, 4)[..., 0].copy()
                bpy.data.images.remove(img)
            if rest:
                own = rest.data.color_attributes.new('_ao', 'FLOAT_COLOR', 'POINT')
                rest.data.color_attributes.active_color = own
                _run(rest, 'AO', 'VERTEX_COLORS', samples)
                c = np.empty(len(used) * 4, np.float32)
                own.data.foreach_get('color', c)
                open_ = np.ones(sum(len(m.P) for m in others))
                open_[used] = np.clip(c.reshape(-1, 4)[:, 0], 0, 1)
                at = 0
                for m in others:
                    if m.color is None:
                        m.color = np.ones((len(m.P), 4))
                    m.color[:, 3] *= floor + (1 - floor) * open_[at:at + len(m.P)]
                    at += len(m.P)
    finally:
        for o in made:
            me = o.data
            bpy.data.objects.remove(o, do_unlink=True)
            bpy.data.meshes.remove(me)
        for o in hidden:
            o.hide_render = False
    return ao


def normal(low, high, size=1024, extrusion=.01, samples=8, margin=8):
    """Tangent space normal map (OpenGL) of the Mesh `high` in the uv1 of the Mesh `low`. Returns a Blender image."""
    a, b = _object(low, '_kf_low')[0], _object(high, '_kf_high')[0]
    img = hz.bake.new_image('_kf_normal', size)
    try:
        return hz.bake.bake(a, 'NORMAL', size=size, image=img, sources=[b], samples=samples, margin=margin, cage_extrusion=extrusion,
                            max_ray_distance=extrusion * 2, uv_map='UV1')
    finally:
        for o in (a, b):
            bpy.data.objects.remove(o, do_unlink=True)


def unique_uv(meshes, margin=.004, angle=66.):
    """Give each vertex of the meshes a uv1 of its own, all in one square. Corners that share a vertex are split where the
    islands need it, so the returned meshes can have a few more vertices."""
    obs = [_object(m.moved(), f'_kf_uv_{i}')[0] for i, m in enumerate(meshes)]
    for o in obs:
        if 'UV1' not in o.data.uv_layers:
            o.data.uv_layers.new(name='UV1')
        o.data.uv_layers.active = o.data.uv_layers['UV1']
    hz.scene.select(obs, active=obs[0])
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=np.radians(angle), island_margin=margin)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=margin)
    bpy.ops.object.mode_set(mode='OBJECT')
    out = []
    for o, m in zip(obs, meshes):
        n = Mesh.of(o)
        n.materials = m.materials
        out.append(n)
        bpy.data.objects.remove(o, do_unlink=True)
    return out


def _shrink(a, size):
    k = len(a) // size
    return a if k <= 1 else a.reshape(size, k, size, k).mean((1, 3))


def orm(folder, name, ao, rough, metal, size=2048):
    """One picture for occlusion (R), roughness (G) and metalness (B). Larger inputs are averaged down."""
    p = hz.paths.ensure_parent(folder / f'{name}_orm.png')
    px = np.ones((size, size, 4), np.float32)
    for i, a in enumerate((ao, rough, metal)):
        px[..., i] = _shrink(np.asarray(a, np.float32), size)
    img = bpy.data.images.new(f'{name}_orm', size, size, alpha=False)
    img.colorspace_settings.name = 'Non-Color'
    img.pixels.foreach_set(px.ravel())
    img.filepath_raw, img.file_format = str(p), 'PNG'
    img.save()
    bpy.data.images.remove(img)
    return p


def textured(name, livery, orm_, normal_map=None):
    """The livery material: all pictures on uv1. Coat and flakes come from the engine, by name."""
    old = bpy.data.materials.get(name)
    if old:
        bpy.data.materials.remove(old)
    extra = {'normal': normal_map} if normal_map else {}
    return hz.materials.pbr(name, base_color=str(livery), orm=str(orm_), uv_map='UV1', **extra)


def average(meshes, colour):
    """Area weighted mean colour of an sRGB picture (row 0 = v 0) under the uv1 of the meshes, linear, as vertex colours
    need it. For the proxy."""
    total, area = np.zeros(3), 0.
    n = len(colour)
    for m in meshes:
        t = tris(m)
        a, b, c = m.P[t[:, 0]], m.P[t[:, 1]], m.P[t[:, 2]]
        w = np.linalg.norm(np.cross(b - a, c - a), axis=1)
        uv = np.clip((m.uv1[t].mean(1) * n).astype(int), 0, n - 1)
        c = colour[uv[:, 1], uv[:, 0]]
        total += (np.where(c < .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4) * w[:, None]).sum(0)
        area += w.sum()
    return total / area
