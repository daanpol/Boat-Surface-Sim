"""The tiles of the leaf card atlas: which plant part each one shows, how wide it is in metres, and how it grows.

TILES maps a name to Tile(cells wide, cells high, width in metres, builder). One cell is 256 pixels. A builder returns
a leafkit.Soup in card space whose twig base sits at (0, -height/2). Two tiles belong to most broadleaved plants: the
single twig for the near level and the bough (many twigs on a dome) for the far ones.
"""
import math

import numpy as np

import leafkit as lk
from leafkit import Look, Soup, X, Y, Z, at, curve, leaf, leafy_twig, needles, rosette, spin, stem, unit

strap = lk.strap


class Tile:
    def __init__(self, w, h, width, build):
        self.w, self.h, self.width, self.build = w, h, width, build
        self.height = width * h / w


TILES = {}


def tile(name, w, h, width):
    def keep(fn):
        TILES[name] = Tile(w, h, width, fn)
        return fn
    return keep


# ------------------------------------------------------------------------------------------------ colours (linear albedo)

MANGROVE = Look((0.066, 0.142, 0.020), (0.170, 0.240, 0.060), spread=0.17, hue=0.09, old=0.045,
                old_color=(0.42, 0.34, 0.03), young=0.10, young_color=(0.15, 0.25, 0.035), rough=0.34, rib=1.55)
BLACKMANGROVE = Look((0.052, 0.096, 0.034), (0.165, 0.190, 0.115), spread=0.15, hue=0.07, old=0.02, rough=0.5)
SEAGRAPE = Look((0.060, 0.120, 0.026), (0.105, 0.170, 0.055), spread=0.16, hue=0.09, old=0.025,
                old_color=(0.30, 0.09, 0.02), young=0.05, young_color=(0.16, 0.17, 0.05), rough=0.38, rib=1.9)
GUMBO = Look((0.056, 0.128, 0.024), (0.110, 0.190, 0.055), spread=0.15, hue=0.08, old=0.02, young=0.10, rough=0.40)
HEDGE = Look((0.036, 0.088, 0.018), (0.085, 0.145, 0.045), spread=0.18, hue=0.08, old=0.01, young=0.14,
             young_color=(0.13, 0.22, 0.045), rough=0.33)
CASUARINA = Look((0.078, 0.098, 0.040), (0.095, 0.115, 0.052), spread=0.16, hue=0.07, old=0.05,
                 old_color=(0.17, 0.12, 0.06), rough=0.65, light=0.7)
FIR = Look((0.026, 0.058, 0.026), (0.060, 0.095, 0.070), spread=0.16, hue=0.07, old=0.01, young=0.06,
           young_color=(0.075, 0.130, 0.035), rough=0.55, light=0.45)
CEDAR = Look((0.044, 0.082, 0.022), (0.075, 0.110, 0.050), spread=0.14, hue=0.08, old=0.04,
             old_color=(0.20, 0.10, 0.03), rough=0.6, light=0.5)
MAPLE = Look((0.068, 0.138, 0.023), (0.120, 0.190, 0.065), spread=0.17, hue=0.10, old=0.03,
             old_color=(0.33, 0.20, 0.03), rough=0.45, rib=1.5)
LEATHER = Look((0.026, 0.070, 0.017), (0.150, 0.145, 0.075), spread=0.17, hue=0.07, old=0.02, young=0.08, rough=0.27)
POPLAR = Look((0.058, 0.125, 0.026), (0.115, 0.180, 0.080), spread=0.16, hue=0.09, old=0.04,
              old_color=(0.38, 0.30, 0.03), rough=0.38)
WILLOW = Look((0.075, 0.135, 0.033), (0.140, 0.195, 0.100), spread=0.14, hue=0.08, old=0.05,
              old_color=(0.35, 0.29, 0.05), rough=0.45)
ITCYPRESS = Look((0.021, 0.045, 0.017), (0.030, 0.058, 0.024), spread=0.16, hue=0.07, old=0.02, young=0.05,
                 young_color=(0.055, 0.095, 0.030), rough=0.6, light=0.3)
PINE = Look((0.042, 0.082, 0.022), (0.055, 0.095, 0.034), spread=0.15, hue=0.08, old=0.03,
            old_color=(0.22, 0.14, 0.05), rough=0.5, light=0.5)
OLIVE = Look((0.060, 0.082, 0.040), (0.190, 0.210, 0.160), spread=0.14, hue=0.05, old=0.02, rough=0.45, light=0.7)
CHESTNUT = Look((0.058, 0.122, 0.022), (0.105, 0.170, 0.060), spread=0.16, hue=0.09, old=0.03, young=0.05, rough=0.4)
OAK = Look((0.052, 0.104, 0.022), (0.095, 0.150, 0.055), spread=0.17, hue=0.09, old=0.02, young=0.05, rough=0.45)
OLEANDER = Look((0.044, 0.096, 0.026), (0.090, 0.145, 0.060), spread=0.14, hue=0.06, old=0.02, rough=0.4, rib=1.9)
SWAMPCYPRESS = Look((0.070, 0.125, 0.030), (0.090, 0.150, 0.045), spread=0.15, hue=0.09, old=0.05,
                    old_color=(0.26, 0.14, 0.04), rough=0.6)
LIVEOAK = Look((0.034, 0.072, 0.017), (0.120, 0.140, 0.085), spread=0.18, hue=0.07, old=0.03, young=0.07, rough=0.36)
PALM = Look((0.056, 0.108, 0.022), (0.085, 0.140, 0.040), spread=0.13, hue=0.08, old=0.0, rough=0.33, rib=1.5)
FANPALM = Look((0.048, 0.094, 0.028), (0.080, 0.130, 0.050), spread=0.12, hue=0.06, old=0.0, rough=0.38, rib=1.4)
REED = Look((0.085, 0.135, 0.040), (0.095, 0.150, 0.050), spread=0.16, hue=0.09, old=0.16,
            old_color=(0.33, 0.25, 0.12), rough=0.5)
SAWGRASS = Look((0.105, 0.125, 0.050), (0.115, 0.140, 0.060), spread=0.18, hue=0.08, old=0.30,
                old_color=(0.36, 0.27, 0.14), rough=0.5)
DUNEGRASS = Look((0.130, 0.160, 0.070), (0.140, 0.170, 0.080), spread=0.16, hue=0.07, old=0.28,
                 old_color=(0.42, 0.33, 0.18), rough=0.5)
