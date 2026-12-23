"""Boats on duty at the race: rescue boat and patrol boat. No real insignia."""
from marine import *  # noqa: F401,F403


def rescue_rib(d):
    """Inshore rescue boat after the Atlantic 75 and 85 class, 7.3 x 2.65 m: orange tubes, seats in line, twin outboards."""
    h = planing(7.0, 2.2, .42, [(0, .40), (.45, .42), (.75, .56), (1, .86)], deadrise=22, chine=.88, rake=.55, meet=.40, flare=.02, wide=.40, hold=2.3,
                bow=1.45, sharp=1.2, tumble=0, lean=0, corner=0, stem=.05)
    y = .30
    d.add(h.skin('plain_dark', 'plain_dark', 'plain_orange')).add(collar(h, .27, 'plain_orange', .25, -.35))
    d.add(plate(full(between(h.liner(.10, y), 3.35, -3.4)), y, 'plain_grey', step=1.)).add(box(0, 0, 3.42, 1.9, .42, .14, 'plain_orange', .02))
    # Console, three seats in line, roll bar with the bag, engines.
    con = House(Ring(y, -1.25, -.25, .40, (.15, 3), (.05, 5)), Ring(1.12, -1.15, -.32, .40, (.15, 3), (.05, 5)), Ring(1.32, -.95, -.55, .36, (.15, 3), (.05, 5)))
    d.add(con.wall(0, 'plain_gel')).add(con.wall(1, 'plain_dark')).add(con.cap('plain_dark', crown=.01))
    shield = House(Ring(1.28, -.98, -.5, .38, (.16, 2.4), (.03, 6)), Ring(1.66, -.84, -.5, .34, (.16, 2.4), (.03, 6)))
    d.add(double(repaint(shield.wall(0, 'glass_smoke'), lambda M: M[:, 2] > -.52, None)), upto=1)
    d.add(side_signs('rescue', .82, .24, .425, .82, -.74), upto=1)
    wheel(d, (0, 1.12, -.14), .19)
    d.add(box(0, y, .85, .36, .50, 2.0, 'plain_gel', .06)).add(slab([(-.17, -.12), (.17, -.12), (.17, 1.85), (-.17, 1.85)], .92, .12, 'plain_rubber', .07, .04))
    for z in (.45, 1.15, 1.85):
        d.add(sheet(rect(.34, .34, .07, 2), 'plain_rubber', .08, .02, 1, back=True), at((0, 1.08, z), 8), upto=1)
    pipes(d, [[(.80, .55, 3.15), (.72, 1.75, 3.0), (0, 1.92, 2.98)], [(.80, .55, 2.55), (.74, 1.55, 2.98)]], .032, '#d3d6d8', .25)
    d.add(tube([(-.52, 1.98, 2.98), (.52, 1.98, 2.98)], .13, 'plain_orange', pick(8, 5, 4)))
    d.add(turned([(.05, 0), (.06, .02), (.055, .12), (0, .14)], 'light_blue', (0, 2.1, 2.98), seg=8), upto=1)
    whip(d, (.45, 1.9, 3.0), 1.7), whip(d, (-.45, 1.9, 3.0), 1.2)
    for x in (-.36, .36):
        d.add(outboard('plain_cowl_black', 'plain_cowl_black', 'plain_grey', 0, .78), move(x, .42, 3.5))
    # Grab lines and dark wear patches on the tubes.
    P = along(between(h.fine, 2.6, -2.8), np.linspace(0, 1, 13))
    d.wire(P + [.30, .14, 0] - np.array([0, .05, 0]) * (np.arange(13)[:, None] % 2), .012, '#e9eaea', sides=True)
    d.spot('stand', (.5, y, .6, 0)).spot('sit', (0, .92, .15, 0), (0, .92, .85, 0), (0, .92, 1.5, 0))
    d.spot('line', (0, .9, -3.3), (.9, .5, 3.2), (-.9, .5, 3.2))


