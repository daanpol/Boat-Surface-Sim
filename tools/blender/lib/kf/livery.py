"""Livery: a flat pattern of the skin in one texture, painted with vector shapes in metres.

A chart is a piece of skin laid flat: its axes are metres along the section (g, usually measured from the centreline or
from the chine) and the station z. kf.skin gives every vertex these two numbers, so a chart needs no unwrapping and art
lies on the curved surface without any smear. Stripes keep their width, lettering keeps its shape.

    atlas = Atlas(4096)
    atlas.chart('deck_s', (0, -5.2), (1.7, 5.7))            low and high corner in (g, z)
    atlas.chart('mti', (-.12, -4.1), (.12, -.6), density=3) three times the pixels per metre
    atlas.place()                                           packs all charts, logs pixels per metre
    mesh.uv1 = atlas['deck_s'].uv(mesh.uv0)                 uv0 holds (g, z)

    art = Art(atlas)
    art.fill('*', '#b9c0c8', rough=.2, metal=.6)            '*' or a prefix like 'deck' reaches several charts
    art.polygon('deck', points, '#151b28')                  points in (g, z); a list of loops makes holes (even-odd)
    art.stripe('side', centre_line, width, colour)          width: number or one per point, 0 gives a needle point
    art.text('side_s', 'VA 1128 D', (g, z), height=.08, along=(0, 1), up=(1, 0), colour='#f0f3fa')
    art.shade('side', lambda g, z: ...)                     soft changes of colour and roughness (water marks)
    art.save(folder, 'cat')                                 livery PNG and roughness and metal for the ORM image

Edges are computed from the distance to the outline, one pixel wide at every density, never from a coarse picture.
Colours are sRGB hex as in the photos. Later shapes cover earlier ones.
"""
import math
from dataclasses import dataclass, field

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

import hz
from . import view
from .core import tris

PAD = 5         # pixels of painted margin around every chart


@dataclass
class Chart:
    name: str
    lo: np.ndarray
    hi: np.ndarray
    density: object = 1.        # pixels relative to the atlas, one number or (along g, along z)
    atlas: object = None
    at: tuple = (0, 0)          # pixel of the low corner in the texture
    turned: bool = False        # z runs along the picture's rows when False
    scale: object = 1.          # pixels per metre along g and z

    @property
    def size(self):
        return self.hi - self.lo

    def pixels(self, scale):
        """Width and height in pixels with margin, before turning (z across, g up)."""
        g, z = self.size * scale * np.broadcast_to(self.density, 2)
        return int(math.ceil(z)) + 2 * PAD, int(math.ceil(g)) + 2 * PAD

    def uv(self, gz):
        """(g, z) in metres to the texture, v up."""
        p = (np.asarray(gz, float) - self.lo) * self.scale + PAD
        across, up = (p[..., 0], p[..., 1]) if self.turned else (p[..., 1], p[..., 0])
        return np.stack([(self.at[0] + across) / self.atlas.size, (self.at[1] + up) / self.atlas.size], -1)


