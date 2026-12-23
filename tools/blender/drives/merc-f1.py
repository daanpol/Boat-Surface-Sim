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
from kf.drives.unit import Unit, args, offset, tint
from kf.helm.draw import Canvas
from kf.helm.geo import Geo, frame, lathe, move, patch, rbox, rot, sheet, rect, tube, unit

T = Trace(.00545, 243.8, 399.6, bow='right')
G = Trace(.0037, 223.05, 311.2, bow='right')
PLACE = np.array([0, .332, 2.6])
PAINT = livery.paint('paint_metallic_f1', '#b6bbbf', .20, .35)
SILVER = 'paint_satin_silver'
BLACK, RED, STEEL, YELLOW = tint(SILVER, 'black', '#121315', .42), tint(SILVER, 'red', '#b3121c', .3), tint(SILVER, 'steel', '#8f9599', .3), tint(SILVER, 'yellow', '#a98419', .5)
CLOTH = 'fabric_duct'
AXIS = np.array(G(100, 410, 0))

# Rows from the lower edge to the middle of the top; columns from the bow round starboard to the stern:
# (pixel column, pixel row, half width). Rows 3 to 7 are the scoop: lip, ledge, corner, wall, arch.
ROWS = [
    [(274.5, 341, 0), (274.5, 341, .172), (271.5, 341, .190), (245, 344.7, .214), (220, 348, .224), (195, 351.2, .226), (172, 354.2, .222), (155, 356.4, .206), (147, 357.5, .165), (144.5, 357.8, 0)],
    [(274.8, 322, 0), (274.8, 322, .174), (271.8, 322, .193), (245, 325, .218), (220, 327, .228), (195, 329, .230), (172, 330, .226), (154, 331, .208), (145.5, 332, .166), (143.5, 332, 0)],
    [(275, 302, 0), (275, 302, .171), (272, 302, .190), (245, 302, .215), (220, 302, .226), (195, 302, .228), (172, 302, .224), (154, 302, .205), (145.5, 302, .163), (144, 302, 0)],
    [(275, 293, 0), (275, 293, .162), (272, 291, .180), (245, 284, .206), (220, 282.5, .218), (195, 282, .221), (172, 282, .217), (156, 283, .197), (147.5, 285, .156), (146, 286, 0)],
    [(275, 292, 0), (275, 292, .160), (272, 289.7, .177), (245, 282.3, .202), (220, 280.3, .210), (195, 279.8, .209), (172, 279.8, .205), (156, 281.4, .192), (148, 283, .153), (146.5, 284, 0)],
    [(274.8, 290.8, 0), (274.8, 290.8, .157), (271.8, 288.4, .174), (245, 280.8, .196), (220, 278.8, .186), (195, 278.2, .172), (172, 278.2, .168), (157, 279.8, .186), (148.3, 281, .151), (146.8, 282, 0)],
    [(274.6, 289.6, 0), (274.6, 289.6, .154), (271.6, 287.2, .170), (245, 279, .191), (220, 273.5, .176), (195, 271.5, .167), (171.5, 273.5, .167), (157.5, 276.5, .180), (149, 279, .147), (147.3, 280, 0)],
    [(274.4, 288.4, 0), (274.4, 288.4, .150), (271.4, 286, .164), (245, 277, .187), (220, 268.5, .182), (195, 265, .175), (171, 268.5, .181), (158, 273, .172), (150, 276, .140), (148.3, 277.5, 0)],
    [(273.5, 286.6, 0), (273.5, 286.6, .126), (270.6, 284, .138), (245, 271, .150), (220, 261.5, .135), (195, 259, .130), (171, 262, .135), (160, 266, .138), (154, 269, .115), (152, 271, 0)],
    [(272.5, 285, 0), (272.5, 285, .062), (269.6, 282, .066), (245, 267, .070), (220, 257.8, .065), (195, 256.7, .062), (171, 260.4, .064), (161, 263.3, .066), (157, 265.3, .056), (155.5, 266.5, 0)],
    [(272.5, 284.4, 0), (272.5, 284.4, 0), (269.6, 281.4, 0), (245, 266.3, 0), (220, 257, 0), (195, 256, 0), (171, 259.7, 0), (161.5, 262.5, 0), (158, 264.2, 0), (157, 264.8, 0)],
]


def cowl():
    s = body([[T(*q) for q in row] for row in ROWS], us=[1, 1, 3, 2, 2, 3, 2, 3, 2], vs=[1, 1, 2, 1, 1, 1, 2, 2, 2, 1],
             hard_u={1: .003, 2: .003}, hard_v={7: [(4, 6, 0)]}, mat=PAINT)
    g = s.geo(steps=1)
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
    p, n = land(c, T(px, py, 1), (-1, 0, 0))
    x = p[0] + .008
    y0, z = T.y(low), p[2]
    g = bar((x + .004, p[1], z - .021), (x + .004, p[1], z + .021), .0095, BLACK, 8)
    return g.add(rbox(.022, p[1] - y0, .011, BLACK, .003, bseg=1, seg=1).moved(frame((x - .002, (p[1] + y0) / 2, z), (1, 0, 0), (0, 1, 0)))).add(
        bar((x - .004, y0 + .006, z - .017), (x - .004, y0 + .006, z + .017), .008, BLACK, 8))


