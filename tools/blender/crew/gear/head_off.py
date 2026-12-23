"""Three-quarter helmet with a long dark shield for the crews of the open race boats."""
import numpy as np

import hz
from head_art import Board, blade, curve, letter
from head_lining import chin_strap, rim_lining
from head_shell import (Form, Net, Patch, Rim, Skin, both, dense, finish, open_shell, plate, polar, stud, tube, unit, visor)


def ear_bulge(d):
    """Room for the ear muffs: a flat dome over each ear."""
    away = np.degrees(np.arccos(np.clip(np.abs(d[..., 0]) * EAR[0] + d[..., 1] * EAR[1] + d[..., 2] * EAR[2], -1, 1)))
    f = np.clip((24 - away) / 15, 0, 1)
    return .0085 * f * f * (3 - 2 * f)


EAR = polar(93, -15)
SIDE = [(0, .1640), (9, .1620), (25, .1505), (54, .1368), (85, .1308), (110, .1345), (135, .1418), (160, .1455), (182, .1470), (206, .1530),
        (233, .1650), (262, .1850), (290, .1980), (320, .1960), (345, .1720)]
POWER = [(5, 2.3), (90, 2.2), (180, 2.3), (230, 2.5), (270, 2.7), (300, 2.7), (340, 2.4)]
FORM = Form(centre=(0, .040, 1.690), width=.1262, side=SIDE, power=POWER, relief=ear_bulge)
# The shield is a fair surface of its own: clear of nose and chin, 5 mm off the shell at the brow.
BUBBLE = Form(centre=(0, .040, 1.690), width=.1345, side=[(8, .1690), (30, .1560), (90, .1370), (180, .1530), (270, .1960), (300, .2060), (315, .2060),
              (328, .1990), (342, .1860), (355, .1740)], power=[(0, 2.3), (90, 2.2), (180, 2.3), (270, 2.5), (320, 2.3)])
FACE = [(0, 8.0), (28, 8.2), (49, 6.6), (62, -1), (67, -12), (66, -24), (61, -34), (51, -40.5), (26, -45), (0, -46.5)]
NECK = [(180, -41), (155, -42), (130, -45), (105, -50), (82, -53), (60, -53), (36, -53.5), (0, -54.5)]
CORNER = (61.3, -35)
ROWS = [*(k / 24 for k in range(25))]
TRIM = [(.0062, 0), (.0056, .0018), (.0006, .0022), (-.0022, .0002), (-.0022, -.0075)]
SHIELD = [(0, 12.5), (28, 12.8), (52, 11.5), (70, 9.0), (81, 4.5), (84, -3), (80, -12), (72, -23), (61, -33.5), (44, -41), (22, -45), (0, -46.5)]
PIVOT_AT = (77.5, 1.5)


def materials():
    m = hz.materials.pbr
    return dict(paint=m('paint_shell', '#eeede9', 0, .22), trim=m('rubber_trim', '#111113', 0, .55), liner=m('fabric_liner', '#1d1e21', 0, .92),
                knob=m('plastic_pivot', '#141518', 0, .34), screw=m('alloy_screw', '#c3c6ca', 1, .25), strap=m('fabric_webbing_strap', '#17181a', 0, .88),
                boom=m('alloy_boom', '#2a2b2e', 1, .42), foam=m('foam_microphone', '#0f0f10', 0, .98),
                shield=m('visor_dark', '#0b0c0e', 0, .05, alpha=.80, alpha_mode='BLEND'))


