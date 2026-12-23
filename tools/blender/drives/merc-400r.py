"""Mercury Racing 400R, V10 5.7 l, Sport Master gearcase, five-blade cleaver (MTI 340X, twin).

    node tools/blender/run.mjs tools/blender/drives/merc-400r.py [-- --no-shots | --shots --only side,rear34]

The side view is traced from Mercury's own true side picture (refs/drives/m400r-2.jpg, 1.70 mm per pixel), widths
and graphics from the photos of the boat (KEEL35/cat 030, 036, 041, 050 to 052). Origin: item (x, .534, 5.182).
"""
import math

import numpy as np

import hz
from kf.drives import livery
from kf.drives.form import Trace, body, fair, leg, through
from kf.drives.parts import bar, both, decal, fitting, hose, land, plan, ribs, side
from kf.drives.prop import CLEAVER, Wheel, blur, nut, propeller
from kf.drives.unit import Unit, args, offset, tint
from kf.helm.draw import Canvas
from kf.helm.geo import Geo, frame, lathe, move, near, outline, rbox, rot, tube

T = Trace(.0017, 627, 754)
PAINT = livery.paint('paint_gloss_cowl', '#08090b', .09)
SILVER = 'paint_satin_silver'
BLACK = tint(SILVER, 'black', '#121315', .42)
PLAIN = tint(PAINT, 'plain', '#08090b', .09)          # facets behind the stripe

# ---- cowl, chaps and midsection shroud -----------------------------------------------------------------------
# Rows from the foot of the shroud to the ridge, columns from the bow round starboard to the stern: middle, spine
# edge, corner, four on the side, white stripe, gill, strip, spine edge, middle. (pixel column, pixel row, half width)
ROWS = [
    [(690, 842, 0), (690, 842, .055), (695, 842, .085), (706, 842, .104), (738, 842, .118), (780, 842, .120), (825, 842, .112), (860, 842, .098), (897, 842, .071), (930, 842, .045), (955, 842, .022), (958, 842, 0)],
    [(668, 700, 0), (668, 700, .060), (674, 700, .095), (690, 700, .120), (730, 702, .145), (780, 705, .155), (830, 708, .155), (868, 710, .145), (918, 708, .104), (965, 705, .062), (996, 702, .035), (1000, 700, 0)],
    [(640, 541, 0), (640, 541, .065), (648, 542, .110), (665, 545, .140), (710, 552, .180), (775, 563, .200), (828, 572, .203), (862, 580, .197), (931, 573, .141), (996, 566, .084), (1030, 563, .050), (1033, 563, 0)],
    [(560, 502, 0), (560, 502, .075), (578, 506, .128), (615, 515, .172), (685, 528, .205), (765, 543, .216), (830, 555, .215), (868, 562, .205), (936, 556, .147), (1000, 550, .088), (1034, 547, .052), (1037, 547, 0)],
    [(545, 435, 0), (545, 435, .082), (562, 436, .138), (600, 437, .186), (675, 440, .232), (765, 444, .252), (850, 448, .258), (915, 440, .248), (978, 418, .184), (1035, 395, .115), (1069, 386, .072), (1072, 385, 0)],
    [(517, 330, 0), (517, 330, .084), (535, 330, .140), (575, 332, .190), (655, 335, .236), (755, 338, .258), (860, 340, .266), (950, 340, .263), (1006, 338, .202), (1055, 335, .135), (1079, 332, .088), (1081, 335, 0)],
    [(490, 215, 0), (490, 215, .080), (508, 212, .131), (548, 213, .178), (640, 220, .226), (750, 232, .247), (860, 247, .257), (966, 262, .262), (1014, 254, .207), (1056, 246, .145), (1079, 240, .094), (1081, 243, 0)],
    [(570, 155, 0), (570, 155, .086), (570, 178, .190), (600, 178, .203), (672, 182, .224), (762, 190, .245), (850, 198, .256), (932, 203, .258), (976, 189, .205), (1016, 175, .147), (1031, 163, .098), (1031, 163, 0)],
    [(650, 108, 0), (650, 108, .092), (640, 147, .221), (668, 146, .227), (715, 148, .234), (780, 152, .242), (836, 154, .247), (872, 150, .250), (904, 133, .200), (936, 116, .147), (950, 98, .100), (950, 98, 0)],
    [(828, 18, 0), (828, 18, .100)] + [(795, 88, .240)] * 6 + [(806, 64.7, .1933), (817, 41.3, .1467), (828, 18, .100), (828, 18, 0)],
]


