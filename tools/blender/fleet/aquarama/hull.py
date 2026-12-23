"""Skin of the Riva: topsides, bottom, transom, deck with quarter decks, gangway, ledge and step. Meshes only, the lines live
in shape.py. Every function returns a kf Mesh of the starboard half, or of both halves where the part crosses the centreline.

uv0 is metric with V along the grain. uv1 starts as chart coordinates of paint.py: (height, z) on the topsides,
(distance from the keel, z) on the bottom, (x, z) on deck. paint.place() turns them into the texture.
"""
import numpy as np

from kf import fair, skin
from kf.core import Mesh, unit

import shape as S

WOOD, DECK, PAINT, CREAM = 'mahogany_topside_livery', 'mahogany_deck_livery', 'paint_livery', 'leather_vinyl_cream'
OUT = 3.4                               # beyond the last line of the deck shell, where trimming curves are closed


# ---- textures in metres -----------------------------------------------------------------------------

_tt, _tz = np.linspace(0, 1.02, 60), np.linspace(-4.40, 4.36, 220)
_T, _Z = np.meshgrid(_tt, _tz)
_step = np.linalg.norm(np.diff(S.side_at(_T, _Z)[..., :2], axis=1), axis=2)
_below = np.concatenate([np.zeros((len(_tz), 1)), np.cumsum(_step, 1)], 1)
_below = _below[:, -1:] - _below        # distance from the rail down along the frame


def _look(table, t, z, us, zs):
    a = np.clip((np.asarray(t) - us[0]) / (us[1] - us[0]), 0, len(us) - 1.000001)
    b = np.clip((np.asarray(z) - zs[0]) / (zs[1] - zs[0]), 0, len(zs) - 1.000001)
    i, j = a.astype(int), b.astype(int)
    f, g = a - i, b - j
    return (table[j, i] * (1 - f) + table[j, i + 1] * f) * (1 - g) + (table[j + 1, i] * (1 - f) + table[j + 1, i + 1] * f) * g


def below_rail(t, z):
    return _look(_below, t, z, _tt, _tz)


# ---- topside, bottom, transom ------------------------------------------------------------------------

def seam_w(n=70):
    """The line where the topside hands over to the deck shell, as (t, w)."""
    z = np.r_[np.linspace(S.BOW, 3.2, 12), np.linspace(3.3, 4.34, n)]
    t = np.minimum(S.side_t(S.seam(z), z), 1.)
    a, b = S._ends(t)
    return np.stack([t, S._unstretch((z - a) / (b - a))], 1)


def stations(step, bow=.42):
    """Shares w of the length: even steps in metres, closer at the stem."""
    n = int(8.5 / step)
    w = np.linspace(0, 1, n * 4)
    m = np.interp(w, [0, .06, .16, 1], [1, 1, 0, 0]) / bow + np.interp(w, [0, .06, .16, 1], [0, 0, 1, 1])
    s = np.r_[0, np.cumsum((m[1:] + m[:-1]) / 2)]
    return np.interp(np.linspace(0, s[-1], n), s, w)


def topside(step=.12):
    line = seam_w()
    ts = np.r_[0, np.linspace(.03, 1, 12)]
    cut = np.vstack([line[line[:, 0] < 1 - 1e-9], (line[-1, 0], 1.2), (1.2, 1.2), (1.2, line[line[:, 0] < 1 - 1e-9][0, 1])])
    sh = skin.sheet(S.side, ts, stations(step), holes=[cut], centre=False)
    m = sh.part('', WOOD)
    m.uv0 = np.stack([below_rail(sh_t(sh, m), m.P[:, 2]), m.P[:, 2]], 1)
    m.uv1 = m.P[:, [1, 2]].copy()
    return m


def sh_t(sheet, mesh):
    """Surface parameter u of the vertices of a part (sheet.part keeps it in uv0 when no girth is given)."""
    return mesh.uv0[:, 0].copy()


