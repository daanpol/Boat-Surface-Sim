"""Looking and measuring: outside views, the driver's view, zebra stripes, photo comparison, deviation.

    kf.view.shot('bow.png', view='bow_quarter')            one picture outdoors: sky, sun, dark water
    kf.view.sheet('all.png')                                the six standard views on one sheet
    kf.view.zebra('zebra.png', objs, view='side')           mirror black with striped light. Stripes must run smooth
    kf.view.helm('helm.png', station)                       from the driver's eye, 75 degree lens
    kf.view.compare('c.png', photo, camera, crop=None)      photo above, render from the same camera below
    kf.view.solve(points3d, points2d, size)                 camera from marked points (numpy, no library)
    kf.view.photo('cat', 'cat2-041')                        the camera of a reference photo
    kf.view.triangulate('cat', {'cat2-036': (1072, 1048), ...})   a point from marks in several photos
    kf.view.deviation(mesh, reference)                      distance to another mesh in millimetres

Views: bow_quarter stern_quarter side side_port top stern bow_low bow deck, or {'pos': [...], 'look': [...], 'fov': 40}
in hull-local metres. Cycles on the GPU by default (4 to 10 s for 1600 x 900), engine='EEVEE' for drafts.
"""
import json
import math
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

import hz
from .core import Mesh, hull, to_blender, tris, unit

REFERENCES = (Path('C:/ChatGPT/Boat Sim/References/KEEL35'), Path('C:/Claude Scratch/BoatSim/refs'))
TAG = 'kf_view'
# Direction from the boat to the camera (azimuth from the bow towards starboard, elevation) and vertical lens angle.
VIEWS = {'bow_quarter': (38, 14, 24), 'stern_quarter': (142, 16, 24), 'side': (90, 3, 22), 'side_port': (-90, 3, 22),
         'top': (90, 88, 26), 'stern': (180, 9, 22), 'bow_low': (14, 1.5, 30), 'bow': (0, 8, 24), 'deck': (150, 48, 30)}
SHEET = ('bow_quarter', 'stern_quarter', 'side', 'top', 'stern', 'bow_low')


# ---- camera ---------------------------------------------------------------------------------------

def _camera(name=TAG + '_camera'):
    data = bpy.data.cameras.get(name) or bpy.data.cameras.new(name)
    cam = bpy.data.objects.get(name) or hz.scene.new_object(name, data)
    cam[TAG] = True
    data.sensor_fit = 'VERTICAL'
    data.sensor_height = 24
    data.clip_start, data.clip_end = .02, 20000
    data.shift_x = data.shift_y = 0
    bpy.context.scene.camera = cam
    return cam


def aim(pos, look, fov=40, roll=0):
    """Put the camera at a hull-local point. fov is vertical, in degrees."""
    cam = _camera()
    a, b = hull(*pos), hull(*look)
    turn = (b - a).to_track_quat('-Z', 'Y').to_matrix().to_4x4() @ Matrix.Rotation(math.radians(roll), 4, 'Z')
    cam.matrix_world = Matrix.Translation(a) @ turn
    cam.data.lens = 12 / math.tan(math.radians(fov) / 2)
    return cam


def aim_at(objs, view, size, margin=1.06):
    if isinstance(view, dict):
        return aim(view['pos'], view['look'], view.get('fov', 40), view.get('roll', 0))
    az, el, fov = VIEWS[view]
    lo, hi = hz.scene.bounds(objs)
    centre, a, e = (lo + hi) / 2, math.radians(az), math.radians(el)
    d = Vector((math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), math.sin(e)))
    up = Vector((0, 1, 0)) if el > 80 else Vector((0, 0, 1))
    right = d.cross(up).normalized() * -1
    top = right.cross(d) * -1
    v = math.tan(math.radians(fov) / 2)
    h, need = v * size[0] / size[1], 0
    for x in (lo.x, hi.x):
        for y in (lo.y, hi.y):
            for z in (lo.z, hi.z):
                c = Vector((x, y, z)) - centre
                need = max(need, c.dot(d) + margin * max(abs(c.dot(right)) / h, abs(c.dot(top)) / v))
    p = centre + d * need
    cam = aim((p.x, p.z, -p.y), (centre.x, centre.z, -centre.y), fov)
    if el > 80:
        # Bow to the left, starboard on top, like the plan photos.
        cam.matrix_world = Matrix.Translation(p) @ Matrix(((0, 1, 0), (-1, 0, 0), (0, 0, 1))).transposed().to_4x4()
    return cam