LAWN = Look((0.070, 0.130, 0.028), (0.080, 0.145, 0.036), spread=0.18, hue=0.10, old=0.14,
            old_color=(0.30, 0.24, 0.10), rough=0.5)
MOSS = (0.082, 0.098, 0.078)


# ------------------------------------------------------------------------------------------------ helpers

def side_twigs(rng, main, count, L, angle=48, start=0.12, bend=(0, 0, 0), lift=0.25, shrink=0.45, wobble=0.3):
    """Stems that leave the main one left and right."""
    out = []
    for i in range(count):
        t = start + (0.94 - start) * (i + rng.uniform(0.2, 0.8)) / count
        p, d = at(main, t)
        q = 1 if i % 2 else -1
        a = math.radians(angle + rng.normal(0, 8))
        s = np.cross(d, Z)
        dd = unit(d * math.cos(a) + unit(s) * q * math.sin(a) + Z * rng.uniform(-0.1, 1) * lift)
        out.append(curve(p, dd, L * (1 - shrink * t) * rng.uniform(0.8, 1.15), bend, 7, wobble, rng))
    return out


def fill(rng, width, count, reach=0.44, **shape):
    """Even, slightly irregular points over the tile, each with the direction away from its foot."""
    pts = lk.poisson(rng, count, lk.blob(rng, **shape)) * reach * width
    out = []
    for q in pts:
        r = np.hypot(*q) / (reach * width)
        away = unit(np.array([q[0], q[1] + 0.25 * width, 0]))
        out.append((np.array([q[0], q[1], 0.10 * width * (1 - r * r)]), away, r))
    return out


def feed(soup, width, p, radius=0.0035, color=lk.WOOD):
    """A thin stem from the foot of the tile to a leaf cluster, behind the leaves."""
    foot = np.array([0, -0.49 * width, -0.12 * width])
    t = np.linspace(0, 1, 8)[:, None]
    mid = np.array([p[0] * 0.25, p[1] * 0.4 - 0.12 * width, -0.13 * width])
    stem(soup, (1 - t) ** 2 * foot + 2 * t * (1 - t) * mid + t * t * p, radius * 1.6, radius * 0.7, color, sides=5)


def rosettes(rng, look, width, count, leaves, L, W, shape, face=0.62, **kw):
    """Whorls of leaves spread over the tile, seen from outside the crown."""
    s = Soup()
    for p, away, r in fill(rng, width, count):
        feed(s, width, p)
        d = unit(Z * face + away * (1 - face) * (0.4 + r) + rng.normal(0, 0.16, 3))
        rosette(s, rng, p, d, look, int(rng.integers(*leaves)), L, W, shape, **kw)
    return s


def sprays(rng, width, count, L, grow, lift=0.35, bend=(0, 0.12, 0.1), **shape):
    """Short leafy shoots spread evenly over the tile. grow(soup, stem) puts the leaves on."""
    s = Soup()
    for p, away, r in fill(rng, width, count, **shape):
        foot = p - away * L * 0.45
        feed(s, width, foot)
        grow(s, curve(foot, unit(away + Z * lift * (1 - r)), L * rng.uniform(0.85, 1.15), bend, 7, 0.25, rng))
    return s


def variants(fn, seeds):
    return [fn(np.random.default_rng(k)) for k in seeds]


def from_twigs(name, twig, width, bough, seeds, count, scale=0.85, **kw):
    """Register the near tile (one twig) and the far tile (a bough made of the same twigs)."""
    TILES[name + '_twig'] = Tile(1, 1, width, twig)
    TILES[name + '_bough'] = Tile(1, 1, bough, lambda rng: lk.bough(rng, variants(twig, seeds), count, bough, scale, **kw))


def tuft(rng, look, count, H, spread, width, base=0.10, stalks=0, stalk=None, lean=0.9, rows=9, floor=0.0):
    """Blades from one foot, straight in the middle, arching outwards at the sides."""
    s = Soup()
    for _ in range(count):
        f = rng.uniform(-1, 1)
        L = H * rng.uniform(0.55, 1.0) * (1 - 0.25 * abs(f))
        a = unit(np.array([f * spread, 1, rng.normal(0, 0.25)]))
        p = np.array([f * base * H + rng.normal(0, 0.01), -0.5 * H + floor, rng.normal(0, 0.04)])
        n = unit(np.array([math.copysign(1, f) * -0.35, 0.1, 1]) + rng.normal(0, 0.25, 3))
        side = np.array([math.copysign(1, f), 0, 0])
        leaf(s, p, a, n, L, width * rng.uniform(0.7, 1.2), strap, fold=0.3, bend=0.1, rows=rows, narrow=True, **look.pick(rng))
        v = s.parts[-1][0]
        t = np.repeat(np.linspace(0, 1, rows), 3)
        w = lean * abs(f) * rng.uniform(0.3, 1.3)
        v += np.outer(t ** 2.2 * L * 0.55 * w, side) - np.outer(t ** 3 * L * 0.42 * w, Y)
    for i in range(stalks):
        stalk(s, rng, i)
    return s


# ------------------------------------------------------------------------------------------------ Florida Keys

def mangrove_twig(rng):
    return rosettes(rng, MANGROVE, 0.62, 12, (8, 13), 0.105, 0.052, lk.elliptic, open_angle=(28, 84), bend=0.45, fold=0.28)


from_twigs('mangrove', mangrove_twig, 0.62, 1.45, (11, 12, 13, 14), 24, 0.86, dome=0.5)


def lance_twig(rng, look=BLACKMANGROVE, L=0.078, W=0.025, width=0.50, count=15):
    return sprays(rng, width, count, width * 0.36, lambda s, c: leafy_twig(
        s, rng, c, look, 0.027, L, W, lk.lance, pairs=True, angle=46, face=unit(Z + Y * 0.3), taper=0.25, fold=0.35))


from_twigs('lance', lance_twig, 0.50, 1.25, (21, 22, 23, 24), 24, 0.88, dome=0.5)


def palm_leaflet(t):
    return np.clip(np.minimum((t + 0.02) / 0.10, 1), 0, 1) ** 0.7 * np.clip(1 - np.clip((t - 0.25) / 0.75, 0, 1) ** 1.5, 0, 1)


