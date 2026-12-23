"""Off-road helmet with goggles for the rider of the watercraft."""
import numpy as np

import hz
from head_art import Board, blade, curve, letter
from head_lining import chin_strap, neck_roll, port_lining
from head_shell import (Edge, Form, Net, Patch, Skin, around, both, boxed, dense, finish, fill, open_under, plate, polar, ramp, shell, sheet,
                        soften, strap, stud, unit, whole)

# Outline from the side about a point between the ears. Crown 40 mm above the skull, brow lip 60 mm ahead of the forehead,
# chin guard 80 mm ahead of the lips, as on current racing helmets.
FORM = Form(centre=(0, .040, 1.690), width=.1255,
            side=[(0, .179), (9, .1755), (20, .1640), (38, .1450), (56, .1330), (75, .1285), (96, .1305), (116, .1365),
                  (138, .1430), (158, .1435), (180, .1460), (206, .1520), (240, .1720), (270, .2030), (288, .2170), (303, .2380),
                  (312, .2530), (318, .2520), (325, .2400), (331, .2310), (337, .2060), (345, .1900), (353, .1820)],
            power=[(5, 2.25), (90, 2.2), (180, 2.3), (230, 2.4), (270, 2.35), (300, 2.0), (322, 1.75), (336, 1.8), (350, 2.1)])
PORT = [(0, 7.3), (17, 7.2), (38, 7.0), (52, 2.5), (57.3, -10), (54, -22), (40, -28), (22, -27.6), (9.5, -24.6), (0, -21.8)]
NECK = [(180, -36), (155, -37), (131, -39.5), (112, -43), (92, -46.5), (69, -47), (42, -49), (20.5, -49.3), (0, -48.5)]
FRAME, BAND = .014, .017        # width of the moulding round the eye port and of the black band at the neck

# Creases: the air channel between crown and side, and the rear edge of the crown that ends in a spoiler.
UPPER, LOWER, REAR, STEP = .105, .150, .76, .008
CROWN = [(22, 7.2), (45, 35), (90, 41), (128, 38), (149, 28), (156, 9), (156, -14), (155, -37)]
SIDE = [(34, 7.1), (52, 17), (73, 21), (97, 25), (119, 25), (135, 18), (142, 3), (142, -14), (141, -38.2)]
SPOILER = [(180, 9), (168, 10.5), (157, 15), (147, 23)]

HALF = [0, .027, .054, .08, UPPER, UPPER + STEP, .131, LOWER, LOWER + STEP, .18, .202, .224, .246, .268, .29, .32, .35, .38, .41,
        .44, .47, .5]
ROWS = [0, .08, .13, .18, .23, .28, .33, .38, .43, .48, .53, .58, .63, .68, .72, REAR, REAR + .018, .83, .89, .945, 1]

VENT = [(0, .027), (.022, .027), (.036, .019), (.040, .007), (.024, -.016), (.010, -.034), (0, -.036)]
VENT_HOLES = [[(.0035, .021), (.020, .021), (.0315, .0135), (.027, .003), (.0035, .003)],
              [(.0035, -.003), (.0235, -.003), (.0125, -.0185), (.0035, -.0265)]]

# Where the lining meets the face: column of the port and a point near the skin.
FACE = [(0, .000, .150, 1.703), (.08, .045, .139, 1.700), (.13, .066, .112, 1.696), (.18, .075, .092, 1.685),
        (.22, .076, .088, 1.665), (.27, .070, .098, 1.635), (.31, .062, .112, 1.605), (.35, .060, .110, 1.570)]

# Peak, starboard half: middle, two edges of the spine, wing, ridge, lower edge. One line per station from rear to front.
PEAK = [[(0, .116, 1.806), (.024, .115, 1.805), (.032, .114, 1.802), (.066, .108, 1.790), (.100, .098, 1.765), (.119, .082, 1.733)],
        [(0, .150, 1.8125), (.026, .150, 1.811), (.034, .150, 1.803), (.068, .144, 1.795), (.108, .128, 1.779), (.1245, .106, 1.713)],
        [(0, .186, 1.811), (.027, .186, 1.8095), (.036, .186, 1.8015), (.070, .180, 1.794), (.1055, .165, 1.7815), (.1135, .148, 1.7245)],
        [(0, .222, 1.8055), (.028, .221, 1.804), (.037, .220, 1.797), (.068, .215, 1.791), (.099, .202, 1.7815), (.1045, .190, 1.745)],
        [(0, .258, 1.797), (.028, .2565, 1.7955), (.037, .255, 1.789), (.063, .250, 1.785), (.0905, .238, 1.779), (.0935, .230, 1.757)],
        [(0, .286, 1.787), (.027, .284, 1.7855), (.035, .282, 1.780), (.056, .276, 1.777), (.080, .264, 1.7745), (.082, .259, 1.7635)],
        [(0, .298, 1.781), (.025, .2955, 1.7795), (.032, .293, 1.7755), (.050, .2865, 1.773), (.071, .276, 1.771), (.0725, .2735, 1.7655)]]

