"""Mercury 115 Pro XS FourStroke, 20 inch shaft, on a Sea Ray SPX 190.

    node tools/blender/run.mjs tools/blender/drives/merc-115.py [-- --no-shots | --shots --only side,rear34]

Side view traced from the true port picture refs/drives/m115-spf.jpg (1441 x 2800). Widths, rear face and the colours
of this boat's engine (bare gearcase and anti-ventilation plate, black propeller) from KEEL35/sport spC-004, 055, 061.

Scale: transom top (underside of the clamp hook, row 1190) to the anti-ventilation plate (row 2085) is 895 px. On a
20 inch engine that is 0.51 m, so 0.57 mm per pixel. Check: shaft below the plate .19 m, bullet .118 m, prop .34 m.
Fit: the boat's stern face is z = 2.972 with its keel at y .206 and deck at .709. Transom top at y .725 therefore puts
the plate 9 mm above the keel. Origin: item (0, .39, 2.972).
"""
import math

import numpy as np

import hz
from kf.drives import livery
from kf.drives.form import Trace, body, leg
from kf.drives.parts import bar, both, decal, hose, land, plan, ribs, side
from kf.drives.prop import EAR, Wheel, blur, propeller
from kf.drives.unit import Unit, args, offset, tint
from kf.helm.draw import Canvas, glyphs
from kf.helm.geo import Geo, frame, lathe, move, near, rbox, rot, tube

S = .00057
T = Trace(S, 190, 1190 + (.725 - .39) / S)
PLACE = np.array([0, .39, 2.972])
INK, WHITE = '#0a0a0c', '#e9ecee'
PAINT = livery.paint('paint_gloss_cowl', INK, .09)
PLAIN = tint(PAINT, 'plain', INK, .09)                 # gloss black that takes no print
SILVER = 'paint_satin_silver'
BLACK = tint(SILVER, 'black', '#141518', .42)
RED = tint(SILVER, 'red', '#c4101c', .3)
AXIS = np.array(T(1000, 2422, 0))

# ---- cowl ----------------------------------------------------------------------------------------------------
# Rows from below to the top, columns from the bow round starboard to the stern: middle, four on the side, two more,
# the two edges of the red stripe, middle. (pixel column, pixel row, half width)
UPPER = [
    [(10, 690, 0), (30, 697, .090), (120, 730, .165), (350, 810, .207), (650, 903, .217), (950, 950, .212), (1180, 880, .183), (1356, 768, .136), (1398, 730, .110), (1434, 705, 0)],
    [(70, 470, 0), (86, 470, .092), (165, 470, .172), (370, 480, .222), (650, 490, .232), (920, 490, .227), (1140, 480, .195), (1334, 450, .139), (1372, 444, .110), (1408, 440, 0)],
    [(185, 225, 0), (200, 222, .082), (262, 218, .158), (425, 215, .202), (650, 215, .214), (870, 225, .206), (1040, 245, .178), (1192, 232, .124), (1221, 225, .098), (1255, 220, 0)],
    [(345, 88, 0), (362, 85, .065), (405, 80, .122), (505, 72, .160), (670, 68, .170), (850, 70, .163), (990, 80, .140), (1112, 98, .098), (1140, 92, .072), (1160, 90, 0)],
    [(455, 45, 0), (468, 42, .045), (515, 34, .080), (600, 26, .100), (700, 20, .106), (850, 22, .102), (960, 30, .090), (1062, 48, .062), (1092, 52, .046), (1118, 56, 0)],
    [(520, 28, 0), (530, 26, 0), (545, 22, 0), (600, 14, 0), (700, 5, 0), (850, 8, 0), (960, 18, 0), (1060, 36, 0), (1085, 42, 0), (1100, 48, 0)],
]
# the chaps and the midsection below the parting line
LOWER = [
    [(360, 1945, 0), (380, 1945, .035), (430, 1945, .062), (520, 1945, .074), (700, 1945, .080), (850, 1945, .078), (950, 1945, .070), (1010, 1945, .056), (1045, 1945, .042), (1070, 1945, 0)],
    [(465, 1820, 0), (478, 1820, .030), (520, 1820, .055), (620, 1820, .070), (750, 1820, .073), (850, 1820, .070), (920, 1820, .060), (955, 1820, .048), (978, 1820, .034), (1006, 1820, 0)],
    [(575, 1620, 0), (588, 1620, .040), (625, 1620, .068), (720, 1630, .080), (820, 1640, .082), (900, 1640, .077), (985, 1640, .066), (1038, 1640, .050), (1062, 1640, .038), (1090, 1640, 0)],
    [(572, 1330, 0), (585, 1332, .048), (622, 1336, .084), (710, 1355, .106), (830, 1375, .112), (950, 1380, .104), (1070, 1375, .086), (1154, 1365, .065), (1186, 1360, .050), (1218, 1355, 0)],
    [(400, 1085, 0), (418, 1085, .058), (475, 1092, .110), (600, 1142, .148), (755, 1185, .160), (930, 1200, .152), (1100, 1180, .128), (1242, 1135, .097), (1282, 1128, .074), (1314, 1122, 0)],
    [(150, 900, 0), (170, 905, .070), (240, 925, .136), (430, 955, .178), (690, 1005, .192), (950, 1035, .186), (1150, 990, .156), (1310, 935, .116), (1350, 925, .088), (1384, 920, 0)],
    [(14, 692, 0), (33, 699, .087), (122, 732, .162), (352, 811, .204), (651, 904, .214), (950, 951, .209), (1178, 882, .180), (1348, 774, .136), (1396, 731, .108), (1431, 708, 0)],
]


