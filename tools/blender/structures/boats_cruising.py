"""Motor cruisers: the flybridge yachts of the log boom and the small express cruiser."""
from marine import *  # noqa: F401,F403


def motor_yacht(d, top='bimini', tender=False):
    """Flybridge cruiser after the Sea Ray 550 Sedan Bridge and Meridian 541, 17 x 4.9 m, as they lie at a log boom."""
    h = planing(16.0, 4.9, 1.05, [(0, 1.50), (.3, 1.60), (.55, 1.84), (.8, 2.14), (1, 2.36)], deadrise=17, chine=.84, rake=1.35, meet=.8,
                flare=.17, wide=.42, hold=2.4, bow=1.3, sharp=1.1, tumble=.05, lean=0, corner=.25, crown=.1, stem=.10, flat=.1)
    sole, deck, vinyl = 1.02, .05, 'plain_vinyl'
    d.add(boot(h.skin('plain_gel', 'plain_gel', 'plain_hull_tint'), 'plain_foul_black', .06, 'plain_foul_blue', .13, .0006))
    d.add(gunwale(h, .34, sole, 7.7, 5.9, deck, only=True, floor='plain_teak')).add(rub_rail(h, r=.035, mat='plain_dark'), sides=True)
    d.add(aft_deck(h, 7.7, 'plain_gel', deck, .1, 'plain_gel', sole)).add(bulkhead(h, .34, sole, deck, 5.895, 1.6, 'plain_gel'))
    d.add(plate(full(between(h.inset(.05), 5.9, -8.0)), lambda x, z: h.top(z) + deck + .05 * (1 - (x / np.maximum(h.half(z), .1)) ** 2), 'plain_deck', step=1.5))
    rail(d, between(h.inset(.10, deck), .6, -7.75), .68, 13, .02, mid=(.5,))
    # Raised trunk ahead of the wind screen with a sun pad and a hatch.
    up = lambda k: (lambda z: h.top(z) + k)
    trunk = House(Ring(up(-.1), -7.0, -2.6, [.5, 1.35, 1.6], (1.0, 2.1), (.1, 4)), Ring(up(.26), -6.7, -2.6, [.42, 1.22, 1.48], (.9, 2.1), (.1, 4)),
                  Ring(up(.31), -6.6, -2.6, [.36, 1.15, 1.40], (.9, 2.1), (.1, 4)))
    d.add(trunk.wall(0, 'plain_gel')).add(trunk.wall(1, 'plain_gel')).add(trunk.cap('plain_deck', crown=.12))
    d.add(slab([(-.72, -5.4), (.72, -5.4), (.92, -3.75), (-.92, -3.75)], float(h.top(-4.4)) + .52, .1, vinyl, .1, .04), upto=1)
    d.add(slab([(-.3, -6.35), (.3, -6.35), (.3, -5.8), (-.3, -5.8)], float(h.top(-6)) + .45, .04, 'glass_smoke', .06), upto=1)
    # Saloon.
    tail = (.04, 6)
    house = House(Ring(1.45, -3.9, 5.9, [1.55, 1.93, 1.97], (1.3, 2.3), tail), Ring(lambda z: 2.42 + .03 * np.clip(2 - z, 0, 6), -3.45, 5.9, [1.5, 1.88, 1.92], (1.25, 2.3), tail),
                  Ring(3.12, -1.75, 5.9, [1.36, 1.76, 1.82], (1.1, 2.4), tail), Ring(3.40, -1.25, 5.9, [1.30, 1.70, 1.76], (1.05, 2.4), tail))
    panes = [('front', 0, .43), ('front', .46, 1), ('side', -2.15, .62, -.62, .50), ('side', .76, 2.75, .64, 2.65), ('side', 2.89, 5.2, 2.79, 4.55), ('back', .12, 1.5)]
    d.add(house.wall(0, 'plain_gel')).add(house.wall(1, 'plain_gel', panes)).add(house.wall(2, 'plain_gel')).add(house.cap('plain_gel', crown=.05))
    for p in (*h.on_side(-4.9, -3.9, 1.32, 1.56, 'glass_dark', nz=3), *h.on_side(-3.3, -2.3, 1.24, 1.48, 'glass_dark', nz=3), *h.on_side(1.2, 2.6, .98, 1.14, 'plain_grey', nz=3, slope=.12)):
        d.add(p, upto=1)
    side_line(d, h, 7.4, -7.2, .30, .012, '#25364f', 14)
    _my_bridge(d, top, vinyl)
    # Cockpit: bench at the transom, stairs, swim platform.
    d.add(box(-.5, sole, 7.35, 2.6, .42, .55, 'plain_gel', .03)).add(slab([(-1.78, 7.06), (.78, 7.06), (.78, 7.6), (-1.78, 7.6)], sole + .53, .11, vinyl, .05, .03), upto=1)
    d.add(box(1.45, sole, 6.1, .6, 1.2, .5, 'plain_gel', .03), upto=1)
    d.add(slab([(-2.05, 7.95), (2.05, 7.95), (2.05, 8.9, .25), (1.8, 9.1, .2), (-1.8, 9.1, .2), (-2.05, 8.9, .25)], .42, .12, 'plain_gel', 0, .03))
    d.add(slab([(-1.95, 8.2), (1.95, 8.2), (1.95, 8.9, .2), (-1.95, 8.9, .2)], .435, .03, 'plain_teak', 0, 0), upto=1)
    d.add(sign('name_motor_yacht', 2.2, .34, move(0, 1.12, 8.118)))
    if tender:
        d.add(inflatable(2.9, 1.5, .2), move(0, .62, 8.62) @ rot('y', 90))
    d.add(slab([(-.24, -7.6), (.24, -7.6), (.18, -8.45), (-.18, -8.45)], 2.44, .07, 'plain_gel', .05)).add(anchor((0, 2.32, -8.5), 6))
    for z in (-6.8, -1, 4.6, 7.3):
        d.add(cleat((h.half(z) - .17, h.top(z) + deck, z), size=.32), sides=True)
    d.spot('stand', (-.3, 3.50, 2.2, 0), (.9, 3.50, 5.4, 150), (-1.0, sole, 6.5, 200), (.5, 2.72, -4.2, 0))
    d.spot('sit', (-1.3, 3.95, 2.8, 90), (.55, 4.05, 1.35, 0), (-.8, sole + .53, 7.3, 0), (.2, sole + .53, 7.3, 0))
    fender_spots(d, h, (-3.6, .2, 3.2, 6.2), .85)
    d.spot('line', (0, 2.4, -7.9), (2.2, 1.55, 7.3), (-2.2, 1.55, 7.3)).spot('flag', (1.2, 1.55, 8.0, 0))


