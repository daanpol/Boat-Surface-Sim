"""vehicles.bin - what drives over the bridges and stands in the pits and on the parking places.

    run.mjs tools/blender/structures/vehicles.py                    export
    run.mjs tools/blender/structures/vehicles.py -- cars | trucks   pictures from near
    run.mjs tools/blender/structures/vehicles.py -- levels          all levels in a row

Sizes from the makers' data sheets of common models of 2020 to 2024 (see the log). Front at -z, wheels on y = 0.
"""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from st import *  # noqa: E402,F401,F403
from carkit import *  # noqa: E402,F401,F403

SEDAN = dict(L=4.885, W=1.84, axle=.965, wheelbase=2.825, tyre=.335, arch=.375, sill=.205,
             belt=[(0, .665), (.10, .70), (.4, .76), (.9, .845), (1.5, .925), (2.5, .955), (3.6, .985), (4.3, 1.03), (4.7, 1.045), (4.885, 1.0)],
             nose=[(.16, .10), (.30, .02), (.45, 0), (.60, .025), (.70, .08), (.80, .14)], tail=[(.22, .13), (.40, .03), (.60, 0), (.85, .02), (.98, .05), (1.05, .10)],
             cabin=dict(cowl=(1.33, 1.64), screen=(2.10, 2.24), rear=(3.42, 3.34), back=(4.24, 4.08), roof=(1.445, 1.385, .03), foot=.80, rail=.575))
SUV = dict(L=4.60, W=1.855, axle=.93, wheelbase=2.69, tyre=.365, arch=.42, sill=.27,
           belt=[(0, .80), (.10, .86), (.4, .945), (.9, 1.02), (1.4, 1.07), (3.0, 1.10), (4.2, 1.14), (4.6, 1.13)],
           nose=[(.22, .12), (.36, .03), (.55, 0), (.75, .02), (.86, .07), (.95, .13)], tail=[(.28, .10), (.45, .01), (.65, 0), (.9, .04), (1.12, .09), (1.2, .12)],
           cabin=dict(cowl=(1.20, 1.46), screen=(1.86, 2.02), rear=(4.14, 4.04), back=(4.47, 4.32), roof=(1.69, 1.615, .045), foot=.825, rail=.64))
PICKUP = dict(L=5.885, W=2.03, axle=.95, wheelbase=3.68, tyre=.405, arch=.465, sill=.44,
              belt=[(0, 1.03), (.10, 1.10), (.5, 1.17), (1.3, 1.22), (2.5, 1.25), (3.75, 1.27), (5.7, 1.30), (5.885, 1.29)],
              nose=[(.40, .06), (.55, 0), (.75, .015), (1.0, .03), (1.1, .07), (1.2, .12)], tail=[(.45, 0), (.60, .0), (.72, .03), (1.3, .05)],
              side=[(0, .955), (.10, .985), (.35, .998), (.6, 1.0), (.8, .995), (.93, .985), (1.0, .965)],
              front=[(0, 0), (.40, .004), (.68, .020), (.84, .060), (.93, .12), (.98, .20), (1.0, .40)], rear=[(0, 0), (.50, .002), (.80, .010), (.93, .035), (.98, .09), (1.0, .36)],
              cabin=dict(cowl=(1.40, 1.64), screen=(2.02, 2.16), rear=(3.62, 3.56), back=(3.76, 3.74), roof=(1.955, 1.885, .03), foot=.90, rail=.75))
VAN = dict(L=5.98, W=2.06, axle=1.02, wheelbase=3.75, tyre=.356, arch=.415, sill=.30,
           belt=[(0, .92), (.10, 1.0), (.4, 1.11), (.9, 1.22), (1.2, 1.27), (5.98, 1.27)],
           nose=[(.24, .10), (.40, .02), (.6, 0), (.85, .03), (1.0, .10), (1.15, .18)], tail=[(.30, 0), (.50, 0), (.62, .03), (1.3, .03)],
           side=[(0, .96), (.12, .99), (.4, 1.0), (1.0, .995)], rear=[(0, 0), (.60, .002), (.88, .008), (.96, .03), (.99, .07), (1.0, .36)],
           cabin=dict(cowl=(.84, 1.04), screen=(1.62, 1.82), rear=(5.90, 5.88), back=(5.95, 5.92), roof=(2.53, 2.42, .03), foot=1.024, rail=.88))
SPORTS = dict(L=4.52, W=1.86, axle=1.0, wheelbase=2.45, tyre=.348, arch=.38, sill=.165,
              belt=[(0, .56), (.12, .64), (.5, .79), (.95, .87), (1.6, .865), (2.6, .87), (3.3, .905), (3.9, .90), (4.3, .83), (4.52, .76)],
              nose=[(.14, .08), (.28, 0), (.42, .03), (.56, .13), (.66, .22)], tail=[(.18, .14), (.36, .02), (.55, 0), (.74, .03), (.84, .10), (.95, .2)],
              plan=[(0, .90), (.7, .965), (1.0, .975), (1.6, .950), (2.5, .960), (3.4, 1.0), (4.0, .99), (4.52, .93)],
              cabin=dict(cowl=(1.28, 1.60), screen=(1.98, 2.16), rear=(2.72, 2.78), back=(4.02, 3.60), roof=(1.30, 1.225, .02), foot=.745, rail=.545, foot2=.60, rail2=.50))


def common(b, doors, handles):
    """Shut lines and handles."""
    if b.level == 0:
        for u, lo, hi in doors:
            b.line(u, lo, hi)
        for u, y in handles:
            b.on([b.flank(u), b.flank(u + .16)], y, y + .028, TRIM, .012)
    return b