@tile('coco_side', 4, 1, 4.4)
def _(rng, length=4.4, reach=1.08, count=74, sweep=(62, 28), width=0.044):
    # One side of a feather palm leaf: the midrib along the lower edge, base at the left, leaflets up the card.
    s = Soup()
    x0 = -0.49 * length
    rib = np.stack([np.linspace(x0, -x0, 20), np.full(20, -0.47 * reach), np.zeros(20)], axis=1)
    stem(s, rib, 0.016, 0.004, (0.21, 0.22, 0.07), light=0.15, rough=0.4)
    for i in range(count):
        t = 0.05 + 0.945 * (i + rng.uniform(-0.2, 0.2)) / count
        L = reach * (0.30 + 0.70 * math.sin(math.pi * min(1, 0.12 + 0.80 * t)) ** 0.7) * (0.98 - max(0.0, t - 0.8) * 2.0)
        an = math.radians(sweep[0] + (sweep[1] - sweep[0]) * t + rng.normal(0, 3.5))
        a = np.array([math.cos(an), math.sin(an), rng.normal(0, 0.10)])
        p = np.array([x0 + length * 0.98 * t, -0.47 * reach, 0])
        leaf(s, p, a, unit(Z + rng.normal(0, 0.28, 3)), L * rng.uniform(0.92, 1.05), width * (1 - 0.35 * t), palm_leaflet,
             fold=0.5, bend=rng.uniform(0.05, 0.5), twist=rng.normal(0, 0.25), rows=9,
             tip=(0.30, 0.22, 0.10) if rng.random() < 0.35 else None, **PALM.pick(rng))
    return s


def fan_segment(t):
    return np.clip(np.minimum((t + 0.05) / 0.45, 1), 0, 1) * np.clip(1 - np.clip((t - 0.45) / 0.55, 0, 1) ** 1.2, 0, 1)


@tile('fan_leaf', 2, 2, 1.45)
def _(rng, W=1.45):
    # Cabbage palm: a folded fan with a strong midrib, the outer halves of the segments hang in threads.
    s = Soup()
    hub = np.array([0, -0.30 * W, 0])
    stem(s, np.array([[0, -0.5 * W, 0], [0, -0.4 * W, 0.01], hub + Y * 0.22 * W]), 0.016, 0.006, (0.17, 0.20, 0.07), 0.1, 0.4)
    n = 46
    for i in range(n):
        f = (i + 0.5) / n * 2 - 1
        an = f * math.radians(128)
        q = 1 if i % 2 else -1
        root = hub + Y * 0.20 * W * (1 - abs(f)) ** 1.2
        L = W * (0.62 - 0.17 * abs(f) ** 2) * rng.uniform(0.9, 1.06)
        reach = abs(math.sin(an))
        if reach > 0.3:
            L = min(L, 0.48 * W / reach)
        leaf(s, root, np.array([math.sin(an), math.cos(an), 0.12 * q]), unit(Z + X * 0.25 * q), L, 0.058, fan_segment, fold=0.55,
             bend=0.25 + rng.uniform(0, 0.35), rows=11, tip=(0.20, 0.19, 0.10), **FANPALM.pick(rng))
    return s


def tropic_twig(rng, W=0.75):
    return sprays(rng, W, 15, W * 0.34, lambda s, c: leafy_twig(
        s, rng, c, GUMBO, 0.050, 0.092, 0.044, lk.ovate, pairs=True, angle=62, start=0.05, taper=0.1, tilt=0.35, droop=0.12,
        wood=(0.09, 0.11, 0.04), r0=0.002))


from_twigs('tropic', tropic_twig, 0.75, 1.7, (31, 32, 33, 34), 24, 0.84, dome=0.5)


def seagrape_twig(rng, W=0.85):
    return sprays(rng, W, 10, W * 0.40, lambda s, c: leafy_twig(
        s, rng, c, SEAGRAPE, 0.085, 0.165, 0.175, lk.disc, angle=62, face=unit(Z + Y * 0.45), taper=0.3, tilt=0.4, bend=0.35,
        fold=0.18, wave=0.03, r0=0.006))


from_twigs('seagrape', seagrape_twig, 0.85, 1.8, (41, 42, 43), 20, 0.84, dome=0.5)


@tile('casuarina', 1, 2, 0.85)
def _(rng, H=1.70):
    # Jointed green threads that hang from thin upright twigs.
    s = Soup()
    main = curve((0, -0.49 * H, 0), Y, H * 0.86, (rng.normal(0, 0.12), 0, 0), 12, 0.25, rng)
    stem(s, main, 0.007, 0.002)
    for c in side_twigs(rng, main, 34, 0.56, 46, 0.04, (0, 0.1, 0), 0.6, 0.35, 0.4) + [main[6:]]:
        stem(s, c, 0.0028, 0.0012)
        for _ in range(120):
            p, d = at(c, rng.uniform(0.02, 1.0))
            leaf(s, p, unit(d * 0.8 + rng.normal(0, 0.45, 3)), Z, rng.uniform(0.13, 0.27), 0.0050, strap, bend=0, fold=0.0,
                 rows=3, narrow=True, **CASUARINA.pick(rng))
            # Weight pulls the threads over.
            s.parts[-1][0][:, 1] -= 0.16 * np.repeat(np.linspace(0, 1, 3), 3) ** 2
    return s


@tile('bougainvillea', 1, 1, 0.75)
def _(rng, W=0.75):
    s = Soup()
    bract = Look((0.42, 0.020, 0.150), (0.48, 0.05, 0.22), spread=0.18, hue=0.10, old=0.05, old_color=(0.5, 0.16, 0.12),
                 rough=0.6, rib=1.15)
    green = Look((0.042, 0.100, 0.022), spread=0.17, rough=0.45)
    main = curve((0, -0.48 * W, 0), unit(Y + X * 0.15), W * 0.85, (0.2, -0.2, 0.2), 8, 0.3, rng)
    for c in [main] + side_twigs(rng, main, 8, W * 0.55, 48, 0.05, (0, -0.2, 0.2), 0.6):
        leafy_twig(s, rng, c, green, 0.040, 0.058, 0.036, lk.ovate, angle=55, taper=0.2, r0=0.003)
        for _ in range(9):
            p, d = at(c, rng.uniform(0.35, 1.0))
            m = unit(Z + rng.normal(0, 0.45, 3))
            q = p + m * 0.02 + rng.normal(0, 0.012, 3)
            u = lk.side_of(m)
            for k in range(3):
                a = spin(u, m, k * 2.094 + rng.uniform(0, 0.4))
                leaf(s, q, unit(a * 0.85 + m * 0.5), m, 0.040, 0.032, lk.ovate, bend=0.4, rows=5, narrow=True, **bract.pick(rng))
    return s


