"""Finishes of the helm library: contract names with base colour, roughness and metalness, and how they look in Cycles.

    use('leather_vinyl_tan', '#C49A5E', .5)     add or change a finish of one boat
    blender(name)                               the Blender material. Only colour, roughness, metalness and the print
                                                go into the GLB; the weave, grain and coat below are for the previews
                                                and stand for what src/hifi/ draws from the name (design/materials.md)
"""
import os

import bpy
import numpy as np

from .draw import linear, srgb

# name: (sRGB colour, roughness, metalness[, alpha])
FINISH = {
    'carbon': ('#17191c', .34, 0), 'carbon_matte': ('#1b1d20', .5, 0), 'carbon_plain': ('#17181b', .34, 0), 'carbon_kevlar': ('#7c7547', .5, 0),
    'leather_vinyl_charcoal': ('#34373f', .5, 0), 'leather_vinyl_black': ('#1d1e22', .55, 0), 'leather_vinyl_white': ('#dfe0e3', .48, 0),
    'leather_hide_black': ('#191a1c', .48, 0), 'leather_hide_grey': ('#5f615f', .5, 0), 'leather_alcantara_black': ('#1a1a1c', .9, 0),
    'leather_alcantara_red': ('#7d3329', .9, 0),
    'fabric_thread': ('#c9ccd0', .75, 0), 'fabric_braid_black': ('#1b1b1d', .8, 0), 'fabric_webbing_red': ('#a8141c', .8, 0), 'fabric_webbing_black': ('#17171a', .85, 0),
    'chrome': ('#c8c9cb', .05, 1), 'alloy_polished': ('#d3d4d6', .13, 1), 'alloy_brushed': ('#c3c5c8', .3, 1), 'alloy_machined': ('#cfd0d2', .22, 1),
    'alloy_satin': ('#c4c6c9', .32, 1), 'alloy_cast_silver': ('#b4b6b9', .36, 1), 'alloy_cast_gunmetal': ('#4c4f54', .38, 1), 'alloy_anodised_red': ('#b1121b', .22, 1), 'alloy_anodised_black': ('#1c1d20', .34, 1),
    'alloy_anodised_blue': ('#14309a', .25, 1), 'alloy_nickel': ('#b9b2a8', .28, 1), 'alloy_brass': ('#c9a24e', .2, 1),
    'plastic_black': ('#17181a', .52, 0), 'plastic_satin_black': ('#141517', .36, 0), 'plastic_gloss_black': ('#08090a', .07, 0),
    'plastic_black_throat': ('#050506', .7, 0), 'plastic_grey': ('#6d7074', .5, 0), 'plastic_grey_wall': ('#c3c9cb', .5, 0), 'plastic_gloss_edge': ('#0b0f16', .1, 0), 'plastic_white': ('#e6e5e0', .35, 0), 'plastic_ivory': ('#e8dfc6', .3, 0), 'plastic_yellow': ('#f2b705', .35, 0),
    'plastic_red': ('#c0151d', .3, 0), 'plastic_orange': ('#ff4a12', .4, 0), 'plastic_lime': ('#b9d81e', .4, 0), 'plastic_blue': ('#1f5fd0', .35, 0),
    'plastic_dial': ('#ffffff', .42, 0), 'plastic_label': ('#ffffff', .38, 0), 'plastic_label_clear': ('#ffffff', .3, 0), 'plastic_label_gloss': ('#ffffff', .1, 0),
    'rubber': ('#17171a', .8, 0), 'rubber_grey': ('#6f7276', .75, 0), 'rubber_ribbed': ('#141416', .7, 0),
    'rubber_eva_black': ('#1d2024', .92, 0), 'rubber_eva_grey': ('#8b9096', .9, 0),
    'gelcoat_grey': ('#565b61', .16, 0), 'gelcoat_white': ('#efede6', .15, 0), 'gelcoat_silver': ('#b6bac1', .22, .6),
    'paint_navy': ('#0d1522', .12, 0), 'paint_red': ('#c8161e', .15, 0), 'paint_metallic_silver': ('#8f98a4', .25, .6),
    'nonskid': ('#1c1e21', .85, 0), 'mahogany': ('#7a3415', .2, 0),
    'glass': ('#7f93a3', .03, 0, .22), 'glass_dial': ('#050607', .03, 0, .06), 'glass_lamp': ('#ffffff', .1, 0, .3), 'glass_mirror': ('#e8eaec', .02, 1),
    'screen': ('#05070a', .06, 0),
    'light_red': ('#d01414', .2, 0), 'light_green': ('#12b23c', .2, 0), 'light_amber': ('#ff9a14', .2, 0), 'light_blue': ('#1c6cff', .2, 0),
    'light_white': ('#f4f1e6', .2, 0),
}
VARIANTS = ('matte', 'plain', 'kevlar', 'hide', 'vinyl', 'alcantara', 'perforated', 'twill', 'weave', 'webbing', 'braid', 'carpet', 'neoprene', 'eva', 'ribbed', 'gloss', 'satin',
            'brushed', 'cast', 'polished', 'anodised', 'machined', 'pebble', 'diamond', 'star', 'thread')     # words the engine draws (design/materials.md)
