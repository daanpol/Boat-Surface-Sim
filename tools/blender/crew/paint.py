"""Painting on clothes and helmets in metres instead of pixels.

    t = paint.texels(obj, 1024)          rest position, normal and face of the texels on an unwrapped mesh (flat lists)
    c = paint.Canvas(t, colour='#1c1c1e', rough=.8)
    c.fill(paint.band(t.p[..., 2], 1.10, 1.14), '#d8262c')             a stripe between two heights
    c.fill(paint.box(t.p, (-.1, 0, 1.2), (.1, .3, 1.3), .01), '#fff')  a rounded box
    c.decal(paint.text('KEEL 42'), centre=(0, .2, 1.33), right=(-1, 0, 0), up=(0, 0, 1), width=.16, colour='#fff')
    c.seam(distance_to_line, width=.0022)                              a stitched seam, also goes into the height map
    rgba, orm, height = c.pictures()     arrays, see Canvas.pictures

Masks are arrays 0..1 with edges one texel soft. Heights are metres and become a normal map in bake.py. Works in
Blender's Python and in plain Python with numpy. Lettering is drawn by lettering.py with PIL and cached as PNG.
"""
import hashlib
import json
import subprocess
from dataclasses import dataclass
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent


def linear(c):
    c = np.asarray(c, float)
    return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)


def srgb(c):
    c = np.clip(np.asarray(c, float), 0, 1)
    return np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055)


def colour(c):
    """'#rrggbb' or an sRGB tuple to an sRGB array 0..1. All mixing happens in linear light."""
    if isinstance(c, str):
        h = c.lstrip('#')
        h = ''.join(x * 2 for x in h) if len(h) == 3 else h
        return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])
    return np.asarray(c, float)


@dataclass
class Texels:
    """Only the texels that lie on the mesh, as flat lists of n entries."""
    p: np.ndarray        # (n, 3) position in metres, rest pose
    n: np.ndarray        # (n, 3) normal
    face: np.ndarray     # (n,) polygon index
    metres: np.ndarray   # (n,) size of a texel in metres
    extra: dict          # further vertex attributes by name
    where: np.ndarray    # (n,) place in the picture, row by row
    shape: tuple         # height and width of the picture

    @property
    def inside(self):
        return np.ones(len(self.p), bool)

    def picture(self, values, empty=0.0):
        """Flat values back into a picture."""
        out = np.full((self.shape[0] * self.shape[1], *np.shape(values)[1:]), empty, np.float32)
        out[self.where] = values
        return out.reshape(*self.shape, *np.shape(values)[1:])


def rasterise(uv, tris, values, height, width=None):
    """Interpolate per-corner values over UV triangles. uv (t,3,2), values (t,3,k), tris = polygon of each triangle.
    Row 0 is the top of the picture, v = 1. Texels touched by an edge count as inside."""
    width = width or height
    out = np.zeros((height, width, values.shape[-1]))
    face = np.full((height, width), -1, int)
    best = np.full((height, width), -np.inf)
    px = uv * [width, -height] + [0, height] - .5
    for t in range(len(px)):
        a, b, c = px[t]
        det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
        if abs(det) < 1e-9:
            continue
        x0, y0 = np.maximum(np.floor(px[t].min(0) - .7).astype(int), 0)
        x1, y1 = np.minimum(np.ceil(px[t].max(0) + .7).astype(int), [width - 1, height - 1])
        if x1 < x0 or y1 < y0:
            continue
        x, y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        u = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / det
        v = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / det
        w = np.stack([1 - u - v, u, v], -1)
        # Edges in texels: accept the ones whose centre lies up to 0.7 texel outside.
        edge = np.linalg.norm(np.stack([c - b, a - c, b - a]), axis=1)
        inside = (w * abs(det) / np.maximum(edge, 1e-9)).min(-1)
        cell = (slice(y0, y1 + 1), slice(x0, x1 + 1))
        ok = (inside > -.7) & (inside > best[cell])
        if not ok.any():
            continue
        best[cell][ok] = np.minimum(inside[ok], 0)
        face[cell][ok] = tris[t]
        w = np.clip(w, 0, 1)
        w /= w.sum(-1, keepdims=True)
        out[cell][ok] = (w @ values[t])[ok]
    return out, face


