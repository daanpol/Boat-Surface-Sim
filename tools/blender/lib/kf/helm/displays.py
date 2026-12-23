"""Chart plotters, engine displays, race loggers and small electronics.

    garmin(node, at, model='8622' | '8612' | '7612' | '7', page='garmin_engine', cover=False)
    vesselview(node, at, model='903' | '4', page='vesselview', cover=False)

Every unit stands on the panel (w = 0) with its middle on `at`, u right, v up, w out to the driver. The housing goes into
`node`. The live picture is a child node screen_<page>: one quad, material `screen`, uv 0..1 over the visible picture
with v upwards, extras page, px (pixels, width and height) and size (metres). It lies flush in the front glass, which
runs on around it as a black border, so that a reflection crosses the edge of the picture without a step.
A unit with its sun cover on has no screen node. hole_of(unit) names the panel cut-out where a unit needs one.
"""
import math

import numpy as np

from . import mats
from .geo import Geo, chunk, fill, grid_faces, loop, move, near, outline, rect, rot, segs, sheet, unit
from .switches import mercury_mark, printed

MM = .001

mats.use('alloy_brushed_black', '#46474c', .36, 1.)          # painted trim of the plotters: dark, but a metal highlight
mats.use('plastic_gloss_violet', '#2a1470', .05, 1.)         # coated glass: what it mirrors turns violet, black stays black
mats.use('plastic_satin_graphite', '#303134', .42)
mats.use('plastic_cover_grey', '#cfd1d3', .55)


# ---- building blocks -------------------------------------------------------------------------------------------

def _solid(shape, top, mat, edge=.0012, foot=0., holes=(), face=None, step=None, bseg=3):
    """Body with walls square to the panel along `shape`, from w = foot up to the surface w = top(u, v), a number for a
    flat face. The edge between them is rounded with radius `edge`. face: material of the front, False: open."""
    rise = top if callable(top) else lambda u, v: np.full(len(u), float(top))

    def skin(q, e=2e-4):
        u, v = q[:, 0], q[:, 1]
        a, b = (rise(u + e, v) - rise(u - e, v)) / (2 * e), (rise(u, v + e) - rise(u, v - e)) / (2 * e)
        return np.stack([u, v, rise(u, v)], 1), unit(np.stack([-a, -b, np.ones(len(u))], 1))
    turn = np.radians(np.linspace(0, 90, (segs(bseg, 1) if edge else 0) + 1))
    step = step if near() or step is None else step * 2
    g, front = Geo(), []
    for i, o in enumerate([shape, *holes]):
        p, n = loop(o)
        n = n if i == 0 else -n
        if step:
            p, n = _cut(p, n, step)
        out, c = np.c_[n, np.zeros(len(n))], np.r_[0:len(p), 0]
        P, N = [np.c_[p, np.full(len(p), foot)]], [out]
        for t in turn:
            Q, W = skin(p - n * edge * (1 - math.cos(t)))
            P.append(Q - (0, 0, edge * (1 - math.sin(t))))
            N.append(unit(out * math.cos(t) + W * math.sin(t)))
        s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p[c], axis=0), axis=1))]
        uv = np.stack([np.stack([s, q[c, 2]], 1) for q in P])
        g.add(chunk(mat, np.stack(P)[:, c], np.stack(N)[:, c], uv, grid_faces(len(P), len(c))))
        front.append(p - n * edge)
    if face is not False:
        V, F = fill(front, step)
        P, N = skin(V)
        g.add(chunk(face or mat, P, N, V, F))
    return g


def _cut(p, n, step):
    """Points along long straight runs, so that a wall can follow a domed front."""
    q, m = [], []
    for i in range(len(p)):
        j = (i + 1) % len(p)
        k = max(1, int(math.ceil(math.dist(p[i], p[j]) / step)))
        for t in np.arange(k) / k:
            q.append(p[i] + (p[j] - p[i]) * t)
            m.append(unit(n[i] + (n[j] - n[i]) * t) if t else n[i])
    return np.array(q), np.array(m)


