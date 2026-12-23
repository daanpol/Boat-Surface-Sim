"""Render a GLB / glTF / .blend to PNG in the hz studio (quick visual QA).

    node tools/blender/run.mjs preview -- --in assets/models/generated/test/wheel.glb --out shot.png
        [--engine eevee|cycles] [--view 3q|front|side|rear3q|rear|top|wheel|az,el] [--size 1600x1000]
        [--samples N] [--sheet]  (--sheet renders a 2x2 contact sheet: 3q, side, rear3q, top)
        [--lod N] (show the _LOD<N> meshes instead of LOD0) [--transparent]

Paths may be absolute or relative to HZ. Default output: <HZ_TMP>/previews/<name>_<view>.png
"""
from pathlib import Path

import bpy

import hz
from hz import paths, render, scene

ap = hz.parser('render a model preview')
ap.add_argument('--in', dest='src', required=True)
ap.add_argument('--out')
ap.add_argument('--engine', default='eevee')
ap.add_argument('--view', default='3q')
ap.add_argument('--size', default='1600x1000')
ap.add_argument('--samples', type=int)
ap.add_argument('--sheet', action='store_true')
ap.add_argument('--lod', type=int, default=0)
ap.add_argument('--transparent', action='store_true')
a = ap.parse()

src = Path(a.src)
if not src.is_absolute():
    src = paths.ROOT / src
if not src.exists():
    hz.fail(f'not found: {src}')
view = tuple(float(v) for v in a.view.split(',')) if ',' in a.view else a.view
w, h = (int(v) for v in a.size.lower().split('x'))
out = Path(a.out) if a.out else paths.tmp('previews', f'{src.stem}_{a.view.replace(",", "_")}.png')
if not out.is_absolute():
    out = paths.ROOT / out

scene.reset()
if src.suffix.lower() == '.blend':
    bpy.ops.wm.open_mainfile(filepath=str(src))
    objs = [o for o in bpy.context.scene.objects if o.type == 'MESH' and not o.hide_render]
else:
    objs = [o for o in render.import_glb(src) if o.type == 'MESH']
suffix = f'_LOD{a.lod}' if a.lod else None
if suffix:
    chosen = [o for o in objs if o.name.endswith(suffix)]
    names = {o.name[:-len(suffix)] for o in chosen}
    chosen += [o for o in objs if '_LOD' not in o.name and o.name not in names and o.get('lod_max_distance') is None]
else:
    chosen = [o for o in objs if '_LOD' not in o.name]
kw = dict(engine=a.engine.upper(), resolution=(w, h), samples=a.samples, transparent=a.transparent)
if a.sheet:
    render.render_sheet(out, chosen, **kw)
else:
    render.render_preview(out, chosen, view=view, **kw)
hz.result(preview=out, objects=len(chosen))
