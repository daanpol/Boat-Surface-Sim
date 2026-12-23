"""Print shop of the helm library: dial faces, legends, plaques and screens fronts, drawn as vectors.

    c = Canvas(100, 100)                    millimetres, origin in the middle, x right, y up
    c.disc(0, 0, 50, '#0b0c0e'); c.text('RPM', 0, -18, 5, '#fff')
    label('tach', c)                        keep it under a name; a Chunk refers to it with label='tach'
    sheet, boxes = pack(['tach', ...])      all labels of one helm in one image

Every shape is filled by the exact area it covers in each pixel, so edges are as sharp as the pixels allow and never
saw-toothed. Blending happens in linear light. Text height means the height of a capital letter.
"""
import math
import os

import numpy as np

FONTS = {
    'sans': 'arial.ttf', 'bold': 'arialbd.ttf', 'italic': 'arialbi.ttf', 'narrow': 'ARIALN.TTF', 'narrowb': 'ARIALNB.TTF',
    'narrowi': 'ARIALNBI.TTF', 'din': 'bahnschrift.ttf', 'wide': 'verdanab.ttf', 'gothic': 'GOTHIC.TTF', 'gothicb': 'GOTHICB.TTF',
    'heavy': 'ariblk.ttf', 'impact': 'impact.ttf', 'serif': 'timesbd.ttf', 'script': 'segoesc.ttf', 'scriptb': 'segoescb.ttf',
    'mono': 'consolab.ttf', 'tight': 'AGENCYB.TTF', 'light': 'segoeuil.ttf', 'ui': 'segoeui.ttf', 'uib': 'segoeuib.ttf', 'hand': 'segoepr.ttf',
}
PPM = 6.        # pixels per millimetre of ordinary print: 0.17 mm, sharp at 40 cm


def linear(c):
    """'#rrggbb' or (r, g, b) in sRGB 0..1 -> linear light."""
    if isinstance(c, str):
        h = c.lstrip('#')
        h = h if len(h) == 6 else ''.join(x * 2 for x in h)
        c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    c = np.asarray(c, float)
    return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)


def srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= .0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - .055)


# ---- glyphs --------------------------------------------------------------------------------------------------

_glyphs, _caps = {}, {}


def _flatten(spline, n):
    out = []
    pts = spline.bezier_points
    for i in range(len(pts)):
        a, b = pts[i], pts[(i + 1) % len(pts)]
        p = [np.array(v[:2]) for v in (a.co, a.handle_right, b.handle_left, b.co)]
        chord = np.linalg.norm(p[3] - p[0])
        bend = np.linalg.norm(p[1] - p[0]) + np.linalg.norm(p[2] - p[1]) + np.linalg.norm(p[3] - p[2]) - chord
        k = 1 if bend < 1e-4 * max(chord, 1e-6) else n
        for t in np.arange(k) / k:
            out.append(p[0] * (1 - t) ** 3 + 3 * p[1] * t * (1 - t) ** 2 + 3 * p[2] * t * t * (1 - t) + p[3] * t ** 3)
    return np.array(out)


def _curves(text, font, track):
    import bpy
    cu = bpy.data.curves.new('_print', 'FONT')
    cu.body, cu.size, cu.space_character = text, 1., 1. + track
    name = FONTS.get(font, font)
    path = name if os.path.isabs(name) else os.path.join(os.environ.get('WINDIR', 'C:/Windows'), 'Fonts', name)
    cu.font = bpy.data.fonts.load(path, check_existing=True)
    ob = bpy.data.objects.new('_print', cu)
    bpy.context.scene.collection.objects.link(ob)
    try:
        c = ob.to_curve(bpy.context.evaluated_depsgraph_get())
        return [_flatten(s, 7) for s in c.splines if len(s.bezier_points) > 2]
    finally:
        ob.to_curve_clear()
        bpy.data.objects.remove(ob)
        bpy.data.curves.remove(cu)


