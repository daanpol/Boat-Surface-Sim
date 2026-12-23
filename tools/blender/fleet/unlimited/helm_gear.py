"""What is bolted into the U-11 cell: carbon beam, deck under the screen, logger, wheel, side consoles, levers, floor with
escape hatch, pedals, seat, head pads, air supply. Hull metres; places measured in the onboard photos unless marked estimate.
"""
import math

import numpy as np

import helm_shell as S
from helm_shell import DECK, STEEL, TUB, V, WORN, floor_y, inside
from kf import helm as H
from kf.helm import controls, displays, wheels
from kf.helm.geo import arc, at, bezier, circle, frame, lathe, loft, move, near, outline, patch, rbox, rect, resample, rot, scale, segs, sheet, slot, spline, sweep, tube, unit

RED = H.mats.use('paint_red_hatch', '#a01720', .38)
OLIVE = H.mats.use('glass_smoke_hatch', '#3a4420', .08, 0, .82)
TAPE = H.mats.use('plastic_gloss_tape', '#131316', .24)
DUCT = H.mats.use('plastic_satin_duct_tape', '#d6d9d6', .46)
SHELL = H.mats.use('carbon_matte_seat', '#1b1d20', .5)
CLOTH = H.mats.use('fabric_weave_seat', '#1a1b1e', .9)
PLATE = H.mats.use('plastic_satin_charcoal', '#2b2d30', .42)
WIRE = H.mats.use('plastic_white_wire', '#dcdcd6', .4)
BEAM_TOP, BEAM_LOW = (-2.070, .800), (-2.027, .739)           # (z, y) of the two edges of the carbon face
SUEDE = 'leather_alcantara_black'


# ---- beam and deck ---------------------------------------------------------------------------------------------------------

def hood_x(y, z, depth=.012):
    """Half breadth inside the pod at a height."""
    return S.inside(S.g_of(y, z), z, depth)[..., 0]


def beam():
    """Folded carbon panel across the cell. 75 mm face, leaning 35 degrees, sharp folds of 3 mm."""
    (z1, y1), (z0, y0) = BEAM_TOP, BEAM_LOW
    form = outline([(z0, y0, .003), (z1, y1, .003), (z1 - .050, y1 - .001, .003), (z1 - .050, y1 - .012), (z1 - .008, y1 - .010, .004), (z0 - .010, y0 + .004)][::-1], 0., 4)
    x = float(hood_x(.77, -2.05)) - .002
    path = V([(-x, 0, 0), (-x * .5, 0, 0), (0, 0, 0), (x * .5, 0, 0), (x, 0, 0)])
    # sweep() draws (right, up) across a path; along +x with up = y, right is -z
    g = sweep((np.c_[form[0][:, 0], form[0][:, 1]], form[1]), path, 'carbon', ups=(0, 1, 0))
    if g.bounds()[0][2] > 0:
        g = g.moved(np.diag([1., 1, -1, 1]))
    tilt = math.degrees(math.atan2(z0 - z1, y1 - y0))
    face = at((0, (y0 + y1) / 2, (z0 + z1) / 2), tilt=tilt)
    for sx in (-1, 1):                                          # end brackets of folded alloy with two bolts each
        for dx, v in ((.020, .018), (.020, -.018), (.052, 0)):
            g.add(H.screw(.0095, 'button', STEEL, 12), face @ move(sx * (x - dx), v, .0002))
    g.add(rbox(.060, .040, .034, 'alloy_brushed', .006, .002, 2), at((.028, .727, -2.052)))      # bearing block of the column
    for dx in (-.020, .020):
        g.add(H.nut(.0115, .006, STEEL), at((.028 + dx, .742, -2.017)))
    return g