def texels(obj, size, uv=None, position=None, width=None, extra=()):
    """Every texel of a Blender mesh. `position` replaces the coordinates (n, 3), for example by those of the rest
    pose when the mesh itself is posed. `extra`: names of float point attributes to carry along."""
    me = obj.data
    me.calc_loop_triangles()
    layer = me.uv_layers[uv] if uv else me.uv_layers.active
    loops = np.array([t.loops[:] for t in me.loop_triangles])
    verts = np.array([t.vertices[:] for t in me.loop_triangles])
    poly = np.array([t.polygon_index for t in me.loop_triangles])
    uvs = np.empty(len(me.loops) * 2)
    layer.data.foreach_get('uv', uvs)
    uvs = uvs.reshape(-1, 2)[loops]
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3) if position is None else np.asarray(position, float)
    normal = np.cross(co[verts[:, 1]] - co[verts[:, 0]], co[verts[:, 2]] - co[verts[:, 0]])
    vertex_normal = np.zeros_like(co)
    for k in range(3):
        np.add.at(vertex_normal, verts[:, k], normal)
    vertex_normal /= np.maximum(np.linalg.norm(vertex_normal, axis=1, keepdims=True), 1e-12)
    area3 = np.linalg.norm(normal, axis=1) / 2
    e1, e2 = uvs[:, 1] - uvs[:, 0], uvs[:, 2] - uvs[:, 0]
    area2 = np.abs(e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]) / 2 * size * (width or size)
    metres = np.sqrt(area3 / np.maximum(area2, 1e-12))
    attributes = [np.array([d.value for d in me.attributes[n].data]) for n in extra]
    values = np.concatenate([co, vertex_normal, *[a[:, None] for a in attributes]], 1)[verts]
    values = np.concatenate([values, np.repeat(metres[:, None, None], 3, 1)], 2)
    out, face = rasterise(uvs, poly, values, size, width)
    where = np.nonzero(face.ravel() >= 0)[0]
    out, face = out.reshape(-1, out.shape[-1])[where], face.ravel()[where]
    n = out[:, 3:6] / np.maximum(np.linalg.norm(out[:, 3:6], axis=1, keepdims=True), 1e-9)
    return Texels(out[:, :3], n, face, out[:, -1], {k: out[:, 6 + i] for i, k in enumerate(extra)}, where, (size, width or size))


# ---- masks ----------------------------------------------------------------------------------------------------------

def soft(distance, texel):
    """Mask of a signed distance in metres (negative inside), one texel soft."""
    return np.clip(.5 - distance / np.maximum(texel, 1e-6), 0, 1)


def band(value, low, high, texel=.001):
    return soft(np.maximum(low - value, value - high), texel)


def box(p, low, high, radius=0.0, texel=.001):
    centre, half = (np.add(low, high)) / 2, np.subtract(high, low) / 2 - radius
    q = np.abs(p - centre) - half
    d = np.linalg.norm(np.maximum(q, 0), axis=-1) + np.minimum(q.max(-1), 0) - radius
    return soft(d, texel)


