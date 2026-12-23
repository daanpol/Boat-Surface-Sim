"""Sea-Doo RXP-X 325: jet pump under the transom, 161 mm four-blade impeller, steering nozzle, iBR reverse gate.

    node tools/blender/run.mjs tools/blender/drives/seadoo-jet.py [-- --no-shots | --shots --only stern34,side]

The black slotted shroud embossed iBR of pwc-064 is the reverse gate itself, so it is all on the gate node. It is drawn
raised (ahead): rotation.x positive drops it behind the nozzle, about 48 degrees is full astern. nozzle: rotation.y.
Ride plate, grate, pump and nozzle are on no photo of the dossier and are estimates. Impeller hand -1 (counter-
clockwise from astern) is from memory. Origin: physics item (0, .10, 1.659), outlet at the nozzle exit (0, .10, 1.839).
"""
import math

import numpy as np

import hz
from kf.drives.parts import bar, both, plan, side
from kf.drives.prop import Wheel, blur, propeller
from kf.drives.unit import Unit, args, offset, tint
from kf.helm.geo import Geo, chunk, frame, lathe, loft, move, near, rbox, rot, tube
from kf.helm.node import Node, scene

PLACE = np.array((0., .10, 1.659))
AXIS_Y = .10                                  # pump shaft
IMPELLER_Z, HINGE_Z, STEER_Z, EXIT_Z = 1.575, 1.730, 1.757, 1.839
PLASTIC = 'plastic_satin_black'
RAISED = tint(PLASTIC, 'emboss', '#303236')
CAST = 'alloy_cast'
PAINTED = tint(CAST, 'black', '#2a2c2f', .5)          # the pump castings
STEEL = tint(CAST, 'steel', '#8d9194', .3)


def U(x, y, z):
    """Hull metres to unit metres."""
    return np.array((x, y, z), float) - PLACE


def turned(profile, mat, seg):
    """Ring round the pump axis. profile: (radius, hull z)."""
    return lathe([(r, z - PLACE[2]) for r, z in profile], mat, seg).moved(move(*U(0, AXIS_Y, PLACE[2])))


# ---- ride plate and grate ------------------------------------------------------------------------------------

def plate():
    z = PLACE[2]
    g = plan([(0, 1.315 - z), (.125, 1.315 - z, .01), (.125, 1.60 - z), (.100, 1.685 - z, .015), (0, 1.685 - z)], U(0, -.004, 0)[1], .012, CAST, .003, seg=1, bseg=1)
    # intake grate: two rails, three tines that run aft into the plate
    for x in (-.112, .112):
        g.add(rbox(.022, .014, .36, CAST, .003, seg=1, bseg=1, back=True).moved(move(*U(x, -.009, .955))))
    for x in (-.056, 0, .056):
        g.add(tube([U(x, .004, .965), U(x, -.013, 1.05), U(x, -.013, 1.22), U(x, -.006, 1.33)], .0065, STEEL, 6))
    g.add(rbox(.246, .014, .045, CAST, .003, seg=1, bseg=1, back=True).moved(move(*U(0, -.007, .93))))
    return g


# ---- pump ----------------------------------------------------------------------------------------------------

def pump():
    """Wear ring, stator housing and venturi, hollow so that the impeller shows from astern."""
    g = turned([(.093, 1.47), (.097, 1.50), (.097, 1.635), (.104, 1.64), (.104, 1.695), (.092, 1.70), (.066, 1.766), (.056, 1.766),
                (.083, 1.685), (.0825, 1.62)], PAINTED, 18)
    g.add(turned([(.0825, 1.62), (.0815, 1.53), (.084, 1.47), (.093, 1.47)], STEEL, 18))
    if not near():
        return g
    for a in range(4):                                                            # stator vanes
        M = move(*U(0, AXIS_Y, 0)) @ rot('z', 45 + 90 * a)
        g.add(rbox(.060, .005, .055, PAINTED, .001, seg=1, bseg=1, back=True).moved(M @ move(.052, 0, 1.625 - PLACE[2])))
    g.add(turned([(0, 1.70), (.014, 1.68), (.024, 1.645), (.024, 1.615), (0, 1.615)][::-1], PAINTED, 10))
    for x in (-1, 1):                                                             # arms that carry the gate
        g.add(bar(U(x * .088, AXIS_Y, HINGE_Z - .04), U(x * .150, AXIS_Y, HINGE_Z), .016, PAINTED, 8))
        g.add(bar(U(x * .140, AXIS_Y, HINGE_Z), U(x * .183, AXIS_Y, HINGE_Z), .011, STEEL, 8))
    return g