# ---- light ----------------------------------------------------------------------------------------

def _world():
    world = bpy.context.scene.world or bpy.data.worlds.new(TAG)
    bpy.context.scene.world = world
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputWorld')
    bg = nt.nodes.new('ShaderNodeBackground')
    nt.links.new(bg.outputs['Background'], out.inputs['Surface'])
    return nt, bg


def _clear():
    for o in [o for o in bpy.data.objects if o.get(TAG) and o.type != 'CAMERA']:
        hz.scene.delete(o)


def outdoors(water=.62, sun=(215, 48), strength=1.0, sea='#0a2230'):
    """Florida noon: clear sky, hard sun, dark rippled water at height `water` above the keel (None: no water).
    sun = (azimuth from the bow towards starboard, elevation)."""
    _clear()
    nt, bg = _world()
    sky = nt.nodes.new('ShaderNodeTexSky')
    kinds = [i.identifier for i in sky.bl_rna.properties['sky_type'].enum_items]
    sky.sky_type = next(k for k in ('MULTIPLE_SCATTERING', 'NISHITA', 'SINGLE_SCATTERING', kinds[0]) if k in kinds)
    sky.sun_disc = False
    sky.sun_elevation, sky.sun_rotation = math.radians(sun[1]), math.radians(sun[0])
    # A few soft clouds, so that paint has something to mirror.
    noise = nt.nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value, noise.inputs['Detail'].default_value = 2.6, 9
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = .5, .68
    mix = nt.nodes.new('ShaderNodeMix')
    mix.data_type = 'RGBA'
    white = (3.4, 3.5, 3.7, 1)
    coord = nt.nodes.new('ShaderNodeTexCoord')
    flat = nt.nodes.new('ShaderNodeMapping')
    flat.inputs['Scale'].default_value = (1, 1, 2.6)
    nt.links.new(coord.outputs['Generated'], flat.inputs['Vector'])
    nt.links.new(flat.outputs['Vector'], noise.inputs['Vector'])
    nt.links.new(noise.outputs['Fac'] if 'Fac' in noise.outputs else noise.outputs[0], ramp.inputs['Fac'])
    nt.links.new(ramp.outputs['Color'], mix.inputs['Factor'])
    nt.links.new(sky.outputs['Color'], mix.inputs['A'])
    mix.inputs['B'].default_value = white
    nt.links.new(mix.outputs['Result'], bg.inputs['Color'])
    bg.inputs['Strength'].default_value = .12 * strength
    lamp = bpy.data.lights.new(TAG + '_sun', 'SUN')
    lamp.energy, lamp.angle, lamp.color = 4.2 * strength, math.radians(.53), (1, .955, .89)
    ob = hz.scene.new_object(TAG + '_sun', lamp)
    a, e = math.radians(sun[0]), math.radians(sun[1])
    ob.rotation_euler = Vector((-math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), -math.sin(e))).to_track_quat('-Z', 'Y').to_euler()
    ob[TAG] = True
    if water is not None:
        _sea(water, sea)