def hedge_twig(rng):
    s = Soup()
    c = curve((0, -0.09, 0), unit(Y + Z * 0.5), 0.19, (0, 0, 0.3), 6, 0.3, rng)
    leafy_twig(s, rng, c, HEDGE, 0.017, 0.050, 0.026, lk.elliptic, angle=52, face=unit(Z + Y * 0.5), taper=0.25, tilt=0.4, fold=0.4)
    return s


@tile('hedge', 1, 1, 0.62)
def _(rng, W=0.62):
    # Clipped shrubs are closed: a mat of twigs with a ragged rim, two layers deep.
    s, twigs = Soup(), variants(hedge_twig, (51, 52, 53, 54, 55))
    inside = lambda q: max(abs(q)) < 0.96 - 0.16 * math.sin(7 * q[0] + 5 * q[1]) * math.cos(4 * q[0] - 6 * q[1])
    for depth, count, tint in ((-0.10, 52, 0.72), (0.0, 62, 1.0)):
        for q in lk.poisson(rng, count, inside):
            axis = unit(np.array([q[0] * 0.7, q[1] * 0.7 + 0.35, 0.55]) + rng.normal(0, 0.28, 3))
            k = tint * math.exp(rng.normal(0, 0.14))
            s.merge(twigs[int(rng.integers(5))], np.array([q[0] * 0.44 * W, q[1] * 0.44 * W, depth * W]), lk.frame(axis, unit(Z + rng.normal(0, 0.25, 3))), rng.uniform(0.8, 1.1), (k,) * 3)
    return s


@tile('dunegrass', 1, 1, 1.05)
def _(rng):
    def plume(s, rng, i):
        c = curve((rng.uniform(-0.12, 0.12), -0.52, 0.02), unit(Y + X * rng.normal(0, 0.12)), rng.uniform(0.82, 1.0),
                  (rng.normal(0, 0.3), -0.1, 0), 10)
        stem(s, c, 0.003, 0.0015, (0.36, 0.29, 0.15), 0.2, 0.7)
        for _ in range(26):
            p, d = at(c, rng.uniform(0.74, 1.0))
            leaf(s, p, unit(d + X * rng.normal(0, 0.6) - Y * 0.5), Z, 0.035, 0.013, lk.elliptic, rows=4, narrow=True,
                 top=(0.44, 0.34, 0.17), back=(0.46, 0.36, 0.2), rough=0.7)
    return tuft(rng, DUNEGRASS, 110, 0.98, 0.42, 0.011, 0.12, 6, plume)


# ------------------------------------------------------------------------------------------------ Seattle

@tile('fir_bough', 1, 2, 0.75)
def _(rng, H=1.5):
    s = Soup()
    main = curve((0, -0.49 * H, 0), Y, H * 0.95, (rng.normal(0, 0.1), 0, -0.1), 12, 0.15, rng)
    needles(s, rng, main, FIR, 0.0034, 0.032, 0.0060, flat=0.5, r0=0.007, taper=0.2)
    for i in range(38):
        t = 0.03 + 0.93 * (i + 0.5) / 38
        p, d = at(main, t)
        q = 1 if i % 2 else -1
        L = 0.37 * math.sin(math.pi * min(1, 0.18 + 0.78 * t)) ** 0.8 * rng.uniform(0.8, 1.15) + 0.05
        an = math.radians(52 + rng.normal(0, 6))
        c = curve(p, unit(Y * math.cos(an) + X * q * math.sin(an) + Z * rng.normal(0, 0.18)), L, (0, 0.15, -0.35), 7, 0.2, rng)
        needles(s, rng, c, FIR, 0.0034, 0.030, 0.0058, flat=0.35, r0=0.003)
        for _ in range(int(L / 0.042)):
            b, e = at(c, rng.uniform(0.2, 0.85))
            g = curve(b, unit(e + X * rng.choice([-1, 1]) * 0.8 * rng.uniform(0.6, 1) + Y * 0.35), rng.uniform(0.06, 0.13), (0, 0, -0.5), 4)
            needles(s, rng, g, FIR, 0.0036, 0.028, 0.0058, flat=0.3, r0=0.002)
    return s


@tile('cedar_bough', 1, 2, 0.75)
def _(rng, H=1.5):
    # Flat fern-like sprays of scale leaves that hang from the bough.
    s = Soup()
    main = curve((0, -0.49 * H, 0), Y, H * 0.92, (rng.normal(0, 0.1), 0, -0.2), 12, 0.15, rng)
    stem(s, main, 0.007, 0.002)

    def fern(p, d, L, level):
        c = curve(p, d, L, (0, -0.25, -0.25), 7, 0.15, rng)
        leaf(s, p, d, Z, L, 0.0072, strap, bend=0.1, rows=5, narrow=True, **CEDAR.pick(rng))
        if not level:
            return
        n = int(L / (0.017 if level == 1 else 0.032))
        for i in range(n):
            t = 0.08 + 0.88 * (i + 0.5) / n
            b, e = at(c, t)
            a = spin(e, Z, (-1 if i % 2 else 1) * math.radians(42 + rng.normal(0, 6)))
            fern(b, unit(a + Z * rng.normal(0, 0.1)), L * (0.46 if level == 2 else 0.36) * (1.1 - 0.8 * t) + 0.012, level - 1)
    for i in range(30):
        t = 0.03 + 0.95 * (i + 0.5) / 30
        p, d = at(main, t)
        L = 0.40 * math.sin(math.pi * min(1, 0.2 + 0.76 * t)) ** 0.7 * rng.uniform(0.8, 1.1) + 0.05
        an = math.radians(56 + rng.normal(0, 7))
        fern(p, unit(Y * math.cos(an) + X * (1 if i % 2 else -1) * math.sin(an) + Z * rng.normal(0, 0.2)), L, 2)
    return s