def glyphs(text, font='sans', track=0.):
    """Outlines of a line of text with capital height 1, starting at x = 0 on the base line."""
    key = (text, font, track)
    if key not in _glyphs:
        if font not in _caps:
            h = np.concatenate(_curves('H', font, 0))
            _caps[font] = h[:, 1].max() - h[:, 1].min()
        _glyphs[key] = [p / _caps[font] for p in _curves(text, font, track)] if text.strip() else []
    return _glyphs[key]


# ---- raster --------------------------------------------------------------------------------------------------

def _cuts(a, b):
    """Where a segment passes whole numbers."""
    lo, hi = np.minimum(a, b), np.maximum(a, b)
    first = np.floor(lo) + 1
    n = np.maximum(0, np.ceil(hi) - first).astype(int)
    i = np.repeat(np.arange(len(a)), n)
    k = first[i] + np.arange(n.sum()) - np.repeat(np.cumsum(n) - n, n)
    return i, (k - a[i]) / (b[i] - a[i])


def coverage(loops, W, H):
    """Share of every pixel inside the loops (in pixels, y down). Holes run the other way round."""
    s = np.concatenate([np.concatenate([p, np.roll(p, -1, 0)], 1) for p in loops])
    s = s[s[:, 1] != s[:, 3]]
    x0, y0, x1, y1 = s.T
    ix, tx = _cuts(x0, x1)
    iy, ty = _cuts(y0, y1)
    m = np.arange(len(s))
    i = np.concatenate([m, m, ix, iy])
    t = np.concatenate([0. * m, 0. * m + 1, tx, ty])
    o = np.lexsort((t, i))
    i, t = i[o], t[o]
    k = np.flatnonzero(i[1:] == i[:-1])
    i, a, b = i[k], t[k], t[k + 1]
    dy = (y1 - y0)[i] * (b - a)
    mid = (a + b) / 2
    x, y = x0[i] + (x1 - x0)[i] * mid, y0[i] + (y1 - y0)[i] * mid
    r = np.floor(y).astype(int)
    ok = (r >= 0) & (r < H) & (x < W)
    x, r, dy = np.maximum(x[ok], 0), r[ok], dy[ok]
    c = np.floor(x).astype(int)
    f = x - c
    acc = np.bincount(r * (W + 2) + c, dy * (1 - f), (W + 2) * H) + np.bincount(r * (W + 2) + c + 1, dy * f, (W + 2) * H)
    return np.minimum(np.abs(np.cumsum(acc.reshape(H, W + 2), 1)[:, :W]), 1)


