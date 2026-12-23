"""The boats of KEEL 41 as measured ground truth: meshes, pivots, clean sections and feature lines.

    old = kf.legacy.load('cat')            models/cat.gz, hull-local metres
    old.info['eye'], old.pivots            helm data of the old model
    old.objects()                          Blender objects per pivot and material key, for looking
    s = old.section(z)                     one transverse cut of the outer skin (starboard half)
    s.top(x), s.bottom(x), s.outer(y), s.tunnel(y)      heights and half-breadths, nan where there is no skin
    s.contour()                            ordered points from the centreline under the boat to the centreline on deck
    old.sheer(), old.chine(), old.keel()   feature lines as arrays (n, 3), by hints when the automatic guess is wrong
    old.corners(z)                         every knuckle of a section with its angle
    old.steps(x)                           stations where the bottom jumps
    kf.legacy.pressure('cat')              the closed shell that the physics uses, as a Mesh

The old skin is made of strips. Livery bands float a few millimetres above it. A section therefore looks for the
outermost hit and then takes the innermost surface within 12 mm, which is the hull itself.
"""
import functools
import gzip
import json
import subprocess

import numpy as np

import hz
from .core import Mesh, unit

# Strips that are the hull itself, not trim. `base belly top` hold for every boat.
SKIN = {
    'cat': ('white', 'navy', 'edge'), 'warpath': ('sand', 'warred', 'ink', 'scarlet', 'white', 'umber', 'ivory', 'leaf'),
    'b24': ('tip',), 'aquarama': (), 'sport': ('white',), 'pwc': ('ski', 'cobalt', 'black', 'hood', 'red'),
    'offshore': ('obsidian', 'red', 'white'), 'aster': ('navy',), 'unlimited': ('blue', 'navy', 'white'),
    'f1': ('black', 'white'),
}
DECAL = .012


@functools.lru_cache(None)
def load(boat):
    return Legacy(boat)


