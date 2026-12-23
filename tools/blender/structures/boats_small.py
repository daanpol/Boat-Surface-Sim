"""Day boats: pontoon boat, bowrider, small cruiser."""
from marine import *  # noqa: F401,F403


def pontoon(d, canvas='fabric_sand', vinyl='plain_vinyl'):
    """Pontoon boat after the Sun Tracker Party Barge 24, deck 7.35 x 2.55 m on two logs."""
    y = .40
    for_ = [(.0, -3.95), (.10, -3.72), (.24, -3.42), (.32, -3.0), (.325, 0), (.325, 3.2), (.30, 3.35), (0, 3.36)]
    log = lathe(for_, 'metal_tube', pick(14, 8, 5), smooth=40).moved(np.eye(4))
    log = warp(log, lambda P: P + np.stack([0 * P[:, 0], .27 * np.clip((-3.0 - P[:, 2]) / .95, 0, 1) ** 1.5, 0 * P[:, 0]], 1))
    d.add(log, move(.87, -.02, 0), sides=True)
    d.add(box(.87, .26, 0, .12, .09, 6.4, 'metal_tube', 0), sides=True, upto=1)
    out = Ring(y, -3.68, 3.68, 1.275, (.32, 2.6), (.22, 3))
    base = House(Ring(y - .07, -3.68, 3.68, 1.275, (.32, 2.6), (.22, 3)), out)
    d.add(base.wall(0, 'metal_alu')).add(base.cap('plain_carpet', crown=0)).add(base.cap('plain_dark', 0, 0, down=True, flat_=True))
    fence = lambda yy, k=0.: Ring(yy, -3.42 + k, 3.12 - k, 1.235 - k, (.62, 2.3), (.42, 2.6))
    levels = (y + .05, y + .10, y + .30, y + .34, y + .68, y + .73)
    f = House(*(fence(v) for v in levels), fence(levels[-1], .035), fence(y + .05, .035))
    if lv() < 2:
        for i, m in enumerate(('plain_gel', 'plain_panel_tint', 'plain_gel', 'plain_panel_tint', 'plain_gel', 'plain_gel')):
            d.add(f.wall(i, m))
    else:
        d.add(f.wall(0, 'plain_panel_tint', to=5))
    d.add(f.wall(6, 'plain_grey', inside=True))
    # Lounges along the fence, captain's chairs, helm, table.
    n = pick(8, 5, 3)
    path = lambda u0, u1: Ring(y, -3.05, 2.75, .90, (.55, 2.3), (.38, 2.6))(np.linspace(u0, u1, n))
    sofa = [(-.30, 0), (.30, 0), (.30, .40), (.26, .45), (-.10, .45), (-.15, .80), (-.20, .84), (-.30, .82)]
    at_ = Ring(y, -3.05, 2.75, .90, (.55, 2.3), (.38, 2.6))
    for u0, u1, s in ((.42, at_.at_z(-.95), 1), (.42, at_.at_z(-1.7), -1), (at_.at_z(1.3), 2.62, 1), (at_.at_z(1.3), 2.62, -1)):
        g = sweep(sofa, path(u0, u1), vinyl)
        d.add(g if s > 0 else g.mirrored())
    for x, z in ((.62, .55), (-.62, .75)):
        d.add(seat(.56, vinyl, .72, .52, 10, 'plain_dark'), move(x, y + .42, z))
    helm = House(Ring(y, -.62, -.08, .30, (.08, 3), (.03, 5)), Ring(y + .78, -.60, -.05, .31, (.1, 3), (.03, 5)), Ring(y + .92, -.52, -.28, .29, (.1, 3), (.03, 5)))
    for w in range(2):
        d.add(helm.wall(w, vinyl if w == 0 else 'plain_dark'), move(.86, 0, 0))
    d.add(helm.cap('plain_dark', crown=.01), move(.86, 0, 0))
    d.add(double(House(Ring(y + .9, -.56, -.2, .29, (.12, 2.4), (.02, 6)), Ring(y + 1.12, -.48, -.2, .27, (.12, 2.4), (.02, 6))).wall(0, 'glass_smoke')), move(.86, 0, 0), upto=1)
    d.wire([(.80 + .17 * math.cos(t), y + .86 + .15 * math.sin(t), .02 + .07 * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 11)], .013, '#17191c')
    d.add(slab([(-.3, -2.5), (.3, -2.5), (.3, -1.9), (-.3, -1.9)], y + .62, .03, 'plain_gel', .1), upto=1)
    d.wire([(0, y, -2.2), (0, y + .6, -2.2)], .03, '#b9bdc0')
    bimini(d, .55, 3.15, 1.24, y + 2.05, (1.22, y + .75, 1.9), canvas, .15)
    # Engine on its pod, boarding ladder, cleats.
    d.add(box(0, -.12, 3.72, .72, .46, .75, 'metal_tube', .03)).add(outboard('plain_cowl_black', 'plain_cowl_black', 'plain_grey', 0, .84), move(0, .33, 4.05))
    pipes(d, [[(-.55, y, 3.62), (-.55, y + .75, 3.72), (-.9, y + .75, 3.72), (-.9, y, 3.62)], [(-.55, y + .4, 3.67), (-.9, y + .4, 3.67)]], .014, bend=.08, sides=False)
    for z in (-3.4, 3.35):
        d.add(cleat((1.13, y + .005, z), 0, 'metal_alu', .18), sides=True)
    d.wire([(-1.1, y + .73, 3.0), (-1.1, y + 1.9, 3.0)], .008, '#e8eaea')
    d.spot('stand', (0, y, -.6, 200), (-.1, y, 1.9, 30)).spot('sit', (.9, y + .45, -2.1, -90), (-.9, y + .45, -2.4, 90), (.62, y + .55, .62, 0), (-.62, y + .55, .8, 0), (.9, y + .45, 2.0, -90))
    d.spot('fender', (1.42, .28, -1.8, 90), (-1.42, .28, -1.8, 270), (1.42, .28, 1.8, 90), (-1.42, .28, 1.8, 270))
    d.spot('line', (1.13, y, -3.4), (1.13, y, 3.35), (-1.13, y, 3.35)).spot('flag', (1.1, y + .73, 3.0, 0))


