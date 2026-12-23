"""The heroes of Lake Como on their surveyed footprints -> assets/structures/como_villas.bin

    node tools/blender/run.mjs tools/blender/structures/como_villas.py                       builds, packs, writes the placements
    node tools/blender/run.mjs tools/blender/structures/como_villas.py -- look bellagio      pictures (LOOKS in the modules)
    node tools/blender/run.mjs tools/blender/structures/como_villas.py -- place              placements only

Footprints, floor levels and eaves come from the official survey (como_survey.py), window axes, storeys and colours from
photos: design/log/structures-como.md says which. One module per shore: como_varenna, como_bellagio, como_tremezzina.
"""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import como_bellagio  # noqa: E402,F401
import como_tremezzina  # noqa: E402,F401
import como_varenna  # noqa: E402,F401
from como_land import LAND, LOOKS, export, look, place_all  # noqa: E402

if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if args[:1] == ['look']:
        for a in args[1:] or LOOKS:
            name, _, n = a.partition(':')
            look(name, int(n or 0))
    elif args[:1] == ['place']:
        place_all()
    else:
        parts = [v.build() for v in LAND.values()]
        for p in parts:
            print(f'{p.name:26} {p.tris():6} {p.levels[1].tris():6} {p.levels[2].tris():5}')
        export('como_villas', parts, max_kb=900)
        place_all()
