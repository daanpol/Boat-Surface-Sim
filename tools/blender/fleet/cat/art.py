"""Livery of the MTI 340X: silver deck, grey sides, black and white stripes, lettering. Read from cat2-030 and cat2-041.

All pixel lists are marks in those two photos. Trace turns them into (g, z) on the flat pattern: g = metres from the
centreline on the deck, metres below the joint on the side; z = station. Stripes are faired like the hull itself.
"""
import numpy as np

import kf
from kf import fair, livery

import shape as S

# Fields with more pixels than the rest: MTI on the bridge, MTI and number on the side, maker's logo on the coaming.
LETTERS = (.10, -4.06, -.58)            # half width, z from, z to
BADGE = (-.01, .40, 1.55, 4.22)         # g from, g to, z from, z to
NUMBER = (.055, .19, -3.05, -2.51)
LOGO = (None, (2.24, 3.12))

SILVER, GREY, WHITE, BLACK = '#b4bcc4', '#969ea6', '#e9ecee', '#0d1219'
PAINT = dict(rough=.30, metal=.65)      # metal: how strongly the engine lets flakes sparkle
SOLID = dict(rough=.26, metal=0.)
VINYL = dict(rough=.40, metal=0.)       # stuck on film is a little duller than paint
ARIAL = 'C:/Windows/Fonts/ARIALNB.TTF'
TIMES = 'C:/Windows/Fonts/timesbd.ttf'

# Clean corners of the letters M T I: along the reading direction and up, in letter heights.
M = [(0, 0), (.977, 1), (4.592, 1), (5.862, .423), (8.354, 1), (11.99, 1), (10.996, 0), (8.954, 0), (9.7, .7), (9.435, .7), (6.4, 0),
     (4.708, 0), (3.004, .7), (2.669, .7), (2.042, 0)]
T = [(13.02, .69), (13.32, 1), (21.17, 1), (20.86, .69), (17.98, .69), (17.35, 0), (15.19, 0), (15.85, .69)]
I = [(22.45, 1), (24.62, 1), (23.58, 0), (21.47, 0)]
ROUND = [(np.cos(a), np.sin(a)) for a in np.linspace(0, 2 * np.pi, 16, endpoint=False)]
WIDTH = 23.24           # on the side the letters stand closer together
SIDE_T, SIDE_I = [((x - 13.02) * 1.035 + 12.2, y) for x, y in T], [((x - 21.47) * .87 + 20.5, y) for x, y in I]


def _corners(px_m, px_t, px_i):
    return [np.array(q, float) for q in (px_m, px_t, px_i)]


DECK_MTI = _corners(
    [(341.6, 956.6), (367, 930.6), (461, 930.6), (494, 945.6), (558.8, 930.6), (653.4, 930.6), (627.5, 956.6), (574.4, 956.6),
     (593.8, 938.4), (586.9, 938.4), (508, 956.6), (464, 956.6), (419.7, 938.4), (411, 938.4), (394.7, 956.6)],
    [(680, 938.4), (688, 930), (892, 930), (884, 938.4), (809, 938.4), (792.8, 956), (736.6, 956), (753.8, 938.4)],
    [(925.6, 930), (981.9, 930), (955, 956), (900, 956)])
SIDE_MTI = _corners(
    [(1518.8, 948), (1530, 922.5), (1606.5, 924), (1639.6, 940.4), (1688, 926), (1763, 927.4), (1751, 953), (1707.8, 952),
     (1716.5, 934.8), (1709, 934.8), (1653.5, 950), (1620, 950), (1576.5, 931.7), (1570.9, 931.7), (1562, 948.6)],
    [(1766.5, 935.7), (1769.6, 928.7), (1934.8, 930.4), (1931.7, 938), (1872, 937.4), (1864, 954.8), (1819.6, 954), (1827.4, 936.5)],
    [(1940.4, 930.9), (1986, 931), (1975, 957), (1929.6, 956.5)])