class Atlas:
    def __init__(self, size=4096):
        self.size = size
        self.charts = {}

    def chart(self, name, lo, hi, density=1.):
        self.charts[name] = Chart(name, np.asarray(lo, float), np.asarray(hi, float), density, self)
        return self.charts[name]

    def __getitem__(self, name):
        return self.charts[name]

    def match(self, pattern):
        """Charts by name, by prefix, or all for '*'."""
        names = pattern if isinstance(pattern, (list, tuple)) else [pattern]
        out = [c for c in self.charts.values() if any(n == '*' or c.name == n or c.name.startswith(n + '_') for n in names)]
        if not out:
            hz.fail(f'no chart matches {pattern!r}, there are {sorted(self.charts)}')
        return out

    def place(self):
        """Pack the charts as large as they fit."""
        low, high, best = 20., 4000., None
        for _ in range(26):
            mid = math.sqrt(low * high)
            got = self._pack(mid)
            low, high, best = (mid, high, (mid, got)) if got else (low, mid, best)
        if best is None:
            hz.fail('the charts do not fit into the texture')
        scale, spots = best
        for name, (x, y, turned) in spots.items():
            c = self.charts[name]
            c.at, c.turned, c.scale, c.base = (x, y), turned, scale * np.broadcast_to(c.density, 2), scale
        area = sum(np.prod(c.pixels(scale)) for c in self.charts.values()) / self.size ** 2
        hz.log(f'livery atlas {self.size}: {scale:.0f} px per metre, {area:.0%} used, '
               + ', '.join(f'{c.name} {c.scale[0]:.0f}x{c.scale[1]:.0f}' for c in self.charts.values()))
        return self

    def _pack(self, scale):
        """Skyline packing, tallest first, each chart in the orientation that ends lowest."""
        n = self.size
        items = sorted(((c.name, *c.pixels(scale)) for c in self.charts.values()), key=lambda i: -max(i[1:]))
        line, out = [(0, 0, n)], {}         # x, y, width of the skyline
        for name, w, h in items:
            best = None
            for a, b, turned in ((w, h, False), (h, w, True)):
                for i, (x, _, _) in enumerate(line):
                    if x + a > n:
                        continue
                    y, reach = 0, 0
                    for sx, sy, sw in line[i:]:
                        if reach >= a:
                            break
                        y, reach = max(y, sy), reach + sw
                    if y + b <= n and (best is None or (y + b, x) < best[0]):
                        best = ((y + b, x), x, y, a, b, turned)
            if best is None:
                return None
            _, x, y, a, b, turned = best
            out[name] = (x, y, turned)
            new = []
            for sx, sy, sw in line:
                if sx + sw <= x or sx >= x + a:
                    new.append((sx, sy, sw))
                    continue
                if sx < x:
                    new.append((sx, sy, x - sx))
                if sx + sw > x + a:
                    new.append((x + a, sy, sx + sw - x - a))
            line = sorted(new + [(x, y + b, a)])
        return out


class Skin:
    """The painted parts of a boat, both sides, with their charts. Parts are starboard halves with uv0 = (g, z).

        skin = Skin(4096)
        skin.add('deck', deck, cut=(.4,))           charts deck_s_0, deck_s_1, deck_p_0, deck_p_1: a long part in two pieces
        skin.add('side', side, (1.5, .7), shared=True)    one chart for both sides, more pixels across the stripes than along
        skin.add('name', name, density=3)           lettering gets three times the pixels, port and starboard apart
        skin.add('letters', letters, across=True)   one chart across the centreline, port has negative g
        skin.edge('deck', walls, gz)                small walls take their colour from the chart beside them, gz per vertex
        skin.place()                                now skin.atlas can be painted
        skin.painted, skin.edges                    lists of Mesh with uv1, for kf.bake.occlusion and Mesh.join
    """

    def __init__(self, size=4096):
        self.atlas = Atlas(size)
        self.parts, self.walls, self.painted, self.edges, self.of = {}, [], [], [], []

    def add(self, name, mesh, density=1., cut=(), across=False, shared=False):
        ends = [-np.inf, *cut, np.inf]
        pieces = [mesh.pick(lambda P: (P[:, 2] >= a) & (P[:, 2] < b)) for a, b in zip(ends[:-1], ends[1:])] if len(cut) else [mesh]
        self.parts[name] = (pieces, ends, across, shared)
        for i, m in enumerate(pieces):
            lo, hi = m.uv0.min(0), m.uv0.max(0)
            if across:
                self.atlas.chart(self._chart(name, '', i), (-hi[0], lo[1]), hi, density)
                continue
            for side in ('',) if shared else 'sp':
                self.atlas.chart(self._chart(name, side, i), lo, hi, density)

    def _chart(self, name, side, i):
        return '_'.join([name] + [side] * bool(side) + [str(i)] * (len(self.parts[name][0]) > 1))

    def edge(self, name, mesh, gz):
        self.walls.append((name, mesh, np.asarray(gz, float)))

    def place(self):
        self.atlas.place()
        for name, (pieces, _, across, shared) in self.parts.items():
            for i, m in enumerate(pieces):
                for side, sign in (('s', 1), ('p', -1)):
                    half = m.moved() if side == 's' else m.mirrored()
                    half.uv1 = self.atlas[self._chart(name, '' if across or shared else side, i)].uv(half.uv0 * ([sign, 1] if across else 1))
                    self.painted.append(half)
                    self.of.append(name)
        for name, mesh, gz in self.walls:
            mesh = mesh.moved()
            mesh.uv1 = gz
            _, ends, _, shared = self.parts[name]
            for i, (a, b) in enumerate(zip(ends[:-1], ends[1:])):
                piece = mesh.pick(lambda P: (P[:, 2] >= a) & (P[:, 2] < b))
                for side in 'sp' if len(piece.faces) else '':
                    c = self.atlas[self._chart(name, '' if shared else side, i)]
                    half = piece.moved() if side == 's' else piece.mirrored()
                    half.uv1 = c.uv(np.clip(piece.uv1, c.lo + .003, c.hi - .003))
                    self.edges.append(half)
        return self.atlas

    def named(self, *names):
        """The painted meshes of these parts."""
        return [m for m, n in zip(self.painted, self.of) if n in names]


