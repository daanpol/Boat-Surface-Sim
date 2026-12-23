"""Physically based materials that survive the trip to glTF / three.js.

Every material is a single Principled BSDF wired the way the glTF exporter understands, so it maps 1:1 onto
three.js MeshStandardMaterial / MeshPhysicalMaterial:

    Principled input          glTF                                   three.js
    Base Color (+ texture)    baseColorFactor / baseColorTexture     color / map
    Metallic, Roughness       metallicFactor, roughnessFactor (+ORM) metalness, roughness (+metalnessMap/roughnessMap)
    Normal (Normal Map node)  normalTexture (+scale)                 normalMap, normalScale
    glTF Material Output.Occlusion  occlusionTexture                 aoMap
    Emission Color/Strength   emissiveFactor + KHR_materials_emissive_strength   emissive, emissiveIntensity
    Coat Weight/Roughness     KHR_materials_clearcoat                clearcoat, clearcoatRoughness
    Transmission Weight, IOR  KHR_materials_transmission, KHR_materials_ior   transmission, ior
    Mapping node (POINT)      KHR_texture_transform                  texture.repeat/offset/rotation
    Alpha (+clip nodes)       alphaMode BLEND / MASK + alphaCutoff   transparent / alphaTest
    use_backface_culling      doubleSided (False = double sided)     side

    pbr(name, color='#808080', metallic=0, roughness=0.5, **channels)   build (or rebuild) a material
    texture_set('asphalt_02') -> {'base_color': path, 'normal': path, 'roughness': ..., 'ao': ..., 'arm': ...}
    pbr(name, textures='asphalt_02', uv_scale=(0.25, 0.25))             a whole CC0 texture folder in one go
    presets: car_paint, metal, chrome, aluminium, rubber, plastic, glass, emissive, carbon_fibre
    assign(obj, *mats), set_slot(obj, index, mat), uv_transform(mat, scale, offset, rotation)

Colours are sRGB like a colour picker ('#rrggbb' or 0..1 tuples); they are converted to linear for Blender.
Textures: base colour and emission are sRGB; normal, roughness, metallic, AO, ORM, opacity are Non-Color.
Normal maps must be OpenGL convention (+Y green, glTF standard). Pass normal_dx=True for DirectX maps (green is
flipped in a converted copy). Paths are relative to HZ/assets/textures or absolute.

Physically plausible values: dielectric albedo sRGB ~#1e1e1e (charcoal, tyres) .. #f0f0f0 (fresh snow); metals
use metallic=1 with their measured F0 as base colour, e.g. iron #c5c7c8, aluminium #f5f6f6, chrome #c8c9cb,
gold #ffe29b, copper #fad0c0. Car paint: metallic 0.3-0.7 base + clearcoat 1, coat roughness 0.02-0.05.
"""
import re
from pathlib import Path

import bpy

from . import paths
from .util import color as _srgb, fail, log, warn

GLTF_OUTPUT = 'glTF Material Output'
IMAGE_EXT = ('.png', '.jpg', '.jpeg', '.webp', '.tga', '.tif', '.tiff', '.exr', '.bmp')

# (channel, regex) - first match wins; tokens are separated by _ - . or space
_SET_RULES = [
    ('arm', r'arm'),
    ('orm', r'orm'),
    ('normal_dx', r'(normaldx|normal_dx|nor_dx|nrm_dx)'),
    ('normal', r'(normalgl|normal_gl|nor_gl|nrm_gl|normal|nrm|nor|norm)'),
    ('roughness', r'(roughness|rough|rgh)'),
    ('metallic', r'(metallic|metalness|metal|mtl)'),
    ('ao', r'(ambientocclusion|ambient_occlusion|occlusion|ao)'),
    ('height', r'(displacement|height|disp|bump)'),
    ('opacity', r'(opacity|alpha|mask)'),
    ('emission', r'(emission|emissive|emit)'),
    ('base_color', r'(basecolor|base_color|albedo|diffuse|diff|color|col)'),
]