def nozzle():
    g = turned([(.060, 1.748), (.064, 1.762), (.064, 1.785), (.056, EXIT_Z), (.048, EXIT_Z), (.051, 1.79), (.055, 1.748)], PAINTED, 16)
    if not near():
        return g
    for y in (-.064, .064):                                                       # steering pins
        g.add(bar(U(0, AXIS_Y + y - .012, STEER_Z), U(0, AXIS_Y + y + .012, STEER_Z), .011, STEEL, 8))
    arm = [(.052, STEER_Z + .01), (.108, STEER_Z - .012), (.108, STEER_Z + .012), (.056, STEER_Z + .045)]
    return g.add(plan([(x, z - PLACE[2]) for x, z in arm] + [(.04, STEER_Z + .03 - PLACE[2])], U(0, AXIS_Y + .006, 0)[1], .012, PAINTED, 0, back=True))


# ---- reverse gate --------------------------------------------------------------------------------------------

HALF = .175                                                  # half width of the gate
# Side view of its skin, (z, y): roof, the upper rear face with the emboss, the lip under the slots.
ROOF = [(1.728, .236), (1.775, .268), (1.830, .283), (1.862, .274), (1.876, .252), (1.881, .227)]
LIP = [(1.881, .187), (1.879, .170), (1.868, .162)]
SLOTS = (LIP[0][1], ROOF[-1][1])


def bow(x):
    """The rear face is rounded in plan, the corners come forward."""
    return -.028 * (abs(x) / HALF) ** 4


def point(x, z, y):
    return U(x, y - .012 * (abs(x) / HALF) ** 6, z + bow(x))


def strip(profile, xs, depth=.007):
    """A piece of the gate skin with its inner face."""
    def face(inset, out):
        g = loft([[point(x, z - inset, y - inset) for z, y in profile] for x in xs], PLASTIC)
        c = g.chunks[0]
        if np.sum(c.N @ np.array((0, .5, 1.))) * out < 0:
            g = loft([[point(x, z - inset, y - inset) for z, y in profile] for x in xs], PLASTIC, flip=True)
        return g
    return face(0, 1).add(face(depth, -1))


def rear_z(y):
    pts = sorted([(y_, z_) for z_, y_ in ROOF[2:]] + [(y_, z_) for z_, y_ in LIP])
    return float(np.interp(y, *zip(*pts)))


def stroke(points, r=.0028):
    """Raised line of the emboss on the rear face, points (x, y)."""
    return tube([point(x, rear_z(y) + .001, y) for x, y in points], r, RAISED, 4)


def emboss():
    lo, hi, mid = .232, .262, .247
    g = stroke([(-.090, lo), (-.090, .252)]).add(stroke([(-.090, .259), (-.090, hi + .001)]))
    for x, leg in ((-.070, False), (-.030, True)):
        g.add(stroke([(x, lo), (x, hi), (x + .022, hi), (x + .028, .255), (x + .020, mid), (x, mid)]))
        g.add(stroke([(x + .014, mid), (x + .030, lo)] if leg else [(x + .020, mid), (x + .029, .240), (x + .022, lo), (x, lo)]))
    return g


def gate():
    n = 9 if near() else 5
    xs = [HALF * math.sin(a) for a in np.linspace(-math.pi / 2, math.pi / 2, n)]
    g = strip(ROOF if near() else ROOF[::2] + ROOF[-1:], xs).add(strip(LIP, xs))
    g.add(strip([(1.881, SLOTS[1]), (1.881, SLOTS[0])], [.100, .135, .160, HALF]))       # solid corner with the warning
    g.add(strip([(1.881, SLOTS[1]), (1.881, SLOTS[0])], [-HALF, -.160]))
    for x in np.linspace(-.138, .083, 7 if near() else 4):                                # slats, raked like the moulding
        h = SLOTS[1] - SLOTS[0]
        g.add(rbox(.015, h * 1.10, .008, PLASTIC, .001, seg=1, bseg=1).moved(move(*point(x, 1.873, sum(SLOTS) / 2)) @ rot('z', 17)))
    cheek = [(1.712, .085), (1.752, .078), (1.800, .150), (1.860, .160), (1.858, .265), (1.800, .270), (1.728, .236), (1.708, .130)]
    g.add(both(side([(z - PLACE[2], y - PLACE[1]) for z, y in cheek], HALF - .001, .010, PLASTIC, .004, seg=1, bseg=1)))
    if not near():
        return g
    g.add(emboss())
    sticker = [point(x, 1.8825, y) for x, y in ((.112, .190), (.146, .190), (.127, .222))]
    return g.add(chunk('plastic_yellow', sticker, [(0, 0, 1)] * 3, [[0, 0], [1, 0], [.5, 1]], [[0, 1, 2]]))


