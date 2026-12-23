"""The tile quadtree of a place: heights, colour pages and cover pages."""
import concurrent.futures as cf
import numpy as np
from PIL import Image
from . import pack, raster as R

N, PAGE, MARGIN, COVER, ACROSS = 257, 512, 8, 256, 8
CANOPY, NO_MIRROR, NO_SHADOW = 1, 2, 4
EARTH = 2 * 6371000 * 1.17        # twice the radius, stretched by the usual refraction


def plan(place):
    """All tiles, fine ones first: they are the ones near the course."""
    todo, tiles = list(place.roots()), []
    while todo:
        x, z, size = todo.pop()
        verdict = place.split(x, z, size)
        if verdict == 'keep':
            tiles.append((x, z, size))
        elif verdict == 'split':
            half = size / 2
            todo += [(x + i * half, z + j * half, half) for i in (0, 1) for j in (0, 1)]
    return sorted(tiles, key=lambda t: (t[2], t[1], t[0]))


def tile_heights(place, x, z, size, middle):
    """Samples on the tile corners and edges. Far ground sinks behind the horizon."""
    c = size / (N - 1)
    grid = place.heights((x - c / 2, z - c / 2, x + size + c / 2, z + size + c / 2), c)
    assert grid.shape == (N, N), grid.shape
    px, pz = grid.centres()
    far = np.maximum(0, np.hypot(px[None] - middle[0], pz[:, None] - middle[1]) - 6000)
    return grid.data - far * (far + 12000) / EARTH * (far > 0)


def tile_page(place, x, z, size):
    c = size / (PAGE - 2 * MARGIN)
    m = MARGIN * c
    colour, cover = place.ground((x - m, z - m, x + size + m, z + size + m), c)
    assert colour.shape == (PAGE, PAGE), colour.shape
    return R.to_srgb8(colour.data), np.clip(R.shrink(cover.data, 2) * 255 + .5, 0, 255).astype(np.uint8)


def step_for(place, x, z, size, error):
    """Centimetres of one height step: fine where a boat can go, coarse on mountains."""
    return place.step(x, z, size) if hasattr(place, 'step') else max(2, round(min(100 * error / 3, size / 40)))


def build(place, tiles, workers=8):
    """Heights, colour and cover of every tile. Returns (list for world.json, sections, atlas, cover atlas)."""
    rows = -(-len(tiles) // ACROSS)
    atlas = np.zeros((rows * PAGE, ACROSS * PAGE, 3), np.uint8)
    cover = np.zeros((rows * COVER, ACROSS * COVER, 4), np.uint8)
    listed, sections = [None] * len(tiles), [None] * len(tiles)
    middle = np.mean(place.LINE, 0)

    def one(i):
        x, z, size = tiles[i]
        error = place.error(x, z, size)
        step = step_for(place, x, z, size, error)
        planes, _, _ = pack.encode_heights(tile_heights(place, x, z, size, middle), step)
        colour, weights = tile_page(place, x, z, size)
        r, c = divmod(i, ACROSS)
        atlas[r * PAGE:(r + 1) * PAGE, c * PAGE:(c + 1) * PAGE] = colour
        cover[r * COVER:(r + 1) * COVER, c * COVER:(c + 1) * COVER] = weights
        listed[i] = [x, z, size, round(error, 3), step, place.flags(x, z, size)]
        sections[i] = planes

    with cf.ThreadPoolExecutor(workers) as pool:
        for k, _ in enumerate(pool.map(one, range(len(tiles)))):
            if k % 10 == 9:
                print(f'  {k + 1} of {len(tiles)} tiles', flush=True)
    return listed, sections, atlas, cover


def save_webp(file, pixels, quality, **more):
    Image.fromarray(pixels).save(file, 'WEBP', quality=quality, method=6, **more)


class Surface:
    """The ground as the page will see it: sample(x, z) in metres, NaN where no tile lies."""

    def __init__(self, listed, sections):
        self.tiles = [(x, z, size, pack.decode_heights(planes, N, step)) for (x, z, size, _, step, _), planes in zip(listed, sections)]

    def sample(self, x, z):
        x, z = np.asarray(x, float), np.asarray(z, float)
        out = np.full(x.shape, np.nan)
        for x0, z0, size, h in self.tiles:
            on = (x >= x0) & (x <= x0 + size) & (z >= z0) & (z <= z0 + size)
            if on.any():
                out[on] = R.Grid(x0 - size / (N - 1) / 2, z0 - size / (N - 1) / 2, size / (N - 1), h).sample(x[on], z[on])
        return out
