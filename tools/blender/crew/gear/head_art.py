"""Graphics for the head gear, drawn in metres on boards that stand around the helmet.

    side = Board(canvas, (0, 1, 0), (0, 0, 1))       a board seen from the side: drawing coordinates are (ahead, up)
    d = side.distance(curve([...], [...]))           distance on the shell to a closed outline, negative inside
    side.fill(d, '#101114')                          the area; side.fill(d, '#fff', grow=.002) the same, 2 mm larger
    side.stripe(d, 0, .0015, '#c9ccd1')              a pinstripe between two distances from the outline
    letter(canvas, 'KEEL', centre, right, up, width) lettering on both sides, readable from outside

The board is mirrored through the helmet, so one drawing from the side paints both sides.
"""
import numpy as np

import paint
from hz import shape2d


def curve(*runs, samples=8, closed=True):
    """Outline of smooth runs with corners where they meet. Every run is a list of points; two points are a straight."""
    out = []
    for run in runs:
        pts = [tuple(p) for p in run]
        out += pts[:-1] if len(pts) == 2 else shape2d.catmull_rom(pts, samples)[:-1]
    if not closed:
        out.append(tuple(runs[-1][-1]))
    return np.array(out)


def blade(spine, widths, samples=10):
    """Outline of a tapering stroke along a smooth spine. Widths at the spine points, 0 is a pointed end."""
    s = np.array(shape2d.catmull_rom([tuple(p) for p in spine], samples))
    w = np.interp(np.arange(len(s)) / samples, np.arange(len(widths)), widths)
    t = np.gradient(s, axis=0)
    n = np.stack([-t[:, 1], t[:, 0]], -1) / np.maximum(np.linalg.norm(t, axis=1), 1e-9)[:, None]
    return np.concatenate([s + n * w[:, None] / 2, (s - n * w[:, None] / 2)[::-1]])


class Board:
    """A drawing plane. `only` limits it to a part of the canvas, for example one side of the helmet."""

    def __init__(self, canvas, right, up, only=None):
        self.c, t = canvas, canvas.t
        self.axes = np.array([right, up], float)
        self.cells = np.nonzero(t.inside if only is None else t.inside & only)
        self.q = (t.p[self.cells] @ self.axes.T).astype(np.float32)
        self.n = (t.n[self.cells] @ self.axes.T).astype(np.float32)
        self.texel = t.metres[self.cells]

    REACH = .03     # distances are exact this far from an outline, farther away only the side counts

    def distance(self, outline, closed=True):
        """Signed distance on the surface for every texel. Where the shell turns away from the board a step on the board
        is a longer way on the shell; the normal tells by how much."""
        a = np.asarray(outline, np.float32)
        b = np.roll(a, -1, 0) if closed else a[1:]
        a = a if closed else a[:-1]
        x, y = self.q[:, 0], self.q[:, 1]
        best, odd = np.full(len(x), self.REACH ** 2, np.float32), np.zeros(len(x), bool)
        ahead = np.zeros((len(x), 2), np.float32)
        for p0, p1 in zip(a, b):
            e = p1 - p0
            if e @ e < 1e-12:
                continue
            (x0, y0), (x1, y1) = np.minimum(p0, p1) - self.REACH, np.maximum(p0, p1) + self.REACH
            k = np.flatnonzero((x > x0) & (x < x1) & (y > y0) & (y < y1))
            q = self.q[k] - p0
            away = q - np.clip(q @ e / (e @ e), 0, 1)[:, None] * e
            d = away[:, 0] ** 2 + away[:, 1] ** 2
            near = d < best[k]
            best[k[near]], ahead[k[near]] = d[near], away[near]
            if closed and p0[1] != p1[1]:
                k = np.flatnonzero((y >= min(p0[1], p1[1])) & (y < max(p0[1], p1[1])))
                odd[k] ^= x[k] < p0[0] + e[0] * (y[k] - p0[1]) / e[1]
        d = np.sqrt(best)
        lean = (ahead * self.n).sum(1) / np.maximum(d, 1e-9)
        return np.where(odd, -d, d) / np.sqrt(np.maximum(1 - lean ** 2, .02))

    def _put(self, mask, colour, finish):
        full = np.zeros(len(self.c.t.p))
        full[self.cells] = mask
        self.c.fill(full, colour, **finish)
        return self

    def fill(self, d, colour=None, grow=0.0, **finish):
        return self._put(paint.soft(d - grow, self.texel), colour, finish)

    def stripe(self, d, low, high, colour=None, **finish):
        return self._put(paint.band(d, low, high, self.texel), colour, finish)

    def line(self, points, width, colour=None, **finish):
        """A line of constant width, 0-length ends round."""
        return self._put(paint.soft(self.distance(points, closed=False) - width / 2, self.texel), colour, finish)


def letter(canvas, word, centre, right, up, width, colour='#ffffff', both=True, depth=.05, facing=.2, font='bahnschrift', weight=700,
           slant=0.0, spacing=0.0, **finish):
    """Lettering of `width` metres. The place is given on starboard; `both` repeats it on port, readable there too."""
    picture = paint.text(word, font=font, weight=weight if font == 'bahnschrift' else None, slant=slant, spacing=spacing)
    centre, right, up = (np.asarray(v, float) for v in (centre, right, up))
    canvas.decal(picture, centre, right, up, width, colour, depth=depth, facing=facing, **finish)
    if both:
        m = np.array([-1.0, 1, 1])
        canvas.decal(picture, centre * m, -right * m, up * m, width, colour, depth=depth, facing=facing, **finish)
