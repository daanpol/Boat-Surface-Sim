"""Stand-in textures for the Cycles pictures until the engine's own surfaces are dumped (st.surface_maps looks there first).
Looks only: nothing from here ships. Clay tiles, slates, planks and plaster come from the owner's CC0 library, masonry is drawn.

    geo/venv/Scripts/python tools/blender/structures/como_preview.py       -> <HZ_TMP>/como-surfaces/
"""
import json
import os
from pathlib import Path

import cv2
import numpy as np

LIBRARY = Path('G:/My Drive/Claude/Personal/Stunts/horizon/assets/textures')
OUT = Path(os.environ.get('HZ_TMP', 'C:/Claude Scratch/BoatSim/hz/tmp')) / 'como-surfaces'
N = 1024
# surface: (texture, metres per tile, contrast of the colour)
PHOTOS = {'tile': ('clay_roof_tiles_02', 2.4, .45), 'shingle': ('roof_slates_02', 2.6, .8), 'stucco': ('paintedplaster017', 3., .9), 'timber': ('weathered_planks', 2., .8),
          'planks': ('weathered_planks', 2., .8), 'batten': ('raw_plank_wall', 2., .7), 'rock': ('rock_face_03', 4., .9), 'concrete': ('concrete_layers_02', 3., .7), 'brick': ('red_brick', 1.6, .8)}


def linear(a):
    a = a.astype(np.float32) / 255
    return np.where(a <= .04045, a / 12.92, ((a + .055) / 1.055) ** 2.4)


def save(name, kind, a):
    cv2.imwrite(str(OUT / f'{name}-{kind}.png'), np.clip(a * 255 + .5, 0, 255).astype(np.uint8)[..., ::-1])


def tint(a, contrast):
    """Colour relative to its mean, mean at .86, so that it multiplies the colour of the material."""
    a = a / a.mean((0, 1), keepdims=True)
    a = np.clip(.86 * (1 + (a - 1) * contrast), 0, 1)
    return np.where(a <= .0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - .055)


def normal(h, metres, strength=1.):
    """Normal map of a height field in metres."""
    k = N / metres * strength
    dx, dy = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * k / 2, (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * k / 2
    n = np.stack([-dx, dy, np.ones_like(h)], -1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True) * .5 + .5


def cloud(r, size):
    """Tiling noise of one scale."""
    a = r.normal(size=(size, size)).astype(np.float32)
    a = np.pad(a, 2, mode='wrap')
    a = cv2.resize(a, None, fx=N / size, fy=N / size, interpolation=cv2.INTER_CUBIC)
    m = 2 * N // size
    return a[m:m + N, m:m + N]


def masonry(name, metres, courses, width, joint, relief, colour, mortar):
    """Courses of stones with random widths, rounded edges and their own shades."""
    r = np.random.default_rng(4)
    h, c = np.zeros((N, N), np.float32), np.ones((N, N, 3), np.float32) * mortar
    ys = np.cumsum(np.r_[0, r.uniform(*courses, 200)])
    ys = ys[ys < metres * .985]
    ys = np.r_[ys, metres] / metres * N
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
    wob = cloud(r, 16) * .012 / metres * N if relief > .012 else 0
    for y0, y1 in zip(ys, ys[1:]):
        xs = np.cumsum(np.r_[r.uniform(0, .3), r.uniform(*width, 200)])
        xs = xs[xs < xs[0] + metres - width[0] * .6]
        xs = np.r_[xs, xs[0] + metres] / metres * N
        rows = slice(int(y0), int(y1) + 1)
        for x0, x1 in zip(xs, xs[1:]):
            x = (xx[rows] - x0) % N
            d = np.minimum(np.minimum(x, x1 - x0 - x), np.minimum(yy[rows] - y0, y1 - yy[rows])) * metres / N
            d = np.where(x < x1 - x0, d, -1) + (wob[rows] * metres / N if np.ndim(wob) else 0)
            k = np.clip((d - joint) / (.02 if relief > .012 else .006), 0, 1)
            k = k * k * (3 - 2 * k)
            inside = d > joint * .4
            shade = colour[r.integers(len(colour))] * r.uniform(.78, 1.18)
            c[rows] = np.where(inside[..., None], c[rows] * (1 - k[..., None]) + shade * k[..., None], c[rows])
            h[rows] = np.where(inside, k * relief * r.uniform(.6, 1.2), h[rows])
    grain = cloud(r, 128) * .4 + cloud(r, 40) * .6
    save(name, 'albedo', tint(c * (1 + .10 * grain[..., None] + .08 * cloud(r, 8)[..., None]), 1.))
    save(name, 'normal', normal(h + grain * .0025, metres))
    save(name, 'rough', np.repeat(np.clip(.86 + .05 * grain, 0, 1)[..., None], 3, -1))
    return metres


def lines(name, metres, pitch, depth, lap):
    """Lap siding: also the louvres of the shutters."""
    y = np.linspace(metres, 0, N, endpoint=False)
    t = (y / pitch) % 1
    h = np.tile(((1 - t) * depth if lap else np.clip(np.abs(t - .5) * 12, 0, 1) * depth)[:, None], (1, N)).astype(np.float32)
    c = np.tile((1 - .55 * np.clip((t - .82) / .18, 0, 1) if lap else 1 - .4 * (np.abs(t - .5) < .06))[:, None, None], (1, N, 3))
    save(name, 'albedo', tint(c.astype(np.float32), 1.)), save(name, 'normal', normal(h, metres, .7)), save(name, 'rough', np.full((N, N, 3), .55, np.float32))
    return metres


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    sizes = {}
    for name, (folder, metres, contrast) in PHOTOS.items():
        a = cv2.resize(cv2.imread(str(LIBRARY / folder / 'albedo.jpg')), (N, N), interpolation=cv2.INTER_AREA)[..., ::-1]
        save(name, 'albedo', tint(linear(a), contrast))
        for kind, file in (('normal', 'normal.jpg'), ('rough', 'roughness.jpg')):
            save(name, kind, cv2.resize(cv2.imread(str(LIBRARY / folder / file)), (N, N), interpolation=cv2.INTER_AREA)[..., ::-1].astype(np.float32) / 255)
        sizes[name] = metres
    greys = np.array([(.30, .29, .26), (.36, .34, .30), (.24, .24, .23), (.40, .37, .31), (.33, .30, .25)], np.float32)
    sizes['stone'] = masonry('stone', 4., (.13, .34), (.22, .75), .012, .035, greys, np.array((.26, .25, .22), np.float32))
    sizes['ashlar'] = masonry('ashlar', 4., (.40, .52), (.7, 1.5), .004, .006, greys[:3] * 0 + np.array([(.4, .4, .4), (.44, .44, .43), (.37, .37, .37)], np.float32), np.array((.27, .27, .26), np.float32))
    sizes['siding'] = lines('siding', 1.8, .15, .02, True)
    (OUT / 'sizes.json').write_text(json.dumps(sizes))
    print(OUT, sizes)
