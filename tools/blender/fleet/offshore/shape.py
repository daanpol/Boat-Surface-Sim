"""The shape of the Cigarette 42X: every line of hull, deck and engine hatch as a function. No meshes here.

exterior.py builds the skin from it, helm.py can fit glass, liner and dash to it:

    import sys, hz; sys.path.insert(0, str(hz.paths.TOOLS / 'fleet' / 'offshore')); import shape
    shape.deck(x, z)      height of the deck: foredeck, ramp up to the windscreen, strip behind the seats
    shape.edge(z)         outer edge of the cockpit side (x, y), the crease between topside of the deck and coaming
    shape.OPENING         outline of the cockpit opening in plan, starboard half from the bow to the stern (x, z)
    shape.glass_foot(s)   line where the windscreen is screwed to the ramp, s = 0 on the centreline .. 1 at the corner

Hull-local metres, starboard half (x >= 0). Source: 18 photos calibrated together (marks.json, cameras.json), among them
a sharp plan photo and three side views on a trailer of boats from the same mould. The comment behind a table names what
was marked. The bottom inside the chine is 24 degrees deadrise (maker) and lies on the pressure shell aft of z = -1.
"""
import numpy as np

from kf import fair
from kf.fair import Knot, Section, batten, fade, pchip

LENGTH, BEAM = 12.675, 2.438
# The photos give 2.355 m over the rail when tip to transom is 12.675 m. The maker says 2.438 m.
WIDE = 1.035
BOW, STERN = -6.3375, 6.3375


def _table(text):
    return np.array([[float(v) for v in r.split()] for r in text.strip().splitlines()])


def _curve(text, tolerance, scale=1.):
    r = _table(text)
    return batten(r[:, 0], r[:, 1] * scale, tolerance)


def _bend(d, r):
    """max(d, 0) with a rounded corner of half width r."""
    return np.where(d > r, d, np.where(d < -r, 0, (d + r) ** 2 / (4 * r)))


def _flat(f, a, b):
    """Curve f, but level in value outside its marks a..b."""
    return lambda z: f(np.clip(z, a, b))


# ---- rail: joint of hull and deck -----------------------------------------------------------------

# Half breadth over the rail, traced in off_plan, both sides averaged.
_rail_x = _curve('''
    -6.3375 .014
    -6.311 .029
    -6.204 .0815
    -5.991 .1793
    -5.735 .2912
    -5.479 .3952
    -5.222 .4908
    -4.964 .5806
    -4.707 .6615
    -4.451 .7312
    -4.195 .7931
    -3.939 .8487
    -3.684 .8961
    -3.345 .9495
    -3.006 .9920
    -2.668 1.0273
    -2.329 1.0552
    -1.991 1.0760
    -1.654 1.0960
    -1.316 1.1094
    -0.978 1.1221
    -0.639 1.1324
    -0.301 1.1424
    0.038 1.1491
    0.717 1.1656
    1.399 1.1733
    2.083 1.1777
    2.769 1.1755
    3.459 1.1730
    4.499 1.1670
    5.194 1.1620
    5.896 1.1540
    6.3375 1.148''', .003, WIDE)
# Height: lower edge of the white deck in off_p1 and off_p2 (they agree within 6 mm on average).
_rail_y = _curve('''
    -6.3375 1.493
    -5.75 1.505
    -5.35 1.525
    -4.80 1.557
    -4.25 1.584
    -3.65 1.607
    -3.08 1.605
    -2.52 1.626
    -1.95 1.630
    -1.40 1.622
    -0.85 1.605
    -0.30 1.593
    0.26  1.565
    0.80  1.550
    1.36  1.522
    1.90  1.500
    2.45  1.468
    3.00  1.441
    3.52  1.402
    4.07  1.379
    4.60  1.334
    5.14  1.310
    5.70  1.270
    6.3375 1.226''', .010)


def rail(z):
    return np.stack([_rail_x(z), _rail_y(z)], -1)


# ---- bottom ---------------------------------------------------------------------------------------

