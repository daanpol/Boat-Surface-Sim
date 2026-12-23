"""boats - what lies at anchor, on moorings and in marinas, and the spectators at the race: assets/structures/boats.bin.

    node tools/blender/run.mjs tools/blender/structures/boats.py -- shot center_console [view ...]
    node tools/blender/run.mjs tools/blender/structures/boats.py -- draft center_console,bowrider       without the GPU
    node tools/blender/run.mjs tools/blender/structures/boats.py -- export

One function per boat, drawn on a Draw. Real models and dimensions: design/log/structures-boats.md.
Views: side bow stern air, with @1 or @2 for the coarser levels.
"""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from marine import *  # noqa: E402,F401,F403
from draft import draft  # noqa: E402

SHOTS = 'C:/Claude Scratch/BoatSim/shots/structures-boats/'
WHITES = ['#f3f4f2', '#eeeae0', '#e9edef', '#f1ede4']
TINTS = [*WHITES, *WHITES, '#1b2f4a', '#a9cfe0', '#a7d3c6', '#8f989f', '#2b3138', '#7fb2cf', '#7d1f22', '#e6cf86']


def center_console(d, engines=3, cowl='plain_cowl', spine='plain_grey', tilt=0., bottom='plain_gel', vinyl='plain_vinyl'):
    """Offshore fishing boat after the Grady-White Canyon 336 and Boston Whaler 320 Outrage, 9.8 x 3.2 m."""
    h = planing(9.8, 3.2, .55, [(0, .86), (.12, .88), (.26, .99), (.37, 1.17), (.48, 1.33), (.62, 1.43), (.8, 1.5), (1, 1.56)],
                deadrise=20, chine=.84, rake=.82, meet=.52, flare=.10, wide=.5, hold=2.35, bow=1.2, sharp=1.08, tumble=.07,
                lean=0, corner=.2, stem=.03, forefoot=.5)
    sole, deck = .20, .065
    zb, zp = 4.15, 4.9                                      # bulkhead and transom

    def stern(P):                                           # the sides slope down to the platform behind the bulkhead
        return P[:, 1] - .24 - np.maximum(zp - P[:, 2], 0) * 1.15
    g = cut(h.skin(bottom, bottom, 'plain_hull_tint'), stern, above=False)
    d.add(cut(g, level(.035, .0016, .5), 'plain_foul_blue'))
    d.add(cut(gunwale(h, .27, sole, zb, -3.75, deck), stern, above=False))
    d.add(rub_rail(h, zp - .54), sides=True)
    edge, end = between(h.fine, zp - .56, -4.9), h.side(zp - .02, .24)[0]
    d.add(tube([edge[0] + [.01, 0, 0], (edge[0] + end) / 2 + [.015, 0, 0], end + [0, .02, 0]], .028, 'plain_black', pick(5, 3), caps=None), sides=True)
    d.add(foredeck(h, .27, -3.75, sole, deck))
    d.add(slab([(-.2, -3.85), (.2, -3.85), (.16, -4.5), (-.16, -4.5)], h.top(-4.1) + deck + .02, .03, 'plain_gel', .05))
    # Bow seats along both sides.
    o, i = between(h.inset(.29), -1.95, -3.6), between(h.inset(.84), -1.95, -3.45)
    n = pick(5, 3, 2)
    bench = np.concatenate([plan(along(o, np.linspace(0, 1, n))), plan(along(i, np.linspace(1, 0, n)))])
    d.add(slab(bench, sole + .40, .40, 'plain_gel', bevel=.02), sides=True)
    d.add(slab(bench * .985 + [.012, -.04], sole + .51, .11, vinyl, bevel=.035, bseg=pick(2, 1)), sides=True)
    if lv() == 0:
        d.add(sheet(rect(.5, .34, .08, 2), vinyl, .1, .03, 1, back=True), at((h.half(-1.95) - .56, sole + .66, -2.0), -12, 180), sides=True)
    # Platform, bulkhead with bench.
    d.add(plate(full(between(h.inset(.05), zp, zb)), .24, 'plain_deck'))
    d.add(box(0, .2, (3.55 + zb) / 2, 2 * h.half(3.85) - .57, .70, zb - 3.55, 'plain_gel', .03))
    d.add(slab([(-1.05, 3.56), (1.05, 3.56), (1.05, 3.98), (-1.05, 3.98)], 1.0, .1, vinyl, .06, .035))
    if lv() == 0:                                           # lids of the fish boxes
        for z in (2.6, 3.2):
            d.add(slab([(-.62, z - .26), (.62, z - .26), (.62, z + .26), (-.62, z + .26)], sole + .012, .02, 'plain_gel', .04))
    _cc_console(d, sole, vinyl)
    for x in {1: (0,), 2: (-.38, .38), 3: (-.72, 0, .72)}[engines]:
        d.add(outboard(cowl, cowl, spine, tilt), move(x, .27, zp - .01))
    for z in (-3.55, .1, 3.7):
        d.add(cleat((h.half(z) - .15, h.top(z) + deck, z)), sides=True)
    if lv() < 2:
        d.add(pipe(lifted(between(h.inset(.31), -1.2, -4.0), dy=deck + .07), .016, 'metal_steel', seg=pick(5, 3)), sides=True)
    d.add(anchor((0, 1.18, -4.98), 38))
    d.spot('stand', (.55, sole, .85, 0), (-.95, sole, 2.7, 90), (.4, sole, 3.0, 200))
    d.spot('sit', (0, 1.12, 1.45, 0), (.5, 1.12, 1.45, 0), (.95, sole + .5, -2.6, -90), (-.6, .98, 3.75, 0))
    fender_spots(d, h, (-2.2, .4, 2.6))
    d.spot('line', (0, 1.55, -4.7), (1.3, .95, 3.7), (-1.3, .95, 3.7))


