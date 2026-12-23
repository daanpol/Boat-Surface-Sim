"""Leaf, twig and frond models for the card atlas, as plain numpy triangle soups.

Every model is built in card space, in metres:
    x  right on the card      y  up, away from the twig base      z  towards the viewer (out of the crown)

A Soup carries what the atlas needs per vertex: the albedo of the upper and of the lower side of the leaf, how much
light passes through, and roughness. Nothing here knows about Blender. atlas.py lays the soups out and renders them.

    leaf(...)      one blade: outline, fold along the midrib, bend along the length, midrib and margin colour
    rosette(...)   a whorl at a twig tip (mangrove, magnolia, oleander)
    twig(...)      a stem with leaves in alternate or opposite pairs, or needles
    bough(...)     many twigs on a dome that faces the viewer, for the far levels
"""
import math

import numpy as np

Z = np.array([0.0, 0.0, 1.0])
Y = np.array([0.0, 1.0, 0.0])
X = np.array([1.0, 0.0, 0.0])
WOOD = (0.105, 0.078, 0.055)


def unit(v):
    v = np.asarray(v, np.float64)
    n = np.linalg.norm(v)
    return v / n if n > 1e-9 else Z.copy()


def side_of(a):
    """Any unit vector at right angles to a."""
    b = Z if abs(a[2]) < 0.9 else X
    return unit(np.cross(a, b))


def spin(v, axis, angle):
    axis = unit(axis)
    c, s = math.cos(angle), math.sin(angle)
    return v * c + np.cross(axis, v) * s + axis * float(np.dot(axis, v)) * (1 - c)


class Soup:
    """Quads with per-vertex albedo (top, back) and aux (light passing through, roughness, wood)."""

    def __init__(self):
        self.parts = []
        self.count = 0

    def add(self, pos, quads, top, back, aux):
        n = len(pos)
        self.parts.append((np.asarray(pos, np.float32), np.asarray(quads, np.int32) + self.count,
                           np.broadcast_to(np.asarray(top, np.float32), (n, 3)),
                           np.broadcast_to(np.asarray(back, np.float32), (n, 3)),
                           np.broadcast_to(np.asarray(aux, np.float32), (n, 3))))
        self.count += n

    def merge(self, other, origin=(0, 0, 0), basis=None, scale=1.0, tint=(1, 1, 1)):
        """Append a copy of another soup: basis columns are the images of x, y and z."""
        if not other.count:
            return
        pos, quads, top, back, aux = other.arrays()
        if basis is not None:
            pos = pos @ np.asarray(basis, np.float64).T
        self.add(pos * scale + np.asarray(origin), quads, top * np.asarray(tint), back * np.asarray(tint), aux)

    def arrays(self):
        if not self.parts:
            return (np.zeros((0, 3)), np.zeros((0, 4), np.int32)) + (np.zeros((0, 3)),) * 3
        return tuple(np.concatenate([p[i] for p in self.parts]) for i in range(5))


# ---------------------------------------------------------------------------------------------- outlines (0..1 -> 0..1)

def elliptic(t, a=0.75, b=0.8):
    return np.sin(np.pi * np.clip(t, 0, 1) ** a) ** b


def lance(t):
    return np.sin(np.pi * np.clip(t, 0, 1) ** 0.8) ** 1.15


def ovate(t):
    return np.clip(np.sin(np.pi * np.clip(t, 0, 1) ** 0.62), 0, 1) ** 0.85


def obovate(t):
    return np.clip(np.sin(np.pi * np.clip(t, 0, 1) ** 1.25), 0, 1) ** 0.75


def disc(t):
    return np.sqrt(np.clip(1 - (2 * t - 1) ** 2, 0, 1)) ** 0.9


def deltoid(t):
    return np.clip(np.minimum(t / 0.16, 1), 0, 1) ** 0.6 * np.clip(1 - np.clip((t - 0.2) / 0.8, 0, 1) ** 1.25, 0, 1)


