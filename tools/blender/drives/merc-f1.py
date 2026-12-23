"""Mercury 2.5 litre V6 two-stroke in F1H2O race trim, with the Andersson cowl of boat number 1 (Vietnam 2024).

    node tools/blender/run.mjs tools/blender/drives/merc-f1.py [-- --no-shots | --shots --only side,rear34]

Cowl, tray, midsection and steering bars are traced from the side view f1-023 (5.45 mm per pixel, bow to the right) and
the stern view f1-025; the scoop from the close-up f1-sharjah-3272. The race gearcase follows the side view of the
Mercury Racing 360 APX (refs/drives/f1-360apx.png, 3.7 mm per pixel). Origin: item (0, .332, 2.6) on the transom.
"""
import math

import numpy as np

import hz
from kf.drives import livery
from kf.drives.form import Trace, body, leg
from kf.drives.parts import bar, both, land, plan, side
from kf.drives.prop import Wheel, blur, nut, propeller
from kf.drives.unit import Unit, aim, args, offset, tint
from kf.helm.draw import Canvas
from kf.helm.geo import Geo, frame, lathe, move, near, outline, patch, rbox, rect, rot, segs, sheet, tube, unit

T = Trace(.00545, 243.8, 399.6, bow='right')
G = Trace(.0037, 223.05, 311.2, bow='right')
PLACE = np.array([0, .332, 2.6])
GREY = '#a9aeb3'
PAINT = livery.paint('paint_metallic_f1', GREY, .20, .25)
SILVER = 'paint_satin_silver'
BLACK, RED, STEEL, YELLOW = tint(SILVER, 'black', '#121315', .42), tint(SILVER, 'red', '#b3121c', .3), tint(SILVER, 'steel', '#8f9599', .3), tint(SILVER, 'yellow', '#a98419', .5)
CLOTH = 'fabric_duct'
AXIS = np.array(G(100, 410, 0))

# Rows from the lower edge to the middle of the top; columns from the bow round starboard to the stern:
# (pixel column, pixel row, half width). Rows 3 to 8 are the scoop: lip, ledge, corner, wall, under the arch, arch.
ROWS = [
    [(274.5, 341, 0), (274.5, 341, .172), (271.5, 341, .190), (245, 344.7, .214), (220, 348, .224), (195, 351.2, .226), (172, 354.2, .222), (155, 356.4, .206), (147, 357.5, .165), (144.5, 357.8, 0)],
    [(274.8, 322, 0), (274.8, 322, .174), (271.8, 322, .193), (245, 325, .218), (220, 327, .228), (195, 329, .230), (172, 330, .226), (154, 331, .208), (145.5, 332, .166), (143.5, 332, 0)],
    [(275, 302, 0), (275, 302, .171), (272, 302, .190), (245, 302, .215), (220, 302, .226), (195, 302, .228), (172, 302, .224), (154, 302, .205), (145.5, 302, .163), (144, 302, 0)],
    [(275, 293, 0), (275, 293, .162), (272, 291, .180), (245, 284.5, .206), (220, 283.5, .218), (195, 283, .221), (170, 283, .217), (157, 284, .198), (147.5, 285, .156), (146, 286, 0)],
    [(275, 292, 0), (275, 292, .160), (272, 289.7, .177), (244, 282.8, .201), (220, 281, .205), (195, 280.3, .200), (169, 280.3, .196), (159, 282, .199), (148, 283, .153), (146.5, 284, 0)],
    [(274.8, 290.8, 0), (274.8, 290.8, .157), (271.8, 288.4, .174), (243, 281.4, .194), (220, 279.8, .180), (195, 279.2, .163), (168, 279.2, .160), (160, 280, .194), (148.3, 281, .151), (146.8, 282, 0)],
    [(274.6, 289.6, 0), (274.6, 289.6, .154), (271.6, 287.2, .170), (242, 279.4, .189), (220, 274, .168), (195, 271.5, .153), (168, 273.5, .154), (161, 276, .184), (149, 279, .147), (147.3, 280, 0)],
    [(274.5, 289, 0), (274.5, 289, .152), (271.5, 286.6, .167), (241, 278, .186), (220, 269.6, .164), (195, 266.2, .153), (168, 269.8, .157), (160.5, 274, .177), (149.5, 277.5, .144), (147.8, 278.8, 0)],
    [(274.4, 288.4, 0), (274.4, 288.4, .150), (271.4, 286, .164), (240, 277, .185), (220, 268.2, .181), (195, 264.8, .175), (169, 268.2, .181), (160, 273, .174), (150, 276, .140), (148.3, 277.5, 0)],
    [(273.5, 286.6, 0), (273.5, 286.6, .126), (270.6, 284, .138), (245, 271, .150), (220, 261.5, .135), (195, 259, .130), (171, 262, .135), (160, 266, .138), (154, 269, .115), (152, 271, 0)],
    [(272.5, 285, 0), (272.5, 285, .062), (269.6, 282, .066), (245, 267, .070), (220, 257.8, .065), (195, 256.7, .062), (171, 260.4, .064), (161, 263.3, .066), (157, 265.3, .056), (155.5, 266.5, 0)],
    [(272.5, 284.4, 0), (272.5, 284.4, 0), (269.6, 281.4, 0), (245, 266.3, 0), (220, 257, 0), (195, 256, 0), (171, 259.7, 0), (161.5, 262.5, 0), (158, 264.2, 0), (157, 264.8, 0)],
]