def deck():
    """Painted board from the beam forward to the foot of the windscreen, trimmed to the pod."""
    z = np.linspace(-2.09, -2.795, segs(20, 8))
    y = lambda q: .789 + (q + 2.09) * .030
    edge = np.stack([hood_x(y(z), z, .014), -z], 1)
    form = [(0, 2.09), *map(tuple, edge), (0, 2.80)]
    surf = H.Surf(lambda x, v: np.stack([x, y(-v), -v], 1))
    g = sheet(outline(form, 0., smooth=80), DECK, 0., 0., surf=surf, step=.06)
    g.add(g.mirrored())
    # fillet of filler between deck and pod
    p = np.stack([edge[:, 0] - .001, y(z) + .001, z], 1)[1:-1]
    bead = tube(p, .0055, TUB, 6, caps=None)
    g.add(bead).add(bead.mirrored())
    for x, q in ((.165, -2.24), (-.115, -2.52), (.10, -2.56), (.235, -2.30)):
        g.add(H.screw(.0105, 'pan', 'alloy_brass', 12), surf.at(x, -q, .0002))
    return g.add(H.printed('u11_oval', .100, .040, _oval), surf.at(.012, 2.40, .0002, roll=4))


def _oval(c):
    """Worn oval sticker on the deck."""
    t = np.linspace(0, 2 * math.pi, 60, endpoint=False)
    e = np.stack([np.cos(t), np.sin(t)], 1)
    c.shape([e * (44, 13)], '#e6e8e6', .85)
    c.shape([e * (44, 13), (e * (41.5, 10.6))[::-1]], '#15171a')
    c.text('SAFETY FIRST', 0, 0, 5.2, '#15171a', 'serif', sx=1.15)


# ---- logger, camera, clamp ---------------------------------------------------------------------------------------------------

DASH = at((-.176, .826, -2.118), tilt=4, yaw=12, roll=5.5) @ move(0, .0043, -.0212)


def dash(node):
    displays.motec(node, DASH, page='aim_h1', bracket=.016)
    g = H.Geo()
    # loom from the back of the unit down behind the beam
    for i, (dx, r) in enumerate(((-.03, .0042), (.0, .0032), (.02, .0032))):
        a = (DASH @ V([dx, -.02, -.004, 1.]))[:3]
        g.add(tube(bezier(a, a + (0, -.02, -.055), (a[0] * .8, .79, -2.17), (a[0] * .6, .70, -2.12), segs(16, 5)), r, 'rubber', 7, caps=None))
    # small black box on a stalk at the starboard end, and the ball clamp beside it
    box = at((.158, .862, -2.085), tilt=2, yaw=-9)
    g.add(rbox(.080, .046, .034, 'plastic_satin_black', .006, .003, 3), box)
    g.add(sheet(rect(.066, .034, .004), 'plastic_gloss_black', .001, .0004, 1).moved(move(z=.0345)), box)
    g.add(tube([(.158, .800, -2.092), (.158, .842, -2.080)], .0085, 'rubber', 12))
    g.add(lathe([(.020, 0), (.020, .004, .001), (.012, .007, .002)], 'plastic_satin_black', 20), at((.158, .799, -2.092), tilt=90))
    node.add(g)
    clamp(node)


def clamp(node):
    """Ball mount with its ribbed black handle, on the starboard end of the beam."""
    root = V([.283, .802, -2.080])
    g = lathe([(.026, 0), (.026, .0045, .0015), (.013, .008, .003), (.0085, .018), (.0115, .024, .004), (.0115, .032, .005), (0, .036)], 'plastic_satin_black', 24)
    node.add(g, at(root, tilt=90))
    c = node.child('loose_clamp', at(root + (0, .028, 0), tilt=8), axis='x', hz=11., damping=.05, limit=.06)
    arm = outline([(-.012, -.016, .009), (.012, -.016, .009), (.013, .042, .010), (-.013, .042, .010)], 0., 4)
    for k in (-1, 1):
        c.add(sheet(arm, 'plastic_satin_black', .007, .0025, 2, back=True).moved(rot('y', 90 * k)), move(k * .0085))
    c.add(rbox(.034, .030, .022, 'alloy_cast_gunmetal', .008, .005, 3), move(0, .046, -.010))
    handle = outline([(-.0085, -.030, .006), (.0085, -.030, .006), (.0095, .030, .006), (-.0095, .030, .006)], 0., 4)
    M = move(.024, .012, .012) @ rot('y', 62) @ rot('z', -12)
    c.add(sheet(handle, 'plastic_satin_black', .013, .004, 3, back=True), M)
    c.add(H.printed('u11_clamp', .012, .046, lambda q: q.text('RAM MOUNT', 0, 0, 4.2, '#c9cbcb', 'bold', turn=90)), M @ move(z=.0003))
    c.add(tube([(-.016, .012, 0), (.022, .012, .006)], .0032, STEEL, 8))


