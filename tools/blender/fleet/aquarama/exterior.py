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
    kf.material(hull.WOOD, '#8a3312', .3, 0, clearcoat=1.0)
    kf.material(hull.DECK, '#8c451c', .3, 0, clearcoat=1.0)
    kf.material(hull.PAINT, '#efede6', .2)
    kf.material(hull.CREAM, '#d9d4c6', .7)


def main():
    a = hz.parser('Riva Aquarama exterior')
    a.add_argument('--shots', default='')
    a.add_argument('--engine', default='CYCLES')
    args = a.parse()
    hz.scene.reset()
    materials()
    with hz.timer('meshes'):
        meshes = hull.skin_parts()
    objs = [m.object(n) for n, m in meshes.items()]
    hz.log({n: m.triangles for n, m in meshes.items()}, 'total', sum(m.triangles for m in meshes.values()))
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
