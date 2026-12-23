"""Helm of the MTI 340X (boat `cat`): assets/fleet/cat-helm.glb.

    node tools/blender/run.mjs tools/blender/fleet/cat/helm.py [-- --draft]

Hull axes: x starboard, y up from the keel, z aft. All numbers of the dash are edge curves measured in six cockpit
photos with calibrated cameras (cameras.json, 2 to 4 px of 2000): the middle of the display lies at (0, 1.190, 0.375),
the wheel at (-0.412, 1.177, 0.775). The coaming comes from shape.py, which the exterior uses too. The starboard half
is modelled and mirrored; what differs (wheel, glove box handle, duct) is added per side.
"""
import json
import math
import sys
from pathlib import Path

import numpy as np

import hz
from kf import helm as H
from kf.helm import controls, displays, wheels
from kf.helm.geo import at, circle, move, near, outline, patch, rect, resample, rot, sheet, spline, stitches, sweep, tube, unit

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
import shape  # noqa: E402

STATION = json.loads((HERE / 'station.json').read_text(encoding='utf8'))
SOLE = STATION['sole']
SKIN, WHITE, CARBON, GREY = 'leather_twill_charcoal', 'leather_vinyl_white', 'carbon', 'gelcoat_grey'
EVA, GROOVE = 'rubber_eva_black', 'rubber_eva_grey'
CREST = np.array([np.ravel(shape.crest(s)) for s in np.linspace(0, .56, 90)])          # inner upper edge of the coaming
V = np.array
LESS = .55                                                   # detail of small parts farther than an arm's length


def small(build):
    """A part that sits far from the eye, with fewer segments in both sets."""
    with H.detail(LESS if near() else .22):
        return build()


def foam(form, thick, surf, step=None):
    """Foam pad: a chamfered edge in the near set, only its face in the far set."""
    return sheet(form, EVA, thick, .0018, 1, surf=surf, step=step) if near() else sheet(form, EVA, 0., 0., surf=surf)


def both(g):
    """A starboard part and its mirror image."""
    return H.Geo(g.chunks + g.mirrored().chunks)


def curve(rows, n=None, step=None):
    return spline(V(rows, float), n, step)


def fair(xs, ys, k=4):
    """Smooth function through measured values."""
    c = np.polyfit(xs, ys, k)
    return lambda x: np.polyval(c, x)


def skin(sections, n, k, mat=SKIN, flip=False):
    """Upholstery through sections of control points: n points along each section, k sections after fairing."""
    s = np.stack([spline(V(q, float), H.segs(n, 6)) for q in sections])
    k = max(H.segs(k), 4)
    return patch(np.stack([spline(s[:, j], k) for j in range(s.shape[1])], 1), mat, flip=flip)


# ---- coaming -----------------------------------------------------------------------------------------------------

_front = CREST[CREST[:, 2] < 1.38]
_aft = CREST[CREST[:, 2] > .05]


def crest_ahead(x):
    """Coaming edge in front of a dash point: (height, z) at |x|."""
    return np.interp(abs(x), _front[:, 0], _front[:, 1]), np.interp(abs(x), _front[:, 0], _front[:, 2])


def crest_beside(z):
    """Coaming edge beside a point: (x, height) at z."""
    return np.interp(z, _aft[:, 2], _aft[:, 0]), np.interp(z, _aft[:, 2], _aft[:, 1])


# ---- wings -------------------------------------------------------------------------------------------------------

_z = fair([.28, .31, .45, .60, .75, .87, .97], [.5135, .5198, .5480, .5745, .5905, .6010, .6065])
_s = fair([.28, .31, .45, .60, .75, .87, .97], [.410, .412, .440, .455, .430, .410, .400])
WING = H.Surf(lambda x, y: np.stack([x, y, _z(x) - _s(x) * (y - 1.2)], 1))
VENTS = ((.779, 1.213), (.726, 1.117))
EDGE = .328                                                  # where the face of the wing rolls into its inner side


def wing_at(x, y, out=0.):
    return WING.f(V([x]), V([y]))[0] + V([0, 0, out])


def wing_face():
    """Glossy carbon panel with the two vents. It runs a little under the leather on three sides."""
    top = [(EDGE, 1.366), (.42, 1.356), (.53, 1.341), (.60, 1.331), (.646, 1.322), (.716, 1.306), (.785, 1.288), (.840, 1.272)]
    side = [(.872, 1.256, .03), (.852, 1.212), (.830, 1.165), (.795, 1.095), (.765, 1.036, .035)]
    form = outline([(EDGE, 1.036), *side[::-1], *top[::-1]], 0., 5)
    g = sheet(form, CARBON, 0., 0., holes=[circle(H.vent_hole(.090), 28, *v) for v in VENTS], surf=WING, step=.034)
    # inner side: carbon wall from the leather, a soft roll of 14 mm, then the face
    rows = []
    for y in np.linspace(1.030, 1.370, H.segs(10, 4)):
        foot = (.302 + (1.361 - y) * .0694, .385 + (1.361 - y) * .382)
        p = outline([foot, (*wing_at(.312, y)[[0, 2]], .014), tuple(wing_at(EDGE, y)[[0, 2]])], 0., 6, closed=False)[0]
        p = resample(np.concatenate([resample(p[:2], 3), p[2:]]), H.segs(12, 5))
        rows.append(np.stack([p[:, 0], np.full(len(p), y), p[:, 1]], 1))
    g.add(patch(np.stack(rows, 1), CARBON))
    for i, v in enumerate(VENTS):
        g.add(H.vent(.090, turn=11 * i) if near() else small(H.vent), WING.at(*v))
    return g