DEADRISE = np.tan(np.radians(24.))
# Stem and keel in off_p1 and off_p2. It sinks behind the trailer aft of -2.8 and runs out into the datum.
keel_y = _curve('''
    -6.3375 1.490
    -5.95 1.243
    -5.75 1.133
    -5.45 .982
    -5.15 .840
    -4.85 .700
    -4.56 .585
    -4.15 .447
    -3.75 .351
    -3.37 .275
    -2.78 .180
    -2.30 .119
    -1.80 .070
    -1.30 .034
    -0.80 .011
    -0.30 .001
    0.30  .000
    1.50  .000
    3.00  .000
    4.70  .000
    6.3375 .000''', .006)
# Lower edge of the topside, both side views.
_chine_y = _curve('''
    -5.90 1.225
    -5.40 1.128
    -4.75 1.006
    -4.25 .921
    -3.67 .830
    -3.10 .750
    -2.54 .684
    -1.97 .625
    -1.41 .575
    -0.85 .534
    -0.30 .501
    0.26  .472
    0.80  .464
    1.37  .462
    1.91  .461
    3.00  .478
    4.10  .490
    5.20  .491
    6.3375 .486''', .008)
# Half breadth of the chine. Amidships and at the transom from the stern photo, forward from the deadrise of the shell.
_chine_x = pchip([-5.90, -5.60, -5.30, -5.0, -4.5, -4.0, -3.5, -3.0, -2.5, -2.0, -1.5, -1.0, -.5, 0, 1, 2.2, 4, 5.2, 6.3375],
                 [.020, .078, .148, .225, .375, .535, .660, .765, .855, .930, .985, 1.025, 1.050, 1.064, 1.078, 1.080, 1.064, 1.045, 1.025])
MEET = -5.90            # forward of this the chine has run into the stem


def chine(z):
    """Outer lower corner of the topside."""
    z = np.asarray(z, float)
    q = np.maximum(z, MEET)
    x, y = _chine_x(q), _chine_y(q)
    # In front of MEET it follows the stem just above the keel line and shrinks with the bow.
    f = np.clip((z - BOW) / (MEET - BOW), 0, 1)
    k, r = keel_y(z), rail(z)
    x = np.where(z < MEET, .017 * f + .003, x)
    y = np.where(z < MEET, k + (r[..., 1] - k) * .035, y)
    return np.stack([x, np.minimum(y, r[..., 1] - 1e-3)], -1)


# Steps with side inlets: station of the edge. Behind it the bottom jumps up, most at the chine, and comes back.
STEPS = (.75, 2.40)


def step_lift(share, z):
    """How far the bottom lies above its base line. share: 0 at the keel, 1 at the chine."""
    z = np.asarray(z, float)
    out = 0.
    for s in STEPS:
        on = z >= s
        body = .026 * (1 - fade(s + .1, s + 1.5, z))
        inlet = .075 * (1 - fade(s + .03, s + .48, z)) * np.clip((share - .55) / .45, 0, 1) ** 1.5
        out = out + np.where(on, body + inlet, 0)
    return out


def _running(share, sink, flat=0.):
    """A line of the bottom at a share of the chine breadth. sink: metres under the straight deadrise line."""
    def line(z):
        c, k = chine(z), keel_y(z)
        w = c[..., 0]
        grow = np.clip(w / .5, 0, 1)                                     # strakes fade out towards the stem
        inner = c[..., 1] - .012 * grow                                  # the chine flat sits just under the topside
        y = k + (inner - k) * share - sink * grow
        return w * share, np.minimum(y + step_lift(share, z), c[..., 1] - 1e-4 + step_lift(1, z))
    return line


def _side(share, belly):
    """Topside between chine and rail, very slightly round, hollow in the flare of the bow."""
    def line(z):
        c, r = chine(z), rail(z)
        b = belly * (fade(-4.2, -1.5, z) * 1.6 - .6)
        return c[..., 0] + (r[..., 0] - c[..., 0]) * share + b * 4 * share * (1 - share), c[..., 1] + (r[..., 1] - c[..., 1]) * share
    return line


# Topside from the chine to the rail. The side inlets of the steps are cut out of it, so it never bends there.
SIDE = Section([Knot(lambda z: chine(z)), Knot(_side(.5, .016), smooth=True), Knot(lambda z: rail(z))], BOW, STERN)