def _ring(outer, inner, w, mat, shade=1.):
    """Flat ring between two outlines. shade < 1: the floor of a gap that no light reaches."""
    V, F = fill([loop(outer)[0], loop(inner)[0]])
    C = None if shade == 1 else np.tile((shade ** .5,) * 3 + (shade,), (len(V), 1))
    return chunk(mat, np.c_[V, np.full(len(V), w)], np.tile((0, 0, 1.), (len(V), 1)), V, F, C=C)


def _glass(shape, picture, w, mat='plastic_gloss_black', edge=.0006, depth=.002):
    """Front glass with its face at w and an opening for the picture, whose edge is not rounded: on the real thing the
    glass covers the picture too. picture: (width, height, u, v)."""
    p, n = loop(shape)
    g = sheet((p, n), mat, depth, edge, 2, face=False)
    return g.add(_ring((p - n * edge, n), rect(picture[0], picture[1], 0, 1, *picture[2:]), 0, mat)).moved(move(z=w))


def _picture(node, at, page, px, w, h):
    """The live picture, facing along w."""
    q = node.child(f'screen_{page}', at, page=page, px=[int(x) for x in px], size=[round(w, 5), round(h, 5)])
    uv = np.array([(0., 0), (1, 0), (1, 1), (0, 1)])
    q.add(chunk('screen', np.c_[(uv - .5) * (w, h), np.zeros(4)], np.tile((0, 0, 1.), (4, 1)), uv, [(0, 1, 2), (0, 2, 3)]))
    return q


def _slope(v0, w0, v1, w1):
    """Height of a plane that falls from w0 at v0 to w1 at v1."""
    return lambda u, v: w0 + (v - v0) * (w1 - w0) / (v1 - v0)


# ---- marks -----------------------------------------------------------------------------------------------------

def garmin_word(c, x, y, h, ink):
    """Word mark of the plotters in our own wide letters, h = capital height in mm, about the middle (x, y)."""
    s, T = .22, np.array
    t = np.radians(np.linspace(38, 322, 40))
    e = np.stack([np.cos(t), np.sin(t)], 1)
    G = [np.concatenate([e * (.575, .5) + (.575, .5), (e * (.575 - s, .5 - s) + (.575, .5))[::-1]]), T([(.62, .54), (1.15, .54), (1.15, .09), (.93, .09), (.93, .34), (.62, .34)])]
    A = [T([(0, 0), (.235, 0), (.33, .20), (.76, .20), (.855, 0), (1.09, 0), (.655, 1), (.435, 1)]), T([(.415, .38), (.545, .70), (.675, .38)])[::-1]]
    a = np.radians(np.linspace(90, -90, 14))
    arc = np.stack([np.cos(a), np.sin(a)], 1)
    R = [T([(0, 0), (0, 1), (s, 1), (s, 0)]), np.concatenate([[(s * .5, 1)], arc * .325 + (.66, .675), [(s * .5, .35), (s * .5, .35 + s * .9), ], (arc * (.325 - s) + (.66, .675))[::-1], [(s * .5, 1 - s)]]), T([(.48, .40), (.74, .40), (1.01, 0), (.74, 0)])]
    M = [T([(0, 0), (0, 1), (.25, 1), (.595, .38), (.94, 1), (1.19, 1), (1.19, 0), (.97, 0), (.97, .62), (.64, .04), (.55, .04), (.22, .62), (.22, 0)])]
    N = [T([(0, 0), (0, 1), (.23, 1), (.87, .36), (.87, 1), (1.09, 1), (1.09, 0), (.86, 0), (.22, .64), (.22, 0)])]
    at = 0.
    word = []
    for letter, gap in ((G, .11), (A, .13), (R, .24), (M, .30), ([T([(0, 0), (0, 1), (s, 1), (s, 0)])], .30), (N, 0)):
        word.append([p + (at, 0) for p in letter])
        at += max(p[:, 0].max() for p in letter) + gap
    for letter in word:
        parts = [letter] if letter is word[1] else [[p] for p in letter]         # the A has a counter, others overlap
        for part in parts:
            c.shape([(p - (at / 2, .5)) * h + (x, y) for p in part], ink)


