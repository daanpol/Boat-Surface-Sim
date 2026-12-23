"""Seamless foam pictures, cut from photographs.

    python tools/foam/textures.py <work folder> [layer ...]      build
    python tools/foam/textures.py <work folder> --pack assets/foam

One picture per age of the foam. For each: look at the photo from straight above
(photos.py), take away sunlight gradient and water colour, keep the whiteness of
the foam and the glow of the bubbles below it, then sew patches of it into a tile
that repeats without a seam (graph cut textures, Kwatra 2003). Nothing is drawn
or generated: every pixel of a tile comes from the photograph.
"""
from dataclasses import dataclass
import sys
import cv2
import numpy as np
from pathlib import Path
from PIL import Image
from scipy.ndimage import binary_erosion, distance_transform_edt
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import breadth_first_order, maximum_flow
from photos import from_above, show

SIZE = 1024


@dataclass(frozen=True)
class Layer:
    """x, z, width, depth: the area of the photo in metres on the water.
    cell: metres per pixel there. tile: metres per tile in the game. Foam breaks
    up in much the same way at every size, so lace from 90 m may stand for finer
    lace. spread: how much of the slow changes of density stays in the tile."""
    photo: str
    area: tuple
    cell: float
    tile: float
    patch: int
    seed: int
    clear: float = 2.0       # metres over which the empty water is estimated
    keep: tuple = None       # (radius in m, least foam share) of usable places
    flips: bool = True
    spread: float = .35


LAYERS = {
    'wash': Layer('zurich', (0, 9.3, 7.0, 9.0), .0055, 4.5, 330, 11, clear=3., keep=(.45, .50), flips=False),
    'raft': Layer('cliff', (10.5, 27, 17, 17), .0145, 7.5, 330, 5, clear=4., keep=(1.1, .55)),
    'lace': Layer('diamond', (-56, -13, 36, 27), .0343, 9., 300, 3, clear=8., keep=(2.5, .16)),
    'threads': Layer('cliff', (-3.5, 29, 15, 24), .0145, 8., 300, 8, clear=4., keep=(1.6, .06)),
    'rags': Layer('rags', (0, 30, 19, 12), .0085, 9., 330, 21, clear=3., keep=(1.6, .08)),
    'old': Layer('island', (112, -80, 50, 90), .0517, 16., 300, 4, clear=12., keep=(3., .05)),
    'bubbles': Layer('raft1', (.62, 1.55, .5, .42), .00042, .42, 330, 9, clear=.2, keep=(.02, .75)),
}


def blur(v, sigma):
    return cv2.GaussianBlur(v, (0, 0), sigma, borderType=cv2.BORDER_REFLECT)


