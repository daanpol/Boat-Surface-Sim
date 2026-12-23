"""Preview renders for visual QA (EEVEE by default, Cycles GPU/OptiX as the ground truth), headless.

    render_preview(out_png, objs=None, engine='EEVEE', view='3q', ...)      render scene objects in a studio
    render_sheet(out_png, objs=None, views=('3q', 'side', 'rear3q', 'top'))  2x2 contact sheet of four views
    preview_glb(glb, out_png, **kw)                                         fresh scene, import the GLB, render it
    studio(objs, ...)                                                       just build the studio (lights, HDRI, backdrop)
    frame(objs, azimuth, elevation, lens=70)                                place a camera that fits objs

Views (azimuth from the asset's front +Y towards its right +X, elevation in degrees):
    '3q' front three-quarter (35, 12) | 'front' (0, 5) | 'side' right side (90, 5) | 'rear3q' (145, 15)
    'rear' (180, 8) | 'top' (0, 80) | 'wheel' outer face of a +X-facing wheel (62, 10) | (az, el) tuple

Studio: neutral 18% grey cyclorama, a soft key + rim area light sized/placed relative to the subject, Blender's
bundled CC0 'studio' HDRI (Poly Haven studio_small) for reflections, AgX view transform. Lighting scales with the
subject, so a 0.6 m wheel and a 40 m loop both come out exposed the same way.
"""
import math

import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

from . import bake as _bake
from . import mesh as _mesh
from . import paths
from . import scene as _scene
from .util import color as _srgb
from .util import fail, gpu_slot, log, timer, warn

VIEWS = {'3q': (35, 12), 'front': (0, 5), 'side': (90, 5), 'rear3q': (145, 15), 'rear': (180, 8), 'top': (0, 80),
         'wheel': (62, 10), 'left3q': (-35, 12)}
STUDIO_TAG = 'hz_studio'


def _view(view):
    if isinstance(view, str):
        if view not in VIEWS:
            fail(f'unknown view {view!r}: {sorted(VIEWS)}')
        return VIEWS[view]
    return tuple(view)


def _subjects(objs):
    if objs is None:
        objs = [o for o in bpy.context.scene.objects if o.type == 'MESH' and not o.get(STUDIO_TAG)
                and not o.hide_render and not o.name.endswith(tuple(f'_LOD{i}' for i in range(1, 9)))]
    return [objs] if isinstance(objs, bpy.types.Object) else list(objs)


def _cam_basis(azimuth, elevation):
    az, el = math.radians(azimuth), math.radians(elevation)
    d = Vector((math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el)))  # target -> camera
    fwd = -d
    right = fwd.cross(Vector((0, 0, 1)))
    if right.length < 1e-6:
        right = Vector((1, 0, 0))
    right.normalize()
    up = right.cross(fwd).normalized()
    return d, fwd, right, up


def frame(objs=None, azimuth=35, elevation=12, lens=70.0, margin=1.12, resolution=(1600, 1000), name='hz_camera'):
    """Create/update a camera looking at the AABB centre of objs from (azimuth, elevation), at the distance that
    fits every bounding-box corner with `margin`."""
    objs = _subjects(objs)
    lo, hi = _scene.bounds(objs)
    target = (lo + hi) / 2
    d, fwd, right, up = _cam_basis(azimuth, elevation)
    cam_data = bpy.data.cameras.get(name) or bpy.data.cameras.new(name)
    cam_data.lens = lens
    cam_data.sensor_fit = 'AUTO'
    cam_data.sensor_width = 36.0
    w, h = resolution
    if w >= h:
        tan_h = 18.0 / lens
        tan_v = tan_h * h / w
    else:
        tan_v = 18.0 / lens
        tan_h = tan_v * w / h
    need = 0.0
    for cx in (lo.x, hi.x):
        for cy in (lo.y, hi.y):
            for cz in (lo.z, hi.z):
                c = Vector((cx, cy, cz)) - target
                along = c.dot(fwd)
                need = max(need, along + abs(c.dot(right)) * margin / tan_h, along + abs(c.dot(up)) * margin / tan_v)
    dist = max(need, 0.05)
    cam = bpy.data.objects.get(name)
    if cam is None:
        cam = _scene.new_object(name, cam_data)
    cam.location = target + d * dist
    cam.rotation_euler = fwd.to_track_quat('-Z', 'Y').to_euler()
    cam_data.clip_start = max(dist / 1000, 0.001)
    cam_data.clip_end = dist * 100
    cam[STUDIO_TAG] = True
    bpy.context.scene.camera = cam
    return cam, target, dist