# ---- wheel -----------------------------------------------------------------------------------------------------------------------

@wheels.kind('u11_race', .1445, .0155, .100, node=True)
def _wheel(radius, tube_, node=None):
    """320 mm suede wheel, 55 mm dish, plate with arms at 40, 190 and 280 degrees when the boat runs straight. Stopwatch on
    top, tape mark beside it, radio button inside the rim, blue button on it."""
    ring = wheels.Ring(radius, tube_)
    dish = .052
    g = wheels._race(ring, (40, 190, 280), SUEDE, dish, .104, .0200, 'straight', 'fabric_thread_black', bolt_ring=.0310, notch=.040, pitch=.0060, width=.0040, thick=.0008)
    g.add(wheels.band(ring, 109, .0105, 'fabric_tape_yellow', .0006))
    g.add(wheels.band(ring, 74, .044, SUEDE, .0014)).add(wheels.band(ring, 56, .020, 'rubber', .0010))
    g.add(lathe([(.0200, -dish + .0022), (.0200, -dish + .0062, .0010), (.0115, -dish + .0075, .0008), (.0105, -dish + .005), (0, -dish + .005)], 'alloy_anodised_black', 24))
    for a, r, d in ((25, .0165, .0085), (145, .0165, .0065), (262, .0165, .0065)):
        t = math.radians(a)
        g.add(lathe([(d, 0), (d, .0030, .0008), (0, .0034)], 'alloy_satin', 14, pseg=1), move(r * math.cos(t), r * math.sin(t), -dish + .0020))
    g.add(wheels.quick_release(-dish - .004, .100, .027))
    t = math.radians(90)
    where = move((radius - .012) * math.cos(t), (radius - .012) * math.sin(t), .0235) @ rot('x', 6)
    g.add(rbox(.034, .030, .012, 'plastic_black', .005, .002, 2), where @ move(0, .004, -.0105))
    g.add(wheels.band(ring, 90, .028, 'fabric_webbing_black', .0016))
    wheels.stopwatch(node, where)
    for a, r, w, cap, turn in ((58, radius - .004, .0165, 'plastic_blue', -20), (36, radius - .0335, -.004, 'plastic_red', 20)):
        q = math.radians(a)
        M = move(r * math.cos(q), r * math.sin(q), w) @ rot('y', turn * .4)
        g.add(rbox(.022, .022, .0110, 'plastic_black', .005, .002, 2), M @ move(z=-.010))
        g.add(wheels.pushbutton(cap, .0155), M)
    # lead of the button, taped along the arm to the hub
    p = V([(radius - .036) * V([math.cos(math.radians(36)), math.sin(math.radians(36))]), (.07, .062), (.045, .030), (.020, -.004)])
    g.add(tube(spline(np.c_[p, [-.014, -dish + .006, -dish + .0065, -dish + .008]], segs(18, 6)), .0014, 'rubber', 5, caps=None))
    return g


def steering(node, station):
    """Wheel, its shaft to the bearing under the beam, coiled radio lead and the white looms."""
    hub, tilt = V(station['wheel']['hub']), -math.degrees(station['wheel']['tilt'])
    M = at(hub, tilt=tilt)
    wheels.wheel(node, M, 'u11_race')
    end = (M @ V([0, 0, -.100, 1.]))[:3]
    far = V([.022, .690, -2.40])
    d = unit(far - end)
    g = tube([end + d * .001, end + d * .06, far], .0155, 'alloy_brushed', 18)
    g.add(lathe([(.0215, 0), (.0215, .012, .002), (.0260, .014, .002), (.0260, .030, .003), (.0180, .034)], 'alloy_anodised_black', 26), frame(end + d * .012, -d) @ move(z=-.020))
    g.add(lathe([(.0300, 0), (.0300, .020, .003), (.0160, .022)], 'alloy_cast_silver', 24), frame(end + d * .175, -d))
    g.add(H.screw(.008, 'socket', STEEL, 10), frame(end + d * .10 + V([0, .0155, 0]), (0, 1, 0), d))
    # sprocket and cable drum on the shaft ahead of the beam: the wheel pulls the rudder through cables
    g.add(lathe([(.020, -.014), (.044, -.013, .002), (.044, -.008, .001), (.036, -.006), (.036, .006), (.044, .008, .001), (.044, .013, .002), (.020, .014)], 'alloy_cast_silver', 30, smooth=50), frame(end + d * .30, d))
    for k in (-1, 1):
        a = end + d * .30 + V([k * .040, 0, 0])
        g.add(tube([a, (k * .17, .56, -2.33), (k * .245, .50, -2.05), (k * .262, .46, -1.60)], .0024, 'alloy_polished', 6, caps=None))
    node.add(g)
    looms(node, end, d)