def inlet_uz(z):
    """Lower edge of the topside in surface coordinates of SIDE, raised at the steps."""
    z = np.asarray(z, float)
    return np.stack([fair.locate(SIDE, chine(z)[..., 1] + step_lift(1, z), 1, z, 0, SIDE.at[-1]), z], -1)


def _chine_line(z):
    z = np.atleast_1d(np.asarray(z, float))
    q = inlet_uz(z)
    p = SIDE(q[:, 0], q[:, 1])
    return p[:, 0], p[:, 1]


# Bottom: keel, inner strake, outer strake, chine flat, chine.
BOTTOM = Section([Knot(_running(0, 0)), Knot(_running(.315, 0), round=.003), Knot(_running(.352, .030), round=.005),
                  Knot(_running(.640, 0), round=.003), Knot(_running(.680, .034), round=.005),
                  Knot(_running(.900, -.002), round=.004), Knot(_chine_line)], BOW, STERN)


# ---- deck: lines along the boat -------------------------------------------------------------------

# Outer edge of the rail top beside cockpit and engine: the crease between side and top.
_edge_x = pchip([-6.3375, -1.2, -.7, -.3, .5, 1.345, 2.15, 3.1, 3.8, 4.2, 5.7, 6.0, 6.3375],
                [0, 1.084, 1.094, 1.088, 1.079, 1.084, 1.087, 1.083, 1.064, 1.052, 1.046, 1.062, 1.088])
CREASE = -.27           # foot of the ramp
_edge_y = _curve('''
    -0.27 1.712
    0.10  1.782
    0.60  1.879
    1.12  1.976
    1.45  1.905
    1.83  1.822
    2.20  1.752
    2.55  1.694''', .012)


def _edge_height(z):
    """Straight up the ramp, over the corner of the screen, down along the cockpit, up again and down over the engines."""
    z = np.asarray(z, float)
    ramp = 1.712 + .1885 * (z - CREASE)
    y = ramp - (.1885 + .2130) * _bend(z - 1.13, .05)
    y = y + (.2130 + .1150) * _bend(z - 2.86, .22)
    y = y - (.1150 + .1150) * _bend(z - 3.70, .22)
    y = y - (.355 - .1150) * _bend(z - 5.68, .05) + .345 * _bend(z - 6.11, .045)
    return y


def _groove_x(z):
    """The groove with the cover hooks (hooks triangulated in 000, 002 and 061)."""
    r = _rail_x(z)
    fore = r - np.minimum(.046, .36 * r)
    aft = 1.108 + .010 * fade(1.5, 4., z)
    w = fade(-1.6, .9, z)
    return fore * (1 - w) + aft * w


# Height of the groove over the rail: hooks aft of z = 1, forward of that it sinks to the lip of the foredeck.
_groove_up = pchip([-6.34, -2.2, -1., -.5, 0, .5, 1.095, 1.96, 2.87, 3.80, 4.71, 5.66, 6.0, 6.34],
                   [.060, .060, .063, .072, .105, .172, .254, .227, .203, .189, .170, .158, .135, .120])


def _groove_y(z):
    return _rail_y(z) + _groove_up(z) * np.clip(_rail_x(z) / .16, .12, 1)


groove = lambda z: (_groove_x(z), _groove_y(z))

# Centreline of the foredeck: silhouettes of off_p1 and off_p2, 1 cm of crown added from the plan stripes.
_centre_y = _curve('''
    -6.3375 1.512
    -6.10 1.553
    -5.75 1.604
    -5.15 1.660
    -4.55 1.703
    -3.95 1.735
    -3.35 1.758
    -2.75 1.773
    -2.15 1.780
    -1.55 1.780
    -0.95 1.775
    -0.27 1.766
    0.60  1.752
    1.20  1.740''', .004)
RAMP = .1885


def _fore(x, z):
    """Foredeck without the ramp: a parabola from the groove to the centreline."""
    g = np.maximum(_groove_x(z), 1e-4)
    c, e = _centre_y(z), _rail_y(z) + .060 * np.clip(_rail_x(z) / .16, .12, 1)
    return c - (c - e) * np.clip(x / g, 0, 1.2) ** 2


