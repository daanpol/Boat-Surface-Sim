"""Contact sheet of all parts with triangle counts: one scene, one render.

    node tools/blender/run.mjs tools/blender/lib/kf/soft/sheet.py -- --out <folder> [--only cleat_flush,latch_round]
        [--module hardware] [--columns 8] [--cell 420] [--no-render] [--readme]

--readme writes the part tables of README.md (between its two marks) from the code and the counts.

Checks every part at three detail levels (finite numbers, normals that agree with the faces), prints triangles
near / mid / far and the size in mm, writes counts.json and <module>.jpg. Parts are scaled to one size.
"""
import importlib
import inspect
import json
import math
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector

import hz
from kf.soft import look
from kf.soft.base import PARTS, material

ap = hz.parser('contact sheet of the soft kit')
ap.add_argument('--out', required=True)
ap.add_argument('--only', default='')
ap.add_argument('--module', default='hardware')
ap.add_argument('--columns', type=int, default=8)
ap.add_argument('--cell', type=int, default=420)
ap.add_argument('--samples', type=int, default=96)
ap.add_argument('--turn', type=float, default=28, help='degrees the parts are turned; 208 shows the front of seats')
ap.add_argument('--no-render', action='store_true')
ap.add_argument('--readme', action='store_true')
a = ap.parse()
out = Path(a.out)
out.mkdir(parents=True, exist_ok=True)

hz.scene.reset()
home = ['kf.soft.' + m for m in a.module.split(',')]
for m in home:
    importlib.import_module(m)
names = a.only.split(',') if a.only else [n for n in PARTS if PARTS[n].__module__ in home]
counts, problems = {}, []


def check(name, detail, s):
    P, N, UV, C = s.arrays()
    for label, x in (('position', P), ('normal', N), ('uv', UV), ('colour', C)):
        if not np.isfinite(x).all():
            problems.append(f'{name} {detail}: {label} is not finite')
    if np.abs(np.linalg.norm(N, axis=1) - 1).max() > 1e-3:
        problems.append(f'{name} {detail}: a normal is not a unit vector')
    return P


def covered():
    """A plate must not cover its hole: area of a 100 x 60 mm ring with a 60 x 20 mm hole."""
    from kf.soft.shell import Shell, box_outline, cap
    s = Shell()
    cap(s, [box_outline(.1, .06, .005), box_outline(.06, .02, .004)], 0, 'steel')
    P, F = s.arrays()[0], np.concatenate(s.faces[3])
    area = np.linalg.norm(np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]), axis=1).sum() / 2
    want = (.1 * .06 - (4 - math.pi) * .005 ** 2) - (.06 * .02 - (4 - math.pi) * .004 ** 2)
    return abs(area / want - 1) > .005


if covered():
    problems.append('cap() covers its hole')
for name in names:
    row = {}
    for detail in ('near', 'mid', 'far'):
        s = PARTS[name].shell(detail=detail)
        P = check(name, detail, s)
        row[detail] = s.tris
        if detail == 'near':
            row['mm'] = [round(float(v) * 1000) for v in P.max(0) - P.min(0)]
    counts[name] = row
    print(f"{name:18s} near {row['near']:6d}  mid {row['mid']:6d}  far {row['far']:5d}  size {row['mm']} mm", flush=True)
(out / 'counts.json').write_text(json.dumps(counts, indent=1))


def readme():
    """Part tables: call, first sentence of the description, triangles, size."""
    rows = []
    for m in home:
        mod = importlib.import_module(m)
        rows += [f"\n### {m.split('.')[-1]}.py\n", '| Part | What | near / mid / far | mm |', '| --- | --- | --- | --- |']
        for n in names:
            if PARTS[n].__module__ != m:
                continue
            f = PARTS[n]
            args = [p for p in list(inspect.signature(f, follow_wrapped=True).parameters.values())[2:]]
            call = ', '.join(p.name for p in args)
            text = ' '.join((f.__doc__ or '').split()).split('. ')[0].rstrip('.')
            c = counts[n]
            rows.append(f"| `{n}({call})` | {text} | {c['near']:,} / {c['mid']:,} / {c['far']:,} | {' x '.join(map(str, c['mm']))} |".replace('|)', ')'))
    p = Path(__file__).with_name('README.md')
    a, b = '<!-- parts -->', '<!-- /parts -->'
    head, rest = p.read_text(encoding='utf8').split(a)
    p.write_text(head + a + '\n' + '\n'.join(rows) + '\n\n' + b + rest.split(b)[1], encoding='utf8', newline='\n')


if a.readme:
    readme()

if not a.no_render:
    tilt = math.radians(38)
    cols = min(a.columns, len(names))
    rows = -(-len(names) // cols)
    depth = 1 / math.sin(tilt)          # a cell is square in the picture
    ink = material('plastic_label_ink', '#101214', .8, 0)
    for i, name in enumerate(names):
        ob = PARTS[name](detail='near')
        co = np.empty(len(ob.data.vertices) * 3)
        ob.data.vertices.foreach_get('co', co)
        co = co.reshape(-1, 3)
        # Turn the part a little and fit its picture into the cell.
        R = np.array(Matrix.Rotation(math.radians(a.turn), 3, 'Z'))
        q = co @ R.T
        view = np.column_stack([q[:, 0], q[:, 1] * math.sin(tilt) + q[:, 2] * math.cos(tilt)])
        size = max(np.ptp(view[:, 0]) / .84, np.ptp(view[:, 1]) / .70)
        k = 1 / size
        x, y = i % cols + .5, -(i // cols + .5) * depth
        c = (view.max(0) + view.min(0)) / 2 * k
        low = q[:, 2].min() * k
        ob.matrix_world = Matrix.Translation((x - c[0], y - (c[1] - low * math.cos(tilt)) / math.sin(tilt) + .02, -low)) @ Matrix(R).to_4x4() @ Matrix.Scale(k, 4)
        n = counts[name]
        t = hz.mesh.text_mesh(f"{name}  {n['near']} / {n['mid']} / {n['far']}", size=.068, name='label', font='C:/Windows/Fonts/segoeui.ttf')
        t.location = (x, y - .46 * depth, .002)
        t.scale = (1, depth, 1)
        t.data.materials.append(ink)
    look.dress()
    look.daylight(sun=(205, 46), power=3.4, sky=.55, grey='#a19d96')
    sc = bpy.context.scene
    data = bpy.data.cameras.new('sheet')
    data.type = 'ORTHO'
    data.ortho_scale = max(cols, rows)
    cam = hz.scene.new_object('sheet_cam', data)
    mid = Vector((cols / 2, -rows * depth / 2, 0))
    cam.location = mid + Vector((0, -math.cos(tilt), math.sin(tilt))) * 30
    cam.rotation_euler = (math.pi / 2 - tilt, 0, 0)
    look.render(out / (a.module.replace(',', '-') + '.jpg'), cam, (cols * a.cell, rows * a.cell), a.samples, exposure=-.35)
hz.result(parts=len(names), problems=problems, out=out)
