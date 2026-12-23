"""The human figure under every outfit: body surface, 55 joints and skin weights.

Body: "Human Base Meshes" of Blender Studio, realistic male, CC0 (see NOTICES). It is scaled to 1.78 m and turned to
face the bow: +X starboard (his right side), +Y ahead, +Z up, feet on z = 0.

    fig = figure.load()                 a Figure with
    fig.body                            mesh object at the cage level, multires modifier up to level 3
    fig.joints                          {name: Joint(head, tail, flex)} in metres, rest pose of the source mesh
    fig.armature                        armature object named 'crew', bones in the order of ORDER
    fig.bind()                          skin weights on fig.body and an armature modifier
    fig.pose(game_pose('--boat', 'pwc'))   the exact pose the game computes, in Blender axes

Joint frames: local +Y runs along the bone, a positive turn about local +X always bends the joint the way it bends in
life (finger towards the palm, forearm towards the upper arm, heel towards the seat, chest forwards, toes up). The
pose solver in src/crew/rig.js relies on exactly this rule.
"""
import json
import os
import subprocess
from collections import defaultdict, namedtuple
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector

import hz

SOURCE = Path(os.environ.get('KEEL_BODY_BLEND', 'C:/Claude Scratch/BoatSim/downloads/human-base/extracted/'
                             'human-base-meshes-bundle-v1.4.1/human_base_meshes_bundle.blend'))
BODY = 'GEO-body_male_realistic'
STATURE = 1.78
SOURCE_HEIGHT = 1.68996       # sole to crown of the source mesh

Joint = namedtuple('Joint', 'head tail flex')   # flex: direction the bone turns towards for a positive X rotation

FINGERS = ('thumb', 'index', 'middle', 'ring', 'pinky')
TRUNK = {'root': None, 'pelvis': 'root', 'spine1': 'pelvis', 'spine2': 'spine1', 'chest': 'spine2', 'neck': 'chest',
         'head': 'neck'}
ARM = {'clavicle': 'chest', 'upperArm': 'clavicle', 'forearm': 'upperArm', 'forearmTwist': 'forearm',
       'hand': 'forearmTwist'}
LEG = {'thigh': 'pelvis', 'shin': 'thigh', 'foot': 'shin', 'toe': 'foot'}


def _parents():
    out = dict(TRUNK)
    for side in 'LR':
        part = {**ARM, **{f'{f}{i}': 'hand' if i == 1 else f'{f}{i - 1}' for f in FINGERS for i in (1, 2, 3)}, **LEG}
        for name, parent in part.items():
            out[f'{name}_{side}'] = parent if parent in TRUNK else f'{parent}_{side}'
    return out


PARENT = _parents()
ORDER = list(PARENT)

# Face sets of the source mesh, starboard side. The port side has its own numbers.
SETS = {'R': dict(torso=1, upper=20, lower=11, palm=10, thumb=(84, 85, 86, 87), index=(88, 89, 90, 91),
                  middle=(92, 93, 94, 95), ring=(96, 97, 98, 99), pinky=(100, 101, 102, 103)),
        'L': dict(torso=1, upper=21, lower=12, palm=9, thumb=(80, 81, 82, 83), index=(76, 77, 78, 79),
                  middle=(72, 73, 74, 75), ring=(68, 69, 70, 71), pinky=(64, 65, 66, 67))}


def _append(names):
    with bpy.data.libraries.load(str(SOURCE)) as (src, dst):
        missing = [n for n in names if n not in src.objects]
        if missing:
            hz.fail(f'{SOURCE} has no {missing}')
        dst.objects = list(names)
    out = []
    for o in dst.objects:
        hz.scene.link(o)
        o.parent = None
        out.append(o)
    return out


def face_sets(me):
    return np.array([d.value for d in me.attributes['.sculpt_face_set'].data])


def coordinates(me):
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    return co.reshape(-1, 3)


def _rings(me):
    """Centre of the edge loop between every pair of touching face sets."""
    sets, co = face_sets(me), coordinates(me)
    near = defaultdict(set)
    for p in me.polygons:
        for k in p.edge_keys:
            near[k].add(int(sets[p.index]))
    loops = defaultdict(set)
    for edge, s in near.items():
        if len(s) == 2:
            loops[tuple(sorted(s))].update(edge)
    return {k: co[list(v)].mean(0) for k, v in loops.items()}


def _unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


def _tip(co, sets, ids, start, end):
    """The end of a finger: the middle of its farthest vertices."""
    ahead = _unit(end - start)
    pts = co[np.isin(sets, ids)]
    along = pts @ ahead
    last = along > along.max() - .004
    return pts[last].mean(0) + ahead * (along.max() - along[last].mean())