def oaklobes(t):
    return np.clip(obovate(t) * (0.74 + 0.30 * np.cos(2 * np.pi * 3.6 * t + 0.6)), 0, 1.2)


def chestnut(t):
    return lance(t) * (1 + 0.10 * (((t * 13) % 1) - 0.5))


def strap(t):
    return np.clip(np.minimum(t / 0.05, 1), 0, 1) * np.clip(1 - np.clip((t - 0.35) / 0.65, 0, 1) ** 1.6, 0, 1)


COLS = np.array([-1, -0.55, -0.10, 0, 0.10, 0.55, 1.0])
NARROW = np.array([-1.0, 0.0, 1.0])


def grid_quads(rows, cols):
    i, j = np.meshgrid(np.arange(rows - 1), np.arange(cols - 1), indexing='ij')
    a = (i * cols + j).ravel()
    return np.stack([a, a + 1, a + cols + 1, a + cols], axis=1)


def leaf(soup, o, axis, normal, L, W, shape=elliptic, top=(0.06, 0.12, 0.03), back=(0.12, 0.18, 0.07), rib=1.7,
         margin=1.0, fold=0.35, bend=0.5, twist=0.0, petiole=0.0, light=1.0, rough=0.42, rows=9, narrow=False,
         tip=None, wave=0.0, phase=0.0):
    """One blade. axis: towards the tip. normal: the upper side. bend: how far the tip turns down (radians)."""
    a = unit(axis)
    n = unit(np.asarray(normal) - a * float(np.dot(a, normal)))
    s = np.cross(a, n)
    cols = NARROW if narrow else COLS
    t = np.linspace(0, 1, rows)
    k = bend if abs(bend) > 1e-3 else 1e-3
    along = L * np.sin(k * t) / k
    down = L * (1 - np.cos(k * t)) / k
    half = 0.5 * W * shape(t)
    cf, sf = math.cos(fold), math.sin(fold)
    T, U = np.meshgrid(t, cols, indexing='ij')
    H = half[:, None]
    roll = twist * T
    lift = H * np.abs(U) * sf + wave * W * np.sin(T * 9 + phase) * np.abs(U)
    across = H * U * cf
    x = across * np.cos(roll) - lift * np.sin(roll)
    z = across * np.sin(roll) + lift * np.cos(roll)
    o = np.asarray(o, np.float64) + a * petiole
    pos = (o + a[None, None] * along[:, None, None] + n[None, None] * (z - down[:, None])[..., None]
           + s[None, None] * x[..., None]).reshape(-1, 3)
    c = np.asarray(top, np.float64)
    ribbed = np.exp(-(U / 0.16) ** 2)
    shade = (1 + (rib - 1) * ribbed * (1 - 0.55 * T)) * (1 + (margin - 1) * np.abs(U) ** 3)
    ct = c[None, None] * shade[..., None]
    cb = np.asarray(back, np.float64)[None, None] * (1 + 0.35 * ribbed)[..., None]
    if tip is not None:
        g = np.clip((T - 0.55) / 0.45, 0, 1)[..., None] ** 1.5
        ct = ct * (1 - g) + np.asarray(tip) * g
    aux = np.stack([light * (1 - 0.5 * ribbed), np.full_like(T, rough), np.zeros_like(T)], axis=-1)
    soup.add(pos, grid_quads(rows, len(cols)), ct.reshape(-1, 3), cb.reshape(-1, 3), aux.reshape(-1, 3))


def stem(soup, pts, r0, r1, color=WOOD, light=0.0, rough=0.8, sides=6):
    """A round stem along a polyline."""
    pts = np.asarray(pts, np.float64)
    n = len(pts)
    d = np.gradient(pts, axis=0)
    d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
    b = side_of(d[0])
    rings = []
    for i in range(n):
        b = unit(b - d[i] * float(np.dot(b, d[i])))
        c = np.cross(d[i], b)
        r = r0 + (r1 - r0) * i / max(n - 1, 1)
        w = np.linspace(0, 2 * np.pi, sides + 1)
        rings.append(pts[i] + r * (np.cos(w)[:, None] * b + np.sin(w)[:, None] * c))
    soup.add(np.concatenate(rings), grid_quads(n, sides + 1), color, color, (light, rough, 1))