def sedan(lv):
    b = Body(SEDAN, lv).tub().under()
    b.deck('nose', 1.75, [(0, 0), (.3, .03), (1.0, .075), (1.7, .07)]).deck(3.95, 'tail', [(3.9, .02), (4.4, .03), (4.8, .015)])
    b.cabin([(0, .93, .05, .90), (1.09, 1.44, .05, .90), (1.44, 1.475, .05, .90, TRIM), (1.475, 1.86, .05, .90), (2.10, 3, .05, .90)])
    common(b, [(1.70, .27, .92), (2.60, .24, .95), ((3.33, 3.40, 3.62), .60, .985)], [(2.28, .80), (3.28, .825)])
    if lv < 2:
        b.on([b.nose(.56), b.nose(.80), b.nose(.94), b.flank(.62)], [.585, .60, .635, .70], [.640, .675, .715, .765], TRIM, .003)
        b.on([b.nose(.60), b.nose(.80), b.nose(.94), b.flank(.55)], [.598, .615, .650, .70], [.632, .665, .702, .745], LAMP, .006)
        b.on([b.nose(0), b.nose(.30), b.nose(.52)], [.36, .36, .40], [.54, .54, .52], TRIM, .004)
        b.on([b.nose(0), b.nose(.35), b.nose(.62)], [.225, .225, .24], [.31, .31, .31], TRIM, .004)
        b.on([b.tail(.55), b.tail(.80), b.tail(.94), b.flank(4.42)], [.80, .80, .82, .85], [.885, .895, .925, .945], RED, .005)
        b.on([b.tail(0), b.tail(.18)], .70, .81, PLATE, .006), b.on([b.nose(0), b.nose(.18)], .40, .50, PLATE, .009)
        b.on([b.tail(0), b.tail(.5), b.tail(.8)], [.26, .26, .30], [.36, .36, .38], TRIM, .004)
    else:
        b.on([b.nose(.6), b.nose(.95)], .60, .70, LAMP), b.on([b.tail(.6), b.tail(.95)], .80, .92, RED), b.on([b.nose(0), b.nose(.5)], .25, .52, TRIM)
    b.wheels(.225).mirrors(1.10)
    return b.out


def suv(lv):
    b = Body(SUV, lv).tub().under()
    b.deck('nose', 1.60, [(0, 0), (.3, .04), (1.0, .085), (1.6, .07)]).deck(4.15, 'tail', [(4.1, .01), (4.6, .01)], rows=2)
    b.cabin([(0, .93, .05, .88), (1.08, 1.37, .05, .88), (1.37, 1.395, .05, .88, TRIM), (1.395, 1.70, .05, .88), (1.75, 1.93, .05, .88), (2.12, 3, .05, .75)])
    common(b, [(1.52, .36, 1.06), (2.42, .33, 1.09), ((3.16, 3.22, 3.45), .68, 1.11)], [(2.10, .94), (3.08, .96)])
    if lv < 2:
        for a in b.ax:                                               # plastic round the arches and along the sill
            us = a + b.ra * np.sin(np.linspace(-1, 1, 9 if lv == 0 else 5) * math.pi / 2)
            lo = np.array([b.bottom(b.flank(u)) for u in us])
            b.on([b.flank(u) for u in us], lo, lo + .062, TRIM, .010)
        b.on([b.flank(b.ax[0] + b.ra + .01), b.flank(b.ax[1] - b.ra - .01)], .27, .40, TRIM, .010)
        b.on([b.nose(.50), b.nose(.80), b.nose(.94), b.flank(.55)], [.735, .755, .79, .83], [.80, .835, .865, .90], TRIM, .003)
        b.on([b.nose(.55), b.nose(.80), b.nose(.94), b.flank(.50)], [.748, .768, .80, .84], [.79, .823, .85, .885], LAMP, .006)
        b.on([b.nose(0), b.nose(.30), b.nose(.58)], [.50, .50, .56], [.74, .74, .73], TRIM, .004)
        b.on([b.nose(0), b.nose(.4), b.nose(.74), b.nose(.92)], [.28, .28, .30, .32], [.42, .42, .42, .44], TRIM, .005)
        b.on([b.tail(.62), b.tail(.82), b.tail(.94), b.flank(4.18)], [.88, .88, .90, .93], [.99, .995, 1.02, 1.05], RED, .005)
        b.on([b.tail(0), b.tail(.18)], .78, .89, PLATE, .006), b.on([b.nose(0), b.nose(.18)], .52, .62, PLATE, .009)
        b.on([b.tail(0), b.tail(.5), b.tail(.8), b.tail(.95)], [.30, .30, .32, .34], [.50, .50, .50, .52], TRIM, .005)
        for m in (1, -1):                                            # roof rails
            r = [b.shell(m * q, .97) + np.array([-m * .05, .055 if 1.1 < q < 1.9 else .02, 0]) for q in (1.06, 1.15, 1.5, 1.85, 1.94)]
            b.out.add(tube(r, .016, TRIM, 5 if lv == 0 else 3, caps=None))
    else:
        b.on([b.nose(.6), b.nose(.95)], .76, .86, LAMP), b.on([b.tail(.65), b.tail(.95)], .88, 1.0, RED), b.on([b.nose(0), b.nose(.6)], .30, .72, TRIM)
    b.wheels(.235, .66).mirrors(1.08, .10, (.21, .15, .10))
    return b.out