def texture_set(folder):
    """Find the maps of a texture set folder (ambientCG, Poly Haven and similar naming). `folder` is relative to
    HZ/assets/textures or absolute. Returns {channel: Path}; prefers PNG over JPG for data maps."""
    base = paths.texture(folder)
    if not base.is_dir():
        fail(f'texture set folder not found: {base}')
    found = {}
    for f in sorted(base.iterdir()):
        if f.suffix.lower() not in IMAGE_EXT:
            continue
        stem = f.stem.lower()
        for ch, rx in _SET_RULES:
            if re.search(r'(?:^|[_\-. ])' + rx + r'(?:$|[_\-. ])', stem):
                prev = found.get(ch)
                if prev is None or (f.suffix.lower() == '.png' and prev.suffix.lower() != '.png' and ch != 'base_color'):
                    found[ch] = f
                break
    if not found:
        warn(f'texture_set: no maps recognised in {base}')
    return found


def image(path, colorspace='sRGB', flip_green=False):
    """Load an image (relative to HZ/assets/textures or absolute). flip_green converts DirectX normals to OpenGL
    in a packed copy."""
    p = paths.texture(path)
    if not Path(p).exists():
        fail(f'texture not found: {p}')
    img = bpy.data.images.load(str(p), check_existing=True)
    img.colorspace_settings.name = colorspace
    if flip_green:
        import numpy as np
        w, h = img.size
        px = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        px = px.reshape(-1, 4)
        px[:, 1] = 1.0 - px[:, 1]
        out = bpy.data.images.new(Path(p).stem + '_gl', w, h, alpha=False)
        out.colorspace_settings.name = 'Non-Color'
        out.pixels.foreach_set(px.ravel())
        out.file_format = 'PNG'
        out.pack()
        img = out
    return img


def _gltf_output_group():
    g = bpy.data.node_groups.get(GLTF_OUTPUT)
    if g is not None:
        return g
    try:
        from io_scene_gltf2.blender.com.material_helpers import create_settings_group
        return create_settings_group(GLTF_OUTPUT)
    except Exception:  # exporter internals moved: build an equivalent group
        g = bpy.data.node_groups.new(GLTF_OUTPUT, 'ShaderNodeTree')
        g.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
        g.nodes.new('NodeGroupOutput')
        g.nodes.new('NodeGroupInput')
        return g


def _fresh(name):
    mat = bpy.data.materials.get(name)
    if mat is None:
        mat = bpy.data.materials.new(name)
    if mat.name != name:
        fail(f'material name clash for {name!r}')
    nt = mat.node_tree
    nt.nodes.clear()
    return mat


class _Builder:
    def __init__(self, mat, uv_map, uv_scale, uv_offset, uv_rotation):
        self.mat = mat
        self.nt = mat.node_tree
        self.uv_map = uv_map
        self.vec = None
        self.uv_args = (uv_scale, uv_offset, uv_rotation)
        self.y = 300

    def node(self, kind, x, y, **attrs):
        n = self.nt.nodes.new(kind)
        n.location = (x, y)
        for k, v in attrs.items():
            setattr(n, k, v)
        return n

    def link(self, a, b):
        self.nt.links.new(a, b)

    def vector(self):
        if self.vec is not None:
            return self.vec
        uvn = self.node('ShaderNodeUVMap', -1300, 0)
        if self.uv_map:
            uvn.uv_map = self.uv_map
        out = uvn.outputs['UV']
        scale, offset, rot = self.uv_args
        if tuple(scale) != (1, 1) or tuple(offset) != (0, 0) or rot:
            mp = self.node('ShaderNodeMapping', -1100, 0, vector_type='POINT')
            mp.inputs['Scale'].default_value = (scale[0], scale[1], 1.0)
            mp.inputs['Location'].default_value = (offset[0], offset[1], 0.0)
            mp.inputs['Rotation'].default_value = (0.0, 0.0, rot)
            self.link(out, mp.inputs['Vector'])
            out = mp.outputs['Vector']
        self.vec = out
        return out

    def tex(self, path, colorspace, label, flip_green=False):
        img = path if isinstance(path, bpy.types.Image) else image(path, colorspace, flip_green)
        if isinstance(path, bpy.types.Image):
            img.colorspace_settings.name = colorspace
        n = self.node('ShaderNodeTexImage', -800, self.y, image=img, label=label)
        n.interpolation = 'Linear'
        self.y -= 280
        self.link(self.vector(), n.inputs['Vector'])
        return n


