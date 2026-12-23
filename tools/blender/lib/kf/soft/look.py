"""Cycles pictures of parts in daylight, for comparing with photographs.

    dress()                       procedural grain on all kit materials (preview only, never export after this)
    daylight(sun=(az, el))        sun, sky and a grey floor
    shot(path, eye, look, lens)   render from a point in Blender metres
"""
import math

import bpy
from mathutils import Vector

from hz import bake as _bake
from hz import paths, scene as _scene
from hz.util import gpu_slot, timer


def _nodes(mat):
    nt = mat.node_tree
    return nt, next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')


def dress():
    for mat in bpy.data.materials:
        if mat.node_tree and not mat.get('dressed'):
            try:
                nt, bsdf = _nodes(mat)
            except StopIteration:
                continue
            mat['dressed'] = True
            _tint(nt, bsdf)
            kind, _, rest = mat.name.partition('_')
            for name, fn in LOOKS.items():
                if kind == name:
                    fn(nt, bsdf, rest)


def _new(nt, kind, **attrs):
    n = nt.nodes.new(kind)
    for k, v in attrs.items():
        setattr(n, k, v)
    return n


def _tint(nt, bsdf):
    sock = bsdf.inputs['Base Color']
    at = _new(nt, 'ShaderNodeVertexColor', layer_name='Color')
    mix = _new(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY')
    mix.inputs['Factor'].default_value = 1
    if sock.is_linked:
        nt.links.new(sock.links[0].from_socket, mix.inputs['A'])
    else:
        mix.inputs['A'].default_value = sock.default_value
    # Meshes without the attribute read black: treat pure black as white.
    lum = _new(nt, 'ShaderNodeMath', operation='LESS_THAN')
    nt.links.new(at.outputs['Alpha'], lum.inputs[0]); lum.inputs[1].default_value = 1e-4
    fix = _new(nt, 'ShaderNodeMix', data_type='RGBA')
    nt.links.new(lum.outputs[0], fix.inputs['Factor'])
    nt.links.new(at.outputs['Color'], fix.inputs['A']); fix.inputs['B'].default_value = (1, 1, 1, 1)
    nt.links.new(fix.outputs['Result'], mix.inputs['B'])
    nt.links.new(mix.outputs['Result'], sock)


def _uv(nt, scale):
    uv = _new(nt, 'ShaderNodeUVMap')
    mp = _new(nt, 'ShaderNodeMapping')
    mp.inputs['Scale'].default_value = scale
    nt.links.new(uv.outputs['UV'], mp.inputs['Vector'])
    return mp.outputs['Vector']


def _bump(nt, bsdf, height, distance, strength=1.):
    b = _new(nt, 'ShaderNodeBump')
    b.inputs['Distance'].default_value = distance
    b.inputs['Strength'].default_value = strength
    nt.links.new(height, b.inputs['Height'])
    nt.links.new(b.outputs['Normal'], bsdf.inputs['Normal'])
    return b


def _leather(nt, bsdf, rest):
    v = _uv(nt, (1, 1, 1))
    cells = _new(nt, 'ShaderNodeTexVoronoi', feature='DISTANCE_TO_EDGE')
    cells.inputs['Scale'].default_value = 640
    fine = _new(nt, 'ShaderNodeTexNoise'); fine.inputs['Scale'].default_value = 420; fine.inputs['Detail'].default_value = 5
    warp = _new(nt, 'ShaderNodeVectorMath', operation='MULTIPLY_ADD')
    nt.links.new(fine.outputs['Color'], warp.inputs[0]); warp.inputs[1].default_value = (.0016,) * 3
    nt.links.new(v, warp.inputs[2]); nt.links.new(v, fine.inputs['Vector'])
    nt.links.new(warp.outputs[0], cells.inputs['Vector'])
    mul = _new(nt, 'ShaderNodeMath', operation='MULTIPLY_ADD')
    nt.links.new(cells.outputs['Distance'], mul.inputs[0]); mul.inputs[1].default_value = 1.2
    nt.links.new(fine.outputs[0], mul.inputs[2])
    _bump(nt, bsdf, mul.outputs[0], .00016, .8)
    bsdf.inputs['Sheen Weight'].default_value = .06


def _wood(nt, bsdf, rest):
    base = bsdf.inputs['Base Color'].links[0].from_socket
    out = []
    for scale, detail in (((55, 1.3, 1), 5.), ((420, 9, 1), 4.), ((1500, 60, 1), 3.)):
        n = _new(nt, 'ShaderNodeTexNoise'); n.inputs['Scale'].default_value = 1; n.inputs['Detail'].default_value = detail
        n.inputs['Distortion'].default_value = .5
        nt.links.new(_uv(nt, scale), n.inputs['Vector']); out.append(n.outputs[0])
    ramp = _new(nt, 'ShaderNodeMath', operation='MULTIPLY_ADD')
    nt.links.new(out[0], ramp.inputs[0]); ramp.inputs[1].default_value = 1.1; ramp.inputs[2].default_value = -.15
    add = _new(nt, 'ShaderNodeMath', operation='MULTIPLY_ADD')
    nt.links.new(out[1], add.inputs[0]); add.inputs[1].default_value = .9; nt.links.new(ramp.outputs[0], add.inputs[2])
    pore = _new(nt, 'ShaderNodeMath', operation='MULTIPLY_ADD')
    nt.links.new(out[2], pore.inputs[0]); pore.inputs[1].default_value = .7; nt.links.new(add.outputs[0], pore.inputs[2])
    mix = _new(nt, 'ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY'); mix.inputs['Factor'].default_value = 1
    nt.links.new(base, mix.inputs['A']); nt.links.new(pore.outputs[0], mix.inputs['B'])
    nt.links.new(mix.outputs['Result'], bsdf.inputs['Base Color'])
    bsdf.inputs['Coat Weight'].default_value = 1; bsdf.inputs['Coat Roughness'].default_value = .02


def _coated(nt, bsdf, rest):
    bsdf.inputs['Coat Weight'].default_value = 1; bsdf.inputs['Coat Roughness'].default_value = .03


def _carbon(nt, bsdf, rest):
    v = _uv(nt, (1, 1, 1))
    chk = _new(nt, 'ShaderNodeTexChecker'); chk.inputs['Scale'].default_value = 1 / .0045
    nt.links.new(v, chk.inputs['Vector'])
    mix = _new(nt, 'ShaderNodeMix', data_type='RGBA'); nt.links.new(chk.outputs['Fac'], mix.inputs['Factor'])
    mix.inputs['A'].default_value = (.012, .013, .015, 1); mix.inputs['B'].default_value = (.045, .047, .052, 1)
    nt.links.new(mix.outputs['Result'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = .35
    _coated(nt, bsdf, rest)


def _fabric(nt, bsdf, rest):
    v = _uv(nt, (1, 1, 1))
    w = _new(nt, 'ShaderNodeTexWave', wave_type='BANDS', bands_direction='DIAGONAL')
    w.inputs['Scale'].default_value = 130 if 'webbing' in rest else 260
    nt.links.new(v, w.inputs['Vector'])
    if 'thread' not in rest:
        _bump(nt, bsdf, w.outputs['Fac'], .0003, .7)
    bsdf.inputs['Sheen Weight'].default_value = .25


def _glass(nt, bsdf, rest):
    """A thin pane: tints what is behind and mirrors what is in front, as the engine does."""
    if 'mirror' in rest:
        return
    see = _new(nt, 'ShaderNodeBsdfTransparent')
    see.inputs[0].default_value = {'smoke': (.10, .10, .09, 1), 'lamp': (.96, .96, .96, 1)}.get(rest.split('_')[0], (.86, .89, .87, 1))
    gloss = _new(nt, 'ShaderNodeBsdfGlossy')
    gloss.inputs['Roughness'].default_value = .02
    mix = _new(nt, 'ShaderNodeMixShader')
    fresnel = _new(nt, 'ShaderNodeFresnel')
    fresnel.inputs['IOR'].default_value = 1.5
    nt.links.new(fresnel.outputs[0], mix.inputs[0])
    nt.links.new(see.outputs[0], mix.inputs[1])
    nt.links.new(gloss.outputs[0], mix.inputs[2])
    out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
    nt.links.new(mix.outputs[0], out.inputs['Surface'])


LOOKS = {'leather': _leather, 'mahogany': _wood, 'teak': _wood, 'paint': _coated, 'gelcoat': _coated,
         'carbon': _carbon, 'fabric': _fabric, 'glass': _glass}


def daylight(sun=(140, 42), power=4.2, sky=.55, floor=True, z=0., hdri=None, grey='#8c8a86'):
    """Sun from azimuth and elevation. Without an HDRI the sky is a clear gradient with soft clouds, so level
    chrome has something bright to mirror."""
    sc = bpy.context.scene
    world = sc.world or bpy.data.worlds.new('sky')
    sc.world = world
    nt = world.node_tree
    nt.nodes.clear()
    out, bg = nt.nodes.new('ShaderNodeOutputWorld'), nt.nodes.new('ShaderNodeBackground')
    if hdri:
        env = nt.nodes.new('ShaderNodeTexEnvironment')
        env.image = bpy.data.images.load(str(paths.studio_hdri(hdri)), check_existing=True)
        color = env.outputs['Color']
    else:
        at = nt.nodes.new('ShaderNodeTexCoord')
        z_ = nt.nodes.new('ShaderNodeSeparateXYZ')
        nt.links.new(at.outputs['Generated'], z_.inputs[0])
        ramp = nt.nodes.new('ShaderNodeValToRGB')
        ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[0].color = .0, (.10, .11, .11, 1)
        ramp.color_ramp.elements[1].position, ramp.color_ramp.elements[1].color = 1., (.10, .24, .62, 1)
        for p, c in ((.485, (.16, .18, .19, 1)), (.505, (.78, .86, .95, 1)), (.66, (.30, .50, .88, 1))):
            ramp.color_ramp.elements.new(p).color = c
        half = nt.nodes.new('ShaderNodeMath')
        half.operation = 'MULTIPLY_ADD'
        half.inputs[1].default_value = half.inputs[2].default_value = .5
        nt.links.new(z_.outputs['Z'], half.inputs[0])
        nt.links.new(half.outputs[0], ramp.inputs[0])
        noise = nt.nodes.new('ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value, noise.inputs['Detail'].default_value = 3.1, 6
        nt.links.new(at.outputs['Generated'], noise.inputs['Vector'])
        cover = nt.nodes.new('ShaderNodeMapRange')
        cover.inputs['From Min'].default_value, cover.inputs['From Max'].default_value = .50, .68
        nt.links.new(noise.outputs[0], cover.inputs['Value'])
        above = nt.nodes.new('ShaderNodeMath')
        above.operation = 'MULTIPLY'
        lift = nt.nodes.new('ShaderNodeMapRange')
        lift.inputs['From Min'].default_value, lift.inputs['From Max'].default_value = .02, .25
        nt.links.new(z_.outputs['Z'], lift.inputs['Value'])
        nt.links.new(cover.outputs[0], above.inputs[0]); nt.links.new(lift.outputs[0], above.inputs[1])
        mix = nt.nodes.new('ShaderNodeMix')
        mix.data_type = 'RGBA'
        nt.links.new(above.outputs[0], mix.inputs['Factor'])
        a, b = (x for x in mix.inputs if x.type == 'RGBA')
        nt.links.new(ramp.outputs[0], a)
        b.default_value = (1.25, 1.25, 1.22, 1)
        color = next(x for x in mix.outputs if x.type == 'RGBA')
    bg.inputs['Strength'].default_value = sky
    nt.links.new(color, bg.inputs['Color'])
    nt.links.new(bg.outputs[0], out.inputs['Surface'])
    lamp = bpy.data.lights.new('sun', 'SUN'); lamp.energy = power; lamp.angle = math.radians(.6); lamp.color = (1, .955, .88)
    ob = _scene.new_object('hz_sun', lamp)
    az, el = map(math.radians, sun)
    d = Vector((math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el)))
    ob.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    ob['hz_studio'] = True
    if floor:
        from hz import materials, mesh
        g = mesh.grid(60, 60, center=(0, 0, z), name='hz_floor')
        materials.assign(g, materials.pbr('hz_floor', grey, 0, .8))
        g['hz_studio'] = True


def shot(path, eye, look, lens=50, size=(1600, 1000), samples=128, exposure=0., view='AgX', focus=None, fstop=None):
    data = bpy.data.cameras.new('cam')
    data.lens, data.clip_start = lens, .01
    cam = _scene.new_object('hz_cam', data)
    cam.location = eye
    cam.rotation_euler = (Vector(look) - Vector(eye)).to_track_quat('-Z', 'Y').to_euler()
    if fstop:
        data.dof.use_dof = True
        data.dof.focus_distance = focus or (Vector(look) - Vector(eye)).length
        data.dof.aperture_fstop = fstop
    p = render(path, cam, size, samples, exposure, view)
    _scene.delete(cam)
    return p


def render(path, cam, size, samples=128, exposure=0., view='AgX'):
    """Cycles picture through an existing camera. The file type follows the name."""
    sc = bpy.context.scene
    sc.camera = cam
    r = sc.render
    r.resolution_x, r.resolution_y, r.resolution_percentage = *size, 100
    jpg = str(path).endswith('.jpg')
    r.image_settings.file_format = 'JPEG' if jpg else 'PNG'
    r.image_settings.color_mode = 'RGB'
    r.image_settings.quality = 90
    r.film_transparent = False
    sc.view_settings.view_transform = view
    sc.view_settings.look = 'AgX - Medium High Contrast' if view == 'AgX' else 'None'
    sc.view_settings.exposure = exposure
    dev = _bake.cycles(sc, samples, denoise=True)
    sc.cycles.use_adaptive_sampling = True
    sc.cycles.adaptive_threshold = .015
    sc.cycles.max_bounces = 10
    sc.cycles.transmission_bounces = 10
    sc.cycles.transparent_max_bounces = 16
    p = paths.ensure_parent(path)
    r.filepath = str(p)
    with gpu_slot(), timer(f'render {dev} {size[0]}x{size[1]} {p.name}'):
        bpy.ops.render.render(write_still=True)
    return p