# Maker's logo: strokes as (points, width, end widths), pixels of a turned crop of cat2-038. Reads from left to right.
LOGO_STROKES = [
    ([(150, 388), (200, 358), (290, 332), (420, 320), (560, 315), (650, 316)], 9, (.8, 0)),
    ([(150, 388), (290, 378), (325, 416)], 7, (1, .5)),
    ([(150, 388), (225, 414), (322, 416)], 7, (1, .5)),
    ([(210, 443), (290, 428), (420, 420), (590, 418)], 8, (1, .4)),
    ([(210, 443), (280, 480), (400, 508), (560, 518), (760, 522), (880, 520)], 9, (.9, .8)),
    ([(880, 520), (832, 507), (810, 488), (870, 482), (960, 497), (1050, 507), (1200, 512)], 7, (.8, 0)),
    ([(1080, 320), (1000, 350), (900, 385), (800, 392), (720, 378), (690, 350), (730, 318), (830, 308), (960, 308), (1060, 295),
      (1150, 292), (1280, 308), (1390, 335)], 9, (0, 0)),
    ([(1100, 325), (1000, 338), (900, 362), (820, 355), (780, 335), (800, 318), (850, 314)], 7, (0, 0)),
    ([(1040, 390), (1120, 360), (1220, 348), (1350, 352), (1500, 380), (1620, 415), (1715, 452)], 11, (.5, 0)),
    ([(1400, 492), (1250, 478), (1160, 465), (1120, 480), (1160, 500), (1260, 508), (1400, 500), (1500, 492)], 8, (0, 0))]


class Marks:
    """Lines of the two photos on the flat pattern."""

    def __init__(self, deck, side, plan_gz):
        stretch = (1 / S.WIDE, 1, 1)
        top, port = kf.view.photo('cat', 'cat2-030'), kf.view.photo('cat', 'cat2-041')
        self.deck = livery.Trace(top, kf.Mesh.join([deck, deck.mirrored()]), stretch)      # letters cross the centreline
        self.side = livery.Trace(port, side.mirrored(), stretch)
        self.hip = livery.Trace(port, deck.mirrored(), stretch)
        self.port = port
        self.plan = lambda pts: plan_gz(np.asarray(pts, float) * [S.WIDE, 1])

    @staticmethod
    def fair(gz, tolerance=.003, n=90):
        """The marks as one calm line, from bow to stern."""
        q = gz[np.argsort(gz[:, 1])]
        f = fair.batten(q[:, 1], q[:, 0], tolerance)
        z = np.linspace(q[0, 1], q[-1, 1], n)
        return np.stack([f(z), z], 1)


def band(a, b):
    """Closed outline between two lines that both run from bow to stern."""
    return np.vstack([a, b[::-1]])


def shifted(line, by):
    return line + np.array([by, 0])


def paint(atlas, marks):
    art = livery.Art(atlas)
    deck, side = ['deck', 'letters'], ['side', 'badge', 'number']
    _deck(art, deck, marks)
    _side(art, side, marks)
    _lettering(art, deck, side, marks)
    _wear(art, deck, side)
    return art


