"""Skin of the Riva: topsides, bottom, transom, deck with quarter decks, gangway, ledge and step. Meshes only, the lines live
in shape.py. Every function returns a kf Mesh of the starboard half, or of both halves where the part crosses the centreline.

There is no livery texture. Every edge of colour (stripes, boards, golden lines) is an edge of the mesh, so it stays sharp
from the helm and from the helicopter. Colours sit in the vertex colour as a share of the material's colour, occlusion in
its alpha. The fine grain and the golden seams of the planks come from the engine (`mahogany`, `mahogany_deck`).

uv0 is metric with V along the grain: (metres below the rail, z) on the topsides, (x, z) on deck, turned on the quarter decks.
"""
import numpy as np

from kf import fair, skin
from kf.core import Mesh, unit

import shape as S

WOOD, DECK, PAINT, CREAM = 'mahogany', 'mahogany_deck', 'paint', 'leather_vinyl_cream'
COLOURS = {WOOD: '#8f3713', DECK: '#94491d', PAINT: '#efede6', CREAM: '#d9d4c6'}
WHITE, TURQUOISE, RED, GOLD = '#efede6', '#5cc0cb', '#6e1f22', '#d9a441'
SIDE, KING, EDGE, SHEET = '#8a3312', '#7a2c12', '#7a2c12', '#80300f'
OUT = 3.4                               # beyond the last line of the deck shell, where trimming curves are closed
PLANK = .038                            # seam to seam