def _my_bridge(d, top, vinyl):
    """Flybridge with venturi screen, helm, lounge, arch and canvas or hard top."""
    y = 3.42
    edge = lambda z: 4.18 - .10 * np.clip(z / 4, 0, 1) - .52 * np.clip((z - 4.4) / 1.6, 0, 1) ** 1.5
    nose, tail = (1.0, 2.4), (.3, 3)
    f = House(Ring(y - .06, -1.05, 7.55, [1.58, 1.93, 2.0, 1.95], nose, tail), Ring(y + .08, -1.05, 7.6, [1.62, 1.97, 2.04, 1.99], nose, tail),
              Ring(edge, -.45, 7.35, [1.42, 1.80, 1.90, 1.88], (.85, 2.4), tail), Ring(lambda z: edge(z) + .005, -.35, 7.25, [1.33, 1.71, 1.81, 1.79], (.85, 2.4), tail),
              Ring(y + .06, -.30, 7.2, [1.35, 1.73, 1.83, 1.81], (.85, 2.4), tail))
    d.add(f.cap('plain_gel', 0, 0, down=True, flat_=True)).add(f.wall(0, 'plain_gel')).add(f.wall(1, 'plain_gel')).add(f.wall(2, 'plain_gel'))
    d.add(f.wall(3, 'plain_gel', inside=True)).add(f.cap('plain_deck', 4, 0, flat_=True))
    screen = House(Ring(lambda z: edge(z) - .02, -.42, 3.0, [1.38, 1.76], (.85, 2.4), (.05, 6)),
                   Ring(lambda z: edge(z) + .30 * np.clip((1.9 - z) / 1.6, .04, 1), -.05, 3.0, [1.26, 1.66], (.8, 2.4), (.05, 6)))
    d.add(double(repaint(screen.wall(0, 'glass_smoke', [('front', 0, 1), ('side', .5, 1.95)], 'glass_smoke'), lambda M: M[:, 2] > 1.95, None)))
    d.add(box(.55, y, .55, 1.3, .92, .6, 'plain_gel', .06, taper=(.9, .55))).add(sheet(rect(1.0, .34, .03, 1), 'plain_dark', .02, 0), at((.55, y + .80, .80), 38), upto=1)
    wheel(d, (.55, y + .78, 1.0), .2)
    for x in (.25, .85):
        d.add(seat(.52, vinyl, .55, .5, 10, 'plain_grey'), move(x, y + .55, 1.25), upto=1)
    d.add(sofa([(-1.42, y, .5), (-1.42, y, 3.3), (-1.35, y, 3.5), (-.6, y, 3.6)], vinyl), upto=1)
    d.add(sofa([(1.42, y, 3.6), (1.42, y, 2.3)], vinyl), upto=1).add(slab([(-.95, 1.9), (-.35, 1.9), (-.35, 2.8), (-.95, 2.8)], y + .68, .03, 'plain_gel', .12), upto=1)
    d.add(radar_arch([(1.88, 3.85, 5.0), (1.72, 5.35, 4.1), (0, 5.55, 4.0)], .52, .10, 'plain_gel', .35))
    d.add(radar_dome((0, 5.6, 4.0), .30)).add(turned([(.12, 0), (.2, .04), (.2, .1), (.13, .2), (0, .22)], 'plain_gel', (-.8, 5.58, 4.02), smooth=50), upto=1)
    whip(d, (1.2, 5.52, 4.0), 2.4, (0, .1)), whip(d, (-1.3, 5.50, 4.0), 2.4, (0, .1))
    if top == 'bimini':
        d.add(canopy(-.1, 3.8, 1.62, 5.42, 'fabric_navy', .16))
        pipes(d, [[(1.62, 4.15, 1.6), (1.6, 5.36, -.05)], [(1.62, 4.15, 1.6), (1.6, 5.36, 1.8)]], .016)
    else:
        d.add(board(-.5, 4.6, [1.45, 1.72, 1.7], 5.56, .14, 'plain_gel', 'plain_gel', (.8, 2.4), (.2, 4), .06, .05))
        pipes(d, [[(1.5, 4.2, .2), (1.4, 5.5, .6)], [(1.55, 4.2, .9), (1.4, 5.5, .6)]], .025, '#e8eaea')
    pipes(d, [[(1.8, 1.55, 7.3), (1.8, 3.38, 7.0)]], .03, '#e8eaea')