def curve(p, d, L, bend=(0, 0, 0), steps=8, wobble=0.0, rng=None):
    """Polyline of length L that starts along d and is pulled towards bend (a direction times radians per length)."""
    pts = [np.asarray(p, np.float64)]
    d = unit(d)
    for _ in range(steps):
        d = unit(d + np.asarray(bend, np.float64) / steps + (rng.normal(0, wobble, 3) / steps if wobble else 0))
        pts.append(pts[-1] + d * L / steps)
    return np.array(pts)


def at(pts, t):
    x = np.clip(t, 0, 1) * (len(pts) - 1)
    i = min(int(x), len(pts) - 2)
    return pts[i] + (pts[i + 1] - pts[i]) * (x - i), unit(pts[i + 1] - pts[i])


class Look:
    """Colour of one species' leaves, with the spread between single leaves."""

    def __init__(self, top, back=None, spread=0.16, hue=0.10, old=0.03, old_color=(0.30, 0.20, 0.035), young=0.0,
                 young_color=(0.17, 0.24, 0.05), light=1.0, rough=0.42, rib=1.6):
        self.top = np.asarray(top, np.float64)
        self.back = np.asarray(back if back is not None else self.top * np.array([1.7, 1.45, 2.0]), np.float64)
        self.spread, self.hue, self.old, self.young = spread, hue, old, young
        self.old_color, self.young_color = np.asarray(old_color), np.asarray(young_color)
        self.light, self.rough, self.rib = light, rough, rib

    def pick(self, rng):
        v = math.exp(rng.normal(0, self.spread))
        h = rng.normal(0, self.hue)
        k = v * np.array([1 + 1.1 * h, 1 + 0.15 * h, 1 - 0.9 * h])
        top, back = self.top * k, self.back * k
        x = rng.random()
        if x < self.old:
            m = rng.uniform(0.5, 1)
            top = top * (1 - m) + self.old_color * m
            back = back * (1 - m) + self.old_color * 1.1 * m
        elif x < self.old + self.young:
            m = rng.uniform(0.4, 1)
            top = top * (1 - m) + self.young_color * m
            back = back * (1 - m) + self.young_color * 1.2 * m
        return dict(top=np.clip(top, 0.002, 0.9), back=np.clip(back, 0.002, 0.9), rib=self.rib, light=self.light,
                    rough=self.rough)


def rosette(soup, rng, p, d, look, count, L, W, shape=elliptic, open_angle=(35, 80), bend=0.5, fold=0.3, petiole=0.012,
            rows=9, jitter=0.12, **kw):
    """Leaves around a twig tip. The young inner leaves stand up, the outer ones lie open."""
    d = unit(d)
    u = side_of(d)
    v = np.cross(d, u)
    turn = rng.uniform(0, 2 * np.pi)
    for i in range(count):
        f = (i + 0.5) / count
        az = turn + i * 2.39996 + rng.normal(0, 0.15)
        al = math.radians(open_angle[0] + (open_angle[1] - open_angle[0]) * f ** 0.8 + rng.normal(0, 7))
        r = u * math.cos(az) + v * math.sin(az)
        a = d * math.cos(al) + r * math.sin(al)
        n = d * math.sin(al) - r * math.cos(al)
        n = spin(n, a, rng.normal(0, 0.25))
        size = (0.62 + 0.38 * min(1, f * 1.7)) * math.exp(rng.normal(0, jitter))
        leaf(soup, p - d * 0.02 * f * L * 8 * 0.5, a, n, L * size, W * size, shape, bend=bend * rng.uniform(0.4, 1.4),
             fold=fold, petiole=petiole, rows=rows, twist=rng.normal(0, 0.25), **look.pick(rng), **kw)