def _crown(z):
    """Rise from the edge to the centreline: 46 mm at the screen, 20 mm behind the seats."""
    return .046 - .026 * fade(1.5, 3.4, z)


def deck(x, z):
    """Height of the deck inside the edge crease, for the foredeck, the ramp and the strip behind the seats."""
    x, z = np.broadcast_arrays(np.abs(np.asarray(x, float)), np.asarray(z, float))
    fore = _fore(x, np.minimum(z, .8)) + RAMP * _bend(z - CREASE, .035)
    aft = _edge_height(z) + _crown(z) * (1 - np.clip(x / np.maximum(_edge_x(z), .1), 0, 1.1) ** 2)
    w = fade(-.9, .35, z)
    return fore * (1 - w) + aft * w


def edge(z):
    """The crease between side and top, and on the foredeck simply a point of the deck near the groove."""
    z = np.asarray(z, float)
    g = _groove_x(z)
    fore_x = g - np.minimum(.055, .30 * g)
    w = fade(-1.5, -.15, z)
    x = fore_x * (1 - w) + _edge_x(np.maximum(z, -1.2)) * w
    return x, deck(x, z)


def _inner(share):
    def line(z):
        x = edge(z)[0] * share
        return x, deck(x, z)
    return line


def _mirror(f):
    def line(z):
        x, y = f(z)
        return -x, y
    return line


def _low(z):
    """Upper edge of the rail: the deck moulding stands 12 mm over the joint."""
    r = _rail_x(z)
    return r - np.minimum(.002, .05 * r), _rail_y(z) + .016 * np.clip(r / .1, .2, 1)


def _under(z):
    """The side below the groove ends 7 mm further out than the panel above it."""
    x, y = groove(z)
    k = np.clip(_rail_x(z) / .2, .05, 1)
    return x + .005 * k, y - .010 * k


_soft = lambda z: .10 - .086 * fade(-1.3, -.2, z)
# From the rail up over the groove and the crease to the centreline. The mirrored knots keep it level at x = 0.
DECK = Section([Knot(_low), Knot(_under, round=.004), Knot(groove, round=.004, name='groove'), Knot(edge, round=_soft, name='edge'),
                Knot(_inner(.75), smooth=True), Knot(_inner(.45), smooth=True), Knot(_inner(0), smooth=True, name='centre'),
                Knot(_mirror(_inner(.45)), smooth=True), Knot(_mirror(_inner(.75)), smooth=True), Knot(_mirror(edge), round=_soft),
                Knot(_mirror(groove))], BOW, STERN)


def deck_uz(plan):
    """Plan points (x, z) inside the edge crease to surface coordinates."""
    p = np.asarray(plan, float)
    return np.stack([fair.locate(DECK, p[:, 0], 0, p[:, 1], DECK.u_of('groove'), DECK.u_of('centre') + .02), p[:, 1]], 1)


# ---- cockpit --------------------------------------------------------------------------------------

SCREEN_X = .988         # corner of the windscreen foot
_foot = np.array([(0, 1.085), (.30, 1.088), (.60, 1.096), (.85, 1.108), (SCREEN_X, 1.120)])


def glass_foot(s):
    """Foot of the windscreen on the ramp, (x, y, z). s = 0 on the centreline, 1 at the corner."""
    s = np.asarray(s, float)
    x = np.interp(s, np.linspace(0, 1, 5), _foot[:, 0])
    z = np.interp(x, _foot[:, 0], _foot[:, 1])
    return np.stack([x, deck(x, z), z], -1)


# Opening in plan. Front under the glass, sides on the inner edge of the coaming, aft in front of the painted strip.
OPENING = np.array([(0, 1.150), (.45, 1.153), (.80, 1.163), (.960, 1.180), (1.018, 1.260), (1.040, 1.45), (1.047, 2.0), (1.045, 2.6), (1.038, 3.0),
                    (1.012, 3.3), (.985, 3.55), (.965, 3.66), (.92, 3.695), (.6, 3.70), (0, 3.70)])


# ---- engine hatch ---------------------------------------------------------------------------------

SEAM_X = .973           # gap between hatch and side deck
HATCH_FRONT, HINGE = 3.925, 6.285


