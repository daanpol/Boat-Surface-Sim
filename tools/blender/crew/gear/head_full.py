"""Full-face auto racing helmet of the tunnel boat driver."""
import numpy as np

import hz
from head_art import Board, blade, curve, letter
from head_lining import neck_roll, port_lining, tether_post
from head_shell import (Edge, Form, Net, Patch, Skin, around, both, dense, finish, plate, polar, ramp, shell, sheet, soften, stud, tube,
                        unit, visor)

# Rounder and shorter than the off-road helmet: chin guard 60 mm ahead of the lips, port 70 mm high with the eyes in its middle.
FORM = Form(centre=(0, .040, 1.690), width=.1250,
            side=[(5, .1655), (25, .1510), (54, .1362), (85, .1306), (110, .1342), (135, .1415), (160, .1450), (182, .1470),
                  (206, .1540), (233, .1690), (262, .1900), (290, .2060), (305, .2260), (318, .2440), (326, .2290), (334, .2090),
                  (343, .1915), (353, .1760)],
            power=[(5, 2.3), (90, 2.2), (180, 2.3), (230, 2.5), (270, 2.5), (300, 2.35), (322, 2.2), (342, 2.25)])
PORT = [(0, 4.6), (25, 4.8), (45, 4.6), (57, 2.2), (63.5, -4), (64, -12), (57, -18.5), (42, -20.5), (22, -19.6), (0, -17.8)]
NECK = [(180, -42), (155, -42.5), (130, -45), (105, -49), (80, -50.5), (55, -48.5), (30, -44), (0, -42)]
VISOR = [(0, 9.0), (25, 9.2), (46, 9.0), (62, 7.6), (75, 6.4), (82.5, 1.6), (82, -5), (74, -11.5), (66, -19), (54, -24), (38, -25.2),
         (20, -24.2), (0, -22.4)]
LIP = [(180, 25), (165, 25.5), (150, 26), (135, 24), (120, 20)]
TRIM, BAND = .007, .011         # rubber round the port, trim at the neck
REST, LIPROW = .10, .70         # rows led along the visor and along the rear lip

HALF = [0, .006, .013, .021, .031, .042, .055, .070, .087, .11, .135, .16, .183, .205, .225, .245, .265, .285, .31, .335, .365, .40, .435, .47, .5]
ROWS = [0, REST, REST + .008, .15, .192, .235, .278, .32, .362, .405, .448, .49, .532, .575, .617, .66, LIPROW, LIPROW + .012, .775, .845,
        .92, 1]
SINK = .0045                    # depth of the seat of the visor

INTAKE = [(-.019, -.006), (.017, -.008), (.021, 0), (.017, .008), (-.019, .006)]
CHIN_VENT = [(-.030, .0065), (.030, .0065), (.034, 0), (.026, -.0075), (-.026, -.0075), (-.034, 0)]
CHEEK_VENT = [(-.020, .006), (.016, .0075), (.021, .001), (.014, -.0065), (-.016, -.0055)]
PIVOT = [(.026, .003), (.021, .0145), (.006, .021), (-.012, .019), (-.026, .008), (-.027, -.006), (-.014, -.016), (.006, -.018), (.021, -.011)]


def materials():
    m = hz.materials.pbr
    return dict(paint=m('paint_shell', '#8c1016', 0, .22), rubber=m('rubber_seal', '#121214', 0, .6), alloy=m('alloy_trim', '#b9bdc2', 1, .32),
                vent=m('plastic_vent', '#17181b', 0, .4), mesh=m('plastic_mesh', '#08080a', 0, .8), liner=m('fabric_liner', '#2a2c31', 0, .92),
                pad=m('foam_pad', '#26282c', 0, .95), pivot=m('plastic_pivot', '#101113', 0, .28), screw=m('alloy_screw', '#c3c6ca', 1, .25),
                post=m('alloy_post', '#c9ccd0', 1, .22), hose=m('rubber_hose_ribbed', '#1a1b1d', 0, .65),
                visor=m('visor_smoke', '#101214', 0, .05, alpha=.86, alpha_mode='BLEND'))


def relief(t, s):
    """Seat of the visor round the port, a lip at the back of the crown that fades out towards the temples."""
    u = np.minimum(s, 1 - s)
    seat = 1 - ramp(t, REST, REST + .008)
    lip = ramp(t, .45, LIPROW) ** 2 * (1 - ramp(t, LIPROW, LIPROW + .012)) * (1 - ramp(u, .10, .21))
    return -SINK * seat + .0075 * lip


def sun_strip(m):
    """Lettered strip along the upper edge of the visor."""
    azimuth = np.linspace(-62, 62, 25)
    top = np.interp(np.abs(azimuth), *np.array([(0, 8.6), (25, 8.8), (46, 8.5), (62, 7.0)]).T)
    return sheet('sun_strip', [FORM.at(polar(azimuth, top - k * 6.4), .0010) for k in (0, 1)], m['paint'], closed=False, face='keep')