TINTED = ('leather', 'fabric', 'rubber', 'plastic', 'alloy', 'nonskid')
PRINT = ('plastic_dial', 'plastic_label', 'plastic_label_clear')       # these carry the print of the helm


def shared(names):
    """Which finishes can be one draw call: {name: (common name, tint)}. Finishes with the same surface, the same variant
    words and nearly the same gloss become one material with the brightest colour, the rest is a tint per point."""
    groups = {}
    for n in sorted(names):
        words = n.split('_')
        f = FINISH.get(n) or next((FINISH[k] for k in sorted(FINISH, key=len, reverse=True) if n.startswith(k)), None)
        if f is None or words[0] not in TINTED or n in PRINT or len(f) > 3:          # None: a material of kf.soft
            continue
        kind = [w for w in words if w in VARIANTS]
        for key, members in groups.items():
            if key[:2] == (words[0], tuple(kind)) and f[2] == key[2] and abs(f[1] - members[0][1][1]) <= .17:
                members.append((n, f))
                break
        else:
            groups[words[0], tuple(kind), f[2], n] = [(n, f)]
    out = {}
    for (surface, kind, metal, first), members in groups.items():
        if len(members) < 2:
            continue
        c = np.array([linear(f[0]) for _, f in members])
        top = c.max(0)
        name = '_'.join([surface, *kind, 'mix', first.split('_')[-1]])
        use(name, tuple(np.asarray(srgb(top)).tolist()), float(np.mean([f[1] for _, f in members])), metal)
        for (n, _), v in zip(members, c):
            out[n] = (name, tuple(np.clip(v / np.maximum(top, 1e-6), 0, 1)))
    return out


def use(name, color, roughness, metalness=0., alpha=None):
    FINISH[name] = (color, roughness, metalness) + (() if alpha is None else (alpha,))
    return name


class _Tree:
    """Short hand for shader nodes."""

    def __init__(self, mat):
        self.mat, self.t = mat, mat.node_tree
        self.t.nodes.clear()
        self.bsdf = self.new('ShaderNodeBsdfPrincipled')
        self.t.links.new(self.bsdf.outputs[0], self.new('ShaderNodeOutputMaterial').inputs['Surface'])

    def new(self, kind, inputs=(), **attrs):
        n = self.t.nodes.new(kind)
        for k, v in attrs.items():
            setattr(n, k, v)
        for k, v in dict(inputs).items():
            self.put(n.inputs[k], v)
        return n

    def put(self, socket, v):
        if isinstance(v, bpy.types.NodeSocket):
            self.t.links.new(v, socket)
        elif v is not None:
            socket.default_value = v

    def math(self, op, a, b=0.):
        return self.new('ShaderNodeMath', {0: a, 1: b}, operation=op).outputs[0]

    def uv(self, sx, sy=None, turn=0.):
        m = self.new('ShaderNodeMapping', {'Scale': (sx, sx if sy is None else sy, 1), 'Rotation': (0, 0, turn)})
        self.t.links.new(self.new('ShaderNodeUVMap', uv_map='UVMap').outputs[0], m.inputs[0])
        return m.outputs[0]

    def bump(self, height, distance, normal=None):
        b = self.new('ShaderNodeBump', {'Height': height, 'Strength': 1., 'Distance': distance})
        self.put(b.inputs['Normal'], normal)
        return b.outputs[0]


def _twill():
    """One repeat of a 2x2 twill, 4 x 4 tows: tow height and direction, drawn once."""
    img = bpy.data.images.get('_twill')
    if img:
        return img
    n = 256
    y, x = np.mgrid[0:n, 0:n] * 4 / n
    warp = (np.floor(x) + np.floor(y)) % 4 < 2
    across = np.where(warp, x % 1, y % 1) - .5
    end = np.where(warp, (y - np.floor(x)) % 4, (x + np.floor(y) - 2) % 4)      # position along the two free tows
    end = np.minimum(end % 2, 2 - end % 2)
    h = np.sqrt(np.clip(1 - (across * 2) ** 2 * .92, 0, 1)) * (.62 + .38 * np.clip(end, 0, 1))
    a = np.stack([h, warp * 1., np.where(warp, .5 + across, .5 + across), np.ones_like(h)], 2).astype(np.float32)
    img = bpy.data.images.new('_twill', n, n, float_buffer=True)
    img.colorspace_settings.name = 'Non-Color'
    img.pixels.foreach_set(a[::-1].ravel())
    img.pack()
    return img