def housing():
    """Exhaust housing between tray and gearcase, with its flange, bolts, snout and tell-tale."""
    rows = []
    for py, f, r, w in ((418, 235, 182, .060), (405, 233, 161, .074), (391, 214, 156, .080), (375, 213, 160, .088), (359, 217, 158, .104)):
        rows.append([T(f, py, 0), T(f, py, .55 * w), T(f - 5, py, w * .9), T((f + r) / 2, py, w), T(r + 8, py, .94 * w), T(r, py, .5 * w), T(r, py, 0)])
    s = body(rows, us=[1, 1, 2, 2, 2, 1], vs=[1, 2, 2, 1], hard_u={}, mat=BLACK)
    g = s.geo()
    g.add(plan([(0, T.z(218)), (.075, T.z(217)), (.104, T.z(208)), (.106, T.z(172)), (.080, T.z(158)), (0, T.z(156))], T.y(372), .012, BLACK, .002, bseg=1))
    for px in (162, 171, 180, 189, 198, 207):
        for y, h in ((T.y(372), 1), (T.y(362), 1)):
            x = .096 if 165 < px < 204 else .088
            g.add(both(lathe([(.0062, 0), (.0062, .006), (0, .006)], STEEL, 6, smooth=10).moved(move(x, y - (.003 if h > 0 else 0), T.z(px)) @ rot('x', -90))))
    snout = [np.array(T(170, 398, 0)), np.array(T(155, 400, 0)), np.array(T(147, 404, 0))]
    g.add(tube(snout, .043, BLACK, 12, caps=None))
    g.add(tube([snout[-1], snout[-2]], .036, 'rubber', 12, caps=None))
    tell = T(160, 385, .03)
    return g.add(bar(tell, np.array(tell) + (0, -.004, .045), .006, STEEL, 8))


def arms():
    """Red steering bars: a V from the back of the housing to the cable blocks beside the hull."""
    g = Geo()
    a, b = np.array(T(160, 369.5, .030)), np.array([.405, T.y(369.5), T.z(235)])
    d = unit(b - a)
    long = np.linalg.norm(b - a)
    M = frame((a + b) / 2, (0, 1, 0), np.cross((0, 1, 0), d))
    g.add(sheet(rect(long + .03, .034, .010, 2), RED, .012, .002, 1, back=True).moved(M))
    g.add(rbox(.040, .036, .052, BLACK, .004, bseg=1, seg=1).moved(move(b[0], b[1], b[2] - .035)))
    for dy in (-1, 1):
        g.add(lathe([(.007, 0), (.007, .020), (0, .020)], STEEL, 6, smooth=10).moved(frame(b + (0, dy * .010, 0), (0, dy, 0), (0, 0, 1))))
    g.add(lathe([(.012, -.008), (.024, -.008), (.018, 0), (.024, .008), (.012, .008)], STEEL, 14).moved(frame(b + (0, 0, -.052), (0, 1, 0), (0, 0, 1))))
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
    a = np.linspace(0, 2 * math.pi, 27)[:-1]
    rng = np.random.default_rng(5)
    rings = 15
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

ORANGE, NAVY = '#f59a1b', '#1b2146'
SIDE, STERN = (208, 306), 306


def side_art():
    """Same drawing on both sides: the lettering always reads from left to right."""
    c = Canvas(780, 560, '#b6bbbf', ppm=1.3)
    livery.word(c, 'ANDERSSON', 5, 34, 50, '#fbfbf8', [(ORANGE, 9), ('#17171a', 2.4)], font='C:/Windows/Fonts/ariblk.ttf', skew=.38, turn=2.5, sx=.80, track=-.02)
    livery.word(c, 'Racing', 8, -52, 56, ORANGE, [(ORANGE, 2.6)], font='C:/Windows/Fonts/BRUSHSCI.TTF', skew=.10, turn=9, sx=1.02)
    swash = np.array([(-232, -118), (-215, -106), (-120, -92), (40, -68), (160, -46), (250, -31), (160, -52), (40, -78), (-120, -106), (-205, -122), (-228, -128)], float)
    c.shape([swash], ORANGE)
    return c