def _sea(height, colour):
    mat = bpy.data.materials.get(TAG + '_sea') or bpy.data.materials.new(TAG + '_sea')
    nt = mat.node_tree
    nt.nodes.clear()
    out, bsdf = nt.nodes.new('ShaderNodeOutputMaterial'), nt.nodes.new('ShaderNodeBsdfPrincipled')
    bsdf.inputs['Base Color'].default_value = hz.color(colour) if hasattr(hz, 'color') else hz.util.color(colour)
    bsdf.inputs['Roughness'].default_value, bsdf.inputs['IOR'].default_value = .05, 1.33
    noise, bump = nt.nodes.new('ShaderNodeTexNoise'), nt.nodes.new('ShaderNodeBump')
    coord = nt.nodes.new('ShaderNodeTexCoord')
    noise.inputs['Scale'].default_value, noise.inputs['Detail'].default_value = 1.1, 6
    bump.inputs['Strength'].default_value, bump.inputs['Distance'].default_value = .55, .12
    nt.links.new(coord.outputs['Object'], noise.inputs['Vector'])
    nt.links.new(noise.outputs[0], bump.inputs['Height'])
    nt.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    plane = hz.mesh.from_pydata(TAG + '_sea', [(-900, -900, height), (900, -900, height), (900, 900, height), (-900, 900, height)],
                                [(0, 1, 2, 3)], materials=[mat])
    plane[TAG] = True


def stripes(count=44):
    """A striped light tent for zebra pictures: bands along the boat, seen in a black mirror."""
    _clear()
    nt, bg = _world()
    coord, sep = nt.nodes.new('ShaderNodeTexCoord'), nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(coord.outputs['Generated'], sep.inputs['Vector'])
    angle = nt.nodes.new('ShaderNodeMath')
    angle.operation = 'ARCTAN2'
    nt.links.new(sep.outputs['Z'], angle.inputs[0])
    nt.links.new(sep.outputs['X'], angle.inputs[1])
    wave = nt.nodes.new('ShaderNodeMath')
    wave.operation, wave.inputs[1].default_value = 'MULTIPLY', count
    nt.links.new(angle.outputs[0], wave.inputs[0])
    sine = nt.nodes.new('ShaderNodeMath')
    sine.operation = 'SINE'
    nt.links.new(wave.outputs[0], sine.inputs[0])
    hard = nt.nodes.new('ShaderNodeMath')
    hard.operation, hard.inputs[1].default_value = 'GREATER_THAN', 0
    nt.links.new(sine.outputs[0], hard.inputs[0])
    nt.links.new(hard.outputs[0], bg.inputs['Color'])
    bg.inputs['Strength'].default_value = 1


# ---- pictures -------------------------------------------------------------------------------------

def _render(out, size, engine, samples, look):
    scene = bpy.context.scene
    r = scene.render
    r.resolution_x, r.resolution_y, r.resolution_percentage = *size, 100
    r.film_transparent = False
    if engine == 'CYCLES':
        hz.bake.cycles(scene, samples=samples or 64, denoise=True)
        scene.cycles.use_adaptive_sampling, scene.cycles.adaptive_threshold = True, .02
        scene.cycles.max_bounces, scene.cycles.glossy_bounces = 8, 5
    else:
        hz.render._engine_setup('EEVEE', samples or 32, size, False)
    r.image_settings.file_format = 'PNG'
    r.image_settings.color_mode = 'RGB'
    scene.view_settings.view_transform = 'Standard' if look == 'flat' else 'AgX'
    scene.view_settings.look = 'None' if look == 'flat' else 'AgX - Medium High Contrast'
    p = hz.paths.ensure_parent(out)
    r.filepath = str(p)
    with hz.gpu_slot(), hz.timer(f'{engine} {size[0]}x{size[1]} {Path(out).name}'):
        bpy.ops.render.render(write_still=True)
    return p


def _hide_others(objs):
    keep = set(objs)
    hidden = [o for o in bpy.context.scene.objects if o.type in ('MESH', 'CURVE') and o not in keep
              and not o.get(TAG) and not o.hide_render]
    for o in hidden:
        o.hide_render = True
    return hidden


def subjects(objs=None):
    if objs is None:
        objs = [o for o in bpy.context.scene.objects if o.type == 'MESH' and not o.get(TAG) and not o.hide_render
                and '_LOD' not in o.name and o.name != 'proxy']
    return [objs] if isinstance(objs, bpy.types.Object) else list(objs)