def _cc_console(d, sole, vinyl):
    """Console with lounge in front, glass up to the hard top, helm seats on a tackle box."""
    nose, tail = (.26, 3.), (.04, 5)
    sill = Ring(1.86, -.78, .60, .72, nose, tail)
    body = House(Ring(sole, -1.08, .95, .72, (.22, 3.4), tail), Ring(1.22, -1.02, .95, .75, (.22, 3.4), tail),
                 Ring(1.80, -.80, .86, .73, nose, tail), sill)
    d.add(body.wall(0, 'plain_gel')).add(body.wall(1, 'plain_gel', [('side', -.62, .28, -.42, .12)]))
    d.add(body.wall(2, 'plain_gel')).add(body.cap('plain_black', crown=0))
    glass = House(sill, Ring(2.66, -.42, .62, .69, (.24, 3.), tail))
    panes = [('front', 0, .86), ('side', -.44, .02, -.10, .24), ('side', .09, .54, .30, .57)]
    d.add(double(repaint(glass.wall(0, 'plain_black', panes), lambda M: M[:, 2] > .59, 'plain_void')))
    if lv() == 0:                                           # two screens and the wheel
        d.add(sheet(rect(.52, .3, .02, 1), 'plain_black', .02, 0), at((.29, 1.56, .925), 14), sides=True)
        d.add(turned([(.17, 0), (.19, .012), (.17, .024)], 'plain_black', seg=12), at((0, 1.30, 1.08), 62) @ rot('x', 90))
        d.add(rod((0, 1.24, .95), (0, 1.30, 1.08), .03, 'metal_steel', 5))
    # Lounge in front of the console.
    d.add(box(0, sole, -1.42, 1.12, .42, .78, 'plain_gel', .04)).add(
        slab([(-.55, -1.80), (.55, -1.80), (.55, -1.08), (-.55, -1.08)], sole + .53, .11, vinyl, .08, .035))
    if lv() < 2:
        d.add(sheet(rect(1.05, .55, .1, 2), vinyl, .1, .03, 1), at((0, sole + .80, -1.13), -16, 180))
    # Hard top, its pipes and what stands on it.
    roof = board(-1.28, 2.12, [1.0, 1.13, 1.08], 2.72, .13, 'plain_gel', 'plain_hull_tint', (.5, 2.6), (.12, 4), .07, .05)
    d.add(warp(roof, lambda P: P - [0, 1, 0] * (.035 * ((P[:, 2:3] - .3) / 1.7) ** 2)))
    if lv() < 2:
        for x, z0, z1 in ((.70, .68, .78), (.70, .88, 1.15)):
            d.add(pipe([(x, sole + .1, z0), (x + .02, 1.9, z0), (x + .12, 2.68, z1)], .024, 'plain_gel', .3), sides=True)
        for x in (-.84, -.42, 0, .42, .84):
            d.add(holder((x, 2.58, 2.02), 28))
    d.add(radar_bar((0, 2.84, .15), 35))
    whip(d, (-.75, 2.8, -.35), 2.5, (0, .05))
    for s in (1, -1):                                       # outriggers
        p = np.array([.92 * s, 2.80, .1])
        d.wire([p, p + np.array([.14 * s, .60, .80]) * 2.4, p + np.array([.15 * s, .575, .805]) * 4.9], .017, '#1d2b45')
        if lv() == 0:
            d.add(turned([(.05, 0), (.045, .07), (.03, .14)], 'metal_steel', p, seg=6))
    # Seats on the tackle box, rods behind them.
    d.add(box(0, sole, 1.86, 1.5, .76, .80, 'plain_gel', .03))
    for x in (-.52, 0, .52):
        d.add(seat(.47, vinyl), move(x, .98, 1.32))
    rods(d, [(x, 1.02, 2.28) for x in (-.6, -.3, 0, .3, .6)], 2.0)


