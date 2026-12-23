"""Cameras of the cockpit photos of hull 616, solved from points of the measured dossier.

    run.mjs tools/blender/fleet/aquarama/photos.py          writes cameras.json and prints the error of every mark

The photos themselves stay in refs/aquarama (look only). Marks were read by eye in pictures
2000 or 1125 pixels wide, hence the factor 1.2; the measured points come from 23-measured-points.json. Parts that move
(spot lamp, levers) are left out where they disagree.
"""
import json
from pathlib import Path

import numpy as np

import hz
from kf import view

REFS = Path('C:/Claude Scratch/BoatSim/refs/aquarama')
FILES = {'01': '01-helm-sierra-DSC_3307.jpg', '02': '02-helm-sierra-IMG_2974.jpg', '10': '10-cockpit-from-aft-sierra-IMG_2977.jpg',
         '11': '11-cockpit-from-sunpad-sierra-DSC_3268.jpg'}
SIZE = {'01': (2400, 1597), '02': (1350, 2400), '10': (1350, 2400), '11': (2400, 1597)}
MARKS = {
    '01': {'combL': (719, 831), 'tachL': (844, 864), 'tachR': (1055, 934), 'combR': (1191, 999), 'lowR': (1095, 1131), 'lowL': (728, 987),
           'hourL': (1506, 1023), 'hourR': (1651, 1072), 'lamp green': (1148, 877), 'escR': (988, 1088), 'compass base': (1121, 706),
           'mirror port end': (1655, 478), 'mirror stbd end': (1946, 540), 'pole base': (1762, 893), 'hub': (783, 962)},
    '02': {'combL': (318, 785), 'tachL': (427, 772), 'tachR': (603, 764), 'combR': (713, 770), 'lowL': (367, 876), 'lowR': (673, 868),
           'hourL': (921, 715), 'hourR': (1014, 711), 'lamp green': (655, 710), 'compass base': (508, 638),
           'mirror port end': (970, 335), 'pole base': (980, 613), 'mast light top': (848, 318), 'bullet horn ctr': (866, 492),
           'throttle knob 1': (190, 1033), 'throttle knob 2': (218, 1065), 'hub': (518, 830), 'gear P': (260, 895), 'gear S': (775, 870)},
    '10': {'combL': (242, 902), 'tachL': (300, 893), 'tachR': (387, 893), 'combR': (446, 897), 'lowL': (267, 947), 'lowR': (430, 943),
           'hourL': (552, 872), 'hourR': (602, 870), 'hub': (324, 930), 'compass base': (355, 815),
           'mirror port end': (554, 692), 'mirror stbd end': (648, 690), 'pole base': (597, 818), 'mast light top': (592, 612),
           'spot lamp centre': (57, 696), 'throttle knob 1': (163, 1022), 'throttle knob 2': (180, 1040), 'gear P': (205, 957), 'gear S': (458, 952),
           'floor strip1 fwd': (343, 1487), 'floor strip2 fwd': (540, 1485), 'floor strip3 fwd': (650, 1483), 'floor strip4 fwd': (857, 1483),
           'script L': (745, 875), 'script R': (843, 880), 'pass back top inb': (640, 1125)},
    '11': {'combL': (548, 605), 'tachL': (619, 600), 'tachR': (731, 598), 'combR': (806, 606), 'hourL': (937, 578), 'hourR': (998, 577),
           'hub': (665, 617), 'mirror port end': (945, 377), 'mirror stbd end': (1053, 375), 'pole base': (997, 523), 'spot lamp centre': (419, 349),
           'frame top centre': (1001, 318), 'script L': (1178, 585), 'script R': (1297, 596)},
}


def points():
    d = json.loads((REFS / '23-measured-points.json').read_text(encoding='utf8'))
    p = d['points']
    return {**p, 'compass base': (np.add(p['compass base port'], p['compass base stbd']) / 2).tolist(), 'hub': d['wheel']['hub_dome_centre'], 'gear P': d['levers']['gear_port'][1], 'gear S': d['levers']['gear_starboard'][1]}


def _best(X, y, size):
    """All photos were taken from behind the screen, looking forward: start there. A start that runs away is skipped."""
    found = []
    for a in np.radians((130, 150, 180, 200)):
        for e in np.radians((10, 30, 50)):
            try:
                found.append(view.solve(X, y, size, start=(a, e)))
            except OverflowError:
                pass
    return min(found, key=lambda r: r[1].mean())


def solve():
    P, out = points(), {}
    for key, marks in MARKS.items():
        X, y = [P[k] for k in marks], np.array(list(marks.values())) * 1.2
        cam, err = _best(X, y, SIZE[key])
        out[key] = {'R': np.round(cam['R'], 6).tolist(), 'eye': np.round(cam['eye'], 4).tolist(), 'f': round(float(cam['f']), 5), 'c': list(cam['c']),
                    'size': list(SIZE[key]), 'file': FILES[key]}
        eye = out[key]['eye']
        hz.log(f'{key}: eye {eye[0]:.2f} {eye[2]:.2f} {-eye[1]:.2f}, lens {cam["f"]:.3f} widths, mean {err.mean():.1f} px, '
               + ', '.join(f'{k} {e:.0f}' for k, e in sorted(zip(marks, err), key=lambda x: -x[1])[:6]))
    return out


if __name__ == '__main__':
    home = Path(__file__).parent / 'cameras.json'
    cams = {**(json.loads(home.read_text(encoding='utf8')) if home.exists() else {}), **solve()}      # keeps the cameras of others
    rows = ',\n'.join(f' "{k}": {json.dumps(v)}' for k, v in cams.items())
    home.write_text('{\n' + rows + '\n}\n', encoding='utf8', newline='\n')
    hz.result(cameras=len(cams))