def plateau(z):
    """Height of the hatch where the pad lies."""
    return 1.872 - .1733 * (z - 4.29) - .4 * _bend(z - 5.90, .02)




def _crest(z):
    """Top of the side ridge. It runs into the flat aft slope and drops at its nose in front."""
    y = 1.905 - .130 * (z - 4.05) - .012 * (z - 4.05) ** 2 - .55 * _bend(4.12 - z, .08)
    w = fade(5.45, 5.95, z)
    return y * (1 - w) + (plateau(z) + .003) * w



_lip = pchip([3.925, 4.05, 4.22, 4.60, 5.00, 5.36, 5.53, 5.78, 5.90, 5.94, 6.285], [1.778, 1.800, 1.772, 1.733, 1.706, 1.662, 1.643, 1.622, 1.600, 1.583, 1.392])
_open = pchip([3.925, 4.17, 4.23, 4.60, 5.00, 5.36, 5.53, 6.285], [.001, .001, .052, .043, .032, .020, .001, .001])     # height of the air slot
_rim_x = pchip([3.925, 4.22, 4.6, 5.09, 5.35, 5.55, 5.70, 5.78, 6.285], [.665, .624, .622, .621, .655, .730, .825, .846, .846])     # inner edge of the trough
_deep = pchip([3.925, 4.2, 4.6, 5.0, 5.4, 5.70, 5.80, 6.285], [.055, .060, .052, .040, .022, 0, 0, 0])


def _slot(x_in, x_out, share):
    """A line of the air slot under the ridge. It closes to nothing aft."""
    def line(z):
        o = _open(z)
        return x_in + (x_out - x_in) * (1 - np.clip(o / .012, 0, 1)), _lip(z) + o * share
    return line


def _trough(z):
    a, b = _rim_x(z), .880
    y = (plateau(z) + _crest(z)) / 2
    return (a + b) / 2 - .010, np.minimum(y, plateau(z)) - _deep(z)


def _top(share):
    return lambda z: (_rim_x(z) * share, plateau(z) + .008 * (1 - share ** 2))


# From the seam up the side, into the air slot, over the ridge, through the trough to the flat middle.
HATCH = Section([Knot(lambda z: (SEAM_X - .003 + 0 * z, _edge_height(z) + .001)), Knot(lambda z: (.955 + 0 * z, _lip(z)), round=.004, name='slot_low'),
                 Knot(_slot(.905, .953, .15), round=.004), Knot(_slot(.900, .951, .80), round=.004),
                 Knot(lambda z: (.934 + .012 * (1 - np.clip(_open(z) / .02, 0, 1)), _lip(z) + _open(z)), round=.005, name='slot_high'),
                 Knot(lambda z: (.905 + 0 * z, _crest(z) - .012), smooth=True), Knot(lambda z: (.872 + 0 * z, _crest(z)), smooth=True),
                 Knot(_trough, smooth=True), Knot(_top(1), round=.012, name='rim'), Knot(_top(.5), smooth=True), Knot(_top(0), smooth=True, name='centre'),
                 Knot(_mirror(_top(.5)), smooth=True), Knot(_mirror(_top(1)), round=.012), Knot(_mirror(_trough))], HATCH_FRONT, HINGE)


def hatch_uz(plan):
    """Plan points on the flat middle of the hatch to surface coordinates."""
    p = np.asarray(plan, float)
    return np.stack([fair.locate(HATCH, p[:, 0], 0, p[:, 1], HATCH.u_of('rim') + .013, HATCH.u_of('centre') + .02), p[:, 1]], 1)


def hatch_top(x, z):
    """The flat middle of the hatch as a plan surface over both sides."""
    x, z = np.broadcast_arrays(np.asarray(x, float), np.asarray(z, float))
    return np.stack([x, plateau(z) + .008 * (1 - np.clip(x / _rim_x(z), -1.2, 1.2) ** 2), z], -1)


# Outlines on the hatch in plan, starboard half, from the centreline outwards (off_plan and 064).
PAD = np.array([(0, 4.300), (.580, 4.300), (.570, 5.790), (0, 5.872)])
RECESS = np.array([(0, 6.045), (.500, 5.962), (.505, HINGE + .02)])     # stepped panel in the aft slope, open at the hinge
RECESS_DEEP = .030
WELL = 4.215            # the vents stand here, in front of it lies the headrest roll