def center_console_small(d, cowl='plain_cowl', tilt=0., top=True, canvas='fabric_navy'):
    """Bay boat after the Boston Whaler 210 Montauk and Outrage, 6.4 x 2.5 m, one engine, canvas top."""
    h = planing(6.4, 2.5, .38, [(0, .62), (.35, .66), (.7, .82), (1, 1.0)], deadrise=17, chine=.85, rake=.62, meet=.34, flare=.05,
                wide=.42, hold=2.5, bow=1.35, sharp=1.15, tumble=.04, lean=12, corner=.12, stem=.03)
    sole, deck, zt, vinyl = .13, .05, 3.2, 'plain_vinyl'
    well = [lambda P: P[:, 1] - .38, lambda P: .42 - P[:, 0], lambda P: P[:, 0] + .42, lambda P: P[:, 2] - 2.65]
    g = carve(h.skin('plain_gel', 'plain_gel', 'plain_hull_tint'), *well)
    d.add(cut(g, level(.03, .002, 0), 'plain_foul_black'))
    d.add(gunwale(h, .20, sole, 2.62, -2.05, deck))
    aft = between(h.inset(.2, deck), zt, 2.62)
    d.add(carve(plate(full(aft), lambda x, z: h.top(z) + deck, 'plain_gel', step=.4), *well[1:])).add(splash_well(.42, .38, 3.15, 2.65, .69, lean=.06))
    d.add(wall((-aft[-1, 0], 2.62), (aft[-1, 0], 2.62), sole, .68, 'plain_gel', (0, 0, -1)))
    d.add(foredeck(h, .20, -2.05, sole, deck)).add(rub_rail(h, r=.022), sides=True)
    # Casting deck in the bow with a cushion, seats in the stern corners.
    o = between(h.liner(.215, .44), -.95, -2.05)
    d.add(plate(full(o), .44, 'plain_gel')).add(wall((-o[0, 0], -.95), (o[0, 0], -.95), sole, .44, 'plain_gel', (0, 0, 1)))
    d.add(slab(full(o) * .93 + [0, -.09], .52, .08, vinyl, bevel=.03))
    d.add(slab([(.5, 2.15), (.98, 2.15), (.98, 2.6), (.5, 2.6)], .56, .42, 'plain_gel', .04), sides=True)
    d.add(slab([(.52, 2.16), (.96, 2.16), (.96, 2.58), (.52, 2.58)], .63, .07, vinyl, .05, .025), sides=True)
    # Console with screen and wheel, cooler seat ahead, leaning post behind.
    body = House(Ring(sole, -.55, .22, .40, (.1, 3.2), (.03, 5)), Ring(.95, -.46, .24, .41, (.1, 3.2), (.03, 5)), Ring(1.12, -.34, .02, .38, (.1, 3.2), (.03, 5)))
    d.add(body.wall(0, 'plain_gel')).add(body.wall(1, 'plain_gel')).add(body.cap('plain_dark', crown=.01))
    shield = House(Ring(1.10, -.36, .1, .37, (.12, 2.6), (.03, 5)), Ring(1.46, -.20, .1, .33, (.12, 2.6), (.03, 5)))
    d.add(repaint(double(shield.wall(0, 'plain_void', [('front', 0, 1), ('side', -.22, .06, -.08, .07)], 'glass_smoke')), lambda M: M[:, 2] > .07, 'plain_dark'))
    d.add(box(0, sole, -.86, .72, .40, .44, 'plain_gel', .03)).add(slab([(-.34, -1.06), (.34, -1.06), (.34, -.66), (-.34, -.66)], sole + .48, .08, vinyl, .05, .025))
    if lv() == 0:
        d.add(turned([(.15, 0), (.17, .012), (.15, .024)], 'plain_black', seg=10), at((-.08, .98, .36), 62) @ rot('x', 90)).add(rod((-.08, .93, .24), (-.08, .98, .36), .025, 'metal_steel', 4))
        d.add(sheet(rect(.3, .2, .02, 1), 'plain_black', .02, 0), at((.15, 1.05, .16), 40))
    d.add(slab([(-.48, .78), (.48, .78), (.48, 1.18), (-.48, 1.18)], .93, .12, vinyl, .07, .035))
    d.add(sheet(rect(.92, .26, .07, 2), vinyl, .08, .025, 1, back=True), at((0, 1.18, 1.22), 8))
    d.add(cooler((0, sole, .98), .7, 0, 'plain_gel'))
    if lv() < 2:
        d.add(frame_([[(.42, sole, .84), (.42, .82, .92)], [(.42, sole, 1.14), (.42, 1.1, 1.22)]], .02, 'metal_alu', seg=pick(5, 3)))
    if top:
        d.add(bimini(-.75, 1.35, 1.0, 2.12, (1.08, .74, .55), canvas))
    d.add(outboard(cowl, cowl, 'plain_grey', tilt, .88), move(0, .40, zt - .06))
    d.add(rail(lifted(between(h.inset(.07), .3, -3.2), dy=deck), .24, 6, lean=.03), sides=True)
    for z in (-2.2, 2.5):
        d.add(cleat((h.half(z) - .12, h.top(z) + deck, z), size=.2), sides=True)
    whip(d, (-.36, 1.12, .0), 2.3, (0, .12))
    rods(d, [(h.half(1.9) - .1, h.top(1.9) + deck, 1.9), (-h.half(1.6) + .1, h.top(1.6) + deck, 1.6)], 1.9, (.05, .3))
    d.spot('stand', (-.1, sole, .55, 0), (.6, sole, 1.7, 120)).spot('sit', (0, .5, -1.6, 180), (0, sole + .48, -.86, 0), (-.7, .63, 2.35, 0))
    fender_spots(d, h, (-1.2, 1.4), .3)
    d.spot('line', (0, 1.0, -3.0), (1.05, .7, 2.5), (-1.05, .7, 2.5))