def cowl():
    half = fair([[T(px, py, x) for px, py, x in row] for row in ROWS], (3, 8), (2, 7))
    half = fair(half, (0, 2), (2, 7), (3, 2))
    s = body(half,
             us=[1, 3, 2, 1, 2, 2, 1, 1, 1, 1, 1], vs=[1, 2, 1, 1, 2, 2, 2, 2, 2],
             hard_u={1: .003, 2: [(6, 9, .006)], 7: [(3, 9, .010)], 9: [(4, 9, .005)], 10: .003},
             hard_v={2: [(0, 7, 0)], 3: [(0, 7, .005)], 6: [(0, 2, .006)], 9: [(0, 2, .006), (7, 11, .006)]},
             grooves={4: (.004, .007)}, mat=PAINT)
    s.paint(PLAIN, rows=(1, 9), cols=(7, 9))
    top = T.y(48)
    s.pocket(.075, rows=(6, 8), cols=(8, 8), where=lambda c: c.y < top and c.y > T.y(196), floor=BLACK, wall=BLACK, rim=.004, along=(.93, -.25, -.26))
    return s.geo(steps=1)


# ---- graphics ------------------------------------------------------------------------------------------------
# Outlines of the lettering, pixels of the port side.
FOUR = [(571, 319), (571, 302), (625, 242), (646, 234), (645, 270), (655, 266), (655, 284), (645, 288), (644, 307), (621, 316), (621, 297)]
ZERO = [(661, 299, 7), (662, 230, 20), (743, 200, 7), (742, 267, 20)]
RACING = [
    [(552, 250), (552, 240), (586, 227, 5), (592, 240, 7), (582, 254), (598, 266), (584, 271), (565, 255), (578, 250), (579, 239, 3)],
    [(554, 254), (564, 250), (562, 273), (552, 277)], [(532, 252), (541, 248), (541, 255), (532, 259)], [(541, 257), (551, 253), (550, 260), (541, 264)],
    [(593, 258), (594, 238, 5), (626, 225, 3), (627, 245), (617, 249), (617, 234, 2), (602, 239, 2), (601, 251), (613, 246), (613, 251)],
    [(630, 243), (630, 224, 5), (659, 211), (659, 217), (638, 226, 3), (638, 236), (659, 228), (659, 233)],
    [(662, 209), (671, 206), (670, 228), (661, 231)],
    [(673, 226), (674, 206, 5), (707, 193, 4), (707, 214), (698, 217), (699, 200, 3), (682, 207, 2), (682, 223)],
    [(711, 212), (712, 192, 5), (746, 178, 4), (746, 207, 4), (710, 221), (710, 217), (737, 206, 2), (738, 186, 2), (721, 192, 2), (719, 204), (731, 200), (731, 204)]]
STRIPE = [(797, 87), (873, 149), (934, 203), (969, 262), (953, 340), (917, 440), (870, 562), (850, 608)]      # its outer edge is the crease
CENTRE = (700, 246)
AMS = (866, 824)
MID = (733, 452)                       # middle of the side drawings
PLACE = (.985, .534, 5.342)            # root on the boat: clamp on the transom at z 5.236, deck at y .755 (measured by kit-core)
DECK = .755 - PLACE[1]
ENTRY = T(553, 472, .088)              # hole for the rigging hose
TIE = T(1112, 598, 0)                  # eye of the tie bar
STEER_CYL = T(543, 588, 0)
UPPER, LOWER = T(662, 606, 0), T(672, 800, 0)          # rubber mounts of the engine
WHITE, GREY = '#f1f3f4', '#c9cdd1'


