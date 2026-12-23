"""Livery of the Cigarette 42X of 2018: white and silver deck, navy spear with red stripes, black topsides, emblems.

Lines are measured in the photos (059 for the deck, off_p1 for the side) and given in plan (x, z) or side view (y, z).
`paint` gets functions that bring them to the flat pattern: g = metres from the centreline on the deck, metres under the
rail (negative) on the side. The script is traced from the plan photo off_plan, the emblem from 064 and off_38.
"""
import numpy as np

from kf import fair, livery

import shape as S

WHITE, SILVER, NAVY, RED, BLACK = '#e4e6e8', '#b4b8bd', '#121a2e', '#b8161f', '#0b0c0e'
SHADE, LID, PAD, BILLET = '#85888e', '#c6cacf', '#d6d5d0', '#c3c6ca'
PEARL, FLAKE = dict(rough=.20, metal=.10), dict(rough=.27, metal=.55)        # metal: how much the engine lets the paint sparkle
SOLID, FILM = dict(rough=.17, metal=0.), dict(rough=.30, metal=0.)
SERIF = 'C:/Windows/Fonts/SCHLBKB.TTF'

# ---- lines of the deck, half breadth over station ---------------------------------------------------

_z = [-5.43, -5.07, -4.66, -4.20, -3.69, -3.40, -2.77, -2.04, -1.16, -.20, 1.10, 6.5]
FIELD = fair.pchip([-5.97, -5.76, *_z[:-2], .46, 1.12], [.028, .157, .307, .453, .573, .676, .764, .802, .874, .919, .955, .960, .960, .972])
RED_OUT = fair.pchip([-5.92, -5.76, *_z], [0, .027, .066, .107, .145, .181, .210, .225, .253, .280, .300, .312, .314, .314])
RED_IN = fair.pchip([-5.49, *_z[1:]], [0, .050, .085, .122, .153, .168, .196, .221, .238, .245, .246, .246])
NAVY_OUT = fair.pchip([-5.24, *_z[1:]], [0, .021, .058, .092, .120, .133, .160, .183, .201, .210, .212, .212])
CROSS = (.212, .246, .314)              # half breadths of the stripes behind the bow: navy, white, red

# ---- script ---------------------------------------------------------------------------------------
# Centre lines of the brush strokes in off_plan pixels, with their widths.
STROKES = [
    ([(2224, 355), (2180, 354), (2140, 357.5), (2100, 364), (2060, 373), (2020, 385.5), (1980, 401), (1948, 418), (1924, 437), (1911, 456), (1908, 473),
      (1914, 487), (1930, 497), (1950, 499), (1980, 495), (2010, 486), (2040, 474), (2070, 461), (2100, 447), (2125, 434), (2146, 425)],
     (11, 12, 13, 14, 14, 15, 16, 18, 20, 21, 21, 18, 13, 11, 12, 12, 12, 12, 13, 12, 10)),
    ([(2138, 428), (2108, 442), (2086, 457), (2073, 468), (2080, 472), (2100, 467), (2125, 459), (2150, 448), (2180, 436), (2205, 428), (2220, 426), (2236, 431)], 10.5),
    ([(2236, 431), (2215, 440), (2190, 449), (2165, 459), (2142, 467), (2128, 470)], 10),
    ([(2222, 427), (2195, 433), (2165, 445), (2140, 458), (2127, 468)], 10),
    ([(2238, 432), (2205, 450), (2175, 469), (2140, 488), (2115, 501), (2098, 509)], 12),
    ([(2170, 470), (2205, 453), (2240, 441), (2270, 435.5), (2292, 435), (2300, 441)], 10),
    ([(2300, 438), (2262, 446), (2225, 458), (2200, 470), (2190, 477), (2202, 478), (2230, 471), (2260, 458), (2285, 446), (2303, 440)], 10),
    ([(2303, 441), (2275, 456), (2252, 470), (2250, 476), (2265, 475), (2290, 465), (2320, 450), (2350, 435), (2380, 423), (2410, 416.5), (2434, 416)], 10.5),
    ([(2434, 416), (2405, 424), (2375, 438), (2345, 454), (2325, 467), (2317, 475), (2328, 476), (2352, 470), (2382, 463), (2412, 453), (2440, 441), (2465, 431), (2482, 428)], 10.5),
    ([(2482, 429), (2476, 439), (2450, 450), (2425, 457), (2402, 461)], 9),
    ([(2430, 441), (2405, 456), (2391, 468), (2391, 477), (2402, 480), (2425, 474), (2450, 465), (2475, 455), (2500, 443), (2530, 429), (2560, 413), (2600, 392), (2632, 375), (2657, 366)], 11),
    ([(2657, 366), (2620, 387), (2590, 401), (2560, 416), (2530, 434), (2505, 452), (2489, 464), (2487, 469), (2497, 469), (2518, 463), (2545, 453), (2575, 440), (2605, 427),
      (2640, 411), (2680, 391), (2715, 374), (2740, 362), (2756, 360)], 11.5),
    ([(2756, 360), (2720, 376), (2680, 394), (2640, 414), (2600, 433), (2570, 448), (2540, 465), (2522, 478), (2517, 488), (2528, 491.5), (2550, 486), (2580, 477), (2605, 468),
      (2630, 456), (2655, 444), (2685, 433), (2715, 425.5), (2742, 424), (2758, 427)], 11.5),
    ([(2758, 427), (2752, 435), (2732, 443), (2705, 450), (2675, 455), (2650, 455)], 10),
    ([(2680, 438), (2650, 452), (2626, 467), (2615, 481), (2620, 491), (2640, 493), (2670, 489), (2700, 481), (2740, 471), (2780, 461.5), (2820, 454), (2860, 449.5), (2900, 447), (2954, 446.5)], 11.5),
    ([(2513, 404), (2550, 399), (2600, 393), (2650, 388), (2700, 382.5), (2750, 377), (2800, 373), (2850, 369), (2900, 365.5), (2930, 364)], 10.5)]