def segment(p, a, b):
    """Distance in metres to the line piece from a to b."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    t = np.clip((p - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1)
    return np.linalg.norm(p - a - t[..., None] * (b - a), axis=-1)


def border(inside, steps=10):
    """For texels near an island: the texel inside that they copy, so that filtering never picks up the background.
    Returns (places, sources) into the flattened picture."""
    near = np.where(inside, np.arange(inside.size, dtype=np.int32).reshape(inside.shape), -1)
    for _ in range(steps):
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            other = np.roll(near, (dy, dx), (0, 1))
            near = np.where((near < 0) & (other >= 0), other, near)
    places = np.nonzero(((near >= 0) & ~inside).ravel())[0]
    return places, near.ravel()[places]


def extend(image, edge):
    """Fill the border texels of a picture."""
    flat = image.reshape(-1, *image.shape[2:])
    flat[edge[0]] = flat[edge[1]]
    return image


def noise(p, scale, seed=0, octaves=4):
    """Smooth value noise -1..1 at positions in metres. `scale` is the size of the largest feature."""
    rng = np.random.default_rng(seed)
    table = rng.uniform(-1, 1, 4096)
    out, gain, total = np.zeros(p.shape[:-1]), 1.0, 0.0
    q = p / scale + rng.uniform(0, 50, 3)
    for _ in range(octaves):
        i = np.floor(q).astype(int)
        f = q - i
        f = f * f * (3 - 2 * f)
        value = np.zeros(p.shape[:-1])
        for c in range(8):
            o = np.array([c & 1, c >> 1 & 1, c >> 2 & 1])
            k = i + o
            h = table[(k[..., 0] * 73856093 ^ k[..., 1] * 19349663 ^ k[..., 2] * 83492791) & 4095]
            value += h * np.prod(np.where(o, f, 1 - f), axis=-1)
        out += gain * value
        total += gain
        gain *= .5
        q = q * 2.03 + 11.7
    return out / total


# ---- lettering ------------------------------------------------------------------------------------------------------

def lettering(kind, **spec):
    """Coverage 0..1 of a word or a sign, drawn once by lettering.py with PIL (plain Python) and kept as .npy."""
    from os import environ
    folder = Path(environ.get('HZ_TMP') or HERE / '_tmp') / 'crew' / 'lettering'
    folder.mkdir(parents=True, exist_ok=True)
    spec = {'kind': kind, **spec}
    name = hashlib.sha1(json.dumps(spec, sort_keys=True).encode()).hexdigest()[:16] + '.npy'
    if not (folder / name).exists():
        done = subprocess.run(['python', str(HERE / 'lettering.py'), str(folder / name), json.dumps(spec)],
                              capture_output=True, text=True)
        if done.returncode:
            raise RuntimeError(done.stderr)
    return np.load(folder / name)


def text(word, font='bahnschrift', weight=None, slant=0.0, spacing=0.0):
    return lettering('text', word=word, font=font, weight=weight, slant=slant, spacing=spacing)


# ---- the canvas -----------------------------------------------------------------------------------------------------

class Canvas:
    def __init__(self, t, colour='#808080', rough=.7, metal=0.0):
        self.t = t
        shape = t.face.shape
        self.rgb = np.broadcast_to(linear(_c(colour)), (*shape, 3)).copy()
        self.rough, self.metal = np.full(shape, float(rough)), np.full(shape, float(metal))
        self.occlusion, self.height, self.accent = np.ones(shape), np.zeros(shape), np.zeros(shape)

    def fill(self, mask, colour=None, rough=None, metal=None, height=None, amount=1.0, accent=0.0):
        """Paint through a mask. `height` in metres is added, for piping, patches and prints that stand up.
        accent=1: the boat multiplies its team colour in here, so paint these places white or light grey."""
        m = np.clip(np.asarray(mask, float), 0, 1) * amount
        if colour is not None:
            self.rgb += m[..., None] * (linear(_c(colour)) - self.rgb)
            self.accent += m * (accent - self.accent)
        if rough is not None:
            self.rough += m * (rough - self.rough)
        if metal is not None:
            self.metal += m * (metal - self.metal)
        if height is not None:
            self.height += m * height
        return self

    def tint(self, mask, factor):
        """Multiply the colour: dirt, wear, sun."""
        self.rgb *= 1 + np.clip(mask, 0, 1)[..., None] * (np.asarray(factor, float) - 1)
        return self

    def decal(self, picture, centre, right, up, width, colour='#ffffff', depth=.12, facing=.15, **finish):
        """Project a coverage picture onto the surface along the normal of its plane. `width` in metres. Only faces
        that look towards the picture and lie within `depth` of it are painted."""
        right, up = _unit(right), _unit(up)
        out = np.cross(right, up)
        q = self.t.p - np.asarray(centre, float)
        h, w = picture.shape
        x, y = (q @ right) / width * w + w / 2, h / 2 - (q @ up) / width * w
        near = (np.abs(q @ out) < depth) & (self.t.n @ out > facing)
        self.fill(np.where(near, sample(picture, x - .5, y - .5), 0), colour, **finish)
        return self

    def seam(self, distance, width=.0022, depth=.0007, thread=None, pitch=.0028, along=None, puff=.0012):
        """A sewn seam: a groove with cloth bulging beside it, and stitches when `along` (metres along it) is given."""
        t = self.t
        groove = np.exp(-(distance / (width * .5)) ** 2)
        self.height += -depth * groove + puff * .5 * np.exp(-((distance - 2.2 * width) / (1.6 * width)) ** 2)
        self.occlusion *= 1 - .35 * groove
        if thread is not None and along is not None:
            stitch = soft(np.abs(distance - 1.5 * width) - .00045, t.metres) * band(np.mod(along, pitch), .15 * pitch, .85 * pitch, t.metres)
            self.fill(stitch, thread, rough=.6, height=.00025)
        return self

    def layers(self):
        """Flat arrays: base colour with the accent mask as inverted alpha (sRGB, 4), ORM (3), height in metres."""
        rgba = np.concatenate([srgb(self.rgb), 1 - np.clip(self.accent, 0, 1)[:, None]], -1)
        return rgba, np.stack([self.occlusion, np.clip(self.rough, .05, 1), np.clip(self.metal, 0, 1)], -1), self.height

    def pictures(self, steps=10):
        """The same as pictures (h, w, ...), continued past the island borders."""
        inside = np.zeros(self.t.shape, bool)
        inside.ravel()[self.t.where] = True
        edge = border(inside, steps)
        return [extend(self.t.picture(v), edge) for v in self.layers()]


def sample(picture, x, y):
    """Bilinear lookup in a (h, w) array, zero outside."""
    h, w = picture.shape
    pad = np.pad(picture, 1)
    x, y = np.clip(x + 1, 0, w + .999), np.clip(y + 1, 0, h + .999)
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    f, g = x - i, y - j
    i1, j1 = np.minimum(i + 1, w + 1), np.minimum(j + 1, h + 1)
    return (pad[j, i] * (1 - f) + pad[j, i1] * f) * (1 - g) + (pad[j1, i] * (1 - f) + pad[j1, i1] * f) * g


def _unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


_c = colour