def pickup(lv):
    b = Body(PICKUP, lv).tub().under()
    b.deck('nose', 1.74, [(0, 0), (.3, .05), (1.0, .10), (1.7, .08)])
    b.cabin([(0, .93, .06, .88), (1.10, 1.49, .06, .88), (1.49, 1.53, .06, .88, TRIM), (1.53, 1.92, .06, .88), (2.22, 3, .16, .82)])
    common(b, [(1.74, .50, 1.22), (2.78, .47, 1.25), (3.60, .52, 1.26), (3.79, .52, 1.27)], [(2.46, 1.08), (3.36, 1.10)])
    # The bed: rails, walls, floor and tail gate.
    z, w, y = lambda u: b.z0 + u, b.W, 1.285
    a, e, wi = 3.80, 5.83, w - .10
    for m in (1, -1):
        b.out.add(quad(*[(m * x, yy, zz) for x, yy, zz in ((w * .965, y - .012, z(a)), (w * .965, y + .012, z(e)), (wi, y + .012, z(e)), (wi, y - .012, z(a)))][::m], TRIM))
        b.out.add(quad(*[(m * wi, yy, zz) for yy, zz in ((.80, z(a)), (.80, z(e)), (y, z(e)), (y, z(a)))][::-m], TRIM if lv == 2 else PAINT))
    b.out.add(quad((-wi, .80, z(e)), (wi, .80, z(e)), (wi, .80, z(a)), (-wi, .80, z(a)), TRIM))
    b.out.add(quad((-wi, .80, z(a)), (wi, .80, z(a)), (wi, y, z(a)), (-wi, y, z(a)), PAINT))
    b.out.add(quad((wi, .80, z(e - .05)), (-wi, .80, z(e - .05)), (-wi, y, z(e - .05)), (wi, y, z(e - .05)), PAINT))
    b.out.add(quad((-w * .95, y, z(e + .0)), (w * .95, y, z(e + .0)), (w * .95, y, z(e - .05)), (-w * .95, y, z(e - .05)), TRIM))
    if lv < 2:
        b.on([b.nose(0), b.nose(.35), b.nose(.62)], [.72, .72, .72], [1.03, 1.03, 1.02], TRIM, .005)
        b.on([b.nose(0), b.nose(.62)], [.86, .86], [.905, .905], CHROME, .015)
        b.on([b.nose(.64), b.nose(.84), b.nose(.97)], .80, 1.0, LAMP, .008)
        b.on([b.nose(0), b.nose(.4), b.nose(.8), b.nose(.95), b.flank(.46)], .50, .66, CHROME, .018)
        b.on([b.tail(.86), b.tail(.96), b.flank(5.72)], .86, 1.20, RED, .006)
        b.on([b.tail(0), b.tail(.5), b.tail(.85), b.tail(.97)], .50, .66, CHROME, .03), b.on([b.tail(0), b.tail(.17)], .54, .64, PLATE, .036)
        for a_ in b.ax:
            us = a_ + b.ra * np.sin(np.linspace(-1, 1, 9 if lv == 0 else 5) * math.pi / 2)
            lo = np.array([b.bottom(b.flank(u)) for u in us])
            b.on([b.flank(u) for u in us], lo, lo + .05, TRIM, .008)
    else:
        b.on([b.nose(.65), b.nose(.95)], .80, 1.0, LAMP), b.on([b.tail(.86), b.flank(5.75)], .86, 1.20, RED), b.on([b.nose(0), b.nose(.62)], .55, 1.02, TRIM)
    b.wheels(.275, .60, 6).mirrors(1.07, .14, (.24, .24, .10), TRIM)
    return b.out


def van(lv):
    b = Body(VAN, lv).tub().under()
    b.deck('nose', 1.10, [(0, 0), (.3, .05), (.8, .10), (1.1, .08)], rows=3)
    line = .012 / 4.88
    b.cabin([(0, .93, .04, .60), (0, .93, .60, .84), (1.05, 1.27, .04, .60), *(((q, q + line, .04, .84, TRIM) for q in (1.285, 1.62)) if lv == 0 else ()), (2.20, 2.975, .04, .60)], bulge=.01)
    common(b, [(1.50, .36, 1.26), (2.32, .36, 1.26), (4.02, .75, 1.26)], [(2.02, 1.10)])
    if lv < 2:
        b.on([b.nose(0), b.nose(.35), b.nose(.58)], [.60, .60, .62], [.84, .84, .82], TRIM, .005)
        b.on([b.nose(.60), b.nose(.84), b.nose(.95), b.flank(.46)], [.72, .74, .80, .86], [.86, .92, .98, 1.0], LAMP, .008)
        b.on([b.nose(0), b.nose(.5), b.nose(.85), b.flank(.45)], .30, .52, TRIM, .006)
        b.on([b.tail(.93), b.flank(5.86)], .80, 1.22, RED, .006), b.on([b.tail(0), b.tail(.6), b.tail(.97)], .34, .46, TRIM, .03)
        b.on([b.tail(0), b.tail(.17)], .70, .81, PLATE, .006), b.on([b.flank(1.5), b.flank(4.3)], .62, .68, TRIM, .008)
        if lv == 0:                                                  # rail of the sliding door
            b.on([b.flank(4.05), b.flank(5.6)], 1.02, 1.05, TRIM, .008)
    else:
        b.on([b.nose(.6), b.flank(.55)], .76, .95, LAMP), b.on([b.tail(.93), b.flank(5.86)], .80, 1.22, RED), b.on([b.nose(0), b.nose(.6)], .32, .82, TRIM)
    b.wheels(.235, .58, 5, colour=mat('plain_steelrim', '#8b8f93', .45, 1)).mirrors(1.04, .10, (.26, .30, .12), TRIM)
    return b.out


def sports(lv):
    b = Body(SPORTS, lv).tub().under()
    b.deck('nose', 1.70, [(0, 0), (.4, .015), (1.0, .02), (1.6, .05)]).deck(2.7, 'tail', [(2.7, .03), (3.8, .07), (4.3, .05), (4.5, .02)], rows=5)
    b.cabin([(0, .93, .06, .88), (1.12, 1.74, .06, .88), (2.14, 3, .30, .88)], bulge=.03)
    common(b, [(1.66, .24, .86), ((2.72, 2.80, 2.86), .24, .87)], [(2.48, .74)])
    if lv < 2:
        for m in (1, -1):                                            # round lamps on the wings
            p, n = b.at(m * b.nose(.84), .60), None
            o = b.at(m * b.nose(.86), .615)
            d = unit(np.array([m * .22, .62, -1.0]))
            M = np.eye(4)
            M[:3, 2] = d
            M[:3, 0] = unit(np.cross((0, 1, 0), d))
            M[:3, 1] = np.cross(d, M[:3, 0])
            M[:3, 3] = o + d * .012
            b.out.add(lathe([(.105, -.05), (.105, 0), (0, .018)], LAMP, 12 if lv == 0 else 7), M)
        b.on([b.nose(0), b.nose(.35), b.nose(.52)], .19, .30, TRIM, .004), b.on([b.nose(.60), b.nose(.80), b.nose(.92)], .20, .34, TRIM, .004)
        b.on([b.tail(0), b.tail(.5), b.tail(.80), b.tail(.93), b.flank(4.22)], [.655, .655, .655, .66, .67], [.69, .69, .70, .715, .72], RED, .005)
        b.on([b.tail(0), b.tail(.5), b.tail(.8)], [.20, .20, .24], [.34, .34, .34], TRIM, .004), b.on([b.tail(0), b.tail(.17)], .44, .55, PLATE, .006)
    else:
        b.on([b.nose(.7), b.nose(.95)], .54, .66, LAMP), b.on([b.tail(0), b.tail(.95)], .65, .70, RED), b.on([b.nose(0), b.nose(.8)], .2, .32, TRIM)
    b.wheels(.27, .76, 5).mirrors(1.14, .10, (.20, .12, .09))
    return b.out