DOT = (2190, 392.5, 15.5, 7.2, -10)     # the dot of the i: middle, half axes, degrees


def script():
    """Outlines of all strokes in letter space: x along the word 0..1, y up 0..1. Returns [(centre line, half width)]."""
    to = lambda p: np.stack([(p[:, 0] - 1897) / 1066, (505 - p[:, 1]) / 150], 1)
    out = []
    for px, w in STROKES:
        p = np.asarray(px, float)
        s = fair.arc_length(p)
        t = np.linspace(0, s[-1], max(8, int(s[-1] / 5)))
        w = np.broadcast_to(np.asarray(w, float), (len(p),))
        out.append((to(fair.spline(s, p)(t)), np.interp(t, s, w) / 2))
    return out


def lay_script(art, on, place, metres, edge, fill, edge_width, **kw):
    """Strokes with round ends: first all of them in the edge colour, then slightly thinner in the fill colour.
    place((n, 2) letter space) -> (g, z); metres: stroke width per pixel of the trace."""
    strokes = [(place(p), w * metres) for p, w in script()]
    x, y, a, b, turn = DOT
    t, c = np.linspace(0, 2 * np.pi, 25)[:-1], np.radians(turn)
    dot = np.stack([x + a * np.cos(t) * np.cos(c) - b * np.sin(t) * np.sin(c), y + a * np.cos(t) * np.sin(c) + b * np.sin(t) * np.cos(c)], 1)
    dot = place(np.stack([(dot[:, 0] - 1897) / 1066, (505 - dot[:, 1]) / 150], 1))
    for colour, less in ((edge, 0.), (fill, edge_width)):
        for line, half in strokes:
            h = np.maximum(half - less, .001)
            art.polygon(on, livery.ribbon(line, 2 * h), colour, **kw)
            for p, r in ((line[0], h[0]), (line[-1], h[-1])):
                art.polygon(on, p + r * np.stack([np.cos(t), np.sin(t)], 1), colour, **kw)
        mid = dot.mean(0)
        art.polygon(on, mid + (dot - mid) * (1 - less / (b * metres)), colour, **kw)


# ---- emblem ---------------------------------------------------------------------------------------

ONE = np.array([(0, .83), (.11, 1), (.455, 1), (.475, .127), (.58, .08), (.58, 0), (.03, 0), (.03, .08), (.145, .127), (.14, .74), (0, .74)])


def _common(art, on, a, b, colour, **kw):
    """Paints what lies inside both outlines."""
    lo, hi = np.max([np.min([l.min(0) for l in q], 0) for q in (a, b)], 0), np.min([np.max([l.max(0) for l in q], 0) for q in (a, b)], 0)
    for c in art.atlas.match(on):
        view = art._window(c, lo - .004, hi + .004)
        if view is None or (hi <= lo).any():
            continue
        where, g, z = view
        d = np.maximum(livery._distance(a, g, z, 2 / c.scale), livery._distance(b, g, z, 2 / c.scale))
        art._lay(c, where, np.clip(.5 - d * c.scale, 0, 1).astype(np.float32), colour, kw.get('rough'), kw.get('metal'))


