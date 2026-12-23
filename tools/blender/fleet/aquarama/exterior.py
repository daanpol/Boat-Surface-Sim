"""Builds assets/fleet/aquarama.glb: the outside of the Riva Aquarama Special, hull 616.

    nice -n ... node tools/blender/run.mjs tools/blender/fleet/aquarama/exterior.py -- [--shots zebra_side,riva-226] [--export]

shape.py holds the lines, hull.py makes the skin.
"""
import sys

import hz
import kf

sys.path.insert(0, str(hz.paths.TOOLS / 'fleet' / 'aquarama'))
import hull  # noqa: E402
import measure  # noqa: E402,F401  photos with EXIF data live in refs/


def materials():
    kf.material(hull.WOOD, hull.COLOURS[hull.WOOD], .3)
    kf.material(hull.DECK, hull.COLOURS[hull.DECK], .3)
    kf.material(hull.PAINT, hull.COLOURS[hull.PAINT], .2)
    kf.material(hull.CREAM, hull.COLOURS[hull.CREAM], .7)


def main():
    a = hz.parser('Riva Aquarama exterior')
    a.add_argument('--shots', default='')
    a.add_argument('--engine', default='CYCLES')
    a.add_argument('--export', action='store_true')
    args = a.parse()
    hz.scene.reset()
    materials()
    with hz.timer('meshes'):
        meshes = hull.skin_parts()
    top = kf.pack.root('aquarama', id='aquarama', length=8.78, beam=2.62)
    whole = kf.core.Mesh.join(list(meshes.values()))
    kf.bake.occlusion([], [whole])
    objs = [whole.object('hull', parent=top)]
    hz.log({n: m.triangles for n, m in meshes.items()}, 'total', sum(m.triangles for m in meshes.values()))
    if args.export:
        kf.pack.export([top, *objs], 'assets/fleet/aquarama.glb', max_kb=1600, max_tris=60000)
    out = hz.paths.tmp('aquarama')
    for v in filter(None, args.shots.split(',')):
        if v.startswith('zebra'):
            kf.view.zebra(out / f'{v}.png', objs, v[6:] or 'bow_quarter')
        elif v.split('_')[0] in ('riva-226', 'riva-096', 'riva-128', 'riva-116', 'riva-188', 'DSC', 'IMG') or v.startswith(('riva', 'DSC', 'IMG')):
            kf.view.compare(out / f'{v}.png', kf.view.find_photo('aquarama', v), kf.view.photo('aquarama', v), objs)
        else:
            kf.view.shot(out / f'{v}.png', objs, v)
    hz.log('pictures in', out)


main()
