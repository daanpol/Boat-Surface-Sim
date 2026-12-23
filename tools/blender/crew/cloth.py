"""Drapes clothes over the figure while it moves from standing to its driving pose.

    cloth.drape(fig, obj, pin, stiff='nomex', frames=34, rest=26)

The garment is simulated with Blender's cloth solver in the pose animation of the armature. Pinned places (collar,
cuffs, waist, ankles) follow the skin, everything else falls, bunches and pulls on its own. The result replaces the
shape of `obj`, in the pose of the armature. The vertices stay the same, so weights, UVs and `rest` stay valid.
"""
import hashlib

import bpy
import numpy as np

import figure
import garment
import hz

# Stiffness against stretching and bending, weight of the cloth in kg per vertex, friction on the body.
FABRICS = {
    'nomex': dict(tension=22, compression=14, shear=8, bending=2.2, mass=.35),    # two layers of race suit
    'jersey': dict(tension=9, compression=5, shear=3, bending=.25, mass=.18),     # polo shirt
    'linen': dict(tension=16, compression=8, shear=5, bending=.7, mass=.16),
    'canvas': dict(tension=20, compression=12, shear=8, bending=1.6, mass=.28),   # shorts
}


def key_pose(fig, start, end):
    """Two key frames: upright at `start`, the pose the armature is in now at `end`."""
    for b in fig.armature.pose.bones:
        b.rotation_mode = 'QUATERNION'
        target = b.matrix_basis.copy()
        b.matrix_basis.identity()
        for path in ('location', 'rotation_quaternion'):
            b.keyframe_insert(path, frame=start)
        b.matrix_basis = target
        if b.rotation_quaternion.w < 0:
            b.rotation_quaternion.negate()
        for path in ('location', 'rotation_quaternion'):
            b.keyframe_insert(path, frame=end)


def collider(fig, sets, thickness):
    """The body the cloth lies on, without hands and head. It is a few millimetres slimmer than the skin, most of
    all where a bent limb presses against itself: there cloth would be caught between two walls."""
    o = garment.cut(fig, 0, sets, 'collider')
    edges, _ = garment.neighbours(o)
    co = garment.smooth_values(figure.coordinates(o.data), edges, 3)
    slim = np.full(len(co), .005)
    for s in 'LR':
        for joint, size in (('forearm_', .07), ('shin_', .10), ('thigh_', .13), ('upperArm_', .09)):
            j = fig.joints[joint + s]
            d = co - j.head
            fold = np.exp(-(np.linalg.norm(d, axis=1) / size) ** 2) * np.clip(d @ figure._unit(j.flex) / .03, 0, 1)
            slim += .022 * fold
    garment.put(o, co - garment.normals(co, o) * slim[:, None])
    m = o.modifiers.new('pose', 'ARMATURE')
    m.object, m.use_deform_preserve_volume = fig.armature, True
    c = o.modifiers.new('hit', 'COLLISION')
    o.collision.thickness_outer = thickness
    o.collision.thickness_inner = .02
    o.collision.damping, o.collision.cloth_friction = .6, 12
    return o


def drape(fig, obj, pin, sets, fabric='nomex', frames=34, rest=22, fine=16, **kw):
    """Coarse folds while the figure moves into its pose, then fine ones on a mesh with four times the faces."""
    scene = bpy.context.scene
    scene.gravity = (0, 0, -9.81)
    goal = figure.game_key(fig)
    key_pose(fig, 1, frames)
    scene.frame_set(1)
    body = collider(fig, sets, .004)
    # Minutes of work: keep the result of each stage under a key of everything that went into it.
    coarse = remember(obj, [goal, figure.coordinates(obj.data), pin, repr(FABRICS[fabric]), frames, rest, kw],
                      lambda: simulate(fig, obj, pin, FABRICS[fabric], frames + rest, follow=True, **kw))
    if fine:
        refine(fig, obj, pin, FABRICS[fabric], frames + rest, fine, coarse, **kw)
    hz.scene.delete(body)
    scene.frame_set(frames)
    bpy.context.view_layer.update()
    return obj