def net_of(rows):
    return [[T(px, py, x) for px, py, x in row] for row in rows]


def cowl():
    """Upper cowl with the print."""
    s = body(net_of(UPPER), us=[2, 3, 3, 3, 3, 3, 2, 1, 2], vs=[3, 3, 3, 2, 1], hard_u={7: [(0, 3, .004)], 8: [(0, 4, .006)]},
             hard_v={0: .003, 3: [(2, 9, .012)]}, mat=PAINT)
    s.paint(RED, rows=(0, 2), cols=(7, 7))
    s.cap(0, PLAIN)
    return s.geo(steps=1)


def chaps():
    s = body(net_of(LOWER), us=[2, 2, 3, 2, 3, 3, 2, 1, 1], vs=[2, 2, 2, 3, 3, 2], hard_u={8: [(3, 6, .005)]}, hard_v={6: .003}, mat=PLAIN)
    s.paint(RED, rows=(3, 5), cols=(7, 7))
    return s.geo(steps=1)


# ---- graphics ------------------------------------------------------------------------------------------------
# Outlines in pixels of the port picture.
P = [[(200, 395), (322, 376), (336, 385), (326, 412), (314, 420), (237, 431), (225, 462), (177, 471)], [(245, 401), (287, 394), (281, 408), (239, 415)]]
R = [[(343, 370), (485, 356), (479, 390), (458, 401), (473, 432), (421, 438), (394, 400), (385, 402), (370, 443), (321, 449)], [(390, 380), (435, 375), (430, 392), (386, 396)]]
O = [[(499, 372), (509, 358), (524, 353), (626, 344), (642, 347), (644, 362), (629, 407), (615, 419), (600, 422), (498, 429), (483, 424), (483, 411)],
     [(549, 372), (558, 365), (588, 362), (594, 367), (582, 401), (573, 408), (540, 410), (535, 404)]]
XS = [(500, 338), (600, 329), (648, 368), (720, 317), (822, 309), (679, 399), (759, 474), (770, 442), (909, 434), (924, 422), (920, 409), (811, 413), (790, 408), (784, 395), (797, 349), (815, 325), (875, 306),
      (1050, 301), (1034, 338), (886, 341), (870, 358), (879, 370), (965, 365), (998, 370), (1015, 392), (1006, 426), (988, 454), (943, 470), (665, 491), (615, 438), (527, 501), (434, 510), (566, 418), (561, 390)]
NUM = [[(929, 641), (1007, 635), (969, 799), (899, 800), (928, 690), (913, 686)],
       [(1026, 635), (1093, 629), (1059, 791), (996, 796), (1021, 682), (1010, 679)],
       [(1106, 627), (1254, 614), (1246, 657), (1151, 665), (1151, 678), (1227, 671), (1240, 688), (1240, 720), (1227, 752), (1200, 776), (1074, 787), (1083, 743), (1180, 734), (1180, 719), (1089, 727)]]