# carbon edge (x, y), stitch line, crest of the roll, body, outer line. From the seam under the hood round the outside
# and along the bottom to the console
POCKET = [
    ((.600, 1.326), (.612, 1.331, .527), (.613, 1.338, .531), (.615, 1.3445, .524), (.617, 1.344, .500)),
    ((.646, 1.315), (.650, 1.327, .551), (.652, 1.336, .556), (.655, 1.342, .548), (.657, 1.3405, .520)),
    ((.716, 1.297), (.712, 1.311, .584), (.715, 1.322, .591), (.719, 1.331, .584), (.722, 1.330, .555)),
    ((.785, 1.279), (.790, 1.296, .624), (.794, 1.308, .632), (.798, 1.316, .627), (.803, 1.315, .595)),
    ((.835, 1.262), (.838, 1.287, .658), (.845, 1.299, .669), (.853, 1.305, .667), (.862, 1.303, .640)),
    ((.858, 1.244), (.867, 1.268, .685), (.878, 1.280, .698), (.893, 1.290, .700), (.911, 1.287, .692)),
    ((.851, 1.222), (.877, 1.238, .693), (.888, 1.241, .703), (.898, 1.246, .7075), (.9065, 1.252, .705)),
    ((.839, 1.200), (.870, 1.198, .692), (.881, 1.199, .704), (.891, 1.203, .7125), (.8995, 1.208, .712)),
    ((.824, 1.170), (.851, 1.163, .694), (.862, 1.161, .707), (.876, 1.163, .719), (.890, 1.166, .722)),
    ((.806, 1.135), (.826, 1.130, .698), (.838, 1.126, .711), (.860, 1.124, .7265), (.881, 1.125, .733)),
    ((.789, 1.100), (.800, 1.094, .699), (.812, 1.088, .713), (.845, 1.080, .733), (.873, 1.080, .743)),
    ((.771, 1.068), (.770, 1.060, .697), (.779, 1.052, .712), (.830, 1.038, .738), (.865, 1.034, .751)),
    ((.745, 1.045), (.735, 1.041, .692), (.739, 1.031, .706), (.797, 1.012, .739), (.856, 1.000, .753)),
    ((.694, 1.041), (.690, 1.036, .681), (.690, 1.028, .692), (.690, 1.011, .695), (.690, .995, .681)),
    ((.600, 1.041), (.600, 1.034, .658), (.600, 1.027, .669), (.600, 1.010, .673), (.600, .994, .659)),
    ((.500, 1.041), (.500, 1.034, .642), (.500, 1.027, .653), (.500, 1.010, .657), (.500, .994, .643)),
    ((.410, 1.041), (.410, 1.034, .628), (.410, 1.027, .639), (.410, 1.010, .643), (.410, .994, .629)),
    ((.350, 1.041), (.348, 1.034, .614), (.348, 1.027, .624), (.348, 1.010, .627), (.348, .993, .612)),
    ((.322, 1.041), (.309, 1.030, .582), (.305, 1.023, .592), (.300, 1.006, .592), (.299, .990, .574)),
]


def pocket():
    """Leather frame of the wing: hollow wall behind the stitch line, fat roll below, flank up to the seam."""
    rows = []
    for (x, y), s, c, b, o in POCKET:
        a, s = wing_at(x, y, -.004), V(s)
        mid = (a + s) / 2 + unit(V([x - .60, y - 1.19, 0.])) * .006 - V([0, 0, .006])
        rows.append([a, mid, s, c, b, o])
    return skin(rows, 16, 64, flip=True)


def pocket_seam():
    line, crest = (curve([r[i] for r in POCKET], step=.006) for i in (1, 2))
    crest = resample(crest, len(line))
    n = unit(np.cross(np.gradient(line, axis=0), crest - line))
    n *= np.sign(n[:, 2:3] + .2 * n[:, 1:2])
    return stitches(line + n * .0006, n, plain=True)


def under_wing():
    """The roll turns under the dash and ends in the dark."""
    return skin([[q, q + (0, -.004, -.012), q + (0, -.004, -.09), q + (0, .004, -.22)] for q in V([r[4] for r in POCKET[12:]])], 8, 20, flip=True)


def side_seam():
    """Shadow gap where the dash module meets the side coaming."""
    p = curve([r[4] for r in POCKET[4:13]] + [(.852, .955, .752)], 26)
    return sweep(rect(.0045, .034, .001, 1), p + (.0032, 0, -.016), 'plastic_black_throat', ups=(0, 0, 1))


def wing():
    return wing_face().add(pocket()).add(pocket_seam()).add(under_wing()).add(side_seam())


# ---- hood, cheeks, pads ------------------------------------------------------------------------------------------

LIP = [(0, 1.4325, .388), (.06, 1.4315, .388), (.12, 1.428, .389), (.18, 1.4205, .391), (.25, 1.4095, .395), (.31, 1.399, .400), (.355, 1.3895, .407), (.388, 1.3820, .420)]
RIM = [(.300, 1.374, .447), (.38, 1.366, .464), (.45, 1.3585, .482), (.53, 1.3505, .502), (.600, 1.3445, .520), (.655, 1.342, .546), (.719, 1.331, .582), (.798, 1.316, .625), (.853, 1.305, .665), (.905, 1.289, .698)]


def pad_line(p, t):
    """Points of the dash top from a rim point forward to the coaming, t 0 .. 1."""
    y, z = crest_ahead(p[0])
    t = np.asarray(t, float)[:, None]
    return p + (V([p[0], y - .036, z + .010]) - p) * t + V([0, .008, 0]) * np.sin(math.pi * t)


def pads():
    """Padded top of the dash from the rim forward to the glass, starboard half, with its seams."""
    rim = curve(RIM, H.segs(36, 14))
    rows = [np.concatenate([[p + (0, -.012, .004), p + (0, -.003, .0045), p + (0, .0005, -.001)], pad_line(p, [.045, .14, .3, .5, .7, .88, 1.])]) for p in rim]
    g = patch(np.stack([spline(r, H.segs(18, 7)) for r in rows]), SKIN)
    if not near():
        return g
    e = curve(RIM, step=.006)
    for off in (.010, .019):
        g.add(stitches(e + (0, .0002, -off), (0, 1, .12), plain=True))
    a = curve(RIM, 200)
    for x0, lean in ((.470, .10), (.715, .16)):               # cross seams: valley and one row of thread
        t = np.linspace(.03, .98, 40)
        line = np.stack([pad_line(a[np.argmin(abs(a[:, 0] - x0 - lean * u))], [u])[0] for u in t])
        g.add(tube(line[::3] - (0, .0010, 0), .0022, 'plastic_black_throat', 4, caps=None))
        g.add(stitches(line + (.006, .0008, 0), (0, 1, .15), plain=True))
    return g


