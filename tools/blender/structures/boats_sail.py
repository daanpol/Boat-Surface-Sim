"""Sailing yachts at anchor, sails furled."""
from marine import *  # noqa: F401,F403


def sailing_yacht(d):
    """Cruising sloop at anchor after the Beneteau Oceanis 40 and Jeanneau Sun Odyssey 389, 12.0 x 3.95 m, sails furled."""
    h = rounded(12.0, 3.95, .52, (1.2, 1.26, 1.48))
    g = cut(h.skin('plain_gel'), level(.07, .0006, 0), 'plain_foul_blue')
    if lv() < 2:                                            # boot stripe in the colour of the canvas
        up = level(.17, .0006, 0)
        g = repaint(cut(g, up), lambda M: (up(M) < 0) & (M[:, 1] > .07 + .0006 * np.maximum(-M[:, 2], 0) ** 2), 'plain_stripe_tint')
    d.add(g).add(fin(-2.0, -.42, -1.1, .8, -.7, .7, .11)).add(fin(-1.75, -.2, 4.75, 5.35, 4.9, 5.3, .05))
    for p in h.on_side(-2.4, .5, .78, .90, 'glass_dark', .02, 6, 2):
        d.add(p)
    side_line(d, h, 5.6, -5.7, .24, .008, '#8a9096')
    S, deck = h.stations(), .02
    rail_ = [h.fine, h.inset(.0, .05), h.inset(.045, .05), h.inset(.05, deck)]
    d.add(bands(rail_, ['plain_teak'] * 3, S, [(1, 0, 0), (0, 1, 0), (-1, 0, 0)]), sides=True, upto=1)
    # Deck with the cockpit cut out.
    camber = lambda x, z: h.top(z) + deck + .07 * (1 - (x / np.maximum(h.half(z), .1)) ** 2)
    a, b, w0, w1, sole = 1.42, 5.35, 1.12, 1.25, .60
    well = [(-w0, a), (w0, a), (w1, b), (-w1, b)]
    d.add(plate(full(between(h.inset(.05), 6.0, -6.0)), camber, 'plain_deck', holes=[well], step=1.2))
    d.add(plate([(-1.55, 5.9), (1.55, 5.9), (1.55, 6.05), (-1.55, 6.05)], 1.27, 'plain_gel'))
    d.add(plate(well, sole, 'plain_teak', step=1.))
    d.add(wall((w1, b), (w0, a), sole, 1.32, 'plain_gel', (-1, 0, 0)), sides=True).add(wall((-w1, b), (w1, b), sole, 1.32, 'plain_gel', (0, 0, -1)))
    for s in (1, -1):
        d.add(box(.80 * s, sole, 2.55, .62, .40, 2.1, 'plain_gel', .03)).add(slab([(s * .5, 1.5), (s * 1.1, 1.5), (s * 1.13, 3.58), (s * .5, 3.58)], 1.07, .07, 'fabric_tint', .05, .025), upto=1)
    d.add(box(0, 1.24, 3.2, .20, .0001 + .22, 3.9, 'plain_gel', .05, taper=(.75, .96)), move(1.27, .0, .0), sides=True)
    d.add(box(0, sole, 2.7, .36, .62, 1.25, 'plain_teak', .03))
    for s in (1, -1):                                       # twin wheels on their pedestals
        d.add(box(.78 * s, sole, 4.15, .3, .85, .24, 'plain_gel', .05, taper=(.8, .7)))
        ring_ = [(.78 * s + .43 * math.cos(t), 1.36 + .43 * math.sin(t), 4.36) for t in np.linspace(0, 2 * math.pi, 15)]
        d.wire(ring_, .014, '#2b2f33').wire([ring_[1], ring_[8]], .009, '#b9bdc0').wire([ring_[5], ring_[12]], .009, '#b9bdc0')
    _sy_coachroof(d)
    _sy_rig(d)
    # Guard wires, pulpit, push pit.
    edge = h.inset(.09, deck)
    rail(d, between(edge, 5.1, -4.9), .62, 9, .005, mid=(.5,), colour='#c9cdd0', ends=False)
    pipes(d, [[*lifted(between(edge, -4.9, -5.75), dy=.62)[[0, -1]], (0, 2.16, -5.9)], [between(edge, -5.0, -5.8)[0], (.45, 2.1, -5.1)], [between(edge, -5.0, -5.8)[-1], (.17, 2.13, -5.72)],
              [(1.62, 1.24, 5.05), (1.62, 1.88, 5.1), (1.45, 1.88, 5.75), (.55, 1.88, 5.92), (.55, 1.26, 5.9)], [(1.5, 1.25, 5.7), (1.5, 1.88, 5.72)]], .0135, bend=.1)
    d.add(sweep(circle(.055, 5), [(1.70 - .16 * math.cos(t), 1.58 + .2 * math.sin(t), 5.35 + .02 * math.cos(t)) for t in np.linspace(-.9, 4.1, pick(9, 5, 3))], 'plain_orange', up=(0, 0, 1)), upto=1)
    d.add(outboard('plain_cowl_black', 'plain_cowl_black', size=.36), move(-1.66, 1.86, 5.62) @ rot('y', 0), upto=1)
    # Tender on davits across the stern.
    d.add(inflatable(2.6, 1.4, .18, 'plain_gel'), move(0, 1.5, 6.75) @ rot('y', 90) @ rot('z', 12))
    pipes(d, [[(.75, 1.25, 5.8), (.75, 2.1, 6.0), (.75, 2.2, 6.85), (.75, 1.72, 6.85)]], .022, bend=.2)
    for z in (-4.9, .2, 5.0):
        d.add(cleat((h.half(z) - .16, h.top(z) + deck, z), 0, 'metal_alu', .28), sides=True)
    d.add(anchor((0, 1.50, -6.22), 8)).add(box(0, 1.48, -5.95, .16, .07, .55, 'metal_steel', 0))
    d.spot('stand', (-.6, sole, 3.75, 10), (0, 1.62, -2.6, 0), (.35, 1.5, -4.6, 0)).spot('sit', (.8, 1.07, 2.4, -90), (-.8, 1.07, 2.9, 90), (.8, 1.07, 3.2, -90))
    fender_spots(d, h, (-2.6, .2, 3.0), .62)
    d.spot('line', (0, 1.5, -5.9), (1.55, 1.25, 5.0), (-1.55, 1.25, 5.0)).spot('flag', (1.25, 1.88, 5.9, 0))