def fittings(hull, m):
    """Vents, pivot covers, posts, air socket and hose."""
    out = []
    front = Patch(FORM, polar(0, -31.5))
    slot = soften([(x * .86, y * .60) for x, y in CHIN_VENT], .002)
    out.append(plate('chin_vent', front, soften(CHIN_VENT, .003), .0050, .0013, m['vent'], holes=[slot], step=0, floor=m['mesh'], floor_lift=.0022))
    for name, at, up, outline, high in (('cheek_vent', polar(34, -29), (0, .25, 1), CHEEK_VENT, .0042), ('intake', polar(21, 41), (-.75, .5, .4), INTAKE, .0060)):
        spot = Patch(FORM, at, up)
        hole = soften([(x * .80 + .001, y * .58) for x, y in outline], .0018)
        out += both(plate(name, spot, soften(outline, .003), high, .0013, m['vent'], holes=[hole], step=0, floor=m['mesh'], floor_lift=.0013))
    pivot = Patch(FORM, polar(76.5, -.5))
    out += both(plate('pivot', pivot, soften(PIVOT, .004), .0072, .0022, m['pivot'], step=.02))
    screw = [(-.001, .0078), (.0016, .0078), (.0026, .0066), (.0026, .0040), (.0012, .0036), (.0012, 0)]
    for uv in ((-.010, .003), (.0115, .001)):
        at = pivot.to(uv, .0070)[0]
        out += both(stud('pivot_screw', at, FORM.normal(FORM.toward(at)), [(a, r * (.62 if uv[0] > 0 else 1)) for a, r in screw], m['screw'], 10))
    tear = polar(58, -6)
    out += both(stud('tearoff_post', FORM.at(tear), FORM.normal(tear), [(0, .0045), (.0035, .0045), (.0045, .0032), (.0045, 0)], m['screw'], 8))
    return out + both(tether_post(FORM, polar(121, -33), m['post']))


def air_hose(m):
    """Socket at the left of the chin with a short ribbed hose and its coupling."""
    d = polar(-37, -34)
    p, n = FORM.at(d), FORM.normal(d)
    socket = stud('air_socket', p, n, [(-.003, .0175), (.004, .0175), (.0055, .0155), (.0055, .0135), (.016, .0130), (.017, .0118), (.017, 0)], m['vent'], 14)
    path = np.array([p + .014 * n, p + .030 * n + [0, 0, -.004], p + .042 * n + [0, -.006, -.020], p + .046 * n + [.002, -.018, -.044],
                     p + .043 * n + [.006, -.032, -.070]])
    path = np.array(hz.shape2d.resample(hz.shape2d.catmull_rom([tuple(q) for q in path], 6), 26))
    ribs = [(1, 1) if k % 2 else (.86, .86) for k in range(len(path))]
    hose = tube('air_hose', path, .0128, m['hose'], 10, scales=ribs)
    end = unit(path[-1] - path[-2])
    coupling = stud('air_coupling', path[-1], end, [(-.010, .0135), (-.002, .0150), (.010, .0150), (.012, .0135), (.012, .0095), (.004, .0085), (.004, 0)], m['alloy'], 12)
    return [socket, hose, coupling]


def intercom_lead(m):
    """Cable of headset and microphone, out of the padding at the left of the nape, with its plug."""
    path = np.array([(-.078, -.042, 1.578), (-.084, -.056, 1.560), (-.086, -.060, 1.530), (-.082, -.052, 1.496), (-.079, -.040, 1.468)])
    path = np.array(hz.shape2d.resample(hz.shape2d.catmull_rom([tuple(p) for p in path], 6), 12))
    end = unit(path[-1] - path[-2])
    cable = tube('intercom_lead', path, .0028, m['rubber'], 6)
    plug = stud('intercom_plug', path[-1], end, [(-.004, .0040), (.002, .0062), (.024, .0062), (.026, .0036), (.042, .0034), (.043, 0)], m['alloy'], 8)
    return hz.scene.join([cable, plug], 'intercom')


def inside_of(net, skin, m):
    """Rubber round the port with padding behind it, alloy and rubber trim at the neck, neck roll."""
    s = around(HALF)
    port, neck = Edge(net, s), Edge(net, s, neck=True)
    seal = port.moulding('port_seal', [(TRIM, -SINK), (TRIM - .0012, -.0030), (.0002, -.0030), (-.0020, -.0052), (-.0030, -.014)], m['rubber'])
    edge = neck.moulding('neck_trim', [(BAND, 0), (BAND - .0008, .0014), (.0005, .0014), (-.0012, -.0006), (-.001, -.012)], m['rubber'])
    lining = port_lining(net, skin, s, port.at(-.0030, -.014), neck.at(-.001, -.012), .36, m['liner'], puff=.004)
    roll = neck_roll(skin, neck, (-.001, -.012), [(0, .010), (.12, .012), (.25, .013), (.33, .010), (.38, .001)], .38, m['pad'])
    return [seal, edge, lining, roll]


