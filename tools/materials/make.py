"""Shared tiling maps for the finishes of the fleet.

    python tools/materials/make.py [name ...] [--preview DIR]

Writes assets/materials/<name>.webp, two grey pictures side by side:
left a, right b, 512 x 512 each, both tile. src/hifi/detail-maps.js works out
slopes from them. What a and b mean depends on the layer:

  height   a height, b tone (128 neutral)
  weave    a height, b which way the threads run (0 along U, 255 along V)
  angle    a height, b direction of the fibres, 0..255 = 0..pi
  tilt     a tilt of the wood fibres along V (128 level), b tone
  flakes   a, b tilt of every flake along U and V
  coat     a unused, b hairline scratches (orange peel is made on the card)
  drops    a height of the beads, b order in which they appear

Everything is computed. No photographs, no third party data.
Fields come from filtered noise in the Fourier domain, so they repeat exactly.
Sizes are in millimetres. The size of a tile is repeated in src/hifi/surfaces.js.
"""
import os
os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')
import argparse
from pathlib import Path
import numpy as np
from scipy import ndimage as ndi
from scipy.spatial import cKDTree
from PIL import Image

N = 512
OUT = Path(__file__).resolve().parents[2] / 'assets' / 'materials'
V, U = np.meshgrid((np.arange(N) + .5) / N, (np.arange(N) + .5) / N, indexing='ij')


def unit(x, lo=.5, hi=99.5):
    a, b = np.percentile(x, [lo, hi])
    return np.clip((x - a) / max(b - a, 1e-9), 0, 1)


def soft(x, px):
    return ndi.gaussian_filter(x, px, mode='wrap')


class Tile:
    """A periodic patch of u by v millimetres."""
    def __init__(self, rng, u, v=None):
        self.rng, self.u, self.v = rng, u, v or u

    def noise(self, short, long, along_u=1., along_v=1.):
        """Noise with wavelengths between short and long. along_v = 20 makes
        threads twenty times longer in V than they are wide."""
        f = np.fft.fft2(self.rng.standard_normal((N, N)))
        ky, kx = np.meshgrid(np.fft.fftfreq(N) * N / self.v * along_v, np.fft.fftfreq(N) * N / self.u * along_u, indexing='ij')
        k = np.hypot(kx, ky)
        band = np.exp(-(k * short) ** 2 / 2) * (1 - np.exp(-(k * long) ** 2 / 2))
        band[0, 0] = 0
        out = np.fft.ifft2(f * band).real
        return out / out.std()

    def points(self, spacing, relax=2):
        """About evenly spread points, in millimetres (u, v). relax 0 is pure chance."""
        box = np.array([self.u, self.v])
        n = np.maximum(2, np.round(box / spacing)).astype(int)
        p = self.rng.random((n[0] * n[1], 2)) * box
        if relax:
            p = (np.stack(np.meshgrid(*[np.arange(k) for k in n]), -1).reshape(-1, 2) + self.rng.random((n[0] * n[1], 2))) * box / n
        grid = np.stack([(U * self.u).ravel(), (V * self.v).ravel()], 1)
        for _ in range(relax):
            _, i = cKDTree(p, boxsize=box).query(grid, workers=2)
            d = (grid - p[i] + box / 2) % box - box / 2
            n = np.bincount(i, minlength=len(p)).clip(1)
            p = (p + np.stack([np.bincount(i, d[:, k], len(p)) / n for k in (0, 1)], 1)) % box
        return p

    def cells(self, p, bend=0., reach=8.):
        """Distances in mm to the two nearest points and the index of the first.
        bend shifts the lookup by a smooth field, so that no cell is a polygon."""
        x, y = U * self.u, V * self.v
        if bend:
            x, y = x + bend * self.noise(reach, 5 * reach), y + bend * self.noise(reach, 5 * reach)
        q = np.stack([x.ravel() % self.u, y.ravel() % self.v], 1)
        d, i = cKDTree(p, boxsize=[self.u, self.v]).query(q, k=2, workers=2)
        return d[:, 0].reshape(N, N), d[:, 1].reshape(N, N), i[:, 0].reshape(N, N)

    def lines(self, *widths):
        """Growth lines: bands of the given widths across U."""
        out = 0
        for w in widths:
            line = ndi.gaussian_filter1d(self.rng.standard_normal(N), w / self.u * N / 2.35, mode='wrap')
            out = out + line / line.std()
        return out / len(widths) ** .5