def cowl():
    s = body([[T(*q) for q in row] for row in ROWS], us=[1, 1, 3, 2, 2, 3, 2, 3, 2], vs=[1, 1, 2, 1, 1, 1, 1, 1, 2, 2, 1],
             hard_u={1: .003, 2: .003}, hard_v={8: [(4, 6, 0)]}, mat=PAINT)
    g = s.geo(steps=1)
    if not near():
        return g
    p, n = land(g, T(203, 200, 0), (0, -1, 0))                                       # catch of the cowl on top
    return g.add(rbox(.030, .085, .012, STEEL, .003, bseg=1, seg=1).moved(frame(p, n, (0, 0, 1)))).add(rbox(.018, .030, .020, BLACK, .003, bseg=1, seg=1).moved(frame(p, n, (0, 0, 1))))


def tray():
    """Black pan under the cowl. It runs on forward into the hull."""
    top = [(298, 345, 0), (298, 345, .115), (292, 344, .150), (273, 341, .194), *ROWS[0][3:]]
    deep = [13, 13, 13, 13, 12, 10, 9, 8, 7, 6, 6]
    rows = []
    for f, out in ((1, -.045), (.8, -.010), (.25, .006), (-.2, .006), (-.2, -.004)):
        rows.append([T(px, py + d * f, max(0, x + out) if x else 0) for (px, py, x), d in zip(top, deep)])
    s = body(rows, us=[1, 1, 1, 2, 1, 1, 1, 1, 2, 1], vs=1, hard_v={1: .004, 3: .002, 4: 0}, mat=BLACK)
    s.cap(0)
    return s.geo(steps=1)


def latch(c, px, py, low):
    """Rubber T that pulls the cowl down on the tray."""
    p, _ = land(c, T(px, py, 1), (-1, 0, 0))
    q, _ = land(c, T(px, 340 + (273 - px) * .131, 1), (-1, 0, 0))                    # just above the lower edge
    y0, out = T.y(low), max(p[0], q[0]) + .012
    face = lambda y: frame((out, y, p[2]), (1, 0, 0), (0, 1, 0))
    g = rbox(.036, .024, .022, BLACK, .005, bseg=1, seg=1).moved(face(p[1]) @ move(0, 0, -.012))
    g.add(rbox(.021, p[1] - y0, .011, BLACK, .003, bseg=1, seg=1).moved(face((p[1] + y0) / 2) @ move(0, 0, -.006)))
    return g.add(rbox(.030, .014, .030, BLACK, .003, bseg=1, seg=1).moved(face(y0) @ move(0, 0, -.026)))