def _area_light(name, size, power, location, target, color=(1, 1, 1)):
    ld = bpy.data.lights.get(name) or bpy.data.lights.new(name, 'AREA')
    ld.shape = 'DISK'
    ld.size = size
    ld.energy = power
    ld.color = color
    if hasattr(ld, 'use_shadow'):
        ld.use_shadow = True
    ob = bpy.data.objects.get(name) or _scene.new_object(name, ld)
    ob.location = location
    ob.rotation_euler = (Vector(target) - Vector(location)).to_track_quat('-Z', 'Y').to_euler()
    ob[STUDIO_TAG] = True
    return ob


def _backdrop(center, radius, floor_z, azimuth, grey='#7d7d7d'):
    name = 'hz_backdrop'
    old = bpy.data.objects.get(name)
    if old:
        _scene.delete(old)
    R = radius
    width = R * 24
    front = R * 14      # floor extends this far towards the camera
    back = R * 3.0      # wall starts this far behind the subject centre
    curve = R * 3.0
    height = R * 10
    # local frame: camera on +Y. Profile (y, z): floor from the front to the back, quarter circle, wall up.
    prof = [(front - (front + back) * i / 10, 0.0) for i in range(11)]
    for i in range(1, 25):
        a = math.pi / 2 * i / 24
        prof.append((-back - curve * math.sin(a), curve * (1 - math.cos(a))))
    prof.append((-back - curve, height))
    verts = []
    for y, z in prof:
        verts.append((-width / 2, y, z))
        verts.append((width / 2, y, z))
    faces = [(2 * j, 2 * j + 2, 2 * j + 3, 2 * j + 1) for j in range(len(prof) - 1)]  # normals up / towards +Y
    obj = _mesh.from_pydata(name, verts, faces, smooth=True)
    obj.location = (center.x, center.y, floor_z)
    obj.rotation_euler = (0, 0, -math.radians(azimuth))
    mat = bpy.data.materials.get('hz_backdrop_grey')
    if mat is None:
        from . import materials
        mat = materials.pbr('hz_backdrop_grey', grey, 0.0, 0.65)
    obj.data.materials.append(mat)
    obj[STUDIO_TAG] = True
    return obj


def studio(objs=None, azimuth=35, hdri='studio', hdri_strength=0.55, hdri_rotation=0.0, key_power=1.0,
           backdrop=True, grey='#7d7d7d'):
    """Neutral product-shot studio around objs (scaled to their size)."""
    objs = _subjects(objs)
    scene = bpy.context.scene
    lo, hi = _scene.bounds(objs)
    center = (lo + hi) / 2
    radius = max((hi - lo).length / 2, 0.05)
    # world: bundled CC0 HDRI for reflections and soft fill
    world = scene.world or bpy.data.worlds.new('hz_world')
    scene.world = world
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputWorld')
    bg = nt.nodes.new('ShaderNodeBackground')
    bg.inputs['Strength'].default_value = hdri_strength
    nt.links.new(bg.outputs['Background'], out.inputs['Surface'])
    if hdri:
        try:
            env = nt.nodes.new('ShaderNodeTexEnvironment')
            env.image = bpy.data.images.load(str(paths.studio_hdri(hdri)), check_existing=True)
            mp = nt.nodes.new('ShaderNodeMapping')
            mp.inputs['Rotation'].default_value = (0, 0, math.radians(hdri_rotation - azimuth))
            tc = nt.nodes.new('ShaderNodeTexCoord')
            nt.links.new(tc.outputs['Generated'], mp.inputs['Vector'])
            nt.links.new(mp.outputs['Vector'], env.inputs['Vector'])
            nt.links.new(env.outputs['Color'], bg.inputs['Color'])
        except Exception as e:
            warn(f'HDRI unavailable ({e}); using flat grey world')
            bg.inputs['Color'].default_value = (0.3, 0.3, 0.3, 1)
    else:
        bg.inputs['Color'].default_value = (0.3, 0.3, 0.3, 1)
    # lights relative to the camera azimuth: key front-left-high, rim behind-right, low fill opposite the key
    d_key = radius * 4.0
    s = radius * 2.2
    k = key_power * 32.0 * d_key ** 2
    az = math.radians(azimuth)

    def around(a_deg, el_deg, dist):
        a = az + math.radians(a_deg)
        el = math.radians(el_deg)
        return center + Vector((math.sin(a) * math.cos(el), math.cos(a) * math.cos(el), math.sin(el))) * dist
    _area_light('hz_key', s, k, around(-50, 45, d_key), center)
    _area_light('hz_rim', s * 0.8, k * 0.9, around(150, 35, d_key), center)
    _area_light('hz_fill', s * 1.5, k * 0.25, around(70, 10, d_key * 1.2), center)
    if backdrop:
        _backdrop(center, radius, lo.z, azimuth, grey)
    return center, radius