def power_mark(c, x, y, r, ink, line=.8):
    """Ring with a gap on top and a stroke in it."""
    c.band(x, y, r - line, r, 36, 324, ink)
    c.rect(x, y + r * .72, line, r * .95, ink, line / 2)


# ---- Garmin ----------------------------------------------------------------------------------------------------

# mm. w h: housing. glass: height of the front glass. pic: picture width, height, its middle from the middle of the
# housing. word: width of the maker's name and its height above the lower edge. power: place of the mark
GARMIN = {
    '8622': dict(w=528, h=351, glass=326, pic=(478, 269, 0, 2.4), px=(1920, 1080), deep=18., r=7., word=(45.5, 27.5), power=(236, -149, 3.5)),
    '8612': dict(w=303, h=216, glass=195, pic=(257, 145, -7.3, .5), px=(1280, 720), deep=15., r=6., word=(30, 20.5), power=(131, 71, 2.6), xsv=1),
    '7612': dict(w=332, h=227, glass=205, pic=(261, 163, -10.2, .6), px=(1280, 800), deep=15., r=6., word=(31.4, 21.6), power=(142.5, 77, 2.8), xsv=1),
    '7': dict(w=224, h=143, glass=124, pic=(154.2, 86.7, 0, 3.), px=(1280, 720), deep=13., r=6., word=(30, 19.), power=(96, -48, 2.6)),
}


def _garmin_print(c, s):
    """White print on the glass, drawn over the whole housing."""
    ink = '#e4e6e8'
    garmin_word(c, s['pic'][2], -s['h'] / 2 + s['word'][1], s['word'][0] / 6.85, ink)
    x, y, r = s['power']
    power_mark(c, x, y, r, ink, r * .23)
    if s.get('xsv'):
        c.text('GPSMAP', s['pic'][2] - s['pic'][0] / 2, s['h'] / 2 - 21, 3., ink, 'bold', align='l', sx=1.15)
        c.text('XSV', s['pic'][2] - s['pic'][0] / 2 + 23.5, s['h'] / 2 - 21, 3., ink, 'bold', align='l', sx=1.25)
        c.disc(x, y - 13.5, .7, '#9fb4c8')                                     # light sensor


def _card_door(s, w):
    """Glossy lid of the card slot in the lower right corner, with its shadow gap."""
    a, b = 21., 56. * s['h'] / 227
    x, y = s['w'] / 2 - 2.6 - a / 2, -s['glass'] / 2 + 1.6 + b / 2
    door = rect(a * MM, b * MM, 1.2 * MM, 2)
    g = _ring(rect((a + 1.1) * MM, (b + 1.1) * MM, 1.6 * MM, 2), door, w + .00004, 'plastic_gloss_black', .12)
    g.add(sheet(door, 'plastic_gloss_black', .0008, .0005, 2).moved(move(z=.0009 + w)))
    g.add(sheet(rect((a - 3) * MM, .9 * MM, .3 * MM, 1), 'plastic_satin_graphite', .0004, .0002, 1).moved(move(0, (b / 2 + .1) * MM, w + .0010)))
    return g.moved(move(x * MM, y * MM))