STEELRIM = mat('plain_steelrim', '#8b8f93', .45, 1)
BODYWHITE = mat('plain_coach', '#ecebe6', .28, 0)
FRAME = mat('steel_frame', '#24262a', .6, 0)
SEAT = mat('plain_seat', '#cfc6b2', .6, 0)
TRACTOR = dict(L=5.25, W=2.36, axle=1.28, wheelbase=6.0, tyre=.51, arch=.60, sill=.52,
               belt=[(0, 1.18), (.12, 1.32), (.5, 1.52), (1.4, 1.74), (2.0, 1.84), (5.25, 1.86)],
               nose=[(.30, .05), (.55, 0), (.85, .02), (1.2, .10), (1.4, .20), (1.6, .3)], tail=[(.3, 0), (2.0, 0)],
               side=[(0, .985), (.15, 1.0), (.7, 1.0), (1.0, .985)], plan=[(0, .97), (1.2, 1.0), (1.9, .97), (2.3, .94), (5.25, .94)], rear=[(0, 0), (.80, 0), (.97, .01), (.99, .03), (1.0, .36)],
               cabin=dict(cowl=(1.78, 2.06), screen=(2.36, 2.60), rear=(5.19, 5.19), back=(5.22, 5.21), roof=(2.98, 2.90, 0), foot=1.10, rail=1.02))


def tractor(lv):
    """Conventional sleeper tractor with a high roof. Origin like every car: middle of its own body (5.25 m)."""
    b = Body(TRACTOR, lv).tub().under()
    b.deck('nose', 2.10, [(0, 0), (.4, .16), (1.2, .22), (2.0, .16)])
    b.cabin([(0, .94, .10, .90), (1.05, 1.30, .08, .86), (1.62, 1.80, .30, .80)], bulge=.01)
    z = lambda u: b.z0 + u
    # Fairing over cab and sleeper.
    G = []
    for u, y, w in ((2.52, 2.90, .98), (2.75, 3.12, 1.02), (3.2, 3.55, 1.07), (3.7, 3.86, 1.10), (4.3, 3.98, 1.11), (5.20, 4.00, 1.11)) if lv < 2 else ((2.5, 2.9, .98), (3.7, 3.86, 1.1), (5.2, 4.0, 1.1)):
        xs = {0: ((1, 0), (1, .55), (.97, .82), (.88, .95), (.60, 1), (0, 1)), 1: ((1, 0), (.98, .8), (.7, 1), (0, 1)), 2: ((1, 0), (.95, 1))}[lv]
        half = [(w * k, 2.86 + (y - 2.86) * h, z(u)) for k, h in xs]
        G.append(half + [(-x, yy, zz) for x, yy, zz in half[::-1] if x > 0])
    b.out.add(skin(np.array(G), PAINT, (0, 2.5, z(4.2))))
    b.out.add(quad((-1.1, .6, z(5.22)), (1.1, .6, z(5.22)), (1.08, 3.98, z(5.215)), (-1.08, 3.98, z(5.215)), PAINT))
    if lv < 2:
        b.on([b.nose(0), b.nose(.30), b.nose(.50)], [.78, .78, .80], [1.24, 1.24, 1.20], TRIM, .01)
        if lv == 0:
            for y in np.linspace(.84, 1.16, 5):
                b.on([b.nose(0), b.nose(.30), b.nose(.47)], y, y + .022, CHROME, .022, rows=2)
        b.on([b.nose(.62), b.nose(.80), b.nose(.94)], .86, 1.08, LAMP, .010)
        b.on([b.nose(0), b.nose(.5), b.nose(.8), b.nose(.95), b.flank(.55)], .40, .66, CHROME, .03)
        for m in (1, -1):                                            # tanks, steps, horns, mirrors
            b.out.add(lathe([(0, -.75), (.31, -.75), (.33, -.72), (.33, .72), (.31, .75), (0, .75)], CHROME, 14 if lv == 0 else 8), move(m * .92, .78, z(3.55)))
            b.out.add(block(.30, .06, .9, TRIM, 0), move(m * 1.02, .50, z(2.45)))
            b.out.add(block(.10, .55, .16, TRIM, .02 if lv == 0 else 0), move(m * 1.33, 1.95, z(2.10)))
            b.out.add(rod((m * 1.08, 2.0, z(2.2)), (m * 1.33, 2.2, z(2.1)), .015, TRIM, 4))
    b.out.add(axle(z(1.28), b.W - .02, .51, .30, lv, .60, 6, CHROME))
    # Frame, fifth wheel, tandem.
    for m in (1, -1):
        b.out.add(bar((m * .43, .92, z(4.6)), (m * .43, .92, z(7.75)), .09, .28, FRAME))
    b.out.add(block(.95, .08, .9, FRAME, 0), move(0, 1.08, z(6.42)))
    for u in (5.78, 7.10):
        b.out.add(axle(z(u), 1.22, .51, .27, lv, .60, 6, CHROME, twin=True))
        if lv < 2:
            for m in (1, -1):                                        # half fenders
                th = np.linspace(20, 160, 5)
                b.out.add(skin([[(m * x, .52 + .60 * math.sin(math.radians(t)), z(u) + .60 * math.cos(math.radians(t))) for x in (.66, 1.24)] for t in th], TRIM, (0, 0, z(u))))
    b.out.add(quad((1.2, .15, z(7.80)), (.66, .15, z(7.80)), (.66, .95, z(7.80)), (1.2, .95, z(7.80)), TRIM, True)), b.out.add(quad((-.66, .15, z(7.80)), (-1.2, .15, z(7.80)), (-1.2, .95, z(7.80)), (-.66, .95, z(7.80)), TRIM, True))
    return b.out


