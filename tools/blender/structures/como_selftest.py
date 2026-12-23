"""Checks of como_arch: walls keep their area, roofs close over any outline, nothing faces inwards.

    node tools/blender/run.mjs tools/blender/structures/como_selftest.py
"""
import pathlib
import sys

import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from como_arch import *  # noqa: E402,F403


def area(geo, only=None, facing=None):
    total = 0.
    for c in geo.chunks:
        if only and c.mat != only:
            continue
        cross = np.cross(c.P[c.F[:, 1]] - c.P[c.F[:, 0]], c.P[c.F[:, 2]] - c.P[c.F[:, 0]])
        size = np.linalg.norm(cross, axis=1) / 2
        ok = np.ones(len(size), bool) if facing is None else (cross @ np.asarray(facing, float)) / (2 * np.maximum(size, 1e-12)) > .99
        total += size[ok].sum()
    return total


def close(a, b, tolerance, what):
    if abs(a - b) > tolerance:
        raise SystemExit(f'{what}: {a:.4f}, expected {b:.4f}')
    print(f'ok  {what}: {a:.3f}')


front = box_plan(-6, -4, 6, 4)
close(normals(ring(front))[1][0][1], -1, 1e-9, 'the first side of box_plan faces -z')
close(np.abs(grow(front, 1)).max(), 7, 1e-9, 'an outline grows by one metre on every side')

# A wall loses exactly its openings, on a rectangle and under a round arch.
square, round_ = hole(3, 1, 1.2, 2, sill=False), hole(8, 1, 1.4, 2.4, arch=1, sill=False)
w = wall((6, -4), (-6, -4), 0, 6, 'stucco_cream', [square, round_])
half_circle = 8 * .5 * .7 ** 2 * np.sin(np.pi / 8)             # eight chords, like the mesh
close(area(w, 'stucco_cream', (0, 0, -1)), 12 * 6 - 1.2 * 2 - (1.4 * (2.4 - .7) + half_circle), 1e-3, 'area of a wall with two openings')
close(area(w, 'glass_window', (0, 0, -1)), 2.4 + 1.4 * 1.7 + half_circle, 1e-3, 'area of the glass')

# A roof covers its outline once, seen from above, whatever the outline.
for name, outline_, gables in (('rectangle', front, ()), ('gables', front, (1, 3)), ('trapezium', [(6, -4), (-6, -4), (-4, 5), (7, 3)], ()),
                               ('octagon', [(3 * np.cos(-a), 3 * np.sin(-a)) for a in np.arange(8) * np.pi / 4], ())):
    with level(2):
        r = roof(outline_, 6, slope=.5, over=.4, gables=gables)
    p = ring(outline_)
    e = grow(p, [.22 if i in gables else .4 for i in range(len(p))])
    x, z = e.T
    plan_ = abs(np.sum(x * np.roll(z, -1) - np.roll(x, -1) * z)) / 2
    seen = sum(np.abs(np.cross(c.P[c.F[:, 1]] - c.P[c.F[:, 0]], c.P[c.F[:, 2]] - c.P[c.F[:, 0]])[:, 1]).sum() / 2 for c in r.chunks if c.mat == 'tile_clay')
    close(seen, plan_, 1e-3, f'roof on a {name} covers the plan')
close(roof(front, 6, slope=.5, over=.4).top, 6 + .10 + .5 * 4.4, 1e-6, 'height of the ridge')

# The far level of a wall keeps the brightness of the near one.
holes = storey(axes(4, 12, 1.6), 1, 1.1, 2, shut='open')
c = linear('stucco_cream')
with level(2):
    far = wall((6, -4), (-6, -4), 0, 6, 'stucco_cream', holes)
tint = far.chunks[0].C[:, :3].mean()
if not .45 < tint < .85:
    raise SystemExit(f'far wall is not darker by its windows: {tint}')
print(f'ok  far wall takes the shade of its windows: {tint:.2f}')

s = Site(100, 200, np.radians(90))                              # the front looks east
close(np.abs(s.world([(0, -5)]) - (105, 200)).max(), 0, 1e-9, 'the front of a part with heading 90 lies east')
close(np.abs(s.local(s.world([(3, -5)])) - (3, -5)).max(), 0, 1e-9, 'world and local are inverse')
print('como_arch: all checks passed')