# ---- art from photos -------------------------------------------------------------------------------

class Trace:
    """Photo pixels to (g, z) on the skin, so stripes and lettering are read from a photo and painted on the flat pattern.

        t = Trace(kf.view.photo('cat', 'cat2-041'), side_port, stretch=(1 / .974, 1, 1))
        art.polygon('side', t([(1518, 948), (1530, 922), ...]), '#eef1f3')

    mesh     the painted skin on the side the photo shows, uv0 = (g, z)
    stretch  factor from the model to the boat in the photos, when they differ in breadth
    Pixels just beside the skin take the nearest point of it."""

    def __init__(self, camera, mesh, stretch=(1, 1, 1)):
        self.camera, self.mesh = camera, mesh
        self.k = np.asarray(stretch, float)
        self.P, self.t = mesh.P * self.k, tris(mesh)
        self.tree = BVHTree.FromPolygons([Vector(p) for p in self.P], [tuple(int(i) for i in t) for t in self.t])

    def points(self, pixels):
        """Points (model metres) and uv0 for pixels of the photo."""
        eye, rays = view.ray(self.camera, pixels, self.camera['size'])
        P, UV, far = [], [], 0.
        for d in rays:
            at, _, i, _ = self.tree.ray_cast(Vector(eye), Vector(d))
            if at is None:
                along = np.linspace(-6, 6, 121) - (np.asarray(eye) - self.P.mean(0)) @ d
                near = min((self.tree.find_nearest(Vector(eye + d * s)) for s in along), key=lambda q: q[3])
                at, i, far = near[0], near[2], max(far, near[3])
            a, b, c = self.P[self.t[i]]
            u, v, w = b - a, c - a, np.array(at) - a
            uu, vv, uv, wu, wv = u @ u, v @ v, u @ v, w @ u, w @ v
            det = max(uu * vv - uv * uv, 1e-18)
            s, t = (vv * wu - uv * wv) / det, (uu * wv - uv * wu) / det
            q = self.mesh.uv0[self.t[i]]
            UV.append(q[0] * (1 - s - t) + q[1] * s + q[2] * t)
            P.append(np.array(at) / self.k)
        if far > .15:
            hz.warn(f'Trace: a pixel passes {far:.2f} m beside the skin')
        return np.array(P), np.array(UV)

    def __call__(self, pixels):
        return self.points(pixels)[1]


