"""The driver's place: one station.json per boat (contract 6.2) that exterior, helm, pilot and cameras share.

    st = kf.station.load('cat')                     tools/blender/fleet/cat/station.json
    problems = kf.station.check(st)                 can a 1.78 m driver sit, see, steer, reach the levers and the floor
    problems = kf.station.check(st, [dash, roof])   the same, with clearance to meshes (Mesh or Blender objects)
    kf.station.draw(st)                             a jointed dummy, hands on the wheel, for pictures

check() returns a list of sentences and logs every number. An empty list means the station works. Fix in this order:
torso lean 10 to 15 degrees, then eye forward and down, then wheel and column aft.
"""
import json
import math
from dataclasses import dataclass, field

import numpy as np
from mathutils import Vector

import hz
from . import skin
from .core import Mesh, unit

UPPER_ARM, FOREARM, HAND, THIGH, SHANK = .33, .26, .10, .44, .44
SHOULDER_UP, SHOULDER_OUT = .49, .185      # from the hip joint along the torso, and sideways
HEAD_UP = .60                              # head pivot above the hip joint
EYE = np.array([0, .12, -.09])             # eye from the head pivot
HIP_OUT = .09
HELMET, KNEE, HANDS = .155, .07, .05       # radii that need air around them
EASY = .62                                 # arm length that still leaves the elbow bent


def path(boat):
    return hz.paths.TOOLS / 'fleet' / boat / 'station.json'


def load(boat):
    return json.loads(path(boat).read_text(encoding='utf8'))


def save(boat, station):
    rows = ',\n'.join(f' {json.dumps(k)}: {json.dumps(v)}' for k, v in station.items())
    p = hz.paths.ensure_parent(path(boat))
    p.write_text('{\n' + rows + '\n}\n', encoding='utf8', newline='\n')
    return p


@dataclass
class Pose:
    """Joint positions of one driver, hull-local."""
    hip: np.ndarray
    chest: np.ndarray
    head: np.ndarray
    eye: np.ndarray
    side: np.ndarray                       # unit vector to the driver's right
    joints: dict = field(default_factory=dict)

    def shoulder(self, hand):
        return self.chest + self.side * (SHOULDER_OUT if hand == 'R' else -SHOULDER_OUT)

    def hip_joint(self, foot):
        return self.hip + self.side * (HIP_OUT if foot else -HIP_OUT)


def pose(crew):
    hip = np.array(crew['hip'], float)
    lean, yaw = math.radians(crew.get('torsoLean', 0)), math.radians(crew.get('yaw', 0))
    side = np.array([math.cos(yaw), 0, math.sin(yaw)])
    aft = np.array([-math.sin(yaw), 0, math.cos(yaw)])
    up = np.array([0, math.cos(lean), 0]) + aft * math.sin(lean)
    head = hip + up * HEAD_UP
    return Pose(hip, hip + up * SHOULDER_UP, head, head + [0, EYE[1], 0] + aft * EYE[2], side)


def two_bone(start, end, a, b, pole):
    """Middle joint of a limb. pole: the direction the elbow or knee points."""
    d = np.asarray(end, float) - start
    size = min(max(np.linalg.norm(d), abs(a - b) + .01), .999 * (a + b))
    u = unit(d)
    n = unit(np.asarray(pole, float) - u * (u @ np.asarray(pole, float)))
    along = (a * a + size * size - b * b) / 2 / size
    return start + u * along + n * math.sqrt(max(a * a - along * along, 0))


def rim(wheel, angle):
    """Point on the wheel rim, angle from 3 o'clock towards 12, seen by the driver."""
    t = wheel['tilt']
    up = np.array([0, math.cos(t), math.sin(t)])
    return np.array(wheel['hub'], float) + wheel['radius'] * (np.array([1., 0, 0]) * math.cos(angle) + up * math.sin(angle))


def knob(lever, share):
    """Lever knob at a share of its travel: 0 neutral, 1 full ahead, negative astern. Forward turns by minus the axis:
    x by default, `axis` for levers that work sideways ('lever': level and across the rod, ahead lifts the knob)."""
    p, k = np.array(lever['pivot'], float), np.array(lever['knob'], float) - np.array(lever['pivot'], float)
    n = lever.get('axis', (1, 0, 0))
    n = -np.cross(k * (1, 0, 1), (0, 1, 0)) if isinstance(n, str) else np.array(n, float)
    n = unit(n)
    a = -lever['travel'] * share
    return p + k * math.cos(a) + np.cross(n, k) * math.sin(a) + n * (n @ k) * (1 - math.cos(a))


def _reach(p, hand, target):
    """Distance from the shoulder to the wrist when the palm lies on the target."""
    s = p.shoulder(hand)
    d = np.asarray(target, float) - s
    return np.linalg.norm(d) - HAND