def pbr(name, color='#808080', metallic=None, roughness=None, *, base_color=None, alpha=1.0, alpha_mode='OPAQUE',
        alpha_cutoff=0.5, normal=None, normal_strength=1.0, normal_dx=False, roughness_tex=None, metallic_tex=None,
        orm=None, arm=None, ao=None, emission=None, emission_strength=1.0, emission_tex=None, clearcoat=0.0,
        clearcoat_roughness=0.03, clearcoat_normal=False, transmission=0.0, ior=1.5, specular=0.5,
        sheen=0.0, sheen_color='#ffffff', sheen_roughness=0.5, textures=None, uv_scale=(1.0, 1.0),
        uv_offset=(0.0, 0.0), uv_rotation=0.0, uv_map=None, double_sided=False, linear_color=None, props=None):
    """Build a glTF-ready Principled material. Texture arguments take a path (relative to HZ/assets/textures) or a
    bpy Image. `textures='folder'` fills any channel not given explicitly from hz.materials.texture_set(folder).
    metallic / roughness are plain values, or multipliers of the texture when one drives the channel (default 1
    then; 0 / 0.5 without a texture). With a base colour texture `color` tints it (default: untinted).
    uv_scale/offset/rotation become KHR_texture_transform (texture repeats per UV unit: with metric UVs,
    uv_scale=(0.5, 0.5) shows one texture tile per 2 m)."""
    if textures:
        ts = texture_set(textures)
        base_color = base_color or ts.get('base_color')
        if normal is None and 'normal' in ts:
            normal = ts['normal']
        elif normal is None and 'normal_dx' in ts:
            normal, normal_dx = ts['normal_dx'], True
        if orm is None and arm is None:
            arm = ts.get('arm') or ts.get('orm')
        if arm is None:
            roughness_tex = roughness_tex or ts.get('roughness')
            metallic_tex = metallic_tex or ts.get('metallic')
            ao = ao or ts.get('ao')
        if alpha_mode != 'OPAQUE' and 'opacity' in ts:
            alpha = ts['opacity']
        emission_tex = emission_tex or ts.get('emission')
    orm = orm or arm
    if base_color is not None and color == '#808080':
        color = None
    if metallic is None:
        metallic = 1.0 if (metallic_tex is not None or orm is not None) else 0.0
    if roughness is None:
        roughness = 1.0 if (roughness_tex is not None or orm is not None) else 0.5

    mat = _fresh(name)
    mat.use_backface_culling = not double_sided
    b = _Builder(mat, uv_map, uv_scale, uv_offset, uv_rotation)
    out = b.node('ShaderNodeOutputMaterial', 400, 300)
    bsdf = b.node('ShaderNodeBsdfPrincipled', 0, 300)
    b.link(bsdf.outputs['BSDF'], out.inputs['Surface'])
    I = bsdf.inputs

    # base colour
    col = linear_color if linear_color is not None else (_srgb(color) if color is not None else (1, 1, 1, 1))
    if len(col) == 3:
        col = tuple(col) + (1.0,)
    base_tex = None
    if base_color is not None:
        base_tex = b.tex(base_color, 'sRGB', 'base color')
        if col[:3] != (1.0, 1.0, 1.0):
            mix = b.node('ShaderNodeMix', -400, 500, data_type='RGBA', blend_type='MULTIPLY')
            mix.inputs['Factor'].default_value = 1.0
            b.link(base_tex.outputs['Color'], mix.inputs['A'])
            mix.inputs['B'].default_value = col
            b.link(mix.outputs['Result'], I['Base Color'])
        else:
            b.link(base_tex.outputs['Color'], I['Base Color'])
    else:
        I['Base Color'].default_value = col

    def scalar(socket, factor, tex_node_output):
        if tex_node_output is None:
            socket.default_value = factor
            return
        if abs(factor - 1.0) > 1e-6:
            m = b.node('ShaderNodeMath', -250, b.y + 200, operation='MULTIPLY')
            b.link(tex_node_output, m.inputs[0])
            m.inputs[1].default_value = factor
            b.link(m.outputs['Value'], socket)
        else:
            b.link(tex_node_output, socket)

    occlusion_out = None
    if orm is not None:
        t = b.tex(orm, 'Non-Color', 'ORM (occlusion, roughness, metallic)')
        sep = b.node('ShaderNodeSeparateColor', -450, b.y + 280)
        b.link(t.outputs['Color'], sep.inputs['Color'])
        scalar(I['Roughness'], roughness, sep.outputs['Green'])
        scalar(I['Metallic'], metallic, sep.outputs['Blue'])
        occlusion_out = sep.outputs['Red']
    else:
        r_out = m_out = None
        if roughness_tex is not None:
            t = b.tex(roughness_tex, 'Non-Color', 'roughness')
            sep = b.node('ShaderNodeSeparateColor', -450, b.y + 280)
            b.link(t.outputs['Color'], sep.inputs['Color'])
            r_out = sep.outputs['Green']  # grey maps: any channel; G matches the glTF packing
        if metallic_tex is not None:
            t = b.tex(metallic_tex, 'Non-Color', 'metallic')
            sep = b.node('ShaderNodeSeparateColor', -450, b.y + 280)
            b.link(t.outputs['Color'], sep.inputs['Color'])
            m_out = sep.outputs['Blue']
        scalar(I['Roughness'], roughness, r_out)
        scalar(I['Metallic'], metallic, m_out)
        if ao is not None:
            t = b.tex(ao, 'Non-Color', 'ambient occlusion')
            sep = b.node('ShaderNodeSeparateColor', -450, b.y + 280)
            b.link(t.outputs['Color'], sep.inputs['Color'])
            occlusion_out = sep.outputs['Red']
    if occlusion_out is not None:
        g = b.node('ShaderNodeGroup', 0, -400)
        g.node_tree = _gltf_output_group()
        g.label = GLTF_OUTPUT
        b.link(occlusion_out, g.inputs['Occlusion'])

    if normal is not None:
        t = b.tex(normal, 'Non-Color', 'normal (OpenGL)', flip_green=normal_dx)
        nm = b.node('ShaderNodeNormalMap', -300, -100, space='TANGENT')
        if uv_map:
            nm.uv_map = uv_map
        nm.inputs['Strength'].default_value = normal_strength
        b.link(t.outputs['Color'], nm.inputs['Color'])
        b.link(nm.outputs['Normal'], I['Normal'])
        if clearcoat_normal:
            b.link(nm.outputs['Normal'], I['Coat Normal'])

    if emission is not None or emission_tex is not None:
        if emission_tex is not None:
            t = b.tex(emission_tex, 'sRGB', 'emission')
            b.link(t.outputs['Color'], I['Emission Color'])
        else:
            I['Emission Color'].default_value = _srgb(emission)
        I['Emission Strength'].default_value = emission_strength

    I['Coat Weight'].default_value = clearcoat
    I['Coat Roughness'].default_value = clearcoat_roughness
    I['Transmission Weight'].default_value = transmission
    I['IOR'].default_value = ior
    I['Specular IOR Level'].default_value = specular
    if sheen:
        I['Sheen Weight'].default_value = sheen
        I['Sheen Tint'].default_value = _srgb(sheen_color)
        I['Sheen Roughness'].default_value = sheen_roughness

    # alpha
    alpha_src = None
    if isinstance(alpha, (str, Path, bpy.types.Image)):
        t = b.tex(alpha, 'Non-Color', 'opacity')
        alpha_src = t.outputs['Color']
    elif alpha_mode != 'OPAQUE' and base_tex is not None and alpha >= 1.0:
        alpha_src = base_tex.outputs['Alpha']
    if alpha_mode == 'MASK':
        src = alpha_src
        if src is None:
            I['Alpha'].default_value = alpha
        else:
            lt = b.node('ShaderNodeMath', -250, -500, operation='LESS_THAN')
            b.link(src, lt.inputs[0])
            lt.inputs[1].default_value = alpha_cutoff
            sub = b.node('ShaderNodeMath', -100, -500, operation='SUBTRACT')
            sub.inputs[0].default_value = 1.0
            b.link(lt.outputs['Value'], sub.inputs[1])
            b.link(sub.outputs['Value'], I['Alpha'])
        _set(mat, 'surface_render_method', 'DITHERED')
    elif alpha_mode == 'BLEND':
        if alpha_src is not None:
            scalar(I['Alpha'], float(alpha) if isinstance(alpha, (int, float)) else 1.0, alpha_src)
        else:
            I['Alpha'].default_value = alpha
        _set(mat, 'surface_render_method', 'BLENDED')
    if transmission > 0:
        _set(mat, 'use_raytrace_refraction', True)
        _set(mat, 'surface_render_method', 'DITHERED' if alpha_mode != 'BLEND' else 'BLENDED')
    if props:
        for k, v in props.items():
            mat[k] = v
    return mat


