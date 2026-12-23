"""Mercury Racing 400R, V10 5.7 l, Sport Master gearcase, five-blade cleaver (MTI 340X, twin).

    node tools/blender/run.mjs tools/blender/drives/merc-400r.py [-- --no-shots | --shots --only side,rear34]

The side view is traced from Mercury's own true side picture (refs/drives/m400r-2.jpg, 1.70 mm per pixel), widths
and graphics from the photos of the boat (KEEL35/cat 030, 036, 041, 050 to 052). Origin: item (x, .534, 5.182).
"""
import math

import numpy as np

import hz
from kf.drives import livery
from kf.drives.form import Trace, body, fair, leg
from kf.drives.parts import bar, both, decal, fitting, hole, hose, land, plan, side
from kf.drives.prop import CLEAVER, Wheel, blur, nut, propeller
from kf.drives.unit import Unit, args, tint
from kf.helm.draw import Canvas
from kf.helm.geo import Geo, frame, lathe, move, outline, rbox, rot

T = Trace(.0017, 627, 754)
PAINT = livery.paint('paint_gloss_cowl', '#08090b', .09)
SILVER = 'paint_satin_silver'
BLACK = tint(SILVER, 'black', '#121315', .42)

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
    [(490, 215, 0), (490, 215, .080), (508, 212, .131), (548, 213, .178), (640, 220, .226), (750, 232, .247), (860, 247, .257), (966, 262, .262), (1016, 253, .205), (1060, 243, .145), (1079, 240, .094), (1081, 243, 0)],
    [(570, 155, 0), (570, 155, .086), (570, 178, .190), (600, 178, .203), (672, 182, .224), (762, 190, .245), (850, 198, .256), (932, 203, .258), (984, 184, .203), (1030, 164, .147), (1031, 163, .098), (1031, 163, 0)],
    [(650, 108, 0), (650, 108, .092), (640, 147, .221), (668, 146, .227), (715, 148, .234), (780, 152, .242), (836, 154, .247), (872, 150, .250), (914, 124, .200), (950, 99, .147), (950, 98, .100), (950, 98, 0)],
    [(828, 18, 0), (828, 18, .100)] + [(795, 88, .240)] * 6 + [(806, 64.7, .1933), (817, 41.3, .1467), (828, 18, .100), (828, 18, 0)],
]


def cowl():
    half = fair([[T(px, py, x) for px, py, x in row] for row in ROWS], (3, 8), (2, 7))
    half = fair(half, (0, 2), (2, 7), (3, 2))
    s = body(half,
             us=[1, 3, 2, 1, 2, 2, 1, 1, 1, 1, 1], vs=[2, 2, 1, 1, 2, 2, 2, 2, 2],
             hard_u={1: .003, 2: [(6, 9, .006)], 7: [(3, 9, .010)], 9: [(4, 9, .005)], 10: .003},
             hard_v={2: [(0, 7, 0)], 3: [(0, 7, .005)], 6: [(0, 2, .006)], 9: [(0, 2, .006), (7, 11, .006)]},
             grooves={4: (.004, .007)}, mat=PAINT)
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
STRIPE = [(797, 97), (806, 94), (945, 216), (961, 238), (967, 262), (961, 302), (912, 440), (848, 606)]
CENTRE = (700, 246)
WHITE, GREY = '#f1f3f4', '#c9cdd1'


def loops(poly):
    """Pixels of the port side to millimetres round the middle of the lettering."""
    s = T.s * 1000
    return outline([((p[0] - CENTRE[0]) * s, (CENTRE[1] - p[1]) * s, *(r * s for r in p[2:])) for p in poly], 0, 4)[0]