MID = (715, 530)


def clip(poly, n, a, b):
    """The part of a polygon with a <= p.n <= b."""
    for n, limit in ((n, b), (-n, -a)):
        out = []
        for p, q in zip(poly, np.roll(poly, -1, 0)):
            u, v = p @ n - limit, q @ n - limit
            if u <= 0:
                out.append(p)
            if u * v < 0:
                out.append(p + (q - p) * u / (u - v))
        poly = np.array(out)
        if len(poly) < 3:
            break
    return poly


def side_art(port):
    c = Canvas(680, 350, INK, ppm=1.25)

    def group(centre, slope):
        """Pixels of the port side -> millimetres on this side: place mirrored, letters not, the same rise to the stern."""
        o = np.array([(centre[0] - MID[0]) * (1 if port else -1), MID[1] - centre[1]]) * S * 1000
        t = math.radians(0 if port else -2 * slope)
        M = np.array([[math.cos(t), math.sin(t)], [-math.sin(t), math.cos(t)]])
        return lambda pts: (np.array(pts, float) - centre) * (1, -1) * S * 1000 @ M + o

    word = group((612, 405), 7)
    silver, at = WHITE, word([(392, 322)])[0]
    g = np.concatenate(glyphs('MERCURY', 'C:/Windows/Fonts/ariblk.ttf', -.01))
    wide = np.ptp(g[:, 0]) * 27
    livery.word(c, 'MERCURY', at[0], at[1], 27, silver, font='C:/Windows/Fonts/ariblk.ttf', skew=.3, turn=8 if port else -6, sx=368 * S * 1000 / wide, track=-.01)
    edge = 3.6
    c.shape([word(XS)], '#141114').line(word(XS), edge, '#cdd2d6', closed=True)
    for letter in (P, R, O):
        outer, inner = (word(q) for q in letter)
        c.line(outer, edge * 2.3, INK, closed=True).line(outer, edge * 1.5, WHITE, closed=True)
        c.shape([outer], '#e0141f')
        c.line(inner, edge * 1.4, WHITE, closed=True).shape([inner], '#141114')
    num = group((1075, 710), 5)
    d = np.array([1.0, 1.0]) / math.sqrt(2)                       # across the weave
    for q in NUM:
        q = num(q)
        c.shape([q], '#74797e')
        lo, hi = (q @ d).min(), (q @ d).max()
        for a in np.arange(lo, hi, 7.5):
            band = clip(q, d, a, a + 3.4)
            if len(band) > 2:
                c.shape([band], '#43474b')
    return c


def art():
    mid = T(*MID, 0)
    for port, d in ((True, -1), (False, 1)):
        livery.chart(PAINT, 'cowl_port' if port else 'cowl_starboard', side_art(port), mid, (0, 0, -d), (0, 1, 0),
                     lambda p, n, d=d: n[0] * d > .35 and T.z(100) < p[2] < T.z(1340) and T.y(960) < p[1])


def star_badge():
    """Round silver sticker on the back."""
    c = Canvas(64, 64, '#c3c8cc', ppm=2.5)
    c.disc(0, 0, 27, '#22262b').disc(0, 0, 24, '#c3c8cc')
    for x, y, r in ((0, 6, 11), (-12, -9, 8), (12, -9, 8)):
        t = np.radians(90 + 36 * np.arange(10))
        k = np.where(np.arange(10) % 2, .42, 1) * r
        c.shape([np.stack([k * np.cos(t) + x, k * np.sin(t) + y], 1)], '#22262b')
    return c