def loops(poly):
    """Pixels of the port side to millimetres round the middle of the lettering."""
    s = T.s * 1000
    return outline([((p[0] - CENTRE[0]) * s, (CENTRE[1] - p[1]) * s, *(r * s for r in p[2:])) for p in poly], 0, 4)[0]


def side_art(port):
    c = Canvas(860, 1335, '#08090b', ppm=1.15)
    ox, oy = (T.z(CENTRE[0]) - T.z(MID[0])) * 1000, (T.y(CENTRE[1]) - T.y(MID[1])) * 1000
    turn = math.radians(0 if port else -40)            # the same italic, rising to the stern on port, falling to the bow on starboard
    R = np.array([[math.cos(turn), math.sin(turn)], [-math.sin(turn), math.cos(turn)]])

    def put(q):
        return q @ R + ((ox, oy) if port else (-ox, oy))

    def outlined(poly, width, color, hide=True):
        q = put(loops(poly))
        if hide:                                       # the word stands in front of the number
            c.shape([q], '#08090b')
        c.line(q, width, color, closed=True)
    for poly in (FOUR, [(600, 289), (623, 263), (622, 280)], ZERO, [(685, 235), (718, 223), (718, 263), (684, 275)],
                 [(p[0] + 88, p[1] - 33, *p[2:]) for p in ZERO], [(774, 202), (808, 190), (806, 230), (772, 242)]):
        outlined(poly, 4.2, WHITE, hide=False)
    for poly in RACING:
        outlined(poly, 2.4, WHITE)
    d = 1 if port else -1

    def at(px, py):
        return d * (T.z(px) - T.z(MID[0])) * 1000, (T.y(py) - T.y(MID[1])) * 1000
    c.shape([np.array([at(*p) for p in ((672, 149), (672, 163), (786, 118), (806, 94), (797, 92))])], WHITE)
    edge, wide = through([at(*p) for p in STRIPE], 5), through(np.array([(26, 0), (26, 1), (26, 2), (26, 3), (23, 4), (14, 5), (9, 6), (6, 7)]), 5)[:, 0]
    t = np.gradient(edge, axis=0)
    c.shape([np.concatenate([edge, (edge + np.stack([t[:, 1], -t[:, 0]], 1) / np.linalg.norm(t, axis=1)[:, None] * wide[:, None] * d)[::-1]])], WHITE)
    c.line([at(*p) for p in ((640, 520), (700, 531), (770, 543), (830, 555), (866, 562))], 3, '#020203')
    for x, y in ((680, 573), (795, 596)):
        c.disc(*at(x, y), 5, '#020203')
    ams(c, *at(*AMS))
    return c


def ams(c, x, y):
    """Badge of the midsection, low at the back."""
    strokes = [[(-40, -8), (-29, 8), (-17, 8), (-17, -8)], [(-34, -2), (-17, -2)], [(-9, -8), (-9, 8), (11, 8), (11, -8)], [(1, 8), (1, -4)], [(38, 8), (19, 8), (19, 0), (37, 0), (37, -8), (18, -8)]]
    for q in strokes:
        c.line([(x + u + v * .3, y + v) for u, v in q], 4.2, '#a9aeb3')


def logo(c, x, y, r, ground, ink):
    """Round badge with a stylised M over waves."""
    c.disc(x, y, r, ink).disc(x, y, r * .86, ground)
    k = r / 10
    c.shape([np.array([(-6.5, -2.2), (-3.4, 5.4), (-.9, 5.4), (.4, 1.6), (3.6, 5.4), (6.6, 5.4), (4.4, -2.2), (1.9, -2.2), (3, 1.9), (-.2, -1.7), (-1.6, -1.7), (-2.6, 2), (-4, -2.2)]) * k + (x, y)], ink)
    for h in (-3.6, -5.6):
        t = np.linspace(-7.4, 7.6, 24)
        c.line(np.stack([t * k + x, (h + .9 * np.sin(t * .85)) * k + y], 1), 1.1 * k, ink)


