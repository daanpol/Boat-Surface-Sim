"""Foam textures from the way foam falls apart.

A fresh patch of foam is a closed raft of bubbles. Its film breaks at random
places, the holes grow until only the walls between them are left, and the
turbulence of the wave has sheared the whole pattern meanwhile. So a pixel is
described by one number, the amount of foam at which its film is still whole.
The shader compares the foam density with it and gets closed froth, lace or
the last threads from one picture, with the right share of water in between.

    python tools/water/foam.py assets/water

lace.webp     3.2 m tile, 1024 px
  R threshold of fresh foam, G of old foam drawn out along x by the wind,
  B thickness of the raft (relief), A slow patchiness
bubbles.webp  0.40 m tile, 1024 px
  R threshold of single bubbles, GB slope of the bubble caps, A shine of the
  film: bright rims, dark centres
"""
import sys
import numpy as np
from pathlib import Path
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.spatial import cKDTree

rng = np.random.default_rng(20261223)
TAU = 2 * np.pi


def noise(n, low, high, slope):
    """Periodic Gaussian field, wave numbers low..high per tile, power k^-slope."""
    f = np.fft.fftfreq(n) * n
    kx, ky = np.meshgrid(f, f)
    k = np.hypot(kx, ky)
    amp = np.where((k >= low) & (k <= high), np.maximum(k, 1) ** (-slope / 2 - .5), 0)
    z = np.fft.ifft2(np.fft.fft2(rng.standard_normal((n, n))) * amp).real
    return z / z.std()


def stirred(n, steps, reach, low, high):
    """Where a particle that ends on each pixel has come from, in tiles."""
    y, x = np.mgrid[0:n, 0:n].astype(float)
    x += .5
    y += .5
    for _ in range(steps):
        psi = noise(n, low, high, 3.2)
        vy, vx = np.gradient(psi)
        size = np.hypot(vx, vy).std() * 2
        u = -vy / size * reach / steps
        v = vx / size * reach / steps
        at = [y - .5, x - .5]
        x = x + map_coordinates(u, at, order=1, mode='grid-wrap')
        y = y + map_coordinates(v, at, order=1, mode='grid-wrap')
    return x / n, y / n


def cells(x, y, count, aspect=1.):
    """Distance to the nearest wall between random cells, 0 on it and 1 in the
    middle, and a random number per cell."""
    side = int(np.sqrt(count))
    gx, gy = np.meshgrid(np.arange(side), np.arange(side))
    p = np.stack([(gx + .5 + .92 * (rng.random((side, side)) - .5)) / side,
                  (gy + .5 + .92 * (rng.random((side, side)) - .5)) / side], -1).reshape(-1, 2)
    luck = rng.random(len(p))
    wide = np.concatenate([p + (i, j) for i in (-1, 0, 1) for j in (-1, 0, 1)])
    scale = np.array([1., aspect])
    q = np.stack([x % 1, y % 1], -1).reshape(-1, 2)
    d, i = cKDTree(wide * scale).query(q * scale, k=3, workers=4)
    a, b = wide[i[:, 0]] * scale, wide[i[:, 1]] * scale
    # Exact distance to the bisector of the two nearest centres.
    gap = b - a
    wall = ((a + b) / 2 - q * scale)
    wall = np.abs((wall * gap).sum(1)) / np.linalg.norm(gap, axis=1)
    e = wall / (wall + d[:, 0] + 1e-9) * 2
    return np.clip(e, 0, 1).reshape(x.shape), luck[i[:, 0] % len(p)].reshape(x.shape)


def rank(v):
    """Spread the values evenly over 0..1. Coverage is then exactly the density."""
    out = np.empty(v.size)
    out[np.argsort(v, axis=None, kind='stable')] = (np.arange(v.size) + .5) / v.size
    return out.reshape(v.shape)


def film(n, x, y, counts, weights, aspect=1.):
    """Largest density at which some hole has already reached the pixel."""
    open_at = np.zeros((n, n))
    for count, weight in zip(counts, weights):
        e, luck = cells(x, y, count, aspect)
        # Weak cells open early. A hole starts in the middle and its rim slows
        # down while it collects liquid.
        level = weight * (.30 + .70 * luck) * e ** .62
        open_at = np.maximum(open_at, level)
    return open_at


