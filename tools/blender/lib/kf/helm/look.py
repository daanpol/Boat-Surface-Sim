"""Pictures of one cockpit: from the driver's eye, from a free point, and from the camera of a reference photo with
that photo above it.

    node tools/blender/run.mjs tools/blender/lib/kf/helm/look.py -- cat --views eye,cat2-042 --samples 32 --tag a

fleet/<boat>/helm.py must have cockpit(name) -> Node, name is 'near' or 'far'.

--views    comma separated: eye, left, right, down, back (from the driver's eye), a photo key that kf.view.photo knows,
           or a free view "x,y,z>x,y,z>fov" (then separate the views with ;)
--set      near or far            --samples  32 is enough to judge shape, 128 for a sheet
--tag      goes in front of the file names, so that rounds stay side by side
--turn     moves the sun, degrees clockwise from above          --exposure  stops
--pages    folder with <page>.png pictures for the live screens
Pictures: C:/Claude Scratch/BoatSim/shots/helm-<boat>/<tag>_<view>.jpg
"""
import argparse
import importlib.util
import sys
from pathlib import Path

import bpy
import numpy as np

import hz
from kf import helm as H
from kf import station, view

SHOTS = Path('C:/Claude Scratch/BoatSim/shots')
PAGES = SHOTS / 'helm-pages'
GLANCE = {'eye': (.10, -.30, -1.), 'left': (-.85, -.35, -.75), 'right': (.95, -.42, -.65), 'down': (.08, -1.0, -.72), 'back': (.25, -.35, 1.)}


def load(boat):
    """The builder of a boat as a module."""
    folder = hz.paths.TOOLS / 'fleet' / boat
    sys.path.insert(0, str(folder))
    spec = importlib.util.spec_from_file_location(f'{boat}_helm', folder / 'helm.py')
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def light_screens(folder):
    """Show pictures on the screen nodes, so that the preview is not a wall of black glass."""
    for o in bpy.data.objects:
        page = o.get('page')
        file = Path(folder) / f'{page}.png'
        if not page or not file.exists():
            continue
        m = bpy.data.materials.new('lit_' + page)
        t = m.node_tree
        b = next(n for n in t.nodes if n.type == 'BSDF_PRINCIPLED')
        x = t.nodes.new('ShaderNodeTexImage')
        x.image = bpy.data.images.load(str(file), check_existing=True)
        b.inputs['Base Color'].default_value = (.002, .002, .003, 1)
        b.inputs['Roughness'].default_value = .06
        b.inputs['Emission Strength'].default_value = 1.
        t.links.new(x.outputs[0], b.inputs['Emission Color'])
        o.data.materials[0] = m


def beside(photo, render):
    """Photo above the render in one file (next to it when both are tall)."""
    a, b = (hz.textures.load(p, 'sRGB')[..., :3] for p in (photo, render))
    a = hz.textures.resample(a, b.shape[1], b.shape[0])
    out = render.with_name(render.stem + '_beside.png')
    hz.textures.save_png(np.concatenate([a, b], 0), out, colorspace='sRGB')
    return out


def picture(boat, name, out, eye, width, **k):
    if name in GLANCE:
        d = np.array(GLANCE[name])
        return H.shot(out, eye, np.array(eye) + d, 75, (width, round(width * 9 / 16)), **k)
    if '>' in name:
        e, l, fov = name.split('>')
        return H.shot(out, [float(v) for v in e.split(',')], [float(v) for v in l.split(',')], float(fov), (width, round(width * 9 / 16)), **k)
    cam = view.photo(boat, name)
    w, h = cam.get('size') or hz.textures.load(view.find_photo(boat, name), 'sRGB').shape[1::-1]
    size = (width, round(width * h / w))
    view.use(cam, size)
    H.shot(out, size=size, **k)
    return beside(view.find_photo(boat, name), out)


def main():
    p = argparse.ArgumentParser()
    p.add_argument('boat')
    p.add_argument('--views', default='eye')
    p.add_argument('--set', default='near', choices=('near', 'far'))
    p.add_argument('--samples', type=int, default=32)
    p.add_argument('--width', type=int, default=1600)
    p.add_argument('--tag', default='a')
    p.add_argument('--turn', type=float, default=200.)
    p.add_argument('--exposure', type=float, default=.35)
    p.add_argument('--pages', default=str(PAGES))
    a = p.parse_args(sys.argv[sys.argv.index('--') + 1:])
    builder = load(a.boat)
    hz.scene.reset()
    with hz.timer('cockpit'), H.detail(1. if a.set == 'near' else .35):
        n = builder.cockpit(a.set)
    hz.log(a.set, n.tris(), 'triangles', n.table())
    H.scene([n])
    light_screens(a.pages)
    eye = station.load(a.boat)['eye']
    for v in a.views.split(';' if '>' in a.views else ','):
        safe = v.replace('>', '_').replace(',', ' ').replace(' ', '')
        hz.log(picture(a.boat, v, SHOTS / f'helm-{a.boat}' / f'{a.tag}_{safe}.jpg', eye, a.width, samples=a.samples, exposure=a.exposure, light=dict(turn=a.turn)))


if __name__ == '__main__':
    main()