def _set(obj, attr, value):
    if hasattr(obj, attr):
        try:
            setattr(obj, attr, value)
        except Exception as e:  # enum renamed in a future Blender
            warn(f'{attr}={value!r} not set: {e}')


def uv_transform(mat, scale=(1.0, 1.0), offset=(0.0, 0.0), rotation=0.0):
    for n in mat.node_tree.nodes:
        if n.type == 'MAPPING':
            n.inputs['Scale'].default_value = (scale[0], scale[1], 1.0)
            n.inputs['Location'].default_value = (offset[0], offset[1], 0.0)
            n.inputs['Rotation'].default_value = (0.0, 0.0, rotation)
            return mat
    fail(f'{mat.name}: no Mapping node (build it with a non-default uv_scale/offset/rotation)')


def assign(obj, *mats):
    """Add materials as slots (slot index = order). Empty slots (e.g. left by a boolean) are filled first."""
    me = obj.data
    mats = list(mats)
    for i in range(len(me.materials)):
        if me.materials[i] is None and mats:
            me.materials[i] = mats.pop(0)
    for m in mats:
        me.materials.append(m)
    return obj


def set_slot(obj, index, mat):
    me = obj.data
    while len(me.materials) <= index:
        me.materials.append(None)
    me.materials[index] = mat
    return obj