def follow(line, bend):
    """Lay a profile across U over the whole tile, bent by a field in pixels."""
    return np.interp((U * N + bend) % N, np.arange(N + 1), np.append(line, line[0]))


# ---- soft goods ---------------------------------------------------------------

def vinyl(rng):
    # Embossed marine vinyl: flat pebbles of 1.3 to 2.4 mm, soft valleys.
    t = Tile(rng, 100)
    p = t.points(1.75, 1)
    d, e, i = t.cells(p, .42, 2.6)
    edge = e - d
    h = soft(1 - np.exp(-edge / .42), 1.) * (.84 + .16 * rng.random(len(p))[i])
    h += .03 * t.noise(.3, .9)
    return unit(h), .5 + .36 * (unit(h) - .62)


def hide(rng):
    # Smooth leather of a wheel rim: fine cells, pores, a few creases.
    t = Tile(rng, 96)
    d, e, i = t.cells(t.points(1.15, 1), .3, 1.8)
    big, far, _ = t.cells(t.points(4.4), 1.1, 5)
    crease = np.exp(-((far - big) / .28) ** 2)
    pores = np.exp(-(t.cells(t.points(2.6, 0))[0] / .2) ** 2)
    h = soft(1 - np.exp(-(e - d) / .3), .8) - .5 * crease - .5 * pores + .08 * t.noise(4, 18)
    return unit(h), .5 + .3 * (unit(h) - .6)


def suede(rng):
    # Alcantara and foam: a nap of short fibres that lies differently in patches.
    t = Tile(rng, 80)
    lie = unit(t.noise(7, 30))
    h = t.noise(.45, 1.6, along_v=2.6) * lie + t.noise(.45, 1.6, along_u=2.6) * (1 - lie) + .4 * t.noise(.4, 1)
    return unit(h), .5 + .26 * (lie - .5) + .10 * (unit(h) - .5)


def weave(rng):
    # Woven seat cloth: a 2/1 twill of 1.25 mm yarns in two greys.
    t, n = Tile(rng, 45), 36
    u, v = U * n, V * n
    iu, iv = np.floor(u).astype(int), np.floor(v).astype(int)
    over = (iu + iv) % 3 != 0
    fu, fv = u - iu - .5, v - iv - .5
    round_ = lambda across, along: np.sqrt(np.clip(1 - (2.05 * across) ** 2, 0, 1)) * (.72 + .28 * np.cos(along * 2.2))
    h = np.where(over, round_(fu, fv), .82 * round_(fv, fu))
    hair = np.where(over, t.noise(.22, .7, along_v=5), t.noise(.22, .7, along_u=5))
    h = soft(h, .8) + .06 * hair
    dye = np.where(over, rng.random(n)[iu], rng.random(n)[iv])
    tone = np.where(over, .60, .42) + .14 * (dye - .5) + .04 * hair
    return unit(h), np.clip(tone, 0, 1) * (.75 + .25 * unit(h))