def _runabout():
    return planing(6.2, 2.55, .42, [(0, .74), (.4, .77), (.7, .86), (1, .95)], deadrise=19, chine=.86, rake=.72, meet=.36, flare=.035, wide=.42,
                   hold=2.7, bow=1.6, sharp=1.2, tumble=.05, lean=4, corner=.18, stem=.06)


def _platform(d):
    """Swim platform and the upper part of the stern drive."""
    d.add(slab([(-1.08, 3.0), (1.08, 3.0), (1.02, 3.62, .2), (-1.02, 3.62, .2)], .24, .1, 'plain_gel', 0, .03))
    d.add(box(0, -.3, 3.3, .3, .42, .4, 'plain_cowl_black', .03), upto=1)


def bowrider(d, canvas=True):
    """Bowrider after the Sea Ray SPX 210, 6.6 x 2.55 m, stern drive."""
    h = _runabout()
    sole, deck, vinyl = .14, .045, 'plain_vinyl'
    line_ = lambda P: P[:, 1] - h.top(P[:, 2]) + .24 + .05 * np.clip(-P[:, 2] / 3, 0, 1)
    g = h.skin('plain_gel', 'plain_gel', 'plain_hull_tint')
    d.add(cut(g, line_, None, 'plain_gel') if lv() < 2 else g).add(rub_rail(h, r=.022), sides=True)
    d.add(gunwale(h, .15, sole, 1.95, -2.5, deck, top='plain_gel')).add(foredeck(h, .15, -2.5, sole, deck, 'plain_gel'))
    # Bow seats, side consoles with the walk-through between them, wind screen.
    n = pick(4, 3, 2)
    for y, thick, m, k in ((sole + .30, .30, 'plain_gel', 0), (sole + .42, .12, vinyl, .02)):
        o, i = between(h.inner(.15, sole, deck, y - thick), -1.05 - k, -2.42), between(h.inset(.66), -1.05 - k, -2.3)
        d.add(slab(np.concatenate([plan(along(o, np.linspace(0, 1, n))), plan(along(i, np.linspace(1, 0, n)))]), y, thick, m, bevel=.02), sides=True, upto=1)
    d.add(box(.76, sole, -.62, .70, .78, .72, 'plain_gel', .06, taper=(.96, .72)), sides=True).add(box(.72, .86, -.42, .62, .12, .36, 'plain_dark', .04), sides=True, upto=1)
    lo, hi = Ring(.80, -1.18, .35, [1.02, 1.08], (.42, 2.6), (.03, 6)), Ring(1.24, -.62, .30, [.92, 1.00], (.36, 2.6), (.03, 6))
    screen = House(lo, hi).wall(0, 'plain_dark', [('front', .02, .30), ('front', .33, .99), ('side', -.70, .30, -.22, .12)], 'glass_smoke')
    d.add(double(repaint(screen, lambda M: M[:, 2] > .29, None)))
    if lv() == 0:
        d.wire(hi(np.linspace(1e-6, 1.95, 12)), .013, '#b9bdc0', sides=True)
    wheel(d, (.72, .92, -.10), .17)
    for x in (-.70, .70):
        d.add(seat(.52, vinyl, .5, .48, 12, 'plain_dark', arms=False), move(x, sole + .32, .12), upto=1)
    d.add(sofa([(-1.0, sole, 1.62), (1.0, sole, 1.62)], vinyl, .6, .42, .74, flip=True))
    # Sun pad over the engine, swim platform.
    d.add(aft_deck(h, 1.95, 'plain_gel', deck)).add(slab([(-.98, 1.98), (.98, 1.98), (.95, 2.95, .15), (-.95, 2.95, .15)], .90, .12, vinyl, 0, .04))
    _platform(d)
    if canvas:
        bimini(d, -.35, 1.55, .98, 1.86, (1.10, .84, .75), 'fabric_navy', .13)
    for z in (-2.3, 2.6):
        d.add(cleat((h.half(z) - .08, h.top(z) + deck, z), size=.16), sides=True)
    pipes(d, [thin(lifted(between(h.inset(.1, deck), -1.2, -2.7), dy=.09))], .012)
    d.spot('stand', (0, sole, 1.05, 160))
    d.spot('sit', (.7, sole + .45, .2, 0), (-.7, sole + .45, .2, 0), (.5, sole + .42, 1.6, 0), (-.5, sole + .42, 1.6, 0), (.72, sole + .42, -1.7, -60))
    fender_spots(d, h, (-1.1, 1.5), .3)
    d.spot('line', (0, .96, -2.9), (1.05, .78, 2.7), (-1.05, .78, 2.7))