def semi_race(lv):
    """Tractor with a 17 m race transporter. Origin in the middle of the whole length."""
    total, front = 22.75, 5.75
    z = lambda u: -total / 2 + u
    g = Geo().add(tractor(lv), move(0, 0, z(0) + TRACTOR['L'] / 2))
    W, L = 2.59, 17.0
    g.add(block(W, 2.96, L, PAINT, .06 if lv == 0 else 0, 2 if lv == 0 else 1), move(0, 1.15, z(front) + L / 2))
    a, e = z(front), z(front) + L
    # Belly boxes between the landing gear and the axles, ladder rack rail, doors.
    g.add(block(W - .04, .72, 8.6, PAINT, .03 if lv == 0 else 0), move(0, .44, a + 7.55))
    for u in (12.75, 14.05):
        g.add(axle(a + u, 1.25, .50, .27, lv, .60, 6, CHROME, twin=True))
    if lv < 2:
        x = W / 2 + (.004, .012, .020)[lv]
        g.add(side_plate(rect_z(a + .06, e - .06, 1.18, 1.27), x, ALLOY, r=0))
        g.add(side_plate(rect_z(a + .06, e - .06, 4.00, 4.06), x, ALLOY, r=0))
        for u in ((3.3, 5.1, 6.9, 8.7, 10.5, 11.8) if lv == 0 else ()):
            g.add(side_plate(rect_z(a + u, a + u + .014, .48, 1.12), W / 2 - .014, TRIM, r=0))
        g.add(side_plate(rect_z(a + 2.0, a + 2.9, 1.32, 3.35), x, TRIM, r=.05)), g.add(side_plate(rect_z(a + 2.02, a + 2.88, 1.34, 3.33), x + .002, PAINT, r=.05))
        g.add(side_plate(rect_z(a + 2.28, a + 2.62, 2.5, 3.0), x + .004, GLASS, r=.05))
        for m in (1, -1):                                            # landing gear, marker lamps, awning roll
            g.add(bar((m * .85, .12, a + 2.6), (m * .85, 1.15, a + 2.6), .12, .12, FRAME)), g.add(block(.26, .05, .26, FRAME, 0), move(m * .85, .06, a + 2.6))
            for u in (.15, 5.7, 11.3, 16.85) if lv == 0 else ():
                g.add(block(.02, .045, .11, AMBER, 0), move(m * (W / 2 + .008), 1.20, a + u))
        g.add(rod((W / 2 + .09, 3.86, a + 3.4), (W / 2 + .09, 3.86, a + 11.6), .075, BODYWHITE, 8 if lv == 0 else 5))
        # rear: lift gate frame, doors, lamps
        g.add(quad((-1.2, 1.2, e + .004), (1.2, 1.2, e + .004), (1.2, 4.02, e + .004), (-1.2, 4.02, e + .004), BODYWHITE))
        for x_ in (-1.2, -.006, 1.188):
            g.add(quad((x_, 1.2, e + .008), (x_ + .012, 1.2, e + .008), (x_ + .012, 4.02, e + .008), (x_, 4.02, e + .008), TRIM))
        g.add(block(2.5, .16, .12, FRAME, 0), move(0, .62, e - .1))
        for m in (1, -1):
            g.add(quad((m * 1.0 - .16, .64, e + .035), (m * 1.0 + .16, .64, e + .035), (m * 1.0 + .16, .76, e + .035), (m * 1.0 - .16, .76, e + .035), RED))
            g.add(bar((m * .5, .62, e - .1), (m * .5, 1.15, e - .1), .08, .08, FRAME))
    return g


def truck_box(lv):
    """Medium cab-over delivery truck: cab 1.8 m, box 5.2 x 2.44 x 2.3 m."""
    L, W = 7.15, 2.12
    z = lambda u: -L / 2 + u
    g = slab([(z(.02), .55, .05), (z(0), 1.15, .1), (z(.10), 1.35, .1), (z(.42), 2.22, .16), (z(.75), 2.34, .12), (z(1.78), 2.34, .08), (z(1.78), .55)], W, PAINT, .07 if lv == 0 else .04, 2 if lv == 0 else 1, seg=2 if lv < 2 else 1)
    x = W / 2 + (.004, .012, .020)[lv]
    g.add(side_plate([(z(.30), 1.30), (z(.58), 2.12), (z(1.40), 2.12), (z(1.40), 1.30)], x, GLASS, r=.05))
    a, b = np.array((0, 1.40, z(.115))), np.array((0, 2.14, z(.385)))
    n = np.array((0, .27, -.74)) * .012
    g.add(quad(*[p + n + (s * .94, 0, 0) for p, s in ((a, 1), (a, -1), (b, -1), (b, 1))], GLASS))
    for m in (1, -1):
        g.add(quad(*[(m * .82 + s * .16, y, z(-.008 + .008 * (y > .8))) for y, s in ((.72, 1), (.72, -1), (.92, -1), (.92, 1))], LAMP))
        g.add(block(.09, .34, .20, TRIM, .02 if lv == 0 else 0), move(m * (W / 2 + .20), 1.55, z(.30)))
        g.add(bar((m * .42, .72, z(1.6)), (m * .42, .72, z(L - .1)), .08, .2, FRAME))
    g.add(quad((.62, .98, z(-.004)), (-.62, .98, z(-.004)), (-.62, 1.16, z(.004)), (.62, 1.16, z(.004)), TRIM))
    g.add(block(W, .26, .20, TRIM, .03 if lv == 0 else 0), move(0, .40, z(.05)))
    g.add(quad((-.9, .54, z(1.75)), (-.9, .54, z(.1)), (.9, .54, z(.1)), (.9, .54, z(1.75)), TRIM))
    g.add(block(2.44, 2.36, 5.22, BODYWHITE, .03 if lv == 0 else 0), move(0, .98, z(1.90) + 2.61))
    if lv < 2:
        for m in (1, -1):
            for y in (1.0, 3.28):
                g.add(quad(*[(m * 1.226, yy, zz) for yy, zz in ((y, z(1.92)), (y, z(7.10)), (y + .05, z(7.10)), (y + .05, z(1.92)))][::-m], ALLOY))
            g.add(quad((m * 1.0 - .12, .72, z(L)), (m * 1.0 + .12, .72, z(L)), (m * 1.0 + .12, .84, z(L)), (m * 1.0 - .12, .84, z(L)), RED))
            if lv == 0:
                g.add(side_plate(rect_z(z(1.42), z(1.432), .62, 2.20), W / 2 + .003, TRIM, r=0, both=m > 0) if m > 0 else Geo())
        for k in range(6 if lv == 0 else 0):                        # roller door
            y = 1.08 + k * .37
            g.add(quad((-1.1, y, z(7.126)), (1.1, y, z(7.126)), (1.1, y + .345, z(7.126)), (-1.1, y + .345, z(7.126)), BODYWHITE))
        g.add(quad((-1.12, 1.04, z(7.123)), (1.12, 1.04, z(7.123)), (1.12, 3.28, z(7.123)), (-1.12, 3.28, z(7.123)), TRIM))
        g.add(block(2.2, .10, .10, FRAME, 0), move(0, .50, z(L) - .06))
    g.add(axle(z(.95), W / 2 - .01, .39, .21, lv, .58, 6, STEELRIM)), g.add(axle(z(4.95), 1.06, .39, .21, lv, .58, 6, STEELRIM, twin=True))
    if lv < 2:
        for m in (1, -1):                                            # arches of the cab
            G = [[(m * xx, .39 + .49 * math.sin(t), z(.95) + .49 * math.cos(t)) for xx in (W / 2 + .006, W / 2 - .3)] for t in np.radians(np.linspace(0, 180, 7))]
            g.add(ink(skin(np.array(G), TRIM, (0, 9, z(.95))), (.4, .4, .4)))
            ring_ = [[(m * (W / 2 + .006), .39 + r * math.sin(t), z(.95) + r * math.cos(t)) for r in (.44, .56)] for t in np.radians(np.linspace(0, 180, 7))]
            g.add(skin(np.array(ring_), TRIM, (0, .4, z(.95))))
            g.add(quad(*[(m * (W / 2 + .003), y, zz) for y, zz in ((.5, z(.46)), (.5, z(1.44)), (.60, z(1.44)), (.60, z(.46)))][::-m], TRIM))
    return g