def stack_art():
    """400R down the back of the cowl."""
    c = Canvas(170, 420, '#08090b', ppm=1.1)
    y = 118
    for ch in '400':
        k = 58
        if ch == '4':
            q = [(-.52, -.17), (-.52, .02), (.10, .5), (.34, .5), (.34, .02), (.52, .02), (.52, -.17), (.34, -.17), (.34, -.5), (.08, -.5), (.08, -.17)]
            inner = [(-.2, .02), (.08, .24), (.08, .02)]
        else:
            q = [(-.5, -.5, .12), (.5, -.5, .3), (.5, .5, .12), (-.5, .5, .3)]
            inner = [(-.2, -.24, .04), (.2, -.24, .04), (.2, .24, .04), (-.2, .24, .04)]
        a, b = (outline([(p[0] * 76 + p[1] * 9, p[1] * k, *(r * k for r in p[2:])) for p in s], 0, 4)[0] + (0, y) for s in (q, inner))
        c.shape([a, b[::-1]], WHITE)
        y -= 70
    y += 6
    c.line([(-22, y - 26), (-6, y + 20), (24, y + 20), (30, y + 6), (20, y - 2), (-8, y - 4)], 6.5, GREY)
    c.line([(4, y - 4), (30, y - 30), (44, y - 33)], 6.5, GREY)
    return c


def art():
    slope = np.array([0, T.y(165) - T.y(18), T.z(1035) - T.z(828)])
    slope /= np.linalg.norm(slope)
    normal = np.cross(slope, (1, 0, 0))
    middle = np.array(T(925, 86, 0))
    for port, d in ((True, -1), (False, 1)):
        livery.chart(PAINT, 'cowl_port' if port else 'cowl_starboard', side_art(port), T(*MID, 0), (0, 0, -d), (0, 1, 0),
                     lambda p, n, d=d: n[0] * d > .45 and T.z(480) < p[2] < T.z(985))
    livery.chart(PAINT, 'cowl_back', stack_art(), middle, (1, 0, 0), -slope, lambda p, n: abs(p[0]) < .099 and n @ normal > .93 and p[2] > T.z(835))


def badges(body):
    """Blue emblem on the bow face, white one low on the back."""
    g = Geo()
    for name, r, ground, ink, z, y, d in (('badge_bow', .034, '#1c4e9c', '#dfe4e8', -1, 292, 1), ('badge_stern', .027, '#08090b', '#dfe4e8', 2, 345, -1)):
        c = Canvas(2000 * r, 2000 * r, ink, ppm=2.2)
        logo(c, 0, 0, 1000 * r, ground, ink)
        g.add(livery.badge(PAINT, name, c, *land(body, (0, T.y(y), z), (0, 0, d)), r))
    return g


# ---- gearcase ------------------------------------------------------------------------------------------------

# Head of the gearcase: block, fillet and anti-ventilation plate are one casting that flows into the strut. Rows from
# the top of the block down, columns from the bow round starboard to the stern: (pixel column, pixel row, half width).
HEAD_PX = [(632, 640, 655, 695, 755, 830, 900, 950, 983, 983)] * 3 + [(629, 637, 654, 695, 755, 830, 902, 953, 986, 986), (626, 633, 652, 695, 755, 830, 905, 956, 989, 989),
           (627, 634, 653, 696, 755, 830, 905, 955, 988, 988), (631, 636, 650, 690, 740, 800, 850, 868, 869, 869), (629, 634, 648, 690, 740, 800, 845, 856, 857, 857)]
HEAD_PY = [(861, 861, 861, 861, 865, 872, 876, 879, 881, 881), (862, 862, 862, 862, 866, 873, 877, 880, 882, 882), (881, 881, 881, 881, 882, 885, 887, 889, 890, 890),
           (889, 889, 889, 889, 889, 890, 891, 892, 892, 892), (893,) * 10, (898,) * 10, (899,) * 10, (916,) * 10]
HEAD_X = [(0,) * 10, (0, .032, .060, .081, .088, .084, .066, .050, .036, 0), (0, .035, .064, .085, .092, .088, .070, .054, .040, 0), (0, .040, .076, .103, .117, .117, .102, .085, .070, 0),
          (0, .046, .093, .128, .148, .151, .138, .120, .102, 0), (0, .045, .092, .127, .147, .150, .137, .119, .101, 0), (0, .028, .050, .060, .061, .046, .022, .007, .005, 0), (0, .022, .037, .049, .051, .042, .018, .005, .003, 0)]


