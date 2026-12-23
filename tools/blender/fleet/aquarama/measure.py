"""Cameras and true points of hull 616 from twelve photos, see kf.photos. Writes cameras.json (a union with the helm's keys).

    run.mjs tools/blender/fleet/aquarama/measure.py
"""
import json
from pathlib import Path

import hz
from kf import photos, view

HERE = Path(__file__).parent
MORE = Path('C:/Claude Scratch/BoatSim/refs/aquarama')
_first = view.find_photo


def find_photo(boat, key):
    """The set with EXIF data lies in refs/, not in the KEEL35 folder."""
    return next(MORE.rglob(key + '.*'), None) or _first(boat, key)


view.find_photo = find_photo

if __name__ == '__main__':
    path = HERE / 'cameras.json'
    before = json.loads(path.read_text(encoding='utf8')) if path.exists() else {}
    cameras, points, error = photos.calibrate('aquarama', prior=(3 / .015) ** 2)      # start = the measured dossier
    start = json.loads((HERE / 'marks.json').read_text(encoding='utf8'))['start']
    for n, p in points.items():
        hz.log(f'moved {n:11}', [round((a - b) * 1000) for a, b in zip(p, start[n])], 'mm')
    known = {**{k: v for k, v in before.items() if isinstance(v, dict) and 'R' in v and k not in cameras}, **cameras}
    rows = [' "note": "Written by measure.py from marks.json (kf.photos.calibrate). R: right, up, back in Blender axes. eye: Blender metres. f, c: photo widths."',
            *(f' {json.dumps(k)}: {json.dumps(v)}' for k, v in known.items()), ' "points": ' + json.dumps(points)]
    path.write_text('{\n' + ',\n'.join(rows) + '\n}\n', encoding='utf8', newline='\n')