def leafy_twig(soup, rng, pts, look, step, L, W, shape=elliptic, pairs=False, angle=55, face=Z, start=0.08, bend=0.5,
               fold=0.3, petiole=0.012, taper=0.3, terminal=True, rows=9, tilt=0.45, droop=0.0, wood=WOOD, r0=0.003, **kw):
    """Leaves along a stem, alternate or in pairs, their upper sides turned towards `face`."""
    length = float(np.sum(np.linalg.norm(np.diff(pts, axis=0), axis=1)))
    stem(soup, pts, r0, r0 * 0.4, wood, sides=5)
    n = max(2, int(length * (1 - start) / step))
    for i in range(n):
        t = start + (1 - start) * (i + rng.uniform(0.25, 0.75)) / n
        p, d = at(pts, t)
        s = np.cross(d, unit(np.asarray(face, np.float64)))
        s = unit(s) if np.linalg.norm(s) > 0.1 else side_of(d)
        for q in ((1, -1) if pairs else (1 if i % 2 else -1,)):
            an = math.radians(angle + rng.normal(0, 10))
            a = unit(d * math.cos(an) + s * q * math.sin(an) + rng.normal(0, 0.16, 3) - Y * droop)
            m = unit(np.asarray(face) + rng.normal(0, tilt, 3))
            k = (1 - taper * t) * math.exp(rng.normal(0, 0.12))
            leaf(soup, p, a, m, L * k, W * k, shape, bend=bend * rng.uniform(0.3, 1.5), fold=fold, petiole=petiole,
                 twist=rng.normal(0, 0.3), rows=rows, **look.pick(rng), **kw)
    if terminal:
        p, d = at(pts, 1.0)
        leaf(soup, p, d - Y * droop, unit(np.asarray(face) + rng.normal(0, tilt * 0.6, 3)), L * 0.8, W * 0.8, shape,
             bend=bend, fold=fold, petiole=petiole, rows=rows, **look.pick(rng), **kw)


def needles(soup, rng, pts, look, step, L, W, spread=70, start=0.02, flat=0.0, up=0.0, wood=WOOD, r0=0.0025, taper=0.35,
            forward=0.35, face=Z, clump=1):
    """Needles all round a stem. flat: 0 bottle brush .. 1 combed into the card plane."""
    length = float(np.sum(np.linalg.norm(np.diff(pts, axis=0), axis=1)))
    stem(soup, pts, r0, r0 * 0.5, wood, sides=5)
    n = max(3, int(length * (1 - start) / step))
    face = unit(face)
    for i in range(n):
        t = start + (1 - start) * (i + rng.random()) / n
        p, d = at(pts, t)
        u = np.cross(d, face)
        u = unit(u) if np.linalg.norm(u) > 0.1 else side_of(d)
        v = np.cross(u, d)
        for _ in range(clump):
            az = rng.uniform(0, 2 * np.pi)
            r = unit(u * math.cos(az) + v * math.sin(az) * (1 - flat))
            an = math.radians(spread + rng.normal(0, 9))
            a = unit(d * (math.cos(an) + forward) + r * math.sin(an) + Y * up)
            m = unit(face + rng.normal(0, 0.4, 3))
            k = (1 - taper * t) * math.exp(rng.normal(0, 0.12))
            leaf(soup, p, a, m, L * k, W, strap, fold=0.15, bend=rng.normal(0.15, 0.2), rows=4, narrow=True,
                 **look.pick(rng))


def frame(d, face=Z):
    """Basis (columns x, y, z) that maps card space onto a twig pointing along d with its front towards face."""
    y = unit(d)
    x = np.cross(y, unit(face))
    x = unit(x) if np.linalg.norm(x) > 1e-3 else side_of(y)
    return np.stack([x, y, np.cross(x, y)], axis=1)