def housing():
    """Exhaust housing: a flat casting with lugs under the tray, a deep notch behind them and an outlet lip at the foot."""
    ring = [(163, 359), (163.5, 382, .010), (156, 389, .020), (149, 407, .012), (150, 418, .004), (233, 418, .004), (233, 407.5, .008), (218, 404, .010), (216, 391, .010), (211.5, 386, .006), (211.5, 359)]
    g = side([(T.z(px), T.y(py), *r) for px, py, *r in ring], .080, .160, BLACK, .012, seg=3, bseg=2)
    if not near():
        return g
    for px in (163.8, 172.3, 178.6, 188.4, 201.5, 208.2):
        z = T.z(px)
        g.add(both(rbox(.021, .052, .011, BLACK, .008, bevel=.004, bseg=1, seg=2).moved(frame((.079, T.y(378.5), z), (1, 0, 0), (0, 1, 0)))))
        for py, x in ((376, .090), (366.5, .080)):
            if py == 376 or px in (163.8, 178.6, 208.2):
                g.add(both(lathe([(.0068, 0), (.0068, .007), (0, .008)], STEEL, 5, smooth=10).moved(frame((x, T.y(py), z), (1, 0, 0), (0, 1, 0)))))
    g.add(both(side([(T.z(px), T.y(py), .006) for px, py in ((205, 389), (168, 393), (163, 408), (212, 410))], .0835, .006, BLACK, .003, seg=1, bseg=1)))
    z = T.z(148.6)
    g.add(rbox(.090, .040, .022, BLACK, .018, bevel=.004, bseg=1, seg=3).moved(move(0, T.y(410), z - .008)))
    return g.add(rbox(.074, .026, .001, 'rubber', .012, bevel=0, seg=3).moved(move(0, T.y(410), z + .0145)))


def arms():
    """Red steering bars: a V from the back of the housing to the cable blocks beside the hull."""
    g = Geo()
    a, b = np.array(T(160, 369.5, .030)), np.array([.405, T.y(369.5), T.z(235)])
    d = unit(b - a)
    long = np.linalg.norm(b - a)
    M = frame((a + b) / 2, (0, 1, 0), np.cross((0, 1, 0), d))
    g.add(sheet(rect(long + .03, .034, .010, 2), RED, .012, .002, 1, back=True).moved(M))
    g.add(rbox(.040, .036, .052, BLACK, .004, bseg=1, seg=1).moved(move(b[0], b[1], b[2] - .035)))
    if not near():
        return both(g)
    for dy in (-1, 1):
        g.add(lathe([(.007, 0), (.007, .020), (0, .020)], STEEL, 6, smooth=10).moved(frame(b + (0, dy * .010, 0), (0, dy, 0), (0, 0, 1))))
    g.add(lathe([(.012, -.008), (.024, -.008), (.018, 0), (.024, .008), (.012, .008)], STEEL, 10).moved(frame(b + (0, 0, -.052), (0, 1, 0), (0, 0, 1))))
    return both(g).add(rbox(.10, .05, .012, RED, .003, bseg=1, seg=1).moved(frame(a * (0, 1, 1) + (0, .006, .006), (0, 1, 0), (0, 0, 1))))