def looms(node, end, d):
    g = H.Geo()
    for i, (a, b, sag) in enumerate((((.010, -.018), (-.085, .752, -2.030), .030), ((.018, -.010), (-.070, .748, -2.032), .045), ((-.012, -.012), (-.120, .760, -2.036), .022))):
        p = end + d * (.030 + .012 * i) + V([a[0], a[1], 0])
        q = V(b)
        m = (p + q) / 2 + (0, -sag, .02)
        g.add(tube(spline(V([p, p * .72 + m * .28 + (0, -.012, 0), m, q * .7 + m * .3, q, q + (0, .006, -.03)]), segs(24, 7)), .0024, WIRE, 7, caps=None))
    node.add(g)
    a, b = end + d * .018 + (.014, -.014, 0), V([.150, .600, -1.90])
    cord = node.child('loose_cord', move(*a), axis='x', hz=2.2, damping=.08, limit=.35)
    cord.add(H.coil_cord((0, 0, 0), b - a, .0058, .0016, 24, .035), None)
    node.add(tube(spline(V([b, b + (.045, -.012, .05), (.236, .585, -1.80), (.262, .600, -1.755)]), segs(14, 5)), .0022, 'rubber', 7, caps=None))


# ---- side consoles ------------------------------------------------------------------------------------------------------------------

def _console(front, line, back, x0=.252, depth=.02):
    """White laminate box beside the thighs: rolled inner edge along `line` [(z, y)], top out to the pod, side down to the
    floor."""
    q = spline(V(line, float), segs(26, 10))
    rows = []
    for z, y in q:
        x = x0 + .010 * np.clip((z - back) / .1, 0, 1)
        fl = float(floor_y(z))
        rows.append(spline(V([(.350, y + .034, z), (.318, y + .026, z), (x + .022, y + .007, z), (x + .008, y + .001, z), (x, y - .010, z), (x - .003, y - .035, z), (x - .006, (y + fl) / 2, z), (x - .010, fl - .002, z)]), segs(24, 9)))
    g = patch(np.stack(rows), TUB, flip=True)
    for i in (0, -1):                                           # closed, slightly domed ends
        r = np.stack(rows)[i]
        c = V([.345, r[:, 1].min(), r[0, 2]])
        ends = np.stack([r, r * .5 + V([.345, 0, 0]) * .5 + V([0, .5, .5]) * r, np.stack([np.full(len(r), .345), r[:, 1], r[:, 2]], 1)])
        ends[1:, :, 2] += .006 * (1 if i else -1)
        g.add(patch(ends, TUB, flip=not i))
    return g


PORT = [(-2.040, .690), (-1.99, .708), (-1.94, .682), (-1.90, .647), (-1.83, .582), (-1.765, .522), (-1.70, .466), (-1.62, .412), (-1.56, .385)]
STARBOARD = [(-2.02, .705), (-1.97, .742), (-1.90, .748), (-1.846, .744)], [(-1.838, .741), (-1.78, .736), (-1.70, .690), (-1.62, .600), (-1.55, .500)]


def _slope(line, z, x, lift=0., roll=0.):
    """Place on the top of a console: v runs forward and up along it, w out of it towards the driver."""
    p = spline(V(line, float), 200)
    i = int(np.argmin(abs(p[:, 0] - z)))
    t = p[max(i - 4, 0)] - p[min(i + 4, len(p) - 1)]
    fwd = unit(V([0, t[1], t[0]]))
    n = unit(np.cross(V([-1., .26, 0]), fwd))
    n = n if n[1] > 0 else -n
    y = p[i, 1] + .007 + (abs(x) - .274) * .45
    return frame(V([math.copysign(abs(x), x), y, z]) + n * lift, V([-n[0] if x < 0 else n[0], n[1], n[2]]) * V([-1 if x < 0 else 1, 1, 1]), fwd) @ rot('z', roll)