def trim_of(upper, low):
    """What sits on the cowl: air slot, badge, caps, the red edge of the chaps, screws and the boot of the hose."""
    g = Geo()
    # air intake: a dark channel under the lid, falling towards the stern
    lip = [(318, 184), (380, 150), (470, 133), (600, 122), (700, 118), (830, 119), (950, 126), (1040, 150), (1110, 215), (1185, 320), (1262, 428)]
    under = [(1225, 410), (1150, 330), (1085, 252), (1010, 190), (930, 160), (830, 148), (700, 146), (590, 150), (470, 162), (380, 172)]
    g.add(both(decal(upper, [[(1, T.y(py), T.z(px)) for px, py in lip + under]], (1, 0, 0), BLACK, lift=.0012, step=.03)))
    for edge, lift, r in ((lip[1:-1], -4, .0065), (under[1:], 4, .0035)):
        path = [land(upper, (1, T.y(py + lift), T.z(px)), (-1, 0, 0)) for px, py in edge]
        g.add(both(tube([p + n * .001 for p, n in path], r, PLAIN, 5, caps=None)))
    # gasket in the parting line between the two halves of the cowl
    seam = [T(px, py + 2, x + .001) for px, py, x in UPPER[0]]
    g.add(both(tube(seam, .0042, BLACK, 4, caps=None)))
    # red swoosh along the front edge of the chaps
    out = [(238, 950), (300, 975), (420, 1022), (540, 1068), (590, 1105), (615, 1150), (620, 1250), (606, 1420), (600, 1490)]
    back = [(588, 1420), (582, 1250), (566, 1170), (535, 1125), (470, 1100), (390, 1058), (300, 1002)]
    g.add(both(decal(low, [[(1, T.y(py), T.z(px)) for px, py in out + back]], (1, 0, 0), RED, lift=.0012, step=.035)))
    # flush plug and drain, port side only
    for px, py in ((116, 822), (214, 874)):
        p, n = land(low, (-1, T.y(py), T.z(px)), (1, 0, 0))
        M = frame(p, n)
        g.add(lathe([(.027, -.006), (.027, .005), (.021, .007), (.019, .002), (0, .002)], PLAIN, 14).moved(M))
        g.add(rbox(.030, .007, .006, BLACK, .002, bseg=1, seg=1).moved(M @ move(0, 0, .004)))
    for px, py in ((1330, 627),):
        for x, d in ((-1, 1), (1, -1)):
            p, n = land(upper, (x, T.y(py), T.z(px)), (d, 0, 0))
            g.add(lathe([(.007, -.002), (.007, .002), (0, .002)], BLACK, 8).moved(frame(p, n)))
    p, n = land(upper, (.066, T.y(330), 2), (0, 0, -1))
    g.add(livery.badge(PAINT, 'badge_stern', star_badge(), p, n, .030))
    # handle slot in the middle of the back
    p, n = land(upper, (0, T.y(400), 2), (0, 0, -1))
    g.add(rbox(.022, .060, .006, BLACK, .008, bseg=1, seg=2).moved(frame(p, n)))
    return g


def boot(low):
    """Black snout at the front of the chaps, where the rigging hose goes in."""
    return lathe([(.052, -.07), (.046, .0), (.034, .045), (.034, .060), (0, .060)], BLACK, 12).moved(frame(T(135, 840, .035), (0, .12, -1)))


# ---- gearcase ------------------------------------------------------------------------------------------------

def gearcase():
    g = leg(le=T.curve((262, 2075), (262, 2250), (263, 2360), (268, 2430), (300, 2462), (420, 2550), (580, 2672), (740, 2795)),
            te=T.curve((930, 2075), (885, 2180), (838, 2285), (815, 2400), (815, 2540), (862, 2625), (905, 2708), (950, 2795)),
            thick=[(T.y(2075), .040), (T.y(2200), .032), (T.y(2320), .028), (T.y(2500), .012), (T.y(2620), .008), (T.y(2795), .004)],
            bullet=[(T.z(px), r * S) for px, r in ((262, 0), (268, 24), (284, 45), (318, 66), (380, 84), (460, 95), (560, 101), (700, 103), (864, 103))],
            axis_y=T.y(2422), tail=T.z(864), bottom=T.y(2795), cols=10, mat=SILVER,
            rows=[T.y(p) for p in (2075, 2160, 2250, 2305)] + [T.y(2422) + 103 * S * 1.0 * math.sin(math.radians(a)) for a in (80, 55, 30, 6, -20, -48, -74)] + [T.y(p) for p in (2540, 2640, 2720, 2795)]).geo(steps=1)
    # the anti-ventilation plate belongs to the bare casting, the splash plate above it is black
    g.add(plan([(0, T.z(268)), (.040, T.z(285)), (.085, T.z(400)), (.106, T.z(640)), (.108, T.z(900)), (.094, T.z(1120)), (.070, T.z(1250), .012), (0, T.z(1250))], T.y(2068), .014, SILVER, .004, bseg=1))
    g.add(plan([(0, T.z(268)), (.030, T.z(290)), (.052, T.z(420)), (.060, T.z(800)), (.050, T.z(1080)), (.030, T.z(1185)), (0, T.z(1185))], T.y(1962), .062, PLAIN, 0, back=False, top=False))
    g.add(plan([(0, T.z(196)), (.038, T.z(215)), (.082, T.z(330)), (.104, T.z(560)), (.104, T.z(850)), (.086, T.z(1020)), (.052, T.z(1110), .012), (0, T.z(1110))], T.y(1938), .016, PLAIN, .005, bseg=1))
    if not near():
        return g
    tab = plan([(0, T.z(720)), (.063, T.z(725)), (.063, T.z(843)), (0, T.z(848))], T.y(2000), .034, SILVER, .002, bseg=1)       # anode
    g.add(tab)
    for i in range(6):                                                             # water pickups on the strut
        z, y = T.z(600), T.y(2170 + i * 21)
        for x in (-1, 1):
            p, n = land(g, (x, y, z), (-x, 0, 0))
            g.add(lathe([(.0042, -.002), (.0042, .001), (0, .001)], BLACK, 6).moved(frame(p, n)))
    return g


