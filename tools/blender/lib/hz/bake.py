"""Texture baking with Cycles on the GPU (OptiX when available) - writes PNGs.

    cycles(scene=None, samples=64) -> 'OPTIX' | 'CUDA' | 'CPU'      configure Cycles + best GPU backend
    bake(target, kind, out=None, size=2048, sources=None, ...)        generic: kind = 'AO' 'NORMAL' 'EMIT' 'ROUGHNESS'
                                                                      'DIFFUSE' 'COMBINED' 'POSITION' 'UV' ...
    bake_ao(obj, out, size=2048, distance=0.25, samples=256)           ambient occlusion (glTF occlusionTexture)
    bake_normal(low, highs, out, size=2048, extrusion=0.01, max_ray=0.02)   high-to-low tangent-space normal map
    bake_curvature(obj, out, size=2048, contrast=4.0)                  convex bright / concave dark / flat 0.5
    bake_mask(low, highs, out, ...)                                    white where `highs` cover `low` (decal/lettering masks)
    bake_channels(obj, out_dir, size=2048, channels=(...))             procedural Principled inputs -> image textures

All bakes need a UV map on the target without overlaps in the baked region (hz.uv.smart_project + hz.uv.atlas, or
explicit UVs). Each bake holds a machine-wide GPU slot (hz.util.gpu_slot) so parallel builders queue politely.
Images are written as 8-bit PNG with raw values (Non-Color) unless colorspace='sRGB'.
"""
import contextlib
from pathlib import Path

import bpy

from . import paths
from . import scene as _scene
from .util import fail, gpu_slot, log, timer, warn

_DEVICE = None


def cycles(scene=None, samples=64, denoise=False):
    """Switch the scene to Cycles on the best available GPU backend. Returns the backend name."""
    global _DEVICE
    scene = scene or bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = samples
    scene.cycles.use_denoising = denoise
    prefs = bpy.context.preferences.addons['cycles'].preferences
    chosen = 'CPU'
    for kind in ('OPTIX', 'CUDA', 'HIP', 'ONEAPI', 'METAL'):
        try:
            prefs.compute_device_type = kind
        except TypeError:
            continue
        try:
            prefs.refresh_devices()
        except AttributeError:
            prefs.get_devices()
        devs = [d for d in prefs.devices if d.type == kind]
        if devs:
            for d in prefs.devices:
                d.use = d.type == kind
            chosen = kind
            break
    scene.cycles.device = 'GPU' if chosen != 'CPU' else 'CPU'
    if chosen == 'CPU':
        prefs.compute_device_type = 'NONE'
        warn('Cycles: no GPU backend available, using CPU')
    if denoise:
        try:
            scene.cycles.denoiser = 'OPTIX' if chosen == 'OPTIX' else 'OPENIMAGEDENOISE'
        except TypeError:
            scene.cycles.denoiser = 'OPENIMAGEDENOISE'
    _DEVICE = chosen
    return chosen


def new_image(name, size=2048, alpha=False, float_buffer=False, colorspace='Non-Color', fill=None):
    w, h = (size, size) if isinstance(size, int) else size
    img = bpy.data.images.get(name)
    if img is not None:
        bpy.data.images.remove(img)
    img = bpy.data.images.new(name, w, h, alpha=alpha, float_buffer=float_buffer)
    img.colorspace_settings.name = colorspace
    if fill is not None:
        img.generated_color = fill
    return img


def save(img, out):
    p = paths.ensure_parent(out)
    img.filepath_raw = str(p)
    img.file_format = 'PNG'
    img.save()
    img.filepath = str(p)
    log(f'baked {img.size[0]}x{img.size[1]} -> {p}')
    return p


@contextlib.contextmanager
def _bake_targets(obj, img):
    """Put a selected Image Texture node holding `img` into every material of obj (adding a temp material when
    a slot is empty); remove them afterwards."""
    me = obj.data
    added_nodes = []
    temp_mats = []
    if len(me.materials) == 0:
        m = bpy.data.materials.new('_hz_bake_tmp')
        me.materials.append(m)
        temp_mats.append((None, m))
    for i, m in enumerate(me.materials):
        if m is None:
            m = bpy.data.materials.new('_hz_bake_tmp')
            me.materials[i] = m
            temp_mats.append((i, m))
    for m in {m for m in me.materials if m is not None}:
        nt = m.node_tree
        n = nt.nodes.new('ShaderNodeTexImage')
        n.image = img
        n.location = (-1600, -800)
        for other in nt.nodes:
            other.select = False
        n.select = True
        nt.nodes.active = n
        added_nodes.append((m, n))
    try:
        yield
    finally:
        for m, n in added_nodes:
            m.node_tree.nodes.remove(n)
        for slot, m in temp_mats:
            if slot is None:
                me.materials.clear()
            else:
                me.materials[slot] = None
            bpy.data.materials.remove(m)