def fit(shape, target):
    """Move clean outlines onto measured corners: the best affine map from shape to target, applied to shape.
    Returns the moved corners and the largest distance that is left."""
    a, b = np.asarray(shape, float), np.asarray(target, float)
    M = np.linalg.lstsq(np.c_[a, np.ones(len(a))], b, rcond=None)[0]
    out = np.c_[a, np.ones(len(a))] @ M
    return out, float(np.linalg.norm(out - b, axis=1).max())


# ---- outlines -------------------------------------------------------------------------------------

def outline(text, font='C:/Windows/Fonts/arialbd.ttf', resolution=8):
    """Closed outlines of a text: list of (n, 2) loops, cap height 1, starting at x = 0 on the base line."""
    cu = bpy.data.curves.new('_kf_text', 'FONT')
    cu.body, cu.size, cu.fill_mode, cu.resolution_u = text, 1., 'NONE', resolution
    cu.font = bpy.data.fonts.load(str(font), check_existing=True)
    ob = bpy.data.objects.new('_kf_text', cu)
    bpy.context.scene.collection.objects.link(ob)
    me = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    P = np.array([v.co[:2] for v in me.vertices])
    after = {}
    for e in me.edges:
        a, b = e.vertices
        after.setdefault(a, []).append(b)
        after.setdefault(b, []).append(a)
    loops, seen = [], set()
    for start in after:
        if start in seen:
            continue
        loop, at, last = [start], start, None
        seen.add(start)
        while True:
            step = [v for v in after[at] if v != last and (v not in seen or v == start)]
            if not step or step[0] == start:
                break
            last, at = at, step[0]
            seen.add(at)
            loop.append(at)
        loops.append(P[loop])
    bpy.data.objects.remove(ob, do_unlink=True)
    cap = _cap_height(font) if text != 'H' else 1.
    left = min(l[:, 0].min() for l in loops)
    return [(l - [left, 0]) / cap for l in loops]


_CAPS = {}


def _cap_height(font):
    if font not in _CAPS:
        _CAPS[font] = max(l[:, 1].max() for l in outline('H', font))
    return _CAPS[font]


def ribbon(line, width):
    """Closed outline of a line with a width (number or one per point). Width 0 at an end makes a needle."""
    p = np.asarray(line, float)
    w = np.broadcast_to(np.asarray(width, float), (len(p),)) / 2
    d = np.gradient(p, axis=0)
    d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-12)
    n = np.stack([-d[:, 1], d[:, 0]], 1)
    return np.vstack([p + n * w[:, None], (p - n * w[:, None])[::-1]])


# ---- painting -------------------------------------------------------------------------------------

def rgb(colour):
    h = colour.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)], np.float32)