def garmin(node, at, model='8622', page='garmin_engine', cover=False):
    """Glass helm plotter: a sheet of dark glass between two sloping metal trims. model: '8622' 22 inch (MTI),
    '8612' 12 inch, '7612' the 12 inch unit in the photos of the 2016 Cigarette, '7' 7 inch (Sea Ray).
    cover: with the grey sun cover on, then there is no picture. Returns the screen node or None."""
    s = GARMIN[model]
    if cover:
        node.add(garmin_cover(s['w'] + 3, s['h'] - (8 if model == '7' else -3), 7 if model == '7' else 4), at)
        return None
    w, h, gh, deep = (s[k] * MM for k in ('w', 'h', 'glass', 'deep'))
    lip, gap = 1.6 * MM, .55 * MM
    case = rect(w, h, s['r'] * MM, 4)
    pane = rect(w - 2 * lip, gh, .5 * MM, 1)
    g = _solid(rect(w, gh + 2 * gap, 0, 1), deep - .4 * MM, 'plastic_satin_black', .0009, face=False)
    g.add(_ring(rect(w - 1.8 * MM, gh + 2 * gap, 0, 1), rect(w - 2 * lip - .001, gh - .001, 0, 1), deep - .0012, 'plastic_satin_black', .1))
    for side in (1, -1):                                       # trims with round outer corners, falling to the panel
        v0, v1 = gh / 2 + gap, h / 2
        p, n = loop(case)
        keep = p[:, 1] * side > v0
        q, m = p[keep], n[keep]
        q = np.concatenate([q[np.argsort(-q[:, 0] * side)], [(-w / 2 * side, v0 * side), (w / 2 * side, v0 * side)]])
        g.add(_solid(outline(q, 0, smooth=24), _slope(v0 * side, deep - .0002, v1 * side, deep * .52), 'alloy_brushed_black', .0009))
    pic = [x * MM for x in s['pic']]
    g.add(_glass(pane, pic, deep))
    if s.get('xsv'):
        g.add(_card_door(s, deep))
    if near():
        g.add(printed(f'garmin_{model}', w, h, lambda c: _garmin_print(c, s)), move(z=deep))
    node.add(g, at)
    return _picture(node, at @ move(pic[2], pic[3], deep), page, s['px'], pic[0], pic[1])


def garmin_cover(w, h, taper=0.):
    """Grey sun cover, mm: soft top, two long waves across it, the word and a triangle in raised letters.
    taper: how much narrower the lower edge is on each side."""
    a, b, d = w / 2 * MM, h / 2 * MM, 17 * MM
    k = taper * MM
    cut = 9 * MM
    shape = [(-a + k + 2 * cut, -b), (a - k - 2 * cut, -b), (a - k - .002, -b + cut), (a, b - cut), (a - 2.2 * cut, b), (-a + 2.2 * cut, b), (-a, b - cut), (-a + k + .002, -b + cut)]
    wave = taper == 0

    def top(u, v):
        soft = 1.6 * MM * ((u / a) ** 4 + (v / b) ** 4)
        x = u / a
        crest = [b * (.52 + .16 * np.sin(x * 1.9 + .2)), b * (-.50 + .17 * np.sin(x * 1.9 - .5))] if wave else [b * .60 + 0 * u, -b * .62 + 0 * u]
        rise = sum(np.exp(-np.maximum((v - q) * m, 0) / (.05 * b)) * np.exp(-np.maximum(-(v - q) * m, 0) / (.40 * b)) for q, m in zip(crest, (1, -1)))
        return d - soft + rise * (1.5 if wave else .5) * MM
    g = _solid(outline(shape, 5 * MM, 4), top, 'plastic_cover_grey', .003, step=9 * MM if near() else 40 * MM, bseg=4)
    if near():
        wide = .50 * w if wave else .62 * w

        def ink(c):
            garmin_word(c, 0, 0, wide / 6.85, '#56616f')
            x, y, r = wide * .445, wide * .172, wide * .050
            c.shape([outline([(x - r * 1.15, y - r, r * .3), (x + r * 1.15, y - r, r * .3), (x, y + r, r * .3)], 0.)[0]], '#2f97e0')
        g.add(printed(f'garmin_cover_{round(w)}', wide * 1.04 * MM, wide * .46 * MM, ink), move(0, -.02 * h * MM, d + .0004))
    return g


# ---- Mercury ---------------------------------------------------------------------------------------------------

