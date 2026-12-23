"""Bark layers of the plant kit: 14 tiling strips, each 256 texels around the stem and 512 along it.

    python tools/blender/plants/barks.py

Four layers come from the owner's CC0 scans (Poly Haven, ambientCG), the rest is synthesised: palm rings and boots,
peeling copper bark, cypress fibre, plane tree patches, palm shaft, coconut husk, and the dark inside of dense shrubs.
Writes barks-color.png (sRGB), barks-height.png and barks.json (size of a layer in metres) to <HZ_TMP>/plants.
"""
import json
import os
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import species as S  # noqa: E402

LIBRARY = 'G:/My Drive/Claude/Personal/Stunts/horizon/assets/textures'
OUT = os.path.join(os.environ.get('HZ_TMP', 'C:/Claude Scratch/BoatSim/hz/tmp'), 'plants')
W, H = 256, 512


def noise(rng, fx, fy, octaves=4, gain=0.5):
    """Tiling value noise, fx waves around and fy along the strip. Mean 0, about -1..1."""
    out, amp, total = np.zeros((H, W)), 1.0, 0.0
    for _ in range(octaves):
        g = rng.standard_normal((fy, fx))
        y, x = np.arange(H) * fy / H, np.arange(W) * fx / W
        i, j = y.astype(int), x.astype(int)
        u, v = y - i, x - j
        u, v = (u * u * (3 - 2 * u))[:, None], (v * v * (3 - 2 * v))[None]
        a, b = g[i][:, j], g[i][:, (j + 1) % fx]
        c, d = g[(i + 1) % fy][:, j], g[(i + 1) % fy][:, (j + 1) % fx]
        out += amp * ((a * (1 - v) + b * v) * (1 - u) + (c * (1 - v) + d * v) * u)
        total += amp ** 2
        amp *= gain
        fx, fy = min(W // 2, fx * 2), min(H // 2, fy * 2)
    return out / np.sqrt(total)


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return np.asarray(a) * (1 - t[..., None]) + np.asarray(b) * t[..., None]


def srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - 0.055)


def linear(x):
    return np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)


def even(a, sigma=22):
    """Take out slow changes of brightness around the stem, they show as stripes when the scan repeats."""
    from scipy.ndimage import gaussian_filter
    grey = a @ np.array([0.2126, 0.7152, 0.0722])
    slow = gaussian_filter(grey, (sigma * 2, sigma), mode='wrap')
    return a * (grey.mean() / slow)[..., None]


