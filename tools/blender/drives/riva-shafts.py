"""Riva Aquarama Special 616: inclined shafts, two-leg struts, bronze three-blade propellers and flat rudders (twin).

    node tools/blender/run.mjs tools/blender/drives/riva-shafts.py [-- --no-shots | --shots --only side,astern]

Shaft lines at x .42 and the rudder stock at z 3.79 from the Riva construction drawing. Propeller height from the
calibrated stern photo (riva-188, camera in fleet/aquarama/cameras.json): hubs about .18 to .22 under the keel line,
tips about .34. The drawing does not show the wheels. The shaft runs 12 degrees down aft, so prop, prop_P, prop_blur,
prop_blur_P and outlet have pivots turned 12 degrees about x: their z axis is the shaft, rotation.z spins the wheel.
Wheels turn outwards (assumed). Origin: physics item (.54, .135, 3.573), placed at x .42.
"""
import math

import numpy as np

import hz
from kf.drives.parts import bar, side
from kf.drives.prop import Wheel, blur, nut, propeller
from kf.drives.unit import Unit, args, offset, tint
from kf.helm.geo import Geo, chunk, frame, lathe, loft, near, rot
from kf.helm.node import Node, scene

PLACE = np.array((.42, .135, 3.573))          # hull metres of the root (starboard)
SLOPE = 12.                                   # shaft, degrees down aft
PROP = np.array((.42, -.170, 3.50))           # centre of the wheel
STRUT_Z, STOCK_Z = 3.38, 3.79
HULL_Y = .064                                 # bottom of the hull at x .42 (fleet/aquarama/shape.py, z 2.4 to 4.0)
BRONZE = tint('alloy_bronze', 'riva', '#94703c')
DARK = tint('alloy_bronze', 'aged', '#6e5434')
STEEL = 'alloy_steel'
PLATE = tint('alloy_bronze', 'plate', '#82623a')      # the rudders weather darker than the wheels
RUBBER = tint('alloy_bronze', 'bearing', '#15120f')
AXIS = np.array((0, -math.sin(math.radians(SLOPE)), math.cos(math.radians(SLOPE))))      # down the shaft


def U(x, y, z):
    """Hull metres to unit metres."""
    return np.array((x, y, z), float) - PLACE


def on_shaft(z, x=.42):
    """Point of the shaft line at a station, unit coordinates."""
    return U(x, PROP[1] + (PROP[2] - z) * math.tan(math.radians(SLOPE)), z)


def along(profile, at, mat, seg):
    """Turned part round the shaft. profile: (radius, metres aft of `at`)."""
    return lathe(profile, mat, seg).moved(frame(at, AXIS, (0, 1, 0)))


# ---- shaft and strut -----------------------------------------------------------------------------------------

def shaft():
    hull = (PROP[1] - HULL_Y) / math.tan(math.radians(SLOPE)) + PROP[2]           # where the shaft leaves the bottom
    g = bar(on_shaft(hull - .12), on_shaft(PROP[2]), .016, STEEL, 10, caps=None)
    # shaft log: a flange plate on the bottom with a long boss round the shaft
    g.add(along([(.040, -.10), (.034, .025), (.024, .045), (.017, .045)], on_shaft(hull), DARK, 10))
    plate = [(hull - .13, HULL_Y + .012), (hull + .09, HULL_Y + .012), (hull + .06, HULL_Y - .014), (hull - .09, HULL_Y - .014)]
    return g.add(side([(U(0, y, z)[2], U(0, y, z)[1]) for z, y in plate], .022, .044, DARK, .006, seg=1, bseg=1))


def foil(x, y, z, chord, thick):
    """One cross section of a strut leg, rounded nose forward."""
    u = (-.5, -.36, -.08, .5, -.08, -.36) if near() else (-.5, -.1, .5, -.1)
    v = (0, .42, .5, 0, -.5, -.42) if near() else (0, .5, 0, -.5)
    return [(x + b * thick, y, z + a * chord) for a, b in zip(u, v)]


def skin(sections, mat):
    g = loft(sections, mat, closed=True)
    c = g.chunks[0]
    if np.sum((c.P - c.P.mean(0)) * c.N) < 0:
        g = loft(sections, mat, closed=True, flip=True)
    return g


def strut():
    """Barrel with its bearing and two legs spread up to a palm on the bottom."""
    c = on_shaft(STRUT_Z)
    g = along([(.017, .046), (.025, .050), (.029, .034), (.029, -.040), (.022, -.058), (.016, -.060)], c, BRONZE, 12)
    top = U(.42, HULL_Y + .008, STRUT_Z - .012)[1]
    for k in (-1, 1):
        leg = [foil(c[0] + k * .016, c[1] + .012, c[2], .082, .020), foil(c[0] + k * .046, (c[1] + top) / 2, c[2] - .006, .068, .015),
               foil(c[0] + k * .068, top, c[2] - .012, .088, .019)]
        g.add(skin(leg, BRONZE))
    palm = [(STRUT_Z - .09, HULL_Y + .012), (STRUT_Z + .065, HULL_Y + .012), (STRUT_Z + .045, HULL_Y - .012), (STRUT_Z - .065, HULL_Y - .012)]
    g.add(side([(U(0, y, z)[2], U(0, y, z)[1]) for z, y in palm], .098, .196, BRONZE, .005, seg=1, bseg=1))
    if near():
        g.add(along([(.0215, .0505), (.0165, .0505)], c, RUBBER, 12))
    return g


