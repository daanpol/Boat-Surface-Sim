"""Writes src/crew/skeleton.js: the 55 joints of the figure and the few sizes of the hand the grip solver needs.

    node tools/blender/run.mjs tools/blender/crew/skeleton.py

Everything is in simulator axes: +X starboard, +Y up, +Z aft, metres, origin between the soles, facing the bow.
"""
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import numpy as np  # noqa: E402
from mathutils import Matrix  # noqa: E402

import figure  # noqa: E402
import hz  # noqa: E402

TO_HULL = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float)
OUT = HERE.parents[2] / 'src' / 'crew' / 'skeleton.js'


def quaternion(m):
    """(x, y, z, w) of a rotation matrix."""
    w, x, y, z = Matrix(m.tolist()).to_quaternion()
    return x, y, z, w


def finger_radius(co, member, joint):
    """Distance from the bone to the pad of the finger, over the middle half of the segment."""
    f = figure.frame(joint)
    local = (co[member] - f[:3, 3]) @ f[:3, :3]
    length = np.linalg.norm(joint.tail - joint.head)
    middle = (local[:, 1] > .25 * length) & (local[:, 1] < .8 * length) & (local[:, 2] > 0)
    pad = local[middle]
    pad = pad[np.abs(pad[:, 0]) < .35 * np.abs(local[:, 0]).max()]
    return float(np.linalg.norm(pad[:, [0, 2]], axis=1).mean())


def palm_depth(co, member, hand, at):
    """Distance from the wrist-knuckle axis to the skin of the palm, `at` metres from the wrist."""
    f = figure.frame(hand)
    local = (co[member] - f[:3, 3]) @ f[:3, :3]
    near = (np.abs(local[:, 1] - at) < .010) & (np.abs(local[:, 0]) < .026) & (local[:, 2] > 0)
    return float(local[near, 2].mean())


def main():
    hz.scene.reset()
    fig = figure.load()
    fine = figure.surface(fig.body, 2)
    co, sets = figure.coordinates(fine.data), figure.face_sets(fine.data)
    vertex_set = np.zeros(len(co), int)
    for p in fine.data.polygons:
        vertex_set[list(p.vertices)] = sets[p.index]
    rows = []
    for name in figure.ORDER:
        j = fig.joints[name]
        m = TO_HULL @ figure.frame(j)[:3, :3]
        rows.append((name, [*(TO_HULL @ j.head), *quaternion(m), np.linalg.norm(j.tail - j.head)]))
    right = figure.SETS['R']
    radius = {f: [finger_radius(co, np.isin(vertex_set, right[f][k:k + 1] if k < 2 else right[f][2:]), fig.joints[f'{f}{k + 1}_R'])
                  for k in range(3)] for f in figure.FINGERS}
    member = np.isin(vertex_set, [right['palm'], *[right[f][0] for f in figure.FINGERS[1:]]])
    palm = [[a, palm_depth(co, member, fig.joints['hand_R'], a)] for a in (.05, .06, .07, .08, .09)]
    eye = TO_HULL @ np.mean([figure.coordinates(o.data).mean(0) for o in (fig.eye_r, fig.eye_l)], 0)
    num = lambda v: '[' + ','.join(f'{x:.5f}'.rstrip('0').rstrip('.').replace('-0.', '-.').replace('0.', '.', 1) if abs(x) < 1
                                   else f'{x:.5f}'.rstrip('0').rstrip('.') for x in v) + ']'
    lines = ['// Written by tools/blender/crew/skeleton.py from the CC0 body mesh. Do not edit by hand.',
             '// One row per joint: head position, rotation (x, y, z, w), length to the next joint.',
             '// Simulator axes in metres, facing the bow, origin between the soles. The local',
             '// +Y axis runs along the bone. A positive turn about local +X bends the joint.',
             'export const rest={']
    lines += [f"  {name}:{num(row)}," for name, row in rows]
    lines[-1] = lines[-1].rstrip(',')
    lines += ['};', '// A joint follows its parent: [child, parent].', 'export const parents={'
              + ','.join(f"{k}:{chr(39) + v + chr(39) if v else 'null'}" for k, v in figure.PARENT.items()) + '};',
              '// Midpoint between the eyes in the same frame.', f'export const eyePoint={num(eye)};',
              '// Bone to finger pad for the three bones of each finger, and [distance from',
              '// the wrist, depth of the palm] below the axis of the hand.',
              'export const fingerRadius={' + ','.join(f'{k}:{num(v)}' for k, v in radius.items()) + '};',
              'export const palmDepth=[' + ','.join(num(v) for v in palm) + '];', '']
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text('\n'.join(lines), encoding='utf-8', newline='\n')
    hz.result(file=str(OUT), joints=len(rows), radius=radius, palm=palm)


main()