def bottom(step=.14):
    ss = np.array([0, .012, .16, .32, .48, .64, .80, .92, .985, 1.])
    sh = skin.sheet(S.bottom, ss, np.r_[.004, stations(step, .6)[1:]], flip=True)
    m = sh.part('', PAINT)
    s = m.uv0[:, 0].copy()
    m.uv0 = np.stack([s * S.chine(m.P[:, 2])[:, 0], m.P[:, 2]], 1)
    m.uv1 = m.uv0.copy()
    return m


def transom():
    """The leaning transom from the V of the bottom to the underside of the step."""
    a, b = np.linspace(0, 1, 15), np.linspace(0, 1, 9)
    A, B = np.meshgrid(a, b)
    foot = S.bottom(a, 1.)
    t = np.linspace(0, .5, 30)
    edge = S.side(t, 1.)
    top = .478
    y = foot[:, 1] + (top - foot[:, 1]) * B
    x = A * np.interp(y, edge[:, 1], edge[:, 0])
    P = np.stack([x, y, S.transom(x, y)], -1)
    h = 1e-3
    n = np.stack([-(S.transom(x + h, y) - S.transom(x - h, y)) / 2 / h, -(S.transom(x, y + h) - S.transom(x, y - h)) / 2 / h, np.ones_like(x)], -1)
    n[A == 0, 0] = 0
    m = skin.strip(P, unit(n), False, PAINT)
    m.uv0 = m.P[:, [0, 1]].copy()
    m.uv1 = m.P[:, [0, 1]] + [0, 10.]                 # chart of its own, see paint.py
    return m


# ---- deck ---------------------------------------------------------------------------------------------

def deck_uz(plan):
    p = np.asarray(plan, float)
    u = fair.locate(S.shell, np.abs(p[:, 0]), 0, p[:, 1], 0, 2.05)
    return np.stack([np.where(np.abs(p[:, 0]) < 1e-9, 0, u), p[:, 1]], 1)


def tail_edge(n=60, inset=.012):
    """Where the quarter deck ends behind the chrome of the step, from the side to the centreline, in (u, z)."""
    s = np.linspace(.80, 1, n)
    p = S.rim(s)[:, [0, 2]]
    d = unit(np.gradient(p, axis=0))
    p = p + np.stack([d[:, 1], -d[:, 0]], 1) * -inset * np.sign(-1)
    p[:, 0] = np.maximum(p[:, 0], 0)
    p[-1, 0] = 0
    keep = p[:, 0] < S._corner(np.minimum(p[:, 1], 4.3))[:, 0] - .004
    return deck_uz(p[keep])


def half(curve):
    """Starboard half of a closed plan curve that is symmetric, as points from the front centre to the rear centre."""
    c = np.asarray(curve)
    n = len(c) // 2 + 1
    return c[:n]


def deck_holes():
    """Cockpit, sun pad and gangway in one opening each, closed beyond the centreline (u < 0)."""
    cock, well = deck_uz(half(S.opening())), deck_uz(half(S.well()))
    out = []
    for c in (cock, well):
        out.append(np.vstack([c, (-.2, c[-1, 1]), (-.2, c[0, 1])]))
    g = S.GANGWAY
    z = np.linspace(2.672, 4.6, 40)
    side = np.stack([S.shell_u(np.full(40, g), np.minimum(z, 4.3)), z], 1)
    out.append(np.vstack([(-.2, 2.6), (side[0, 0], 2.6), side, (-.2, 4.6)]))
    return out


def deck(step=.12):
    """Foredeck, side decks and quarter decks with their rounded shoulder, down to the rail or the seam with the topside."""
    zs = np.r_[S.BOW + .03, np.linspace(-4.30, -3.7, 9), np.arange(-3.6, 3.35, step), np.linspace(3.38, 4.40, 17)]
    us = np.r_[np.linspace(0, 1, 11), 1.18, 1.36, 1.54, 1.76, 2., 3.]
    e = tail_edge()
    tail = np.vstack([e, (-.2, e[-1, 1]), (-.2, 5), (OUT, 5), (OUT, e[0, 1])])
    sh = skin.sheet(S.shell, us, zs, holes=[tail] + deck_holes(), centre=False)
    m = sh.part('', DECK)
    m.uv0 = m.P[:, [0, 2]].copy()
    m.uv1 = m.uv0.copy()
    return m