def rim_line(z):
    """Edge of the flat middle: inner edge of the trough, and in front the top of the cheeks beside the headrest."""
    return _rim_x(z)


def well(x, z):
    """Floor in front of the vents, over both sides."""
    x, z = np.broadcast_arrays(np.asarray(x, float), np.asarray(z, float))
    return np.stack([x, 1.752 + .010 * (1 - (x / .66) ** 2), z], -1)


# ---- stern ----------------------------------------------------------------------------------------

RAKE = np.tan(np.radians(16.))          # the transom leans: its foot stands further forward (side views)


def rake(y):
    """Station of the transom at a height."""
    return STERN - (1.226 - np.asarray(y, float)) * RAKE


def raked(S):
    """The same surface with its last metre of stations drawn onto the leaning transom."""
    def at(u, z):
        u, z = np.broadcast_arrays(np.asarray(u, float), np.asarray(z, float))
        t = np.clip((z - 5.3) / (STERN - 5.3), 0, 1)
        return S(u, z - t * (STERN - rake(S(u, z)[..., 1])))
    return at


def transom_top(x):
    """Upper edge of the black transom: the joint, a little higher in the middle."""
    return 1.226 + .045 * (1 - np.clip(np.asarray(x, float) / 1.188, 0, 1) ** 2)


# Swim platform (001, 002 and 000 agree at this height within 3 cm): half outline from the hull outwards and round.
PLATFORM_Y = 1.250
PLATFORM = np.array([(0, 6.418), (1.030, 6.418), (1.078, 6.455), (1.125, 6.720), (.700, 7.060), (.610, 7.085), (0, 7.085)])
# Slots: centre lines and width. Those off the centreline are there twice.
SLOTS = [([(-.95, 6.462), (.95, 6.462)], .022), ([(.27, 6.562), (1.01, 6.562)], .024), ([(.34, 6.665), (.96, 6.665)], .024),
         ([(.35, 6.770), (.82, 6.770)], .024), ([(.27, 6.868), (.68, 6.868)], .024), ([(1.035, 6.760), (.785, 6.955)], .036),
         ([(.735, 6.985), (.640, 7.035), (.315, 7.035)], .036), ([(-.245, 7.035), (.245, 7.035)], .036)]


# ---- artwork lines --------------------------------------------------------------------------------

# Upper edge of the white line, upper and lower edge of the red stripe on the topside (off_p1, checked in 060).
_pin = _curve('''
    -5.80 1.330
    -5.27 1.216
    -4.71 1.130
    -4.15 1.062
    -3.59 1.010
    -3.03 .966
    -2.47 .926
    -1.92 .892
    -1.37 .864
    -0.82 .841
    -0.27 .822
    0.28  .809
    0.82  .796
    1.91  .772
    2.98  .756
    4.06  .744
    5.12  .733
    6.34  .720''', .003)
_red = pchip([-6.0, -5.27, -4.15, -2.47, -.82, 1.4, 4.0, 6.34], [.010, .016, .034, .058, .068, .082, .090, .093])     # width
STRIPE = lambda z: (_pin(z), _pin(z) - .028, _pin(z) - .028 - _red(z))
# Deck: outer and inner edge of the red stripes, half breadth (057, widened like the hull).
SPEAR_OUT = pchip([-5.93, -5.23, -4.61, -4.0, -3.39, -2.86, -2.33, -1.80, -1.27, -.27, 1.10, 3.7, 6.34],
                  [.002, .046, .092, .140, .184, .220, .244, .264, .280, .300, .308, .308, .308])
SPEAR_IN = pchip([-5.55, -5.06, -4.61, -4.0, -3.39, -2.86, -2.33, -1.80, -1.27, -.27, 1.10, 3.7, 6.34],
                 [.002, .034, .062, .094, .124, .152, .173, .191, .206, .226, .236, .236, .236])


if __name__ == '__main__':
    print('deck', DECK.at.round(3), 'side', SIDE.at.round(3), 'bottom', BOTTOM.at.round(3), 'hatch', HATCH.at.round(3))