def valley(v, ok, radius):
    """Level of the empty water: the low values nearby, smooth."""
    r = max(3, int(radius))
    k = max(1, r // 24)                              # work on a small copy
    small = cv2.resize(np.where(ok, v, np.nanmax(v)), None, fx=1 / k, fy=1 / k, interpolation=cv2.INTER_AREA)
    n = max(3, 2 * (r // k // 2) + 1)
    low = cv2.erode(blur(small, 1.), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n)))
    return cv2.resize(blur(low, n / 2.5), v.shape[::-1], interpolation=cv2.INTER_CUBIC)


def ridge(v, ok, radius):
    return -valley(-np.where(ok, v, 0), ok, radius)


def separate(layer):
    """Whiteness of the foam and glow of the bubbles, 0..1, and where they are
    known. Red light hardly comes back out of water, so the red channel shows
    the foam alone and the surplus of green and blue shows bubbles below it."""
    x, z, w, d = layer.area
    side, rows = int(w / layer.cell), int(d / layer.cell)
    rgb, _ = from_above(layer.photo, x, z, w, side, rows=rows)
    ok = ~((rgb[..., 1] < .02) & (rgb[..., 0] > .8) & (rgb[..., 2] > .8))
    # Rocks and weed are red without being bright.
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    rock = (r > 1.12 * g) & (r < .30)
    rock = blur(rock.astype(np.float32), .10 / layer.cell if layer.cell > .01 else 6) > .35
    ok &= ~rock
    ok = binary_erosion(ok, iterations=5)
    reach = layer.clear / layer.cell
    empty = valley(r, ok, reach)
    full = ridge(blur(r, 1.2), ok, reach)
    full = np.maximum(full, empty + .45 * (np.percentile(r[ok], 99) - np.percentile(r[ok], 2)))
    white = np.clip((r - empty) / (full - empty) * 1.06 - .05, 0, 1)
    cloud = np.minimum(g, b)
    back = valley(cloud, ok, reach)
    glow = np.clip((cloud - back - .85 * np.clip(r - empty, 0, None)) / (.5 * (full - empty) + .02), 0, 1)
    return rgb, white.astype(np.float32), glow.astype(np.float32), ok


def usable(layer, white, ok):
    radius, least = layer.keep
    share = blur((white > .35).astype(np.float32) * ok, radius / layer.cell) / np.maximum(.05, blur(ok.astype(np.float32), radius / layer.cell))
    return ok & (share > least)


def cut(old, new, held, fresh):
    """Where to take the new patch. held: pixels already laid. The border of the
    patch keeps the old picture, empty pixels take the new one."""
    h, w = held.shape
    diff = np.abs(old - new).sum(-1) + 1e-3
    ids = np.arange(h * w).reshape(h, w)
    source, sink = h * w, h * w + 1
    a, b, c = [], [], []
    for s, t in ((np.s_[:, :-1], np.s_[:, 1:]), (np.s_[:-1], np.s_[1:])):
        both = held[s] & held[t]
        cost = np.where(both, 4000 * (diff[s] + diff[t]), 1).astype(np.int32) + 1
        a += [ids[s].ravel(), ids[t].ravel()]
        b += [ids[t].ravel(), ids[s].ravel()]
        c += [cost.ravel(), cost.ravel()]
    much = 2 ** 28
    rim = np.zeros((h, w), bool)
    rim[[0, 1, -1, -2]] = rim[:, [0, 1, -1, -2]] = True
    keep, take = ids[held & rim], ids[~held | fresh]
    a += [np.full(len(keep), source), take]
    b += [keep, np.full(len(take), sink)]
    c += [np.full(len(keep), much), np.full(len(take), much)]
    a, b, c = (np.concatenate(v).astype(np.int32) for v in (a, b, c))
    graph = csr_matrix((c, (a, b)), shape=(h * w + 2, h * w + 2), dtype=np.int32)
    flow = maximum_flow(graph, source, sink, method='dinic').flow
    rest = graph - flow
    rest.data = np.maximum(rest.data, 0)
    rest.eliminate_zeros()
    seen = breadth_first_order(rest, source, return_predecessors=False)
    stays = np.zeros(h * w + 2, bool)
    stays[seen] = True
    return ~stays[:h * w].reshape(h, w)


def sew(source, fine, size, patch, seed, flips):
    """Tile of the given size on a torus from patches of the source."""
    rng = np.random.default_rng(seed)
    views = [(source, fine)]
    if flips:
        views += [(source[::-1, ::-1], fine[::-1, ::-1]), (source[:, ::-1], fine[:, ::-1])]
    p = patch
    free = []
    for s, ok in views:
        bad = cv2.boxFilter((~ok).astype(np.float32), -1, (p, p), normalize=False, anchor=(0, 0), borderType=cv2.BORDER_CONSTANT)
        room = bad[:s.shape[0] - p + 1, :s.shape[1] - p + 1]
        # A few unusable pixels are allowed, the cut goes around them.
        free.append(room <= max(room.min(), .02 * p * p))
    out = np.zeros((size, size, source.shape[2]), np.float32)
    laid = np.zeros((size, size), bool)
    used = [np.zeros(f.shape, np.float32) for f in free]
    n = int(np.ceil(size / (.62 * p)))
    spots = [(int((i + .5 * (j % 2)) * size / n), int(j * size / n)) for j in range(n) for i in range(n)]
    for x0, y0 in spots:
        ys, xs = (np.arange(p) + y0) % size, (np.arange(p) + x0) % size
        old, held = out[np.ix_(ys, xs)], laid[np.ix_(ys, xs)]
        best = None
        for v, (s, ok) in enumerate(views):
            f = s.astype(np.float32)
            if held.any():
                m = np.repeat(held.astype(np.float32)[..., None], f.shape[2], 2)
                score = cv2.matchTemplate(f, old, cv2.TM_SQDIFF, mask=m)
                score = score / max(1, held.sum())
            else:
                score = rng.random(free[v].shape).astype(np.float32)
            spread = float(np.nanstd(score)) or 1.
            score = np.where(free[v], score + .9 * spread * used[v], np.inf)
            i = np.unravel_index(np.argmin(score), score.shape)
            if best is None or score[i] < best[0]:
                best = (float(score[i]), v, i)
        _, v, (sy, sx) = best
        s, ok = views[v]
        new = s[sy:sy + p, sx:sx + p].astype(np.float32)
        if held.any():
            core = np.zeros((p, p), bool)
            take = cut(old, new, held, core)
        else:
            take = np.ones((p, p), bool)
        out[np.ix_(ys, xs)] = np.where(take[..., None], new, old)
        laid[np.ix_(ys, xs)] = True
        # Do not take the same place again and again.
        yy, xx = np.ogrid[:used[v].shape[0], :used[v].shape[1]]
        used[v] += np.exp(-((yy - sy) ** 2 + (xx - sx) ** 2) / (2 * (.35 * p) ** 2))
        print('.', end='', flush=True)
    print()
    return out


def wrapped(v, sigma):
    r = int(4 * sigma) + 2
    big = np.pad(v, min(r, v.shape[0]), mode='wrap')
    r = min(r, v.shape[0])
    return cv2.GaussianBlur(big, (0, 0), sigma)[r:-r, r:-r]


def rank(v):
    out = np.empty(v.size, np.float32)
    out[np.argsort(v, axis=None, kind='stable')] = (np.arange(v.size) + .5) / v.size
    return out.reshape(v.shape)


def order(white, spread):
    """The amount of foam at which each pixel gets its film. White pixels come
    first. Where the photo shows water, those next to foam come before those far
    away, so that denser foam than in the photo grows from its own threads."""
    n = white.shape[0]
    solid = np.clip((white - .10) / .9, 0, 1)
    near = wrapped(white, .004 * n) + .7 * wrapped(white, .012 * n) + .5 * wrapped(white, .035 * n)
    slow = wrapped(white, .16 * n)
    value = solid + .55 * near - (1 - spread) * 1.6 * (slow - slow.mean())
    return 1 - rank(value + 1e-4 * wrapped(white, 1.))


def build(name, work):
    layer = LAYERS[name]
    rgb, white, glow, ok = separate(layer)
    fine = usable(layer, white, ok)
    print(name, white.shape, 'usable', round(float(fine.mean()), 2), 'foam', round(float(white[fine].mean()), 2))
    stack = np.dstack([white, .6 * glow, .5 * blur(white, 4)])
    tile = sew(stack, fine, SIZE, layer.patch, layer.seed, layer.flips)
    white_, glow_ = tile[..., 0], tile[..., 1] / .6
    hold = order(white_, layer.spread)
    np.savez_compressed(work / (name + '.npz'), white=white_.astype(np.float16), glow=glow_.astype(np.float16), hold=hold.astype(np.float32))
    k = 512 / max(white.shape)
    small = lambda v: cv2.resize(v, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
    grey = lambda v: np.repeat(np.clip(v, 0, 1)[..., None], 3, 2)
    fit = lambda v: np.pad(v, ((0, 512 - v.shape[0]), (0, 512 - v.shape[1]), (0, 0)))
    half = lambda v: cv2.resize(v, (512, 512), interpolation=cv2.INTER_AREA)
    marked = small(rgb) * (.35 + .65 * small(fine.astype(np.float32)))[..., None]
    row = np.hstack([fit(marked), fit(grey(small(white) ** 2.2)), grey(half(white_) ** 2.2), grey(half(np.roll(1 - hold, 512, (0, 1))) ** 2.2)])
    show(row).save(work / (name + '-steps.jpg'), quality=90)


# UNTESTED WIP (23 Dec): never ran to the end, --pack is described but not written.
if __name__ == '__main__':
    work = Path(sys.argv[1])
    work.mkdir(parents=True, exist_ok=True)
    for name in sys.argv[2:] or LAYERS:
        build(name, work)
