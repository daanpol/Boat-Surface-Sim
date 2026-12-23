"""Exercise the hz library end to end (geometry, loft + panel gaps, hard-surface, booleans, UVs, materials,
procedural textures, bakes, LODs, export, inspection, EEVEE + Cycles previews).

    node tools/blender/run.mjs selftest [-- --out <dir>] [--fast]

Writes selftest.glb and preview PNGs into <HZ_TMP>/selftest (or --out) and prints HZ_RESULT with the checks.
"""
import math
from pathlib import Path

import numpy as np

import hz
from hz import bake, export, hardsurface, loft, lod, materials, mesh, paths, render, scene, shape2d, textures, uv, validate

ap = hz.parser('hz selftest')
ap.add_argument('--out', default=str(paths.TMP / 'selftest'))
ap.add_argument('--fast', action='store_true', help='skip Cycles render')
args = ap.parse()
out = Path(args.out)
out.mkdir(parents=True, exist_ok=True)

scene.reset()
checks = {}

# --- 1. loft: a small car-like body (right half, mirrored), shoulder crease, panel gaps -------------------
stations = []
for y, hw, hh, zc, th in ((2.0, 0.70, 0.30, 0.55, 0.05), (1.4, 0.86, 0.36, 0.60, 0.10), (0.4, 0.90, 0.55, 0.72, 0.30),
                          (-0.6, 0.90, 0.58, 0.74, 0.32), (-1.5, 0.88, 0.42, 0.66, 0.15), (-2.1, 0.75, 0.30, 0.62, 0.05)):
    stations.append(loft.half_superellipse(y, zc, hw, hh, exponent=3.0, n=9, tumblehome=th))
lf = loft.loft(stations, name='body', samples_u=6, samples_v=8, sharp_u=[5], mirror_x=True)
scene.apply_modifiers(lf.obj)          # mirror applied -> grooves on the final mesh
body = lf.obj
paint = materials.car_paint('paint_body', '#c01818')
materials.assign(body, paint)
n_groove = hardsurface.cut_groove(body, [(0.92, 0.55, 0.25), (0.92, 0.50, 0.95)], direction=(1, 0, 0),
                                  width=0.006, depth=0.008, side='+')
n_groove += hardsurface.cut_groove(body, [(0.92, -0.70, 0.25), (0.92, -0.62, 0.95)], direction=(1, 0, 0),
                                   width=0.006, depth=0.008, side='+')
checks['groove_faces'] = n_groove
mesh.smooth(body, angle=50)
hardsurface.weighted_normal(body)

# --- 2. revolve + hard surface + boolean ------------------------------------------------------------------
hub = mesh.revolve([(0.0, 0.0), (0.0, 0.12), (0.04, 0.12), (0.05, 0.10), (0.05, 0.0)], 96, axis='X', name='hub',
                   closed=False)
cutters = []
for k in range(5):
    a = 2 * math.pi * k / 5
    c = mesh.cylinder(0.012, 0.2, 24, axis='X', center=(0.03, 0.075 * math.cos(a), 0.075 * math.sin(a)),
                      name=f'bolt_hole_{k}')
    cutters.append(c)
hardsurface.boolean_many(hub, cutters, solver='EXACT')
hardsurface.hard_surface(hub, width=0.002, segments=3)
hub.location = (0.95, 1.3, 0.33)
alu = materials.aluminium('hub_alloy')
materials.assign(hub, alu)

# --- 3. sweep + array along curve ---------------------------------------------------------------------
path = shape2d.catmull_rom([(-3, -3, 0), (0, -4, 0.5), (3, -3, 1.0), (4, 0, 1.5)], samples=16)
rail = mesh.sweep([(-0.05, 0.0), (-0.05, 0.25), (0.05, 0.25), (0.05, 0.0)], path, name='kerb', sharp=[1, 2])
post = mesh.box((0.06, 0.06, 0.6), center=(0, 0, 0.3), name='post')
curve = hardsurface.curve_from_points([(-3, -3.5, 0), (0, -4.5, 0), (3, -3.5, 0)], name='fence_curve', kind='NURBS')
hardsurface.array_along_curve(post, curve, fit='FIT_CURVE', spacing=6.0, merge=False)
scene.apply_modifiers(post)
concrete = materials.pbr('kerb_concrete', '#9a968e', 0.0, 0.8)
materials.assign(rail, concrete)
materials.assign(post, concrete)
scene.delete(curve)

# --- 4. procedural texture + UV + bakes ---------------------------------------------------------------
h = textures.fbm(512, 512, scale=6, octaves=5, seed=3) * 0.002
nrm = textures.height_to_normal(h, texel_m=(1 / 512, 1 / 512))
textures.save_png(nrm, out / 'noise_normal.png')
rough = textures.pack_orm(1.0, textures.remap(textures.fbm(512, 512, 4, 4, seed=9), 0.6, 0.9), 0.0)
textures.save_png(rough, out / 'noise_orm.png')
uv.box_project(rail, tile=1.0)
mat_tex = materials.pbr('kerb_textured', '#d8d4cc', 0.0, 1.0, normal=str(out / 'noise_normal.png'),
                        orm=str(out / 'noise_orm.png'), uv_scale=(0.5, 0.5))