class Canvas:
    def __init__(self, w, h, bg=None, ppm=PPM):
        self.w, self.h, self.ppm = float(w), float(h), float(ppm)
        self.W, self.H = max(1, int(round(w * ppm))), max(1, int(round(h * ppm)))
        self.rgb, self.a = np.zeros((self.H, self.W, 3)), np.zeros((self.H, self.W))
        if bg:
            self.fill(bg)

    def fill(self, color):
        self.rgb[:], self.a[:] = linear(color), 1.
        return self

    def _px(self, p):
        p = np.asarray(p, float)
        return np.stack([(p[:, 0] + self.w / 2) * self.ppm, (self.h / 2 - p[:, 1]) * self.ppm], 1)

    def shape(self, loops, color, alpha=1.):
        """Fill loops of points. color may be a function (x, y) in mm -> linear rgb for shading."""
        q = [self._px(p) for p in loops if len(p) > 2]
        if not q:
            return self
        b = np.concatenate(q)
        x0, y0 = np.maximum(np.floor(b.min(0)).astype(int), 0)
        x1, y1 = np.minimum(np.ceil(b.max(0)).astype(int) + 1, (self.W, self.H))
        if x1 <= x0 or y1 <= y0:
            return self
        c = coverage([p - (x0, y0) for p in q], x1 - x0, y1 - y0) * alpha
        if callable(color):
            gx, gy = np.meshgrid((np.arange(x0, x1) + .5) / self.ppm - self.w / 2, self.h / 2 - (np.arange(y0, y1) + .5) / self.ppm)
            ink = color(gx, gy)
        else:
            ink = linear(color)
        k = (slice(y0, y1), slice(x0, x1))
        self.rgb[k] = self.rgb[k] * (1 - c[..., None]) + ink * c[..., None]      # premultiplied
        self.a[k] = self.a[k] * (1 - c) + c
        return self

    def disc(self, x, y, r, color, alpha=1.):
        return self.shape([_circle(x, y, r)], color, alpha)

    def ring(self, x, y, r0, r1, color, alpha=1.):
        return self.shape([_circle(x, y, r1), _circle(x, y, r0)[::-1]], color, alpha)

    def band(self, x, y, r0, r1, a0, a1, color, alpha=1.):
        """Part of a ring between two clock angles, degrees from straight up, clockwise."""
        t = np.radians(np.linspace(a0, a1, max(2, int(abs(a1 - a0) / 2) + 2)))
        d = np.stack([np.sin(t), np.cos(t)], 1)
        return self.shape([np.concatenate([d * r1, d[::-1] * r0]) + (x, y)], color, alpha)

    def rect(self, x, y, w, h, color, r=0., alpha=1., line=0.):
        """Rectangle about its middle. line: only a frame of that width."""
        from .geo import rect
        o = rect(w, h, r, 8, x, y)[0]
        if line:
            return self.shape([o, rect(w - 2 * line, h - 2 * line, max(r - line, 0), 8, x, y)[0][::-1]], color, alpha)
        return self.shape([o], color, alpha)

    def line(self, pts, width, color, alpha=1., closed=False):
        """Polyline with mitred corners."""
        p = np.asarray(pts, float)
        if closed:
            d = np.roll(p, -1, 0) - p
            d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
            a, b = np.roll(d, 1, 0), d
        else:
            d = np.diff(p, axis=0)
            d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
            a, b = np.concatenate([d[:1], d]), np.concatenate([d, d[-1:]])
        m = a + b
        m /= np.maximum(np.linalg.norm(m, axis=1, keepdims=True), 1e-9)
        k = width / 2 / np.maximum(np.abs(np.sum(m * b, 1)), .35)[:, None]
        n = np.stack([-m[:, 1], m[:, 0]], 1) * k
        if closed:
            return self.shape([p + n, (p - n)[::-1]], color, alpha)
        return self.shape([np.concatenate([p + n, (p - n)[::-1]])], color, alpha)

    def tick(self, angle, r0, r1, width, color, x=0., y=0., taper=1.):
        """Radial mark at a clock angle."""
        t = math.radians(angle)
        d, s = np.array([math.sin(t), math.cos(t)]), np.array([math.cos(t), -math.sin(t)]) * width / 2
        return self.shape([np.array([d * r0 - s * taper, d * r0 + s * taper, d * r1 + s, d * r1 - s]) + (x, y)], color)

    def text(self, s, x, y, size, color, font='sans', align='c', track=0., sx=1., skew=0., turn=0., alpha=1., fit=None):
        """One line. size: capital height in mm. (x, y) is the middle of the capitals at the aligned end.
        fit: squeeze to this width at most."""
        g = glyphs(s, font, track)
        if not g:
            return self
        b = np.concatenate(g)
        lo, hi = b[:, 0].min(), b[:, 0].max()
        w = (hi - lo) * size * sx
        k = size * sx * (min(1., fit / w) if fit else 1.)
        ox = {'c': (lo + hi) / 2, 'l': lo, 'r': hi}[align]
        c, q = math.cos(math.radians(turn)), math.sin(math.radians(turn))
        T = np.array([[c, q], [-q, c]])
        return self.shape([np.stack([(p[:, 0] - ox) * k + (p[:, 1] - .5) * size * skew, (p[:, 1] - .5) * size], 1) @ T + (x, y) for p in g], color, alpha)

    def lines(self, rows, x, y, size, color, lead=1.6, **kw):
        """Several lines, the first at y."""
        for i, s in enumerate(rows):
            self.text(s, x, y - i * size * lead, size, color, **kw)
        return self

    def curved(self, s, r, angle, size, color, font='sans', x=0., y=0., track=0., sx=1., inward=False, alpha=1.):
        """Text along a circle of radius r (middle of the capitals), centred on a clock angle. inward: feet outside."""
        g = glyphs(s, font, track)
        b = np.concatenate(g)
        mid = (b[:, 0].min() + b[:, 0].max()) / 2
        out = []
        for p in g:
            c = (p[:, 0].min() + p[:, 0].max()) / 2                 # keep every letter rigid
            h = -1 if inward else 1
            a = math.radians(angle) + h * (c - mid) * size * sx / r
            u, v = np.array([math.cos(a), -math.sin(a)]) * h, np.array([math.sin(a), math.cos(a)]) * h
            o = np.array([math.sin(a), math.cos(a)]) * r
            out.append(o + (p[:, :1] - c) * size * sx * u + (p[:, 1:] - .5) * size * v + (x, y))
        return self.shape(out, color, alpha)

    def pixels(self):
        """(H, W, 4) bytes, sRGB with straight alpha, first row on top."""
        a = self.a[..., None]
        rgb = np.where(a > 1e-4, self.rgb / np.maximum(a, 1e-4), 0)
        return np.round(np.concatenate([srgb(rgb), np.clip(a, 0, 1)], 2) * 255).astype(np.uint8)