def shot(out, objs=None, view='bow_quarter', size=(1600, 900), engine='CYCLES', samples=None, look='agx', light=outdoors, **kw):
    """One picture. `light` is a function that builds world and lamps (outdoors, stripes, None: keep what is there)."""
    objs = subjects(objs)
    if light:
        light(**kw)
    hidden = _hide_others(objs)
    try:
        aim_at(objs, view, size)
        return _render(out, size, engine, samples, look)
    finally:
        for o in hidden:
            o.hide_render = False


def sheet(out, objs=None, views=SHEET, size=(1200, 675), columns=2, **kw):
    """Several views on one picture."""
    tiles = []
    for v in views:
        p = hz.paths.tmp('kf-view', f'{Path(out).stem}-{v if isinstance(v, str) else len(tiles)}.png')
        shot(p, objs, v, size, **kw)
        tiles.append(p)
    return tile(out, tiles, columns)


def tile(out, files, columns=2):
    pictures = [hz.textures.load(f, 'sRGB')[..., :3] for f in files]
    h, w = pictures[0].shape[:2]
    rows = math.ceil(len(pictures) / columns)
    page = np.zeros((rows * h, columns * w, 3), np.float32)
    for i, a in enumerate(pictures):
        r, c = divmod(i, columns)
        page[r * h:r * h + min(h, a.shape[0]), c * w:c * w + min(w, a.shape[1])] = a[:h, :w]
    hz.textures.save_png(page, out, colorspace='sRGB')
    return Path(out)


def zebra(out, objs, view='side', count=44, size=(1600, 900), engine='CYCLES', samples=24, **kw):
    """The boat as a black mirror in striped light. Kinks in a stripe are kinks in the surface."""
    objs = subjects(objs)
    mat = bpy.data.materials.get(TAG + '_mirror') or hz.materials.pbr(TAG + '_mirror', '#050505', 0, 0.0, specular=1.0, ior=2.6)
    saved = hz.bake._with_temp_material(objs, mat)
    try:
        return shot(out, objs, view, size, engine, samples, look='flat', light=stripes, count=count, **kw)
    finally:
        hz.bake._restore_materials(saved)


def helm(out, station, objs=None, fov=75, pitch=-8, yaw=0, size=(1920, 1080), **kw):
    """From the driver's eye of station.json, as the helm camera shows it (vertical lens angle)."""
    e = np.array(station['eye'], float)
    a, b = math.radians(yaw), math.radians(pitch)
    d = np.array([math.sin(a) * math.cos(b), math.sin(b), -math.cos(a) * math.cos(b)])
    return shot(out, objs, {'pos': e, 'look': e + d, 'fov': fov}, size, **kw)


# ---- photos ---------------------------------------------------------------------------------------

def find_photo(boat, key):
    for folder in REFERENCES:
        for f in (folder / boat).rglob(key + '.*'):
            return f
    hz.fail(f'no reference photo {key} for {boat}')


def cameras(boat):
    """Calibrated photo cameras of a boat (tools/blender/fleet/<boat>/cameras.json), {} when there are none."""
    p = hz.paths.TOOLS / 'fleet' / boat / 'cameras.json'
    return json.loads(p.read_text(encoding='utf8')) if p.exists() else {}


def photo(boat, key):
    """The camera of a reference photo, for `compare`, `ray` and `project`: calibrated when cameras.json has it, else
    the KEEL 41 fit in models/photo-checks.json (direction good, heights and distance are not)."""
    known = cameras(boat)
    if key in known:
        return known[key]
    views = json.loads((hz.paths.ROOT / 'models' / 'photo-checks.json').read_text())['views']
    v = next((v for v in views if v['boat'] == boat and v['key'] == key), None)
    if v is None:
        hz.fail(f'no camera for {key}: {sorted(known) + [x["key"] for x in views if x["boat"] == boat]}')
    az, el, bank, scale, inverse, cx, cy = v['pose']
    a, e, k = np.radians([az, el, bank])
    d = np.array([math.cos(e) * math.sin(a), math.cos(e) * math.cos(a), math.sin(e)])
    right = np.array([-math.cos(a), math.sin(a), 0])
    up = np.cross(d, right)
    R = np.stack([math.cos(k) * right + math.sin(k) * up, math.cos(k) * up - math.sin(k) * right, d])
    far = 1 / max(inverse, 1e-4)
    # The fits use the photo scaled to 500 pixels wide.
    return {'R': R, 'eye': d * far, 'f': scale * far / 500, 'c': (cx / 500, cy / 500)}