def hood():
    """Arched padded cover over the display: a thick lip that overhangs, flowing forward into the pad."""
    lip = curve([(-x, y, z) for x, y, z in LIP[:0:-1]] + LIP, H.segs(44, 14))
    rows = []
    for p in lip:
        u = p + (0, -.0165, -.004)
        end = V([p[0] * 1.03, 1.362 + .020 * (1 - (p[0] / .39) ** 2), .130])
        rows.append([u + (0, .001, -.10), u + (0, 0, -.05), u + (0, 0, -.010), p + (0, -.0125, .0055), p + (0, -.006, .0075), p + (0, -.001, .0035), p + (0, .0006, -.006),
                     p + (end - p) * .22 + (0, .004, 0), p + (end - p) * .5 + (0, .006, 0), p + (end - p) * .82 + (0, .004, 0), end, end + (0, -.014, -.012), end + (0, -.05, -.016)])
    s = np.stack([spline(V(r), H.segs(30, 10)) for r in rows])
    g = patch(s, SKIN)
    for k, i in ((-1, 0), (1, -1)):                           # rounded ends
        r = s[i]
        c = r.mean(0) + (k * .004, 0, 0)
        g.add(patch(np.stack([r, r * .62 + c * .38 + (k * .008, 0, 0), np.tile(c + (k * .009, 0, 0), (len(r), 1))]), SKIN, flip=k < 0))
    # leather that closes the slot between the hood and the dash top
    for k in (-1, 1):
        q = [p for p in lip if .27 < p[0] * k]
        g.add(patch(np.stack([[(p[0], 1.345, p[2] - .030), p + (0, -.010, -.030)] for p in q[::1]]), SKIN))
    if near():
        for off in (.012, .021):
            g.add(stitches(resample(lip, step=.006) + (0, .0014, -off), (0, 1, .1), plain=True))
    return g


DISPLAY = at((0, 1.190, .375), tilt=6) @ move(z=-.018)
ENGINE = at((0, .9322, .4446), tilt=32.2) @ move(z=-.012)


def cheek():
    """Leather wall between the sunk display and the carbon side of the wing."""
    rows = []
    for y in np.linspace(.985, 1.402, H.segs(12, 5)):
        a, b = V([.289, y, .357 - .105 * (y - 1.19)]), V([.3045 + (1.361 - y) * .066, y, .389 + (1.361 - y) * .378])
        rows.append([a, a + (b - a) * .08 + (.004, 0, 0), a + (b - a) * .35 + (.0045, 0, 0), a + (b - a) * .8 + (.002, 0, 0), b + (.003, 0, .002)])
    return skin(rows, 9, len(rows))


def stack():
    """Carbon plates behind the two displays, and the keys."""
    top = curve([(-.292, .165), (-.27, .198), (-.18, .212), (0, .222), (.18, .212), (.27, .198), (.292, .165)], 25)
    g = sheet(outline([(-.292, -.190), (.292, -.190), *map(tuple, top[::-1])], 0.), CARBON, .006, .001, 1).moved(DISPLAY)
    left = [(x, (y - .9322) / .846) for x, y in [(.262, 1.010), (.243, .988), (.214, .972), (.185, .953), (.161, .928), (.143, .902), (.133, .882), (.126, .866)]]
    g.add(sheet(outline([(-x, v) for x, v in left] + left[::-1], 0.), CARBON, .004, .0006, 1), ENGINE)
    for s in (-1, 1):
        g.add(small(lambda: H.key('mercury', turn=14 * s)) if near() else H.Geo(), ENGINE @ move(s * .1555, (.9742 - .9322) / .846))
    return g


# ---- console -----------------------------------------------------------------------------------------------------

# crest of the leather rail that runs from the wing down beside the display and along the console: point, surface normal
RAIL = [
    ((.312, 1.026, .592), (-.10, .20, .97)), ((.301, 1.018, .560), (-.45, .30, .84)), ((.288, 1.007, .500), (-.62, .42, .66)), ((.272, .997, .447), (-.42, .56, .72)),
    ((.250, .986, .428), (-.10, .55, .83)), ((.222, .971, .431), (0, .533, .846)), ((.193, .951, .446), (0, .533, .846)), ((.169, .927, .463), (0, .56, .83)),
    ((.152, .902, .486), (0, .64, .77)), ((.141, .882, .514), (0, .78, .62)), ((.134, .869, .550), (0, .93, .37)), ((.129, .860, .600), (0, .985, .17)),
    ((.125, .851, .660), (0, .99, .14)), ((.122, .841, .730), (0, .99, .14)), ((.118, .831, .810), (0, .99, .14)), ((.114, .822, .880), (0, .99, .12)),
    ((.112, .815, .945), (0, .995, .1)), ((.112, .812, 1.02), (0, 1, .03)), ((.112, .811, 1.12), (0, 1, 0)), ((.111, .810, 1.25), (0, 1, 0)),
    ((.108, .803, 1.345), (0, .97, .25)), ((.104, .775, 1.392), (0, .6, .8)), ((.100, .70, 1.405), (0, .1, 1.)),
]
FALL = math.atan(.147)                                       # the console drops 8.4 degrees towards the stern


def console_y(z):
    return .8255 - math.tan(FALL) * (z - .715)


TOP = at((0, console_y(.715), .715), tilt=90 - math.degrees(FALL))          # u starboard, v to the bow, w up


def on_top(x, z, turn=0.):
    """Place on the console by hull x and z."""
    return TOP @ move(x, (.715 - z) / math.cos(FALL)) @ rot('z', turn)


def rail_frames(n):
    """Crest, surface normal and the direction away from the carbon."""
    p, k = curve([r[0] for r in RAIL], n), V([r[0] for r in RAIL])
    s = H.lengths(k)
    s, q = s / s[-1], np.linspace(0, 1, n)
    m = unit(np.stack([np.interp(q, s, [r[1][i] for r in RAIL]) for i in range(3)], 1))
    t = unit(np.gradient(p, axis=0))
    m = unit(m - t * np.sum(t * m, 1, keepdims=True))
    o = np.cross(t, m)
    return p, m, o * np.sign(np.sum(o * V([1, -.6, 0]), 1, keepdims=True))


def rail():
    """Rolled leather edge with a sunk middle seam and two rows of thread, starboard side."""
    p, m, o = rail_frames(H.segs(68, 24))
    prof = [(-.0215, -.0100), (-.0190, -.0035), (-.0130, .0010), (-.0060, .0022), (-.0022, .0018), (0, .0002), (.0022, .0018), (.0065, .0018), (.0140, -.0010), (.0210, -.0085), (.0245, -.0200), (.0250, -.0340)]
    prof = prof if near() else prof[::3] + prof[-1:]
    s = np.stack([p + o * a + m * b for a, b in prof], 1)
    g = patch(s, SKIN, flip=True)
    if near():
        q, mm, oo = rail_frames(300)
        for off in (-.0055, .0055):
            g.add(stitches(q + oo * off + mm * .0022, mm, plain=True))
    # outside: the edge turns in under the dash and falls to the floor along the console
    edge = s[:, -1]
    along = np.linspace(0, 1, len(edge))
    ahead = np.interp(along, [0, .30], [.15, .56])
    rows = []
    for a, z in zip(edge, ahead):
        z = max(z, a[2]) if a[2] > .55 and a[0] < .16 else z
        x = min(a[0], .126 if z < 1.36 else .10)
        rows.append(spline(V([a, a + (0, -.012, -.004), (a + V([x, a[1] - .06, z])) / 2 + (0, -.012, 0), (x, a[1] - .075, z), (x - .003, .68, z), (x - .006, SOLE, z)]), H.segs(8, 5)))
    return g.add(patch(np.stack(rows), SKIN, flip=True))