def patrol_boat(d, word='patrol'):
    """Law enforcement boat after the SAFE Boats 31 and US Coast Guard 29 ft class, 9.8 x 3.0 m: aluminium hull with a foam
    collar, wheelhouse with forward leaning screens, triple outboards."""
    h = planing(9.4, 2.7, .52, [(0, .84), (.4, .86), (.7, .98), (1, 1.22)], deadrise=21, chine=.90, rake=.80, meet=.52, flare=.03, wide=.45, hold=2.3,
                bow=1.35, sharp=1.12, tumble=.02, lean=0, corner=.05, stem=.04)
    sole, deck = .34, .03
    d.add(cut(h.skin('plain_dark', 'plain_dark', 'plain_hull_tint'), level(.02, .001, 0), 'plain_foul_black'))
    d.add(collar(h, .20, 'plain_collar', .25, .55, cone=.25))
    d.add(gunwale(h, .16, sole, 4.2, -2.55, deck, top='plain_grey', inner='plain_grey', floor='plain_dark'))
    d.add(foredeck(h, .16, -2.55, sole, deck, 'plain_grey', 'plain_grey')).add(aft_deck(h, 4.2, 'plain_grey', deck, 0, 'plain_grey', sole))
    tail, nose = (.05, 6), (.22, 3.2)
    cabin = House(Ring(sole, -2.35, 1.0, [.86, 1.0, 1.0], nose, tail), Ring(1.42, -2.30, 1.0, [.86, 1.0, 1.0], nose, tail),
                  Ring(2.18, -2.52, 1.0, [.82, .95, .95], nose, tail), Ring(2.34, -2.56, 1.0, [.82, .95, .95], nose, tail))
    panes = [('front', .02, .60), ('front', .66, 1), ('side', -2.02, -1.0, -2.2, -1.05), ('side', -.88, .02, -.93, -.02), ('side', .14, .88, .10, .84), ('back', .10, .75)]
    d.add(cabin.wall(0, 'plain_hull_tint')).add(cabin.wall(1, 'plain_hull_tint', panes)).add(cabin.wall(2, 'plain_hull_tint'))
    d.add(board(-2.85, 1.35, [.95, 1.08, 1.06], 2.40, .09, 'plain_gel', 'plain_gel', (.25, 3), (.1, 4), .05, .03))
    d.add(side_signs(word, 1.9, .34, 1.014, 1.10, -.55))
    # Light bar, radar, mast, rails, seat box aft, engines.
    d.add(box(0, 2.47, -1.9, 1.1, .10, .24, 'light_blue', .02)).add(box(0, 2.47, -1.9, .3, .105, .245, 'plain_gel', 0), upto=1)
    d.add(radar_dome((0, 2.48, -.6), .28)).add(turned([(.06, 0), (.12, .05), (.12, .16), (0, .2)], 'plain_gel', (.55, 2.46, -.6), seg=8), upto=1)
    pipes(d, [[(.62, 2.46, .7), (.5, 3.1, .85), (0, 3.15, .87)], [(.62, 2.46, 1.15), (.5, 3.1, .85)], [(1.0, .88, 1.15), (1.0, 2.36, 1.2)]], .025, '#c3c7ca', .12)
    pipes(d, [[(0, 3.15, .87), (0, 3.9, .95)]], .02, sides=False)
    d.add(box(0, 3.14, .87, .16, .08, .12, 'light_red', 0), upto=1)
    whip(d, (.75, 2.46, .3), 2.2, (0, .12)), whip(d, (-.75, 2.46, .3), 2.2, (0, .12))
    rail(d, lifted(between(h.inset(.08), -1.6, -4.5), dy=deck), .45, 6, .02)
    d.add(box(0, sole, 2.2, 1.3, .55, .8, 'plain_grey', .03)).add(slab([(-.62, 1.85), (.62, 1.85), (.62, 2.55), (-.62, 2.55)], .97, .09, 'plain_rubber', .05, .03), upto=1)
    d.add(pipe([(-1.0, .88, 3.9), (-.95, 1.35, 4.0), (.95, 1.35, 4.0), (1.0, .88, 3.9)], .03, 'metal_alu', .15), upto=1)
    d.add(box(0, .55, -4.66, .5, .55, .22, 'plain_rubber', .04))
    for x in (-.70, 0, .70):
        d.add(outboard('plain_cowl_black', 'plain_cowl_black', 'plain_grey', 0, .95), move(x, .52, 4.7))
    for z in (-3.4, 3.4):
        d.add(cleat((h.half(z) - .09, h.top(z) + deck, z), size=.24), sides=True)
    d.spot('stand', (-.6, sole, 3.0, 90), (.7, sole, 1.6, 200), (0, 1.1, -3.3, 0))
    d.spot('line', (0, 1.25, -4.3), (1.15, .9, 3.9), (-1.15, .9, 3.9)).spot('flag', (-.62, 2.46, 1.1, 0))


BOATS = {'rescue_rib': (rescue_rib, dict(length=7.4, beam=2.7, draft=.42, decals={'rescue': {'text': 'RESCUE', 'colour': '#d2471b', 'back': '#e9eae7', 'w': 256, 'h': 72}})),
         'patrol_boat': (patrol_boat, dict(length=10.0, beam=3.0, draft=.52, tints=['#d9dcde', '#8f989f', '#e9edef', '#33424f'],
                                           decals={'patrol': {'text': 'PATROL', 'colour': '#15233c', 'back': None, 'w': 384, 'h': 72}}))}