def head():
    half = [[T(px, py, x) for px, py, x in zip(*row)] for row in zip(HEAD_PX, HEAD_PY, HEAD_X)]
    s = body(half, us=1, vs=1, hard_u={8: .002}, hard_v={1: .003, 4: .0015, 5: 0, 6: 0}, mat=SILVER)
    if not near():
        return s.geo()
    s.pocket(.008, rows=(1, 1), cols=(3, 4), floor=SILVER, rim=0)
    g = s.geo(steps=1)
    for px in (692, 772):                                                          # the two bolts in the recess
        g.add(both(lathe([(.0085, 0), (.0085, .011), (0, .011)], SILVER, 6, smooth=10).moved(move(.079, T.y(872), T.z(px)) @ rot('y', 90))))
    return g


def gearcase():
    g = leg(le=T.curve((632, 899), (630, 925), (624, 946), (612, 966), (597, 986), (580, 1003), (567, 1016), (590, 1032), (630, 1043), (662, 1050), (725, 1103), (790, 1160)),
            te=T.curve((866, 899), (858, 912), (849, 937), (838, 975), (836, 1015), (838, 1065), (854, 1112), (872, 1160)),
            thick=[(T.y(899), .058), (T.y(912), .051), (T.y(945), .047), (T.y(990), .044), (T.y(1040), .022), (T.y(1062), .013), (T.y(1110), .009), (T.y(1160), .006)],
            bullet=[(T.z(px), r * T.s) for px, r in ((566, 0), (571, 6.5), (580, 12), (592, 18), (612, 24), (635, 29), (662, 34.5), (700, 38.5), (745, 41), (800, 42), (843, 42))],
            axis_y=T.y(1015), tail=T.z(843), bottom=T.y(1160), cols=10, mat=SILVER, radius=0,
            rows=[T.y(p) for p in (899, 912, 936, 960)] + [T.y(1015) + .0714 * math.sin(math.radians(a)) for a in (80, 54, 30, 8, -14, -38, -72)] + [T.y(p) for p in (1062, 1108, 1160)]).geo()
    g.add(head())
    g.add(plan([(0, T.z(608)), (.052, T.z(613)), (.094, T.z(640)), (.112, T.z(700)), (.112, T.z(800)), (.092, T.z(890)), (.060, T.z(952)), (0, T.z(952))], T.y(858), .005, SILVER, 0))
    g.add(plan([(0, T.z(655)), (.05, T.z(662)), (.082, T.z(705)), (.090, T.z(775)), (.078, T.z(850)), (.045, T.z(908)), (0, T.z(908))], T.y(838), .036, SILVER, 0, back=False, top=False))
    g.add(plan([(.075, T.z(740)), (.062, T.z(870)), (.036, T.z(948))], T.y(860), .036, SILVER, 0, back=False, top=False))
    if not near():
        return g
    slots = Geo()
    for i in range(8):                                                            # water pickups on both sides of the strut
        z, y = T.z(700 - i * .6), T.y(912 + i * 7.2)
        slots.add(decal(g, [[(.2, y - .0038, z - .010), (.2, y - .0038, z + .010), (.2, y + .0038, z + .010), (.2, y + .0038, z - .010)]], (1, 0, 0), BLACK))
    return g.add(both(slots))


def wheel():
    return Wheel(R=.1937, blades=5, pitch=.86, outline=CLEAVER, hand=1, rake=15, root=.050, thick=(.013, .0050), camber=.028, cup=.006, z=-.022,
                 rows=(0, .16, .36, .58, .78, .92, 1), cols=(0, .10, .36, .68, .93, 1),
                 hub=[(.036, .052), (.050, .052, .003), (.054, .0), (.056, -.060), (.060, -.104)])


# ---- bracket -------------------------------------------------------------------------------------------------