class Legacy:
    def __init__(self, boat):
        self.id = boat
        raw = gzip.decompress((hz.paths.ROOT / 'models' / f'{boat}.gz').read_bytes())
        n = int.from_bytes(raw[:4], 'little')
        self.info = json.loads(raw[4:4 + n])
        self.pivots = {k: (np.array(v[0]), v[1], v[2] if len(v) > 2 else 0) for k, v in self.info['pivots'].items()}
        self.parts, at = [], 4 + n

        def read(kind, count):
            nonlocal at
            out = np.frombuffer(raw, kind, count, at)
            at += out.nbytes
            return out
        for pivot, key, points, indices in self.info['parts']:
            P = read('<f4', points * 3).reshape(-1, 3).astype(float)
            N = read('<i2', points * 3).reshape(-1, 3) / 32767
            I = read('<u4' if points > 65535 else '<u2', indices).reshape(-1, 3).astype(int)
            self.parts.append((pivot, key, *self._placed(pivot, P, N), I))
        skin = [(P, I) for pivot, key, P, _, I in self.parts
                if pivot == 'Hull' and key in ('base', 'belly', 'top', *SKIN.get(boat, ()))]
        self.skin = np.concatenate([P[I] for P, I in skin])  # (triangles, 3 corners, xyz)

    def _placed(self, pivot, P, N):
        """Pivot-local to hull-local. The simulator turns about y, then x."""
        at, tilt, yaw = self.pivots[pivot]
        cx, sx, cy, sy = np.cos(tilt), np.sin(tilt), np.cos(yaw), np.sin(yaw)
        turn = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]) @ np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
        return P @ turn.T + at, N @ turn.T

    @property
    def length(self):
        return np.ptp(self.skin[..., 2])

    def objects(self, collection='legacy'):
        """One grey-coded Blender object per pivot and material key: {'Hull base': object, ...}."""
        coll, out = hz.scene.collection(collection), {}
        for pivot, key, P, N, I in self.parts:
            if key.startswith('face_'):
                continue
            surface, rgb, rough, metal = self.info['materials'][key]
            name = f'legacy_{self.id}_{key}'
            if name not in hz.materials.bpy.data.materials:
                hz.materials.pbr(name, linear_color=rgb, metallic=metal, roughness=rough, double_sided=True)
            mesh = Mesh(P, unit(N), I, materials=[hz.materials.bpy.data.materials[name]])
            out[f'{pivot} {key}'] = mesh.object(f'legacy_{pivot}_{key}'.replace(' ', '_'), collection=coll)
        return out

    def skin_mesh(self):
        P = self.skin.reshape(-1, 3)
        n = unit(np.cross(self.skin[:, 1] - self.skin[:, 0], self.skin[:, 2] - self.skin[:, 0]))
        return Mesh(P, np.repeat(n, 3, 0), np.arange(len(P)).reshape(-1, 3), materials=['paint_legacy'])

    # ---- sections --------------------------------------------------------------------------------

    def section(self, z, side=1):
        return Section(cut(self.skin, z) * [side, 1], z)

    def _along(self, pick, zs=None, n=160):
        """A line of points [pick(section)] over the stations, without the stations that have none."""
        lo, hi = self.skin[..., 2].min(), self.skin[..., 2].max()
        zs = np.linspace(lo + .004, hi - .004, n) if zs is None else np.asarray(zs, float)
        rows = [(*pick(self.section(z)), z) for z in zs]
        rows = np.array(rows, float)
        return rows[np.isfinite(rows).all(1)]

    def sheer(self, zs=None, below=None):
        """The knuckle between topside and deck: the highest point within 30 mm of the largest half-breadth.
        `below` caps the search height where a cabin side is wider than the sheer."""
        return self._along(lambda s: s.sheer(below), zs)

    def chine(self, zs=None, hint=None):
        """The lowest strong knuckle outboard of 70 % of the half-breadth. `hint(z) -> (x, y)` overrides the guess."""
        return self._along(lambda s: s.chine(hint(s.z) if hint else None), zs)

    def keel(self, zs=None):
        """The lowest point of each section."""
        return self._along(lambda s: s.keel(), zs)

    def corners(self, z, angle=18):
        return self.section(z).corners(angle)

    def steps(self, x, jump=.008, n=1200):
        """Stations where the bottom at half-breadth x jumps by more than `jump` metres (running aft)."""
        zs = np.linspace(self.skin[..., 2].min() + .3, self.skin[..., 2].max() - .02, n)
        y = np.array([self.section(z).bottom(x) for z in zs])
        d = np.diff(y)
        at = np.flatnonzero(np.abs(d) > jump)
        return [(float((zs[i] + zs[i + 1]) / 2), float(d[i])) for i in at if not np.isnan(d[i])]


def cut(triangles, z):
    """Segments (n, 2 ends, xy) where triangles cross the plane z."""
    d = triangles[..., 2] - z
    d = np.where(np.abs(d) < 1e-9, 1e-9, d)
    side = d > 0
    hit = side.any(1) & ~side.all(1)
    T, d, side = triangles[hit], d[hit], side[hit]
    if not len(T):
        return np.zeros((0, 2, 2))
    # Rotate every triangle so corner 0 is alone on its side of the plane.
    alone = np.where(side.sum(1) == 1, side.argmax(1), (~side).argmax(1))
    order = (alone[:, None] + np.arange(3)) % 3
    T, d = np.take_along_axis(T, order[..., None], 1), np.take_along_axis(d, order, 1)
    ends = [T[:, 0] + (T[:, k] - T[:, 0]) * (d[:, 0] / (d[:, 0] - d[:, k]))[:, None] for k in (1, 2)]
    return np.stack(ends, 1)[..., :2]


