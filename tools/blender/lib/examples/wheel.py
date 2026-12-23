"""Worked example: high-detail 19" sports-car wheel -> GLB + Blender previews.

    node tools/blender/run.mjs tools/blender/lib/examples/wheel.py
    node tools/blender/run.mjs tools/blender/lib/examples/wheel.py -- --out assets/models/generated/test/wheel.glb --fast

Outputs (defaults):
    HZ/assets/models/generated/test/wheel.glb               the asset (LOD0 + _LOD1.._LOD3 siblings)
    HZ/assets/models/generated/test/wheel_preview.png       Cycles (OptiX) studio render, 3/4 outer view
    HZ/assets/models/generated/test/wheel_preview_eevee.png EEVEE render of the same scene
    <HZ_TMP>/wheel/wheel_glb_roundtrip.png                  the exported GLB re-imported and rendered
"""
from pathlib import Path

import hz
from hz import export, paths, render, scene, validate
from hz.parts import wheel

ap = hz.parser('build the example wheel')
ap.add_argument('--out', default=str(paths.generated('test', 'wheel.glb')))
ap.add_argument('--fast', action='store_true', help='EEVEE only, lower bake samples, half-size textures')
ap.add_argument('--caliper', default='#c3141b')
ap.add_argument('--rim', default='#3b3f45')
ap.add_argument('--meshopt', action='store_true', help='EXT_meshopt_compression (needs MeshoptDecoder in the loader)')
ap.add_argument('--no-preview', action='store_true')
args = ap.parse()
out = Path(args.out)
if not out.is_absolute():
    out = paths.ROOT / out

scene.reset()
spec = wheel.WheelSpec(caliper_color=args.caliper, rim_color=args.rim)
if args.fast:
    spec.tex_scale = 0.5
    spec.bake_samples = 64
w = wheel.build(spec, tex_dir=paths.TMP / 'wheel' / 'tex')

objs = [w['root']] + scene.descendants(w['root'])
problems = validate.check(objs, size=((0.24, 0.6, 0.6), (0.30, 0.7, 0.7)))
info = export.export_glb(out, [w['root']], meshopt=args.meshopt)
glb_problems = export.check(info)

previews = {}
if not args.no_preview:
    stem = out.stem
    render.render_preview(out.with_name(f'{stem}_preview_eevee.png'), view='wheel', engine='EEVEE',
                          resolution=(1600, 1200))
    previews['eevee'] = out.with_name(f'{stem}_preview_eevee.png')
    if not args.fast:
        render.render_preview(out.with_name(f'{stem}_preview.png'), view='wheel', engine='CYCLES',
                              resolution=(1600, 1200), samples=256)
        previews['cycles'] = out.with_name(f'{stem}_preview.png')
    if not args.meshopt:  # Blender's importer cannot read meshopt-compressed files
        roundtrip = paths.tmp('wheel', f'{stem}_glb_roundtrip.png')
        render.preview_glb(out, roundtrip, view='wheel', engine='EEVEE', resolution=(1200, 900))
        previews['glb_roundtrip'] = roundtrip

hz.result(glb=out, mb=round(info['bytes'] / 1e6, 2), tris=info['tris'], extensions=info['extensionsUsed'],
          materials=[m['name'] for m in info['materials']], problems=problems + glb_problems, previews=previews,
          lods=w['lods'], radius=w['dims']['radius'])