def _circle(x, y, r, n=None):
    n = n or int(min(256, max(24, r * 10)))
    t = np.linspace(0, 2 * math.pi, n, endpoint=False)
    r = r / math.sqrt(math.sin(2 * math.pi / n) / (2 * math.pi / n))     # polygon of the same area
    return np.stack([x + r * np.cos(t), y + r * np.sin(t)], 1)


# ---- labels of one helm --------------------------------------------------------------------------------------

LABELS = {}


def label(name, canvas):
    """Keep a drawing under a name. The same name twice is the same print (near and far sets, port and starboard)."""
    if name not in LABELS:
        LABELS[name] = canvas() if callable(canvas) else canvas
    return name


def pack(names, size=None, pad=4):
    """Put labels into one power-of-two image. Returns bytes (H, W, 4) and {name: (u0, v0, u1, v1)} with v upwards."""
    items = sorted(dict.fromkeys(names), key=lambda n: (-LABELS[n].H, -LABELS[n].W, n))
    if not items:
        return None, {}
    area = sum((LABELS[n].W + 2 * pad) * (LABELS[n].H + 2 * pad) for n in items)
    W = size or 256
    while not size and (W * W < area * 1.02 or W < max(LABELS[n].W for n in items) + 2 * pad):
        W *= 2
    while True:
        spots, H = _shelves(items, W, pad)
        if H <= W or size:
            break
        W *= 2
    H2 = 64
    while H2 < H:
        H2 *= 2
    img = np.zeros((H2, W, 4), np.uint8)
    boxes = {}
    for n in items:
        x, y = spots[n]
        px = np.pad(LABELS[n].pixels(), ((pad, pad), (pad, pad), (0, 0)), 'edge')    # bleed for the mip levels
        img[y:y + px.shape[0], x:x + px.shape[1]] = px
        c = LABELS[n]
        boxes[n] = ((x + pad) / W, 1 - (y + pad + c.H) / H2, (x + pad + c.W) / W, 1 - (y + pad) / H2)
    return img, boxes


def _shelves(items, W, pad):
    """Bottom-left packing on a skyline."""
    sky, spots = [(0, 0, W)], {}
    for n in items:
        w, h = LABELS[n].W + 2 * pad, LABELS[n].H + 2 * pad
        best = None
        for i, (x, _, _) in enumerate(sky):
            if x + w > W:
                break
            top, j, left = 0, i, w
            while left > 0:
                top = max(top, sky[j][1])
                left -= sky[j][2] if sky[j][0] + sky[j][2] <= x + w else left
                j += 1
            if best is None or (top + h, x) < best[:2]:
                best = (top + h, x, top)
        y1, x, y = best
        spots[n] = (x, y)
        out = []
        for a, b, c in sky:
            if a + c <= x or a >= x + w:
                out.append((a, b, c))
            else:
                if a < x:
                    out.append((a, b, x - a))
                if a + c > x + w:
                    out.append((x + w, b, a + c - x - w))
        sky = sorted(out + [(x, y1, w)])
    return spots, max(b for _, b, _ in sky)