def motorhome(lv):
    """Class A coach, 11.6 m."""
    L, W = 11.6, 2.55
    z = lambda u: -L / 2 + u
    g = slab([(z(.06), .42, .08), (z(0), .95, .2), (z(.10), 1.35, .1), (z(.34), 3.05, .1), (z(.70), 3.42, .30), (z(L - .25), 3.42, .20), (z(L), 3.1, .2), (z(L - .02), .42, .06)], W, BODYWHITE, .10 if lv == 0 else .05, 2 if lv == 0 else 1, seg=3 if lv == 0 else 1)
    x = W / 2 + (.004, .012, .020)[lv]
    glass = [[(z(.36), 1.62), (z(.52), 2.72), (z(1.35), 2.72), (z(1.35), 1.62)], rect_z(z(1.75), z(2.9), 1.85, 2.72), rect_z(z(3.5), z(5.0), 1.85, 2.72), rect_z(z(6.1), z(7.0), 1.95, 2.60), rect_z(z(8.4), z(9.7), 1.90, 2.65)]
    for p in glass if lv < 2 else (glass[0], rect_z(z(1.75), z(5.0), 1.9, 2.7), rect_z(z(6.1), z(9.7), 1.95, 2.5)):
        g.add(side_plate(p, x + .012, GLASS, r=.10 if lv == 0 else .03, seg=2 if lv == 0 else 1))
    # Sweeping colours along the side.
    g.add(side_plate([(z(.08), .75), (z(2.5), 1.02), (z(6.2), 1.22), (z(L - .1), 1.75), (z(L - .1), .46), (z(.12), .46)], x, PAINT, r=0))
    g.add(side_plate([(z(1.6), 1.02), (z(6.4), 1.36), (z(L - .1), 2.35), (z(L - .1), 1.90), (z(6.4), 1.24), (z(2.6), 1.06)], x + .002, mat('plain_stripe', '#5b6067', .3, .5), r=0))
    for m, up in ((1, 1),):                                          # windscreen: two panes on the raked front
        lo, hi = np.array((0, 1.50, z(.115))), np.array((0, 2.86, z(.308)))
        n = np.array((0, .14, -1.0)) * .012
        for s0, s1 in ((-1.12, -.02), (.02, 1.12)):
            g.add(quad(lo + n + (s1, 0, 0), lo + n + (s0, 0, 0), hi + n + (s0, 0, 0), hi + n + (s1, 0, 0), GLASS))
    for m in (1, -1):
        g.add(quad(*[(m * .98 + s * .20, y, z(-.006 + .045 * (y < .8))) for y, s in ((.72, 1), (.72, -1), (.98, -1), (.98, 1))], LAMP))
        g.add(quad(*[(m * 1.08 + s * .10, y, z(L + .006)) for y, s in ((.80, -1), (.80, 1), (1.45, 1), (1.45, -1))], RED))
        if lv < 2:
            g.add(block(.16, .42, .14, BODYWHITE, .03 if lv == 0 else 0), move(m * 1.52, 1.95, z(.02)))
            g.add(bar((m * 1.2, 2.55, z(.28)), (m * 1.52, 2.35, z(.05)), .05, .05, BODYWHITE))
    g.add(quad((.75, .62, z(.024)), (-.75, .62, z(.024)), (-.75, .86, z(.006)), (.75, .86, z(.006)), TRIM))
    if lv < 2:
        g.add(side_plate(rect_z(z(1.42), z(1.434), .50, 2.80), x + .004, TRIM, r=0))
        for u in (2.95, 4.2, 5.45, 6.7) if lv == 0 else ():
            g.add(side_plate(rect_z(z(u), z(u) + .012, .50, 1.10), x + .005, TRIM, r=0))
        g.add(block(.20, 1.45, 3.4, BODYWHITE, .03 if lv == 0 else 0), move(-W / 2 - .02, 1.42, z(5.3)))        # slide-out
        g.add(quad((-W / 2 - .125, 1.92, z(3.9)), (-W / 2 - .125, 1.92, z(5.4)), (-W / 2 - .125, 2.62, z(5.4)), (-W / 2 - .125, 2.62, z(3.9)), GLASS))
        g.add(rod((W / 2 + .07, 3.10, z(2.2)), (W / 2 + .07, 3.10, z(7.6)), .07, mat('fabric_awning', '#4a4e55', .8), 7 if lv == 0 else 4))
        for u in (3.6, 8.2):
            g.add(block(.72, .24, .95, BODYWHITE, .06 if lv == 0 else 0, taper=.88), move(.1, 3.41, z(u)))
        g.add(quad((-.85, .95, z(L + .005)), (.85, .95, z(L + .005)), (.85, 1.55, z(L + .005)), (-.85, 1.55, z(L + .005)), TRIM))
        g.add(quad((-.75, 2.15, z(L + .004)), (.75, 2.15, z(L + .004)), (.75, 2.75, z(L + .004)), (-.75, 2.75, z(L + .004)), GLASS))
    for u, tw in ((2.35, False), (8.35, True), (9.55, False)):
        g.add(side_plate([(z(u) + .60 * math.cos(t), max(.42, .49 + .60 * math.sin(t))) for t in np.radians(np.linspace(0, 180, 9 if lv == 0 else 5))] , x + .006, TRIM, r=0))
        g.add(axle(z(u), W / 2 + .012, .49, .26, lv, .58, 8, CHROME))
    return g