def _look(t, name, color, rough, metal):
    """Preview detail by surface word."""
    words = set(name.split('_'))
    b = t.bsdf.inputs
    surface = name.split('_')[0]
    if surface == 'carbon':
        tex = t.new('ShaderNodeTexImage', {'Vector': t.uv(1 / .0104)}, image=_twill(), interpolation='Cubic')
        c = t.new('ShaderNodeSeparateColor', {0: tex.outputs[0]})
        dark = 1. if 'matte' not in words else .8
        k = t.math('MULTIPLY_ADD', c.outputs[1], .9)
        k.node.inputs[2].default_value = .55
        shade = t.math('MULTIPLY', k, t.math('MULTIPLY_ADD', c.outputs[0], .8))
        mix = t.new('ShaderNodeVectorMath', {0: tuple(x * dark for x in color[:3]), 'Scale': shade}, operation='SCALE')
        t.put(b['Base Color'], mix.outputs[0])
        t.put(b['Normal'], t.bump(c.outputs[0], .00016))
        t.put(b['Metallic'], .35)
        t.put(b['Anisotropic'], .6)
        t.put(b['Roughness'], .36)
        t.put(b['Coat Weight'], 0. if 'matte' in words else 1.)
        t.put(b['Coat Roughness'], .025)
    elif surface == 'leather':
        fine = t.new('ShaderNodeTexVoronoi', {'Vector': t.uv(620), 'Randomness': .9}, feature='SMOOTH_F1').outputs[0]
        soft = t.new('ShaderNodeTexNoise', {'Vector': t.uv(16), 'Detail': 1.}).outputs[0]
        if 'twill' in words or 'charcoal' in words:     # embossed carbon grain of the MTI vinyl
            tex = t.new('ShaderNodeTexImage', {'Vector': t.uv(1 / .0092)}, image=_twill(), interpolation='Cubic')
            fine = t.new('ShaderNodeSeparateColor', {0: tex.outputs[0]}).outputs[0]
        t.put(b['Normal'], t.bump(soft, .0005, t.bump(fine, .00012 if 'alcantara' not in words else .0002)))
        t.put(b['Sheen Weight'], .6 if 'alcantara' in words else .12)
    elif surface == 'rubber' and 'eva' in words or surface == 'nonskid':
        t.put(b['Normal'], t.bump(t.new('ShaderNodeTexNoise', {'Vector': t.uv(900), 'Detail': 4.}).outputs[0], .0005))
    elif surface in ('plastic', 'rubber') and not words & {'gloss', 'dial', 'label'}:
        t.put(b['Normal'], t.bump(t.new('ShaderNodeTexNoise', {'Vector': t.uv(1300), 'Detail': 2.}).outputs[0], .00006))
    elif 'brushed' in words:
        t.put(b['Normal'], t.bump(t.new('ShaderNodeTexNoise', {'Vector': t.uv(60, 9000), 'Detail': 2.}).outputs[0], .00003))
    elif 'cast' in words:
        t.put(b['Normal'], t.bump(t.new('ShaderNodeTexNoise', {'Vector': t.uv(1600), 'Detail': 3.}).outputs[0], .00005))
    elif surface in ('paint', 'gelcoat', 'mahogany'):
        t.put(b['Coat Weight'], 1.)
        t.put(b['Coat Roughness'], .02)
        if surface == 'mahogany':
            g = t.new('ShaderNodeTexNoise', {'Vector': t.uv(190, 3.2), 'Detail': 5., 'Distortion': .3}).outputs[0]
            ramp = t.new('ShaderNodeMix', {'Factor': g, 'A': tuple(x * .62 for x in color[:3]) + (1,), 'B': tuple(min(1, x * 1.55) for x in color[:3]) + (1,)}, data_type='RGBA')
            t.put(b['Base Color'], next(o for o in ramp.outputs if o.type == 'RGBA'))
    elif surface == 'fabric':
        t.put(b['Sheen Weight'], .2)
    elif surface == 'glass' and not metal:              # thin pane: tint what is behind, mirror what is in front
        out = next(n for n in t.t.nodes if n.type == 'OUTPUT_MATERIAL')
        tint = {'dial': 1., 'lamp': .8}.get(name.split('_')[-1])
        c = (tint,) * 3 if tint else tuple(.55 + .45 * x ** .5 for x in color[:3])
        see = t.new('ShaderNodeBsdfTransparent', {'Color': (*c, 1.)}).outputs[0]
        gloss = t.new('ShaderNodeBsdfGlossy', {'Roughness': rough, 'Color': (1, 1, 1, 1)}).outputs[0]
        # Schlick for a thin pane, the same from both sides (a Fresnel node would reflect totally from the back)
        g = t.new('ShaderNodeNewGeometry')
        cos = t.math('ABSOLUTE', t.new('ShaderNodeVectorMath', {0: g.outputs['Normal'], 1: g.outputs['Incoming']}, operation='DOT_PRODUCT').outputs['Value'])
        f = t.math('MULTIPLY_ADD', t.math('POWER', t.math('SUBTRACT', 1., cos), 5.), .92)
        f.node.inputs[2].default_value = .08
        mix = t.new('ShaderNodeMixShader', {0: f})
        t.put(mix.inputs[1], see)
        t.put(mix.inputs[2], gloss)
        t.put(out.inputs['Surface'], mix.outputs[0])