def _sy_coachroof(d):
    """Low cabin with a long dark window, hatches, spray hood and canvas top."""
    y1, y2 = (lambda z: np.interp(z, [-4, -1, 1.5], [1.50, 1.43, 1.41])), (lambda z: np.interp(z, [-4, -2.4, -1, 1.5], [1.505, 1.60, 1.66, 1.72]))
    house = House(Ring(1.15, -4.15, 1.44, [.62, 1.08, 1.30, 1.32], (1.5, 2.1), (.03, 6)), Ring(y1, -4.0, 1.44, [.60, 1.05, 1.27, 1.29], (1.5, 2.1), (.03, 6)),
                  Ring(y2, -3.8, 1.44, [.52, .96, 1.17, 1.19], (1.5, 2.1), (.03, 6)), Ring(lambda z: y2(z) + .035, -3.6, 1.42, [.44, .86, 1.07, 1.09], (1.5, 2.1), (.03, 6)))
    d.add(house.wall(0, 'plain_gel')).add(house.wall(1, 'plain_gel', [('side', -2.3, .95, -2.0, .72)])).add(house.wall(2, 'plain_gel')).add(house.cap('plain_deck', crown=.09))
    for x, z, w, l in ((0, -2.75, .5, .5), (0, -.2, .5, .5), (.62, -.1, .3, .36), (-.62, -.1, .3, .36)):
        d.add(slab([(x - w / 2, z - l / 2), (x + w / 2, z - l / 2), (x + w / 2, z + l / 2), (x - w / 2, z + l / 2)],
                   float(y2(z)) + .035 + .09 * (1 - (x / 1.0) ** 2) + .03, .05, 'glass_smoke', .05), upto=1)
    d.add(wall((-.32, 1.445), (.32, 1.445), .62, 1.75, 'plain_void', (0, 0, 1)))
    d.add(hood(.72, 1.12, 2.0, 1.27, 1.74, 1.46, .92))
    bimini(d, 3.35, 5.55, 1.3, 2.95, (1.5, 1.3, 4.5), 'fabric_tint', .14)