def golf_cart(lv):
    L = 2.42
    z = lambda u: -L / 2 + u
    g = slab([(z(.02), .30, .08), (z(0), .48, .10), (z(.18), .78, .10), (z(.52), .88, .06), (z(.60), .86), (z(.58), .34, .08), (z(1.10), .30, .04), (z(1.14), .62, .05), (z(1.62), .64, .05),
                      (z(2.28), .66, .10), (z(2.36), .42, .08), (z(2.20), .30, .04), (z(1.2), .22), (z(.5), .22)], 1.14, PAINT, .05 if lv == 0 else .02, 2 if lv == 0 else 1, seg=2 if lv == 0 else 1)
    g.add(block(1.06, .13, .52, SEAT, .04 if lv == 0 else 0), move(0, .64, z(1.42)))
    g.add(block(1.06, .40, .10, SEAT, .04 if lv == 0 else 0).moved(move(0, .80, z(1.74)) @ rot('x', 10)))
    g.add(block(1.16, .07, 1.62, BODYWHITE, .035 if lv == 0 else 0), move(0, 1.80, z(1.12)))
    k = 5 if lv == 0 else 3
    for m in (1, -1):
        g.add(rod((m * .50, .84, z(.48)), (m * .50, 1.81, z(.62)), .018, TRIM, k, caps=False)), g.add(rod((m * .50, .66, z(1.92)), (m * .50, 1.81, z(1.78)), .018, TRIM, k, caps=False))
        if lv < 2:
            g.add(lathe([(.06, 0), (0, .01)], LAMP, 7), move(m * .36, .60, z(.055)) @ rot('y', 180) @ rot('x', -26))
            g.add(rod((m * .53, .76, z(1.22)), (m * .53, .86, z(1.66)), .016, TRIM, k))
    if lv < 2:
        t = np.radians(np.linspace(0, 360, 10 if lv == 0 else 7))[:-1]
        ring_ = np.stack([np.cos(t) * .17, np.sin(t) * .17, 0 * t], 1)
        g.add(tube(ring_, .014, TRIM, 4, closed=True), move(-.27, 1.02, z(.88)) @ rot('x', -52)), g.add(rod((-.27, .82, z(.60)), (-.27, 1.02, z(.88)), .02, TRIM, 4))
        g.add(quad((-.46, .90, z(.50)), (.46, .90, z(.50)), (.46, 1.50, z(.585)), (-.46, 1.50, z(.585)), mat('glass_clear', '#8fa3a8', .08, 0), True))
        g.add(quad((-.5, .345, z(1.1)), (.5, .345, z(1.1)), (.5, .345, z(.6)), (-.5, .345, z(.6)), TRIM))
    for u in (.42, 2.02):
        g.add(axle(z(u), .57, .235, .19, lv, .58, 5, STEELRIM))
    return g


def forklift(lv):
    """Counterbalanced fork lift, 2.5 t. Forks point to -z."""
    z = lambda u: -1.75 + u                                          # u from the fork tips, 3.5 m over all
    g = slab([(z(1.55), .30, .04), (z(1.55), .62, .05), (z(2.05), .66, .05), (z(2.12), 1.02, .06), (z(2.85), 1.05, .10), (z(3.42), .98, .22), (z(3.50), .55, .12), (z(3.35), .26, .08), (z(2.9), .22), (z(1.7), .22)], 1.12, PAINT, .06 if lv == 0 else .02, 2 if lv == 0 else 1, seg=3 if lv == 0 else 1)
    g.add(block(.52, .12, .48, TRIM, .04 if lv == 0 else 0), move(0, 1.03, z(2.45))), g.add(block(.50, .50, .10, TRIM, .04 if lv == 0 else 0).moved(move(0, 1.12, z(2.74)) @ rot('x', 10)))
    for m in (1, -1):                                                # guard, mast, forks
        g.add(bar((m * .50, .62, z(1.62)), (m * .46, 2.10, z(1.88)), .06, .05, TRIM)), g.add(bar((m * .50, .98, z(3.05)), (m * .46, 2.10, z(2.80)), .06, .05, TRIM))
        g.add(bar((m * .46, 2.10, z(1.80)), (m * .46, 2.10, z(2.90)), .07, .06, TRIM))
        g.add(bar((m * .33, .10, z(1.30)), (m * .33, 2.15, z(1.36)), .10, .13, FRAME)), g.add(bar((m * .22, .14, z(1.22)), (m * .22, 1.98, z(1.27)), .07, .09, FRAME)) if lv < 2 else None
        g.add(bar((m * .30, .07, z(1.12)), (m * .30, .05, z(0)), .12, .04, FRAME)), g.add(bar((m * .30, .05, z(1.10)), (m * .30, .62, z(1.13)), .12, .045, FRAME))
    for u in np.linspace(1.86, 2.84, (6, 2, 0)[lv]):
        g.add(bar((-.46, 2.10, z(u)), (.46, 2.10, z(u)), .03, .05, TRIM))
    g.add(bar((-.50, .22, z(1.16)), (.50, .22, z(1.16)), .05, .10, FRAME)), g.add(bar((-.50, .56, z(1.17)), (.50, .56, z(1.17)), .05, .10, FRAME)), g.add(bar((-.38, 2.12, z(1.36)), (.38, 2.12, z(1.36)), .08, .10, FRAME))
    if lv < 2:
        g.add(rod((0, .25, z(1.26)), (0, 1.9, z(1.31)), .035, CHROME, 6)), g.add(lathe([(.05, 0), (.05, .06), (.03, .10), (0, .10)], AMBER, 7), move(0, 2.13, z(2.35)) @ rot('x', -90))
        t = np.radians(np.linspace(0, 360, 9))[:-1]
        g.add(tube(np.stack([np.cos(t) * .16, np.sin(t) * .16, 0 * t], 1), .014, TRIM, 4, closed=True), move(0, 1.26, z(2.02)) @ rot('x', -60)), g.add(rod((0, .66, z(1.82)), (0, 1.26, z(2.02)), .025, TRIM, 4))
    g.add(axle(z(1.78), .60, .345, .24, lv, .55, 5, STEELRIM)), g.add(axle(z(3.10), .54, .27, .18, lv, .55, 5, STEELRIM))
    return g