def conifer_side(rng, H, look, shoot, count=34):
    """A bough from the side: the branch runs up the card, long shoots hang to the right, short ones stand to the left."""
    s = Soup()
    main = curve((-0.17 * H, -0.49 * H, 0), unit(Y + X * 0.10), H * 0.97, (-0.12, 0, 0), 12, 0.10, rng)
    stem(s, main, 0.009, 0.003)
    for i in range(count):
        t = 0.02 + 0.95 * (i + rng.uniform(0.2, 0.8)) / count
        p, d = at(main, t)
        body = math.sin(math.pi * min(1, 0.20 + 0.74 * t)) ** 0.7
        hang = i % 3 != 2
        L = H * (0.36 if hang else 0.15) * body * rng.uniform(0.72, 1.12) + 0.05
        an = math.radians((38 if hang else -34) + rng.normal(0, 9))
        start = unit(Y * math.cos(an) + X * math.sin(an) + Z * rng.normal(0, 0.3))
        shoot(s, curve(p, start, L, (0.95 if hang else -0.1, -0.25, 0), 8, 0.15, rng), L)
    return s


@tile('fir_side', 1, 2, 0.75)
def _(rng, H=1.5):
    def shoot(s, c, L):
        needles(s, rng, c, FIR, 0.0030, 0.031, 0.0062, flat=0.3, r0=0.003)
        for _ in range(int(L / 0.036)):
            b, e = at(c, rng.uniform(0.1, 0.9))
            g = curve(b, unit(e + rng.normal(0, 0.55, 3) + X * 0.25), rng.uniform(0.06, 0.14), (0.4, 0, 0), 4)
            needles(s, rng, g, FIR, 0.0036, 0.028, 0.0060, flat=0.3, r0=0.002)
    return conifer_side(rng, H, FIR, shoot)


@tile('cedar_side', 1, 2, 0.75)
def _(rng, H=1.5):
    def shoot(s, c, L):
        # Strings of flat scale leaves, forked twice.
        for t in np.linspace(0.05, 1, max(4, int(L / 0.020))):
            p, d = at(c, t)
            for q in (1, -1):
                a = spin(d, Z, q * math.radians(38 + rng.normal(0, 8)))
                n = rng.uniform(0.05, 0.12) * (1.15 - 0.6 * t)
                leaf(s, p, unit(a + rng.normal(0, 0.12, 3)), Z, n, 0.0085, strap, bend=0.1, rows=4, narrow=True, **CEDAR.pick(rng))
                m = p + a * n * 0.45
                leaf(s, m, spin(a, Z, q * 0.6), Z, n * 0.5, 0.0075, strap, bend=0.1, rows=3, narrow=True, **CEDAR.pick(rng))
                leaf(s, m, spin(a, Z, -q * 0.6), Z, n * 0.5, 0.0075, strap, bend=0.1, rows=3, narrow=True, **CEDAR.pick(rng))
        leaf(s, c[0], c[-1] - c[0], Z, L, 0.006, strap, rows=6, narrow=True, **CEDAR.pick(rng))
    return conifer_side(rng, H, CEDAR, shoot, 40)


def maple_lobe(t):
    base = np.clip(np.sin(np.pi * np.clip(t, 0, 1) ** 0.85), 0, 1) ** 0.75
    return base * (1 + 0.28 * np.cos(2 * np.pi * 2.0 * t + 2.4) * (t > 0.3))