def _sy_rig(d):
    """Mast with two pairs of spreaders, stays, boom with the sail under its cover, furled genoa."""
    zm, top, n = -1.35, 17.3, pick(8, 6, 4)
    d.add(tower([egg(y, zm - .1 * k, zm + .1 * k, .066 * k, 2.2, n) for y, k in ((1.6, 1), (14.5, 1), (top, .72))], 'plain_mast'))
    d.add(bar((0, 2.86, zm + .1), (0, 2.98, 3.35), .12, .19, 'plain_mast'))
    cover = [(-.10, 0), (.10, 0), (.15, .10), (.12, .26), (.04, .40), (-.04, .40), (-.12, .26), (-.15, .10)]
    z = np.linspace(zm + .13, 3.2, pick(7, 4, 2))
    t = (z - z[0]) / (z[-1] - z[0])
    d.add(sweep(cover, np.stack([0 * z, 2.95 + .115 * t, z], 1), 'fabric_tint', size=np.stack([1 - .35 * t, 1.22 - .62 * t + .1 * np.sin(math.pi * t) * -1], 1)))
    a, b = np.array([0, 1.95, -5.82]), np.array([0, 16.6, zm - .12])
    s = np.array(pick([0, .02, .12, .4, .75, .93, 1], [0, .1, .5, 1], [0, .15, 1]))
    r = np.interp(s, [0, .02, .12, .4, .75, .93, 1], [.02, .06, .098, .088, .062, .032, .012])
    d.add(tube(a + (b - a) * s[:, None], r, 'fabric_tint', pick(8, 5, 4), caps=None))
    d.wire([(0, 1.5, -5.9), a], .016, '#b9bdc0')
    for y, w, sweep_ in ((6.6, .98, .22), (11.7, .74, .18)):
        d.add(bar((0, y, zm), (w, y + .05, zm + sweep_), .11, .025, 'plain_mast', up=(0, 1, 0)), sides=True, upto=1)
    wire = '#b4b8bb'
    c0 = (1.72, 1.3, -.95)
    d.wire([c0, (.98, 6.65, -1.13), (.74, 11.75, -1.17), (.05, 16.4, zm)], .005, wire, sides=True)
    d.wire([c0, (.06, 6.45, zm)], .005, wire, sides=True).wire([(.98, 6.65, -1.13), (.06, 11.55, zm)], .004, wire, sides=True)
    d.wire([(0, top - .1, zm + .1), (0, 5.2, 4.6)], .005, wire).wire([(0, 5.2, 4.6), (1.3, 1.3, 5.85)], .005, wire, sides=True)
    for zz in (.4, 1.9, 3.1):                               # lazy jacks and topping lift
        d.wire([(.06, 9.0, zm + .1), (.12, 3.05, zz)], .004, '#dfe2e3', sides=True)
    d.wire([(0, top - .2, zm + .1), (0, 3.05, 3.35)], .004, '#dfe2e3').wire([(0, 1.75, zm + .15), (0, 2.85, zm + 1.6)], .022, '#c3c7ca')
    d.wire([(0, 2.9, 2.1), (0, 1.85, 1.35)], .010, '#2f3a46')
    d.wire([(0, top, zm), (0, top + .55, zm)], .006, '#22262a').wire([(0, top + .1, zm), (0, top + .18, zm - .45)], .006, '#22262a')


BOATS = {'sailing_yacht': (sailing_yacht, dict(length=12.0, beam=3.95, draft=2.0, tints=CANVAS))}