# name: (builder, wheelbase or None, colours)
KINDS = {'car_sedan': (sedan, SEDAN), 'car_suv': (suv, SUV), 'car_pickup': (pickup, PICKUP), 'car_van': (van, VAN), 'car_sports': (sports, SPORTS), 'truck_box': (truck_box, None),
         'semi_race': (semi_race, None), 'motorhome': (motorhome, None), 'golf_cart': (golf_cart, None), 'forklift': (forklift, None)}


def painted(geo, colour):
    """For pictures: the tint of one vehicle."""
    out = Geo()
    for c in geo.chunks:
        C = np.ones((len(c.P), 4)) if c.C is None else c.C.copy()
        if '_tint' in c.mat:
            C[:, :3] *= rgb(colour)
        out.chunks.append(Chunk(c.mat, c.P, c.N, c.uv, c.F, c.label, C))
    return out


def show(name, level, colour):
    p = part(f'{name}_{level}')
    g = KINDS[name][0](level)
    print(f'[vehicles] {name} level {level}: {g.tris()} triangles, size {np.round(np.ptp(np.array(g.bounds()), 0), 3)}')
    return p.add(painted(g, colour))


COLOURS = ['#9aa0a5', '#1d3557', '#a62222', '#e8e9e9', '#e8b21c', '#e8e9e9', '#2456a5', '#7a2f2a', '#e8e9e9', '#e07a1f']


TINTS = {'car_van': ['#e8e9e9'] * 5 + ['#5a5e63', '#1d3557', '#a9adb1'], 'car_sports': ['#a62222', '#111214', '#e8e9e9', '#e8b21c', '#274b7a', '#5a5e63', '#d9641e'],
         'truck_box': ['#e8e9e9', '#e8e9e9', '#e0b21a', '#2b4f8c', '#a62222'], 'motorhome': ['#7a2f2a', '#8a7458', '#2c3e5c', '#4a4e55', '#5d6b52', '#a98f62'],
         'semi_race': ['#1f4fa3', '#c8281f', '#16181b', '#e4b400', '#e8e8e6', '#0f7a4a', '#d9641e'], 'golf_cart': ['#e8e9e9', '#2f5d3a', '#a62222', '#1d3557', '#d9cba8'], 'forklift': ['#e07a1f', '#d9a514', '#c8281f']}


def vehicle(name):
    """The part for the engine with its three levels."""
    make, spec = KINDS[name]
    g = make(0)
    lo, hi = g.bounds()
    extra = dict(wheelbase=spec['wheelbase'], tyre=spec['tyre']) if spec else {}
    p = part(name, length=round(float(hi[2] - lo[2]), 2), beam=round(float(hi[0] - lo[0]), 2), height=round(float(hi[1]), 2), tints=TINTS.get(name, CARS), **extra)
    p.add(g)
    p.floor = 0
    return p.lod(1, make(1)).lod(2, make(2))


if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if args and args[0] == 'cars':
        ps = [show(n, 0, COLOURS[i]) for i, n in enumerate(list(KINDS)[:5])]
        items = [(p, move(-6.6 + i * 3.3, 0, -1.5) @ rot('y', -35)) for i, p in enumerate(ps)] + [(p, move(-6.9 + i * 3.45, 0, 5.4) @ rot('y', 145)) for i, p in enumerate(ps)]
        pictures('cars', items, {'pos': (0, 5.2, -21), 'look': (0, .6, 1.4), 'fov': 24}, (1800, 860), sun=(30, 44))
    elif args and args[0] == 'trucks':
        s, t, m, g, f = [show(n, 0, COLOURS[list(KINDS).index(n)]) for n in ('semi_race', 'truck_box', 'motorhome', 'golf_cart', 'forklift')]
        pictures('trucks-a', [(s, move(2, 0, 8) @ rot('y', -62)), (t, move(-9, 0, -3) @ rot('y', -40)), (m, move(4.5, 0, -2.5) @ rot('y', -58)), (g, move(-4.4, 0, -6) @ rot('y', -35)), (f, move(-1.2, 0, -7.5) @ rot('y', -40))],
                 {'pos': (-3, 3.4, -30), 'look': (-.5, 1.7, 0), 'fov': 27}, (1800, 860), sun=(30, 44))
        pictures('trucks-b', [(s, move(2, 0, 9) @ rot('y', 125)), (t, move(-9, 0, -2) @ rot('y', 145)), (m, move(4.5, 0, -2) @ rot('y', 122)), (g, move(-4.4, 0, -6) @ rot('y', 145)), (f, move(-1.2, 0, -7.5) @ rot('y', 140))],
                 {'pos': (-3, 5.4, -30), 'look': (-.5, 1.7, 0), 'fov': 27}, (1800, 860), sun=(30, 44))
    elif args and args[0] == 'levels':
        items, x = [], -31
        for i, n in enumerate(KINDS):
            step = 12 if n == 'semi_race' else 5.2
            x += step / 2
            items += [(show(n, L, COLOURS[i]), move(x, 0, (0, 16 if n != 'semi_race' else 26, 32 if n != 'semi_race' else 52)[L]) @ rot('y', -40)) for L in (0, 1, 2)]
            x += step / 2
        pictures('vehicles-levels', items, {'pos': (0, 22, -75), 'look': (0, 1, 13), 'fov': 25}, (1900, 760), sun=(30, 44))
    else:
        print(save('vehicles', [vehicle(n) for n in KINDS], max_kb=170, shades=12, grid=.002))