def console_top():
    """Carbon board with toggles, stereo remote, throttles and plaque. It ends in a V."""
    half = [(.112, .545), (.108, .62), (.104, .72), (.100, .82), (.097, .905)]
    v = [(.715 - z) / math.cos(FALL) for _, z in half]
    g = sheet(outline([(-x, a) for (x, _), a in zip(half, v)] + [(0, (.715 - .950) / math.cos(FALL))] + [(x, a) for (x, _), a in zip(half[::-1], v[::-1])], 0.), CARBON, .004, .0008, 2).moved(TOP)
    # bend up to the plate of the engine display
    a, b = V([0, .8655, .4865]), V([0, console_y(.548), .548])
    row = spline(V([a + (0, .010, -.0065), a, (a + b) / 2 + (0, -.0042, -.0035), b, b + (0, -.0015, .012)]), 9)
    g.add(patch(np.stack([row + (x, 0, 0) for x in np.linspace(.124, -.124, 3)]), CARBON, flip=True))
    line = V([(x, console_y(z) + .001, z + .003) for x, z in outline([(.099, .905), (0, .9525), (-.099, .905)], .012, 5, closed=False)[0]])
    welt = outline([(-.007, -.006), (.007, -.006), (.007, .002, .004), (-.007, .002, .004)], 0., 3)
    return g.add(sweep(welt, resample(line, step=.012), SKIN, ups=(0, 1, .15)))


TOGGLES = ('PORT', 'STBD', 'NAV/ANCH', 'COURTESY', 'SERVICE', 'TRANSOM', 'BLOWERS', 'HORN')


def _legend(c):
    """White print in front of the eight toggles: names and two brackets."""
    ink, p = '#eef0f0', 25.6
    xs = [(i - 3.5) * p for i in range(8)]
    for x, t in zip(xs, TOGGLES):
        c.text(t, x, -6.2, 2.5, ink, 'bold', fit=p - 3)
    for a, b, t, w in ((0, 1, 'BILGE PUMP', 22), (2, 5, 'LIGHTS', 13)):
        x0, x1, y, m = xs[a] - 7, xs[b] + 7, .2, (xs[a] + xs[b]) / 2
        c.text(t, m, y, 2.5, ink, 'bold')
        for u, v in ((x0, m - w / 2), (m + w / 2, x1)):
            c.rect((u + v) / 2, y, v - u, .45, ink)
        for u in (x0, x1):
            c.rect(u, y, .45, 2.8, ink)


def _plaque(c):
    """Safety notice under the throttles."""
    ink, w, h = '#d9dcdc', c.w, c.h
    c.rect(0, 0, w - 1, h - 1, ink, .6, line=.55)
    for x, t in ((-w * .33, 'WARNING'), (w * .33, 'AVERTISSEMENT')):
        c.rect(x, 0, w * .26, h * .30, ink, .3)
        c.text(t, x, 0, 3.4, '#15171a', 'bold', fit=w * .23)
        c.lines(('OCCUPANTS MUST WEAR', 'LIFE JACKETS'), x, h / 2 - 5.4, 1.7, ink, lead=2., font='narrowb', fit=w * .28)
        c.lines(('SERIOUS INJURY MAY', 'RESULT AT SPEED'), x, -h / 2 + 8.4, 1.7, ink, lead=2., font='narrowb', fit=w * .28)
    rows = ('HIGH PERFORMANCE VESSEL', 'READ THE OPERATOR MANUAL', 'BEFORE USE. ATTACH THE', 'EMERGENCY STOP LANYARD', 'WHEN UNDER WAY. ALL', 'PERSONS MUST BE SEATED.')
    c.lines(rows, 0, h / 2 - 5.4, 1.9, ink, lead=3.2, font='narrowb', fit=w * .34)


def console(node):
    g = console_top()
    for i in range(8) if near() else ():
        g.add(small(lambda: H.toggle('bullet', 9 if i != 3 else -11)), on_top((i - 3.5) * .0256, .5485))
    g.add(H.printed('cat_toggles', .212, .020, _legend), on_top(0, .5335))
    for i in (0, 1):
        g.add(H.lamp(.0075, 'red'), on_top((i - 3.5) * .0256 + .006, .5215))
    g.add(H.stereo_remote(), on_top(.004, .625))
    g.add(H.printed('cat_plaque', .113, .044, _plaque), on_top(0, .9215))
    node.add(g.add(both(rail())).add(armrest()))
    controls.quadrant_mercury(node, at((0, .818, .885), tilt=82))


def armrest():
    """Padded end of the console behind the V, with two cup holders."""
    def height(x, z):
        return .8085 + .006 * (1 - (x / .1) ** 2) - .10 * np.clip(z - 1.33, 0, 1) ** 1.6 - .05 * np.clip(.99 - z, 0, 1)
    S = H.Surf(lambda x, v: np.stack([x, height(x, -v), -v], 1))
    cups = (1.11, 1.215)
    form = outline([(-.097, -1.385), (.097, -1.385), (.098, -.911), (0, -.956), (-.098, -.911)], .004, 2)
    g = sheet(form, SKIN, .01, .003, 2, holes=[circle(.0385, 32, 0, -z) for z in cups], surf=S, step=.03)
    for z in cups:
        g.add(small(lambda: H.cup_holder(.090)), S.at(0, -z))
    # the end tapers to the floor
    s = [[(x * .097, .795, 1.383), (x * .094, .755, 1.402), (x * .085, .66, 1.408), (x * .070, SOLE, 1.41 + .03 * (1 - abs(x)))] for x in np.linspace(-1, 1, 9)]
    return g.add(skin(s, 9, 13))


# ---- footwells and floor -----------------------------------------------------------------------------------------

RAMP = H.Surf(lambda x, v: np.stack([x, SOLE + .115 * np.clip((.385 + v) / .25, 0, 1.2), -v], 1))          # v = -z, foot board
FLOOR = H.Surf(lambda x, v: np.stack([x, np.full(len(x), SOLE + .0045), -v], 1))


def plan(points, r):
    """Outline on the floor from hull (x, z)."""
    return outline([(q[0], -q[1], *q[2:]) for q in points], r, 4)


def groove(form, inset, surf, lift, width=.0024):
    """Light routed line that follows an outline on the foam."""
    p, n = H.loop(form)
    q = p - n * inset
    q = q[np.linalg.norm(q - np.roll(q, 1, 0), axis=1) > 1e-6]
    return ribbon(surf(q[:, 0], q[:, 1], np.full(len(q), lift)), surf.frame(q[:, 0], q[:, 1])[3], width, True)