def triangulate(boat, starboard, port=None):
    """A point from marks in two or more calibrated photos: {'cat2-036': (1072, 1048), ...} in pixels of the original
    file. Marks of the mirrored point on the port side can be added in `port`.
    Returns (x, y, z) of the starboard point and the error of every mark in pixels."""
    known, A, b, marks = cameras(boat), np.zeros((3, 3)), np.zeros(3), []
    for picks, side in ((starboard, 1), (port or {}, -1)):
        for key, uv in picks.items():
            e, d = ray(known[key], [uv], known[key]['size'])
            e, d = e * [side, 1, 1], d[0] * [side, 1, 1]
            M = (np.eye(3) - np.outer(d, d)) * (known[key]['f'] / np.linalg.norm(e)) ** 2
            A, b = A + M, b + M @ e
            marks.append((key, uv, side))
    X = np.linalg.solve(A, b)
    error = {key + ('' if s > 0 else ' port'): round(float(np.linalg.norm(project(known[key], [X * [s, 1, 1]])[0] * known[key]['size'][0] - uv)), 1)
             for key, uv, s in marks}
    return X, error


def solve(points3d, points2d, size, start=None, f=None, iterations=200):
    """Camera from marked points: hull-local metres and pixels of a photo of `size`. Levenberg-Marquardt over
    direction, distance, roll and (unless `f`, in photo widths, is known) the lens. Returns (camera, errors in pixels)."""
    X, W = to_blender(points3d), size[0]
    y = np.asarray(points2d, float) / W
    mid = (.5, size[1] / 2 / W)

    def camera(p):
        a, e, k, logd, tx, ty, logf = p
        d = np.array([math.cos(e) * math.sin(a), math.cos(e) * math.cos(a), math.sin(e)])
        right = np.array([-math.cos(a), math.sin(a), 0])
        up = np.cross(d, right)
        R = np.stack([math.cos(k) * right + math.sin(k) * up, math.cos(k) * up - math.sin(k) * right, d])
        eye = d * math.exp(logd) + R[0] * tx + R[1] * ty
        return {'R': R, 'eye': eye, 'f': f or math.exp(logf), 'c': mid}

    def residual(p):
        return (project(camera(p), X, blender=True) - y).ravel()
    best = None
    starts = [start] if start is not None else [(a, e) for a in np.radians(range(0, 360, 45)) for e in np.radians((8, 40, 80))]
    for s in starts:
        far = np.ptp(X, axis=0).max() * (f or 1.6) / max(np.ptp(y, axis=0).max(), .05)
        p = np.array([s[0], s[1], 0, math.log(far), 0, 0, math.log(f or 1.6)])
        lam, r = 1e-2, residual(p)
        for _ in range(iterations):
            J = np.stack([(residual(p + h) - r) / 1e-6 for h in np.eye(7) * 1e-6], 1)
            A, g = J.T @ J, J.T @ r
            step = np.linalg.lstsq(A + lam * np.diag(np.diag(A) + 1e-9), -g, rcond=None)[0]
            new = residual(p + step)
            if (new ** 2).sum() < (r ** 2).sum():
                done = (r ** 2).sum() - (new ** 2).sum() < 1e-14
                p, r, lam = p + step, new, max(lam / 4, 1e-9)
                if done:
                    break
            else:
                lam *= 5
                if lam > 1e8:
                    break
        if best is None or (r ** 2).sum() < best[0]:
            best = ((r ** 2).sum(), camera(p), np.linalg.norm(r.reshape(-1, 2), axis=1) * W)
    return best[1], best[2]


