"""node tools/blender/run.mjs tools/blender/lib/kf/helm/selftest.py : the promises other builders rely on."""
import json
import math
import struct
import subprocess

import numpy as np

import hz
from kf import helm as H


def volume(g):
    """Signed volume: positive when a closed part has its faces outside."""
    return sum(np.einsum('ij,ij->i', c.P[c.F[:, 0]], np.cross(c.P[c.F[:, 1]], c.P[c.F[:, 2]])).sum() / 6 for c in g.chunks)


def near(a, b, tol, what):
    assert abs(a - b) <= tol, f'{what}: {a} is not {b}'


def test_kernel():
    r, h = .05, .02
    near(volume(H.lathe([(r, 0), (r, h), (0, h), (0, 0)][::1] + [(r, 0)], 'chrome', 180)), math.pi * r * r * h, 2e-7, 'turned disc')
    near(volume(H.tube(np.stack([.1 * np.cos(np.linspace(0, 2 * math.pi, 90, False)), .1 * np.sin(np.linspace(0, 2 * math.pi, 90, False)), np.zeros(90)], 1), .01, 'rubber', 40, closed=True)),
         2 * math.pi ** 2 * .1 * .01 ** 2, 3e-6, 'ring')
    box = H.rbox(.1, .06, .02, 'alloy_brushed', .004, back=True)
    near(volume(box), .1 * .06 * .02, 4e-6, 'box')
    near(volume(box.mirrored()), volume(box), 1e-12, 'mirrored box')
    hole = H.sheet(H.rect(.1, .1), 'carbon', .01, .001, holes=[H.circle(.02, 90)], back=True)
    near(volume(hole), (.01 - math.pi * .02 ** 2) * .01, 6e-6, 'plate with a hole')
    lo, hi = box.moved(H.at((1, 2, 3), tilt=90)).bounds()
    near(hi[1] - 2, .02, 1e-9, 'a panel tilted by 90 degrees looks up')
    for c in box.chunks:
        assert np.allclose(np.linalg.norm(c.N, axis=1), 1), 'normals have length 1'
    with H.detail(.35):
        assert H.lathe([(r, 0), (r, h)], 'chrome', 60).tris() < 60, 'the far version has fewer triangles'


def test_print():
    c = H.Canvas(10, 10, '#000000', ppm=8)
    c.disc(0, 0, 4, '#ffffff')
    near(c.rgb[..., 0].sum() / 64, math.pi * 16, .02, 'inked area of a disc in mm2')
    c = H.Canvas(20, 10, ppm=8)
    c.text('HI', 0, 0, 5, '#ffffff', 'bold')
    ink = np.argwhere(c.a > .5) / 8
    near(np.ptp(ink[:, 0]), 5, .3, 'capital height')


def glb(path):
    data = open(path, 'rb').read()
    n = struct.unpack_from('<I', data, 12)[0]
    return json.loads(data[20:20 + n])


def test_file():
    """Axes, names, extras and occlusion of a small helm, read back from the packed file."""
    hz.scene.reset()
    roots = {}
    for name, k in (('near', 1.), ('far', .35)):
        with H.detail(k):
            n = roots[name] = H.Node(name)
            n.add(H.sheet(H.rect(.4, .2), 'leather_vinyl_black', .01, step=.02), H.at((0, 1, 0)))
            H.gauge(n, 'livorsi', 'rpm', .092, H.at((.1, 1, 0), tilt=20), side='P', hi=8000)
            w = n.child('Steering', H.at((-.1, 1.02, .1), tilt=20))
            w.add(H.tube([(0, 0, 0), (0, .1, 0)], .01, 'leather_hide_black'))
    out = hz.paths.tmp('selftest', 'helm.glb')
    H.build(roots.values(), out, rays=16)
    g = glb(out)
    names = [n.get('name') for n in g['nodes']]
    assert names.count('Steering') == 2 and names.count('needle') == 2 and names.count('gauge_rpm_P') == 2, names
    q = next(n for n in g['nodes'] if n['name'] == 'gauge_rpm_P')
    assert q['extras']['max'] == 8000 and 'node_name' not in q['extras'], q
    x, y, z, w = q['rotation']                           # local z of the dial in the game: aft and up, to the driver
    axis = (2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y))
    near(axis[1], math.sin(math.radians(20)), 1e-3, 'the dial looks up')
    near(axis[2], math.cos(math.radians(20)), 1e-3, 'the dial looks aft')
    assert np.allclose(q['translation'][:2], (.1, 1 + .002 * math.sin(math.radians(20))), atol=2e-3), q
    prims = [p for m in g['meshes'] for p in m['primitives']]
    assert any('COLOR_0' in p['attributes'] for p in prims), 'occlusion is in the file'
    mats = {m['name'] for m in g['materials']}
    assert {'chrome', 'plastic_dial', 'glass_dial', 'leather_vinyl_black'} <= mats, mats


for t in (test_kernel, test_print, test_file):
    hz.scene.reset()
    t()
    hz.log(t.__name__, 'ok')