def _tinted(t):
    """Multiply the base colour by the colour of the points, as the engine does. Meshes without colour stay as they are."""
    base = t.bsdf.inputs['Base Color']
    a = t.new('ShaderNodeVertexColor', layer_name='Color')
    seen = t.math('GREATER_THAN', a.outputs['Alpha'], .001)
    white = t.new('ShaderNodeMix', {'Factor': seen, 'A': (1, 1, 1, 1)}, data_type='RGBA')
    t.t.links.new(a.outputs['Color'], next(i for i in white.inputs if i.name == 'B' and i.type == 'RGBA'))
    out = next(o for o in white.outputs if o.type == 'RGBA')
    mul = t.new('ShaderNodeVectorMath', {0: base.links[0].from_socket if base.is_linked else tuple(base.default_value)[:3], 1: out}, operation='MULTIPLY')
    t.put(base, mul.outputs[0])


def blender(name, print_image=None):
    """The Blender material of a finish. print_image: the packed labels of this helm."""
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    key = name if name in FINISH else next((n for n in sorted(FINISH, key=len, reverse=True) if name.startswith(n)), None)
    if key is None:
        raise KeyError(f'no finish {name!r}: add it with mats.use(name, colour, roughness, metalness)')
    color, rough, metal, *alpha = FINISH[key]
    mat = bpy.data.materials.new(name)
    t = _Tree(mat)
    b = t.bsdf.inputs
    rgb = tuple(float(x) for x in linear(color))
    t.put(b['Base Color'], rgb + (1.,))
    t.put(b['Roughness'], rough)
    t.put(b['Metallic'], float(metal))
    if name.startswith(PRINT) and print_image:
        tex = t.new('ShaderNodeTexImage', {'Vector': t.new('ShaderNodeUVMap', uv_map='UVMap').outputs[0]}, image=print_image)
        t.put(b['Base Color'], tex.outputs[0])
        if 'clear' in name:
            t.put(b['Alpha'], tex.outputs[1])
            mat.surface_render_method = 'BLENDED'
    elif alpha:
        t.put(b['Alpha'], alpha[0])
        mat.surface_render_method = 'BLENDED'
    elif name.startswith('light'):
        t.put(b['Emission Color'], rgb + (1.,))
        t.put(b['Emission Strength'], .35)
    if os.environ.get('KF_PLAIN') != '1':
        _look(t, name, rgb, rough, metal)
        _tinted(t)
    mat.use_backface_culling = not name.startswith('glass')
    return mat


def plain(name):
    """Take the preview detail out before the export: the engine draws it."""
    mat = bpy.data.materials[name]
    keep = {'Base Color', 'Alpha'} if name.startswith(PRINT) else set()
    key = name if name in FINISH else next(n for n in sorted(FINISH, key=len, reverse=True) if name.startswith(n))
    color, rough, metal, *_ = FINISH[key]
    b = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    out = next(n for n in mat.node_tree.nodes if n.type == 'OUTPUT_MATERIAL')
    mat.node_tree.links.new(b.outputs[0], out.inputs['Surface'])
    for s in b.inputs:
        if s.is_linked and s.name not in keep:
            mat.node_tree.links.remove(s.links[0])
    if not keep:
        b.inputs['Base Color'].default_value = tuple(float(x) for x in linear(color)) + (1.,)
    b.inputs['Roughness'].default_value, b.inputs['Metallic'].default_value = rough, float(metal)
    for s in ('Coat Weight', 'Sheen Weight', 'Anisotropic', 'Emission Strength'):
        b.inputs[s].default_value = 0.