def sport_fisher(d, cloth='plain_vinyl'):
    """Convertible with flybridge, tuna tower and outriggers after the Viking 54, 16.4 x 5.3 m. Side view measured in
    the maker's picture: s metres ahead of the transom is z = 8.2 - s."""
    h = planing(16.4, 5.3, 1.05, [(0, 1.04), (.17, 1.09), (.3, 1.29), (.43, 1.49), (.61, 1.71), (.8, 1.82), (1, 1.87)], deadrise=14,
                chine=.83, rake=1.5, meet=.5, flare=.24, wide=.4, hold=2.25, bow=1.18, sharp=1.05, tumble=.08, lean=3, corner=.3,
                crown=.12, stem=.02, forefoot=.45, flat=.12)
    sole, deck = .32, .05
    g = cut(h.skin('plain_gel', 'plain_gel', 'plain_hull_tint'), level(.25, .0002, 0), 'plain_boot')
    g = cut(cut(g, level(.155, .0002, 0), None, None), level(.115, .0002, 0), None, None)
    d.add(repaint(g, lambda M: (M[:, 1] > .115 + .0002 * np.maximum(-M[:, 2], 0) ** 2) & (M[:, 1] < .155 + .0002 * np.maximum(-M[:, 2], 0) ** 2), 'plain_gel'))
    d.add(gunwale(h, .34, sole, 7.85, 4.3, deck, top='plain_teak', floor='plain_teak')).add(rub_rail(h, r=.03, mat='plain_dark'), sides=True)
    aft = between(h.inset(.3, deck), 8.2, 7.84)
    d.add(plate(full(aft), lambda x, z: h.top(z) + deck, 'plain_teak')).add(wall((-aft[-1, 0], 7.85), (aft[-1, 0], 7.85), sole, 1.09, 'plain_gel', (0, 0, -1)))
    # Deck beside and ahead of the house, crowned.
    side = between(h.inset(.05, deck), 4.3, -8.2)
    d.add(plate(full(side), lambda x, z: h.top(z) + deck + .22 * np.clip((3.2 - z) / 5, 0, 1) * np.clip((z + 8.2) / 3, 0, 1) * (1 - (x / np.maximum(h.half(z), .1)) ** 2), 'plain_deck', step=1.))
    y0 = lambda z: 1.95 + .32 * np.clip((.4 - z) / 2, 0, 1) ** 1.5
    y1 = lambda z: 2.66 + .035 * np.clip(3 - z, 0, 4)
    ym = lambda z: (y0(z) + y1(z)) / 2 + .02
    house = House(Ring(1.0, -3.0, 4.3, [1.75, 1.98, 2.02, 2.0], (1.5, 2.3), (.05, 6)), Ring(y0, -1.72, 4.3, [1.72, 1.92, 1.96, 1.94], (1.3, 2.4), (.05, 6)),
                  Ring(ym, -1.16, 4.3, [1.68, 1.85, 1.90, 1.88], (1.2, 2.4), (.05, 6)), Ring(y1, -.62, 4.3, [1.64, 1.79, 1.84, 1.82], (1.1, 2.4), (.05, 6)))
    back = [('back', .15, 1.25)]
    d.add(house.wall(0, 'plain_gel')).add(house.wall(1, 'plain_gel', [('front', 0, 1), ('side', -.43, 4.05, .02, 3.72), *back]))
    d.add(house.wall(2, 'plain_gel', [('front', 0, 1), ('side', .02, 3.72, .46, 2.75), *back]))
    for z0, z1 in ((4.28, 5.35),):                           # wings from the house down to the gunwale
        wing = [(z0, 2.66), (z0, 1.0), (z1, 1.0), (z1 - .25, 1.45), (z0 + .28, 2.4)]
        g = sheet([(-z, y) for z, y in wing], 'plain_gel', .08, .0, back=True).moved(rot('y', 90))
        d.add(g.moved(move(1.98, 0, 0) @ rot('z', 5) @ move(0, 0, 0)), sides=True)
    # Mezzanine with bench, step, fighting chair.
    d.add(box(0, sole, 4.65, 3.6, .32, .7, 'plain_gel', .02)).add(slab([(-1.8, 4.3), (1.8, 4.3), (1.8, 5.02), (-1.8, 5.02)], sole + .345, .03, 'plain_teak', .05))
    d.add(box(-.75, sole + .33, 4.55, 1.7, .4, .5, 'plain_gel', .03)).add(slab([(-1.58, 4.32), (.08, 4.32), (.08, 4.82), (-1.58, 4.82)], sole + .83, .1, cloth, .05, .03))
    if lv() < 2:
        d.add(turned([(.28, 0), (.06, .05), (.05, .5), (.2, .55)], 'metal_steel', (0, sole, 6.35), seg=8)).add(seat(.6, 'plain_varnish', .6, .55, 12), move(0, sole + .55, 6.1) @ rot('y', 180) @ move(0, 0, -.5))
        d.add(slab([(-.35, 7.0), (.35, 7.0), (.3, 7.3), (-.3, 7.3)], sole + .3, .03, 'plain_varnish', .08))
    _sf_bridge(d, cloth)
    for z in (-7.2, -2.6, 2.6, 7.2):
        d.add(cleat((h.half(z) - .17, h.top(z) + deck, z), size=.36), sides=True)
    d.add(anchor((0, 1.93, -8.1), 5))
    for g in h.on_side(-.1, 1.9, 1.02, 1.32, 'plain_dark', .012, 4, 2, .8):   # engine room vents
        d.add(g)
    d.add(chunk('decal_name', [(-1.3, .55, 8.335), (1.3, .55, 8.335), (1.3, .95, 8.35), (-1.3, .95, 8.35)], [[0, 0, 1]] * 4, [(0, 0), (1, 0), (1, 1), (0, 1)], [[0, 1, 2], [0, 2, 3]]))
    d.spot('stand', (.9, sole, 7.0, 170), (-1.2, sole, 6.6, 60), (.5, 2.98, 3.6, 20)).spot('sit', (-.9, sole + .83, 4.6, 180), (-.2, sole + .83, 4.6, 180), (0, 3.72, 3.95, 0))
    fender_spots(d, h, (-3, 1, 5.4), .75)
    d.spot('line', (0, 1.9, -7.9), (2.3, 1.15, 7.3), (-2.3, 1.15, 7.3))