def webbing(rng):
    # Belt webbing, 48 mm wide: ribs along V, floats stepping across in herringbone.
    t, ribs = Tile(rng, 48), 32
    iu = np.floor(U * ribs).astype(int)
    fu = U * ribs - iu - .5
    step = np.where((iu // 4) % 2 == 0, iu % 4, 3 - iu % 4)
    phase = (V * 20 + step / 4) % 1 * 2 - 1
    h = np.sqrt(np.clip(1 - (2 * fu) ** 2, 0, 1)) * (.62 + .38 * np.clip(np.cos(phase * np.pi * .5), 0, 1) ** .6)
    h = soft(h, .8) + .04 * t.noise(.25, .8, along_v=5)
    return unit(h), .5 + .3 * (unit(h) - .6)


def carpet(rng):
    # Cut pile: tufts of 2.6 mm with a dark root between them.
    t = Tile(rng, 90)
    p = t.points(2.6, 1)
    d, _, i = t.cells(p, .45, 3)
    h = np.clip(1 - (d / 1.8) ** 2, 0, 1) + .20 * t.noise(.45, 1.4)
    return unit(h), np.clip(.5 + .42 * (unit(h) - .55) + .14 * (rng.random(len(p))[i] - .5), 0, 1)


# ---- hard surfaces ------------------------------------------------------------

def grain(rng):
    # Moulded plastic: shallow stipple of about half a millimetre.
    t = Tile(rng, 40)
    h = np.tanh(1.25 * t.noise(.4, 1.5)) + .15 * t.noise(.2, .6)
    return unit(h), .5 + .2 * (unit(h) - .5)


def brushed(rng):
    # Brush lines along U.
    t = Tile(rng, 300, 60)
    h = t.noise(.28, 1.2, along_u=150) + .5 * t.noise(.28, .8, along_u=60) + .5 * t.noise(1.5, 8, along_u=60)
    return unit(h), .5 + .3 * (unit(soft(h, (2, 0))) - .5)


def cast(rng):
    # Sand cast metal under paint.
    t = Tile(rng, 40)
    h = t.noise(.6, 2.4) + .45 * t.noise(.3, .9)
    pit = np.exp(-(t.cells(t.points(3, 0))[0] / .16) ** 2)
    return unit(h - 1.8 * pit), .5 + .12 * (unit(h) - .5) - .1 * pit


def pebble(rng):
    # Moulded non-skid: crowded round studs of 2 to 3 mm.
    t = Tile(rng, 120)
    p = t.points(2.7, 3)
    d, _, i = t.cells(p, .12, 3)
    h = np.clip(1 - (d / (1.05 + .38 * rng.random(len(p))[i])) ** 2, 0, 1) ** .62
    h = soft(h, .9) + .015 * t.noise(.5, 1.5)
    return unit(h), .5 + .34 * (unit(h) - .5)


def diamond(rng):
    # Raised diamonds with a 1.1 mm groove, pitch 3 x 4.8 mm.
    t = Tile(rng, 48)
    a, b = U * 16 + V * 10, U * 16 - V * 10
    e = np.minimum(.5 - np.abs(a % 1 - .5), .5 - np.abs(b % 1 - .5))
    h = np.clip((e - .12) / .14, 0, 1)
    h = soft(h * h * (3 - 2 * h), 1.) + .012 * t.noise(.3, 1)
    return unit(h, 0, 100), .5 + .3 * (unit(h, 0, 100) - .6)


def star(rng):
    # Three pointed stars, pitch 14 mm, as on the pads of a watercraft.
    t, s, h = Tile(rng, 56), 14., np.zeros((N, N))
    for row in range(4):
        for col in range(4):
            dx = (U * 56 - (col + .5 * (row % 2)) * s + 28) % 56 - 28
            dy = (V * 56 - row * s + 28) % 56 - 28
            r, a = np.hypot(dx, dy), np.arctan2(dy, dx) + (row + col) % 2 * np.pi
            wide = r * np.sin(np.abs((a + np.pi / 3) % (2 * np.pi / 3) - np.pi / 3))
            h = np.maximum(h, np.clip((1.3 - wide) / .4, 0, 1) * np.clip((5.6 - r) / .6, 0, 1))
    h = soft(h, 1.6) + .015 * t.noise(.3, 1)
    return unit(h, 0, 100), .5 + .26 * (unit(h, 0, 100) - .4)


# ---- fibres -------------------------------------------------------------------

def twill(rng):
    # 3K carbon, 2/2 twill, 2 mm tows. b tells warp from weft.
    t, n = Tile(rng, 32), 16
    u, v = U * n, V * n
    iu, iv = np.floor(u).astype(int), np.floor(v).astype(int)
    over = (iu + iv) % 4 < 2
    dome = lambda across, along: (1 - (1.95 * across) ** 4) * (.45 + .55 * np.cos(along * np.pi * .94))
    # A float covers two crossings. along runs from -0.5 to 0.5 over both.
    h = np.where(over, dome(u - iu - .5, ((v + iu) % 4) / 2 - .5), dome(v - iv - .5, ((u + iv) % 4 - 2) / 2 - .5))
    fibre = np.where(over, t.noise(.14, .5, along_v=30), t.noise(.14, .5, along_u=30))
    h = soft(np.clip(h, 0, 1), .9) + .03 * fibre
    return unit(h), over.astype(float)


def forged(rng):
    # Chopped tows pressed at random. b is the direction of each chip.
    t = Tile(rng, 160)
    m, h, angle = N / 160, np.zeros((N, N)), np.zeros((N, N))
    for k in range(1600):
        cy, cx = rng.integers(0, N, 2)
        a0, length, width = rng.random() * np.pi, rng.uniform(8, 26) * m, rng.uniform(2.8, 7) * m
        r = int(length / 2 + 6)
        idx = np.ix_((np.arange(-r, r) + cy) % N, (np.arange(-r, r) + cx) % N)
        dy, dx = np.mgrid[-r:r, -r:r].astype(float)
        a, b = dx * np.cos(a0) + dy * np.sin(a0), -dx * np.sin(a0) + dy * np.cos(a0)
        rag = 2 * np.sin(b * 1.1 + k) + 1.2 * np.sin(b * 2.9 + 2 * k)
        inside = (np.abs(a) < length / 2 + rag) & (np.abs(b) < width / 2 * (1 - .25 * (2 * a / length) ** 2))
        height, way = h[idx], angle[idx]
        height[inside] = (rng.random() + rng.normal(0, .02) * a + rng.normal(0, .035) * b + .06 * np.sin(b * 2.4))[inside]
        way[inside] = a0 / np.pi
        h[idx], angle[idx] = height, way
    return unit(soft(h, .7)), angle


def teak(rng):
    # Two 55 mm boards of quarter sawn teak, 110 x 440 mm, weathered.
    t = Tile(rng, 110, 440)
    h, tone = np.zeros((N, N)), np.zeros((N, N))
    bend = 4 * t.noise(18, 80, along_v=6) + .8 * t.noise(5, 20, along_v=5)
    fine = t.noise(.3, 1.5, along_v=60)
    pores = np.clip((t.noise(.3, .9, along_v=24) - 1.35) / 1.1, 0, 1)
    for b in range(2):
        s = slice(b * N // 2, (b + 1) * N // 2)
        lines = follow(.7 * t.lines(.8) + t.lines(2.2) + .8 * t.lines(9), bend)
        h[:, s], tone[:, s] = lines[:, s], (.18 * lines + .3 * (rng.random() - .5))[:, s]
    relief = .4 * h + .3 * fine - 2.2 * pores
    tone = .5 + .13 * tone + .035 * fine - .16 * pores + .05 * t.noise(18, 80, along_v=5)
    return unit(relief), np.clip(tone, 0, 1)


def mahogany(rng):
    # Ribbon stripe mahogany under varnish, 180 x 720 mm. a is the tilt of the
    # fibres: it alternates from ribbon to ribbon and makes the figure move.
    t = Tile(rng, 180, 720)
    bend = 6 * t.noise(35, 150, along_v=5)
    stripe = t.lines(9)
    ribbon = np.tanh(1.2 * follow(stripe, bend) + .8 * t.noise(9, 26, along_v=12))
    roe = np.tanh(t.noise(14, 50, along_v=3))
    cross = t.noise(10, 34, along_u=3)
    tilt = ribbon * (.72 + .28 * roe) + .22 * cross
    pores = np.clip((t.noise(.45, 1.2, along_v=22) - 1.2) / 1.2, 0, 1)
    rings = follow(t.lines(1.6) + .8 * t.lines(7), bend)
    tone = .5 + .075 * rings - .15 * pores + .03 * t.noise(.4, 2, along_v=40) + .05 * ribbon
    return .5 + .5 * np.clip(tilt / 1.9, -1, 1), np.clip(tone, 0, 1)


# ---- on top of the finish -------------------------------------------------------

def flake(rng):
    # Metal flakes lying nearly flat in the paint. Each is a small mirror.
    t = Tile(rng, 40)
    p = t.points(.32, 0)
    _, _, i = t.cells(p)
    lean = rng.normal(0, .34, (len(p), 2)).clip(-1, 1)
    return .5 + .5 * lean[i, 0], .5 + .5 * lean[i, 1]


def coat(rng):
    # Wash marks: long shallow arcs in every direction.
    h = np.zeros((N, N), np.float32)
    for _ in range(330):
        y, x = rng.random(2) * N
        t, bend, n = rng.random() * 2 * np.pi, rng.normal(0, .005), int(rng.exponential(110)) + 20
        s = np.arange(n)
        a = t + bend * s
        px, py = x + np.cumsum(np.cos(a)), y + np.cumsum(np.sin(a))
        depth = rng.uniform(.25, 1) * np.minimum(1, np.minimum(s, n - s) / 12)
        for oy, ox in ((0, 0), (0, 1), (1, 0), (1, 1)):
            iy, ix = np.floor(py).astype(int) + oy, np.floor(px).astype(int) + ox
            w = (1 - np.abs(py - iy)) * (1 - np.abs(px - ix))
            np.maximum.at(h, (iy % N, ix % N), (depth * w).astype(np.float32))
    return np.full((N, N), .5), 1 - np.clip(h, 0, 1)


def drops(rng):
    # Beads of water on wax, 140 mm: 1 to 6 mm across, never touching.
    m, h, order = N / 140, np.zeros((N, N)), np.zeros((N, N))
    placed = np.zeros((0, 3))
    for r in np.sort(np.concatenate([rng.uniform(1.6, 3, 110), rng.uniform(.8, 1.6, 640), rng.uniform(.45, .8, 1500)]))[::-1] * m:
        for _ in range(12):
            p = rng.random(2) * N
            if len(placed):
                d = np.hypot(*np.moveaxis((placed[:, :2] - p + N / 2) % N - N / 2, 1, 0))
                if (d < placed[:, 2] + r + 1.2).any():
                    continue
            placed = np.vstack([placed, [*p, r]])
            k = int(r) + 2
            dy, dx = np.mgrid[-k:k + 1, -k:k + 1].astype(float)
            fy, fx = p - np.floor(p)
            q = np.hypot(dy - fy, (dx - fx) * rng.uniform(.88, 1.12)) / r
            idx = np.ix_((np.arange(-k, k + 1) + int(p[0])) % N, (np.arange(-k, k + 1) + int(p[1])) % N)
            h[idx] = np.maximum(h[idx], np.sqrt(np.clip(1 - q ** 2, 0, 1)) * r / (3 * m))
            order[idx] = np.where(q < 1.15, .06 + .94 * rng.random(), order[idx])
            break
    return np.clip(h, 0, 1), order


LAYERS = [coat, drops, flake, twill, forged, teak, mahogany, vinyl, hide, suede, weave, webbing, carpet, grain, brushed, cast, pebble, diamond, star]
QUALITY = {'coat': 88, 'drops': 90, 'twill': 88, 'diamond': 90, 'star': 90, 'vinyl': 88}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('names', nargs='*')
    ap.add_argument('--preview')
    args = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    total = 0
    for k, make in enumerate(LAYERS):
        name = make.__name__
        path = OUT / (name + '.webp')
        if not args.names or name in args.names:
            a, b = make(np.random.default_rng(4200 + k))
            sheet = np.concatenate([a, b], 1)
            image = Image.fromarray(np.uint8(np.round(np.clip(sheet, 0, 1) * 255)))
            image.save(path, quality=QUALITY.get(name, 82), method=6)
            if args.preview:
                Path(args.preview).mkdir(parents=True, exist_ok=True)
                image.save(Path(args.preview) / (name + '.png'))
            print(f'{name:10} {path.stat().st_size / 1024:7.0f} KB', flush=True)
        if path.exists():
            total += path.stat().st_size
    print(f'total      {total / 1024:7.0f} KB')


if __name__ == '__main__':
    main()