def project(camera, points, blender=False):
    """Hull-local points to picture coordinates in photo widths (y down)."""
    X = np.asarray(points, float) if blender else to_blender(points)
    q = (X - camera['eye']) @ np.asarray(camera['R']).T
    return np.stack([-q[:, 0] / q[:, 2], q[:, 1] / q[:, 2]], 1) * camera['f'] + camera['c']


def ray(camera, points2d, size):
    """Origin and directions (hull-local) through pixels of a photo. Meet them with a surface to trace features."""
    y = (np.asarray(points2d, float) / size[0] - camera['c']) / camera['f']
    d = np.stack([y[:, 0], -y[:, 1], -np.ones(len(y))], 1) @ np.asarray(camera['R'])
    e = np.asarray(camera['eye'])
    back = lambda p: np.stack([p[..., 0], p[..., 2], -p[..., 1]], -1)
    return back(e), unit(back(d))


def use(camera, size):
    """Make the Blender camera match a solved photo camera."""
    cam = _camera()
    R = np.asarray(camera['R'])
    M = np.eye(4)
    M[:3, 0], M[:3, 1], M[:3, 2], M[:3, 3] = R[0], R[1], R[2], camera['eye']
    cam.matrix_world = Matrix(M)
    w, h = size
    d = cam.data
    d.sensor_fit, d.sensor_width = 'HORIZONTAL', 36
    d.lens = camera['f'] * 36
    d.shift_x, d.shift_y = .5 - camera['c'][0], camera['c'][1] - h / w / 2
    d.clip_end = 1e5
    return cam


def compare(out, photo_file, camera, objs=None, crop=None, width=1600, light=outdoors, engine='CYCLES', side=False, samples=None, **kw):
    """Photo and render from the same camera, one above the other (side=True: next to each other).
    crop = (x0, y0, x1, y1) in fractions of the photo."""
    a = hz.textures.load(photo_file, 'sRGB')[..., :3]
    H, W = a.shape[:2]
    objs = subjects(objs)
    if light:
        light(**kw)
    hidden = _hide_others(objs)
    scale = width / W
    try:
        use(camera, (W, H))
        size = (width, round(H * scale))
        tmp = hz.paths.tmp('kf-view', Path(out).stem + '-render.png')
        _render(tmp, size, engine, samples, 'agx')
    finally:
        for o in hidden:
            o.hide_render = False
    b = hz.textures.load(tmp, 'sRGB')[..., :3]
    a = hz.textures.resample(a, size[0], size[1])
    if crop:
        x0, y0, x1, y1 = (int(round(v * s)) for v, s in zip(crop, (size[0], size[1]) * 2))
        a, b = a[y0:y1, x0:x1], b[y0:y1, x0:x1]
    hz.textures.save_png(np.concatenate([a, b], 1 if side else 0), out, colorspace='sRGB')
    return Path(out)


# ---- measuring ------------------------------------------------------------------------------------

def bvh(mesh):
    """Search tree of a Mesh, in hull-local coordinates."""
    return BVHTree.FromPolygons([Vector(p) for p in mesh.P], [tuple(int(i) for i in t) for t in tris(mesh)])


def deviation(mesh, reference, where=None, top=5):
    """Distance from the vertices of `mesh` to the surface of `reference` (both Mesh), in millimetres.
    where(P) -> mask limits the check, for example lambda P: P[:, 1] < sheer(P[:, 2])."""
    tree = reference if isinstance(reference, BVHTree) else bvh(reference)
    P = mesh.P if where is None else mesh.P[where(mesh.P)]
    P = np.unique(np.round(P, 5), axis=0)
    d = np.array([tree.find_nearest(Vector(p))[3] for p in P]) * 1000
    worst = [(*np.round(P[i], 3).tolist(), round(float(d[i]), 1)) for i in np.argsort(-d)[:top]]
    result = {'points': len(P), 'mean': float(d.mean()), 'p95': float(np.percentile(d, 95)), 'max': float(d.max()),
              'within15': float((d <= 15).mean()), 'worst': worst}
    hz.log('deviation mm: mean {mean:.1f}, 95 % below {p95:.1f}, max {max:.1f}, {within15:.0%} within 15 mm'.format(**result), worst)
    return result