def lace(n):
    x, y = stirred(n, 7, .10 * n, 2, 14)
    x2, y2 = stirred(n, 4, .012 * n, 12, 60)
    grain = noise(n, 60, 380, .6)
    fresh = film(n, x + x2, y + y2, [90, 520, 3200, 16000], [1., .92, .72, .50])
    patch = noise(n, 1, 6, 2.6)
    fresh = rank(fresh - .10 * patch + .035 * grain)
    # Old foam: long cells along the wind, stretched threads.
    old = film(n, x * 1. + x2, y * 1. + y2, [64, 400, 2600], [1., .9, .62], aspect=3.6)
    wisps = np.roll(noise(n, 2, 40, 2.2), 311, 0)
    old = rank(old - .16 * wisps + .05 * grain)
    raft = noise(n, 5, 90, 2.4) + .6 * noise(n, 40, 220, 1.4) + 1.1 * (.5 - fresh)
    return np.stack([fresh, old, rank(raft), rank(patch)], -1)


def bubbles(n):
    """A raft of bubbles with a wide range of sizes, packed wall to wall."""
    count = 5200
    r = np.clip(rng.lognormal(np.log(.0052), .50, count), .0018, .028)
    r[::-1].sort()
    placed, radii = [], []
    grid = {}
    cell = .06
    side = int(1 / cell)
    for size in r:
        for _ in range(60):
            p = rng.random(2)
            c = (p * side).astype(int)
            ok = True
            for i in (-1, 0, 1):
                for j in (-1, 0, 1):
                    for k in grid.get(((c[0] + i) % side, (c[1] + j) % side), ()):
                        d = np.abs(placed[k] - p)
                        d = np.hypot(*np.minimum(d, 1 - d))
                        if d < .80 * (radii[k] + size):
                            ok = False
                            break
                    if not ok:
                        break
                if not ok:
                    break
            if ok:
                grid.setdefault(tuple(c % side), []).append(len(placed))
                placed.append(p)
                radii.append(size)
                break
    p, r = np.array(placed), np.array(radii)
    print('bubbles', len(p), 'cover', (np.pi * r ** 2).sum())
    wide = np.concatenate([p + (i, j) for i in (-1, 0, 1) for j in (-1, 0, 1)])
    size = np.tile(r, 9)
    y, x = (np.mgrid[0:n, 0:n] + .5) / n
    q = np.stack([x, y], -1).reshape(-1, 2)
    d, i = cKDTree(wide).query(q, k=8, workers=4)
    rel = d / size[i]
    best = rel.argmin(1)
    row = np.arange(len(q))
    own = i[row, best]
    inside = rel[row, best].reshape(n, n)
    off = (q - wide[own]).reshape(n, n, 2) / size[own].reshape(n, n, 1)
    dome = np.clip(1 - inside ** 2, 0, 1)
    edge = np.clip(inside, 0, 1)
    slope = off * (edge[..., None] ** 1.5) / np.sqrt(dome[..., None] + .12)
    slope = np.clip(slope * .42 * (inside < 1.12)[..., None], -1, 1)
    rim = np.exp(-((inside - .90) / .13) ** 2)
    spark = np.exp(-(((off[..., 0] + .42) ** 2 + (off[..., 1] + .42) ** 2) / .035))
    shine = np.clip(.34 + .52 * rim + .45 * spark * (inside < 1) - .20 * np.clip(1 - inside / .7, 0, 1), 0, 1)
    shine = np.where(inside > 1.1, .55, shine)
    luck = rng.random(len(p))[own % len(p)].reshape(n, n)
    # Rafts lose single bubbles, the small ones first.
    small = 1 - np.clip(size[own].reshape(n, n) / .02, 0, 1)
    hold = rank(.62 * luck + .25 * small + .35 * np.clip(inside - .8, 0, 1) + .22 * noise(n, 2, 9, 2.))
    pack = lambda v: .5 + .5 * v
    return np.stack([hold, pack(slope[..., 0]), pack(slope[..., 1]), gaussian_filter(shine, .6, mode='wrap')], -1)


def save(path, data):
    img = Image.fromarray((np.clip(data, 0, 1) * 255 + .5).astype(np.uint8), 'RGBA')
    img.save(path.with_suffix('.png'))
    # Alpha is data here, keep the colour under a low alpha.
    img.save(path, quality=90, method=6, alpha_quality=92, exact=True)
    print(path, path.stat().st_size // 1024, 'KiB')


if __name__ == '__main__':
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    save(out / 'lace.webp', lace(1024))
    save(out / 'bubbles.webp', bubbles(1024))