def fittings(m):
    """Knobs of the shield, boom with a foam-covered microphone on the port side."""
    spot = Patch(BUBBLE, polar(*PIVOT_AT))
    knob = [(.0185 * np.cos(a), .0185 * np.sin(a)) for a in np.linspace(0, 2 * np.pi, 15)[:-1]]
    parts = both(plate('shield_knob', spot, knob, .0065, .0024, m['knob'], step=0, base=-.012))
    at = spot.to((0, 0), .0063)[0]
    parts += both(stud('knob_screw', at, BUBBLE.normal(polar(*PIVOT_AT)), [(-.001, .0085), (.002, .0085), (.003, .007), (.003, 0)], m['screw'], 12))
    foot = FORM.at(polar(-74, -30), .001)
    knots = [foot, foot + [-.004, .014, -.006], (-.092, .142, 1.588), (-.060, .172, 1.588), (-.034, .181, 1.592)]
    path = hz.shape2d.resample(hz.shape2d.catmull_rom([tuple(p) for p in knots], 8), 14)
    parts.append(tube('boom', path, .0026, m['boom'], 7))
    parts.append(stud('boom_foot', foot, FORM.normal(polar(-74, -30)), [(-.004, .011), (.004, .011), (.006, .009), (.006, 0)], m['knob'], 12))
    capsule = [(-.013, 0), (-.012, .0055), (-.006, .0088), (.002, .0092), (.009, .0068), (.012, 0)]
    parts.append(stud('microphone', (-.026, .1815, 1.5935), unit([.95, .2, .1]), capsule, m['foam'], 10))
    return parts


def offshore(fig, detail='near'):
    """Three-quarter shell with ear bulges, dark shield, trim, padding, boom microphone, strap. At most 5,000 triangles."""
    m, skin = materials(), Skin(fig)
    net = Net(FORM, FACE, NECK)
    lower = [(0, 1), (.72, 1), (.82, .97), (.90, .88), (.96, .72), (1, .50)]
    build = lambda k: open_shell(net, CORNER, 20, ROWS, lower, lambda t, u: 0 * t, m['paint'], few=[0, 3, 6, 9, 12, 15, 18, 21, 24], beyond=.80, cuts=(12, 28), k=k)
    hull, edge = build(1)
    rim = Rim(FORM, edge(60))
    low = np.clip((1.62 - rim.p[:, 2]) / .03, 0, 1)
    pads = rim_lining(skin, rim, (-.0022, -.0075), .003 + .006 * low, .004 + .004 * low, m['liner'])
    strap = chin_strap(m['strap'], [((.086, .048, 1.580), (1, .1, -.3)), ((.076, .068, 1.551), (.8, .1, -.7)), ((.048, .090, 1.531), (.45, .1, -.9)), ((.016, .100, 1.5245), (.1, .1, -1))])
    return [finish('offshore_shell', [hull]), dense('offshore_shell', [build(6)[0]]),
            finish('offshore_trim', [rim.moulding('trim', TRIM, m['trim']), pads, strap, *fittings(m)], detail=1.0),
            finish('offshore_shield', visor(BUBBLE, SHIELD, m['shield'], 20, 8), detail=1.2)]


# ---- graphics ---------------------------------------------------------------------------------------------------------

WHITE, NAVY, GREY = '#efeeea', '#0c1424', '#9aa1ab'


def paint_offshore(c):
    """White with one broad stripe in the colour of the boat that dives from the brow to the nape, and the name."""
    p, n = c.t.p, c.t.n
    c.fill(np.ones(c.t.face.shape), WHITE, rough=.2)
    side = Board(c, (0, 1, 0), (0, 0, 1))
    band = side.distance(blade([(.24, 1.772), (.13, 1.768), (.06, 1.742), (.0, 1.700), (-.05, 1.662), (-.14, 1.640)], [.020, .024, .032, .038, .034, .030]))
    side.fill(band, '#ffffff', accent=1)
    side.stripe(band, .0030, .0060, NAVY)
    side.stripe(band, .0085, .0100, GREY)
    skirt = side.distance(curve([(.20, 1.590), (.09, 1.588), (.02, 1.590), (-.05, 1.606), (-.14, 1.612)], [(-.14, 1.612), (-.14, 1.45)], [(-.14, 1.45), (.20, 1.45)], [(.20, 1.45), (.20, 1.590)]))
    side.fill(skirt, NAVY)
    letter(c, 'KEEL 42', (.112, -.012, 1.790), (-.05, 1, .02), (-.75, 0, .66), .082, NAVY, slant=.2, facing=.2)
    letter(c, 'KEEL 42', (0, -.103, 1.700), (1, 0, 0), (0, .05, 1), .080, NAVY, both=False, slant=.2)
    letter(c, 'RADIO', (-.128, .058, 1.612), (0, -1, 0), (-.1, 0, 1), .017, WHITE, both=False, depth=.03)