def scan(name, target, repeat=(1, 2), contrast=1.0, hue=0.55):
    """A CC0 scan, brought to a measured mean colour. repeat: copies around and along. hue: how much of its own colour stays."""
    size = (W // repeat[0], H // repeat[1])
    a = np.asarray(Image.open(f'{LIBRARY}/{name}/albedo.jpg').convert('RGB').resize(size, Image.LANCZOS), np.float64) / 255
    h = np.asarray(Image.open(f'{LIBRARY}/{name}/height.jpg').convert('L').resize(size, Image.LANCZOS), np.float64) / 255
    a = even(np.tile(linear(a), (repeat[1], repeat[0], 1)))
    m = a.mean((0, 1))
    grey = a @ np.array([0.2126, 0.7152, 0.0722])
    a = np.asarray(target) * (hue * (a / m) + (1 - hue) * (grey / grey.mean())[..., None]) ** contrast
    return a, np.tile(h, (repeat[1], repeat[0]))


ROW = 8                   # layers side by side in the sheet


def layers():
    rng = np.random.default_rng(5)
    y = np.arange(H)[:, None] / H
    x = np.arange(W)[None] / W
    out = {}
    a, h = scan('tree_bark_03', (0.205, 0.190, 0.160))
    out['grey'] = a, h, (1.0, 2.0)
    red = step(-0.6, 0.9, noise(rng, 3, 6))
    out['root'] = mix((0.115, 0.080, 0.058), (0.165, 0.130, 0.100), red) * (a / a.mean((0, 1))) ** 0.8, h, (1.0, 2.0)
    a, h = scan('bark_brown_02', (0.130, 0.108, 0.082), contrast=1.1)
    out['furrowed'] = a, h, (1.0, 2.0)
    # Gumbo limbo and madrona: thin red sheets peel off in scrolls and leave smooth olive skin.
    n = noise(rng, 4, 5, 5)
    peel = step(-0.05, 0.12, n)
    rim = np.exp(-((n - 0.03) / 0.09) ** 2)
    fine = noise(rng, 24, 40, 3)
    c = mix((0.235, 0.155, 0.075), (0.330, 0.105, 0.045), peel) * (1 + 0.10 * fine)[..., None]
    out['copper'] = mix(c, (0.42, 0.24, 0.14), rim * 0.55), 0.45 + 0.35 * peel + 0.2 * rim, (1.0, 2.0)
    # Coconut: narrow uneven ring scars and vertical cracks.
    warp = y * 26 + 0.22 * noise(rng, 4, 4, 3)
    ring = np.abs((warp % 1) - 0.5) * 2
    scar = step(0.80, 0.98, ring)
    crack = step(0.95, 1.7, noise(rng, 36, 7, 3))
    tone = 1 + 0.16 * noise(rng, 5, 9, 4) + 0.08 * noise(rng, 40, 60, 2)
    c = mix((0.265, 0.232, 0.190), (0.125, 0.100, 0.075), np.clip(scar + 0.8 * crack, 0, 1)) * tone[..., None]
    out['palm'] = c, 0.75 - 0.35 * scar - 0.4 * crack, (1.0, 2.0)
    ring = step(0.90, 0.99, np.abs((y * 15 + 0.10 * noise(rng, 3, 3, 2)) % 1 - 0.5) * 2)
    stain = step(0.2, 1.6, noise(rng, 4, 6, 5))
    c = mix(mix((0.43, 0.42, 0.38), (0.25, 0.25, 0.21), stain), (0.20, 0.19, 0.16), ring * 0.5)
    out['pale'] = c * (1 + 0.05 * noise(rng, 30, 50, 2))[..., None], 0.7 - 0.2 * ring, (1.0, 2.0)
    # Cabbage palm: old leaf bases stand in a criss-cross pattern.
    u, v = x * 6 + y * 7, -x * 6 + y * 7
    d = np.maximum(np.abs(u % 1 - 0.5), np.abs(v % 1 - 0.5)) * 2
    edge = step(0.70, 0.97, d + 0.08 * noise(rng, 16, 32, 2))
    split = np.exp(-(((u - v) / 2 % 1 - 0.5) / 0.05) ** 2) * (1 - edge)
    c = mix((0.245, 0.195, 0.140), (0.055, 0.042, 0.030), np.clip(edge + 0.7 * split, 0, 1)) * (1 + 0.18 * noise(rng, 6, 7, 3) + 0.10 * noise(rng, 50, 20, 2))[..., None]
    out['boots'] = c, 0.85 - 0.75 * edge - 0.3 * split, (1.0, 2.0)
    a, h = scan('bark014', (0.115, 0.092, 0.073), contrast=1.05)
    out['fir'] = a, h, (1.2, 2.4)
    # Cypress and cedar: long grey-brown strips. A furrowed scan stretched along the stem, with fibres laid over it.
    a, h = scan('bark_brown_02', (0.175, 0.140, 0.110), repeat=(2, 1), contrast=1.15, hue=0.12)
    f = noise(rng, 26, 3, 4, 0.6)
    g = noise(rng, 90, 9, 2)
    pale = step(0.4, 1.7, noise(rng, 7, 5, 3))
    out['fibre'] = mix(a * (1 + 0.16 * f + 0.12 * g)[..., None], (0.225, 0.215, 0.195), pale * 0.45), np.clip(0.75 * h + 0.10 * f + 0.05 * g, 0, 1), (1.0, 2.0)
    a, h = scan('pine_bark', (0.170, 0.108, 0.072), repeat=(1, 1), contrast=1.05)
    out['pine'] = np.roll(a, 0, 0), h, (1.6, 3.2)
    # Plane tree: olive plates fall off and show cream and grey-green patches.
    c = np.full((H, W, 3), (0.300, 0.290, 0.215))
    height = np.full((H, W), 0.3)
    for k, (tone, level) in enumerate((((0.180, 0.175, 0.120), 0.1), ((0.400, 0.385, 0.290), 0.35), ((0.135, 0.120, 0.085), 0.45))):
        m = step(level, level + 0.07, noise(rng, 5, 8, 4, 0.55))
        c = mix(c, tone, m)
        height += 0.18 * m
    out['plane'] = c * (1 + 0.06 * noise(rng, 30, 60, 2))[..., None], height, (1.0, 2.0)
    out['shaft'] = mix((0.085, 0.140, 0.040), (0.140, 0.185, 0.070), step(-1, 1, noise(rng, 18, 2, 3))), 0.5 + 0.03 * noise(rng, 60, 3, 2), (1.0, 2.0)
    out['nut'] = mix((0.150, 0.155, 0.040), (0.180, 0.110, 0.050), step(-0.4, 0.9, noise(rng, 3, 4, 3))), 0.5 + 0.03 * noise(rng, 30, 30, 2), (1.0, 2.0)
    # Dead cypress that has lost its bark: silver grey, long grain, deep checks, lichen and rust-brown rot.
    grain, check = noise(rng, 44, 2, 3, 0.7), step(0.9, 1.9, noise(rng, 20, 2, 3, 0.6))
    c = mix((0.235, 0.228, 0.212), (0.375, 0.365, 0.340), step(-1.2, 1.2, noise(rng, 6, 3, 3)))
    c = mix(c, (0.175, 0.125, 0.085), step(0.7, 1.8, noise(rng, 3, 3, 4)) * 0.7)
    c = mix(c, (0.265, 0.300, 0.235), step(0.9, 1.6, noise(rng, 9, 14, 4)) * 0.6)
    out['silver'] = mix(c * (1 + 0.13 * grain)[..., None], (0.055, 0.046, 0.038), check * 0.9), np.clip(0.72 + 0.09 * grain - 0.62 * check, 0, 1), (1.0, 2.4)
    leaf = step(-0.3, 1.4, noise(rng, 34, 68, 2))
    out['dark'] = mix((0.006, 0.010, 0.005), (0.022, 0.040, 0.014), leaf), 0.4 + 0.5 * leaf, (1.4, 2.8)
    return out


def main():
    os.makedirs(OUT, exist_ok=True)
    made = layers()
    color = np.zeros((H * 2, W * ROW, 3))
    height = np.zeros((H * 2, W * ROW))
    info = {}
    for i, name in enumerate(S.BARKS):
        c, h, size = made[name]
        box = (slice((i // ROW) * H, (i // ROW + 1) * H), slice((i % ROW) * W, (i % ROW + 1) * W))
        color[box], height[box] = srgb(c), np.clip(h, 0, 1)
        info[name] = dict(size=size, albedo=[round(float(v), 4) for v in c.mean((0, 1))])
    Image.fromarray((color * 255 + 0.5).astype(np.uint8)).save(f'{OUT}/barks-color.png')
    Image.fromarray((height * 255 + 0.5).astype(np.uint8)).save(f'{OUT}/barks-height.png')
    with open(f'{OUT}/barks.json', 'w', newline='\n') as f:
        json.dump(info, f, indent=1)
    print('barks', color.shape)


if __name__ == '__main__':
    main()