def ribbon(p, up, width, closed=False):
    """Flat coloured line on a surface: 2 triangles a piece."""
    t = np.roll(p, -1, 0) - np.roll(p, 1, 0) if closed else np.gradient(p, axis=0)
    o = unit(np.cross(t, up)) * width / 2
    q = np.stack([p - o, p + o], 1)
    return patch(np.concatenate([q, q[:1]]) if closed else q, GROOVE, flip=True)


def well():
    """Starboard footwell: grey gelcoat tub with foam faced hatch, sloping foot board, loudspeaker."""
    p = outline([(.105, .150), (.585, .128), (.880, .432)], .06, 5, closed=False)[0]
    wall = np.stack([np.stack([p[:, 0], np.full(len(p), y), p[:, 1] - (y - .60) * .06], 1) for y in np.linspace(SOLE, 1.02, 6)], 1)
    g = patch(wall, GREY, flip=True)
    g.add(sheet(plan([(.128, .545), (.900, .545), (.865, .42), (.585, .13), (.128, .15)], .02), GREY, 0., 0., surf=RAMP, step=.05))
    pad = plan([(.150, .392), (.806, .392), (.578, .152), (.47, .150), (.44, .175), (.150, .185)], .03)
    lifted = H.Surf(lambda x, v: RAMP(x, v, np.full(len(x), .006)))
    g.add(foam(pad, .005, lifted, .05))
    h = at((.386, .800, .140), tilt=3.4, yaw=-2.8)            # hatch in the bulkhead
    g.add(sheet(rect(.262, .250, .022), GREY, .016, .006, 3), h @ move(z=.004))
    g.add(sheet(rect(.234, .222, .014), EVA, .006, .002, 2), h @ move(z=.009))
    if near():
        g.add(groove(pad, .018, lifted, .0003))
        g.add(groove(rect(.234, .222, .014), .015, H.flat, .0002), h @ move(z=.009))
    return g if not near() else g.add(small(lambda: H.speaker(.195)), at((.758, .800, .315), yaw=-46, tilt=2))


def duct():
    """Corrugated blower hose under the starboard dash. The engine draws the rings of rubber_ribbed."""
    p = curve([(.36, .985, .30), (.47, .915, .33), (.62, .890, .36), (.76, .925, .40), (.83, .985, .44)], H.segs(30, 12))
    return tube(p, .041, 'rubber_ribbed', H.segs(18, 8), caps=None)


def phone_pocket():
    """Charging pocket for a phone in the side wall, with the radio wave mark."""
    g = H.rbox(.075, .140, .014, 'plastic_satin_black', .006, .003, 3)
    g.add(H.rbox(.066, .118, .004, 'plastic_black', .004, .0015, 2), move(0, -.008, .014))
    g.add(H.rbox(.030, .010, .007, 'alloy_anodised_black', .002, .001, 1), move(0, .058, .014))

    def waves(c):
        for s in (-1, 1):
            for r in (3.2, 5.2, 7.2):
                c.band(0, 0, r - .4, r + .4, s * 90 - 38, s * 90 + 38, '#8d9296')
        c.disc(0, 0, 1., '#8d9296')
    return g.add(H.printed('phone_waves', .020, .020, waves), move(0, -.012, .0182))


PANELS = [
    [(.142, .415), (.722, .415), (.650, .75), (.601, 1.09), (.563, 1.47), (.405, 1.50), (.300, 1.33), (.142, 1.33)],
    [(.008, 1.425), (.132, 1.425), (.142, 1.345), (.292, 1.345), (.398, 1.515), (.560, 1.487), (.366, 1.92), (.330, 2.01), (.008, 2.01)],
    [(.738, .415), (.858, .415), (.890, .60), (.930, .76), (1.00, .90), (1.035, 1.00), (.618, 1.09), (.665, .75)],
    [(.617, 1.105), (1.040, 1.015), (1.085, 1.30), (1.050, 1.75), (1.020, 2.01), (.347, 2.01), (.382, 1.92), (.579, 1.49)],
]
TRACES = [[(.655 + .034 * i, 1.24 + .03 * i), (.645 + .034 * i, 1.52 + .02 * i), (.545 + .034 * i, 1.70 + .02 * i), (.470 + .034 * i, 1.97)] for i in range(5)]


def sole():
    """Foam floor in panels with grey channels between them, stepped lines like a circuit board, and the badge."""
    rim = [(.13, .40), (.86, .40), (.93, .70), (1.02, .88), (1.10, 1.3), (1.03, 2.02)]
    g = sheet(plan(rim + [(-x, z) for x, z in rim[::-1]], .03), GROOVE, 0., 0., surf=FLOOR).moved(move(0, -.005))
    for q in PANELS:
        p = plan(q, .012)
        s = foam(p, .005, FLOOR)
        if near():
            s.add(groove(p, .016, FLOOR, .0002)).add(groove(p, .026, FLOOR, .0002, .0016))
        g.add(both(s))
    if near():
        for q in TRACES:
            line = np.stack([(x, SOLE + .0047, z) for x, z in outline(q, .02, 2, closed=False)[0]])
            g.add(both(ribbon(line, np.tile((0, 1., 0), (len(line), 1)), .0024)))
    return g.add(H.printed('cat_badge', .80, .56, _badge, ppm=2.2), move(-.01, SOLE + .0050, 1.600) @ rot('x', -90))


def _badge(c):
    """Floor badge: two banners round an oval, routed in light grey foam."""
    k, d = '#8f949a', '#1d2024'
    t = np.linspace(0, 2 * math.pi, 90, endpoint=False)
    e = np.stack([np.cos(t), np.sin(t)], 1)
    for s in (1, -1):
        a = V([(-275, 118), (-262, 215), (-165, 226), (-150, 262), (150, 262), (165, 226), (262, 215), (275, 118), (150, 128), (-150, 128)], float) * (1, s)
        c.shape([a], k)
        c.shape([a * (.968, 1) - (0, 0) + np.where(np.abs(a[:, 1:]) > 200, -7. * s, 7. * s) * (0, 1)], d)
    c.shape([e * (392, 146)], d)
    for a, b, w in ((392, 146, 7), (374, 131, 3)):
        c.shape([e * (a, b), (e * (a - w, b - w))[::-1]], k)
    c.text('WORLD CHAMPION', 0, 178, 46, k, 'impact', sx=1.16, track=.04)
    c.text('RACING TEAM', 0, -180, 52, k, 'impact', sx=1.26, track=.04)
    c.text('MTI', 10, 8, 62, k, 'serif', sx=1.5)
    c.text('MARINE TECHNOLOGY INC', 0, -58, 21, k, 'gothicb', track=.05, sx=1.1)
    w = np.stack([np.linspace(-235, 250, 60), 62 + 26 * np.sin(np.linspace(-1.2, 4.6, 60))], 1)
    c.line(w, 7, k)
    c.line(w[8:] * (1, .82), 3, k)