def side_art(port):
    c = Canvas(860, 940, '#08090b', ppm=1.17)
    ox, oy = (T.z(CENTRE[0]) - T.z(733)) * 1000, (T.y(CENTRE[1]) - T.y(345)) * 1000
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
        return d * (T.z(px) - T.z(733)) * 1000, (T.y(py) - T.y(345)) * 1000
    c.shape([np.array([at(*p) for p in ((672, 149), (672, 163), (786, 118), (806, 94), (797, 92))])], WHITE)
    c.line([at(*p) for p in STRIPE[:4]], 13, WHITE)
    c.line([at(*p) for p in STRIPE[3:6]], 11, WHITE)
    c.line([at(*p) for p in STRIPE[5:]], 6.5, WHITE)
    c.line([at(*p) for p in ((640, 520), (700, 531), (770, 543), (830, 555), (866, 562))], 3, '#020203')
    for x, y in ((680, 573), (795, 596)):
        c.disc(*at(x, y), 5, '#020203')
    return c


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
    c = Canvas(170, 420, '#08090b', ppm=1.17)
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
        livery.chart(PAINT, 'cowl_port' if port else 'cowl_starboard', side_art(port), T(733, 345, 0), (0, 0, -d), (0, 1, 0),
                     lambda p, n, d=d: n[0] * d > .45 and T.z(480) < p[2] < T.z(985) and p[1] > T.y(620))
    livery.chart(PAINT, 'cowl_back', stack_art(), middle, (1, 0, 0), -slope, lambda p, n: abs(p[0]) < .099 and n @ normal > .93 and p[2] > T.z(835))
    c = Canvas(90, 90, '#08090b', ppm=1.6)
    logo(c, 0, 0, 36, '#1c4e9c', '#dfe4e8')
    livery.chart(PAINT, 'cowl_badge', c, T(508, 292, 0), (-1, 0, 0), (0, 1, 0), lambda p, n: abs(p[0]) < .086 and n[2] < -.8 and p[1] > T.y(430))
    c = Canvas(90, 90, '#08090b', ppm=1.2)
    logo(c, 0, 0, 27, '#08090b', '#dfe4e8')
    livery.chart(PAINT, 'cowl_badge_back', c, T(1081, 345, 0), (1, 0, 0), (0, 1, 0), lambda p, n: abs(p[0]) < .095 and n[2] > .8 and T.y(384) < p[1] < T.y(262))


# ---- gearcase ------------------------------------------------------------------------------------------------

def gearcase():
    g = leg(le=T.curve((632, 899), (630, 925), (624, 946), (612, 966), (597, 986), (580, 1003), (567, 1016), (590, 1032), (630, 1043), (662, 1050), (725, 1103), (790, 1160)),
            te=T.curve((866, 899), (858, 912), (849, 937), (838, 975), (836, 1015), (838, 1065), (854, 1112), (872, 1160)),
            thick=[(T.y(899), .058), (T.y(912), .051), (T.y(945), .047), (T.y(990), .044), (T.y(1040), .022), (T.y(1062), .013), (T.y(1110), .009), (T.y(1160), .006)],
            bullet=[(T.z(px), r * T.s) for px, r in ((566, 0), (571, 6.5), (580, 12), (592, 18), (612, 24), (635, 29), (662, 34.5), (700, 38.5), (745, 41), (800, 42), (843, 42))],
            axis_y=T.y(1015), tail=T.z(843), bottom=T.y(1160), cols=10, mat=SILVER,
            rows=[T.y(p) for p in (899, 906, 922, 944, 963)] + [T.y(1015) + .0714 * math.sin(math.radians(a)) for a in (80, 56, 34, 12, -10, -32, -54, -76)] + [T.y(p) for p in (1062, 1108, 1160)]).geo()
    g.add(plan([(.0, T.z(629)), (.045, T.z(633)), (.082, T.z(662)), (.115, T.z(715)), (.135, T.z(785)), (.137, T.z(860)), (.122, T.z(930)), (.094, T.z(987), .006), (0, T.z(987))], T.y(879), .032, SILVER, .006, bseg=1))
    g.add(plan([(0, T.z(634)), (.05, T.z(638)), (.095, T.z(675)), (.118, T.z(740)), (.118, T.z(850)), (.09, T.z(938)), (0, T.z(938))], T.y(861), .034, SILVER, 0, back=False))
    g.add(plan([(0, T.z(607)), (.07, T.z(612)), (.125, T.z(655)), (.150, T.z(735)), (.147, T.z(850)), (.105, T.z(951)), (0, T.z(951))], T.y(857), .006, SILVER, 0))
    g.add(plan([(0, T.z(655)), (.06, T.z(660)), (.108, T.z(700)), (.124, T.z(775)), (.108, T.z(860)), (.05, T.z(938)), (0, T.z(938))], T.y(841), .026, SILVER, 0, back=False))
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
    """The bent silver arm from the tilt tube to the upper engine mount."""
    return both(side([(T.z(px), T.y(py), .006) for px, py in ((549, 521), (622, 528), (640, 540), (691, 598), (692, 613), (675, 633), (661, 625), (642, 590), (626, 565), (600, 562), (549, 557))],
                     .190, .024, SILVER, .003, holes=[hole(*T(662, 604), .007, 6)], seg=1, bseg=1))