def _deck(art, on, k):
    line = lambda *p: k.fair(np.vstack(p))
    art.fill(on, SILVER, **PAINT)
    # Bridge: a white facet between the first two creases, a black stripe along its inner side.
    inner = line(k.plan([(.526, -4.134), (.551, -3.929), (.596, -3.417), (.635, -2.905), (.669, -2.184), (.676, -1.827), (.686, -1.316), (.683, -.805)]),
                 k.deck([(1030, 811)]))
    outer = line(k.plan([(.547, -4.134), (.574, -3.929), (.617, -3.417), (.664, -2.905), (.707, -2.379)]))
    late = line(k.deck([(700, 799), (760, 799.5), (850, 803), (900, 806), (1000, 810), (1030, 811)]))
    facet = line(k.plan([(.695, -4.134), (.705, -3.929), (.737, -3.417), (.763, -2.905), (.787, -2.44)]), k.deck([(795, 800)]))
    art.polygon(on, band(np.vstack([outer, late[:1]]), facet), WHITE, **SOLID)
    art.polygon(on, band(inner, np.vstack([outer, late])), BLACK, **SOLID)
    # Two stripes along each side deck, white outboard of black. The inner one passes under the coaming.
    first = line(k.plan([(.853, -5.20), (.864, -5.10), (.878, -4.93), (.901, -4.70), (.925, -4.44), (.979, -3.93), (1.024, -3.42), (1.062, -2.90),
                         (1.109, -2.18), (1.13, -1.875), (1.16, -1.365), (1.181, -.854), (1.198, -.344)]), k.deck([(1150.6, 709), (1238, 708)]))
    second = line(k.plan([(1.05, -5.05), (1.09, -4.70), (1.109, -4.44), (1.157, -3.93), (1.199, -3.42), (1.239, -2.90), (1.282, -2.18), (1.308, -1.875),
                          (1.33, -1.365), (1.344, -.854)]), k.deck([(1050.6, 681.1), (1150.6, 680.2), (1258, 680), (1350, 688), (1450, 694)]))
    outboard = line(k.plan([(1.098, -5.05), (1.138, -4.70), (1.157, -4.44), (1.205, -3.93), (1.247, -3.42), (1.287, -2.90), (1.330, -2.18),
                            (1.356, -1.875), (1.378, -1.365), (1.392, -.854)]),
                    k.deck([(1050.6, 671.7), (1150.6, 670.8), (1258, 670.5), (1350, 669), (1450, 670), (1560, 674), (1654, 678), (1802, 686),
                            (1929, 699), (2018, 707)]))
    fore = outboard[:, 1] < 2.6
    w = .047 * np.clip((2.6 - outboard[fore, 1]) / 1.6, 0, 1) ** .7
    white = outboard[fore] + np.stack([w, 0 * w], 1)
    art.polygon(on, band(shifted(first, .046), shifted(first, .093)), WHITE, **SOLID)
    art.polygon(on, band(first, shifted(first, .047)), BLACK, **SOLID)
    art.polygon(on, band(outboard[fore], white), WHITE, **SOLID)
    low = line(k.deck([(1604, 696.6), (1700, 696.6), (1802, 696.6), (1929, 703), (2018, 707.6)]))
    art.polygon(on, band(outboard, np.vstack([second, low])), BLACK, **SOLID)
    art.polygon(on, k.deck([(1540, 683), (1667, 685.8), (1540, 686.5)]), WHITE, **SOLID)
    up = line(k.deck([(1779, 752.5), (1851, 760), (1929, 766), (1997, 772), (2076, 777), (2128, 781)]))
    lo = line(k.deck([(1779, 763), (1816, 766.6), (1929, 777), (2022, 783), (2128, 791)]))
    taper = np.linspace(.040, 0, len(up)) ** 1.0
    art.polygon(on, band(up + np.stack([taper, 0 * taper], 1), up), WHITE, **SOLID)
    art.polygon(on, band(up, lo), BLACK, **SOLID)
    # Black studs beside the latches, the black end of the tail.
    for x, y in k.deck([(764, 756), (772, 756), (921, 758), (921, 766), (1820, 693)]):
        art.polygon(on, [(x + .006 * c, y + .006 * s) for c, s in ROUND], BLACK, **SOLID)
    art.polygon(on, [(-.1, 5.575), (.4, 5.535), (.4, 5.8), (-.1, 5.8)], BLACK, **SOLID)
    # Needle that runs into the coaming.
    n = k.deck([(1007, 752), (1149, 749), (1149, 752)])
    art.polygon(on, shifted(n, .018), WHITE, **SOLID)
    art.polygon(on, k.deck([(1007, 752), (1149, 752), (1149, 755.5)]), BLACK, **SOLID)
    # The black that climbs from the side over the rail at the hip.
    top = k.fair(k.hip([(1440, 873.5), (1500, 877), (1600, 882), (1700, 886), (1800, 890), (1900, 896), (2036, 904)]))
    end = k.fair(k.hip([(1700, 894.5), (1800, 899), (1900, 902), (2036, 904.8)]))
    art.polygon(on, np.vstack([top, end[::-1], [(1.95, end[0, 1] - .15), (1.95, top[0, 1])]]), BLACK, **SOLID)