# ---- sides -------------------------------------------------------------------------------------------------------

# starboard: z, crest of the inner rim (x, y), stitch line above the lower roll (x, y)
SIDE = V([
    (.700, .909, 1.289, .852, 1.030), (.800, .945, 1.284, .890, 1.031), (.880, .985, 1.268, .948, 1.034), (.960, 1.018, 1.250, 1.026, 1.024), (1.04, 1.047, 1.231, 1.072, 1.013),
    (1.12, 1.071, 1.213, 1.087, 1.009), (1.195, 1.088, 1.197, 1.099, 1.001), (1.265, 1.103, 1.183, 1.111, .991), (1.335, 1.117, 1.169, 1.118, .984), (1.50, 1.130, 1.158, 1.124, .976),
    (1.70, 1.132, 1.158, 1.120, .974), (1.90, 1.122, 1.166, 1.108, .955), (2.10, 1.096, 1.178, 1.082, .905), (2.35, 1.036, 1.196, 1.024, .860), (2.60, .966, 1.216, .955, .835), (2.82, .896, 1.232, .888, .825)])
SEAM = V([(.760, .99), (.756, 1.022), (.731, 1.119), (.714, 1.202), (.701, 1.289), (.700, 1.32)])                  # front edge: z, y
POCKETS = (
    dict(stitch=[(.738, 1.252, .02), (.806, 1.253), (.87, 1.235), (1.015, 1.206), (1.157, 1.181), (1.292, 1.155), (1.52, 1.085, .03), (1.35, 1.004, .2), (1.222, .998), (1.093, 1.010), (1.005, 1.016), (.928, 1.036, .03), (.845, 1.092), (.783, 1.156), (.748, 1.205)],
         carbon=[(.792, 1.236, .012), (.843, 1.231), (.976, 1.203), (1.11, 1.174), (1.241, 1.149), (1.46, 1.080, .02), (1.33, 1.016, .15), (1.233, 1.013), (1.08, 1.027), (.97, 1.042), (.925, 1.052, .02), (.862, 1.110), (.819, 1.156), (.790, 1.200)],
         depth=[(.79, .062), (.85, .045), (.92, .028), (1.0, .017), (1.1, .013), (1.5, .009)], grip=((1.104, 1.126), -66.6)),
    dict(stitch=[(1.70, 1.095, .03), (1.90, 1.125), (2.20, 1.130), (2.50, 1.135), (2.74, 1.120, .04), (2.70, .930, .06), (2.40, .915), (2.10, .955), (1.85, 1.015)],
         carbon=[(1.76, 1.085, .02), (1.92, 1.106), (2.20, 1.110), (2.50, 1.114), (2.70, 1.100, .03), (2.67, .955, .04), (2.40, .938), (2.11, .976), (1.88, 1.028)],
         depth=[(1.7, .010), (2.0, .020), (2.6, .020)], grip=((2.13, 1.02), -46)),
)
RECESS = ([(.84, .885), (1.30, .900), (1.37, .850), (1.28, .640), (.93, .625)], [(1.66, .875), (2.00, .850), (1.97, .650), (1.72, .650)])


def side_at(z, i):
    """Column i of SIDE at stations z."""
    return spline_at(SIDE[:, 0], SIDE[:, i], z)


def spline_at(x, y, q):
    p = spline(np.stack([x, y], 1), 220)
    return np.interp(q, p[:, 0], p[:, 1])


def _inner(z, y):
    """Leather between rim and lower stitch line, seen from inside: u = z, v = y, w towards the middle of the boat."""
    a, b, c, d = (side_at(z, i) for i in (1, 2, 3, 4))
    return np.stack([a + (c - a) * np.clip((b - y) / (b - d), -.2, 1.3), y, z], 1)


INNER = H.Surf(_inner)


def seam_shift(z, y):
    """Moves the first 0.2 m of the side forward or aft, so that its edge follows the seam with the dash."""
    return (np.interp(y, SEAM[:, 1], SEAM[:, 0]) - SEAM[-1, 0]) * np.clip(1 - (z - .70) / .2, 0, 1) ** 1.5


def side():
    """Starboard coaming: padded top, stitched pockets with carbon inlays, roll, lower wall with loudspeakers."""
    z = np.linspace(.70, 2.82, H.segs(38, 13))

    def top(z):
        a, b = side_at(z, 1), side_at(z, 2)
        ox, oy = crest_beside(z)
        ox, oy = ox - .008, oy - .036
        return [(ox, oy), (ox + (a - ox) * .30, oy + (b - oy) * .22 + .006), (ox + (a - ox) * .7, oy + (b - oy) * .62 + .010), (a + .012, b + .004), (a, b), (a - .006, b - .008), (a - .003, b - .018), (a + .006, b - .036)]

    def low(z):
        c, d = side_at(z, 3), side_at(z, 4)
        return [(c + .008, d + .014), (c + .001, d + .003), (c - .004, d - .001), (c - .013, d - .009), (c - .017, d - .024), (c - .008, d - .040), (c + .010, d - .050), (c + .030, d - .066)]
    g = H.Geo()
    for line, n in ((top, 15), (low, 11)):
        rows = []
        for i in range(8):
            q = z + seam_shift(z, line(z)[i][1])
            rows.append(np.stack([*line(q)[i], q], 1))
        s = np.stack([spline(r, H.segs(n, 6)) for r in np.stack(rows, 1)])
        g.add(patch(s, SKIN))
    a, b = side_at(z, 1), side_at(z, 2)
    # leather field with the two pockets cut out
    pockets = [outline(p['stitch'], .16 if i == 0 else .3, 5) for i, p in enumerate(POCKETS)]
    q = np.linspace(.72, 2.82, H.segs(30, 14))
    rim = np.stack([q, side_at(q, 2) - .020], 1)
    foot = np.stack([q, side_at(q, 4) + .0015], 1)
    front = [(np.interp(y, SEAM[:, 1], SEAM[:, 0]), y) for y in np.linspace(1.033, 1.268, 7)]
    field = outline([*map(tuple, foot[foot[:, 0] > .80]), *map(tuple, rim[rim[:, 0] > .80][::-1]), *front[::-1]], 0., smooth=30)
    g.add(sheet(field, SKIN, 0., 0., holes=pockets, surf=INNER, step=.07))
    for p, form in zip(POCKETS, pockets):
        g.add(side_pocket(p, form))
    if near():
        line = np.stack([a, b, z], 1)[z < 1.75]
        for w in (.004, .014):
            g.add(stitches(resample(line + (w, .0045 - .02 * w, 0), step=.006), (-.1, 1, 0), plain=True))
    return g.add(side_wall())


