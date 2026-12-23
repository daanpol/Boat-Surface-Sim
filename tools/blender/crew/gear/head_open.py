"""Open-face helmet of the unlimited hydroplane driver, with raised visor, air mask and hose."""
import numpy as np

import hz
from head_art import Board, blade, curve, letter
from head_lining import chin_strap, rim_lining, tether_post
from head_shell import (Form, Net, Patch, Rim, Skin, both, dense, finish, open_shell, plate, polar, ribbon, sheet, soften, stud, tube, unit, visor)

FORM = Form(centre=(0, .040, 1.690), width=.1265,
            side=[(0, .1640), (9, .1625), (25, .1510), (54, .1372), (85, .1310), (110, .1345), (135, .1415), (160, .1450), (182, .1465),
                  (206, .1530), (233, .1660), (262, .1860), (290, .1980), (320, .1960), (345, .1720)],
            power=[(5, 2.3), (90, 2.2), (180, 2.3), (230, 2.5), (270, 2.7), (300, 2.7), (340, 2.4)])
FACE = [(0, 8.6), (28, 8.8), (49, 7.0), (62, 0), (67, -12), (65, -23), (59, -33), (50, -40), (26, -45), (0, -46.5)]
NECK = [(180, -39), (155, -40), (130, -43), (105, -48), (82, -51.5), (60, -52.5), (36, -53), (0, -54)]
CORNER = (59.5, -34)
ROWS = [*(k / 22 for k in range(23))]
TRIM = [(.0062, 0), (.0056, .0018), (.0006, .0022), (-.0022, .0002), (-.0022, -.0075)]

PIVOT_AT, RAISED = (76, 1.0), 47.0           # pivots of the visor and how far it is turned up, degrees
VISOR = [(0, 7.5), (30, 7.8), (54, 6.6), (72, 5.0), (82, 1), (80, -6), (68, -14), (48, -20), (25, -23), (0, -24)]


def materials():
    m = hz.materials.pbr
    return dict(paint=m('paint_shell', '#0f3f9c', 0, .22), trim=m('rubber_trim', '#111113', 0, .55), liner=m('fabric_liner', '#1d1e21', 0, .92),
                vent=m('plastic_vent', '#17181b', 0, .4), screw=m('alloy_screw', '#c3c6ca', 1, .25), post=m('alloy_post', '#c9ccd0', 1, .22),
                strap=m('fabric_webbing_strap', '#17181a', 0, .88), rubber=m('rubber_mask', '#1b1c1e', 0, .62),
                hard=m('plastic_mask', '#5b6063', 0, .42), valve=m('plastic_valve', '#101113', 0, .38), alloy=m('alloy_bayonet', '#a9adb2', 1, .3),
                hose=m('rubber_hose_ribbed', '#24262a', 0, .68), lead=m('rubber_lead', '#101012', 0, .5),
                visor=m('visor_clear', '#b9c2c8', 0, .03, alpha=.18, alpha_mode='BLEND'))


def turned(p, degrees):
    """Points turned up about the pivots of the visor."""
    c = FORM.at(polar(*PIVOT_AT)) * [0, 1, 1]
    a = np.radians(degrees)
    q = p - c
    return c + np.stack([q[..., 0], q[..., 1] * np.cos(a) - q[..., 2] * np.sin(a), q[..., 1] * np.sin(a) + q[..., 2] * np.cos(a)], -1)


def fittings(m):
    """Pivots of the visor, tether posts, receivers of the mask bayonets."""
    spot = Patch(FORM, polar(*PIVOT_AT))
    disc = [(.017 * np.cos(a), .017 * np.sin(a)) for a in np.linspace(0, 2 * np.pi, 15)[:-1]]
    out = both(plate('visor_pivot', spot, disc, .0135, .0025, m['vent'], step=0))
    at = spot.to((0, 0), .0133)[0]
    out += both(stud('pivot_screw', at, FORM.normal(polar(*PIVOT_AT)), [(-.001, .0085), (.002, .0085), (.003, .007), (.003, 0)], m['screw'], 12))
    out += both(tether_post(FORM, polar(122, -31), m['post']))
    holder = Patch(FORM, polar(72, -24), (0, .35, 1))
    out += both(plate('receiver', holder, soften([(.017, .009), (-.017, .009), (-.017, -.009), (.017, -.009)], .003), .0055, .0014, m['vent'], step=0))
    return out


# Air mask: outline at the skin on starboard, from the bridge of the nose to under the chin, and its profile in the middle.
MASK = [(0, 1.6535), (.0115, 1.6475), (.0200, 1.630), (.0310, 1.612), (.0430, 1.594), (.0500, 1.573), (.0480, 1.553), (.0350, 1.535), (.0180, 1.527), (0, 1.5245)]
PROFILE = [(1.520, .168), (1.532, .189), (1.548, .2025), (1.565, .2085), (1.585, .2075), (1.605, .2015), (1.625, .1925), (1.640, .181), (1.655, .166)]