def poisson(rng, count, inside, tries=40):
    """Roughly even points in the unit square that pass `inside`, by best candidate."""
    pts = []
    for _ in range(count):
        best, far = None, -1
        for _ in range(tries):
            q = rng.uniform(-1, 1, 2)
            if not inside(q):
                continue
            d = min((np.hypot(*(q - p)) for p in pts), default=9)
            if d > far:
                best, far = q, d
        if best is not None:
            pts.append(best)
    return np.array(pts)


def blob(rng, wobble=0.16, power=2.4):
    """A soft, irregular outline inside the unit square."""
    k = [(n, rng.uniform(0, 2 * np.pi), wobble * rng.uniform(0.4, 1) / math.sqrt(n - 1)) for n in (2, 3, 4, 5, 7)]

    def inside(q):
        a = math.atan2(q[1], q[0])
        r = 0.86 * (1 + sum(w * math.sin(n * a + f) for n, f, w in k))
        return (abs(q[0]) ** power + abs(q[1]) ** power) ** (1 / power) < r
    return inside


def bough(rng, twigs, count, size, twig_scale=1.0, dome=0.45, lean=0.75, up=0.25, radial=0.8, wood=WOOD, spread=0.12,
          sides=8, aspect=1.0):
    """A branch as it grows: a main stem, side branches with gaps between them, twigs along each and one at every tip.

    The gaps matter more than anything else here. A card filled evenly has a round edge, and a crown made of such
    cards looks like a heap of cabbages. count: twigs in all. dome: how far the middle stands out."""
    out = Soup()
    H = size
    main = curve((0, -0.44 * H, -0.12 * H), unit(Y + X * rng.normal(0, 0.10)), 0.74 * H, (rng.normal(0, 0.35), 0, 0), 12, 0.10, rng)
    stem(out, main, 0.0075 * H, 0.0030 * H, wood, sides=5)
    arms = [(main, 0.85, 0.40)]
    for i in range(sides):
        t = 0.02 + 0.80 * (i + rng.uniform(0.15, 0.85)) / sides
        p, d = at(main, t)
        q = 1 if i % 2 else -1
        an = math.radians(rng.uniform(46, 74) * (1 - 0.30 * t))
        L = H * rng.uniform(0.30, 0.50) * (1.12 - 0.65 * t)
        dd = unit(d * math.cos(an) + X * q * math.sin(an) * aspect + Z * rng.uniform(-0.15, 0.75) * dome * 2)
        arm = curve(p, dd, L, (0, 0.35 * (up + 0.3), 0), 7, 0.25, rng)
        stem(out, arm, 0.0042 * H, 0.0020 * H, wood, sides=4)
        arms.append((arm, L / H, 0.18))
    weight = np.array([L for _, L, _ in arms])
    share = np.maximum(2, np.round(count * weight / weight.sum()).astype(int))
    for (arm, L, first), n in zip(arms, share):
        for k in range(n):
            t = 1.0 if k == 0 else first + (1 - first) * (k - rng.uniform(0.1, 0.9)) / max(1, n - 1)
            p, d = at(arm, min(1.0, max(first, t)))
            q = 1 if k % 2 else -1
            across = unit(np.cross(d, Z))
            turn_out = 0.0 if k == 0 else rng.uniform(0.35, 1.0) * q * radial
            axis = unit(d + across * turn_out + Z * lean * rng.uniform(-0.25, 0.9) + Y * up * 0.4 + rng.normal(0, 0.12, 3))
            face = unit(Z + rng.normal(0, 0.30, 3))
            deep = rng.random() < 0.28          # some twigs hang behind the branch and stay dark
            tint = math.exp(rng.normal(0, spread)) * (0.78 if deep else 1.0)
            out.merge(twigs[int(rng.integers(len(twigs)))], p + axis * 0.34 * twig_scale * TWIG * H - Z * (0.20 * H if deep else 0),
                      frame(axis, face), twig_scale * rng.uniform(0.60, 0.92), (tint,) * 3)
    return out


TWIG = 0.40          # length of a twig as a share of its bough: from_twigs() makes tiles with that ratio