EYES = 1.664
# Goggles, starboard half, along the bend of the face and above the eyes. The corners are rounded afterwards.
LENS = [(0, .0355), (.058, .0365), (.0855, .026), (.0955, .008), (.092, -.015), (.073, -.0385), (.036, -.0425), (.0185, -.0245), (0, -.0215)]
STRAP = [(47, -11), (56, -11), (66, -10.6), (95, -9.5), (140, -7.5), (180, -6.5), (220, -7.5), (265, -9.5), (294, -10.6),
         (304, -11), (313, -11)]
STRAP_LIFT = [-.003, .0010, .0008, .0008, .0008, .0008, .0008, .0008, .0008, .0010, -.003]


def materials():
    m = hz.materials.pbr
    return dict(paint=m('paint_shell', '#e8e8e6', 0, .25), frame=m('plastic_frame', '#17181a', 0, .42),
                band=m('rubber_band', '#131315', 0, .62), vent=m('plastic_vent', '#1d1e21', 0, .38),
                mesh=m('plastic_mesh', '#0a0a0b', 0, .8), liner=m('fabric_liner', '#26282c', 0, .92),
                pad=m('foam_pad', '#2e3034', 0, .95), under=m('plastic_peak', '#141517', 0, .5),
                dial=m('alloy_dial', '#8e9196', 1, .38), strap=m('fabric_webbing_strap', '#1a1a1c', 0, .85),
                goggle=m('plastic_goggle', '#101113', 0, .3), foam=m('foam_face', '#202124', 0, .95),
                belt=m('paint_strap', '#e8e8e6', 0, .85),
                lens=m('visor_mirror', '#f26a22', 1, .10, alpha=.9, alpha_mode='BLEND'))


def relief(t, s):
    """Height of the sculpted panels above the fair form."""
    u = np.minimum(s, 1 - s)
    channel = ramp(u, UPPER, UPPER + STEP) - ramp(u, LOWER, LOWER + STEP)
    crown, front, rear = 1 - ramp(u, UPPER, UPPER + STEP), ramp(t, .04, .16), 1 - ramp(t, REAR, REAR + .018)
    return front * rear * (crown * (.001 + .004 * ramp(t, .45, .76)) - .0055 * channel) - .0045 * (1 - rear) * (1 - ramp(u, LOWER, .2)) * (1 - ramp(t, .86, .94))


def body(net, m, k=1):
    """The painted shell. The face under the spoiler is dark: there the air of the channels leaves."""
    step = ROWS.index(REAR)
    return shell(net, HALF, ROWS, FRAME, BAND, relief, m['paint'], m['mesh'], few=[*range(0, len(ROWS), 3), len(ROWS) - 1],
                 cuts=(UPPER, LOWER + STEP, .5), creases=((UPPER, UPPER + STEP, LOWER, LOWER + STEP), (step, step + 1)),
                 slot=lambda r, u: int(r == step and u < UPPER), k=k)


def mouth_vent(hull, m):
    """A shield with four openings into the chin guard. The shell is really open behind it."""
    front = Patch(FORM, polar(0, -33.4))
    outline = whole(VENT)
    open_under(hull, front, whole([(x * .93, y * .93) for x, y in VENT]), .011)
    holes = [soften(h, .0025) for h in VENT_HOLES]
    holes += [[(-x, y) for x, y in h] for h in holes]
    return plate('mouth_vent', front, outline, .006, .0016, m['vent'], holes=holes, step=0, base=-.002, floor=m['mesh'], floor_lift=-.011)