def flange():
    """Bearing of the rudder stock on the bottom."""
    return lathe([(.040, 0), (.040, .012), (.026, .022), (.017, .030)], DARK, 12).moved(frame(U(.42, HULL_Y + .008, STOCK_Z), (0, -1, 0), (0, 0, 1)))


# ---- rudder --------------------------------------------------------------------------------------------------

def rudder():
    """Flat plate on a stock, a little of its area ahead of the axis."""
    pts = [(3.735, .040, .008), (4.060, .040, .012), (4.072, -.090, .06), (4.030, -.215, .045), (3.790, -.222, .035), (3.728, -.120, .05)]
    g = side([(U(0, y, z)[2], U(0, y, z)[1], r) for z, y, r in pts], .0065, .013, PLATE, .0045, seg=3, bseg=1)
    return g.add(bar(U(.42, HULL_Y + .06, STOCK_Z), U(.42, -.12, STOCK_Z), .017, DARK, 10, caps=None))


# ---- wheels --------------------------------------------------------------------------------------------------

# Blade of the wheels in riva-188: broad and round to the tip. Rows as in kf.drives.prop.
ROUND = [(.20, .17, -.17), (.36, .31, -.31), (.52, .40, -.40), (.68, .43, -.43), (.80, .40, -.40), (.89, .32, -.32), (.95, .23, -.23), (.985, .13, -.13), (1.0, .03, -.03)]


def wheel(hand):
    return Wheel(R=.165, blades=3, pitch=.40, outline=ROUND, hand=hand, rake=8, root=.029, thick=(.010, .0030), wedge=False, camber=.030,
                 cup=.002, turn=180, metal=BRONZE, seg=12, rows=(0, .08, .20, .34, .50, .65, .78, .87, .93, .975, 1), cols=(0, .09, .25, .50, .75, .91, 1),
                 hub=[(.018, .046), (.028, .040, .004), (.033, .0), (.031, -.040, .004), (.017, -.046)])


def stand_in():
    """Bottom and transom of the boat, for the pictures and as a shade on the parts. Not exported."""
    g = Geo()
    za, zb = 1.95, 4.10
    for k in (-1, 1):
        q = [U(0, 0, za), U(k * .96, .146, za), U(k * .93, .137, zb), U(0, 0, zb)]
        n = np.array((k * .15, -1., 0))
        g.add(chunk('gelcoat_white', q, [n / np.linalg.norm(n)] * 4, [[0, 0], [1, 0], [1, 1], [0, 1]], [[0, 1, 2], [0, 2, 3]]))
    t = [U(-.93, .137, zb), U(0, 0, zb), U(.93, .137, zb), U(.90, .55, zb + .18), U(-.90, .55, zb + .18)]
    g.add(chunk('gelcoat_white', t, [(0, -.37, .93)] * 5, [[0, 0]] * 5, [[0, 1, 2], [0, 2, 3], [0, 3, 4]]))
    n = Node('hull')
    n.add(g)
    return scene([n])[0]


def main():
    a = args()
    hz.scene.reset()
    u = Unit('riva-shafts', hp=350, rpm_max=4000, ratio=1.0, length=1.8, mass=60, place=[float(v) for v in PLACE],
             outlet_offset=offset(PROP, (.54, -.044, 4.086)))
    mount = u.mount
    u.mesh(mount, 'gear', lambda: shaft().add(strut()).add(flange()))

    centre, lean = U(*PROP), rot('x', SLOPE)
    for name, hand in (('prop', 1), ('prop_P', -1)):
        w = wheel(hand)
        p = u.pivot(name, mount, centre, lean, blades=w.blades, diameter=round(2 * w.R, 4), hand=hand)
        u.mesh(p, 'wheel' + name[4:], lambda w=w: propeller(w, nut(.018, .044, .024, DARK, .010).painted(BRONZE, 'alloy_polished')), M=np.eye(4))
        b = u.pivot(name.replace('prop', 'prop_blur'), mount, centre, lean)
        u.mesh(b, 'disc' + name[4:], blur(w, 28), M=np.eye(4))
    u.pivot('outlet', mount, centre, lean)

    r = u.pivot('rudder', mount, U(.42, HULL_Y, STOCK_Z))
    u.mesh(r, 'blade', rudder)
    print('TRIS', u.count(), u.root.table())

    hull = stand_in()
    if not a.no_shots:
        # astern: the camera of riva-188 pulled in along its own line of sight
        u.gallery({'side': ((-4.0, -.22, -.33), (0, -.22, -.33), 29), 'astern': ((-.38, .55, 4.2), (0, -.22, -.1), 17),
                   'quarter': ((1.5, -.75, 1.7), (0, -.22, -.25), 36), 'front34': ((-1.3, -.55, -2.3), (0, -.2, -.3), 36)}, a, floor=None)
    if not a.shots:
        u.build(blockers=[hull])


main()