def wheel(hand=1):
    return Wheel(R=.170, blades=3, pitch=.48, outline=EAR, hand=hand, rake=12, root=.058, thick=(.012, .004), camber=.026, cup=.004, z=-.022, wedge=False,
                 rows=(0, .14, .34, .56, .76, .90, 1), cols=(0, .12, .36, .66, .90, 1), metal=BLACK,
                 hub=[(.045, .040), (.046, .112), (.061, .114, .003), (.060, .030), (.060, -.074), (.063, -.082), (.058, -.086)])


def screw_end():
    """Polished nut and the threaded end of the shaft, deep in the open hub."""
    g = lathe([(.046, .040), (.030, .040), (.030, .052), (.022, .052), (.022, .078), (.012, .078)], SILVER, 6, smooth=10)
    return g.add(lathe([(.012, .078), (.012, .100), (.008, .108), (0, .108)], SILVER, 8))


# ---- bracket -------------------------------------------------------------------------------------------------

def outline_of(points):
    return [(T.z(px), T.y(py)) for px, py in points]


def clamp():
    """Transom bracket: two cheek plates hooked over the transom, the plate between them, the tilt tube."""
    cheek = [(60, 1095), (200, 1084), (338, 1098), (378, 1140), (432, 1480), (508, 1650), (500, 1695), (300, 1795), (232, 1830), (230, 1876), (176, 1862), (155, 1800), (198, 1430), (222, 1240), (228, 1190), (128, 1182), (122, 1200), (70, 1194)]
    g = both(side(outline_of(cheek), .165, .034, PLAIN, .005, bseg=1, seg=1))
    g.add(bar(T(97, 1140, -.178), T(97, 1140, .178), .024, PLAIN, 10))
    lo, hi = np.array(T(196, 1760, 0)), np.array(T(250, 1215, 0))
    v = (hi - lo) / np.linalg.norm(hi - lo)
    g.add(rbox(.27, np.linalg.norm(hi - lo) * .72, .018, PLAIN, .003, bseg=1, seg=1).moved(frame((lo + hi) / 2 - v * .05, np.cross((1, 0, 0), v), v)))
    g.add(bar(T(300, 1760, -.135), T(300, 1760, .135), .018, BLACK, 8))
    if not near():
        return g
    for px, py, r in ((97, 1140, .020), (330, 1152, .022), (250, 1700, .028), (355, 1690, .024), (270, 1800, .012)):
        for x, d in ((.165, 1), (-.165, -1)):
            g.add(lathe([(r, 0), (r, .007), (r * .55, .007), (r * .5, .002), (0, .002)], BLACK if px != 270 else SILVER, 10).moved(frame((x, T.y(py), T.z(px)), (d, 0, 0))))
    return g