def bake(target, kind, out=None, size=2048, image=None, sources=None, samples=None, margin=16, cage_extrusion=0.0,
         max_ray_distance=0.0, uv_map=None, normal_space='TANGENT', colorspace='Non-Color', float_buffer=False,
         clear=True, pass_filter=None, cage=None):
    """Bake `kind` for `target` into an image (and PNG at `out`). With `sources`, bakes selected-to-active
    (high-poly sources onto the low-poly target)."""
    if target.type != 'MESH':
        fail(f'bake: {target.name} is not a mesh')
    if not target.data.uv_layers:
        fail(f'bake: {target.name} has no UV map')
    scene = bpy.context.scene
    prev_engine = scene.render.engine
    device = cycles(scene, samples=samples or {'AO': 256, 'NORMAL': 16, 'EMIT': 8}.get(kind, 64))
    if image is None:
        image = new_image(f'{target.name}_{kind.lower()}', size, alpha=False, float_buffer=float_buffer,
                          colorspace=colorspace)
    if uv_map:
        target.data.uv_layers.active = target.data.uv_layers[uv_map]
    sources = list(sources or [])
    _scene.select(sources + [target], active=target)
    kw = dict(type=kind, margin=margin, margin_type='EXTEND', use_selected_to_active=bool(sources),
              cage_extrusion=cage_extrusion, max_ray_distance=max_ray_distance, normal_space=normal_space,
              use_clear=clear, target='IMAGE_TEXTURES', save_mode='INTERNAL')
    if uv_map:
        kw['uv_layer'] = uv_map
    if pass_filter is not None:
        kw['pass_filter'] = set(pass_filter)
    if cage is not None:
        kw['use_cage'] = True
        kw['cage_object'] = cage.name
    with _bake_targets(target, image), gpu_slot(), timer(f'bake {kind} {target.name} [{device}]'):
        bpy.ops.object.bake(**kw)
    scene.render.engine = prev_engine
    if out is not None:
        save(image, out)
    return image


def bake_ao(obj, out=None, size=2048, distance=0.25, samples=256, sources=None, **kw):
    """Ambient occlusion (white = open). `distance` is the occlusion search radius in metres."""
    scene = bpy.context.scene
    if scene.world is None:
        scene.world = bpy.data.worlds.new('World')
    scene.world.light_settings.distance = distance
    return bake(obj, 'AO', out, size=size, samples=samples, sources=sources, **kw)


def bake_normal(low, highs, out=None, size=2048, extrusion=0.01, max_ray=0.02, samples=16, **kw):
    """High-to-low tangent-space normal map (OpenGL / glTF convention). Rays start `extrusion` metres outside the
    low-poly surface and search `max_ray` inward. Pixels where no high-poly surface is found stay flat."""
    highs = [highs] if isinstance(highs, bpy.types.Object) else list(highs)
    return bake(low, 'NORMAL', out, size=size, sources=highs, samples=samples, cage_extrusion=extrusion,
                max_ray_distance=max_ray, **kw)


def _with_temp_material(objs, mat):
    saved = []
    for o in objs:
        saved.append((o, [m for m in o.data.materials]))
        if len(o.data.materials) == 0:
            o.data.materials.append(mat)
        for i in range(len(o.data.materials)):
            o.data.materials[i] = mat
    return saved


def _restore_materials(saved):
    for o, mats in saved:
        o.data.materials.clear()
        for m in mats:
            o.data.materials.append(m)


def _emission_material(name, build):
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    em = nt.nodes.new('ShaderNodeEmission')
    nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    build(nt, em.inputs['Color'])
    return mat