class Art:
    """Paints charts. Works in sRGB: hard flat colours, so only the edge pixels are mixed."""

    def __init__(self, atlas):
        self.atlas = atlas
        n = atlas.size
        self.colour = np.zeros((n, n, 3), np.float32)       # row 0 is v = 0
        self.rough = np.full((n, n), .3, np.float32)
        self.metal = np.zeros((n, n), np.float32)

    def _window(self, chart, lo, hi, grow=0):
        """Slices of the picture and the (g, z) of its pixels for a box in metres."""
        w, h = chart.pixels(chart.base)
        a = np.floor((np.maximum(lo, chart.lo - PAD / chart.scale) - chart.lo) * chart.scale + PAD).astype(int) - grow
        b = np.ceil((np.minimum(hi, chart.hi + PAD / chart.scale) - chart.lo) * chart.scale + PAD).astype(int) + grow
        g0, g1, z0, z1 = max(a[0], 0), min(b[0], h), max(a[1], 0), min(b[1], w)
        if g0 >= g1 or z0 >= z1:
            return None
        g = (np.arange(g0, g1) + .5 - PAD) / chart.scale[0] + chart.lo[0]
        z = (np.arange(z0, z1) + .5 - PAD) / chart.scale[1] + chart.lo[1]
        x, y = chart.at
        where = (slice(y + z0, y + z1), slice(x + g0, x + g1)) if chart.turned else (slice(y + g0, y + g1), slice(x + z0, x + z1))
        return where, g, z

    def _lay(self, chart, where, cover, colour, rough, metal):
        if chart.turned:
            cover = np.swapaxes(cover, 0, 1)
        if colour is not None:
            c = self.colour[where]
            c += (rgb(colour) - c) * cover[..., None]
        for layer, value in ((self.rough, rough), (self.metal, metal)):
            if value is not None:
                a = layer[where]
                a += (value - a) * cover

    def fill(self, charts, colour, rough=None, metal=None):
        for c in self.atlas.match(charts):
            where, g, z = self._window(c, c.lo - 1, c.hi + 1)
            self._lay(c, where, np.ones((len(g), len(z)), np.float32), colour, rough, metal)

    def polygon(self, charts, loops, colour, rough=None, metal=None, soft=0.):
        """One loop or a list of loops (even-odd) in (g, z). soft: width in metres of a blurred edge."""
        loops = [np.asarray(l, float) for l in (loops if isinstance(loops, (list, tuple)) and np.ndim(loops[0]) == 2 else [loops])]
        lo, hi = np.min([l.min(0) for l in loops], 0), np.max([l.max(0) for l in loops], 0)
        for c in self.atlas.match(charts):
            reach = max(soft, 1.5 / c.scale.min())
            view = self._window(c, lo - reach, hi + reach)
            if view is None:
                continue
            where, g, z = view
            d, px = _distance(loops, g, z, reach, c.scale)
            cover = np.clip(.5 - (d / soft if soft else px * d), 0, 1).astype(np.float32)
            self._lay(c, where, cover, colour, rough, metal)

    def stripe(self, charts, line, width, colour, rough=None, metal=None):
        self.polygon(charts, ribbon(line, width), colour, rough, metal)

    def text(self, charts, text, at, height, along=(0, 1), up=(1, 0), colour='#ffffff', font='C:/Windows/Fonts/arialbd.ttf',
             stretch=1., slant=0., align='left', edge=None, edge_width=0., rough=None, metal=None):
        """Lettering. at: start of the base line (or its middle) in (g, z); along and up: reading direction and
        height direction in (g, z); slant: sideways shift per height; edge: colour of an outline around the letters."""
        loops = outline(text, font)
        width = max(l[:, 0].max() for l in loops) * stretch
        start = {'left': 0, 'middle': width / 2, 'right': width}[align]
        a, u = np.asarray(along, float), np.asarray(up, float)
        put = [np.asarray(at, float) + ((l[:, :1] * stretch + slant * l[:, 1:] - start) * a + l[:, 1:] * u) * height for l in loops]
        if edge:
            self.outlined(charts, put, edge, edge_width, rough, metal)
        self.polygon(charts, put, colour, rough, metal)
        return put

    def outlined(self, charts, loops, colour, width, rough=None, metal=None):
        """A band of `width` outside the outlines."""
        loops = [np.asarray(l, float) for l in loops]
        lo, hi = np.min([l.min(0) for l in loops], 0) - width * 1.5, np.max([l.max(0) for l in loops], 0) + width * 1.5
        for c in self.atlas.match(charts):
            view = self._window(c, lo, hi)
            if view is None:
                continue
            where, g, z = view
            d, px = _distance(loops, g, z, width * 1.5 + 2 / c.scale.min(), c.scale)
            cover = np.clip(.5 - (d - width) * px, 0, 1).astype(np.float32)
            self._lay(c, where, cover, colour, rough, metal)

    def shade(self, charts, change):
        """Soft weathering. change(g, z) gets broadcast arrays and returns (factor on the colour, added roughness)."""
        for c in self.atlas.match(charts):
            where, g, z = self._window(c, c.lo - 1, c.hi + 1)
            factor, rough = (np.broadcast_to(np.asarray(v, np.float32), (len(g), len(z))) for v in change(g[:, None], z[None]))
            if c.turned:
                factor, rough = factor.T, rough.T
            self.colour[where] *= factor[..., None]
            self.rough[where] = np.clip(self.rough[where] + rough, .02, 1)

    def save(self, folder, name):
        """Write the livery and return (livery path, roughness, metal). The arrays have row 0 at v = 0."""
        p = hz.paths.ensure_parent(folder / f'{name}_livery.png')
        img = bpy.data.images.new(f'{name}_livery', self.atlas.size, self.atlas.size, alpha=False)
        img.colorspace_settings.name = 'sRGB'
        px = np.ones((self.atlas.size, self.atlas.size, 4), np.float32)
        px[..., :3] = self.colour
        img.pixels.foreach_set(px.ravel())
        img.filepath_raw, img.file_format = str(p), 'PNG'
        img.save()
        bpy.data.images.remove(img)
        return p, self.rough, self.metal