def bowrider_covered(d):
    """The same runabout under its mooring cover."""
    h = _runabout()
    g = h.skin('plain_gel')
    d.add(cut(g, lambda P: P[:, 1] - h.top(P[:, 2]) + .34, 'plain_hull_dark') if lv() < 2 else g)
    d.add(cover(h, [(-3.1, .97), (-2.2, 1.0), (-1.1, 1.12), (-.45, 1.34), (.4, 1.28), (1.6, 1.02), (3.1, .84)]))
    _platform(d)
    fender_spots(d, h, (-1.1, 1.5), .3)
    d.spot('line', (0, .96, -2.9), (1.05, .78, 2.7), (-1.05, .78, 2.7))


BOATS = {'pontoon': (pontoon, dict(length=8.0, beam=2.55, draft=.36, tints=['#8c1d24', '#1f3c66', '#23272b', '#e9eae8', '#6d7378', '#7a1f1c', '#2c5a7d', '#c9b48a', '#2f4f3e'])),
         'bowrider': (bowrider, dict(length=6.7, beam=2.55, draft=.42, tints=[*WHITES[:2], '#1b2f4a', '#8c1d24', '#23272b', '#2c5a7d', '#e6cf86', '#8f989f', '#a7d3c6', '#c4551f'])),
         'bowrider_covered': (bowrider_covered, dict(length=6.7, beam=2.55, draft=.42, tints=CANVAS))}
