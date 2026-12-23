"""Reader for the CC0 body data of MakeHuman (mesh, shape targets, joint cubes, skin weights).

Plain data parsing with numpy: no code of the MakeHuman or MPFB projects is used, installed or run. Sources and
licence: see NOTICES. Point KEEL_BODY_DATA to the unpacked `data` folder when it is not in the default place.

    body = mh.Body(age=.62, muscle=.66, weight=.47, height=.52, targets={'hands/r-hand-scale-incr': .2})
    body.co       (n, 3) vertex positions in metres, Blender axes: +X = the figure's left, -Y = front, +Z up
    body.faces    list of (vertex indices, uv indices, group name)
    body.uv       (m, 2)
    body.joint('l-hand')      centre of a joint cube
    body.weights()            {bone name: [(vertex, weight), ...]} of the full MakeHuman rig
"""
import gzip
import json
import os
from pathlib import Path

import numpy as np

DATA = Path(os.environ.get('KEEL_BODY_DATA', 'C:/Claude Scratch/BoatSim/downloads/mpfb/extracted/data'))
ASSETS = Path(os.environ.get('KEEL_BODY_ASSETS', 'C:/Claude Scratch/BoatSim/downloads/makehuman-assets/extracted'))

AGE = [('baby', 0.0), ('child', 0.1875), ('young', 0.5), ('old', 1.0)]
MUSCLE = [('minmuscle', 0.0), ('averagemuscle', 0.5), ('maxmuscle', 1.0)]
WEIGHT = [('minweight', 0.0), ('averageweight', 0.5), ('maxweight', 1.0)]
HEIGHT = [('minheight', 0.0), (None, 0.5), ('maxheight', 1.0)]
PROPORTIONS = [('uncommonproportions', 0.0), (None, 0.5), ('idealproportions', 1.0)]


def _blend(stops, value):
    """Weights of the named stops around value: piecewise linear, they add up to one."""
    for (a, x0), (b, x1) in zip(stops, stops[1:]):
        if value <= x1:
            t = min(1.0, max(0.0, (value - x0) / (x1 - x0)))
            return {a: 1 - t, b: t}
    return {stops[-1][0]: 1.0}


def read_target(name):
    """Sparse vertex offsets of one shape target: (indices, offsets in the units of the base mesh)."""
    text = gzip.open(DATA / 'targets' / (name + '.target.gz'), 'rt').read()
    rows = [line.split() for line in text.splitlines() if line and line[0] not in '#"']
    rows = [r for r in rows if len(r) == 4]
    # A shape that equals the base mesh has an empty file.
    return (np.array([int(r[0]) for r in rows], int),
            np.array([[float(v) for v in r[1:]] for r in rows]).reshape(-1, 3))


def _axes(v):
    """MakeHuman is Y up and looks along +Z, in decimetres."""
    v = np.asarray(v, float)
    return np.stack([v[..., 0], -v[..., 2], v[..., 1]], -1) * 0.1


class Body:
    def __init__(self, age=0.6, muscle=0.6, weight=0.5, height=0.5, proportions=0.6, targets=None):
        self._read_mesh()
        self._shape(age, muscle, weight, height, proportions, targets or {})
        self.co = _axes(self.raw)
        self.co[:, 2] -= self.co[self.group_vertices('body'), 2].min()

    def _read_mesh(self):
        co, uv, self.faces = [], [], []
        group = ''
        for line in open(DATA / '3dobjs' / 'base.obj'):
            p = line.split()
            if not p:
                continue
            if p[0] == 'v':
                co.append([float(x) for x in p[1:4]])
            elif p[0] == 'vt':
                uv.append([float(x) for x in p[1:3]])
            elif p[0] == 'g':
                group = p[1]
            elif p[0] == 'f':
                pairs = [q.split('/') for q in p[1:]]
                self.faces.append(([int(q[0]) - 1 for q in pairs], [int(q[1]) - 1 for q in pairs], group))
        self.raw, self.uv = np.array(co), np.array(uv)

    def _apply(self, name, weight):
        if abs(weight) < 1e-4:
            return
        index, offset = read_target(name)
        self.raw[index] += weight * offset

    def _shape(self, age, muscle, weight, height, proportions, targets):
        ages, muscles, weights = _blend(AGE, age), _blend(MUSCLE, muscle), _blend(WEIGHT, weight)
        for a, wa in ages.items():
            if wa:
                self._apply(f'macrodetails/caucasian-male-{a}', wa)
        for a, wa in ages.items():
            for m, wm in muscles.items():
                for w, ww in weights.items():
                    k = wa * wm * ww
                    if k < 1e-4:
                        continue
                    key = f'male-{a}-{m}-{w}'
                    self._apply(f'macrodetails/universal-{key}', k)
                    for folder, stops, value in (('height', HEIGHT, height), ('proportions', PROPORTIONS, proportions)):
                        for s, ws in _blend(stops, value).items():
                            if s and ws:
                                self._apply(f'macrodetails/{folder}/{key}-{s}', k * ws)
        for name, k in targets.items():
            self._apply(name, k)

    def group_vertices(self, name):
        found = getattr(self, '_groups', None)
        if found is None:
            found = self._groups = {}
            for verts, _, g in self.faces:
                found.setdefault(g, set()).update(verts)
        return sorted(found[name])

    def joint(self, name):
        return self.co[self.group_vertices('joint-' + name)].mean(0)

    def weights(self):
        return json.load(open(DATA / 'rigs' / 'standard' / 'weights.default.json'))['weights']