def palmate(s, p, axis, face, size, look, rng, lobes=5, width=0.40, fan=62):
    """A maple or plane leaf: pointed lobes that share one foot."""
    k = look.pick(rng)
    a = unit(axis)
    n = unit(np.asarray(face) - a * float(np.dot(a, face)))
    for j in range(lobes):
        f = (j - (lobes - 1) / 2) / ((lobes - 1) / 2)
        leaf(s, p + n * 0.0012 * (lobes - abs(j - lobes // 2)), spin(a, n, -math.radians(fan) * f), unit(n + rng.normal(0, 0.05, 3)),
             size * (1 - 0.34 * abs(f) ** 1.3), size * width, maple_lobe, bend=0.35, fold=0.12, rows=9, **k)


def maple_twig(rng, W=0.95):
    def grow(s, c):
        stem(s, c, 0.004, 0.002)
        for i in range(6):
            p, d = at(c, 0.05 + 0.95 * (i + rng.uniform(0.2, 0.8)) / 6)
            a = unit(d * 0.6 + np.cross(d, Z) * (1 if i % 2 else -1) * 0.8 + rng.normal(0, 0.2, 3) - Y * 0.1)
            e = p + a * rng.uniform(0.04, 0.08)
            stem(s, np.array([p, (p + e) / 2 + Z * 0.01, e]), 0.0018, 0.0014, (0.20, 0.14, 0.05), 0.2)
            palmate(s, e, unit(a - Y * 0.35), unit(Z + Y * 0.35 + rng.normal(0, 0.33, 3)), rng.uniform(0.12, 0.18), MAPLE, rng)
    return sprays(rng, W, 13, W * 0.34, grow)


from_twigs('maple', maple_twig, 0.95, 2.1, (61, 62, 63, 64), 24, 0.82, dome=0.5)


def leather_twig(rng):
    return rosettes(rng, LEATHER, 0.70, 11, (7, 12), 0.135, 0.056, lk.elliptic, open_angle=(35, 88), bend=0.55, fold=0.35)


from_twigs('leather', leather_twig, 0.70, 1.6, (71, 72, 73, 74), 24, 0.84, dome=0.5)


def poplar_twig(rng, W=0.58):
    return sprays(rng, W, 14, W * 0.36, lambda s, c: leafy_twig(
        s, rng, c, POPLAR, 0.024, 0.066, 0.060, lk.deltoid, angle=58, face=unit(Z + Y * 0.2), taper=0.2, tilt=0.6, petiole=0.022,
        droop=0.25, bend=0.3))


from_twigs('poplar', poplar_twig, 0.58, 1.45, (81, 82, 83, 84), 27, 0.9, dome=0.5, up=0.6)


@tile('willow', 1, 2, 0.85)
def _(rng, H=1.7):
    # A curtain: base at the lower edge like every card, so the runtime hangs it upside down.
    s = Soup()
    for i in range(24):
        x = -0.40 + 0.80 * (i + rng.uniform(0.1, 0.9)) / 24
        c = curve((x * 0.75, -0.49 * H, rng.normal(0, 0.06)), unit(Y + X * x * 0.35), H * rng.uniform(0.62, 0.95),
                  (x * 0.2 + rng.normal(0, 0.12), 0, 0), 14, 0.15, rng)
        leafy_twig(s, rng, c, WILLOW, 0.019, 0.095, 0.0150, lk.lance, angle=26, face=Z, taper=0.35, tilt=0.6, bend=0.25,
                   fold=0.25, r0=0.0022, wood=(0.20, 0.17, 0.05), rows=6, narrow=True, start=0.02)
    return s


@tile('reeds', 1, 2, 1.0)
def _(rng):
    def cattail(s, rng, i):
        c = curve((rng.uniform(-0.2, 0.2), -1.0, 0.03), unit(Y + X * rng.normal(0, 0.05)), rng.uniform(1.45, 1.85),
                  (rng.normal(0, 0.1), 0, 0), 10)
        stem(s, c, 0.005, 0.003, (0.22, 0.24, 0.10), 0.1, 0.6)
        e, d = at(c, 0.90)
        stem(s, np.array([e - d * 0.10, e - d * 0.09, e + d * 0.06, e + d * 0.07]), 0.013, 0.013, (0.085, 0.042, 0.018), 0, 0.9, 8)
    return tuft(rng, REED, 64, 1.96, 0.20, 0.020, 0.13, 6, cattail, lean=0.55, rows=11)


@tile('lawn', 1, 1, 0.55)
def _(rng):
    return tuft(rng, LAWN, 170, 0.40, 0.6, 0.0065, 0.55, floor=-0.07)


# ------------------------------------------------------------------------------------------------ Como

def scale_cord(t):
    return np.clip(np.sin(np.pi * np.clip(0.12 + 0.8 * t, 0, 1)), 0, 1) ** 0.5


@tile('itcypress', 1, 1, 0.50)
def _(rng, W=0.50):
    # Upright cords of scale leaves, dense, nearly black in the gaps.
    s = Soup()

    def cord(p, d, L, level):
        c = curve(p, d, L, (0, 0.6, 0), 6, 0.2, rng)
        for i in range(len(c) - 1):
            leaf(s, c[i], c[i + 1] - c[i], Z, np.linalg.norm(c[i + 1] - c[i]) * 1.15, 0.0078, scale_cord, bend=0.0, rows=3,
                 narrow=True, **ITCYPRESS.pick(rng))
        for _ in range(int(L / 0.018) if level else 0):
            b, e = at(c, rng.uniform(0.1, 1))
            cord(b, unit(e + rng.normal(0, 0.55, 3) + Y * 0.3), L * rng.uniform(0.25, 0.5), level - 1)
    for _ in range(80):
        x = rng.uniform(-0.43, 0.43) * W
        cord(np.array([x, rng.uniform(-0.48, 0.12) * W, rng.uniform(-0.08, 0.05)]), unit(Y + X * x * 1.2 + rng.normal(0, 0.12, 3)),
             rng.uniform(0.13, 0.22), 2)
    return s


def pine_twig(rng, W=0.66):
    return sprays(rng, W, 11, W * 0.26, lambda s, c: needles(
        s, rng, c, PINE, 0.0011, 0.125, 0.0042, spread=52, start=0.35, up=0.10, taper=0.1, forward=0.3, r0=0.005), lift=0.8)


from_twigs('pine', pine_twig, 0.66, 1.6, (91, 92, 93), 26, 0.85, dome=0.45, up=0.6)


def olive_twig(rng):
    return lance_twig(rng, OLIVE, 0.060, 0.0145, 0.46, 17)


from_twigs('olive', olive_twig, 0.46, 1.15, (101, 102, 103, 104), 24, 0.9, dome=0.5, up=0.4)


def chestnut_twig(rng, W=0.85):
    return sprays(rng, W, 12, W * 0.32, lambda s, c: leafy_twig(
        s, rng, c, CHESTNUT, 0.038, 0.185, 0.054, lk.chestnut, angle=48, face=unit(Z + Y * 0.3), taper=0.15, tilt=0.4, droop=0.25,
        bend=0.7, rows=14, start=0.05))


from_twigs('chestnut', chestnut_twig, 0.85, 1.9, (111, 112, 113, 114), 24, 0.84, dome=0.5)


def oak_twig(rng, W=0.60):
    return sprays(rng, W, 15, W * 0.32, lambda s, c: leafy_twig(
        s, rng, c, OAK, 0.024, 0.092, 0.056, lk.oaklobes, angle=55, face=unit(Z + Y * 0.35), taper=0.1, tilt=0.45, bend=0.4,
        rows=15, start=0.05))


from_twigs('oak', oak_twig, 0.60, 1.5, (121, 122, 123, 124), 27, 0.88, dome=0.5)


@tile('oleander', 1, 1, 0.66)
def _(rng):
    s = rosettes(rng, OLEANDER, 0.66, 14, (9, 14), 0.125, 0.023, lk.lance, open_angle=(22, 74), bend=0.35, fold=0.3)
    pink = Look((0.62, 0.16, 0.24), (0.62, 0.2, 0.28), spread=0.12, hue=0.05, old=0, rough=0.6, rib=1.0)
    for _ in range(6):
        p = np.array([rng.uniform(-0.24, 0.24), rng.uniform(-0.12, 0.26), 0.12])
        for _ in range(7):
            q = p + rng.normal(0, 0.026, 3)
            m = unit(Z + rng.normal(0, 0.4, 3))
            u = lk.side_of(m)
            for k in range(5):
                leaf(s, q, unit(spin(u, m, k * 1.2566) + m * 0.35), m, 0.021, 0.018, lk.obovate, bend=0.5, rows=4, narrow=True,
                     **pink.pick(rng))
    return s


# ------------------------------------------------------------------------------------------------ Florida fresh water

def swamp_twig(rng, W=0.62):
    def grow(s, c):
        stem(s, c, 0.002, 0.001, (0.12, 0.10, 0.05))
        n = max(4, int(np.sum(np.linalg.norm(np.diff(c, axis=0), axis=1)) / 0.017))
        for i in range(n):
            p, d = at(c, 0.02 + 0.98 * (i + rng.random()) / n)
            a = unit(d * 0.75 + np.cross(d, Z) * (1 if i % 2 else -1) * 0.7 + Z * rng.normal(0, 0.25) - Y * 0.2)
            needles(s, rng, curve(p, a, rng.uniform(0.055, 0.10), (0, -0.3, 0), 4), SWAMPCYPRESS, 0.0030, 0.0150, 0.0042, spread=62,
                    flat=0.85, forward=0.2, r0=0.0008, taper=0.45, wood=(0.10, 0.13, 0.04))
    return sprays(rng, W, 16, W * 0.36, grow, bend=(0, -0.2, 0))


from_twigs('swamp', swamp_twig, 0.62, 1.5, (131, 132, 133), 26, 0.86, dome=0.45, up=0.15)


@tile('moss', 1, 2, 0.55)
def _(rng, H=1.10):
    # Curly grey-green threads in a few long tails, thick at the branch and nearly nothing at the end.
    s = Soup()
    tails = [(rng.normal(0, 0.055), rng.uniform(0.45, 0.97)) for _ in range(7)]
    for i in range(210):
        x0, reach = tails[i % len(tails)]
        x = x0 + rng.normal(0, 0.022)
        L = H * reach * rng.uniform(0.25, 1.0) ** 0.7
        c = curve((x, -0.49 * H, rng.normal(0, 0.05)), unit(Y + X * rng.normal(0, 0.12)), L, (rng.normal(0, 0.25), 0, 0), 14, 2.6, rng)
        q = np.cross(np.gradient(c, axis=0), Z)
        q /= np.maximum(np.linalg.norm(q, axis=1, keepdims=True), 1e-9)
        k = rng.uniform(0.0018, 0.0034) * (1 - 0.8 * np.linspace(0, 1, len(c)))[:, None]
        tone = np.array(MOSS) * rng.uniform(0.6, 1.3)
        s.add(np.stack([c - q * k, c + q * k], axis=1).reshape(-1, 3), lk.grid_quads(len(c), 2), tone, tone, (0.45, 0.8, 0))
    return s


def liveoak_twig(rng, W=0.52):
    return sprays(rng, W, 18, W * 0.30, lambda s, c: leafy_twig(
        s, rng, c, LIVEOAK, 0.0135, 0.060, 0.024, lk.elliptic, angle=52, face=unit(Z + Y * 0.35), taper=0.15, tilt=0.5, bend=0.3,
        fold=0.3, start=0.05, rows=7))


from_twigs('liveoak', liveoak_twig, 0.52, 1.35, (141, 142, 143, 144), 31, 0.88, dome=0.5)


@tile('lily', 1, 1, 1.5)
def _(rng):
    # Pads seen from above. The runtime lays this card on the water.
    s = Soup()
    pads = []
    for _ in range(400):
        r = rng.uniform(0.07, 0.15)
        p = rng.uniform(-0.74 + r, 0.74 - r, 2)
        if all(np.hypot(*(p - q)) > (r + R) * 0.86 for q, R in pads):
            pads.append((p, r))
    look = Look((0.050, 0.105, 0.028), spread=0.14, hue=0.10, old=0.12, old_color=(0.24, 0.13, 0.03), rough=0.28)
    for i, (p, r) in enumerate(pads[:40]):
        turn = rng.uniform(0, 2 * np.pi)
        A, R = np.meshgrid(np.linspace(0.16, 2 * np.pi - 0.16, 30), np.array([0.0, 0.5, 0.93, 1.0]), indexing='ij')
        pos = np.stack([p[0] + r * R * np.cos(A + turn), p[1] + r * R * np.sin(A + turn), 0.0001 * i + 0.004 * R ** 6], axis=-1)
        c = look.pick(rng)['top'][None, None] * (1 + 0.35 * np.cos(A * 11) ** 8 * (R < 0.9))[..., None] * (1 - 0.35 * (R > 0.97))[..., None]
        s.add(pos.reshape(-1, 3), lk.grid_quads(30, 4), c.reshape(-1, 3), c.reshape(-1, 3), (0.15, 0.28, 0))
    white = Look((0.78, 0.76, 0.70), spread=0.05, hue=0.02, old=0, rough=0.5, rib=1.0)
    for _ in range(3):
        c = np.append(rng.uniform(-0.5, 0.5, 2), 0.03)
        for ring, n, el in ((0, 9, 0.35), (1, 8, 0.8), (2, 6, 1.2)):
            for j in range(n):
                az = 2 * np.pi * (j + 0.5 * ring) / n
                d = np.array([math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el)])
                leaf(s, c, d, unit(Z - d * 0.2), 0.055, 0.020, lk.elliptic, bend=-0.4, rows=5, narrow=True, **white.pick(rng))
        for _ in range(10):
            leaf(s, c + Z * 0.03, unit(Z + rng.normal(0, 0.6, 3)), Y, 0.015, 0.005, lk.elliptic, rows=3, narrow=True,
                 top=(0.7, 0.42, 0.03), back=(0.7, 0.42, 0.03))
    return s


@tile('sawgrass', 1, 2, 1.0)
def _(rng):
    def seed(s, rng, i):
        c = curve((rng.uniform(-0.12, 0.12), -0.98, 0.03), unit(Y + X * rng.normal(0, 0.08)), rng.uniform(1.6, 1.9),
                  (rng.normal(0, 0.15), 0, 0), 12)
        stem(s, c, 0.004, 0.002, (0.30, 0.22, 0.11), 0.1, 0.7)
        for _ in range(46):
            p, d = at(c, rng.uniform(0.62, 1.0))
            leaf(s, p, unit(d + X * rng.normal(0, 0.7) - Y * 0.2), Z, rng.uniform(0.04, 0.10), 0.008, lk.elliptic, rows=4, narrow=True,
                 top=(0.21, 0.115, 0.045), back=(0.24, 0.14, 0.06), rough=0.8)
    return tuft(rng, SAWGRASS, 96, 1.94, 0.30, 0.014, 0.10, 4, seed, lean=0.8, rows=12)


def heart(t):
    # Blade of a spatterdock or pickerelweed: broad lobes at the stalk, round tip.
    return np.clip(np.sin(np.pi * np.clip(0.18 + 0.80 * t, 0, 1)), 0, 1) ** 0.65 * (1 - 0.25 * t)


SPATTERDOCK = Look((0.062, 0.132, 0.030), (0.120, 0.180, 0.060), spread=0.13, hue=0.08, old=0.06, old_color=(0.30, 0.20, 0.04), young=0.08, rough=0.30, rib=1.6)
PICKEREL = Look((0.056, 0.128, 0.034), (0.105, 0.165, 0.060), spread=0.13, hue=0.07, old=0.04, rough=0.33, rib=1.3)
FERN = Look((0.090, 0.165, 0.030), (0.120, 0.190, 0.055), spread=0.14, hue=0.09, old=0.05, old_color=(0.30, 0.17, 0.05), rough=0.5)


def standing_leaves(rng, look, W, count, L, wide, low, high, upright):
    """Leaves on bare stalks that rise from the water, seen from the side."""
    s = Soup()
    for i in range(count):
        x = (i + rng.uniform(0.1, 0.9)) / count - 0.5
        h = rng.uniform(low, high) * (1 - 0.8 * x * x)
        foot, top = np.array([x * 0.62 * W, -0.5 * W, rng.normal(0, 0.05)]), np.array([x * 0.80 * W + rng.normal(0, 0.02), -0.5 * W + h, rng.normal(0, 0.09)])
        stem(s, np.array([foot, foot * 0.5 + top * 0.5 + X * rng.normal(0, 0.012), top]), 0.0045, 0.0030, (0.090, 0.140, 0.045), 0.2, 0.4)
        lean = X * (2.2 * x + rng.normal(0, 0.45)) * (1 - upright)
        a = unit(Y * upright + lean + Z * rng.normal(0.15, 0.25))
        leaf(s, top - a * 0.02, a, unit(Z + X * rng.normal(0, 0.8) - Y * 0.2), L * rng.uniform(0.8, 1.12), wide * rng.uniform(0.85, 1.1), heart, fold=0.30,
             bend=rng.uniform(0.0, 0.7), rows=11, wave=0.05, phase=rng.uniform(0, 6), **look.pick(rng))
    return s


@tile('spatterdock', 1, 1, 1.0)
def _(rng, W=1.0):
    s = standing_leaves(rng, SPATTERDOCK, W, 26, 0.27, 0.21, 0.24, 0.60, 0.80)
    for _ in range(3):                    # small yellow globes
        c = np.array([rng.uniform(-0.3, 0.3), rng.uniform(-0.05, 0.15), 0.16])
        for k in range(6):
            a = 2 * np.pi * k / 6
            leaf(s, c, unit(Y * 0.9 + X * math.cos(a) * 0.6 + Z * math.sin(a) * 0.6), unit(X * math.cos(a) + Z * math.sin(a)), 0.035, 0.032, lk.disc, bend=-1.0,
                 rows=5, narrow=True, top=(0.62, 0.42, 0.02), back=(0.60, 0.40, 0.02))
    return s


@tile('pickerel', 1, 1, 0.95)
def _(rng, W=0.95):
    s = standing_leaves(rng, PICKEREL, W, 34, 0.17, 0.092, 0.34, 0.66, 0.92)
    for _ in range(5):                    # blue flower spikes
        c = curve((rng.uniform(-0.32, 0.32), -0.5 * W, 0.10), unit(Y + X * rng.normal(0, 0.08)), rng.uniform(0.68, 0.86), (0, 0, 0), 6)
        stem(s, c, 0.004, 0.003, (0.085, 0.135, 0.045), 0.2, 0.4)
        for _ in range(70):
            p, d = at(c, rng.uniform(0.84, 1.0))
            leaf(s, p, unit(d * 0.4 + rng.normal(0, 1, 3)), Y, 0.014, 0.006, lk.elliptic, rows=3, narrow=True, top=(0.17, 0.13, 0.50), back=(0.17, 0.13, 0.50))
    return s


@tile('fern', 1, 1, 0.95)
def _(rng, W=0.95):
    # Royal fern: airy fronds with separate oblong leaflets, twice divided.
    s = Soup()
    for i in range(10):
        f = (i + 0.5) / 10 * 2 - 1
        f += rng.normal(0, 0.05)
        L = W * rng.uniform(0.70, 0.98) * (1 - 0.18 * abs(f))
        main = curve((0.05 * f, -0.49 * W, rng.normal(0, 0.03)), unit(Y + X * 0.62 * f + Z * rng.normal(0, 0.2)), L, (0.85 * f, -0.20, 0.10), 10, 0.10, rng)
        stem(s, main, 0.0030, 0.0012, (0.150, 0.160, 0.050), 0.2, 0.5)
        for k in range(16):
            t = 0.34 + 0.64 * (k // 2 + 0.5) / 8
            p, d = at(main, t)
            q = unit(np.cross(d, Z)) * (1 if k % 2 else -1)
            n = 0.21 * W * math.sin(math.pi * min(1, 0.22 + 0.72 * (t - 0.34) / 0.64)) * rng.uniform(0.85, 1.1)
            sub = curve(p, unit(q + d * 0.55 + Z * rng.normal(0, 0.2)), n, (0, -0.15, 0), 6)
            leafy_twig(s, rng, sub, FERN, 0.0125, 0.042, 0.0125, lk.elliptic, pairs=True, angle=66, bend=0.2, fold=0.15, petiole=0, taper=0.2, rows=4, tilt=0.35,
                       narrow=True, r0=0.0010, wood=(0.150, 0.160, 0.050))
    return s


# Eight flat strips for modelled leaflets and blades.
BLADES = ['palm', 'palm_light', 'palm_dark', 'palm_yellow', 'yellowing', 'dry', 'reed', 'dead']


@tile('blades', 1, 1, 1.0)
def _(rng):
    s = Soup()
    colors = [PALM.top, PALM.top * 1.18, PALM.top * 0.82, PALM.top * np.array([1.25, 1.1, 0.9]),
              np.array([0.24, 0.19, 0.035]), np.array([0.23, 0.145, 0.065]), REED.top, np.array([0.15, 0.095, 0.050])]
    backs = [PALM.back] * 4 + [c * 1.2 for c in colors[4:]]
    T, U = np.meshgrid(np.linspace(0, 1, 33), np.array([-1, -0.85, -0.5, -0.12, 0, 0.12, 0.5, 0.85, 1.0]), indexing='ij')
    rib = np.exp(-(U / 0.10) ** 2)
    fade = (0.6 * np.clip((T - 0.86) / 0.14, 0, 1) ** 2)[..., None]
    for i in range(8):
        pos = np.stack([-0.5 + (i + 0.5) / 8 + U * 0.052, T - 0.5, 0.012 * (1 - np.abs(U))], axis=-1)
        streak = 1 + 0.10 * np.sin(U * 23 + i) + 0.06 * np.sin(T * 40 + U * 9 + i * 2)
        c = colors[i][None, None] * (streak * (1 + 0.7 * rib))[..., None]
        c = c * (1 - fade) + np.array([0.26, 0.18, 0.08]) * fade
        aux = np.stack([(0.9 if i < 5 else 0.4) * (1 - 0.6 * rib), np.full_like(T, 0.36 if i < 5 else 0.6), np.zeros_like(T)], axis=-1)
        s.add(pos.reshape(-1, 3), lk.grid_quads(33, 9), c.reshape(-1, 3), (backs[i][None, None] * streak[..., None]).reshape(-1, 3),
              aux.reshape(-1, 3))
    return s