def _groove(points, width, mat, depth=.0004):
    """V groove across a surface: two flanks that catch the light from opposite sides. points: (position, normal)."""
    P, U = (np.array(x, float) for x in zip(*points))
    d = unit(np.gradient(P, axis=0))
    r = np.cross(d, U) * width / 2
    g = Geo()
    for k in (-1, 1):
        a, b = P + r * k + U * .00006, P + U * .00005
        n = unit(U * width / 2 - r / np.linalg.norm(r, axis=1, keepdims=True) * k * depth * 1.6)
        C = np.concatenate([np.tile((1, 1, 1, .8), (len(P), 1)), np.tile((.35, .35, .35, .25), (len(P), 1))])
        g.add(chunk(mat, np.concatenate([a, b]), np.concatenate([n, n]), np.zeros((2 * len(P), 2)), grid_faces(2, len(P)), C=C))
    return g


def vesselview(node, at, model='903', page='vesselview', cover=False):
    """Engine maker's display. model '903': 9 inch coated glass in a thin graphite frame with two cut marks near every
    corner (MTI). '4': small mono display with five keys (Cigarette). cover: grey rubber cover of the small one."""
    if model == '4':
        raise NotImplementedError
    w, h, deep = 232 * MM, 164 * MM, 12 * MM
    bar, side, gap = 7. * MM, 3.6 * MM, .5 * MM
    g = Geo()
    gw, gh = w - 2 * side - 2 * gap, h - 2 * bar - 2 * gap
    g.add(_solid(rect(w - .002, h - .002, .002, 2), deep - .0016, 'plastic_satin_black', 0, face=False))
    g.add(_ring(rect(w - side, h - bar, 0, 1), rect(gw - .001, gh - .001, 0, 1), deep - .0012, 'plastic_satin_black', .1))
    for s in (1, -1):                                          # long bars fall round to the panel, short ones are flat
        v0, v1 = (h / 2 - bar) * s, h / 2 * s
        fall = _fall(v0, v1, deep + .0004, deep - .0042)
        bar_shape = rect(w, bar, 1.2 * MM, 2, 0, (v0 + v1) / 2)
        g.add(_solid(bar_shape, fall, 'plastic_satin_graphite', .0008, step=bar / 3))
        g.add(_solid(rect(side, h - 2 * bar - .0004, .0004, 1, s * (w - side) / 2), deep, 'plastic_satin_graphite', .0009))
        for q in (-1, 1) if near() else ():
            for i in range(2):
                line = np.linspace(.12, .88, 4)
                u = q * (w / 2 - (17.5 + 2.1 * i) * MM - (line - .12) * bar * .95)
                v = v0 + (v1 - v0) * line
                e = 2e-4
                N = unit(np.stack([0 * u, -(fall(u, v + e) - fall(u, v - e)) / (2 * e), 0 * u + 1], 1))
                g.add(_groove(list(zip(np.stack([u, v, fall(u, v)], 1), N)), 1.0 * MM, 'plastic_satin_graphite'))
    pic = (190 * MM, 110 * MM, 0, .5 * MM)
    g.add(_glass(rect(gw, gh, .8 * MM, 2), pic, deep, 'plastic_gloss_violet'))

    def ink(c):
        mercury_mark(c, .9, -65, 5.1, '#c9cfe4', .7)
        power_mark(c, -93, -62.5, 2.3, '#b9c2e6', .55)
    if near():
        g.add(printed('vesselview_903', w, h, ink), move(z=deep))
    node.add(g, at)
    return _picture(node, at @ move(0, pic[3], deep), page, (1024, 600), pic[0], pic[1])


def _fall(v0, v1, w0, w1):
    """Quarter round section of a frame bar: level at v0, steep at v1."""
    return lambda u, v: w1 + (w0 - w1) * np.sqrt(np.clip(1 - np.clip((v - v0) / (v1 - v0), 0, 1) ** 2 * .96, 0, 1))