class Mask:
    """Pillow between its outline on the face and the profile in the middle plane. f = 1 at the outline, 0 on the ridge."""

    def __init__(self, skin, n):
        half = np.array(hz.shape2d.resample(hz.shape2d.catmull_rom(MASK, 10), n // 2 + 1))
        self.o = np.concatenate([half, half[-2:0:-1] * [-1, 1]])
        self.back = np.array([skin.near((x, .155 - 1.1 * abs(x), z))[0][1] for x, z in self.o])
        self.z, self.y = np.array(PROFILE).T

    def row(self, f, lift=0.0):
        x, z = self.o[:, 0] * f, 1.584 + (self.o[:, 1] - 1.584) * f
        front = np.interp(z, self.z, self.y)
        y = self.back + (front - self.back) * (1 - f ** 2.1)
        out = unit(np.stack([self.o[:, 0] * 26 * f, np.full(len(x), .6), (self.o[:, 1] - 1.584) * 14 * f], -1))
        return np.stack([x, y, z], -1) + lift * out


def mask(skin, m, k=1):
    """Moulded rubber face piece with a hard shell on it, two valves, hose fitting."""
    shape = Mask(skin, 32 * k)
    seal = sheet('mask_seal', [shape.row(1.03, -.002), shape.row(1.05, .004), shape.row(.97, .0065), shape.row(.86, .0040), shape.row(.80, .0010)],
                 m['rubber'], face='keep')
    hard = sheet('mask_shell', [shape.row(.875, .0030), shape.row(.865, .0062), shape.row(.80, .0066), shape.row(.62, .0060), shape.row(.40, .0055),
                                shape.row(.18, .0052), shape.row(.02, .0052)], m['hard'], face='keep')
    hz.mesh.merge(hard, .0016)
    parts = [seal, hard]
    out = unit([.62, .75, -.12])
    ring = [(-.012, .0185), (.0050, .0185), (.0066, .0170), (.0066, .0140), (.0045, .0132), (.0045, .0060), (.0060, .0048), (.0060, 0)]
    parts += both(stud('mask_valve', (.0290, .1890, 1.5690), out, ring, m['valve'], 14))
    parts.append(stud('hose_fitting', (0, .1930, 1.5440), unit([0, .55, -.83]), [(-.012, .0175), (.010, .0175), (.012, .0160), (.024, .0155), (.025, .0135), (.025, 0)], m['valve'], 14))
    return parts


def harness(m):
    """Straps from the mask to the bayonets on the helmet and the microphone lead that loops to the left ear."""
    out = []
    for high, low in ((1.606, 1.606), (1.574, 1.590)):
        start = np.array([.040 if high > 1.6 else .047, .168 if high > 1.6 else .160, high])
        end = FORM.at(polar(72, -24), .0062) + [0, 0, .006 if high > 1.6 else -.006]
        middle = .5 * (start + end) + [.012, .010, 0]
        path = np.array(hz.shape2d.catmull_rom([tuple(start), tuple(middle), tuple(end)], 3))
        ups = unit(np.array([[.75, .6, 0]] * len(path)) + np.linspace(0, 1, len(path))[:, None] * [.2, -.35, 0])
        out += both(ribbon('mask_strap', path, ups, [(-.0055, 0), (-.0055, .0016), (.0055, .0016), (.0055, 0)], m['strap'], closed_profile=True, sharp=range(4)))
    spot = FORM.at(polar(69, -24), .0075)
    ahead = unit(np.array([-.30, .95, 0]))
    out += both(ribbon('bayonet', [spot - .016 * ahead, spot + .016 * ahead], [FORM.normal(polar(69, -24))] * 2,
                       [(-.0085, -.001), (-.0085, .0022), (.0085, .0022), (.0085, -.001)], m['alloy'], closed_profile=True, cap=True, sharp=range(4)))
    lead = np.array([(-.022, .204, 1.552), (-.040, .203, 1.538), (-.072, .180, 1.532), (-.105, .140, 1.550), (-.127, .102, 1.592), (-.131, .078, 1.625), (-.1265, .066, 1.640)])
    out.append(tube('mic_lead', hz.shape2d.resample(hz.shape2d.catmull_rom([tuple(p) for p in lead], 8), 20), .0023, m['lead'], 6))
    out.append(stud('mic_plug', lead[0], unit(lead[1] - lead[0]), [(-.010, .0045), (.012, .0045), (.014, .0026), (.014, 0)], m['alloy'], 8))
    return out


def air_hose(m):
    """Ribbed hose of 24 mm from the mask to the left chest. It bends with both: its vertices belong to head and chest."""
    knots = [(0, .2045, 1.5265), (-.004, .2190, 1.500), (-.020, .2270, 1.455), (-.045, .2200, 1.395), (-.062, .1960, 1.335), (-.070, .1600, 1.290)]
    path = np.array(hz.shape2d.resample(hz.shape2d.catmull_rom(knots, 10), 49))
    ribs = [(1, 1) if k % 2 else (.80, .80) for k in range(len(path))]
    o = finish('open_face_hose', [tube('hose', path, .0122, m['hose'], 10, scales=ribs)], bone='', detail=1.0)
    s = np.linalg.norm(np.array([v.co for v in o.data.vertices])[:, None] - path[None], axis=2).argmin(1) / (len(path) - 1)
    share = np.clip((s - .12) / .76, 0, 1)
    share = share * share * (3 - 2 * share)
    head, chest = o.vertex_groups.new(name='head'), o.vertex_groups.new(name='chest')
    for i, w in enumerate(share):
        head.add([i], float(1 - w), 'REPLACE')
        chest.add([i], float(w), 'REPLACE')
    return o


def open_face(fig, detail='near'):
    """Shell, raised visor, padding, posts, air mask, straps, microphone lead, hose. At most 6,500 triangles."""
    m, skin = materials(), Skin(fig)
    net = Net(FORM, FACE, NECK)
    lower = [(0, 1), (.72, 1), (.82, .97), (.90, .88), (.96, .72), (1, .50)]
    build = lambda k: open_shell(net, CORNER, 19, ROWS, lower, lambda t, u: 0 * t, m['paint'], few=[0, 3, 6, 9, 12, 15, 18, 20, 22], beyond=.78, cuts=(11, 27), k=k)
    hull, edge = build(1)
    rim = Rim(FORM, edge(60))
    low = np.clip((1.62 - rim.p[:, 2]) / .03, 0, 1)
    pads = rim_lining(skin, rim, (-.0022, -.0075), .003 + .006 * low, .004 + .004 * low, m['liner'])
    strap = chin_strap(m['strap'], [((.086, .048, 1.585), (1, .1, -.3)), ((.076, .068, 1.553), (.8, .1, -.7)), ((.048, .090, 1.531), (.45, .1, -.9)), ((.016, .100, 1.5245), (.1, .1, -1))])
    return [finish('open_face_shell', [hull]), dense('open_face_shell', [build(6)[0]]),
            finish('open_face_trim', [rim.moulding('trim', TRIM, m['trim']), pads, strap, *fittings(m)], detail=1.0),
            finish('open_face_mask', [*mask(skin, m), *harness(m)], detail=1.3),
            finish('open_face_visor', visor(FORM, VISOR, m['visor'], 13, 4, .0105, turn=lambda p: turned(p, RAISED)), detail=1.2), air_hose(m)]


# ---- graphics ---------------------------------------------------------------------------------------------------------

BLUE, NAVY, YELLOW, WHITE = '#0e4bb0', '#0a1d3f', '#f2c40f', '#f1f0ec'


def paint_open_face(c):
    """Blue with a yellow wave from the brow to the nape, white and navy lines."""
    p, n = c.t.p, c.t.n
    c.fill(np.ones(c.t.face.shape), BLUE, rough=.2)
    side = Board(c, (0, 1, 0), (0, 0, 1))
    wave = side.distance(curve([(.26, 1.742), (.17, 1.742), (.09, 1.728), (.02, 1.690), (-.05, 1.655), (-.14, 1.650)], [(-.14, 1.650), (-.14, 1.45)],
                               [(-.14, 1.45), (.26, 1.45)], [(.26, 1.45), (.26, 1.742)]))
    side.fill(wave, YELLOW)
    side.stripe(wave, -.0045, .0045, WHITE)
    side.stripe(wave, .0045, .0066, NAVY)
    flash = side.distance(blade([(.20, 1.722), (.10, 1.705), (.035, 1.662), (-.03, 1.625), (-.12, 1.612)], [.004, .014, .018, .014, 0]))
    side.fill(flash, NAVY)
    top = Board(c, (1, 0, 0), (0, 1, 0), only=(p[..., 2] > 1.74) & (n[..., 2] > .1))
    crown = top.distance(np.array([(.024, .3), (.024, -.2), (-.024, -.2), (-.024, .3)]))
    top.fill(crown, WHITE)
    top.fill(crown, YELLOW, grow=-.006)
    top.stripe(crown, .0022, .0042, NAVY)
    letter(c, 'KEEL', (.110, .036, 1.603), (-.03, 1, -.05), (.2, 0, 1), .056, NAVY, slant=.2, facing=.1)
    letter(c, '42', (0, -.098, 1.700), (1, 0, 0), (0, .08, 1), .064, WHITE, both=False, slant=.12)
    letter(c, 'RADIO', (-.121, .052, 1.652), (0, -1, 0), (-.1, 0, 1), .018, WHITE, both=False, depth=.02)