def stern_art():
    c = Canvas(420, 560, '#b6bbbf', ppm=1.3)
    y0 = T.y(STERN)

    def at(y):
        return (y - y0) * 1000
    c.rect(0, at(.44), 372, 330, '#a9aeb2')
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
    c.shape(k([(-108, 34), (-152, 38), (-100, -30)]), '#f6f6f3').shape(k([(34, -20), (22, -38), (44, -22)]), '#f6f6f3')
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
    from kf.helm.geo import outline
    hs = [outline([(z, y, .008) for z, y in h[::-1]], 0, 2) for h in holes]
    g = both(side([(z, y, .010) for z, y in ring], .112, .014, BLACK, .002, holes=hs, seg=2, bseg=1))
    g.add(rbox(.30, .29, .016, BLACK, .008, bseg=1, seg=2).moved(move(0, .015, -.034)))
    for x in (-.075, .075):
        g.add(bar((x, -.115, -.006), (x, .150, -.006), .011, STEEL, 10))
        for y in (-.09, .12):
            g.add(rbox(.040, .034, .030, BLACK, .003, bseg=1, seg=1).moved(move(x, y, -.018)))
    for x in (-.120, .120):
        for y in (-.100, .120):
            g.add(lathe([(.0085, 0), (.0085, .008), (0, .008)], STEEL, 6, smooth=10).moved(move(x, y, -.018)))
    return g


def main():
    a = args()
    hz.scene.reset()
    u = Unit('merc-f1', hp=400, rpm_max=10500, ratio=1.87, length=1.35, mass=120, order='trim>steer', place=list(PLACE), outlet_offset=offset(PLACE + AXIS, (0, .037, 2.914)))
    lift = u.pivot('lift', u.mount, (0, 0, 0), travel=.10)
    trim = u.pivot('trim', lift, (0, .155, .040))
    steer = u.pivot('steer', trim, (0, 0, .081))
    art()
    c = cowl()
    e = Geo().add(c).add(tray()).add(housing()).add(arms()).add(gearcase())
    e.add(both(latch(c, 229, 343.5, 364))).add(both(latch(c, 158, 343.5, 377)))
    e.add(both(tube([T(222, 372, .070), T(219, 384, .082), T(214, 398, .080), T(211, 408, .068)], .0045, YELLOW, 6, caps=None)))
    u.mesh(steer, 'engine', e)
    u.mesh(steer, 'bellows', bellows())
    print('PARTS', dict(cowl=c.tris(), tray=tray().tris(), housing=housing().tris(), arms=arms().tris(), case=gearcase().tris(), bellows=bellows().tris(), bracket=bracket().tris()))

    s = Geo()
    s.add(lathe([(.030, -.030), (.036, -.026), (.036, .010), (.029, .014), (.029, .130), (.036, .134), (.036, .176), (0, .178)], BLACK, 14).moved(move(0, 0, .081) @ rot('x', -90)))
    s.add(bar((-.104, .155, .040), (.104, .155, .040), .014, STEEL, 10)).add(rbox(.12, .034, .050, BLACK, .004, bseg=1, seg=1).moved(move(0, .155, .036)))
    s.add(both(bar((.035, -.100, .000), (.035, .045, .062), .016, BLACK, 10))).add(both(bar((.035, .030, .056), (.035, .100, .074), .008, 'chrome', 8)))
    u.mesh(trim, 'swivel', s)
    u.mesh(u.mount, 'bracket', bracket())
    for i, x in ((2, -1), (3, 1)):                                                    # steering cables to the hull
        end, hull = np.array([x * .405, T.y(369.5), T.z(235) - .052]), np.array([x * .50, .075, -.52])
        A, B = u.pivot(f'ram_body_{i}', u.mount, hull, joins=f'ram_rod_{i}'), u.pivot(f'ram_rod_{i}', steer, end, joins=f'ram_body_{i}')
        from kf.drives.unit import aim
        A.M[:3, :3], B.M[:3, :3] = aim(end - hull)[:3, :3], aim(hull - end)[:3, :3]
        B.child(f'cable_{i}', lods=[.5, .3]).add(tube([(0, 0, 0), (0, np.linalg.norm(hull - end), 0)], .0032, STEEL, 5, caps=None))

    w = wheel()
    p = u.pivot('prop', steer, AXIS, blades=4, diameter=round(2 * w.R, 3), hand=1)
    u.mesh(p, 'wheel', propeller(w, nut(.013, .036, .016, 'alloy_polished')).moved(move(*AXIS)))
    u.mesh(u.pivot('prop_blur', steer, AXIS), 'disc', blur(w, 32).moved(move(*AXIS)), lods=None)
    u.pivot('outlet', steer, AXIS)
    u.pivot('exhaust_1', steer, T(146, 404, 0))
    print('TRIS', u.root.table(), u.root.tris())
    if not a.no_shots:
        u.gallery({'side': ((4.6, .45, .10), (0, .20, .10), 19), 'rear34': ((1.55, .95, 2.75), (0, .22, .15), 26), 'front34': ((-1.7, .95, -1.7), (0, .22, .15), 27), 'low': ((1.0, -.05, 1.7), (0, -.10, .22), 28), 'rear': ((0, .6, 3.2), (0, .22, .2), 22)}, a, floor=-.62, zebra=('rear34',))
    if not a.shots:
        u.build()


main()