rail.data.materials[0] = mat_tex
checks['texel_density_rail'] = round(uv.texel_density(rail, 512), 1)

uv.smart_project(hub, angle=60)
uv.atlas(hub)
ao = bake.bake_ao(hub, out / 'hub_ao.png', size=512, distance=0.05, samples=64)
curv = bake.bake_curvature(hub, out / 'hub_curvature.png', size=512)
hi = mesh.text_mesh('HZ', size=0.05, depth=0.0015, bevel=0.0008, name='hub_logo_hi')
hi.rotation_euler = (math.radians(90), 0, math.radians(90))
hi.location = (0.95 + 0.05, 1.3, 0.33)
scene.apply_transform(hi, location=True)
hub_low = scene.duplicate(hub, 'hub_low')
scene.apply_modifiers(hub_low)
nb = bake.bake_normal(hub_low, [hi], out / 'hub_normal.png', size=512, extrusion=0.004, max_ray=0.01)
scene.delete([hi, hub_low])
checks['bakes'] = [p.name for p in out.glob('hub_*.png')]

# --- 5. solidify panel, glass, emissive lamp, alpha-masked foliage card -----------------------------------
panel = mesh.grid(0.8, 0.5, 8, 5, center=(-1.2, 1.0, 0.6), name='panel')
panel.rotation_euler = (math.radians(70), 0, 0)
scene.apply_transform(panel)
hardsurface.solidify(panel, thickness=0.004, offset=-1.0, apply=True)
materials.assign(panel, materials.carbon_fibre('panel_carbon'))
glass = mesh.revolve([(0.0, 0.0), (0.0, 0.10), (0.02, 0.11), (0.06, 0.10), (0.07, 0.0)], 64, axis='Z', name='lamp_glass',
                     closed=False, center=(-1.2, -0.3, 0.2))
materials.assign(glass, materials.glass('headlight_glass', '#f4f7ff', roughness=0.02, ior=1.52))
bulb = mesh.cylinder(0.035, 0.03, 32, axis='Z', center=(-1.2, -0.3, 0.215), name='lamp_bulb')
materials.assign(bulb, materials.emissive('light_brake', '#ff1a0a', strength=12.0))
mask = textures.smoothstep(0.45, 0.55, textures.fbm(256, 256, scale=5, octaves=3, seed=21))
textures.save_png(np.stack([mask * 0.3, mask * 0.6, mask * 0.2, mask], axis=2), out / 'leaf_card.png', colorspace='sRGB')
card = mesh.grid(0.6, 0.6, 1, 1, center=(-2.0, 0.2, 0.3), name='foliage_card')
card.rotation_euler = (math.radians(90), 0, 0)
scene.apply_transform(card)
materials.assign(card, materials.pbr('leaf_card', base_color=str(out / 'leaf_card.png'), roughness=0.6,
                                     alpha_mode='MASK', alpha_cutoff=0.5, double_sided=True))
extra = [panel, glass, bulb, card]

# --- 6. LODs, validate, export --------------------------------------------------------------------------
lods = lod.make_lods(hub, ratios=(0.4, 0.1))
checks['lods'] = [o.name for o in lods]
problems = validate.check([body, hub, rail, post] + lods[1:] + extra)
checks['validate_problems'] = problems
info = export.export_glb(out / 'selftest.glb')
checks['glb_tris'] = info['tris']
checks['glb_ext'] = info['extensionsUsed']
checks['glb_problems'] = export.check(info)

needed = {'KHR_materials_clearcoat', 'KHR_materials_transmission', 'KHR_materials_ior',
          'KHR_materials_emissive_strength', 'KHR_texture_transform'}
checks['missing_extensions'] = sorted(needed - set(info['extensionsUsed']))
checks['alpha_modes'] = {m['name']: m['alphaMode'] for m in info['materials'] if m['alphaMode'] != 'OPAQUE'}

# --- 7. previews ------------------------------------------------------------------------------------------
shown = [body, hub, rail, post] + extra
render.render_preview(out / 'selftest_eevee.png', shown, engine='EEVEE', view='3q', resolution=(960, 600))
if not args.fast:
    render.render_preview(out / 'selftest_cycles.png', shown, engine='CYCLES', view='3q', resolution=(960, 600),
                          samples=64)
render.preview_glb(out / 'selftest.glb', out / 'selftest_glb_roundtrip.png', engine='EEVEE', resolution=(960, 600))
hz.result(ok=not problems and not checks['glb_problems'] and not checks['missing_extensions'], out=out, **checks)