def inside_of(net, skin, m):
    """Moulding round the eye port with the padding behind it, neck band, cheek pads and neck roll."""
    s = around(HALF)
    port, neck = Edge(net, s), Edge(net, s, neck=True)
    frame = port.moulding('port_frame', [(FRAME, 0), (FRAME - .0012, -.0022), (.0015, -.0014), (-.0015, -.0045), (-.004, -.022)], m['frame'])
    band = neck.moulding('neck_band', [(BAND, 0), (BAND - .0012, .002), (.001, .002), (-.0012, -.0005), (-.001, -.012)], m['band'])
    lining = port_lining(net, skin, s, port.at(-.004, -.022), neck.at(-.001, -.012), .351, m['liner'], goals=FACE)
    roll = neck_roll(skin, neck, (-.001, -.012), [(0, .008), (.05, .008), (.12, .013), (.2, .015), (.3, .012), (.351, .001)], .351, m['pad'])
    return [frame, band, lining, roll]


def peak(m, k=1):
    """Sun peak on two pivots, with windows between spine and wings; dark underside."""
    rows = [np.array(r) for r in PEAK]
    rows[0] = FORM.at(FORM.toward(rows[0]), .006)
    lf = hz.loft.loft([[tuple(p) for p in r] for r in rows], name='peak', samples_u=1, samples_v=k, mirror_x=True,
                      materials=[m['paint'], m['under']])
    o = lf.obj
    hz.scene.apply_modifiers(o)
    half = 5 * k * (len(rows) - 1)              # faces of the starboard half: five across, k per station along
    gone = {f + s * half for r in range(k, 3 * k) for f in (r * 5 + 2,) for s in (0, 1)}
    bm = hz.mesh.bm_of(o)
    bm.faces.ensure_lookup_table()
    for f in [bm.faces[i] for i in sorted(gone)]:
        bm.faces.remove(f)
    hz.mesh.write(bm, o)
    thick = hz.hardsurface.solidify(o, .0032)
    thick.material_offset, thick.material_offset_rim = 1, 0
    hz.hardsurface.bevel(o, .0013, segments=1 if k == 1 else 3, angle=28)
    hz.hardsurface.weighted_normal(o)
    o.data.shade_smooth()
    boxed(o)
    corners = [rows[0][4], rows[0][5], rows[1][5], rows[1][4]]
    at = .18 * corners[0] + .30 * corners[1] + .30 * corners[2] + .22 * corners[3]
    out = unit(np.cross(corners[3] - corners[1], corners[2] - corners[0]))
    out = out if out[0] > 0 else -out
    dial = stud('peak_dial', at, out, [(-.002, .013), (.0040, .013), (.0055, .0112), (.0055, 0)], m['dial'])
    return [o, *both(dial)]


class Bow:
    """Front of the goggles, a sheet bent round the face. Drawing coordinates: along the bend, above the eyes."""
    y, radius, drop = .1915, .110, .24

    def at(self, q, lift=0.0):
        q = np.asarray(q, float)
        turn, z = q[..., 0] / self.radius, q[..., 1]
        p = np.stack([self.radius * np.sin(turn), self.y - self.radius * (1 - np.cos(turn)) - z * z / (2 * self.drop), EYES + z], -1)
        return p + lift * unit(np.stack([np.sin(turn), np.cos(turn), z / self.drop], -1))


def goggle_rings(k):
    """Outline of the lens and its outward direction, both in the drawing plane of the goggles."""
    lens = np.array(soften(whole(LENS), .011, 2 * k))
    ahead = np.roll(lens, -1, 0) - np.roll(lens, 1, 0)
    return lens, unit(np.stack([-ahead[:, 1], ahead[:, 0]], -1))