def side_pocket(p, form):
    """Hollow behind a stitched edge with a carbon panel on its floor, and the oval handle."""
    inlay = outline(p['carbon'], .16, 5)
    d = V(p['depth'])

    def floor(z, y):
        return _inner(z, y) + np.stack([np.interp(z, d[:, 0], d[:, 1]), 0 * z, 0 * z], 1)
    F = H.Surf(floor)
    n = H.segs(84, 34)
    a, b = (resample(np.concatenate([o[0], o[0][:1]]), n) for o in (form, inlay))
    k = np.argmin(np.linalg.norm(b[:-1] - a[0], axis=1))
    b = np.concatenate([b[k:-1], b[:k + 1]])
    m = [a + (b - a) * t for t in (0, .10, .32, .75, 1.)]
    rows = [INNER.f(*m[0].T), INNER.f(*m[1].T) + (.0015, 0, 0), INNER.f(*m[2].T) * .45 + F.f(*m[2].T) * .55, F.f(*m[3].T) - (.001, 0, 0), F.f(*m[4].T)]
    s = np.stack([spline(V(r), H.segs(8, 4)) for r in np.stack(rows, 1)])
    g = patch(s, SKIN, wrap_u=False, flip=True)
    g.add(sheet(inlay, CARBON, .003, .0015, 1, surf=H.Surf(lambda z, y: floor(z, y) - (.003, 0, 0)), step=.06 if near() else .3))
    if near():
        e = resample(np.concatenate([form[0], form[0][:1]]) + np.concatenate([form[1], form[1][:1]]) * .004, step=.006)
        e = e[e[:, 0] < 1.7]                                  # nobody sees the thread of the aft pocket
        if len(e):
            g.add(stitches(INNER.f(*e.T) - (.0004, 0, 0), INNER.frame(*e.T)[3], plain=True))
    (z, y), turn = p['grip']
    return g.add(small(lambda: H.pull_handle(.200, lock=False)), F.at(z, y, .003) @ rot('z', turn))


def side_wall():
    """Lower wall under the roll, from the footwell to the bench, with two dark recesses for the loudspeakers."""
    sole = V([(.40, .872), (.60, .900), (.76, .945), (.90, 1.00), (1.1, 1.060), (1.4, 1.090), (1.75, 1.080), (2.1, 1.035), (2.5, .950), (2.82, .850)])

    def upper(z):
        """Upper edge: hidden behind the roll, in front of the seam behind the wing."""
        t = np.clip((z - .72) / .08, 0, 1)
        return (1 - t) * np.interp(z, [.40, .60, .74], [.862, .876, .872]) + t * (side_at(z, 3) + .022), (1 - t) * .985 + t * (side_at(z, 4) - .054)

    def f(z, y):
        x, h = upper(z)
        t = (h - y) / (h - SOLE)
        return np.stack([x * (1 - t) + np.interp(z, *sole.T) * t, y, z], 1)
    S = H.Surf(f)
    holes = [outline(r, .03, 4) for r in RECESS]
    q = np.linspace(.80, 2.82, 12)
    form = outline([(.40, SOLE), (2.82, SOLE), *zip(q[::-1], upper(q)[1][::-1]), (.72, .985), (.40, .985)], 0.)
    g = sheet(form, SKIN, 0., 0., holes=holes, surf=S, step=.12)
    for (p, n), (z, y) in zip(holes, ((1.005, .800), (1.835, .765))):
        c = np.r_[0:len(p), 0]
        inner = p - n * .018
        ring = np.stack([S(*x[c].T, np.full(len(c), w)) for x, w in ((p, 0.), (p - n * .003, -.004), (inner, -.075))], 1)
        g.add(patch(ring, SKIN, flip=True))
        g.add(sheet((inner, n), 'leather_vinyl_black', 0., 0., surf=H.Surf(lambda a, b: S(a, b, np.full(len(a), -.075)))))
        if near():
            with H.detail(.35):
                g.add(H.speaker(.195), S.at(z, y, -.060))
    return g.add(phone_pocket(), S.at(.510, .735))


# ---- windscreen --------------------------------------------------------------------------------------------------

# upper edge of the glass
GLASS = [(0, 1.562, .390), (.237, 1.560, .447), (.441, 1.553, .572), (.601, 1.542, .693), (.727, 1.530, .797), (.844, 1.509, .885), (.945, 1.485, .985), (1.040, 1.460, 1.110),
         (1.100, 1.441, 1.225), (1.134, 1.423, 1.336), (1.160, 1.403, 1.447), (1.196, 1.360, 1.655), (1.230, 1.313, 1.848), (1.222, 1.283, 2.100), (1.171, 1.266, 2.345)]
BRACE = V([(1.137, 1.236, .845), (1.147, 1.225, .974), (1.107, 1.427, 1.257), (1.062, 1.440, 1.143)])         # corners: foot front, foot aft, top aft, top front


def screen_lines(n):
    """Foot and upper edge of the glass from port to starboard."""
    def full(half):
        return np.concatenate([half[:0:-1] * (-1, 1, 1), half])
    foot = V([np.ravel(shape.glass_foot(s)) for s in np.linspace(0, 1, 60)])
    top = curve(full(V(GLASS)), 400)
    k = np.exp(-np.linspace(-2, 2, 61) ** 2)
    edge = np.concatenate([2 * top[:1] - top[30:0:-1], top, 2 * top[-1:] - top[-2:-32:-1]])          # smooth away the reading errors
    top = np.stack([np.convolve(edge[:, i], k / k.sum(), 'valid') for i in range(3)], 1)
    return curve(full(foot), n), resample(top, n)


def windscreen(node):
    """One wrapped tinted pane, polished upper edge, two black blade braces."""
    foot, top = screen_lines(H.segs(96, 40))
    bulge = unit(np.cross(np.gradient(foot, axis=0), top - foot))
    bulge *= np.sign(bulge[:, 1:2])
    pane = np.stack([foot + (top - foot) * t + bulge * .016 * math.sin(math.pi * t) for t in np.linspace(0, 1, H.segs(9, 5))], 1)
    node.child('glass').add(patch(pane, 'glass'))
    node.add(sweep(rect(.0085, .015, .004, 2 if near() else 1), top[:: 1 if near() else 2], 'plastic_gloss_edge'))
    c = BRACE.mean(0)
    d = BRACE[2] + BRACE[3] - BRACE[0] - BRACE[1]
    n = np.cross(BRACE[1] - BRACE[0], d)
    M = H.frame(c, n * -np.sign(n[0]), d)
    q = (BRACE - c) @ M[:3, :3]
    node.add(both(sheet(outline(q[:, :2], .012, 4), 'plastic_satin_black', .018, .005, 3, back=True).moved(M @ move(z=.006))))


