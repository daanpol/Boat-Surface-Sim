"""Bake the spray atlas: 32 different fields of breaking water, 8 per stage.

    python tools/spray/atlas.py            writes assets/spray/*.webp
    python tools/spray/atlas.py --sheet x.png   also writes a picture to look at

A tile starts as an even patch of sheet water. A random, smooth velocity field
moves half a million points of it, exactly as neighbouring drops of a splash fly
apart: sheets fold into filaments, filaments meet in knots, the rim grows
fingers. Large drops are then drawn from the moved points. The four rows are four
moments of that flight: torn sheet, ligaments, dense drops, scattered drops.

density.webp  2048 x 1024, one channel. sqrt(density / 12), mean density 1 over
              the inscribed disc. The shader turns it into opacity.
relief.webp   1024 x 512. R slope across, G slope along, B soft thickness.
grain.webp    512 x 512, repeats. sqrt(density / 12), mean density 1. Drops of all
              sizes in clumps. The shader reads it at about one texel per pixel
              at any distance, so spray never looks smoother than the picture.
The long axis of a tile (v) is the direction of flight.
"""
import argparse, os
import numpy as np
from PIL import Image

N, COLS, ROWS, PEAK = 256, 8, 4, 12.0
S = 2 * N  # work at twice the size and average down

def blur(a, sigma):
    """Gaussian blur through the spectrum. Fields fade to zero at the border."""
    fy, fx = np.fft.fftfreq(a.shape[0])[:, None], np.fft.fftfreq(a.shape[1])[None, :]
    g = np.exp(-2 * (np.pi * sigma) ** 2 * (fx * fx + fy * fy))
    return np.real(np.fft.ifft2(np.fft.fft2(a) * g))

def field(rng, low, high, slope, stretch):
    """Smooth random field with wavelengths between tile/low and tile/high."""
    fy, fx = np.fft.fftfreq(S)[:, None] * S, np.fft.fftfreq(S)[None, :] * S
    k = np.hypot(fx, fy * stretch) + 1e-9
    amp = k ** slope * np.exp(-(k / high) ** 4) * (1 - np.exp(-(k / low) ** 4))
    phase = rng.normal(size=(S, S)) + 1j * rng.normal(size=(S, S))
    f = np.real(np.fft.ifft2(phase * amp))
    return f / f.std()

def sample(f, x, y):
    i = np.clip(((x + 1) * .5 * S).astype(int), 0, S - 1)
    j = np.clip(((y + 1) * .5 * S).astype(int), 0, S - 1)
    return f[j, i]

def splat(x, y, w):
    h, _, _ = np.histogram2d(y, x, bins=S, range=[[-1, 1], [-1, 1]], weights=w)
    return h

STAGES = [
    # displacement, finest wave, stretch along flight, drops, drop size px, share of drops, patch size
    dict(move=.150, high=26, stretch=.40, drops=900, size=1.6, share=.16, patch=.40),
    dict(move=.185, high=34, stretch=.50, drops=2200, size=1.7, share=.34, patch=.36),
    dict(move=.200, high=44, stretch=.72, drops=4200, size=1.5, share=.50, patch=.33),
    dict(move=.260, high=52, stretch=.86, drops=2600, size=1.45, share=.72, patch=.31),
]

def tile(rng, move, high, stretch, drops, size, share, patch):
    n = 620_000
    r, a = np.sqrt(-2 * np.log(1 - rng.random(n) * .985)) * .46 * patch / .5, rng.random(n) * 2 * np.pi
    x, y = r * np.cos(a) * .86, r * np.sin(a)
    # Flow from a potential gathers water into ridges, the curl part shears them.
    pot, rot = field(rng, 2.2, high, -2.7, stretch), field(rng, 2.0, high * .7, -2.6, stretch)
    step = 2 / S
    gy, gx = np.gradient(pot, step)
    ry, rx = np.gradient(rot, step)
    norm = 1 / np.sqrt((gx ** 2 + gy ** 2).mean())
    rorm = 1 / np.sqrt((rx ** 2 + ry ** 2).mean())
    u, v = -gx * norm + .55 * ry * rorm, -gy * norm * 1.25 - .55 * rx * rorm
    # The rim flies ahead of the middle and is thinner there.
    fast = 1 + 1.3 * np.clip(np.hypot(x, y) - .25, 0, 1)
    dx, dy = sample(u, x, y), sample(v, x, y)
    X, Y = x + move * dx * fast, y + move * dy * fast * 1.15
    web = splat(X, Y, np.ones(n))
    web = blur(web, 1.1)
    # Drops torn from the same water, few large and many small.
    pick = rng.integers(0, n, drops)
    px = X[pick] + rng.normal(size=drops) * .030 * (1 + 2 * rng.random(drops))
    py = Y[pick] + rng.normal(size=drops) * .045 * (1 + 2 * rng.random(drops))
    rad = np.minimum(12.5, size * 2 * np.exp(rng.normal(size=drops) * .46))
    beads = np.zeros((S, S))
    yy, xx = np.mgrid[-14:15, -14:15]
    for cx, cy, q in zip((px + 1) * .5 * S, (py + 1) * .5 * S, rad):
        i, j = int(cx), int(cy)
        if i < 15 or j < 15 or i >= S - 15 or j >= S - 15:
            continue
        d2 = (xx - (cx - i)) ** 2 + (yy - (cy - j)) ** 2
        # Chord through a sphere, softened over one pixel.
        beads[j - 14:j + 15, i - 14:i + 15] += np.sqrt(np.clip(q * q - d2, 0, None)) * 2
    beads = blur(beads, .9)
    a = web / web.sum() * (1 - share) + beads / beads.sum() * share
    # Fade out inside the disc that the quad covers.
    yy, xx = np.mgrid[0:S, 0:S]
    rr = np.hypot((xx + .5) / S * 2 - 1, (yy + .5) / S * 2 - 1)
    a *= np.clip((.985 - rr) / .42, 0, 1) ** 1.15
    disc = rr < 1
    a *= disc.sum() / a.sum()
    a = a.reshape(N, 2, N, 2).mean((1, 3))
    soft = blur(a, 7.0)
    gy, gx = np.gradient(blur(a, 3.2))
    return a, gx, gy, soft