def gangway():
    """Cream floor between the quarter decks, the wooden cheeks beside it and the step."""
    g = S.GANGWAY
    z = np.unique(np.r_[np.linspace(2.655, 3.55, 10), np.linspace(3.56, 3.72, 9), np.linspace(3.75, 4.0, 5), np.linspace(4.02, 4.12, 7), 4.2, 4.3, 4.405])
    x = np.linspace(-g + .004, g - .004, 7)
    f = lambda a, q: np.stack([a, S.gangway(q) - .010 * (np.abs(a) / g) ** 6, q], -1)
    floor = skin.sheet(f, x, z, flip=True, centre=False).part('', CREAM)
    top = np.stack([np.full(len(z), g), S.deck(g, z), z], 1)
    keep = top[:, 1] > S.gangway(z) - .02
    low = np.stack([np.full(len(z), g), np.minimum(S.gangway(z) - .02, top[:, 1] - .004), z], 1)
    n = np.tile([-1., 0, 0], (len(z), 1))
    cheek = skin.strip([top[keep], low[keep]], [n[keep], n[keep]], False, WOOD)
    cheek.uv0 = cheek.P[:, [1, 2]].copy()
    cheek.uv1 = np.stack([np.full(len(cheek.P), 1.2), cheek.P[:, 2] * 0 + .5], 1)
    return Mesh.join([floor, skin.both(cheek)])


# ---- ledge ----------------------------------------------------------------------------------------------

def ledge(n=90):
    """Varnished ledge from z 1.04 round the tail: top, edge and the underside that runs back to hull and transom."""
    s = np.r_[np.linspace(0, .10, 14)[:-1], np.linspace(.10, .74, 26)[:-1], np.linspace(.74, 1, n - 39)]
    r = S.rim(s)
    d = unit(np.gradient(r[:, [0, 2]], axis=0))
    out = np.stack([-d[:, 1], 0 * s, d[:, 0]], 1) * np.sign(-1)
    out = np.where((out[:, :1] * r[:, :1] + out[:, 2:] * (r[:, 2:] - 2.)) < 0, -out, out)
    edge = r - out * .016
    z = np.minimum(r[:, 2], 4.05)
    wall = np.stack([S.side_x(r[:, 1] + .008, z) - .004, r[:, 1] + .008, z], 1)
    under_y = r[:, 1] - .016 - np.interp(s, [0, .12, .5, .8, 1], [.0, .035, .072, .05, .012])
    hull = np.stack([S.side_x(under_y, z) - .004, under_y, z], 1)
    xt = np.minimum(r[:, 0], .885)
    stern = np.stack([xt, under_y, S.transom(xt, under_y) - .004], 1)
    k = fair.fade(4.02, 4.17, r[:, 2])[:, None]
    inner_top = wall * (1 - k) + (edge - out * .010) * k
    inner_low = hull * (1 - k) + stern * k
    top_e, low_e = edge + [0, .010, 0], edge - [0, .013, 0]
    for p in (inner_top, inner_low, top_e, low_e):
        p[-1, 0] = 0
    up = np.tile([0., 1, 0], (len(s), 1))
    e = low_e - inner_low
    t = unit(np.gradient(r, axis=0))
    down = unit(np.cross(t, e))
    down = np.where(down[:, 1:2] > 0, -down, down)
    rows = [inner_top, top_e, top_e, low_e, low_e, inner_low]
    m = skin.strip(rows, [up, up, out, out, down, down], False, WOOD)
    m.uv0 = np.stack([np.repeat([0, .06, .06, .085, .085, .16], len(s)), np.tile(fair.arc_length(r), 6)], 1)
    m.uv1 = np.stack([np.full(len(m.P), 1.2), np.full(len(m.P), .5)], 1)
    return m


def skin_parts(step=.12):
    """name -> Mesh of the whole boat skin."""
    return {'topside': skin.both(topside(step)), 'bottom': skin.both(bottom()), 'transom': skin.both(transom()),
            'deck': skin.both(deck(step)), 'gangway': gangway(), 'ledge': skin.both(ledge())}