def emblem(art, on, middle, along, up, wide, tall, ring=0., ink='#101114', field='#e6e7e6', red=RED, mixed='#4c0d12', band=None, **kw):
    """World Champion Racing Team oval. middle in (g, z), along and up are unit vectors there, wide and tall in metres.
    ring: width of the dark band inside the outline. field None leaves the ground as it is."""
    a, u, m = np.asarray(along, float), np.asarray(up, float), np.asarray(middle, float)
    put = lambda q: m + q[:, :1] * wide * a + q[:, 1:] * tall * u
    t = np.linspace(0, 2 * np.pi, 97)[:-1]
    oval = lambda less: np.stack([np.cos(t) * (.5 - less / wide), np.sin(t) * (.5 - less / tall)], 1)
    if ring:
        art.polygon(on, put(oval(0)), band or ink, **kw)
    if field:
        art.polygon(on, put(oval(ring)), field, **kw)
    k = 1 - 2 * ring / wide * .6                                    # the lettering keeps clear of the ring
    one = put(np.stack([(ONE[:, 0] / .58 - .5) * .196 * k, -.335 + ONE[:, 1] * .675], 1))
    letters = []
    for text, x0, x1, y0, y1 in (('CIGARETTE', -.440, .442, -.095, .113), ('WORLD CHAMPION', -.262, .262, .132, .203), ('RACING TEAM', -.202, .214, -.188, -.117),
                                 ('MADE IN USA', -.098, .100, -.402, -.362)):
        loops = livery.outline(text, SERIF)
        w = max(l[:, 0].max() for l in loops)
        letters.append([put(np.stack([(x0 + l[:, 0] / w * (x1 - x0)) * k, y0 + l[:, 1] * (y1 - y0)], 1)) for l in loops])
    if red:
        art.polygon(on, one, red, **kw)
    for loops in letters:
        art.polygon(on, loops, ink, **kw)
        if red:
            _common(art, on, loops, [one], mixed, **kw)
    if not red:
        art.outlined(on, [one], ink, .0025, **kw)


# ---- painting -------------------------------------------------------------------------------------

def _band(a, b):
    return np.vstack([a, b[::-1]])


def _across(art, on, to, z0, z1, red_edge=True):
    """The stripes that run over deck and hatch behind the cockpit, both sides in one go. to: plan to pattern."""
    z = np.linspace(z0, z1, 12)
    for half, colour, kw in ((CROSS[2] + .007, WHITE, PEARL), (CROSS[2], RED, SOLID), (CROSS[1], WHITE, PEARL), (CROSS[0], NAVY, SOLID)):
        side = [to(np.stack([0 * z + s * half, z], 1)) for s in (-1, 1)]
        art.polygon(on, _band(*side), colour, **kw)


def paint(atlas, deck, side, hatch):
    """deck, hatch: plan (x, z) to (g, z). side: side view (y, z) to (g, z). Panel, pad and platform use plan metres."""
    art = livery.Art(atlas)
    signed = lambda f: lambda p: f(np.abs(p) * [1, 0] + p * [0, 1]) * np.stack([np.where(p[:, 0] < 0, -1., 1.), 0 * p[:, 0] + 1], 1)
    _deck(art, signed(deck))
    _side(art, side)
    _hatch(art, signed(hatch))
    _wear(art)
    return art


def _deck(art, to):
    on = ['deck', 'spear']
    art.fill(on, WHITE, **PEARL)
    line = lambda f, a, b, s, n=140: to(np.stack([s * f(np.linspace(a, b, n)), np.linspace(a, b, n)], 1))
    art.polygon(on, _band(line(FIELD, -5.97, 1.14, -1), line(FIELD, -5.97, 1.14, 1)), SILVER, **FLAKE)
    z = .487                                                        # fine white line across the ramp
    x = np.linspace(-.957, .957, 40)
    art.polygon(on, _band(to(np.stack([x, 0 * x + z - .006], 1)), to(np.stack([x, 0 * x + z + .006], 1))), WHITE, **PEARL)
    for f, a, more, colour, kw in ((RED_OUT, -5.92, .007, WHITE, PEARL), (RED_OUT, -5.92, 0, RED, SOLID), (RED_IN, -5.49, 0, WHITE, PEARL), (NAVY_OUT, -5.24, 0, NAVY, SOLID)):
        wide = lambda z, f=f, more=more, a=a: f(z) + more * np.clip((z - a) / .1, 0, 1)
        art.polygon(on, _band(line(wide, a, 1.14, -1), line(wide, a, 1.14, 1)), colour, **kw)
    art.polygon(on, _band(to(np.stack([x[8:-8], 0 * x[8:-8] + z - .004], 1)), to(np.stack([x[8:-8], 0 * x[8:-8] + z + .004], 1))), WHITE, **PEARL)
    # Script on the spear: reads towards the bow with its tops to port.
    lay_script(art, 'spear', lambda p: to(np.stack([.115 - .315 * p[:, 1], -.27 - 2.54 * p[:, 0]], 1)), 2.25e-3, '#a4aab4', '#2b3449', .0042, **FILM)
    # Emblem in front of the screen: reads from the bow, looking aft.
    emblem(art, on, (0, .768), (-1, 0), (0, 1), 1.084, .410, ring=.008, **FILM)
    # Strip behind the seats and the end of the deck behind the hatch hinges.
    for a, b, half, colour in ((3.60, 4.0, .955, SILVER), (6.2, 6.45, .875, SHADE)):
        zz, xx = np.linspace(a, b, 4), np.linspace(-half, half, 30)
        art.polygon(on, np.vstack([to(np.stack([xx, 0 * xx + a], 1)), to(np.stack([xx[::-1], 0 * xx + b], 1))]), colour, **FLAKE)
        _across(art, on, to, a, b)