class Section:
    """One transverse cut. x is measured outboard, so both sides look the same."""

    def __init__(self, segments, z):
        self.segments, self.z = segments, z

    def _hits(self, axis, value):
        """Coordinates of the other axis where the line axis=value meets the cut, sorted."""
        a, b = self.segments[:, 0], self.segments[:, 1]
        lo, hi = np.minimum(a[:, axis], b[:, axis]), np.maximum(a[:, axis], b[:, axis])
        on = (lo <= value) & (value <= hi) & (hi - lo > 1e-9)
        a, b = a[on], b[on]
        t = (value - a[:, axis]) / (b[:, axis] - a[:, axis])
        return np.sort(a[:, 1 - axis] + t * (b[:, 1 - axis] - a[:, 1 - axis]))

    def _skin(self, hits, outward):
        """Innermost surface within the thickness of a decal behind the outermost hit."""
        if not len(hits):
            return np.nan
        hits = hits[::-1] if outward > 0 else hits
        near = hits[np.abs(hits - hits[0]) < DECAL]
        return float(near[-1])

    def top(self, x):
        return self._skin(self._hits(0, x), 1)

    def bottom(self, x):
        return self._skin(self._hits(0, x), -1)

    def outer(self, y):
        h = self._hits(1, y)
        return self._skin(h[h > 0], 1)

    def tunnel(self, y):
        """Half-breadth of the first wall seen from the centreline."""
        h = self._hits(1, y)
        return self._skin(h[h > 0], -1)

    @property
    def beam(self):
        return float(self.segments[..., 0].max()) if len(self.segments) else np.nan

    def sheer(self, below=None):
        S = self.segments.reshape(-1, 2)
        if below is not None:
            S = S[S[:, 1] < below]
        if not len(S):
            return np.nan, np.nan
        wide = S[S[:, 0] > S[:, 0].max() - .03]
        return tuple(wide[wide[:, 1].argmax()])

    def keel(self):
        S = self.segments.reshape(-1, 2)
        S = S[S[:, 0] >= 0]
        return tuple(S[S[:, 1].argmin()]) if len(S) else (np.nan, np.nan)

    def chine(self, hint=None):
        knuckles = self.corners(12)
        if hint is not None:
            near = min(knuckles, key=lambda k: np.hypot(k[0] - hint[0], k[1] - hint[1]), default=None)
            return near[:2] if near is not None and np.hypot(near[0] - hint[0], near[1] - hint[1]) < .15 else tuple(hint)
        top = self.sheer()[1]
        outboard = [k for k in knuckles if k[0] > .7 * self.beam and k[1] < top - .05]
        return min(outboard, key=lambda k: k[1])[:2] if outboard else (np.nan, np.nan)

    def contour(self, step=.01):
        """Ordered (x, y): along the bottom from the centreline, up the side, back over the deck."""
        b = self.beam
        xs = np.append(np.arange(1e-4, b - .004, step), b - .004)
        low = np.array([(x, self.bottom(x)) for x in xs])
        high = np.array([(x, self.top(x)) for x in xs[::-1]])
        ys = np.arange(low[-1, 1] + step, high[0, 1], step) if np.isfinite([low[-1, 1], high[0, 1]]).all() else []
        side = np.array([(self.outer(y), y) for y in ys]).reshape(-1, 2)
        out = np.concatenate([low, side, high])
        return out[np.isfinite(out).all(1)]

    def corners(self, angle=18, reach=.03):
        """Knuckles as (x, y, degrees), positive where the skin turns outwards. `reach` is the length of the chords."""
        c = self.contour(.004)
        if len(c) < 20:
            return []
        s = np.r_[0, np.cumsum(np.hypot(*np.diff(c, axis=0).T))]
        t = np.arange(reach, s[-1] - reach, .004)
        at = lambda u: np.stack([np.interp(u, s, c[:, 0]), np.interp(u, s, c[:, 1])], -1)
        a, b = at(t) - at(t - reach), at(t + reach) - at(t)
        turn = np.degrees(np.arctan2(a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0], (a * b).sum(1)))
        out = []
        for i in np.flatnonzero(np.abs(turn) > angle):
            window = np.abs(turn[max(0, i - 7):i + 8])
            if np.abs(turn[i]) == window.max() and not (out and np.hypot(*(at(t[i]) - out[-1][:2])) < reach):
                out.append((*at(t[i]), float(turn[i])))
        return out


@functools.lru_cache(None)
def pressure(boat):
    """The shell that carries the hydrostatic pressure (src/fleet*.js). The skin under water must follow it."""
    run = subprocess.run(['node', str(hz.paths.TOOLS / 'pressure.mjs'), boat], capture_output=True, text=True,
                         cwd=hz.paths.ROOT, check=True)
    T = np.array(json.loads(run.stdout)['triangles']).reshape(-1, 3, 3)
    n = unit(np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]))
    return Mesh(T.reshape(-1, 3), np.repeat(n, 3, 0), np.arange(len(T) * 3).reshape(-1, 3), materials=['paint_pressure'])