def arm():
    """The bent silver arm from the tilt tube to the upper engine mount, on both sides."""
    g = side([(T.z(551), T.y(521), .031), (T.z(620), T.y(529), .006), (T.z(634), T.y(552), .004), (T.z(692), T.y(598), .012), (T.z(675), T.y(634), .010), (T.z(634), T.y(603), .008), (T.z(616), T.y(569), .020), (T.z(551), T.y(558), .029)],
             .190, .026, SILVER, .004, seg=2, bseg=1, back=False)
    if not near():
        return both(g)
    end = move(.190, *T(569, 539)[::-1]) @ rot('y', 90)
    g.add(lathe([(.018, 0), (.018, .004), (.012, .004)], SILVER, 10).moved(end)).add(lathe([(.012, .003), (0, .003)], BLACK, 10).moved(end))
    g.add(lathe([(.0095, 0), (.0095, .004), (0, .005)], SILVER, 8).moved(move(.190, *T(662, 606)[::-1]) @ rot('y', 90)))
    return both(g)


def swivel():
    """Casting between the clamp plates: a flange in front, the steering tube behind it."""
    rows = [(568, 574, 622), (600, 576, 635), (640, 578, 637), (700, 574, 627), (770, 570, 611)]
    half = [[T(a, y, 0), T(a, y, .108), T(a + 11, y, .108), T(a + 15, y, .070), T(a + 30, y, .074), T(b, y, .034), T(b, y, 0)] for y, a, b in rows[::-1]]
    s = body(half, us=[1, 1, 1, 1, 2, 1], vs=1, hard_u={1: .003, 2: .003, 3: .006}, hard_v={0: .002, 4: .002}, mat=SILVER)
    s.cap(0), s.cap(-1)
    g = s.geo(steps=1)
    if not near():
        return g
    for y, a in ((610, 577), (672, 576), (735, 572)):                               # ribs from the flange to the tube
        g.add(both(rbox(.032, .009, .030, SILVER, 0).moved(move(.086, T.y(y), T.z(a + 21)))))
    return g


def clamp():
    """Transom bracket: two cheek plates with their ladder of holes, the plate between them, the pump of the trim."""
    g = Geo()
    edge = [(568, 616), (565, 636), (549, 740), (541, 818), (561, 818), (572, 740), (581, 640), (584, 618)]
    g.add(both(side([(T.z(px), T.y(py)) for px, py in edge], .168, .050, SILVER, .004, bseg=1)))
    g.add(rack(.26, T(549, 806), T(570, 630)))
    pump = [(580, 770), (660, 770), (669, 803), (660, 816), (640, 823), (585, 831), (582, 808), (571, 805), (571, 790)]
    g.add(side([(T.z(px), T.y(py)) for px, py in pump], .152, .304, BLACK, .007, bseg=1))
    if not near():
        return g
    for px, py in ((611, 798), (627, 801)):
        g.add(both(lathe([(.0055, 0), (.0055, .003), (0, .003)], SILVER, 8).moved(move(.152, T.y(py), T.z(px)) @ rot('y', 90))))
    return g


def yoke():
    """Lower engine mount: silver arms that curl round the pump."""
    ring = [(571, 834), (605, 831, .01), (640, 820, .03), (658, 806, .02), (663, 784, .004), (672, 781, .006), (676, 800, .02), (672, 826, .02), (655, 842, .02), (612, 853, .01), (571, 856)]
    g = both(side([(T.z(px), T.y(py), *r) for px, py, *r in ring], .104, .022, SILVER, .004, seg=1, bseg=1))
    return g.add(rbox(.19, .030, .028, SILVER, .005, bseg=1, seg=1).moved(move(0, T.y(845), T.z(580))))


def rack(P, lo, hi):
    """Transom plate along the raked transom, from lo to hi in (z, y)."""
    lo, hi = np.array([0, lo[1], lo[0]]), np.array([0, hi[1], hi[0]])
    v = (hi - lo) / np.linalg.norm(hi - lo)
    return rbox(P, np.linalg.norm(hi - lo), .016, SILVER, .003, bseg=1, seg=1).moved(frame((lo + hi) / 2, np.cross((1, 0, 0), v), v))