def linear(colour):
    c = np.array([int(colour[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.where(c < .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)


def tint(mesh, colour):
    """Give a mesh a colour of its own, as a share of its material's colour (at most 1)."""
    share = np.minimum(linear(colour) / linear(COLOURS[mesh.materials[0]]), 1)
    mesh.color = np.tile([*share, 1.], (len(mesh.P), 1))
    return mesh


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


def heights():
    """Stations and heights of the painted lines: top of the white line, top and bottom of the turquoise, over the full length."""
    z = np.r_[np.linspace(-4.05, -3.2, 12), np.linspace(-3.1, 4.36, 60)]
    return z, S.stripes(z).T


def topside(step=.12):
    """Wood down to the white line, painted below it."""
    line = seam_w()
    cut = np.vstack([line[line[:, 0] < 1 - 1e-9], (line[-1, 0], 1.2), (1.2, 1.2), (1.2, line[line[:, 0] < 1 - 1e-9][0, 1])])
    z, lines = heights()
    regions = {}
    for name, y in (('white', lines[2]), ('turquoise', lines[1]), ('line', lines[0])):
        t = S.side_t(y, z)
        a, b = S._ends(t)
        c = np.stack([t, S._unstretch((z - a) / (b - a))], 1)[t > -.12]
        regions[name] = np.vstack([c, (c[-1, 0], 1.2), (-.4, 1.2), (-.4, c[0, 1])])
    ts = np.r_[0, np.linspace(.03, 1, 12)]
    sh = skin.sheet(S.side, ts, stations(step), holes=[cut], splits=regions, centre=False)
    out = []
    for name, colour in (('', SIDE), ('line', WHITE), ('turquoise', TURQUOISE), ('white', WHITE)):
        m = sh.part(name, PAINT if name else WOOD)
        m.uv0 = np.stack([below_rail(m.uv0[:, 0], m.P[:, 2]), m.P[:, 2]], 1)
        out.append(tint(m, colour))
    return Mesh.join(out)


def on_bottom(y, z):
    """Share s of the bottom at a height, beyond 1 where the line lies above the chine."""
    lo, hi = np.zeros(len(z)), np.full(len(z), 1.6)
    for _ in range(40):
        s = (lo + hi) / 2
        low = S.bottom_at(s, z)[:, 1] < y
        lo, hi = np.where(low, s, lo), np.where(low, hi, s)
    return (lo + hi) / 2


def bottom(step=.14):
    """White from the bow to a slanted edge near z -1, dark red behind it. The stripes and the wood cross the chine forward."""
    def v_of(z, s):
        end = S.transom(s * .90, s * .118)
        return S._unstretch((z - S.CHINE_START) / (end - S.CHINE_START))
    z = np.r_[np.linspace(S.CHINE_START + .002, -3.5, 22), np.linspace(-3.45, -1.2, 40)]
    regions = {}
    s = np.linspace(-.1, 1.2, 12)
    edge = -1.315 + (1.315 - .835) * np.clip(s, 0, 2)
    regions['red'] = np.vstack([np.stack([s, v_of(edge, s)], 1), (1.2, 1.2), (-.1, 1.2)])
    for name, y in (('wood', S.stripes(z)[:, 0]), ('line', S.stripes(z)[:, 1]), ('turquoise', S.stripes(z)[:, 2])):
        q = on_bottom(y, z)
        q = np.where(S.keel(z) > y, -.1, q)
        c = np.stack([q, v_of(z, q)], 1)[q < 1.25]
        regions[name] = np.vstack([c, (1.4, c[-1, 1]), (1.4, -.2), (-.1, -.2)])
    ss = np.array([0, .012, .16, .32, .48, .64, .80, .92, .985, 1.])
    sh = skin.sheet(S.bottom, ss, np.r_[.004, stations(step, .6)[1:]], splits=regions, flip=True)
    out = []
    for name, colour in (('', WHITE), ('red', RED), ('turquoise', TURQUOISE), ('line', WHITE), ('wood', SIDE)):
        m = sh.part(name, WOOD if name == 'wood' else PAINT)
        m.uv0 = np.stack([m.uv0[:, 0] * S.chine(m.P[:, 2])[:, 0], m.P[:, 2]], 1)
        out.append(tint(m, colour))
    return Mesh.join(out)


def transom():
    """The leaning transom from the V of the bottom to the underside of the step, painted like the sides."""
    foot = S.bottom(np.linspace(0, 1, 15), 1.)
    edge = S.side(np.linspace(0, .5, 30), 1.)
    lines = S.stripes(4.18)
    a = np.linspace(0, 1, 15)
    h, out = 1e-3, []
    for lo, hi, n, colour in ((None, lines[2], 5, WHITE), (lines[2], lines[1], 2, TURQUOISE), (lines[1], lines[0], 2, WHITE), (lines[0], .480, 3, SIDE)):
        A, B = np.meshgrid(a, np.linspace(0, 1, n))
        y = (foot[:, 1] if lo is None else lo) * (1 - B) + hi * B
        x = A * np.interp(y, edge[:, 1], edge[:, 0])
        P = np.stack([x, y, S.transom(x, y)], -1)
        N = np.stack([-(S.transom(x + h, y) - S.transom(x - h, y)) / 2 / h, -(S.transom(x, y + h) - S.transom(x, y - h)) / 2 / h, np.ones_like(x)], -1)
        N[A == 0, 0] = 0
        m = skin.strip(P, unit(N), False, WOOD if colour == SIDE else PAINT)
        m.uv0 = m.P[:, [1, 0]].copy()
        out.append(tint(m, colour))
    return Mesh.join(out)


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


KING_HALF = .0875                       # the king plank is 175 mm wide

# Inner edge of the dark margin board round the foredeck: mean of both sides in IMG_2982. x, z
_margin = np.array([(.0875, -4.018), (.165, -3.994), (.257, -3.944), (.340, -3.878), (.437, -3.774), (.543, -3.646), (.664, -3.477), (.780, -3.286), (.887, -3.065),
                    (.982, -2.795), (1.055, -2.435), (1.085, -2.040), (1.066, -1.680), (1.050, -1.45)])
# Planked field of a quarter deck: along the gangway, golden line across, slanting edge, front beyond the well. IMG_2973
QUARTER = np.array([(.268, 2.60), (.268, 3.578), (.552, 3.578), (.700, 2.45)])
KNUCKLE = 3.612


def margin(step=.06):
    p = _margin
    f = fair.batten(fair.arc_length(p), p, .010, spans=14, pinned=(0,))
    return f(np.linspace(0, f.b, int(f.b / step)))


def band(line, width):
    """Closed outline of a narrow strip along a plan line, in (u, z)."""
    p = np.asarray(line, float)
    d = unit(np.gradient(p, axis=0))
    n = np.stack([-d[:, 1], d[:, 0]], 1) * width / 2
    return deck_uz(np.vstack([p + n, (p - n)[::-1]]))


def deck_regions():
    edge = margin()
    king = fair.densify([(KING_HALF, -4.018), (KING_HALF, -1.6)], .25)
    q = QUARTER
    g = .0045
    out = {'gold1': band(np.vstack([king[::-1][:-1], edge]), g), 'gold2': band(fair.densify(q[:3], .12), g), 'gold3': band(fair.densify(q[2:], .12), g)}
    out['fore'] = deck_uz(np.vstack([edge, (.8, -1.3), (KING_HALF, -1.3), king[::-1][1:-1]]))
    out['quarter'] = deck_uz(fair.densify(q, .12, closed=True))
    out['king'] = np.array([(-.1, -5), (-.1, -1.0), (S.shell_u(KING_HALF, -1.0), -1.0), *deck_uz(king[::-1]), (S.shell_u(KING_HALF, -4.018), -4.018), (S.shell_u(KING_HALF, -4.2), -4.2), (.5, -5)])
    u = np.linspace(-.2, 1.02, 9)
    x = np.clip(u, 0, 1) * .70
    out['sheet'] = np.vstack([np.stack([u, KNUCKLE + .085 * x * x], 1), (1.02, 4.8), (-.2, 4.8)])
    return out


def deck(step=.12):
    """Foredeck, side decks and quarter decks with their rounded shoulder, down to the rail or the seam with the topside."""
    zs = np.r_[S.BOW + .03, np.linspace(-4.30, -3.7, 9), np.arange(-3.6, 3.35, step), np.linspace(3.38, 4.40, 17)]
    us = np.r_[np.linspace(0, 1, 11), 1.18, 1.36, 1.54, 1.76, 2., 3.]
    e = tail_edge()
    tail = np.vstack([e, (-.2, e[-1, 1]), (-.2, 5), (OUT, 5), (OUT, e[0, 1])])
    sh = skin.sheet(S.shell, us, zs, holes=[tail] + deck_holes(), splits=deck_regions(), centre=False)
    look = {'': (WOOD, EDGE), 'fore': (DECK, '#8c451c'), 'quarter': (DECK, '#8c451c'), 'king': (WOOD, KING), 'sheet': (WOOD, SHEET),
            **{f'gold{i}': (PAINT, GOLD) for i in (1, 2, 3)}}
    out = []
    for name in sh.names():
        m = tint(sh.part(name, look[name][0]), look[name][1])
        x, y, z = m.P.T
        m.uv0 = np.stack([z * 1.2, x], 1) if name == 'sheet' else np.stack([x - (KING_HALF if name == 'fore' else QUARTER[0, 0] if name == 'quarter' else 0), z], 1)
        out.append(m)
    return Mesh.join(out)


def gangway():
    """Cream floor between the quarter decks, the wooden cheeks beside it and the step."""
    g = S.GANGWAY
    z = np.unique(np.r_[np.linspace(2.655, 3.55, 10), np.linspace(3.56, 3.72, 9), np.linspace(3.75, 4.0, 5), np.linspace(4.02, 4.12, 7), 4.2, 4.3, 4.405])
    x = np.linspace(-g + .004, g - .004, 7)
    f = lambda a, q: np.stack([a, S.gangway(q) - .010 * (np.abs(a) / g) ** 6, q], -1)
    floor = tint(skin.sheet(f, x, z, flip=True, centre=False).part('', CREAM), COLOURS[CREAM])
    top = np.stack([np.full(len(z), g), S.deck(g, z), z], 1)
    keep = top[:, 1] > S.gangway(z) - .02
    low = np.stack([np.full(len(z), g), np.minimum(S.gangway(z) - .02, top[:, 1] - .004), z], 1)
    n = np.tile([-1., 0, 0], (len(z), 1))
    cheek = skin.strip([top[keep], low[keep]], [n[keep], n[keep]], False, WOOD)
    cheek.uv0 = cheek.P[:, [1, 2]].copy()
    return Mesh.join([floor, skin.both(tint(cheek, SIDE))])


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
    return tint(m, SIDE)


def skin_parts(step=.12):
    """name -> Mesh of the whole boat skin."""
    return {'topside': skin.both(topside(step)), 'bottom': skin.both(bottom()), 'transom': skin.both(transom()),
            'deck': skin.both(deck(step)), 'gangway': gangway(), 'ledge': skin.both(ledge())}