def grain(rng, size=512):
    """Drops with a power law of sizes. They gather in clumps, and the clumps repeat."""
    fy, fx = np.fft.fftfreq(size)[:, None] * size, np.fft.fftfreq(size)[None, :] * size
    k = np.hypot(fx, fy) + 1e-9
    amp = k ** -1.15 * np.exp(-(k / 150) ** 4) * (k > .5) * (1 - np.exp(-(k / 7) ** 4))
    f = np.real(np.fft.ifft2((rng.normal(size=k.shape) + 1j * rng.normal(size=k.shape)) * amp))
    rate = np.exp(1.15 * f / f.std())
    cdf = np.cumsum(rate.ravel() / rate.sum())
    n = 120000
    at = np.searchsorted(cdf, rng.random(n))
    cy, cx = at // size + rng.random(n), at % size + rng.random(n)
    radius = np.minimum(3.2, .42 * (1 - rng.random(n)) ** (-1 / 2.6))
    a = np.zeros((size, size))
    yy, xx = np.mgrid[-7:8, -7:8]
    for x, y, q in zip(cx, cy, radius):
        i, j = int(x), int(y)
        d2 = (xx + .5 - (x - i)) ** 2 + (yy + .5 - (y - j)) ** 2
        chord = np.sqrt(np.clip(q * q + .3 - d2, 0, None)) * 2
        a[np.ix_((np.arange(j - 7, j + 8)) % size, (np.arange(i - 7, i + 8)) % size)] += chord
    g = np.exp(-2 * (np.pi * .4) ** 2 * ((fx / size) ** 2 + (fy / size) ** 2))
    a = np.clip(np.real(np.fft.ifft2(np.fft.fft2(a) * g)), 0, None) + .04 * a.mean()
    return a / a.mean()

def save(name, data, out, quality):
    grey = np.clip(np.sqrt(np.clip(data, 0, None) / PEAK) * 255 + .5, 0, 255).astype(np.uint8)
    Image.fromarray(np.repeat(grey[..., None], 3, 2)).save(f'{out}/{name}.webp', quality=quality, method=6)
    print(name, os.path.getsize(f'{out}/{name}.webp') // 1024, 'KB')

def main():
    p = argparse.ArgumentParser()
    p.add_argument('--out', default='assets/spray')
    p.add_argument('--sheet')
    p.add_argument('--seed', type=int, default=4242)
    p.add_argument('--grain-only', action='store_true')
    args = p.parse_args()
    os.makedirs(args.out, exist_ok=True)
    fine = grain(np.random.default_rng(args.seed))
    print('grain peak %.1f, below a third of the mean %.2f' % (fine.max(), (fine < .33).mean()))
    save('grain', fine, args.out, 84)
    if args.grain_only:
        return
    density = np.zeros((ROWS * N, COLS * N))
    relief = np.zeros((ROWS * N // 2, COLS * N // 2, 3))
    for r, stage in enumerate(STAGES):
        for c in range(COLS):
            a, gx, gy, soft = tile(np.random.default_rng([args.seed, r, c]), **stage)
            density[r * N:(r + 1) * N, c * N:(c + 1) * N] = a
            half = lambda q: q.reshape(N // 2, 2, N // 2, 2).mean((1, 3))
            box = (slice(r * N // 2, (r + 1) * N // 2), slice(c * N // 2, (c + 1) * N // 2))
            relief[box] = np.dstack([half(gx) * 5.5 + .5, half(gy) * 5.5 + .5, half(soft) / 4])
            print('stage', r, 'tile', c, 'peak %.1f' % a.max(), 'covered %.2f' % (a > .25).mean())
    save('density', density, args.out, 82)
    Image.fromarray(np.clip(relief * 255 + .5, 0, 255).astype(np.uint8)).save(args.out + '/relief.webp', quality=88, method=6)
    if args.sheet:
        # Opacity as the shader computes it, white on sea blue.
        alpha = 1 - np.exp(-1.1 * density)
        sea = np.array([.02, .07, .13])
        rgb = sea + (np.array([.95, .97, 1.0]) - sea) * alpha[..., None]
        Image.fromarray((np.clip(rgb, 0, 1) ** (1 / 2.2) * 255).astype(np.uint8)).save(args.sheet)

if __name__ == '__main__':
    main()