def gearcase():
    g = leg(le=G.curve((209.5, 353), (207.3, 363), (208.3, 375), (212.8, 387), (221.5, 396.5), (232, 402.5), (242, 407), (249.5, 410), (191, 420.5), (172, 443), (154, 465)),
            te=G.curve((129, 353), (129, 380), (128.5, 400), (126, 410), (128.5, 421), (128.5, 443), (128.5, 465)),
            thick=[(G.y(353), .0200), (G.y(380), .0180), (G.y(400), .0170), (G.y(425), .0085), (G.y(445), .0070), (G.y(465), .0050)],
            bullet=[(G.z(px), r * G.s) for px, r in ((249.5, 0), (246, 1.5), (240, 3.2), (230, 5.4), (218, 7.3), (205, 8.8), (190, 9.7), (170, 10), (140, 10), (130, 9.6), (124, 9))],
            axis_y=G.y(410), tail=G.z(124), bottom=G.y(465), cols=12, mat=SILVER,
            rows=[G.y(p) for p in (353, 363, 375, 387, 396)] + [G.y(410) + .037 * math.sin(math.radians(a)) for a in (78, 54, 32, 12, -8, -28, -50, -74)] + [G.y(p) for p in (422, 443, 465)], edge=.004).geo(steps=1)
    block = [(0, G.z(216)), (.024, G.z(215)), (.040, G.z(204)), (.045, G.z(175)), (.040, G.z(140)), (.024, G.z(129)), (0, G.z(129))]
    g.add(plan(block, G.y(339), .0485, SILVER, .003, bseg=1))
    g.add(plan([(0, G.z(219)), (.045, G.z(214)), (.078, G.z(190)), (.090, G.z(150)), (.086, G.z(110)), (.066, G.z(76), .012), (0, G.z(76))], G.y(336.5), .0065, SILVER, .002, bseg=1))
    g.add(plan([(0, T.z(232)), (.036, T.z(230)), (.062, T.z(220)), (.066, T.z(195)), (.058, T.z(181)), (0, T.z(180))], T.y(414.5), .030, SILVER, .003, bseg=1))      # height spacer
    if not near():
        return g
    for px, py in ((160, 346), (190, 346)):
        g.add(both(lathe([(.0065, 0), (.0065, .005), (0, .005)], STEEL, 6, smooth=10).moved(move(.044, G.y(py), G.z(px)) @ rot('y', 90))))
    slots = Geo()
    for i in range(4):
        slots.add(rbox(.013, .0045, .001, BLACK, 0).moved(move(.0195 - .0004 * i, G.y(366 + 4 * i), G.z(196)) @ rot('y', 90)))
    return g.add(both(slots))


def wheel(hand=1):
    return Wheel(R=.140, blades=4, pitch=.74, outline=[(.20, .34, -.20), (.34, .50, -.21), (.50, .62, -.21), (.66, .64, -.20), (.80, .53, -.18), (.90, .36, -.15), (.965, .17, -.12), (1.0, .0, -.09)], hand=hand, rake=16, root=.031,
                 thick=(.010, .0035), camber=.030, cup=.005, z=-.012, hub=[(.012, .040), (.028, .040, .003), (.032, .010), (.033, -.030), (.0335, -.086)])


def bellows():
    """Pleated cloth between cowl and hull: folds of uneven depth, slack at the sides."""
    a = np.linspace(0, 2 * math.pi, segs(26, 8) + 1)[:-1]
    rng = np.random.default_rng(5)
    rings = 15 if near() else 7
    P = []
    phase = rng.uniform(0, 6.28, (rings, 2))
    for i, s in enumerate(np.linspace(0, 1, rings)):
        z = T.z(273) - .262 * s
        cy, h, w = .474 - .040 * s, .138 + .006 * s, .170 - .012 * s
        fold = (1 if i % 2 else -1) * .5 * min(1, i / 1.5)
        k = 1 + .075 * fold * (.75 + .25 * np.sin(2 * a + phase[i, 0])) + .012 * np.sin(5 * a + phase[i, 1])
        c, d = np.cos(a), np.sin(a)
        q = 3.2                                                                       # rounded rectangle
        r = (np.abs(c) ** q + np.abs(d) ** q) ** (-1 / q)
        P.append(np.stack([w * r * c * k, cy + h * r * d * k, z + .010 * np.sin(a * 3 + phase[i, 0]) * min(1, i)], 1))
    return patch(np.array(P), CLOTH, wrap_v=True, flip=False)


# ---- graphics ------------------------------------------------------------------------------------------------

ORANGE, NAVY = '#f58a0c', '#171c42'
SIDE, STERN = (208, 306), 306


def side_art():
    """Same drawing on both sides: the lettering always reads from left to right."""
    c = Canvas(780, 560, GREY, ppm=1.3)
    livery.word(c, 'ANDERSSON', 6, 36, 55, '#fbfbf8', [(ORANGE, 9), ('#17171a', 2.4)], font='C:/Windows/Fonts/ariblk.ttf', skew=.38, turn=2.5, sx=.86, track=-.02)
    livery.word(c, 'Racing', 12, -56, 82, ORANGE, [(ORANGE, 3.6)], font='C:/Windows/Fonts/BRUSHSCI.TTF', skew=.12, turn=10, sx=1.12)
    swash = np.array([(-230, -124), (-226, -112), (-120, -92), (40, -64), (160, -42), (256, -28), (160, -54), (40, -82), (-120, -112), (-222, -131)], float)
    c.shape([swash], ORANGE)
    return c