def check(station, meshes=(), quiet=False):
    """List of problems of the driver's place (crew[0]). See the module text."""
    out, notes = [], []
    crew = station['crew'][0]
    p, eye, w = pose(crew), np.array(station['eye'], float), station.get('wheel')
    gap = np.linalg.norm(p.eye - eye)
    notes.append(f'eye {gap * 1000:.0f} mm from the body')
    if gap > .05:
        out.append(f'the eye {eye.round(3).tolist()} is {gap:.2f} m away from where this body has it {p.eye.round(3).tolist()}')
    longest = UPPER_ARM + FOREARM

    def arm(name, hand, target, comfort=True):
        d = _reach(p, hand, target)
        notes.append(f'{name} {d:.2f}')
        if d > longest * .985:
            out.append(f'{name}: the {hand} arm is {d - longest * .985:.2f} m too short')
        elif comfort and d > EASY - .10:
            out.append(f'{name}: the {hand} arm is nearly straight ({d:.2f} of {longest:.2f} m)')
    if w:
        lock = min(w['turns'], math.pi / 2)     # turns: travel to one side in radians, hands regrip after 90 degrees
        for hand, home in (('R', 0), ('L', math.pi)):
            arm(f'wheel {hand} straight', hand, rim(w, home))
            for turn in (-lock, lock):
                arm(f'wheel {hand} at {math.degrees(turn):.0f}', hand, rim(w, home + turn), False)
    for lever in station.get('levers', ()):
        for share in (-.3, 0, 1):
            arm(f"{lever['name']} at {share}", lever['hand'], knob(lever, share), share == 0)
    knees = []
    for i, foot in enumerate(crew.get('feet', ())):
        h = p.hip_joint(i)
        d = np.linalg.norm(np.array(foot, float) - h)
        notes.append(f'leg {i} {d:.2f}')
        if d > (THIGH + SHANK) * .995:
            out.append(f"{'right' if i else 'left'} leg is {d - (THIGH + SHANK) * .995:.2f} m too short for its foot point")
        knee = two_bone(h, foot, THIGH, SHANK, p.side * (.12 if i else -.12) + [0, 1, -.4])
        knees.append(knee)
        if w:
            a = np.linspace(0, 2 * math.pi, 40)
            near = min(np.linalg.norm(rim(w, t) - knee) for t in a) - KNEE - w.get('tube', .016)
            notes.append(f'knee {i} to wheel {near:.2f}')
            if near < 0:
                out.append(f"{'right' if i else 'left'} knee is {-near:.2f} m inside the wheel")
    helmet = eye + [0, .02, .09]
    if station.get('roof') is not None:
        free = station['roof'] - helmet[1] - HELMET
        notes.append(f'helmet to roof {free:.2f}')
        if free < .03:
            out.append(f'the helmet has only {free:.2f} m under the roof')
    out += _clearance(meshes, [('helmet', helmet, HELMET, .03), *((f'knee {i}', k, KNEE, .0) for i, k in enumerate(knees)),
                               *((f'{h} hand on the wheel', rim(w, a), HANDS, .0) for h, a in (('right', 0), ('left', math.pi)) if w)], notes)
    if not quiet:
        hz.log('station: ' + ', '.join(notes))
        for problem in out:
            hz.warn('station: ' + problem)
    return out


def _clearance(meshes, balls, notes):
    from .view import bvh
    out = []
    for m in meshes:
        name = getattr(m, 'name', 'mesh')
        tree = bvh(m if isinstance(m, Mesh) else Mesh.of(m))
        for what, centre, radius, margin in balls:
            hit = tree.find_nearest(Vector(centre))
            if hit[3] is None:
                continue
            free = hit[3] - radius
            notes.append(f'{what} to {name} {free:.2f}')
            if free < margin:
                out.append(f'{what} is {margin - free:.2f} m too close to {name} at {np.round(hit[0], 2).tolist()}')
    return out


def draw(station, steer=0, throttle=0, colour='#c8542a', name='dummy'):
    """A dummy of capsules in the driver's pose: hands on the rim (turned by `steer` radians) or the first lever."""
    from .core import material
    material('suit_dummy', colour)
    crew, w = station['crew'][0], station.get('wheel')
    p, parts = pose(crew), []

    def limb(a, b, ra, rb):
        a, b = np.asarray(a, float), np.asarray(b, float)
        t = np.linspace(0, 1, 5)[:, None]
        up = (0, 1, 0) if abs(unit(b - a)[1]) < .9 else (0, 0, 1)
        parts.append(skin.sweep(a + (b - a) * t, skin.arc((0, 0), 1, 0, 360, 12), up=up, scale=ra + (rb - ra) * t[:, 0], caps=True,
                                material='suit_dummy'))
    limb(p.hip, p.chest, .13, .16)
    limb(p.head - [0, .08, 0], p.head + [0, .2, 0], .09, .1)
    for i, foot in enumerate(crew.get('feet', ())):
        knee = two_bone(p.hip_joint(i), foot, THIGH, SHANK, p.side * (.12 if i else -.12) + [0, 1, -.4])
        limb(p.hip_joint(i), knee, .085, .06)
        limb(knee, foot, .058, .042)
    levers = station.get('levers') or []
    for hand, home in (('R', 0), ('L', math.pi)):
        on_lever = levers and levers[0]['hand'] == hand and throttle is not None
        target = knob(levers[0], throttle) if on_lever else rim(w, home + steer) if w else None
        if target is None:
            continue
        s = p.shoulder(hand)
        wrist = target + unit(s - target) * HAND
        elbow = two_bone(s, wrist, UPPER_ARM, FOREARM, p.side * (.6 if hand == 'R' else -.6) + [0, -1, .3])
        limb(s, elbow, .055, .045)
        limb(elbow, wrist, .043, .03)
        limb(wrist, target, .035, .03)
    return Mesh.join(parts).object(name)