def remember(obj, inputs, work):
    """Take the shape from an earlier run with the same inputs, or simulate and store it."""
    key = hashlib.sha1(b''.join(np.asarray(i, float).round(5).tobytes() if isinstance(i, np.ndarray) else repr(i).encode()
                                for i in inputs)).hexdigest()[:18]
    file = hz.paths.tmp('crew', 'drape', key + '.npy')
    if file.exists():
        garment.put(obj, np.load(file))
        hz.log(f'drape {obj.name} taken from {file.name}')
    else:
        work()
        np.save(file, figure.coordinates(obj.data))
    return key


def refine(fig, obj, pin, fabric, start, frames, coarse, slack=1.006, **kw):
    """Split every face, tell the solver that the cloth is a little longer than it lies now, and let it buckle."""
    flat = garment.rest_of(obj)
    attribute = obj.data.attributes.new('pinned', 'FLOAT', 'POINT')
    attribute.data.foreach_set('value', np.asarray(pin, float))
    m = obj.modifiers.new('split', 'SUBSURF')
    m.levels = m.render_levels = 1
    m.boundary_smooth = 'PRESERVE_CORNERS'
    hz.scene.apply_modifiers(obj)
    pin = np.array([d.value for d in obj.data.attributes['pinned'].data])
    obj.data.attributes.remove(obj.data.attributes['pinned'])
    now, flat = figure.coordinates(obj.data), garment.rest_of(obj)
    obj.shape_key_add(name='Basis')
    key = obj.shape_key_add(name='pattern')
    key.data.foreach_set('co', (flat * slack).ravel())
    key.value = 0
    softer = {**fabric, 'bending': fabric['bending'] * .6, 'mass': fabric['mass'] / 4}
    remember(obj, [coarse, repr(softer), slack, frames, kw],
             lambda: simulate(fig, obj, pin, softer, start + frames, first=start, pattern='pattern', **kw))
    if obj.data.shape_keys:
        shape = figure.coordinates(obj.data)
        obj.shape_key_clear()
        garment.put(obj, shape)


def simulate(fig, obj, pin, f, last, first=1, follow=False, pattern=None, quality=7, thickness=.004, self_hit=True):
    """Run the solver from frame `first` to `last` and keep the final shape. `pin` is 0..1 per vertex."""
    scene = bpy.context.scene
    scene.frame_start, scene.frame_end = 1, last
    scene.frame_set(first)
    group = obj.vertex_groups.new(name='pin')
    for v in np.nonzero(pin > .001)[0]:
        group.add([int(v)], float(pin[v]), 'REPLACE')
    if follow:
        m = obj.modifiers.new('pose', 'ARMATURE')
        m.object, m.use_deform_preserve_volume = fig.armature, True
    c = obj.modifiers.new('cloth', 'CLOTH')
    s = c.settings
    if pattern:
        s.rest_shape_key = obj.data.shape_keys.key_blocks[pattern]
    s.quality = quality
    s.mass = f['mass']
    s.tension_stiffness, s.compression_stiffness = f['tension'], f['compression']
    s.shear_stiffness, s.bending_stiffness = f['shear'], f['bending']
    s.tension_damping = s.compression_damping = 6
    s.air_damping = 2
    s.vertex_group_mass = 'pin'
    s.pin_stiffness = 1.5
    c.collision_settings.collision_quality = 3
    c.collision_settings.distance_min = thickness
    c.collision_settings.use_self_collision = self_hit
    c.collision_settings.self_distance_min = .0035
    c.point_cache.frame_start, c.point_cache.frame_end = first, last
    with hz.timer(f'drape {obj.name} {len(obj.data.vertices)} vertices'):
        for frame in range(first, last + 1):
            scene.frame_set(frame)
    shape = garment.evaluated(obj)
    obj.modifiers.clear()
    if obj.data.shape_keys:
        obj.shape_key_clear()
    garment.put(obj, shape)
    obj.vertex_groups.remove(obj.vertex_groups['pin'])