def set_all(obj, mats, index=0):
    """Replace obj's slots with `mats` and put every face on slot `index` (handy before joining parts that share
    a slot list). Note: Mesh.materials.clear() resets face indices, so slots are set first, indices second."""
    me = obj.data
    me.materials.clear()
    for m in mats:
        me.materials.append(m)
    for p in me.polygons:
        p.material_index = index
    me.update()
    return obj


def remove_empty_slots(obj):
    """Drop material slots that are empty and unused (booleans leave one behind), remapping face indices."""
    me = obj.data
    used = {p.material_index for p in me.polygons}
    keep = [i for i, m in enumerate(me.materials) if m is not None or i in used]
    if len(keep) == len(me.materials):
        return obj
    remap = {old: new for new, old in enumerate(keep)}
    idx = [remap.get(p.material_index, 0) for p in me.polygons]
    mats = [me.materials[i] for i in keep]
    me.materials.clear()
    for m in mats:
        me.materials.append(m)
    for p, i in zip(me.polygons, idx):
        p.material_index = i
    me.update()
    return obj


# ---- presets -----------------------------------------------------------------------------------------

def car_paint(name='paint_body', color='#b0101a', metallic=0.55, roughness=0.32, clearcoat=1.0,
              clearcoat_roughness=0.03, **kw):
    """Metallic paint under a glossy clear coat (KHR_materials_clearcoat)."""
    return pbr(name, color, metallic, roughness, clearcoat=clearcoat, clearcoat_roughness=clearcoat_roughness, **kw)


def metal(name, color='#c5c7c8', roughness=0.3, **kw):
    return pbr(name, color, 1.0, roughness, **kw)


def chrome(name='chrome', roughness=0.04, **kw):
    return pbr(name, '#c8c9cb', 1.0, roughness, **kw)


def aluminium(name='aluminium', roughness=0.22, **kw):
    return pbr(name, '#e9eaec', 1.0, roughness, **kw)


def rubber(name='rubber', color='#262626', roughness=0.85, **kw):
    return pbr(name, color, 0.0, roughness, **kw)


def plastic(name, color='#202020', roughness=0.45, **kw):
    return pbr(name, color, 0.0, roughness, **kw)


def glass(name='glass', color='#ffffff', roughness=0.0, ior=1.5, transmission=1.0, **kw):
    """Clear or tinted glass (KHR_materials_transmission + ior). Single-sided by default: model glass as a thin
    shell with outward normals."""
    return pbr(name, color, 0.0, roughness, transmission=transmission, ior=ior, **kw)


def emissive(name, color='#ff2010', strength=4.0, base='#200404', roughness=0.3, **kw):
    """Lamp lenses / LEDs: dark base colour + emission (KHR_materials_emissive_strength when strength > 1).
    Game code can drive material.emissiveIntensity for brake lights."""
    return pbr(name, base, 0.0, roughness, emission=color, emission_strength=strength, **kw)


def carbon_fibre(name='carbon_fibre', normal=None, **kw):
    return pbr(name, '#1a1b1d', 0.0, 0.35, clearcoat=1.0, clearcoat_roughness=0.02, normal=normal, **kw)