def cruiser_small(d, canvas='fabric_navy'):
    """Express cruiser after the Sea Ray 280 Sundancer, 8.7 x 2.7 m, radar arch and canvas."""
    h = planing(8.1, 2.7, .52, [(0, 1.0), (.35, 1.06), (.65, 1.22), (1, 1.42)], deadrise=19, chine=.86, rake=.85, meet=.45, flare=.06, wide=.42,
                hold=2.5, bow=1.45, sharp=1.15, tumble=.05, lean=4, corner=.2, stem=.07)
    sole, deck, vinyl = .44, .05, 'plain_vinyl'
    g = h.skin('plain_gel', 'plain_gel', 'plain_hull_tint')
    g = cut(g, lambda P: P[:, 1] - h.top(P[:, 2]) + .30, None, 'plain_gel') if lv() < 2 else g
    d.add(boot(g, 'plain_foul_black', .04)).add(rub_rail(h, r=.028), sides=True)
    d.add(gunwale(h, .20, sole, 3.0, -.55, deck, only=True, top='plain_gel')).add(aft_deck(h, 3.0, 'plain_gel', deck, 0, 'plain_gel', sole))
    d.add(slab([(-.95, 3.05), (.95, 3.05), (.95, 3.80), (-.95, 3.80)], 1.17, .11, vinyl, .12, .04))
    d.add(plate(full(between(h.inset(.05), -.55, -4.05)), lambda x, z: h.top(z) + deck + .03 * (1 - (x / np.maximum(h.half(z), .1)) ** 2), 'plain_deck', step=1.))
    d.add(bulkhead(h, .20, sole, deck, -.545, 1.25, 'plain_gel'))
    up = lambda k: (lambda z: h.top(z) + k)
    trunk = House(Ring(up(-.05), -3.55, -.4, [.32, .82, 1.08], (.7, 2.1), (.05, 5)), Ring(up(.17), -3.3, -.4, [.26, .72, .98], (.65, 2.1), (.05, 5)),
                  Ring(up(.20), -3.2, -.4, [.2, .66, .92], (.65, 2.1), (.05, 5)))
    d.add(trunk.wall(0, 'plain_gel')).add(trunk.wall(1, 'plain_gel')).add(trunk.cap('plain_deck', crown=.09))
    d.add(slab([(-.26, -2.5), (.26, -2.5), (.26, -1.98), (-.26, -1.98)], float(h.top(-2.2)) + .32, .04, 'glass_smoke', .06), upto=1)
    # Wrapped wind screen, dash, seats.
    lo = Ring(lambda z: h.top(z) + .10, -1.35, 1.25, [1.02, 1.12], (.75, 2.3), (.03, 6))
    hi = Ring(1.83, -.52, .95, [.88, 1.0], (.62, 2.3), (.03, 6))
    screen = House(lo, hi).wall(0, 'plain_dark', [('front', .01, .42), ('front', .45, .99), ('side', -.52, 1.2, .16, .55)], 'glass_smoke')
    d.add(double(repaint(screen, lambda M: M[:, 2] > .94, None)))
    if lv() == 0:
        d.wire(hi(np.linspace(1e-6, 1.95, 12)), .015, '#c3c7ca', sides=True)
    d.add(box(.38, sole, -.32, 1.3, .92, .5, 'plain_gel', .06, taper=(.96, .6))).add(sheet(rect(.8, .26, .03, 1), 'plain_dark', .02, 0), at((.42, 1.27, -.12), 40), upto=1)
    wheel(d, (.45, 1.22, .10))
    d.add(seat(.9, vinyl, .6, .5, 10, 'plain_gel', arms=False), move(.45, sole + .5, .42), upto=1)
    d.add(sofa([(-.72, sole, -.1), (-.72, sole, 1.5)], vinyl, .55, flip=True), upto=1).add(sofa([(-.55, sole, 2.62), (1.0, sole, 2.62)], vinyl, .6, .45, .8, flip=True), upto=1)
    # Arch with canvas ahead of it and behind it.
    d.add(radar_arch([(1.16, 1.1, 2.35), (1.05, 2.22, 1.55), (0, 2.36, 1.45)], .34, .07, 'plain_gel', .4))
    d.add(canopy(-.35, 1.45, 1.0, 2.30, canvas, .13)).add(canopy(1.6, 3.0, 1.02, 2.28, canvas, .13, hoops=2))
    pipes(d, [[(1.12, 1.12, 2.5), (1.0, 2.24, 2.95)], [(.98, 1.85, .4), (.98, 2.26, -.3)]], .013)
    d.add(radar_dome((0, 2.42, 1.45), .2), upto=1)
    whip(d, (.7, 2.36, 1.5), 1.6, (0, .15))
    for p in (*h.on_side(-2.35, -1.85, .92, 1.06, 'glass_dark', nz=3), *h.on_side(-1.45, -.95, .89, 1.03, 'glass_dark', nz=3), *h.on_side(1.9, 2.5, .84, .96, 'plain_grey', nz=3)):
        d.add(p, upto=1)
    d.add(slab([(-1.1, 3.95), (1.1, 3.95), (1.05, 4.7, .2), (-1.05, 4.7, .2)], .30, .1, 'plain_gel', 0, .03)).add(anchor((0, 1.40, -4.2), 6))
    rail(d, between(h.inset(.07, deck), -.5, -3.95), .52, 8, .015)
    for z in (-3.3, .8, 3.5):
        d.add(cleat((h.half(z) - .1, h.top(z) + deck, z), size=.2), sides=True)
    d.spot('stand', (-.1, sole, 1.0, 180), (.1, 1.55, -1.6, 0))
    d.spot('sit', (.5, sole + .62, .5, 0), (-.7, sole + .45, .8, 90), (.3, sole + .45, 2.6, 0), (.2, 1.17, 3.4, 180))
    fender_spots(d, h, (-1.4, .4, 2.6), .5)
    d.spot('line', (0, 1.45, -3.9), (1.15, 1.05, 3.6), (-1.15, 1.05, 3.6)).spot('flag', (.9, 1.05, 3.95, 0))


BOATS = {'motor_yacht': (motor_yacht, dict(length=17.0, beam=4.9, draft=1.05, tints=[*WHITES, *WHITES, '#1b2f4a', '#e5dfcf'], decals={'name_motor_yacht': name('Second Wind')})),
         'cruiser_small': (cruiser_small, dict(length=8.8, beam=2.7, draft=.52, tints=[*WHITES, '#1b2f4a', '#5d1f25', '#2b3138', '#8f989f', '#1f4a5c']))}