def measure(me):
    """Joint centres from the segment borders of the mesh, plus anatomical proportions for the hidden ones."""
    ring, sets, co = _rings(me), face_sets(me), coordinates(me)
    vertex_set = np.zeros(len(co), int)
    for p in me.polygons:
        vertex_set[list(p.vertices)] = sets[p.index]
    at = lambda a, b: ring[tuple(sorted((a, b)))]
    J = {}
    up, ahead = np.array([0, 0, 1.0]), np.array([0, 1.0, 0])
    J['root'] = Joint(np.array([0, 0, 0.0]), np.array([0, 0.1, 0]), up)
    trunk = [('pelvis', (0, -.012, .955)), ('spine1', (0, -.022, 1.045)), ('spine2', (0, -.024, 1.165)),
             ('chest', (0, -.026, 1.290)), ('neck', (0, -.020, 1.505)), ('head', (0, .012, 1.612)), (None, (0, .022, 1.78))]
    for (name, p), (_, q) in zip(trunk, trunk[1:]):
        J[name] = Joint(np.array(p), np.array(q), ahead)
    for side, sx in (('R', 1), ('L', -1)):
        s = SETS[side]
        elbow = at(s['upper'], s['lower']) + np.array([-.002 * sx, -.004, .004])
        wrist = at(s['palm'], s['lower']) + np.array([0, 0, -.004])
        # Centre of the shoulder ball: 4 cm under the acromion.
        shoulder = np.array([.180 * sx, -.014, 1.416])
        J['clavicle_' + side] = Joint(np.array([.024 * sx, .032, 1.456]), shoulder, ahead)
        a, b = _unit(elbow - shoulder), _unit(wrist - elbow)
        front = _unit(b - a * np.dot(a, b))
        J['upperArm_' + side] = Joint(shoulder, elbow, front)
        half = elbow + .5 * (wrist - elbow)
        J['forearm_' + side] = Joint(elbow, half, front)
        J['forearmTwist_' + side] = Joint(half, wrist, front)

        fingers = {}
        for f in FINGERS:
            ids = s[f]
            base, middle, last = (at(x, y) for x, y in ((s['palm'], ids[0]), ids[:2], ids[1:3]))
            # The knuckle lies behind the web of the hand, halfway along the first bone.
            fingers[f] = [base + .52 * (base - middle), middle, last, _tip(co, vertex_set, ids[2:], middle, last)]
        knuckles = np.array([fingers[f][0] for f in FINGERS[1:]])
        across = _unit(knuckles[0] - knuckles[-1])                  # little finger to index
        ahead_hand = _unit(knuckles.mean(0) - wrist)
        palm = _unit(np.cross(across, ahead_hand)) * sx             # out of the palm
        J['hand_' + side] = Joint(wrist, wrist + ahead_hand * .095, palm)
        # Saddle joint of the thumb: beyond the wrist, on the thumb side, one metacarpal from the knuckle.
        saddle = wrist + .012 * ahead_hand + .012 * across + .008 * palm
        thumb = fingers['thumb'] = [fingers['thumb'][1] - .047 * _unit(fingers['thumb'][1] - saddle), *fingers['thumb'][1:]]
        for f, p in fingers.items():
            bend = palm
            if f == 'thumb':
                # The thumb closes across the palm towards the little finger.
                d = _unit(thumb[2] - thumb[1])
                bend = -across + .35 * palm
                bend = _unit(bend - d * np.dot(bend, d))
            for i in range(3):
                J[f'{f}{i + 1}_{side}'] = Joint(p[i], p[i + 1], bend)
        hip = np.array([.092 * sx, .000, .938])
        knee = np.array([.141 * sx, .004, .502])
        ankle = np.array([.182 * sx, -.050, .078])
        ball = np.array([.232 * sx, .072, .020])
        toe = np.array([.262 * sx, .142, .018])
        J['thigh_' + side] = Joint(hip, knee, ahead)
        J['shin_' + side] = Joint(knee, ankle, -ahead)
        J['foot_' + side] = Joint(ankle, ball, up)
        J['toe_' + side] = Joint(ball, toe, up)
    return J


def frame(joint):
    """Rest matrix of a joint: Y along the bone, Z towards the flexion side, X the hinge."""
    y = _unit(joint.tail - joint.head)
    z = _unit(joint.flex - y * np.dot(joint.flex, y))
    x = np.cross(y, z)
    m = np.eye(4)
    m[:3, 0], m[:3, 1], m[:3, 2], m[:3, 3] = x, y, z, joint.head
    return m


def build_armature(joints, name='crew'):
    data = bpy.data.armatures.new(name)
    arm = hz.scene.new_object(name, data)
    hz.scene.select([arm])
    bpy.ops.object.mode_set(mode='EDIT')
    for key in ORDER:
        b = data.edit_bones.new(key)
        j = joints[key]
        b.head, b.tail = Vector(j.head), Vector(j.tail)
        length = b.length
        b.matrix = Matrix(frame(j).tolist())
        b.length = length
        b.use_deform = key != 'root'
        if PARENT[key]:
            b.parent = data.edit_bones[PARENT[key]]
    bpy.ops.object.mode_set(mode='OBJECT')
    return arm