def _side(art, on, k):
    t = k.side
    line = lambda px, tol=.003: k.fair(t(px), tol)
    art.fill(on, GREY, **PAINT)
    a_up = line([(240, 867.5), (300, 867), (600, 866), (900, 864), (1100, 865), (1300, 867), (1420, 870), (1500, 874)])
    a_lo = line([(240, 874.8), (300, 874.6), (600, 873), (900, 871), (1100, 873), (1300, 875), (1420, 878), (1548, 885)])
    a_white = line([(240, 883), (600, 882), (900, 880), (1100, 880.5), (1300, 882), (1420, 883), (1548, 885)])
    b_up = line([(300, 890.3), (320, 890), (600, 888), (900, 886.7), (1100, 884), (1300, 884), (1548, 885)])
    b_lo = line([(300, 897.2), (320, 897), (600, 896), (900, 893.7), (1100, 891), (1300, 890.7), (1500, 891), (1650, 895), (1760, 900.5)])
    b_white = line([(300, 905), (600, 904), (900, 901), (1100, 899), (1300, 899), (1500, 899), (1640, 896)])
    c_up = line([(480, 943.6), (600, 946), (900, 951), (1100, 952.5), (1300, 954), (1650, 959), (1900, 961), (2034, 960), (2173, 954.5)])
    c_lo = t([(480, 944.3), (560, 949), (674, 955), (685, 961), (760, 957.5)])
    c_run = line([(760, 957.5), (900, 958), (1100, 960), (1300, 962), (1650, 966), (1984, 973)])
    c_end = t([(1984, 973), (1942.6, 994.8), (2034, 969.6), (2100, 963), (2173, 957)])
    # White from stripe C down to the boot, with the two arrows at its forward end.
    white = np.vstack([c_lo, c_run, t([(1942.6, 991), (1700, 988), (1250, 987), (935, 985.5), (1064, 998.5), (985, 1007)]), [(.9, -1.25), (.9, -5), (.3, -5)]])
    art.polygon(on, white, WHITE, **SOLID)
    art.polygon(on, t([(2034, 970), (2173, 958), (2173, 979), (2010, 973.5)]), WHITE, **SOLID)
    boot = np.vstack([line([(1088, 993), (1250, 995.4), (1700, 1001), (2000, 1005.5), (2160, 1008)]), [(.9, 5.4), (.9, -1.0)], t([(1000, 1014), (1153, 1000.5)])])
    art.polygon(on, boot, BLACK, **SOLID)
    # Trim line that runs down the whole side.
    for px in ([(400, 862), (600, 879), (750, 901), (1000, 921), (1250, 936), (1500, 948.5), (1690, 957.5)], [(2010, 974), (2160, 979)]):
        art.stripe(on, line(px, .006), .0032, '#3d4853', **SOLID)
    art.polygon(on, band(a_lo, a_white), WHITE, **SOLID)
    art.polygon(on, band(b_lo[b_lo[:, 1] < b_white[-1, 1]], b_white), WHITE, **SOLID)
    art.polygon(on, band(a_up, a_lo), BLACK, **SOLID)
    art.polygon(on, band(b_up, b_lo), BLACK, **SOLID)
    # Where both stripes meet the rail.
    z0, z1 = a_up[-1, 1], b_lo[-1, 1]
    art.polygon(on, np.vstack([a_up[-12:], [(-.05, z0 + .25), (-.05, z1)], b_lo[b_lo[:, 1] > b_up[-1, 1] - .1][::-1], a_lo[-8:][::-1]]), BLACK, **SOLID)
    art.polygon(on, np.vstack([c_up, c_end[::-1], c_run[::-1], c_lo[::-1]]), BLACK, **SOLID)