def _sf_bridge(d, cloth):
    """Flybridge, hard top, tower with a second station, outriggers."""
    low = lambda z: 2.68 + .034 * np.clip(3 - z, 0, 4) + .19 * np.clip((z - 4.1) / 1.4, 0, 1) ** 1.3
    top = lambda z: 3.80 - .55 * np.clip((z - 1.1) / 4.2, 0, 1) ** 1.8 - .5 * np.clip((1.1 - z) / 1., 0, 1) ** 2
    fly = House(Ring(low, -.72, 5.5, [1.72, 1.92, 1.95, 1.9], (1.15, 2.3), (.25, 3)), Ring(lambda z: low(z) + .13, -.68, 5.45, [1.75, 1.95, 1.97, 1.92], (1.15, 2.3), (.25, 3)),
                Ring(top, .35, 5.0, [1.40, 1.60, 1.68, 1.66], (.9, 2.4), (.2, 3)), Ring(lambda z: top(z) + .01, .45, 4.9, [1.32, 1.52, 1.60, 1.58], (.9, 2.4), (.2, 3)),
                Ring(2.97, .4, 5.0, [1.36, 1.56, 1.64, 1.6], (.9, 2.4), (.2, 3)))
    d.add(fly.cap('plain_gel', 0, 0, down=True, flat_=True)).add(fly.wall(0, 'plain_gel')).add(fly.wall(1, 'plain_gel')).add(fly.wall(2, 'plain_gel'))
    d.add(fly.wall(3, 'plain_gel', inside=True)).add(fly.cap('plain_sole', 4, 0, flat_=True))
    pod = House(Ring(2.95, 1.75, 3.6, .72, (.4, 2.6), (.1, 4)), Ring(3.75, 1.85, 3.55, .66, (.4, 2.6), (.1, 4)), Ring(4.28, 2.35, 2.9, .5, (.2, 2.6), (.05, 4)))
    d.add(pod.wall(0, 'plain_gel')).add(pod.wall(1, 'plain_gel')).add(pod.cap('plain_dark', crown=.02))
    for x in (-.62, .62):
        d.add(seat(.52, cloth, .62, .5, 12, 'metal_steel'), move(x, 3.60, 3.75))
    # Hard top, half tower platform, upper station with its shade.
    d.add(board(1.15, 5.2, [1.25, 1.45, 1.42], 5.0, .09, 'plain_gel', 'plain_gel', (.9, 2.3), (.35, 3), .06, .04))
    d.add(tower([egg(y, a, b, x, 2.6, pick(12, 8, 4)) for y, a, b, x in ((5.03, 2.0, 4.6, .8), (5.25, 2.25, 4.4, .7), (5.38, 2.7, 4.1, .5))], 'plain_gel', sharp=(1,)))
    d.add(board(2.7, 4.8, .82, 6.88, .06, 'plain_gel', 'plain_gel', (.4, 2.5), (.2, 3), .02, .02))
    d.add(board(3.6, 4.9, .58, 7.8, .05, 'plain_gel', 'plain_gel', (.2, 3), (.1, 3), .0, .02)).add(board(3.65, 4.95, .55, 8.9, .06, 'plain_gel', 'plain_dark', (.3, 2.5), (.1, 3), .02, .02))
    d.add(tower([egg(y, a, b, x, 2.4, pick(10, 6, 4)) for y, a, b, x in ((7.55, 2.75, 3.3, .3), (7.95, 2.95, 3.55, .42))], 'plain_gel'))
    d.add(turned([(.3, 0), (.3, .1), (.25, .12), (.25, .42), (.17, .60), (0, .66)], 'plain_gel', (0, 8.93, 4.4), seg=pick(12, 8, 5), smooth=50))
    pipes = [[(1.92, 1.15, 5.0), (1.72, 2.9, 4.95), (1.25, 5.0, 4.7), (.8, 6.85, 4.55), (.5, 7.8, 4.5)],
             [(1.55, 3.2, .55), (1.22, 5.0, 1.85), (.78, 6.8, 3.1), (.45, 7.8, 3.8), (.4, 8.85, 4.7)]]
    pipes += pick([[(1.6, 2.9, 4.65), (1.12, 5.0, 4.4), (.7, 6.85, 4.2), (.45, 7.8, 4.2), (.45, 8.9, 4.2)], [(1.22, 5.0, 1.85), (1.5, 3.62, 2.8)],
                   [(.78, 6.75, 3.1), (1.15, 5.1, 4.55)], [(1.55, 3.15, .6), (.0, 5.0, 1.5)]], [], [])
    if lv() < 2:
        d.add(frame_(pipes, .028, 'metal_alu', seg=pick(5, 3), bend=.0))
    else:
        d.add(frame_(pipes, .05, 'metal_alu', seg=3, bend=0))
    if lv() == 0:                                               # ladder in the port legs, rod rack
        for i in range(8):
            t = i / 8
            a, b = np.array([-1.55 + .45 * t, 3.2 + 1.8 * t, 4.93 - .2 * t]), np.array([-1.45 + .42 * t, 3.2 + 1.8 * t, 4.62 - .22 * t])
            d.add(tube([a, b], .014, 'metal_alu', 3, caps=None))
        d.add(pipe([(-1.6, 3.72, 5.0), (-1.55, 3.72, 5.5), (1.55, 3.72, 5.5), (1.6, 3.72, 5.0)], .022, 'metal_alu', .15, 5))
        for x in np.linspace(-1.35, 1.35, 7):
            d.add(holder((x, 3.62, 5.52), 25, .26, 'metal_alu'))
        for y in (1.65, 2.05, 2.45):
            d.add(holder((1.92 - .11 * (y - 1.2), y, 5.05), 20, .25, 'metal_alu'), sides=True)
    rods(d, [(x, 3.85, 5.5) for x in np.linspace(-1.35, 1.35, 7)], 2.1, (0, .35))
    d.add(box(0, 5.70, 3.5, 1.9, .10, .12, 'plain_dark', .02)).add(turned([(.14, 0), (.1, .12), (.09, .34)], 'plain_dark', (0, 5.38, 3.5), seg=pick(8, 6, 4)))
    for s in (1, -1):
        a, b = np.array([2.18 * s, 1.66, 1.3]), np.array([3.6 * s, 11.2, 9.2])
        q = lambda t: a + (b - a) * t - [0, .5 * t * (1 - t), 0]
        d.wire([q(0), q(.33), q(.66), q(1.)], .024, '#cfd3d6')
        for t in (.3, .5, .68):
            d.wire([q(t) - [0, .22, -.2], q(t) + [0, .22, -.2]], .008, '#cfd3d6')
        d.wire([[1.62 * s, 3.2, 2.9], q(.27)], .016, '#cfd3d6')
    whip(d, (.42, 8.93, 4.75), 2.4), whip(d, (-.42, 8.93, 4.75), 1.1), whip(d, (-.35, 8.93, 3.95), 1.0)