def bake_curvature(obj, out=None, size=2048, contrast=4.0, samples=16, **kw):
    """Curvature from Cycles pointiness (vertex based - needs reasonably dense geometry): 0.5 = flat,
    brighter = convex edges, darker = cavities. Useful as an edge-wear / dirt mask."""
    def build(nt, sock):
        geo = nt.nodes.new('ShaderNodeNewGeometry')
        m1 = nt.nodes.new('ShaderNodeMath')
        m1.operation = 'SUBTRACT'
        m1.inputs[1].default_value = 0.5
        m2 = nt.nodes.new('ShaderNodeMath')
        m2.operation = 'MULTIPLY_ADD'
        m2.inputs[1].default_value = contrast
        m2.inputs[2].default_value = 0.5
        m2.use_clamp = True
        nt.links.new(geo.outputs['Pointiness'], m1.inputs[0])
        nt.links.new(m1.outputs[0], m2.inputs[0])
        nt.links.new(m2.outputs[0], sock)
    mat = _emission_material('_hz_curvature', build)
    saved = _with_temp_material([obj], mat)
    try:
        return bake(obj, 'EMIT', out, size=size, samples=samples, **kw)
    finally:
        _restore_materials(saved)
        bpy.data.materials.remove(mat)


def bake_mask(low, highs, out=None, size=2048, extrusion=0.01, max_ray=0.02, samples=16, **kw):
    """White where the high-poly `highs` are found above the low-poly surface, black elsewhere (lettering, decals,
    stickers: use it to vary roughness/colour under raised details)."""
    highs = [highs] if isinstance(highs, bpy.types.Object) else list(highs)

    def white(nt, sock):
        sock.default_value = (1, 1, 1, 1)

    def black(nt, sock):
        sock.default_value = (0, 0, 0, 1)
    mw = _emission_material('_hz_mask_white', white)
    mb = _emission_material('_hz_mask_black', black)
    saved = _with_temp_material(highs, mw) + _with_temp_material([low], mb)
    try:
        return bake(low, 'EMIT', out, size=size, sources=highs, samples=samples, cage_extrusion=extrusion,
                    max_ray_distance=max_ray, **kw)
    finally:
        _restore_materials(saved)
        bpy.data.materials.remove(mw)
        bpy.data.materials.remove(mb)


_CHANNELS = {
    'base_color': ('Base Color', 'sRGB'),
    'roughness': ('Roughness', 'Non-Color'),
    'metallic': ('Metallic', 'Non-Color'),
    'emission': ('Emission Color', 'sRGB'),
    'alpha': ('Alpha', 'Non-Color'),
}


def bake_channels(obj, out_dir, size=2048, channels=('base_color', 'roughness', 'metallic', 'normal'), samples=8,
                  prefix=None):
    """Bake procedural Principled inputs of obj's materials into textures (one image per channel, shared across
    the object's materials - obj needs non-overlapping UVs). Returns {channel: path}. Feed the result to
    hz.materials.pbr(name, base_color=..., roughness_tex=..., metallic_tex=..., normal=...)."""
    out_dir = Path(out_dir)
    prefix = prefix or obj.name
    result = {}
    mats = [m for m in obj.data.materials if m is not None]
    for ch in channels:
        path = out_dir / f'{prefix}_{ch}.png'
        if ch == 'normal':
            bake(obj, 'NORMAL', path, size=size, samples=samples)
            result[ch] = path
            continue
        sock_name, cs = _CHANNELS[ch]
        rewired = []
        for m in mats:
            nt = m.node_tree
            bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
            outn = next((n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL' and n.is_active_output), None)
            if bsdf is None or outn is None:
                continue
            em = nt.nodes.new('ShaderNodeEmission')
            src = bsdf.inputs[sock_name]
            if src.is_linked:
                nt.links.new(src.links[0].from_socket, em.inputs['Color'])
            else:
                v = src.default_value
                em.inputs['Color'].default_value = tuple(v) if hasattr(v, '__len__') else (v, v, v, 1.0)
            old_link = outn.inputs['Surface'].links[0].from_socket if outn.inputs['Surface'].is_linked else None
            nt.links.new(em.outputs['Emission'], outn.inputs['Surface'])
            rewired.append((nt, em, outn, old_link))
        try:
            bake(obj, 'EMIT', path, size=size, samples=samples, colorspace=cs)
        finally:
            for nt, em, outn, old_link in rewired:
                nt.nodes.remove(em)
                if old_link is not None:
                    nt.links.new(old_link, outn.inputs['Surface'])
        result[ch] = path
    return result