def noise(seed, scale, octaves=3):
    """Smooth noise f(g, z) of about -1..1 for shade(), largest features `scale` metres. g is (n, 1), z is (1, m)."""
    rng = np.random.default_rng(seed)
    n = 6 * octaves
    size = 1.9 ** np.repeat(np.arange(octaves), 6)
    k = rng.normal(size=(2, n)) * 2 * np.pi / scale * size
    p, a = rng.random((2, n)) * 2 * np.pi, .62 ** np.repeat(np.arange(octaves), 6) / 2.2

    def f(g, z):
        # Sum of products of a row and a column function: one matrix product for the whole picture.
        rows, columns = np.sin(np.ravel(g)[:, None] * k[0] + p[0]) * a, np.cos(np.ravel(z)[:, None] * k[1] + p[1])
        return rows.astype(np.float32) @ columns.astype(np.float32).T
    return f


def _distance(loops, g, z, reach, scale):
    """Signed distance (negative inside, even-odd) from the pixel grid g x z to the loops. Exact within `reach` of the
    outline, beyond that only the sign counts, so a long stripe costs no more than its edges.
    Also returns the pixels per metre across the nearest edge, for charts with different pixels along g and z."""
    best, px = np.full((len(g), len(z)), (2 * reach) ** 2), np.full((len(g), len(z)), 1 / scale.min() ** 2)
    odd = np.zeros(best.shape, bool)
    for l in loops:
        for (ag, az), (bg, bz) in zip(l, np.roll(l, -1, 0)):
            dg, dz = bg - ag, bz - az
            size = dg * dg + dz * dz
            if size < 1e-18:
                continue
            i0, i1 = np.searchsorted(g, (min(ag, bg) - reach, max(ag, bg) + reach))
            j0, j1 = np.searchsorted(z, (min(az, bz) - reach, max(az, bz) + reach))
            if i0 < i1 and j0 < j1:
                G, Z = g[i0:i1, None], z[None, j0:j1]
                t = np.clip(((G - ag) * dg + (Z - az) * dz) / size, 0, 1)
                a, b = (G - ag - t * dg) ** 2, (Z - az - t * dz) ** 2
                m = a + b < best[i0:i1, j0:j1]
                best[i0:i1, j0:j1][m] = (a + b)[m]
                px[i0:i1, j0:j1][m] = ((a / scale[0] ** 2 + b / scale[1] ** 2) / np.maximum(a + b, 1e-18))[m]
            j0, j1 = np.searchsorted(z, (min(az, bz), max(az, bz)))
            if j0 < j1:
                odd[:, j0:j1] ^= g[:, None] < ag + (z[None, j0:j1] - az) * dg / dz
    d = np.sqrt(best)
    return np.where(odd, -d, d), 1 / np.sqrt(np.maximum(px, 1e-12))