def rack(P, lo, hi):
    """Transom plate along the raked transom, from lo to hi in (z, y)."""
    lo, hi = np.array([0, lo[1], lo[0]]), np.array([0, hi[1], hi[0]])
    v = (hi - lo) / np.linalg.norm(hi - lo)
    return rbox(P, np.linalg.norm(hi - lo), .018, SILVER, .006, bseg=1).moved(frame((lo + hi) / 2, np.cross((1, 0, 0), v), v))


def main():
    a = args()
    hz.scene.reset()
    u = Unit('merc-400r', hp=400, rpm_max=6600, ratio=1.6, length=2.0, mass=315, order='trim>steer')
    tilt, mount = T(567, 539, 0), u.mount
    trim = u.pivot('trim', mount, tilt)
    steer = u.pivot('steer', trim, T(612, 640, 0))
    axis = np.array(T(905, 1015, 0))
    w = wheel()

    # engine
    art()
    c = cowl()
    case = gearcase()
    engine = Geo().add(c).add(case)
    for px, py, r in ((617, 483, .029), (678, 488, .029)):                        # service ports, port side
        p, n = land(c, T(px, py, -1), (1, 0, 0))
        engine.add(lathe([(r, -.002), (r, .006), (r * .70, .006), (r * .66, .002), (0, .002)], BLACK, 14).moved(frame(p, n)))
    engine.add(both(side([(T.z(px), T.y(py), .005) for px, py in ((688, 782), (678, 786), (668, 828), (640, 835), (572, 841), (572, 857), (650, 853), (680, 845), (694, 836))], .098, .020, SILVER, .003, seg=1, bseg=1)))
    engine.add(rbox(.176, .024, .040, SILVER, .004, bseg=1, seg=1).moved(move(0, T.y(849), T.z(596))))
    strap = [(.090, T.z(905)), (.100, T.z(935)), (.078, T.z(985)), (.045, T.z(1035)), (.030, T.z(1088), .008), (0, T.z(1088))]
    inner = [(0, T.z(1030)), (.030, T.z(1012)), (.062, T.z(965)), (.080, T.z(925))]
    ring = [(x, z, .003) for x, z, *_ in strap[:-1]] + [(-x, z, .003) for x, z, *_ in strap[-2::-1]] + [(-x, z) for x, z in inner[::-1]] + inner[1:]
    engine.add(plan(ring, T.y(592), .026, BLACK, .003))
    eye = np.array(T(1096, 598, 0))
    engine.add(lathe([(.013, -.026), (.020, -.026, .002), (.020, .026, .002), (.013, .026), (0, .026)], SILVER, 12).moved(move(*eye) @ rot('x', 90)))
    u.mesh(steer, 'engine', engine)
    u.pivot('tie_eye', steer, eye)
    u.pivot('exhaust_1', steer, T(985, 770, 0))
    u.pivot('exhaust_2', steer, axis + (0, 0, .055))

    # swivel: arms, steering tube, steering cylinder
    s = arm()
    top, foot = T(612, 556, 0), T(612, 800, 0)
    s.add(lathe([(.040, 0), (.048, .012), (.038, .040), (.038, .36), (.050, .385), (.050, top[1] - foot[1])], SILVER, 12).moved(move(*foot) @ rot('x', -90)))
    s.add(rbox(.33, .055, .05, SILVER, .010, bseg=1, seg=1).moved(move(0, T.y(560), T.z(585))))
    cyl = np.array(T(543, 588, 0))
    s.add(lathe([(0, -.182), (.036, -.182), (.036, -.128), (.030, -.128), (.030, .128), (.036, .128), (.036, .182), (0, .182)], BLACK, 12).moved(move(*cyl) @ rot('y', 90)))
    s.add(both(rbox(.03, .06, .06, SILVER, .006, bseg=1, seg=1).moved(move(.165, T.y(565), T.z(545)))))
    u.mesh(trim, 'swivel', s)

    # clamp bracket on the transom, tilt tube, rigging
    m = Geo()
    m.add(both(side([(T.z(px), T.y(py)) for px, py in ((548, 527), (584, 527), (588, 600), (574, 690), (572, 822), (541, 822), (548, 690))], .160, .020, SILVER, .003, bseg=1)))
    m.add(rack(.34, T(543, 818), T(563, 622)))
    m.add(rbox(.24, .085, .13, BLACK, .008, bseg=1, seg=1).moved(move(0, T.y(800), T.z(560))))
    m.add(bar(np.array(tilt) + (-.215, 0, 0), np.array(tilt) + (.215, 0, 0), .0165, SILVER, 10)).add(both(lathe([(.027, 0), (.027, .016), (0, .018)], SILVER, 6, smooth=10).moved(move(.200, tilt[1], tilt[2]) @ rot('y', 90))))
    deck = .100                                                                   # deck of the sponson above the item
    pipe = [(-.144, deck - .02, -.55), (-.144, deck + .12, -.55), (-.13, deck + .26, -.545), (-.075, deck + .355, -.50), (.0, deck + .390, -.405), (.062, deck + .388, -.31), (.086, deck + .383, -.21), (.088, deck + .380, -.08)]
    m.add(hose(pipe, .035, 'rubber_ribbed', step=.062, seg=12))
    m.add(lathe([(.078, 0), (.078, .006), (.046, .008), (.040, .022), (.034, .022)], BLACK, 16).moved(move(-.144, deck, -.55) @ rot('x', -90)))
    for i, x in enumerate((-.085, .075)):
        end = cyl + (x, .012, -.030)
        m.add(hose([(-.21 + .02 * i, deck - .01, -.52), (-.21 + .03 * i, deck + .07, -.50), (-.12 + .1 * i, deck + .13 + .03 * i, -.36), tuple(end + (0, .012, -.10)), tuple(end + (0, 0, -.03))], .0075, 'rubber_ribbed', step=.09, seg=5))
        m.add(fitting(end, (0, .1, -1), .0085, .04, SILVER))
    u.mesh(mount, 'bracket', m)
    u.ram(1, mount, T(628, 806, 0), trim, T(663, 604, 0), .030, .013, cover=.72, spread=.060)

    # propeller
    for name, wh in (('prop', w), ('prop_P', Wheel(**{**w.__dict__, 'hand': -1}))):
        p = u.pivot(name, steer, axis, blades=w.blades, diameter=round(2 * w.R, 4), hand=wh.hand)
        u.mesh(p, 'wheel' + name[4:], propeller(wh, nut(.017, .030, .022, 'alloy_polished')).moved(move(*axis)))
        b = u.pivot(name.replace('prop', 'prop_blur'), steer, axis)
        u.mesh(b, 'disc' + name[4:], blur(wh, 32).moved(move(*axis)), lods=None)
    u.pivot('outlet', steer, axis)
    print('TRIS', u.root.table(), u.root.tris())

    if not a.no_shots:
        u.gallery({'side': ((-5.2, .30, .27), (0, .28, .27), 23), 'rear34': ((2.0, 1.75, 2.5), (0, .42, .28), 32), 'front34': ((-1.9, 1.15, -2.1), (0, .38, .18), 33),
                   'rear': ((0, 1.6, 3.6), (0, .30, .3), 28), 'low': ((-1.4, -.25, 1.9), (0, -.18, .3), 30), 'press': ((1.75, .55, -2.6), (0, .30, .25), 34)}, a, zebra=('side',))
    if not a.shots:
        u.build()


main()