def full_face(fig, detail='near'):
    """Shell, visor with sun strip, vents, posts, trims, padding, air hose. At most 5,500 triangles."""
    m, skin = materials(), Skin(fig)
    net = Net(FORM, PORT, NECK).lead(VISOR_SEAT, row=REST).lead(LIP, row=LIPROW)
    step = ROWS.index(LIPROW)
    hull = lambda k: shell(net, HALF, ROWS, TRIM, BAND, relief, m['paint'], m['mesh'], few=[0, 1, 2, 6, 10, 14, len(ROWS) - 1], beyond=.29,
                           cuts=(.087, .5), creases=((), (1, 2, step, step + 1)), k=k)
    low = hull(1)
    return [finish('full_face_shell', [low, sun_strip(m)]), dense('full_face_shell', [hull(6), sun_strip(m)]),
            finish('full_face_trim', [*fittings(low, m), *air_hose(m), intercom_lead(m), *inside_of(net, skin, m)], detail=1.0),
            finish('full_face_visor', visor(FORM, VISOR, m['visor'], 17, 4, .0004), detail=1.4)]


# The seat is 1.8 mm larger than the visor all round.
VISOR_SEAT = [(a, e + .75 * np.sign(e + 7) * (1 if a < 78 else 0)) if a < 60 else (a + .6, e + .5 * np.sign(e + 5)) for a, e in VISOR]


# ---- graphics ---------------------------------------------------------------------------------------------------------

DEEP, WHITE, GOLD, DARK = '#6c070d', '#f0eee9', '#c08f35', '#17090a'


def paint_full_face(c):
    """Deep red with a white blade from the chin over the ears and gold lines."""
    p, n, lift = c.t.p, c.t.n, FORM.height(c.t.p)
    c.fill(np.ones(c.t.face.shape), DEEP, rough=.2)
    side = Board(c, (0, 1, 0), (0, 0, 1))
    wing = side.distance(curve([(.245, 1.592), (.16, 1.600), (.085, 1.632), (.015, 1.690), (-.05, 1.735), (-.13, 1.748)], [(-.13, 1.748), (-.13, 1.690)],
                               [(-.13, 1.690), (-.06, 1.672), (.02, 1.622), (.10, 1.572), (.18, 1.552), (.245, 1.548)], [(.245, 1.548), (.245, 1.592)]))
    side.fill(wing, WHITE)
    side.stripe(wing, .0028, .0058, GOLD, metal=.85, rough=.3)
    side.stripe(wing, -.0060, -.0045, GOLD, metal=.85, rough=.3)
    dart = side.distance(blade([(.205, 1.571), (.13, 1.586), (.055, 1.625), (-.01, 1.672), (-.09, 1.706)], [0, .009, .013, .013, 0]))
    side.fill(dart, DEEP)
    top = Board(c, (1, 0, 0), (0, 1, 0), only=(p[..., 2] > 1.715) & (n[..., 2] > .05))
    half = [(.040, .24), (.034, .10), (.026, 0), (.017, -.06), (.004, -.13)]
    crown = top.distance(curve(half, [half[-1], (-.004, -.13)], [(-x, y) for x, y in half[::-1]], [(-.040, .24), (.040, .24)]))
    top.fill(crown, WHITE)
    top.stripe(crown, .0028, .0058, GOLD, metal=.85, rough=.3)
    top.fill(crown, DEEP, grow=-.013)
    letter(c, 'KEEL', (.098, .024, 1.768), (-.05, 1, -.06), (-.62, .03, .78), .070, WHITE, slant=.2, facing=.2)
    letter(c, '42', (0, -.108, 1.714), (1, 0, 0), (0, .15, 1), .050, DEEP, both=False, slant=.12)
    letter(c, 'AIR', (-.094, .165, 1.590), (.55, -.8, 0), (0, 0, 1), .014, GOLD, both=False, depth=.02)
    q = p - FORM.c
    rise = np.degrees(np.arctan2(q[..., 2], np.hypot(q[..., 0], q[..., 1])))
    strip = (lift > -.0022) & (p[..., 1] > .08) & (rise > .2) & (rise < 9.1) & (np.abs(p[..., 0]) < .120)
    c.fill(strip, DARK, rough=.3)
    letter(c, 'KEEL 42', FORM.at(polar(0, 5.3)), (-1, 0, 0), (0, 0, 1), .078, GOLD, both=False, depth=.012, slant=.2, spacing=.06)
