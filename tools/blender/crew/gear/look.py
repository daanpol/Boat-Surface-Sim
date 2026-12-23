"""Pictures of gear on the figure.

    node tools/blender/run.mjs --quiet tools/blender/crew/gear/look.py -- head.full_face head.goggles --views 35,-60,90
"""
import importlib
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent), str(HERE.parent / 'gear')]

import bpy  # noqa: E402

import figure  # noqa: E402
import hz  # noqa: E402
import paint  # noqa: E402

OUT = Path('C:/Claude Scratch/BoatSim/shots/crew/gear')


def show_paint(obj, module, name):
    """Put the painted picture on the shell for the preview."""
    painter = getattr(module, 'paint_' + name, None)
    shells = [i for i, m in enumerate(obj.data.materials) if m and m.name.startswith('paint')]
    if not painter or not shells:
        return
    canvas = paint.Canvas(paint.texels(obj, 1024), colour='#ffffff', rough=.25)
    painter(canvas)
    rgba, _, _ = canvas.pictures()
    image = hz.textures.to_image(rgba[..., :3], 'paint_' + name, 'sRGB')
    old = obj.data.materials[shells[0]]
    obj.data.materials[shells[0]] = hz.materials.pbr(old.name + '_show', base_color=image, metallic=0, roughness=.22,
                                                     clearcoat=1.0, clearcoat_roughness=.03)


def main():
    p = hz.parser('gear preview')
    p.add_argument('builders', nargs='+')
    p.add_argument('--views', default='35,-60,120')
    p.add_argument('--elevation', type=float, default=6)
    p.add_argument('--size', default='900x900')
    p.add_argument('--bare', action='store_true', help='without the body')
    p.add_argument('--engine', default='EEVEE')
    a = p.parse()
    hz.scene.reset()
    fig = figure.load()
    skin = figure.surface(fig.body, 2)
    hz.materials.assign(skin, hz.materials.pbr('skin_show', '#c08a68', 0, .5))
    skin.data.materials.clear()
    skin.data.materials.append(bpy.data.materials['skin_show'])
    skin.data.shade_smooth()
    objs = []
    for spec in a.builders:
        file, name = spec.split('.')
        module = importlib.import_module(file)
        parts = [o for o in getattr(module, name)(fig) if not o.name.endswith('_hi')]
        for o in parts:
            show_paint(o, module, name)
        hz.log(f'{spec}: {sum(hz.mesh.stats(o)["tris"] for o in parts)} triangles in {[o.name for o in parts]}')
        objs += parts
    lo, hi = hz.scene.bounds(objs)
    if not a.bare:
        # Only the piece of body around the gear, so that the camera stays close.
        import bmesh
        bm = hz.mesh.bm_of(skin)
        far = [v for v in bm.verts if not all(lo[k] - .06 < v.co[k] < hi[k] + .06 for k in range(3))]
        bmesh.ops.delete(bm, geom=far, context='VERTS')
        hz.mesh.write(bm, skin)
        objs.append(skin)
    w, h = map(int, a.size.split('x'))
    for v in a.views.split(','):
        hz.render.render_preview(OUT / f'{"-".join(b.split(".")[1] for b in a.builders)}{v}.png', objs, engine=a.engine,
                                 view=(float(v), a.elevation), resolution=(w, h), samples=32)


main()