def stern_art():
    c = Canvas(420, 560, GREY, ppm=1.3)
    y0 = T.y(STERN)

    def at(y):
        return (y - y0) * 1000
    c.rect(0, at(.44), 372, 330, '#989da2')
    t = np.radians(90 + 36 * np.arange(10))
    r = np.where(np.arange(10) % 2, 53, 137)
    c.shape([np.stack([r * np.cos(t), r * np.sin(t)], 1) + (-8, at(.612))], '#ffe21a')
    for y in (.655, .601):
        c.disc(-8, at(y), 17.5, '#050506')
    m = at(.378)
    c.rect(0, m, 372, 180, '#cf202e')
    k = lambda q: [np.array(q, float) * (1.08, 1) + (0, m)]
    c.shape(k([(-173, 48), (-42, 44), (-36, 57), (173, 50), (173, -14), (118, -70), (30, -39), (-118, -36)]), NAVY)
    c.line(np.array([(-122, -41), (30, -46), (116, -76), (173, -24)]) * (1.08, 1) + (0, m), 9, '#c3c7ca')
    c.shape(k([(-112, -48), (28, -53), (104, -80), (-112, -76)]), NAVY)
    livery.word(c, 'TEAM', -110, m + 68, 25, NAVY, font='C:/Windows/Fonts/ariblk.ttf', sx=.95, track=.04)
    livery.word(c, 'VIETNAM', 8, m + 6, 58, '#f6f6f3', font='C:/Windows/Fonts/impact.ttf', sx=1.18, skew=.05, track=.02)
    c.shape(k([(-96, 35), (-154, 37), (-132, 22), (-96, 22)]), '#f6f6f3').shape(k([(34, -20), (22, -38), (44, -22)]), '#f6f6f3')
    livery.word(c, 'BINH DINH', -48, m - 64, 17, '#f6f6f3', font='C:/Windows/Fonts/ariblk.ttf', sx=.95)
    return c


def art():
    for d in (-1, 1):
        livery.chart(PAINT, 'f1_side' + 'SP'[d < 0], side_art(), T(*SIDE, 0), (0, 0, -d), (0, 1, 0), lambda p, n, d=d: n[0] * d > .55 and p[1] < T.y(283))
    livery.chart(PAINT, 'f1_stern', stern_art(), T(143.5, STERN, 0), (1, 0, 0), (0, 1, 0), lambda p, n: n[2] > .6)


# ---- the unit ------------------------------------------------------------------------------------------------

def bracket():
    """Transom plates with the slides of the height adjustment."""
    ring = [(-.025, .150), (-.025, -.120), (.004, -.125), (.050, -.085), (.105, -.050), (.128, .000), (.112, .060), (.086, .125), (.060, .172), (.020, .185)]
    holes = [np.array([(.020, -.085), (.064, -.052), (.020, -.020)]), np.array([(.082, -.032), (.098, .008), (.070, .040), (.034, .000)]), np.array([(.018, .020), (.050, .058), (.018, .090)])]
    hs = [outline([(z, y, .008) for z, y in h[::-1]], 0, 2) for h in holes]
    g = both(side([(z, y, .010) for z, y in ring], .112, .014, BLACK, .002, holes=hs, seg=2, bseg=1))
    g.add(rbox(.30, .29, .016, BLACK, .008, bseg=1, seg=2).moved(move(0, .015, -.034)))
    if not near():
        return g
    for x in (-.075, .075):
        g.add(bar((x, -.115, -.006), (x, .150, -.006), .011, STEEL, 10))
        for y in (-.09, .12):
            g.add(rbox(.040, .034, .030, BLACK, .003, bseg=1, seg=1).moved(move(x, y, -.018)))
    for x in (-.120, .120):
        for y in (-.100, .120):
            g.add(lathe([(.0085, 0), (.0085, .008), (0, .008)], STEEL, 6, smooth=10).moved(move(x, y, -.018)))
    return g