def start_panel():
    """Charcoal plate with two rows of booted switches: the crew chief starts the turbine from outside with these."""
    g = sheet(rect(.082, .190, .012, 4), PLATE, .003, .0008, 2).moved(move(z=.003))
    for x in (-.034, .034):
        for y in (-.088, .088):
            g.add(H.screw(.0065, 'pan', STEEL, 10), move(x, y, .003))
    rng = np.random.default_rng(4)
    for i, y in enumerate(np.linspace(-.066, .066, 5)):
        for x in (-.018, .018):
            g.add(H.toggle('boot', 14 if rng.random() < .5 else -14), move(x, y, .003))
    for i, (x, y) in enumerate(((-.002, .086), (0, .033), (0, -.033))):
        g.add(H.lamp(.0065, 'red' if i == 0 else 'amber'), move(x, y, .003))
    if near():
        for j, (x, rows) in enumerate(((-.0345, ('FUEL PUMP', 'IGNITER', 'STARTER', 'OIL PUMP', 'SCAVENGE')), (.0345, ('STROBE', 'RADIO', 'BILGE', 'FAN', 'LOGGER')))):
            for y, t in zip(np.linspace(.066, -.066, 5), rows):
                g.add(H.printed(f'u11_start_{t}', .012, .005, lambda c, t=t: c.text(t, 0, 0, 1.7, '#d8dada', 'narrowb', fit=11.)), move(x, y - .0095, .0032))
    return g


def master(node, M):
    """Battery master: fat alloy knob on a bent stub in a rubber boot, On and Off written by hand."""
    g = lathe([(.017, 0), (.0165, .004, .002), (.0125, .008, .002), (.0135, .011, .002), (.0100, .015, .003), (.0085, .020)], 'rubber', 22)
    stub = rot('x', -18) @ move(z=.012)
    g.add(lathe([(.0075, 0), (.0075, .020), (.0125, .023, .0015), (.0130, .044, .0018), (0, .0452)], 'alloy_brushed', 22, smooth=50), stub)
    for t, x, y, turn in (('Off', .030, .020, -4), ('On', .028, -.034, 5)):
        g.add(H.printed(f'u11_master_{t}', .050, .026, lambda c, t=t: c.text(t, 0, 0, 13.5, '#17181a', 'hand')), move(x, y, .0006) @ rot('z', turn))
    node.add(g, M)


def tape(form, S_, mat=DUCT, seed=1):
    """A torn strip of tape lying on a surface."""
    rng = np.random.default_rng(seed)
    p, n = H.loop(form)
    p = resample(np.concatenate([p, p[:1]]), step=.006)[:-1]
    return sheet((p + rng.normal(0, .0007, p.shape), n if len(n) == len(p) else unit(p - p.mean(0))), mat, .0002, 0., surf=S_, step=.03)


def consoles(node):
    port = _console(-2.04, PORT, -1.56)
    node.add(port.mirrored())
    node.add(start_panel(), _slope(PORT, -1.835, -.292, .0065))
    master(node, _slope(PORT, -1.665, -.298, .0060))
    g = H.Geo()
    for line in STARBOARD:
        g.add(_console(0, line, 0))
    node.add(g)
    controls.fuel_levers(node, _slope(STARBOARD[1], -1.655, .296, .0070))
    # rubber grommet with a loom, and quick pins that hold the starboard boxes
    for x, y, z in ((-.300, .715, -1.985), (.300, .757, -1.93)):
        node.add(lathe([(.014, 0), (.014, .003, .001), (.0085, .0045, .0015), (.0075, 0)], 'rubber', 18), frame((x, y, z), (-.3 * np.sign(x), .9, .2)))
        node.add(tube(spline(V([(x, y - .01, z), (x * .98, y + .022, z - .01), (x * 1.02, y + .012, z - .06), (x * 1.0, y + .02, z - .11)]), segs(12, 5)), .0050, 'rubber', 8, caps=None))
    for z in (-1.905, -1.76):
        node.add(tube([(.247, .722, z), (.247, .722, z + .040)], .0032, 'alloy_polished', 8, caps='round'))
        node.add(lathe([(.0075, 0), (.0075, .006, .002), (0, .0065)], 'alloy_polished', 12), frame((.250, .722, z + .042), (0, 0, 1)))
    fire(node)