def grommet():
    """Black collar in the lower cowl where the rigging hose goes in."""
    return lathe([(.037, .004), (.044, .004), (.050, -.010), (.050, -.05)], BLACK, 12).moved(frame(ENTRY, (0, -.03, -1)))


def rigging(k):
    """Rigging hose from the deck. Its end down there is measured on photos of the boat (kit-core), so the
    port set (k = -1) is not the mirror image of the starboard set: the cowl has one hole."""
    x, y, z = k * .095, DECK, -.322
    e = np.array(ENTRY)
    g = ribs(hose([(x, y - .02, z), (x, y + .10, z), (x + (e[0] - x) * .12, y + .20, z + .012), (x + (e[0] - x) * .45, y + .275, z + .070), tuple(e + (0, .010, -.09)), tuple(e + (0, 0, .03))], .035, 'rubber_ribbed', step=.055, seg=11), 12)
    return g


def lines(k):
    """The two steering lines, from their plate on the deck to the cylinder."""
    g = Geo()
    for i in (-1, 1):
        end = np.array(STEER_CYL) + (i * .08, .012, -.030)
        foot = np.array([-k * .065 + i * .014, DECK - .01, -.482])
        g.add(hose([foot, foot + (i * .004, .075, .010), (foot + end) / 2 + (i * .02, .085, -.015), end + (0, .010, -.09), end + (0, 0, -.03)], .0075, 'rubber_ribbed', step=.08, seg=5))
    return g


def saddle():
    """What tilts but does not steer: arms, swivel casting, steering tube and cylinder."""
    s = arm().add(swivel())
    if near():
        s.add(rbox(.33, .055, .05, SILVER, .010, bseg=1, seg=1).moved(move(0, T.y(560), T.z(585))))
        for i in (-1, 1):
            s.add(fitting(np.array(STEER_CYL) + (i * .08, .012, -.030), (0, .1, -1), .0085, .04, SILVER, 6))
    return s.add(lathe([(0, -.182), (.036, -.182), (.036, -.128), (.030, -.128), (.030, .128), (.036, .128), (.036, .182), (0, .182)], BLACK, 10).moved(move(*STEER_CYL) @ rot('y', 90)))


def tilt_tube():
    p = np.array(T(567, 539, 0))
    g = bar(p + (-.160, 0, 0), p + (.160, 0, 0), .024, SILVER, 12)
    return g.add(both(bar(p + (.105, 0, 0), p + (.160, 0, 0), .031, SILVER, 12))) if near() else g


def ports(c):
    """The two round service caps on the port side."""
    g, r = Geo(), .029
    for px, py in ((617, 483), (678, 488)):
        g.add(lathe([(r, -.002), (r, .006), (r * .70, .006), (r * .66, .002), (0, .002)], BLACK, 12).moved(frame(*land(c, T(px, py, -1), (1, 0, 0)))))
    return g


def strap():
    """Loop round the back of the chaps with the eye for the tie bar."""
    outer = [(.090, T.z(905)), (.100, T.z(935)), (.078, T.z(985)), (.045, T.z(1040)), (.030, T.z(1104), .008), (0, T.z(1104))]
    inner = [(0, T.z(1030)), (.030, T.z(1012)), (.062, T.z(965)), (.080, T.z(925))]
    ring = [(x, z, .003) for x, z, *_ in outer[:-1]] + [(-x, z, .003) for x, z, *_ in outer[-2::-1]] + [(-x, z) for x, z in inner[::-1]] + inner[1:]
    return plan(ring, T.y(592), .026, BLACK, .003).add(lathe([(.013, -.026), (.020, -.026), (.020, .026), (.013, .026), (0, .026)], SILVER, 12).moved(move(*TIE) @ rot('x', 90)))


def engine(c):
    """Everything that hangs on the rubber mounts. c: the fine cowl, small parts land on it."""
    g = Geo().add(cowl()).add(gearcase()).add(strap())
    return g.add(lip(c)).add(badges(c)).add(ports(c)).add(grommet()) if near() else g