def _side(art, to):
    on = ['side', 'script', 'oval']
    art.fill(on, WHITE, **PEARL)
    z = np.linspace(S.BOW, S.STERN + .1, 260)
    q = np.minimum(z, S.STERN)
    at = lambda y: np.stack([to(np.stack([y, q], 1))[:, 0], z], 1)
    pin, top, low = S.STRIPE(q)
    roof = np.stack([0 * z + .08, z], 1)
    art.polygon(on, _band(roof, at(pin)), BLACK, **SOLID)
    art.polygon(on, _band(at(top), at(low)), RED, **SOLID)
    # Script and emblem read from left to right on both sides: to the bow on starboard, to the stern on port.
    run = fair.pchip([0, .70, .82, 1], [0, .775, .87, 1])
    for tag, start, way in (('s', 3.50, -1), ('p', -.56, 1)):
        place = lambda p: np.stack([-.596 + .430 * p[:, 1], start + way * 4.06 * run(p[:, 0])], 1)
        lay_script(art, [f'side_{tag}', f'script_{tag}'], place, 3.1e-3, '#74797f', '#43474c', .0045, rough=.24, metal=.5)
        emblem(art, [f'side_{tag}', f'oval_{tag}'], (-.326, 5.076), (0, way), (1, 0), 1.000, .405, **FILM)


def _hatch(art, to):
    art.fill('hatch', LID, **FLAKE)
    art.fill('panel', LID, **FLAKE)
    grey = to(np.array([(.49, 5.945), (.850, 5.905), (.850, 6.40), (.49, 6.40)]))
    art.polygon('hatch', grey, SHADE, **FLAKE)
    _across(art, 'hatch', to, S.WELL - .02, 4.33)
    _across(art, 'hatch', to, 5.75, 6.4)
    _across(art, 'panel', lambda p: p, 5.9, 6.4)
    # Pad with its emblem, vents, platform.
    art.fill('logo', PAD, rough=.55, metal=0)
    emblem(art, 'logo', (0, 5.030), (1, 0), (0, -1), 1.075, .480, ring=.021, ink='#26272b', field='#dddcd7', band='#33353a', red='#b51f26', rough=.5, metal=0)
    art.fill('vents', '#b9bcc0', rough=.35, metal=1.)
    pitch, r = .0092, .0034
    t = np.linspace(0, 2 * np.pi, 9)[:-1]
    ring = r * np.stack([np.cos(t), np.sin(t)], 1)
    for c in art.atlas.match('vents'):
        holes = [ring + (x + (j % 2) * pitch / 2, y) for j, y in enumerate(np.arange(.020, .125, pitch * .866)) for x in np.arange(.015, .56, pitch)]
        for k in range(0, len(holes), 60):
            art.polygon(c.name, holes[k:k + 60], '#07080a', rough=.8, metal=0.)
    art.fill('plate', BILLET, rough=.34, metal=1.)
    emblem(art, 'plate', (0, 6.762), (1, 0), (0, -1), .58, .270, ring=.004, ink='#8f9397', field='#b5b9bd', band='#85898d', red=None, rough=.46, metal=1.)


def _wear(art):
    """A clean boat in use: faint wash marks on the deck, a dull film above the waterline."""
    broad, fine = livery.noise(4, 1.1), livery.noise(9, .2)
    art.shade(['deck', 'spear', 'hatch'], lambda g, z: (1 + .006 * broad(g + 3, z), .008 * broad(g, z) + .008 * fine(g, z)))

    def film(g, z):
        low = np.clip((-g - .62 - .05 * broad(np.zeros((1, 1)), z)) / .25, 0, 1)
        return 1 - .03 * low, .015 * broad(g, z) + .010 * fine(g, z) + .07 * low
    art.shade(['side', 'script', 'oval'], film)