TO_BLENDER = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))


def game_pose(*args):
    """Runs the pose solver of the simulator (tools/blender/crew/pose.mjs) and returns its JSON."""
    script = Path(__file__).with_name('pose.mjs')
    done = subprocess.run(['node', str(script), *map(str, args)], capture_output=True, text=True, cwd=script.parents[3])
    if done.returncode:
        hz.fail(f'pose.mjs: {done.stderr[-1500:]}')
    return json.loads(done.stdout)


def game_key(fig):
    """The pose of the armature as numbers, to recognise it again."""
    return np.array([list(b.matrix)[k][:] for b in fig.armature.pose.bones for k in range(3)])


def point(p):
    """Simulator axes to Blender axes."""
    return Vector((p[0], -p[2], p[1]))


class Figure:
    def __init__(self):
        self.body, self.eye_r, self.eye_l = _append([BODY, BODY + '.eye.R', BODY + '.eye.L'])
        place = Matrix.Rotation(np.pi, 4, 'Z') @ Matrix.Scale(STATURE / SOURCE_HEIGHT, 4)
        origin = Matrix.Translation(-self.body.location)
        low = coordinates(self.body.data)[:, 2].min()
        for o in (self.body, self.eye_r, self.eye_l):
            m = place @ Matrix.Translation((0, 0, -low)) @ origin @ Matrix.Translation(o.location)
            o.matrix_world = Matrix.Identity(4)
            if o is self.body:
                self._scale_multires(o, m)
            else:
                o.data.transform(m)
            o.data.update()
        self.joints = measure(self.body.data)
        self.armature = build_armature(self.joints)

    def bind(self):
        """Weights from bone heat, then the parts heat cannot know: forearm twist and four influences."""
        hz.scene.select([self.body, self.armature], active=self.armature)
        bpy.ops.object.parent_set(type='ARMATURE_AUTO')
        self.body.parent = None
        mod = next(m for m in self.body.modifiers if m.type == 'ARMATURE')
        mod.use_deform_preserve_volume = True
        self._share_forearm()
        limit_weights(self.body)

    def _share_forearm(self):
        """The skin of a forearm turns more and more towards the wrist: blend its two bones along the arm."""
        co = coordinates(self.body.data)
        for side in 'LR':
            a, b = self.joints['forearm_' + side], self.joints['forearmTwist_' + side]
            axis, length = _unit(b.tail - a.head), np.linalg.norm(b.tail - a.head)
            fore, twist = (self.body.vertex_groups[n + side] for n in ('forearm_', 'forearmTwist_'))
            both = weights_of(self.body, fore.index) + weights_of(self.body, twist.index)
            for v in np.nonzero(both > 1e-4)[0]:
                t = np.clip((co[v] - a.head) @ axis / length, 0, 1)
                share = np.clip((t - .18) / .62, 0, 1)
                twist.add([int(v)], float(both[v] * share), 'REPLACE')
                fore.add([int(v)], float(both[v] * (1 - share)), 'REPLACE')

    def pose(self, data):
        """Pose the armature like the game does. `data` comes from game_pose()."""
        rest = {b.name: b.matrix_local.copy() for b in self.armature.data.bones}
        world = {}
        for name, row in zip(data['names'], data['frames']):
            m = Quaternion((row[6], *row[3:6])).to_matrix().to_4x4()
            m.translation = row[:3]
            world[name] = TO_BLENDER @ m
        for name in ORDER:
            parent = PARENT[name]
            here = world[parent] @ rest[parent].inverted() @ rest[name] if parent else rest[name]
            self.armature.pose.bones[name].matrix_basis = here.inverted() @ world[name]
        bpy.context.view_layer.update()

    @staticmethod
    def _scale_multires(obj, matrix):
        """Multires stores its detail in tangent space, so it follows a turn but not a change of size. Applying the
        object scale through the operator rescales the displacement as well."""
        obj.matrix_world = matrix
        hz.scene.select([obj])
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def load():
    return Figure()


def weights_of(obj, group):
    out = np.zeros(len(obj.data.vertices))
    for v in obj.data.vertices:
        for g in v.groups:
            if g.group == group:
                out[v.index] = g.weight
    return out


def limit_weights(obj, most=4):
    hz.scene.select([obj])
    bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=most)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)


def surface(obj, level):
    """A new mesh object with the body surface at a multires level, without modifiers."""
    mods = [(m, m.show_viewport, getattr(m, 'levels', None)) for m in obj.modifiers]
    for m, _, _ in mods:
        m.show_viewport = m.type == 'MULTIRES'
        if m.type == 'MULTIRES':
            m.levels = level
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(obj.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    for m, shown, lv in mods:
        m.show_viewport = shown
        if lv is not None:
            m.levels = lv
    out = hz.scene.new_object(f'{obj.name}_L{level}', me)
    return out