# ---- seats -------------------------------------------------------------------------------------------------------

# Side profile of the real bucket, measured in photos 054 and 055: y, z, half width, bolster, half width of the centre.
# Shorter and narrower than the kit's seat, with a clear step from the shoulder wings to the head.
BUCKET = [(.445, .225, .195, .000, .100), (.450, .325, .228, .004, .108), (.405, .400, .243, .020, .116), (.290, .405, .250, .050, .118), (.120, .380, .252, .070, .108), (.015, .375, .250, .080, .096),
          (-.062, .440, .245, .088, .084), (-.105, .560, .245, .095, .078), (-.150, .720, .254, .100, .092), (-.185, .850, .260, .092, .112), (-.200, .910, .257, .080, .118),
          (-.212, .960, .234, .054, .118), (-.221, 1.005, .194, .030, .112), (-.230, 1.065, .160, .016, .105), (-.236, 1.115, .134, .006, .094), (-.238, 1.145, .108, .000, .078)]
SEATS = ((.395, .327, 1.11), (-.345, .327, 1.11), (-.80, .327, 1.56), (.80, .327, 1.56))          # origin of each bucket
BENCH = (-.795, -.265, .265, .795)


def seats(node):
    """Quilted buckets of kf.soft in the colours of this boat, and the bench of four places with its dividers."""
    from kf.core import material
    from kf.soft import seats as S
    for name, *look in ((WHITE, '#dfe0e3', .48, 0.), (SKIN, '#34373f', .5, 0.), ('paint_metallic_silver', '#8f98a4', .25, .6)):
        material(name, *look)
    S.STYLES['mti'] = BUCKET
    cache = {}

    def seat(level, recline=11):
        if (level, recline) not in cache:
            o = S.bucket(style='mti', recline=recline, center=WHITE, wing=SKIN, strip=SKIN, piping=WHITE, shell='paint_metallic_silver', base=False, detail='far' if level == 'thin' else level)
            if level == 'thin':                               # behind the driver, or seen from outside
                o.modifiers.new('fewer', 'DECIMATE').ratio = .5 if near() else .42
            cache[level, recline] = H.from_object(o)
            hz.scene.delete(o)
        return cache[level, recline]
    for place, level in zip(SEATS, ('mid', 'far', 'thin', 'thin') if near() else ('thin',) * 4):
        node.add(seat(level), move(*place))
        if near():
            node.add(lettering(seat(level)), move(*place))
    for x in BENCH:
        node.add(seat('thin', 17), move(x, .260, 2.39))
    node.add(dividers())


def lettering(seat):
    """The builder's name up the painted back of a bucket: rays from astern find the shell."""
    from mathutils.bvhtree import BVHTree
    P, F = [], []
    for c in seat.chunks:
        if c.mat.startswith('paint'):
            F += (c.F + sum(map(len, P))).tolist()
            P.append(c.P)
    tree = BVHTree.FromPolygons(np.concatenate(P).tolist(), F)

    def back(u, v):
        hit = [tree.ray_cast((-b, a, 2.), (0, 0, -1.))[0] for a, b in zip(u, v)]
        return V([h if h else (-b, a, .25) for h, a, b in zip(hit, u, v)], float)

    def paint(c):
        for ink, size, dy in (('#0b0d10', 40, 0.), ('#8f98a4', 33, 0.)):
            c.text('MARINE TECHNOLOGY', 0, dy, size, ink, 'heavy', skew=.25, fit=c.w - 20 - (40 - size) * .6)
    return H.printed('cat_shell', .56, .060, paint, surf=(H.Surf(back), .62, 0.), lift=.0012, ppm=2.6)


def dividers():
    """Three narrow armrests between the places of the bench, each with a foam pad in the shape of a drop."""
    line = curve([(.60, 1.960), (.700, 1.975), (.765, 2.03), (.775, 2.22), (.790, 2.38), (.860, 2.50), (1.00, 2.61), (1.18, 2.74), (1.26, 2.80)], H.segs(18, 8))
    form = outline([(-.048, -.10), (.048, -.10), (.045, .0, .022), (-.045, .0, .022)], 0., 3 if near() else 2)
    height = lambda v: np.interp(-v, line[:, 1], line[:, 0])
    pad = outline([(0, -2.41, .014), (.026, -2.35, .03), (.028, -2.24, .02), (0, -2.18, .008), (-.028, -2.24, .02), (-.026, -2.35, .03)], 0., 4)
    g = H.Geo()
    for x in (-.530, 0., .530):
        path = np.c_[np.full(len(line), x), line]
        t = unit(np.gradient(path, axis=0))
        g.add(sweep(form, path, SKIN, ups=np.stack([0 * t[:, 0], t[:, 2], -t[:, 1]], 1)))
        if near():
            g.add(foam(pad, .006, H.Surf(lambda u, v: np.stack([x + u, height(v) + .005, -v], 1)), .05))
    return g


# ---- assembly ----------------------------------------------------------------------------------------------------

def cockpit(name):
    n = H.Node(name)
    for part in (wing, cheek, pads, well, side):
        n.add(both(part()))
    n.add(hood()).add(stack()).add(duct()).add(sole())
    n.add(H.pull_handle(.197, thick=.017), WING.at(.518, 1.076))
    console(n)
    displays.garmin(n, DISPLAY, page='garmin_engine')
    displays.vesselview(n, ENGINE)
    windscreen(n)
    wheel = at((-.412, 1.177, .775), tilt=15.6, yaw=.9)
    wheels.wheel(n, wheel, 'mti')
    n.add(wheels.column('mti', .137, -7.3), wheel @ move(z=-wheels.depth('mti')) @ np.linalg.inv(wheels.column_end(.137, -7.3)))
    seats(n)
    return n


def make():
    hz.scene.reset()
    n = cockpit('near')
    with H.detail(.35):
        f = cockpit('far')
    for r in (n, f):
        hz.log(r.name, r.tris(), 'triangles', r.table())
    return n, f


if __name__ == '__main__':
    H.build(make(), 'assets/fleet/cat-helm.glb', ao='--draft' not in sys.argv, rays=32)