def fire(node):
    """Pull handle of the fire bottle on the starboard box (class rule; place: estimate)."""
    M = frame((.2445, .655, -1.795), (-1, .05, .1))
    node.add(sheet(rect(.056, .036, .004), 'plastic_red', .002, .0006, 1).moved(move(z=.002)), M)
    node.add(H.printed('u11_fire', .050, .012, lambda c: c.text('FIRE - PULL', 0, 0, 5., '#f4f4f2', 'narrowb', fit=46)), M @ move(0, -.010, .0021))
    node.add(lathe([(.0060, 0), (.0060, .010, .001), (.0035, .011), (.0035, .022)], 'alloy_brushed', 14), M @ move(0, .008, .002))
    node.add(tube([(-.022, .008, .026), (-.018, .008, .0275), (.018, .008, .0275), (.022, .008, .026)], .0055, 'plastic_red', 12, caps='round'), M)


# ---- floor ---------------------------------------------------------------------------------------------------------------------------

HATCH_Z, HATCH = -1.965, (.300, .350)                         # escape hatch between the thighs (class photo and the view from above)


def hatch():
    """Red escape hatch in the floor with its window, two dogs and the T-handle that throws both."""
    pitch = math.degrees(math.atan2(floor_y(HATCH_Z - .1) - floor_y(HATCH_Z + .1), .2))
    M = at((0, float(floor_y(HATCH_Z)) + .004, HATCH_Z), tilt=90 - pitch)
    w, h = HATCH
    window = rect(w * .56, h * .42, .020, 4, 0, h * .19)
    g = sheet(rect(w + .044, h + .044, .030, 4), WORN, .004, .001, 2, holes=[rect(w + .004, h + .004, .024, 4)]).moved(move(z=.002))
    g.add(sheet(rect(w, h, .022, 4), RED, .008, .002, 2, holes=[window]).moved(move(z=.006)))
    g.add(sheet(rect(w * .56 + .026, h * .42 + .026, .026, 4, 0, h * .19), 'alloy_brushed', .002, .0006, 1, holes=[rect(w * .56 - .006, h * .42 - .006, .017, 4, 0, h * .19)]).moved(move(z=.0082)))
    g.add(sheet(rect(w * .56, h * .42, .020, 4, 0, h * .19), OLIVE, 0., 0.), move(z=.0045))
    g.add(sheet(rect(w * .6, h * .45, .020, 4, 0, h * .19), 'plastic_black_throat', 0., 0.), move(z=-.006))
    pts = [(x, y) for x in (-w * .28 - .0065, w * .28 + .0065) for y in np.linspace(h * .02, h * .36, 4)] + [(x, y) for x in np.linspace(-w * .2, w * .2, 4) for y in (h * .19 - h * .21 - .0065, h * .19 + h * .21 + .0065)]
    for x, y in pts if near() else ():
        g.add(H.screw(.0065, 'button', STEEL, 8), move(x, y, .0082))
    y0 = -h * .24
    g.add(lathe([(.030, 0), (.030, .006, .002), (.018, .009, .002), (.018, .020, .003), (0, .021)], 'alloy_anodised_black', 26), move(0, y0, .006))
    g.add(rbox(.150, .022, .014, 'alloy_anodised_black', .008, .005, 3), move(0, y0, .022))
    for k in (-1, 1):
        g.add(tube([(k * .02, y0, .014), (k * (w / 2 + .012), y0, .014)], .0055, 'alloy_brushed', 10))
        g.add(rbox(.022, .026, .020, 'alloy_brushed', .004, .002, 2), move(k * (w / 2 - .022), y0, .004))
    g.add(H.printed('u11_hatch', .120, .030, lambda c: c.lines(('ESCAPE HATCH', 'TURN TO OPEN'), 0, 5.5, 7.2, '#f2f2ee', lead=1.5, font='narrowb')), M=move(0, y0 - .045, .0062))
    return H.Geo().add(g, M)