def goggle_frame(m, k=1):
    """Frame with a chamfered face and a raised lip round the lens."""
    bow, (lens, out) = Bow(), goggle_rings(k)
    section = [(.0095, -.020), (.0112, -.0035), (.0086, .0022), (.0024, .0036), (0, .0002)]
    n = len(lens)
    return sheet('goggle_frame', [bow.at(lens + e * out, h) for e, h in section], m['goggle'], face='keep', cuts=(0, n // 2),
                 creases=((), (1, 2, 3)) if k == 1 else ((), ()))


def outrigger(m):
    """Arm from the frame to the strap, with a slot."""
    bow, tip = Bow(), FORM.at(polar(*STRAP[0]), .0005)
    lines = [bow.at((.1045, 0), -.0125), bow.at((.1165, 0), -.0125), .35 * bow.at((.1165, 0), -.0125) + .65 * tip, tip + [.0008, -.004, 0]]
    high = [(-.0245, .0245), (-.0245, .0245), (-.0235, .0235), (-.0225, .0225)]
    rows = [[p + [0, 0, z] for z in (lo, lo + .0075, hi - .0075, hi)] for p, (lo, hi) in zip(lines, high)]
    o = sheet('outrigger', rows, m['goggle'], closed=False, face='keep')
    bm = hz.mesh.bm_of(o)
    bm.faces.ensure_lookup_table()
    bm.faces.remove(bm.faces[4])
    hz.mesh.write(bm, o)
    if hz.mesh.Vector((1, .3, 0)).dot(o.data.polygons[0].normal) < 0:
        hz.mesh.flip(o)
    hz.hardsurface.solidify(o, .0045)
    hz.hardsurface.bevel(o, .0009, segments=1, angle=40)
    hz.hardsurface.weighted_normal(o)
    return boxed(o)


def goggles(skin, m):
    """Frame, face foam, outriggers and strap; the lens is a part of its own."""
    bow, (lens, out) = Bow(), goggle_rings(1)
    back = bow.at(lens + .0085 * out, -.020)
    touch = np.array([q - .002 * n for q, n in (skin.near(p) for p in bow.at(lens + .0045 * out, -.034))])
    middle = back + .5 * (touch - back) + .0035 * unit(back - bow.at(lens, -.020))
    foam = sheet('goggle_foam', [touch, middle, back], m['foam'], face='keep', cuts=(0, len(lens) // 2))
    co, tris = fill([lens], .024)
    ccw = lambda t: np.cross(co[t[1]] - co[t[0]], co[t[2]] - co[t[0]]) > 0
    glass = hz.mesh.from_pydata('motocross_lens', bow.at(co, .0004), [t[::-1] if ccw(t) else t for t in tris], materials=[m['lens']],
                                smooth=True)
    hz.uv.ensure_uv(glass)
    glass['unwrap'] = True
    band = strap('goggle_strap', FORM, STRAP, STRAP_LIFT, .044, m['belt'], n=27)
    return [goggle_frame(m), foam, band, *both(outrigger(m))], glass


CHIN_STRAP = [((.084, .040, 1.578), (1, .1, -.4)), ((.076, .062, 1.553), (.8, .1, -.7)), ((.050, .088, 1.533), (.45, .1, -.9)),
              ((.018, .100, 1.5255), (.1, .1, -1))]


def motocross(fig, detail='near'):
    """Shell, peak, chin guard, neck roll, strap, goggles. At most 5,000 triangles."""
    m, skin = materials(), Skin(fig)
    net = Net(FORM, PORT, NECK).lead(CROWN, column=UPPER).lead(SIDE, column=LOWER).lead(SPOILER, row=REAR)
    hull = body(net, m)
    vent = mouth_vent(hull, m)
    parts, glass = goggles(skin, m)
    return [finish('motocross_shell', [hull, *peak(m)]), dense('motocross_shell', [body(net, m, 6), *peak(m, 4)]),
            finish('motocross_trim', [vent, *inside_of(net, skin, m), chin_strap(m['strap'], CHIN_STRAP)], detail=1.0),
            finish('motocross_goggles', parts, detail=1.4), dense('motocross_goggles', [goggle_frame(m, 4)]),
            finish('motocross_lens', [glass], detail=1.4)]


# ---- graphics ---------------------------------------------------------------------------------------------------------

WHITE, BLACK, RED, SILVER, TEAM = '#eceae5', '#0d0e11', '#d3201a', '#aeb4bd', '#ffffff'


def paint_motocross(c):
    """White and black with a rising blade in the colour of the boat. The strap is told from the shell by its height."""
    lift = FORM.height(c.t.p)
    belt = (lift > .0011) & (lift < .005) & (np.abs(c.t.p[..., 2] - 1.668) < .028)
    if belt[c.t.inside].mean() > .2:
        paint_belt(c)
    else:
        paint_shell(c, lift)


def paint_belt(c):
    """Woven strap with two lines in team colour and the name five times round."""
    c.fill(np.ones(c.t.face.shape), '#121315', rough=.9)
    middle = np.interp(np.abs(np.degrees(np.arctan2(c.t.p[..., 0], c.t.p[..., 1] - FORM.c[1]))), [47, 95, 180], [1.6635, 1.669, 1.6735])
    off = np.abs(c.t.p[..., 2] - middle)
    c.fill(((off > .0155) & (off < .0190)), TEAM, rough=.85, accent=1)
    for azimuth in (77, 129, 180, 231, 283):
        a = np.radians(azimuth)
        letter(c, 'KEEL 42', FORM.at(polar(azimuth, -8)) * [1, 1, 0] + [0, 0, np.interp(abs(azimuth - 180), [0, 85, 133], [1.6735, 1.669, 1.6635])],
               (-np.cos(a), np.sin(a), 0), (0, 0, 1), .078, '#f0eee8', both=False, depth=.03, rough=.8, slant=.18)


def paint_shell(c, lift):
    p, n = c.t.p, c.t.n
    c.fill(np.ones(c.t.face.shape), WHITE, rough=.22)
    peak = (lift > .0058) & (p[..., 2] > 1.70) & (p[..., 1] > .07)
    side = Board(c, (0, 1, 0), (0, 0, 1), only=~peak)
    field = side.distance(curve([(-.15, 1.745), (-.06, 1.724), (.03, 1.682), (.10, 1.634), (.16, 1.588), (.26, 1.553)], [(.26, 1.553), (.26, 1.44)],
                                [(.26, 1.44), (-.15, 1.44)], [(-.15, 1.44), (-.15, 1.745)]))
    side.fill(field, BLACK)
    side.stripe(field, -.0125, -.0085, RED)
    rise = side.distance(blade([(.262, 1.563), (.165, 1.607), (.100, 1.658), (.030, 1.707), (-.05, 1.744), (-.122, 1.768)],
                               [.008, .022, .031, .031, .022, 0]))
    side.fill(rise, TEAM, accent=1)
    side.stripe(rise, .0006, .0024, SILVER, metal=.6, rough=.3)
    top = Board(c, (1, 0, 0), (0, 1, 0), only=~peak & (p[..., 2] > 1.7185) & (lift > -.003))
    half = [(.052, .24), (.041, .11), (.031, .01), (.027, -.06), (.027, -.16)]
    crown = top.distance(curve(half, [half[-1], (-.027, -.16)], [(-x, y) for x, y in half[::-1]], [(-.052, .24), (.052, .24)]))
    top.fill(crown, BLACK)
    top.stripe(crown, .0035, .0085, TEAM, accent=1)
    duct = (lift < -.0024) & (p[..., 2] > 1.69) & ~peak
    c.fill(duct, '#0b0c0e', rough=.45)
    paint_peak(c, peak)
    letter(c, 'KEEL', (.090, .138, 1.580), (-.36, .86, -.36), (.18, .30, .93), .066, WHITE, slant=.2, facing=.1)
    letter(c, '42', (0, -.076, 1.776), (1, 0, 0), (0, .66, .75), .046, WHITE, both=False, slant=.15)
    letter(c, 'KEEL 42', (0, -.106, 1.634), (1, 0, 0), (0, -.1, 1), .060, WHITE, both=False, slant=.15)


def paint_peak(c, peak):
    """Spine in team colour, black flanks with the name, a dark tip."""
    p = c.t.p
    c.fill(peak, WHITE, rough=.24)
    top = Board(c, (1, 0, 0), (0, 1, 0), only=peak)
    spine = top.distance(curve([(.0265, .10), (.0265, .20), (.026, .262), (0, .285)], [(0, .285), (-.026, .262), (-.0265, .20), (-.0265, .10)], [(-.0265, .10), (.0265, .10)]))
    top.fill(spine, TEAM, accent=1)
    ridge = np.interp(p[..., 1], [.08, .128, .165, .202, .238, .264, .276], [.092, .108, .1055, .099, .0905, .080, .071])
    drop = np.interp(p[..., 1], [.08, .128, .165, .202, .238, .264, .276], [1.758, 1.779, 1.7815, 1.7815, 1.779, 1.7745, 1.771])
    flank = peak & (p[..., 2] < drop + .0005) & (np.abs(p[..., 0]) > ridge - .004)
    c.fill(flank, BLACK, rough=.3)
    letter(c, 'KEEL', (.110, .166, 1.758), (-.12, .98, .06), (-.1, -.06, 1), .050, WHITE, slant=.2, depth=.012, facing=.4)
    letter(c, '42', (0, .232, 1.803), (1, 0, 0), (0, 1, -.15), .034, WHITE, both=False, slant=.15, depth=.02)