def saddle():
    """What tilts but does not steer: steering tube, tilt pin, trim cylinders with their eyes."""
    s = Geo()
    s.add(lathe([(.030, -.030), (.036, -.026), (.036, .010), (.029, .014), (.029, .130), (.036, .134), (.036, .176), (0, .178)], BLACK, 10).moved(move(0, 0, .081) @ rot('x', -90)))
    s.add(both(bar((.035, -.100, .000), (.035, .045, .062), .016, BLACK, 10)))
    if not near():
        return s
    s.add(bar((-.104, .155, .040), (.104, .155, .040), .014, STEEL, 10)).add(rbox(.12, .034, .050, BLACK, .004, bseg=1, seg=1).moved(move(0, .155, .036)))
    s.add(both(bar((.035, .030, .056), (.035, .100, .074), .008, STEEL, 8)))
    eye = np.array(T(228, 397, .058))
    return s.add(both(lathe([(.011, -.009), (.022, -.009), (.022, .009), (.011, .009)], STEEL, 10).moved(move(*eye) @ rot('y', 90)).add(bar(eye + (0, -.004, -.020), eye + (0, -.018, -.085), .009, STEEL, 8))))


def engine(c):
    """Everything that steers. c: the fine cowl, the latches land on it."""
    g = Geo().add(cowl()).add(tray()).add(housing()).add(arms()).add(gearcase())
    if near():
        g.add(both(latch(c, 229, 343.5, 359))).add(both(latch(c, 158.6, 344.5, 366)))
        g.add(both(tube([T(222, 372, .070), T(219, 384, .082), T(214, 398, .080), T(211, 408, .068)], .0045, YELLOW, 6, caps=None)))
    return g


def main():
    a = args()
    hz.scene.reset()
    u = Unit('merc-f1', hp=400, rpm_max=10500, ratio=1.87, length=1.35, mass=120, order='trim>steer', place=list(PLACE), outlet_offset=offset(PLACE + AXIS, (0, .037, 2.914)),
             cog=[0, .34, .20], mounts={'upper': [0, .145, .13], 'lower': [0, -.055, .15], 'half_width': .07})
    lift = u.pivot('lift', u.mount, (0, 0, 0), travel=.10)
    trim = u.pivot('trim', lift, (0, .155, .040))
    steer = u.pivot('steer', trim, (0, 0, .081))
    art()
    c = cowl()
    power = u.pivot('power', steer, (0, .045, .14))
    u.mesh(power, 'engine', lambda: engine(c))
    u.mesh(power, 'bellows', bellows)
    u.mesh(trim, 'swivel', saddle)
    u.mesh(u.mount, 'bracket', bracket)
    for i, x in ((2, -1), (3, 1)):                                                    # steering cables to the hull
        end, hull = np.array([x * .405, T.y(369.5), T.z(235) - .052]), np.array([x * .50, .075, -.52])
        u.pivot(f'ram_body_{i}', u.mount, hull, aim(end - hull), joins=f'ram_rod_{i}')
        B = u.pivot(f'ram_rod_{i}', power, end, aim(hull - end), joins=f'ram_body_{i}')
        u.mesh(B, f'cable_{i}', lambda: tube([(0, 0, 0), (0, np.linalg.norm(hull - end), 0)], .0032, STEEL, 5, caps=None), M=np.eye(4))

    w = wheel()
    p = u.pivot('prop', power, AXIS, blades=4, diameter=round(2 * w.R, 3), hand=1)
    u.mesh(p, 'wheel', lambda: propeller(w, nut(.013, .036, .016, 'alloy_polished')).moved(move(*AXIS)))
    u.mesh(u.pivot('prop_blur', power, AXIS), 'disc', blur(w, 32).moved(move(*AXIS)))
    u.pivot('outlet', power, AXIS)
    u.pivot('exhaust_1', power, T(146, 410, 0))
    print('TRIS', u.count(), u.root.table())
    if not a.no_shots:
        u.gallery({'side': ((4.6, .45, .10), (0, .20, .10), 19), 'rear34': ((1.55, .95, 2.75), (0, .22, .15), 26), 'front34': ((-1.7, .95, -1.7), (0, .22, .15), 27), 'low': ((1.0, -.05, 1.7), (0, -.10, .22), 28), 'rear': ((0, .6, 3.2), (0, .22, .2), 22)}, a, floor=-.62, zebra=('rear34',))
    if not a.shots:
        u.build()


main()