def _lettering(art, deck, side, k):
    # On the bridge: reads from bow to stern, tops to starboard.
    measured = np.vstack([k.deck.points(p)[0][:, [0, 2]] for p in DECK_MTI])
    clean, error = livery.fit(np.vstack([M, T, I]), measured)
    worst = [f'deck letters {error * 1000:.0f} mm']
    loops = [clean[:len(M)], clean[len(M):len(M) + len(T)], clean[-len(I):]]
    art.outlined('letters', loops, BLACK, .008, **VINYL)
    art.polygon('letters', loops, WHITE, **VINYL)
    # On both sides, reading from left to right.
    target = np.vstack([k.side(p) for p in SIDE_MTI])
    shape = np.vstack([M, SIDE_T, SIDE_I])
    # Along the letters the hull turns a little, so the map from letter to skin may bend.
    basis = lambda q: np.stack([np.ones(len(q)), q[:, 0], q[:, 0] ** 2, q[:, 1], q[:, 0] * q[:, 1]], 1)
    bent = np.linalg.lstsq(basis(shape), target, rcond=None)[0]
    left = np.linalg.norm(basis(shape) @ bent - target, axis=1).max()
    for tag, s in (('p', shape), ('s', shape * [-1, 1] + [WIDTH, 0])):
        put = basis(s) @ bent           # on starboard the letters run the other way along the same line
        loops = [put[:len(M)], put[len(M):len(M) + len(T)], put[-len(I):]]
        on = f'badge_{tag}'
        art.outlined(on, loops, BLACK, .008, **VINYL)
        art.polygon(on, loops, WHITE, **VINYL)
    worst.append(f'side letters {left * 1000:.0f} mm')
    kf.core.hz.log('lettering: largest distance to the marks', worst)
    # Registration number: white capitals with a dark edge.
    (g0, za), (_, zb) = k.side([(602, 879), (683, 879)])
    size = .074
    for tag, z, way in (('p', za, 1), ('s', zb, -1)):
        natural = max(l[:, 0].max() for l in livery.outline('VA 1128 D', ARIAL))
        art.text(f'number_{tag}', 'VA 1128 D', (g0, z), size, along=(0, way), up=(-1, 0), colour='#dfe5ea', font=ARIAL,
                 stretch=(zb - za) / (natural * size), edge='#141b24', edge_width=.0045, **VINYL)


def logo(art, field, k):
    """Maker's logo in white film on the black coaming. field: its Mesh (starboard), uv0 in metres up and along."""
    art.fill('logo', '#0b1420', rough=.1, metal=0.)
    a, b = livery.Trace(k.port, field.mirrored(), (1 / S.WIDE, 1, 1))([(1666, 793), (1744, 801)])
    middle, wide = (a + b) / 2, .50
    tilt = np.radians(-2.75)
    R = np.array([[np.cos(tilt), -np.sin(tilt)], [np.sin(tilt), np.cos(tilt)]])

    def place(px, way):
        p = (np.asarray(px, float) - (932, 470)) * [1, -1] / 1565 * wide @ R
        return middle + np.stack([p[:, 1], p[:, 0] * way], 1)
    for tag, way in (('p', 1), ('s', -1)):
        on = f'logo_{tag}'
        for pts, width, (e0, e1) in LOGO_STROKES:
            f = fair.densify(fair.rounded(pts, 40, closed=False, steps=5), 12)
            t = np.linspace(0, 1, len(f))
            w = width * np.minimum(1, np.minimum(e0 + (1 - e0) * t / .25, e1 + (1 - e1) * (1 - t) / .35))
            art.stripe(on, place(f, way), np.maximum(w, .4) / 1565 * wide, WHITE, **VINYL)
        for text, font, x, y, x1, cap, slope in (('MTI', TIMES, 600, 484, 1085, 72, .05), ('MARINE TECHNOLOGY INC.', 'C:/Windows/Fonts/tahomabd.ttf', 280, 618, 1680, 42, .048)):
            for l in [livery.outline(text, font)]:
                w = max(q[:, 0].max() for q in l)
                put = [place(np.stack([x + q[:, 0] / w * (x1 - x), y - q[:, 0] / w * (x1 - x) * slope - q[:, 1] * cap], 1), way) for q in l]
                art.polygon(on, put, WHITE, **VINYL)


def _wear(art, deck, side):
    """A clean boat that has been used, in roughness only: dried drops on the deck, a film and runs above the waterline.
    Weak changes of colour are out: WebP turns one step of 255 into blocks that a glossy deck shows."""
    drops, runs_, edge = livery.noise(2, .035, 2), livery.noise(7, .05), livery.noise(4, .9)

    def on_deck(g, z):
        return 1., .10 * np.clip(drops(g, z) - .62, 0, .5)

    def on_side(g, z):
        film = np.clip((g - .36 - .05 * edge(np.zeros((1, 1)), z)) / .2, 0, 1)
        runs = np.clip(runs_(np.full((1, 1), .3), z) - .35, 0, 1) * np.clip(g / .5, 0, 1)
        return 1., .10 * film + .07 * runs
    art.shade(deck, on_deck)
    art.shade(side, on_side)