def swivel():
    """What tilts but does not steer: swivel casting with its steering tube."""
    casting = [(352, 1090), (445, 1095), (490, 1160), (486, 1330), (470, 1760), (520, 1800), (470, 1850), (340, 1800), (415, 1720), (392, 1420)]
    g = side(outline_of(casting), .058, .116, BLACK, .008, bseg=1, seg=1)
    return g.add(bar(T(455, 1200, 0), T(455, 1790, 0), .034, PLAIN, 10))


def yoke():
    """Steering arm and the two engine mounts, moving with the steering."""
    top = [(360, 1085), (480, 1095), (540, 1150), (552, 1300), (490, 1300), (470, 1180), (380, 1150)]
    g = side(outline_of(top), .050, .100, PLAIN, .012, bseg=1, seg=1)
    foot = [(480, 1590), (600, 1605), (632, 1660), (630, 1735), (560, 1800), (475, 1790)]
    return g.add(both(side(outline_of(foot), .112, .040, PLAIN, .009, bseg=1, seg=1)))


GROM = np.array(T(135, 840, .035)) + np.array([0, .12, -1]) / math.hypot(.12, 1) * .055
FOOT = np.array([.21, .325, -.075])


def rigging():
    """Corrugated hose from the deck beside the well up into the boot at the front of the cowl."""
    pts = [FOOT + (0, -.02, 0), FOOT + (0, .045, -.006), (.205, .455, -.12), (.145, .535, -.13), (.06, .56, -.10), GROM + (0, .006, -.03), GROM + (0, 0, .015)]
    return ribs(hose(pts, .024, 'rubber_ribbed', step=.05, seg=9), 12)


def main():
    a = args()
    hz.scene.reset()
    mounts = {'upper': [0, round(T.y(1190), 3), round(T.z(540), 3)], 'lower': [0, round(T.y(1700), 3), round(T.z(560), 3)], 'half_width': .10}
    u = Unit('merc-115', hp=115, rpm_max=6300, ratio=2.07, length=1.6, mass=165, order='trim>steer', place=list(PLACE),
             outlet_offset=offset(PLACE + AXIS, (0, .053, 3.331)), cog=[0, .34, .27], mounts=mounts)
    trim = u.pivot('trim', u.mount, T(97, 1140, 0))
    steer = u.pivot('steer', trim, T(455, 1500, 0))
    power = u.pivot('power', steer, (np.array(mounts['upper']) + mounts['lower']) / 2)

    art()
    upper, low = cowl(), chaps()

    def engine():
        g = Geo().add(cowl()).add(chaps()).add(gearcase()).add(boot(low))
        return g.add(trim_of(upper, low)) if near() else g
    u.mesh(power, 'engine', engine)
    u.mesh(steer, 'yoke', yoke)
    u.mesh(trim, 'swivel', swivel)
    u.mesh(u.mount, 'bracket', clamp)
    u.hose(u.mount, 'hose', rigging, power, FOOT, GROM)
    u.ram(1, u.mount, T(285, 1765, 0), trim, T(420, 1430, 0), .022, .011, cover=.7, spread=.085, mats_=(BLACK, SILVER), seg=8)

    w = wheel()
    p = u.pivot('prop', power, AXIS, blades=w.blades, diameter=round(2 * w.R, 3), hand=1)
    u.mesh(p, 'wheel', lambda: propeller(w, screw_end() if near() else None).moved(move(*AXIS)))
    u.mesh(u.pivot('prop_blur', power, AXIS), 'disc', blur(w, 28).moved(move(*AXIS)))
    u.pivot('outlet', power, AXIS)
    u.pivot('exhaust_1', power, AXIS + (0, 0, .114))
    print('TRIS', u.count(), u.root.table())

    if not a.no_shots:
        u.gallery({'side': ((-6.2, .28, .30), (0, .28, .30), 17), 'rear34': ((1.5, 1.35, 2.6), (0, .28, .30), 33), 'front34': ((-2.0, 1.15, -1.7), (0, .30, .25), 33),
                   'rear': ((0, .75, 3.8), (0, .28, .3), 24), 'starboard': ((6.2, .28, .30), (0, .28, .30), 17), 'close': ((-1.7, .75, .75), (0, .55, .28), 30)},
                  a, floor=-.75, zebra=('side',))
    if not a.shots:
        u.build()


main()