def _engine_setup(engine, samples, resolution, transparent):
    scene = bpy.context.scene
    r = scene.render
    r.resolution_x, r.resolution_y = resolution
    r.resolution_percentage = 100
    r.film_transparent = transparent
    r.image_settings.file_format = 'PNG'
    r.image_settings.color_mode = 'RGBA' if transparent else 'RGB'
    r.image_settings.color_depth = '8'
    scene.view_settings.view_transform = 'AgX'
    for look in ('AgX - Medium High Contrast', 'AgX - Base Contrast', 'None'):
        try:
            scene.view_settings.look = look
            break
        except TypeError:
            continue
    if engine.upper() == 'CYCLES':
        dev = _bake.cycles(scene, samples=samples or 160, denoise=True)
        scene.cycles.use_adaptive_sampling = True
        scene.cycles.adaptive_threshold = 0.01
        scene.cycles.max_bounces = 12
        scene.cycles.glossy_bounces = 6
        scene.cycles.transmission_bounces = 12
        return f'CYCLES/{dev}'
    r.engine = 'BLENDER_EEVEE'
    ee = scene.eevee
    ee.taa_render_samples = samples or 96
    ee.use_raytracing = True
    ee.ray_tracing_method = 'SCREEN'
    ee.use_shadows = True
    ee.shadow_ray_count = 3
    ee.shadow_step_count = 12
    ee.use_fast_gi = True
    ee.fast_gi_method = 'GLOBAL_ILLUMINATION'
    try:
        ee.ray_tracing_options.resolution_scale = '1'
        ee.ray_tracing_options.use_denoise = True
    except Exception:
        pass
    return 'EEVEE'


def render_preview(out, objs=None, engine='EEVEE', view='3q', samples=None, resolution=(1600, 1000), lens=70.0,
                   margin=1.12, backdrop=True, transparent=False, hdri='studio', hdri_strength=0.55, key_power=1.0,
                   grey='#7d7d7d'):
    """Render objs (default: all visible meshes except _LOD<n>) to `out` PNG; every other mesh is hidden for the
    render (LOD siblings would otherwise overlap LOD0). Returns the output path."""
    objs = _subjects(objs)
    if not objs:
        fail('render_preview: nothing to render')
    keep = set(objs)
    hidden = []
    for o in bpy.context.scene.objects:
        if o.type in ('MESH', 'CURVE', 'FONT') and o not in keep and not o.get(STUDIO_TAG) and not o.hide_render:
            o.hide_render = True
            hidden.append(o)
    try:
        azimuth, elevation = _view(view)
        studio(objs, azimuth=azimuth, hdri=hdri, hdri_strength=hdri_strength, key_power=key_power,
               backdrop=backdrop and not transparent, grey=grey)
        frame(objs, azimuth, elevation, lens=lens, margin=margin, resolution=resolution)
        label = _engine_setup(engine, samples, resolution, transparent)
        p = paths.ensure_parent(out)
        scene = bpy.context.scene
        scene.render.filepath = str(p)
        with gpu_slot(), timer(f'render {label} {resolution[0]}x{resolution[1]} view={view}'):
            bpy.ops.render.render(write_still=True)
    finally:
        for o in hidden:
            o.hide_render = False
    log(f'preview -> {p}')
    return p


def render_sheet(out, objs=None, views=('3q', 'side', 'rear3q', 'top'), engine='EEVEE', resolution=(1600, 1000),
                 **kw):
    """Render several views and tile them into one PNG (2 columns)."""
    from . import textures
    tiles = []
    w, h = resolution[0] // 2, resolution[1] // 2
    for v in views:
        tmp = paths.tmp('sheet', f'_view_{v if isinstance(v, str) else "_".join(map(str, v))}.png')
        render_preview(tmp, objs, engine=engine, view=v, resolution=(w, h), **kw)
        img = bpy.data.images.load(str(tmp))
        tiles.append(textures.from_image(img)[:, :, :3])
        bpy.data.images.remove(img)
    cols = 2
    rows = math.ceil(len(tiles) / cols)
    sheet = np.zeros((rows * h, cols * w, 3), np.float32)
    for i, t in enumerate(tiles):
        r, c = divmod(i, cols)
        sheet[r * h:(r + 1) * h, c * w:(c + 1) * w] = t
    textures.save_png(sheet, out, colorspace='sRGB')
    return out


def import_glb(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(path))
    return [o for o in bpy.data.objects if o not in before]


def preview_glb(glb, out, **kw):
    """Fresh scene -> import the GLB -> render. Proves the GLB itself (not just the source scene) looks right."""
    _scene.reset()
    objs = import_glb(glb)
    meshes = [o for o in objs if o.type == 'MESH' and not o.name.endswith(tuple(f'_LOD{i}' for i in range(1, 9)))]
    for o in objs:
        if o.type == 'MESH' and o not in meshes:
            o.hide_render = True
    return render_preview(out, meshes, **kw)