BOATS = {'center_console': (center_console, dict(length=9.8, beam=3.2, draft=.55, tints=TINTS)),
         'center_console_small': (center_console_small, dict(length=6.4, beam=2.5, draft=.38, tints=TINTS)),
         'sport_fisher': (sport_fisher, dict(length=16.4, beam=5.3, draft=1.05, tints=[*WHITES, *WHITES, '#1b2f4a', '#a9cfe0', '#8f989f', '#2b3138', '#a7d3c6'],
                                             decals={'name': {'text': ['Reel Therapy', 'Blue Horizon', 'Tail Chaser'], 'colour': '#20304f', 'back': None, 'font': 'script'}}))}


def build(name):
    draw, extras = BOATS[name]
    return boat(name, draw, **extras)


VIEWS = {'side': {'pos': [26, 2.0, .3], 'look': [0, 1.7, .3]}, 'bow': {'pos': [11, 3., -14], 'look': [0, 1.2, -.3]},
         'stern': {'pos': [9.5, 3.8, 14], 'look': [0, 1.2, .6]}, 'air': {'pos': [7, 14, 9.5], 'look': [0, .6, .2]}}


def look(names, views, size=(1200, 700), samples=48, quick=False):
    """Pictures from the standard places, scaled with the length of the boat. quick: without the graphics card."""
    source = pathlib.Path(__file__).read_text(encoding='utf8').splitlines()
    for name in names.split(','):
        p = build(name)
        k = p.extras['length'] / 9.8
        hz.log(name, 'triangles', p.tris(), [g.tris() for g in p.levels.values()], 'wires', len(p.wires))
        for (file, line_), n in sorted(p.cost.items(), key=lambda x: -x[1])[:12]:
            hz.log(f'{n:6d}  {line_}: {source[line_ - 1].strip()[:110] if file == "boats.py" else file}')
        for v in views:
            v, _, n = v.partition('@')
            it = p
            if n:
                it = part(f'{name}_l{n}').add(p.levels[int(n)])
                it.wires = p.wires
            up = p.extras.get('eye', 0)
            camera = {'pos': np.multiply(VIEWS[v]['pos'], k) + [0, up, 0], 'look': np.multiply(VIEWS[v]['look'], k) + [0, up, 0], 'fov': 24}
            out = SHOTS + f'{name}-{v}{n}.png'
            if quick:
                draft(out, it, camera, size)
            else:
                shot(out, it, camera, size=size, samples=samples)


if __name__ == '__main__':
    todo = hz.script_args()
    if todo and todo[0] in ('shot', 'draft'):
        look(todo[1], todo[2:] or ['side', 'bow', 'stern', 'air'], quick=todo[0] == 'draft')