def lip(c):
    """Raised edge of the front panel of the chaps."""
    path = [(650, 541), (700, 551), (770, 562), (830, 570), (862, 577), (879, 589), (885, 612), (889, 700), (896, 780), (904, 840)]
    p = []
    for q in path:
        at, n = land(c, T(*q, 1), (-1, 0, 0))
        p.append(at - n * .001)
    return both(tube(p, .0048, BLACK, 4, caps=None))


def main():
    a = args()
    hz.scene.reset()
    axis = np.array(T(905, 1015, 0))
    u = Unit('merc-400r', hp=400, rpm_max=6600, ratio=1.6, length=2.0, mass=315, order='trim>steer', place=list(PLACE),
             outlet_offset=offset(PLACE + axis, (1.01, .090, 5.655)), cog=[0, .33, .21], mounts={'upper': list(UPPER), 'lower': list(LOWER), 'half_width': .10})
    tilt, mount = T(567, 539, 0), u.mount
    trim = u.pivot('trim', mount, tilt)
    steer = u.pivot('steer', trim, T(612, 640, 0))
    w = wheel()

    art()
    c = cowl()
    power = u.pivot('power', steer, (np.array(UPPER) + LOWER) / 2)
    u.mesh(power, 'engine', lambda: engine(c))
    u.mesh(steer, 'yoke', yoke)
    u.pivot('tie_eye', power, TIE)
    u.pivot('exhaust_1', power, T(985, 770, 0))
    u.pivot('exhaust_2', power, axis + (0, 0, .055))

    u.mesh(trim, 'swivel', saddle)
    u.mesh(mount, 'bracket', lambda: clamp().add(tilt_tube()))
    for k, s in ((-1, '_P'), (1, '_S')):
        r = u.pivot('rigging' + s, mount)
        u.hose(r, 'hose' + s, lambda k=k: rigging(k), power, (k * .095, DECK, -.322), ENTRY)
        u.hose(r, 'lines' + s, lambda k=k: lines(k), trim, (-k * .065, DECK, -.482), STEER_CYL)
    u.ram(1, mount, T(617, 800, 0), trim, T(660, 608, 0), .028, .012, cover=.80, spread=.134)

    # propeller
    for name, wh in (('prop', w), ('prop_P', Wheel(**{**w.__dict__, 'hand': -1}))):
        p = u.pivot(name, power, axis, blades=w.blades, diameter=round(2 * w.R, 4), hand=wh.hand)
        u.mesh(p, 'wheel' + name[4:], lambda wh=wh: propeller(wh, nut(.017, .030, .022, 'alloy_polished')).moved(move(*axis)))
        b = u.pivot(name.replace('prop', 'prop_blur'), power, axis)
        u.mesh(b, 'disc' + name[4:], blur(wh, 32).moved(move(*axis)))
    u.pivot('outlet', power, axis)

    # the bar that keeps both engines parallel, once per boat
    c = np.array([0, PLACE[1] + TIE[1], PLACE[2] + TIE[2]])
    tie = u.pivot('tie_bar', u.shared(), c, length=2 * PLACE[0])
    ends = PLACE[0] - .02
    u.mesh(tie, 'bar', lambda: bar(c + (-ends, 0, 0), c + (ends, 0, 0), .015, 'chrome', 12, caps=None).add(both(bar(c + (ends - .055, 0, 0), c + (ends, 0, 0), .019, 'chrome', 8))))
    print('TRIS', u.count(), u.root.table())

    if not a.no_shots:
        u.gallery({'side': ((-5.2, .30, .27), (0, .28, .27), 23), 'rear34': ((2.0, 1.75, 2.5), (0, .42, .28), 32), 'front34': ((-1.9, 1.15, -2.1), (0, .38, .18), 33),
                   'rear': ((0, 1.6, 3.6), (0, .30, .3), 28), 'low': ((-1.4, -.25, 1.9), (0, -.18, .3), 30), 'press': ((1.75, .55, -2.6), (0, .30, .25), 34)}, a, zebra=('side', 'front34'))
    if not a.shots:
        u.build()


main()