def pedals(node, station):
    """Throttle right, two canard pedals left, on a sloping foot board (estimate: no photo shows them)."""
    z = -2.395
    y = float(floor_y(z)) + .004
    slope = math.degrees(math.atan2(floor_y(z - .1) - floor_y(z + .1), .2))
    wheels.throttle_pedal(node, at((.112, y + .010, z), tilt=32 - slope * .3), w=.080, h=.165, floor=58)
    wheels.canard_pedals(node, at((-.110, y + .010, z), tilt=34 - slope * .3), gap=.086, w=.070, h=.115, floor=56)
    for x, s in ((-.110, 'L'), (.112, 'R')):
        node.child(f'foot_{s}', at((x, y + .065, z - .02), tilt=32))
    node.add(sheet(rect(.42, .10, .01), 'nonskid', .002, .0005, 1), at((0, y - .001, z + .085), tilt=90 - slope))


# ---- seat, pads, air --------------------------------------------------------------------------------------------------------------------

# reclined moulded seat: along the back from the front edge of the cushion to the shoulders: y, z, half width, depth of the side
SEAT = [(.372, -1.800, .172, .020), (.330, -1.760, .188, .052), (.293, -1.690, .196, .082), (.282, -1.610, .198, .100), (.300, -1.530, .200, .115), (.360, -1.455, .204, .125), (.450, -1.385, .212, .125), (.560, -1.315, .222, .110),
        (.660, -1.258, .232, .085), (.740, -1.215, .228, .055), (.800, -1.186, .200, .024)]


def seat():
    """Thin carbon shell with a black liner, cut out for the belts."""
    rows = []
    for (y, z, w, d), n in zip(SEAT, unit(np.gradient(V([(s[0], s[1]) for s in SEAT]), axis=0))):
        up = V([0, n[1], -n[0]])                               # out of the seat towards the driver
        up = up if up[1] > 0 or up[2] < 0 else -up
        c = V([0, y, z])
        rows.append(spline(V([c + (-w - .012, 0, 0) + up * d, c + (-w - .004, 0, 0) + up * (d + .006), c + (-w + .012, 0, 0) + up * d, c + (-w + .030, 0, 0) + up * d * .45, c + (-w * .55, 0, 0) + up * .006, c, c + (w * .55, 0, 0) + up * .006, c + (w - .030, 0, 0) + up * d * .45,
                              c + (w - .012, 0, 0) + up * d, c + (w + .004, 0, 0) + up * (d + .006), c + (w + .012, 0, 0) + up * d]), segs(40, 14)))
    s = np.stack(rows)
    k = segs(36, 12)
    fine = np.stack([spline(s[:, j], k) for j in range(s.shape[1])], 1)
    g = patch(fine, CLOTH, flip=True)
    n = np.cross(np.gradient(fine, axis=0), np.gradient(fine, axis=1))
    n = unit(n)
    n *= np.sign(n[:, :, 1:2] + n[:, :, 2:3] * -.3) * -1
    return g.add(patch(fine + n * .006, SHELL))


def pad():
    """Starboard head pad: foam bolster wrapped in glossy black tape, wrinkled and overlapping."""
    a, b = V([.205, .955, -1.545]), V([.232, .965, -1.215])
    rng = np.random.default_rng(8)
    n, m = segs(56, 12), segs(26, 10)
    t = np.linspace(0, 1, n)
    rows = []
    phase = rng.random(6) * 6.28
    for i, q in enumerate(t):
        c = a + (b - a) * q
        fat = (1 - abs(2 * q - 1) ** 3.4) ** .42
        if i in (0, n - 1):
            fat = .02
        th = np.linspace(0, 2 * math.pi, m, endpoint=False)
        ridge = .0016 * np.sign(np.sin(q * 34 + 1.4 * np.sin(th))) * np.abs(np.sin(q * 34 + 1.4 * np.sin(th))) ** .3
        crumple = .0011 * sum(np.sin(th * (2 + j) + phase[j] + q * (9 + 5 * j)) for j in range(6)) * (1 if near() else 0)
        r = 1 + (ridge + crumple) / .05
        ce, se = np.cos(th), np.sin(th)
        sx = np.sign(ce) * abs(ce) ** .8 * .056
        sy = np.sign(se) * abs(se) ** .8 * .074
        rows.append(np.stack([c[0] + sx * fat * r, c[1] + sy * fat * r, np.full(m, c[2])], 1))
    g = patch(np.stack(rows), TAPE, wrap_v=True, flip=False)
    return g