# ---- impeller ------------------------------------------------------------------------------------------------

def wheel():
    """Ducted blades: wide to the tip, which runs close to the wear ring."""
    return Wheel(R=.0805, blades=4, pitch=.17, hand=-1, rake=0, root=.028, thick=(.0050, .0022), wedge=False, camber=.035, cup=0,
                 outline=[(.36, .50, -.50), (.55, .68, -.68), (.75, .76, -.76), (.90, .74, -.74), (1.0, .62, -.62)], metal=STEEL,
                 rows=(0, .22, .48, .74, 1), cols=(0, .2, .5, .8, 1), seg=10,
                 hub=[(.012, .040), (.022, .028), (.029, .0), (.029, -.038), (.014, -.052)])


def stand_in():
    """Stern of the hull for the pictures and as a shade on the parts. Not exported."""
    rows = [(0, 0, 1.662), (.42, .145, 1.662), (.50, .20, 1.678), (.55, .30, 1.515), (.55, .46, 1.66)]        # x, y, z of the stern
    g = Geo()
    for k in (-1, 1):
        aft = [U(k * x, y, z) for x, y, z in rows]
        fore = [U(k * x, y, .55) for x, y, z in rows]
        for i in range(len(rows) - 1):
            q = [fore[i], aft[i], aft[i + 1], fore[i + 1]]
            n = np.cross(q[1] - q[0], q[3] - q[0]) * -k
            g.add(chunk('gelcoat_grey', q, [n / np.linalg.norm(n)] * 4, [[0, 0], [1, 0], [1, 1], [0, 1]], [[0, 1, 2], [0, 2, 3]]))
    centre = [U(0, y, z) for x, y, z in rows]
    for k in (-1, 1):
        for i in range(len(rows) - 1):
            a, b = U(k * rows[i][0], rows[i][1], rows[i][2]), U(k * rows[i + 1][0], rows[i + 1][1], rows[i + 1][2])
            g.add(chunk('gelcoat_grey', [centre[i], a, b, centre[i + 1]], [(0, 0, 1)] * 4, [[0, 0], [1, 0], [1, 1], [0, 1]], [[0, 1, 2], [0, 2, 3]]))
    n = Node('hull')
    n.add(g)
    return scene([n])[0]


def main():
    a = args()
    hz.scene.reset()
    u = Unit('seadoo-jet', hp=325, rpm_max=8250, ratio=1.0, length=.95, mass=35, place=[float(v) for v in PLACE],
             outlet_offset=offset(PLACE + U(0, AXIS_Y, EXIT_Z), (0, .10, 1.839)))
    mount = u.mount
    u.mesh(mount, 'pump', lambda: plate().add(pump()))

    w = wheel()
    hub = U(0, AXIS_Y, IMPELLER_Z)
    p = u.pivot('prop', mount, hub, blades=w.blades, diameter=round(2 * w.R, 4), hand=w.hand)
    u.mesh(p, 'wheel', lambda: propeller(w).moved(move(*hub)))
    b = u.pivot('prop_blur', mount, hub)
    u.mesh(b, 'disc', blur(w, 20).moved(move(*hub)))

    n = u.pivot('nozzle', mount, U(0, AXIS_Y, STEER_Z))
    u.mesh(n, 'jet', nozzle)
    u.pivot('outlet', n, U(0, AXIS_Y, EXIT_Z))
    r = u.pivot('gate', mount, U(0, AXIS_Y, HINGE_Z))
    u.mesh(r, 'bucket', gate)
    print('TRIS', u.count(), u.root.table())

    hull = stand_in()
    if not a.no_shots:
        u.gallery({'stern34': ((.75, .85, 1.55), (0, .06, .12), 25), 'side': ((-3.0, .05, -.15), (0, .05, -.15), 22),
                   'astern': ((0, .12, 2.2), (0, .06, 0), 20), 'low': ((-.9, -.55, 1.25), (0, .02, -.05), 34)}, a, floor=None)
    if not a.shots:
        u.build(blockers=[hull])


main()
