"""Fewer draw calls: finishes that differ only in colour become one material with the colour in the vertices.

    share([near, far])        before build(). 'leather_vinyl_cream' and 'leather_vinyl_turquoise' become 'leather_vinyl'

Materials are grouped by surface and variant words (design/materials.md) and by roughness. The shared base colour is the
brightest of the group in every channel, the vertices carry the rest. Print, glass, lamps and screens stay as they are.
"""
import numpy as np

from . import mats
from .draw import linear, srgb

VARIANTS = set('metallic flake pearl satin matte plain forged kevlar deck vinyl hide alcantara perforated twill weave webbing carpet neoprene '
               'braid eva ribbed gloss dial label brushed cast polished anodised machined blur pebble diamond star'.split())
ALONE = ('glass', 'light', 'screen', 'proxy', *mats.PRINT)


def _finish(name):
    key = name if name in mats.FINISH else next(n for n in sorted(mats.FINISH, key=len, reverse=True) if name.startswith(n))
    return mats.FINISH[key]


def share(roots, step=.14):
    groups = {}
    for name in sorted({c.mat for r in roots for n in r.walk() for c in n.geo.chunks}):
        if not name.startswith(ALONE):
            surface, *rest = name.split('_')
            words = tuple(w for w in rest if w in VARIANTS)
            groups.setdefault((surface, *words), []).append(name)
    swap = {}
    for words, names in groups.items():
        names.sort(key=lambda n: _finish(n)[1])
        while names:
            low = _finish(names[0])[1]
            team = [n for n in names if _finish(n)[1] - low <= step]
            names = names[len(team):]
            if len(team) < 2:
                continue
            rgb = np.array([linear(_finish(n)[0]) for n in team])
            base = np.maximum(rgb.max(0), 1e-4)
            name = '_'.join(words) + (f'_r{round(low * 100):02d}' if '_'.join(words) in swap.values() or names else '')
            hexa = '#' + ''.join(f'{int(round(float(v) * 255)):02x}' for v in np.clip(srgb(base), 0, 1))
            mats.use(name, hexa, float(np.mean([_finish(n)[1] for n in team])), float(_finish(team[0])[2]))
            for n, c in zip(team, rgb):
                swap[n] = name
                TINT[n] = np.minimum(c / base, 1)
    for r in roots:
        for n in r.walk():
            for c in n.geo.chunks:
                if c.mat in swap:
                    C = np.ones((len(c.P), 4)) if c.C is None else c.C.copy()
                    C[:, :3] *= TINT[c.mat]
                    c.C, c.mat = C, swap[c.mat]
    return swap


TINT = {}