def air(node):
    """White panel behind the head with the air bottle's valve, regulator and the breathing hose to the driver's left."""
    z = -1.115
    S_ = H.Surf(lambda x, y: np.stack([x, y, z + (y - .7) * .10], 1))
    top = [(x, float(S.inside(S.g_of(1.02, z), z, .012)[1])) for x in (0.,)]
    y = np.linspace(.42, 1.10, 14)
    edge = [(float(hood_x(q, z, .012)), q) for q in y]
    form = outline([(-x, q) for x, q in edge] + [(0, 1.155)] + [(x, q) for x, q in edge[::-1]], .02, 4)
    g = sheet(form, TUB, .006, .002, 2, surf=S_, step=.08)
    g.add(sheet(rect(.30, .24, .03), TUB, .004, .0015, 2, surf=H.Surf(lambda x, v: S_(x, v + .86, np.full(len(x), .005))), step=.08))
    for x in (-.135, 0, .135):
        for q in (.755, .965):
            g.add(H.screw(.009, 'pan', STEEL, 10), S_.at(x, q, .0052))
    M = S_.at(-.175, .82, .006)
    g.add(lathe([(.020, 0), (.020, .014, .003), (.013, .017, .002), (.013, .034, .002), (.022, .036, .002), (.022, .050, .004), (0, .052)], 'alloy_nickel', 24, smooth=50), M)
    g.add(lathe([(.0245, 0), (.0245, .012, .003), (0, .013)], 'plastic_blue', 16), M @ move(0, .034, .026) @ rot('x', -90))
    node.add(g)
    a = (M @ V([0, 0, .05, 1.]))[:3]
    hose = node.child('loose_hose', move(*a), axis='x', hz=3.1, damping=.1, limit=.12)
    hose.add(tube(spline(V([(0, 0, 0), (0, -.004, -.04), (-.032, -.03, -.10), (-.026, -.075, -.18), (.015, -.12, -.235)]), segs(40, 12)), .0125, 'rubber_ribbed', 14, caps='flat'))
    hose.add(lathe([(.016, 0), (.016, .022, .003), (.0125, .026)], 'alloy_anodised_black', 18), frame((.015, -.12, -.235), (.55, -.5, -.6)))


def belts(node):
    """Anchors of the five point harness and the loose ends of the shoulder straps. The straps on the driver belong to the
    crew kit."""
    from kf.soft import belts as B
    from kf.soft.base import frame as place
    g = H.Geo()
    for x in (-.085, .085):
        g.add(H.strap(V([(x, .775, -1.140), (x, .800, -1.176), (x * 1.02, .806, -1.196), (x * 1.05, .775, -1.215), (x * 1.08, .700, -1.262)]), V([(0, .5, -.8), (0, .9, -.3), (0, .95, -.3), (0, .3, -.95), (0, .3, -.95)]), .074, .0024, 'fabric_webbing_black'))
    node.add(g)
    for side, k in (('P', -1), ('S', 1)):
        root = V([k * .200, .400, -1.560])
        n = node.child(f'loose_strap_{side}', move(*root), axis='z', hz=2.6, damping=.09, limit=.5)
        path = V([(0, 0, 0), (k * .012, .006, -.030), (k * .020, -.020, -.070), (k * .018, -.075, -.090)])
        n.add(H.strap(spline(path, segs(16, 6)), (k * .3, .9, .2), .048, .0022, 'fabric_webbing_black'))
        n.add(H.printed(f'u11_belt_{side}', .040, .012, lambda c: c.text('RACING', 0, 0, 6., '#e8d21c', 'bold', fit=36)), frame(path[1] + (0, .0022, 0), (0, 1, .1), (0, 0, -1)) @ rot('z', 90))
