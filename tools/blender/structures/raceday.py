"""raceday.bin - what stands in the pits and along the shore on race day.

    run.mjs tools/blender/structures/raceday.py                       export
    run.mjs tools/blender/structures/raceday.py -- <sheet> [level]    pictures: boats crane tents towers gear dock

Boats with two colours use the material `plain_livery_slots`: UV0.x = (slot + .5) / 8 as for people, slot 1 the main
colour, slot 2 the second one. extras tints {"1": [...], "2": [...]} belong together by index (extras `paired`).
"""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from gear import *  # noqa: E402,F401,F403
from carkit import AMBER, CHROME, LAMP, RED, TYRE, curve  # noqa: E402
import gear  # noqa: E402

LIVERY = mat('plain_livery_slots', '#ffffff', .18, 0)
CARBON = mat('plain_carbon', '#17191c', .35, 0)
CRANE = mat('steel_crane_tint', '#ffffff', .38, 0)
BOOM = mat('steel_boom', '#e6e4dc', .40, 0)


def slot(geo, k, colour=None):
    """Paint a piece in slot k of the livery (0: its own colour)."""
    g = geo.painted(LIVERY)
    for c in g.chunks:
        c.uv = np.tile([(k + .5) / 8, 0.], (len(c.P), 1))
    return ink(g, colour) if colour else g


def strips(rows, slots, middle=None):
    """Hull skin from cross sections: rows of points, cut into bands with a hard edge between them.
    slots: (first point, last point, slot[, colour])."""
    R = np.asarray(rows, float)
    g = Geo()
    m = R.reshape(-1, 3).mean(0) if middle is None else middle
    for i, j, s, *colour in slots:
        G = R[:, i:j + 1]
        # A flat band next to the middle needs a point well behind it to know its outside.
        n = np.cross(G[-1, 0] - G[0, 0], G[0, -1] - G[0, 0])
        c = G.reshape(-1, 3).mean(0)
        n = unit(n) * np.sign(n @ (c - m) or 1)
        g.add(slot(skin(G, PLAIN, c - n * 5), s, *colour))
    return g


def fan(points, s, out, colour=None):
    """Flat end of a hull."""
    P = np.asarray(points, float)
    c = P.mean(0)
    V = np.concatenate([P, [c]])
    k = len(P)
    return slot(st.chunk(PLAIN, V, np.tile(out, (k + 1, 1)), V[:, :2], [[k, i, (i + 1) % k] for i in range(k)]), s, colour)


def arch(half, y0, y1, n, power=2.4, z=0.):
    """Half round section from the right foot over the top to the left foot."""
    a = np.linspace(0, math.pi, n)
    c, s = np.cos(a), np.sin(a)
    return np.stack([half * np.sign(c) * np.abs(c) ** (2 / power), y0 + (y1 - y0) * np.abs(s) ** (2 / power), np.full(n, z)], 1)


def plate(profile, x, thick, s, colour=None):
    """Fin or wing end plate in a plane x = const. profile: (z, y)."""
    return slot(slab(profile, thick, PLAIN, min(.012, thick / 3), 1), s, colour).moved(move(x, 0, 0))


GREY = '#9ea3a3'


def hydroplane(lv):
    """Turbine hydroplane of 9.2 x 4.35 m, running surfaces at y = 0, bow at -z. After the drawings of a 2025 boat."""
    g = Geo()
    # Sponsons.
    Z = (-4.62, -4.48, -4.15, -3.5, -2.6, -1.8, -1.2)
    data = np.array([(1.50, 1.32, .55, .48), (1.76, 1.25, .69, .32), (1.98, 1.22, .78, .18), (2.12, 1.22, .82, .08), (2.17, 1.22, .82, .02), (2.10, 1.22, .80, 0), (1.97, 1.22, .78, 0)])
    lines = [curve(list(zip(Z, column))) for column in data.T]
    rows = []
    for z in pick(lv, (-4.62, -4.58, -4.46, -4.2, -3.75, -3.2, -2.6, -2.0, -1.55, -1.2), (-4.62, -4.3, -2.6, -1.2), (-4.62, -3.5, -1.2)):
        xo, xi, yt, yb = (float(f(z)) for f in lines)
        w = xo - xi
        rows.append([(xi, yt - .02, z), (xi + w * .45, yt + .03, z), (xo - w * .22, yt + .005, z), (xo - w * .05, yt - (yt - yb) * .12, z), (xo, yt - (yt - yb) * .34, z), (xo - w * .28, yb + (yt - yb) * .16, z), (xo - w * .55, yb, z), (xi, yb, z), (xi, yt - .02, z)])
    side = strips(rows, [(0, 4, 1), (4, 5, 1), (5, 7, 0, GREY), (7, 8, 1)])
    side.add(fan(rows[-1][:-1], 1, (0, 0, 1))).add(fan(rows[0][:-1], 1, (0, 0, -1)))
    # Hull behind and between them.
    S = pick(lv, (-1.2, -.6, 1.2, 3.0, 4.6), (-1.2, 1.2, 4.6), (-1.2, 4.6))
    hw, top, low = curve([(-1.2, 1.90), (0, 1.80), (4.6, 1.55)]), curve([(-1.2, .80), (4.6, .66)]), curve([(-1.2, .40), (4.6, .20)])
    aft = [[(0, top(z) + .02, z), (hw(z), top(z), z), (hw(z) + .02, top(z) - .10, z), (hw(z) - .30, low(z), z), (0, low(z), z)] for z in S]
    side.add(strips(aft, [(0, 1, 1), (1, 3, 1), (3, 4, 0, GREY)], (0, .5, 1.7)))
    fore = [[(0, .80, -1.2), (0, .81, -2.75), (0, .74, -2.90), (0, .62, -2.95), (0, .50, -2.85), (0, .40, -1.2)], [(1.23, .80, -1.2), (1.23, .81, -2.75), (1.23, .74, -2.90), (1.23, .62, -2.95), (1.23, .50, -2.85), (1.23, .40, -1.2)]]
    side.add(strips(fore, [(0, 4, 1), (4, 5, 0, GREY)], (.6, .6, -2.0)))
    side.add(fan([(0, .22, 4.6), (hw(4.6) - .30, .20, 4.6), (hw(4.6) + .02, .56, 4.6), (hw(4.6), .66, 4.6), (0, .68, 4.6)], 1, (0, 0, 1)))
    if lv < 2:                                                       # spears on the deck, badge on the sponson
        for x0, x1, z0, z1 in ((.95, 1.10, -2.6, 4.3), (.60, .70, 1.8, 4.3)):
            side.add(slot(quad((x0, top(max(z1, -1.2)) + .022, z1), (x1, top(z1) + .018, z1), ((x0 + x1) / 2 + .02, .835, z0), ((x0 + x1) / 2, .835, z0), PLAIN), 2))
        side.add(slot(quad((1.66, .862, -1.75), (1.92, .835, -1.75), (1.92, .850, -3.65), (1.66, .872, -3.65), PLAIN), 2))
    g.add(both(side))
    # Canard and spar.
    n = pick(lv, 8, 5, 4)
    wing = [(-4.42, .72), (-4.36, .775), (-4.20, .80), (-3.86, .765), (-3.84, .74), (-4.2, .70)]
    G = np.array([[(x, y, z) for z, y in wing + wing[:1]] for x in (1.24, -1.24)])
    g.add(slot(skin(G, PLAIN, (0, .75, -4.15)), 1)), g.add(slot(tube([(-1.25, .62, -3.3), (1.25, .62, -3.3)], .075, PLAIN, n), 1))
    # Pod with the cockpit, cowling with the intake.
    pod = [(-3.38, .03, .70, .78), (-3.0, .20, .64, .98), (-2.5, .33, .62, 1.12), (-2.05, .41, .62, 1.24), (-1.65, .45, .62, 1.40), (-1.15, .47, .62, 1.50), (-.7, .48, .62, 1.50)]
    m = pick(lv, 17, 9, 5)
    pod = [pod[i] for i in pick(lv, range(7), (0, 1, 3, 5, 6), (0, 3, 6))]
    P = np.array([arch(h, a, b, m, 2.5, z) for z, h, a, b in pod])
    skinned = skin(P, PLAIN, (0, .8, -1.8))
    c = skinned.chunks[0]
    parts_ = {}
    for f in c.F:                                                    # windows and centre stripe are cells of the skin
        i, j = np.min(f // m), np.min(f % m)
        mid, q = c.P[f].mean(0), abs(j - (m - 2) / 2) / (m / 2)
        kind = 'glass' if -2.45 < mid[2] < -1.15 and .12 < q < .72 and lv < 2 else 1 if q <= .12 else 2
        parts_.setdefault(kind, []).append(f)
    for kind, F in parts_.items():
        piece = Geo([Chunk(PLAIN, c.P, c.N, c.uv, np.array(F))])
        g.add(piece.painted(GLASS) if kind == 'glass' else slot(piece, kind))
    cowl = [(-1.12, .40, 1.46, 2.00), (-1.02, .42, .72, 2.03), (-.30, .46, .70, 2.01), (.5, .45, .70, 1.78), (1.15, .40, .70, 1.48), (1.65, .30, .70, 1.28)]
    cowl = [cowl[i] for i in pick(lv, range(6), (0, 1, 3, 5), (0, 2, 5))]
    C = np.array([arch(h, a, b, m, 2.6, z) for z, h, a, b in cowl])
    g.add(fan(C[-1], 2, (0, 0, 1)))
    g.add(slot(skin(C, PLAIN, (0, 1.0, .2)), 2))
    if lv < 2:
        k = m // 2
        stripe = C[:, k - 1:k + 2].copy()
        stripe[:, 0, 0], stripe[:, 2, 0] = .09, -.09
        stripe[:, 0, 1] = stripe[:, 2, 1] = stripe[:, 1, 1] - .002
        g.add(slot(skin(stripe + (0, .008, 0), PLAIN, (0, 0, .2)), 1))
    mouth = np.concatenate([C[0], [(-.36, 1.46, -1.12), (.36, 1.46, -1.12)]])
    lip = (mouth - (0, 1.73, -1.12)) * .86 + (0, 1.73, -1.12)
    g.add(slot(skin(np.stack([np.concatenate([mouth, mouth[:1]]), np.concatenate([lip, lip[:1]]) + (0, 0, .03)], 1), PLAIN, (0, 1.73, 6)), 1)), g.add(fan(lip + (0, 0, .05), 0, (0, 0, -1), '#0a0b0c'))
    g.add(slot(quad((.34, 1.10, -1.0), (-.34, 1.10, -1.0), (-.36, 1.48, -1.11), (.36, 1.48, -1.11), PLAIN), 2))
    g.add(ink(lathe([(.235, 1.4), (.235, 2.15), (.21, 2.15), (.21, 1.9), (0, 1.9)], PLAIN, pick(lv, 14, 8, 6)), '#3d322b'), move(0, 1.08, 0))
    # Tail: two swept fins and the wing between them.
    for s in (-1, 1):
        g.add(plate([(3.15, .62), (4.35, .62), (4.62, 2.02), (4.12, 2.02)], s * 1.57, .06, 1)), g.add(plate([(3.98, 1.76), (4.57, 1.76), (4.62, 2.02), (4.12, 2.02)], s * 1.57, .066, 2)) if lv < 2 else None
        g.add(slot(rod((s * 1.5, 1.96, 4.4), (s * .35, .66, 4.55), .018, PLAIN, 3, caps=False), 0, '#24262a')) if lv < 2 else None
    wing = [(4.12, 1.98), (4.20, 2.02), (4.45, 2.01), (4.62, 1.985), (4.4, 1.96)]
    g.add(slot(skin(np.array([[(x, y, z) for z, y in wing + wing[:1]] for x in (1.55, -1.55)]), PLAIN, (0, 1.99, 4.37)), 1))
    if lv < 2:                                                       # skid fin, rudder, shaft
        g.add(plate([(-1.35, .30), (-.55, .30), (-.45, -.62), (-.80, -.62)], -2.02, .03, 0, '#8f9497')), g.add(plate([(4.62, .45), (4.86, .45), (4.92, -.50), (4.70, -.50)], .55, .03, 0, '#8f9497'))
        g.add(slot(rod((0, .24, 2.2), (0, -.05, 4.75), .03, PLAIN, 5), 0, '#8f9497'))
    return g


def hydro_trailer(lv):
    """The boat as it travels: rolled on its side on a low trailer, 4.1 m high, deck towards the right."""
    g = Geo()
    boat = hydroplane(lv)
    g.add(boat, move(-.10, 2.42, .2) @ rot('z', -58) @ move(0, -.62, 0))
    L = 11.2
    g.add(slot(block(2.45, .52, L, PLAIN, .04 if lv == 0 else 0), 1), move(0, .44, 0))
    for s in (-1, 1):                                                # painted boxes along the sides, a stripe in the second colour
        g.add(slot(block(.42, .55, 3.0, PLAIN, .03 if lv == 0 else 0), 1), move(s * 1.02, .94, 3.9))
        g.add(slot(quad(*[(s * 1.232, y, z) for y, z in ((.62, -L / 2 + .2), (.62, L / 2 - .2), (.76, L / 2 - .2), (.76, -L / 2 + .2))][::-s], PLAIN), 2))
    g.add(axle(.75, 1.18, .39, .24, lv, .60, 6, ALLOY)), g.add(axle(1.62, 1.18, .39, .24, lv, .60, 6, ALLOY))
    g.add(bar((-.75, .70, -L / 2), (0, .62, -L / 2 - 1.9), .10, .14, STEEL)), g.add(bar((.75, .70, -L / 2), (0, .62, -L / 2 - 1.9), .10, .14, STEEL))
    for z in (-3.0, 0, 3.0) if lv < 2 else (0,):                     # struts that carry the high side
        g.add(bar((-1.0, .95, z), (-.95, 3.1, z), .10, .10, STEEL, up=(0, 0, 1))), g.add(bar((.9, .95, z), (-.90, 2.2, z), .08, .08, STEEL, up=(0, 0, 1)))
    if lv < 2:
        g.add(tone(rod((0, .05, -L / 2 - 1.6), (0, .65, -L / 2 - 1.6), .04, PLAIN, 5), '#8f9497'))
        for s in (-1, 1):
            g.add(quad((s * 1.0 - .12, .70, L / 2 + .004), (s * 1.0 + .12, .70, L / 2 + .004), (s * 1.0 + .12, .84, L / 2 + .004), (s * 1.0 - .12, .84, L / 2 + .004), RED))
    return g


def tunnel_boat(lv):
    """Outboard tunnel boat of 6 x 2.1 m, lowest point at y = 0."""
    g = Geo()
    Z = pick(lv, (-3.0, -2.85, -2.3, -1.4, 0, 1.2, 1.9), (-3.0, -2.3, 0, 1.9), (-3.0, -1.4, 1.9))
    xo, xi = curve([(-3, .72), (-2.85, .82), (-2.0, .98), (-.5, 1.05), (1.9, 1.02)]), curve([(-3, .66), (-2.5, .62), (-1, .56), (1.9, .54)])
    yt, yb = curve([(-3, .34), (-2.6, .46), (-1.5, .52), (0, .52), (1.9, .46)]), curve([(-3, .30), (-2.6, .15), (-1.5, .03), (0, 0), (1.9, 0)])
    rows = [[(xi(z), yt(z), z), ((xi(z) + xo(z)) / 2, yt(z) + .03, z), (xo(z) - .05, yt(z) - .02, z), (xo(z), yt(z) - .12, z), (xo(z) - .16, yb(z) + .02, z), (xi(z), yb(z), z), (xi(z), yt(z), z)] for z in Z]
    side = strips(rows, [(0, 3, 1), (3, 4, 2), (4, 5, 0, GREY), (5, 6, 1)]).add(fan(rows[-1][:-1], 1, (0, 0, 1)))
    deck = [[(0, .55, z), (.57, .53, z)] for z in (-1.1, 0, 1.9)]
    side.add(slot(skin(np.array(deck), PLAIN, (0, -5, 0)), 1)), side.add(slot(quad((0, .30, -1.0), (.57, .30, -1.0), (.57, .22, 1.9), (0, .22, 1.9), PLAIN), 0, GREY))
    side.add(slot(quad((.57, .29, -1.05), (0, .29, -1.05), (0, .55, -1.1), (.57, .53, -1.1), PLAIN), 2)), side.add(slot(quad((0, .2, 1.9), (.57, .2, 1.9), (.57, .53, 1.9), (0, .55, 1.9), PLAIN), 1))
    g.add(both(side))
    m = pick(lv, 11, 7, 5)
    pod = [(-1.95, .04, .42, .48), (-1.6, .22, .42, .64), (-1.0, .34, .45, .82), (-.45, .37, .48, 1.02), (.1, .36, .50, 1.06), (.7, .30, .50, .92), (1.3, .20, .50, .74)]
    pod = [pod[i] for i in pick(lv, range(7), (0, 2, 4, 6), (0, 3, 6))]
    s = skin(np.array([arch(h, a, b, m, 2.3, z) for z, h, a, b in pod]), PLAIN, (0, .55, -.3))
    c = s.chunks[0]
    win = np.array([-.95 < c.P[f].mean(0)[2] < -.05 and c.P[f].mean(0)[1] > .74 for f in c.F]) if lv < 2 else np.zeros(len(c.F), bool)
    g.add(slot(Geo([Chunk(PLAIN, c.P, c.N, c.uv, c.F[~win])]), 2))
    if win.any():
        g.add(Geo([Chunk(GLASS, c.P, c.N, c.uv, c.F[win])]))
    # The outboard: cowl, leg, propeller hub, bracket.
    b = .05 if lv == 0 else 0
    g.add(ink(block(.38, .52, .62, PLAIN, b, taper=(.8, .8)), '#17191b'), move(0, .92, 2.42)), g.add(ink(block(.20, .85, .30, PLAIN, 0, taper=(1.2, 1.3)), '#202326'), move(0, .10, 2.40)), g.add(ink(block(.30, .35, .30, PLAIN, 0), '#2a2d30'), move(0, .45, 2.05))
    g.add(ink(lathe([(0, -.35), (.055, -.2), (.055, .2), (0, .24)], PLAIN, pick(lv, 7, 5, 4)), '#8f9497'), move(0, .12, 2.42))
    if lv < 2:
        g.add(slot(quad((.72, .565, 1.0), (.94, .545, 1.0), (.94, .565, -.9), (.72, .590, -.9), PLAIN), 2)), g.add(slot(quad((-.94, .545, 1.0), (-.72, .565, 1.0), (-.72, .590, -.9), (-.94, .565, -.9), PLAIN), 2))
    return g


def tunnel_cradle(lv):
    """Tunnel boat on its pit trolley."""
    g = Geo().add(tunnel_boat(lv), move(0, .74, -.1))
    for s in (-1, 1):
        g.add(bar((s * .78, .55, -1.9), (s * .78, .55, 1.6), .06, .08, GALV)), g.add(tone(bar((s * .78, .67, -1.8), (s * .78, .67, 1.5), .22, .14, PLAIN), '#2f3a4a'))
        for z in (-1.4, 1.1):
            g.add(wheel(.20, .12, .55, 5, max(lv, 1), ALLOY), move(s * .96, .20, z) @ (rot('y', 90) if s > 0 else rot('y', -90))), g.add(bar((s * .78, .20, z), (s * .78, .55, z), .05, .05, GALV, up=(0, 0, 1)))
    for z in (-1.4, 1.1):
        g.add(bar((-.80, .50, z), (.80, .50, z), .06, .06, GALV))
    return g


# ---- crane ---------------------------------------------------------------------------------------

CRANE_AT = dict(pivot=(0, 2.35, 1.45), angle=63, length=26.0, hook=(0, 7.6))


def crane_tip():
    p, a = np.array(CRANE_AT['pivot'], float), math.radians(CRANE_AT['angle'])
    return p + np.array([0, math.sin(a), -math.cos(a)]) * CRANE_AT['length']


def crane_mobile(lv):
    """All terrain crane, 60 t: carrier along x on its outriggers, boom of 26 m over the long side towards -z."""
    b = lambda v: v if lv == 0 else 0
    c = Geo()                                                        # carrier, built along z and turned at the end
    c.add(block(2.45, .62, 9.6, CRANE, b(.04)), move(0, .92, .45)), c.add(block(2.55, .10, 7.4, STEEL, 0), move(0, 1.52, 1.4))
    c.add(slab([(-5.75, .55, .05), (-5.78, 1.35, .15), (-5.50, 2.62, .15), (-4.05, 2.70, .10), (-4.05, .75)], 2.50, CRANE, b(.07) or .02, pick(lv, 2, 1, 1), seg=2 if lv == 0 else 1))
    x = 1.254
    c.add(side_plate([(-5.42, 1.55), (-5.30, 2.45), (-4.35, 2.50), (-4.35, 1.55)], x, GLASS, r=.05, seg=1))
    c.add(quad(*[(s * 1.08, y, z) for s, y, z in ((1, 1.52, -5.758), (-1, 1.52, -5.758), (-1, 2.46, -5.552), (1, 2.46, -5.552))], GLASS))
    c.add(block(2.5, .32, .25, STEEL, b(.03)), move(0, .52, -5.72))
    for z in (-3.35, -1.75, 2.55, 4.05):
        c.add(axle(z, 1.27, .60, .40, lv, .55, 8, WHITE))
        if lv < 2:
            for s in (-1, 1):
                th = np.radians(np.linspace(15, 165, pick(lv, 6, 4)))
                c.add(skin([[(s * xx, .60 + .70 * math.sin(t), z + .70 * math.cos(t)) for xx in (.85, 1.29)] for t in th], TRIM, (0, 0, z)))
    for z in (-.35, 5.05):                                           # outriggers
        c.add(bar((-3.15, .78, z), (3.15, .78, z), .30, .34, CRANE)), c.add(block(2.5, .52, .5, CRANE, 0), move(0, .60, z))
        for s in (-1, 1):
            c.add(rod((s * 3.1, .1, z), (s * 3.1, 1.05, z), .11, STEEL, pick(lv, 8, 5, 4))), c.add(block(.55, .09, .55, STEEL, 0), move(s * 3.1, .06, z)), c.add(tone(block(.95, .07, .95, PLAIN, 0), '#8a7350'), move(s * 3.1, 0, z))
    if lv < 2:
        for s in (-1, 1):
            c.add(quad(*[(s * .95 + d * .17, y, -5.85) for y, d in ((.60, 1), (.60, -1), (.78, -1), (.78, 1))], LAMP)), c.add(block(.12, .40, .22, TRIM, 0), move(s * 1.45, 1.95, -5.45))
            c.add(block(.45, .45, 1.3, STEEL, b(.02)), move(s * 1.03, .55, .85))
    g = Geo().add(c, move(1.15, 0, 0) @ rot('y', 90))
    # Upper structure: turntable, frame, cab, winch, counterweight. It works towards -z.
    g.add(lathe([(.95, 1.60), (.95, 1.80), (0, 1.80)], STEEL, pick(lv, 16, 9, 6)).moved(rot('x', -90)))
    for s in (-1, 1):
        g.add(slab([(-1.9, 1.80), (-1.6, 2.15), (1.1, 2.75), (1.85, 2.75), (1.9, 1.80)], .10, CRANE, .01, 1), move(s * .55, 0, 0))
    g.add(block(2.5, 1.05, .95, CRANE, b(.05)), move(0, 1.80, 2.55)), g.add(block(2.52, .52, .90, STEEL, b(.03)), move(0, 2.86, 2.55)), g.add(block(1.9, .75, 1.6, CRANE, b(.05)), move(.35, 1.82, 1.3))
    g.add(slab([(-1.95, 1.75, .05), (-2.05, 2.35, .1), (-1.55, 3.10, .12), (-.35, 3.12, .08), (-.35, 1.75)], .92, CRANE, b(.05) or .02, 1), move(-1.02, 0, 0))
    g.add(side_plate([(-1.88, 2.30), (-1.50, 2.98), (-.50, 3.0), (-.50, 2.30)], -.555, GLASS, both=False, r=.04, seg=1).moved(np.eye(4)) if lv == 2 else side_plate([(-1.88, 2.25), (-1.50, 2.98), (-.50, 3.0), (-.50, 2.25)], .464, GLASS, r=.04, seg=1).moved(move(-1.02, 0, 0)))
    g.add(quad((-.62, 2.36, -2.052), (-1.42, 2.36, -2.052), (-1.42, 3.05, -1.592), (-.62, 3.05, -1.592), GLASS))
    # Boom.
    p, a = np.array(CRANE_AT['pivot'], float), math.radians(CRANE_AT['angle'])
    d, up = np.array([0, math.sin(a), -math.cos(a)]), np.array([0, math.cos(a), math.sin(a)])
    at_ = lambda s, h=0., x=0.: p + d * s + up * h + (x, 0, 0)
    for s0, s1, w, h, m in ((-.6, 9.8, .84, 1.02, CRANE), (9.0, 15.6, .72, .88, BOOM), (15.0, 21.2, .61, .75, BOOM), (20.6, 26.0, .50, .62, BOOM)):
        shape = outline([(-w / 2, -h * .28), (-w * .30, -h / 2), (w * .30, -h / 2), (w / 2, -h * .28), (w / 2, h / 2), (-w / 2, h / 2)], b(.05), 1)
        g.add(sweep(shape, [at_(s0, .35), at_(s1, .35)], m, up=up))
        if lv < 2:
            g.add(sweep(rect(w + .08, h + .08), [at_(s1 - .28, .35), at_(s1, .35)], m, up=up))
    g.add(rod(at_(0, 0) + (0, -.35, -2.1), at_(5.4, -.12), .16, CRANE, pick(lv, 9, 6, 4))), g.add(rod(at_(2.9, -.32), at_(5.4, -.12), .11, CHROME, pick(lv, 8, 5, 4)))
    tip = at_(26.0, .1)
    for s in (-1, 1):
        g.add(bar(at_(25.7, .35, s * .20), tip + d * .55 + (s * .20, -.25, -.1), .04, .5, STEEL, up=up))
        if lv < 2:
            g.add(lathe([(0, -.03), (.27, -.03), (.27, .03), (0, .03)], STEEL, 9), move(*(tip + d * .45 + (s * .08, -.12, -.1))) @ rot('y', 90))
    return g


def crane_sling(lv):
    """Hook block with a four leg sling, origin at the hook. It ends on the lifting points of a hydroplane, 3.3 m lower."""
    g = tone(block(.42, .62, .26, PLAIN, .05 if lv == 0 else 0), '#d8a11c').moved(move(0, .42, 0))
    g.add(tone(rod((0, .12, 0), (0, .45, 0), .06, PLAIN, 5), '#2a2d31'))
    if lv < 2:
        g.add(tone(tube([(0, .16, 0), (.10, .08, 0), (.11, -.04, 0), (.02, -.12, 0), (-.09, -.07, 0)], [.05, .05, .055, .045, .02], PLAIN, 5), '#2a2d31'))
    for x, z in ((1.1, -1.7), (-1.1, -1.7), (1.1, 2.0), (-1.1, 2.0)):
        a, e = np.array([0, -.05, 0]), np.array([x, -3.3, z])
        w = unit(np.cross(e - a, (0, 1, 0))) * .045
        g.add(tone(twin_sided(quad(a - w, a + w, e + w, e - w, PLAIN)), '#d9d4c4'))
        g.add(tone(block(.10, .14, .10, PLAIN, 0), '#8f9497'), move(x, -3.44, z))
    return g


# ---- the package ---------------------------------------------------------------------------------

PAIRS = [('#f2df2e', '#1f62ae'), ('#c8281f', '#f2f2ee'), ('#f2f2ee', '#16417c'), ('#17191c', '#e4b400'), ('#e07a1f', '#17304f'), ('#0f7a4a', '#f2f2ee')]
LIVERIES = dict(tints={'1': [a for a, _ in PAIRS], '2': [b for _, b in PAIRS]}, paired=True)
CANOPY = dict(tints=['#f0f0ec', '#f0f0ec', '#c8322a', '#2f8a52', '#2b5fa8', '#1d2a44', '#e4b400', '#23262b'])
TEAM = dict(tints=['#1f4fa3', '#c8281f', '#16181b', '#e4b400', '#0f7a4a', '#f0f0ec', '#d9641e'])

PARTS = {
    'crane_mobile': (crane_mobile, dict(tints=['#e0b21a', '#c8281f', '#e8e8e4', '#e0b21a'])), 'crane_sling': (crane_sling, dict(lift=3.3)),
    'hydro_boat': (hydroplane, dict(**LIVERIES, waterline=.42)), 'hydro_trailer': (hydro_trailer, LIVERIES), 'tunnel_cradle': (tunnel_cradle, LIVERIES),
    'tent_3x3': (tent_3x3, CANOPY), 'tent_6x12': (tent_6x12, CANOPY), 'tent_hospitality': (tent_hospitality, dict(tints=['#f0f0ec'])),
    'grandstand': (grandstand, dict(seats=seats())), 'tv_tower': (tv_tower, TEAM), 'judges_tower': (judges_tower, TEAM), 'start_clock': (start_clock, dict(
        decals={k: dict(text=k[1:], colour='#17191b', back=None, font='bold') for k in ('n60', 'n15', 'n30', 'n45')})),
    'start_clock_hand': (start_clock_hand, dict(attach='start_clock', at=[0, 3.35, -.16], axis='z', rpm=1)), 'line_pole': (line_pole, {}),
    'speaker_stack': (speaker_stack, {}), 'tool_cart': (tool_cart, TEAM), 'boat_dolly': (boat_dolly, {}), 'fuel_cans': (fuel_cans, {}), 'drum': (drum, dict(tints=['#2b5fa8', '#c8281f', '#e8e8e4', '#1b1d20'])),
    'generator': (generator, dict(tints=['#e8e8e4', '#e0b21a', '#3f6b4f'])), 'toilet': (toilet, dict(tints=['#2f6fa0', '#2f6fa0', '#3f8a6a', '#8a8f93'])),
    'barrier_crowd': (barrier_crowd, {}), 'fence_panel': (fence_panel, {}), 'banner_wall': (banner_wall, TEAM), 'flag_teardrop': (flag_teardrop, TEAM), 'flag_pole': (flag_pole, TEAM),
    'pit_dock': (pit_dock, dict(float=True, draft=.35)), 'barge_committee': (barge_committee, dict(float=True, draft=.18, tints=TEAM['tints'])),
}


def piece(name):
    make, extras = PARTS[name]
    g = make(0)
    lo, hi = g.bounds()
    p = part(name, length=round(float(hi[2] - lo[2]), 2), beam=round(float(hi[0] - lo[0]), 2), height=round(float(hi[1]), 2), **extras)
    p.add(g)
    p.floor = -1.5 if extras.get('float') else None if name in ('crane_sling', 'start_clock_hand') else 0
    if name == 'crane_mobile':
        t, h = crane_tip(), CRANE_AT['hook'][1]
        p.extras['hook'] = [round(float(v), 2) for v in (0, h, t[2] - .35)]
        for s in (-.06, .06):
            p.wire([(s, t[1] + .1, t[2] - .35), (s, h + 1.0, t[2] - .35)], .011, '#24272a')
    if name == 'judges_tower':
        p.wire([(-2.1, 11.0, 1.2), (-2.1, 13.0, 1.2)], .008, '#d8dadb')
    return p.lod(1, make(1)).lod(2, make(2))


def dressed(name, L, i=0):
    """For pictures: colours of tint slots and single tints."""
    make, extras = PARTS[name]
    t = extras.get('tints')
    out = Geo()
    g = make(L)
    for c in g.chunks:
        C = np.ones((len(c.P), 4)) if c.C is None else c.C.copy()
        if isinstance(t, dict) and c.mat.endswith('_slots'):
            s = np.floor(c.uv[:, 0] * 8).astype(int)
            for k, v in t.items():
                C[s == int(k), :3] *= rgb(v[i % len(v)])
        elif isinstance(t, list) and '_tint' in c.mat:
            C[:, :3] *= rgb(t[i % len(t)])
        out.chunks.append(Chunk(c.mat, c.P, c.N, c.uv, c.F, c.label, C))
    lo, hi = g.bounds()
    print(f'[raceday] {name} level {L}: {g.tris()} triangles, size {np.round(hi - lo, 2)}')
    p = part(f'{name}_{L}')
    p.add(out)
    if name == 'crane_mobile':
        p.wires = piece(name).wires
    return p


SHEETS = {   # name: ([(part, x, z, heading, colour)], view)
    'boats': ([('hydro_boat', -6.2, 1.5, 32, 0), ('hydro_trailer', 4.2, 3.5, 112, 1), ('tunnel_cradle', 2.6, -5.0, 38, 4)], {'pos': (-1.5, 5.2, -20), 'look': (-.6, 1.1, 0), 'fov': 32}),
    'crane': ([('crane_mobile', 0, 0, -28, 0), ('crane_sling', 0, 0, -28, 0), ('hydro_boat', 0, 0, -28, 2)], {'pos': (-16, 5, -34), 'look': (1, 10.2, -3), 'fov': 42}),
    'tents': ([('tent_3x3', -11.5, -4, 12, 2), ('tent_3x3', -7.5, -4.2, -6, 3), ('tent_6x12', -6, 7, 0, 0), ('tent_hospitality', 12, 6, -12, 0), ('banner_wall', 2.5, -4.5, 8, 0), ('flag_teardrop', 6.8, -6, 0, 1), ('flag_teardrop', 8.4, -6, 10, 3), ('flag_pole', -13.5, 0, 0, 0)],
              {'pos': (-4, 4.5, -32), 'look': (1.5, 2.6, 0), 'fov': 36}),
    'towers': ([('grandstand', -8.5, 3, 24, 0), ('tv_tower', -.8, -1, 12, 1), ('judges_tower', 5.8, 2, -18, 0), ('start_clock', 11.6, -2.5, -14, 0), ('start_clock_hand', 11.6, -2.5, -14, 0), ('line_pole', 14.6, -2, 0, 0)], {'pos': (1, 3.4, -30), 'look': (1.6, 3.7, 0), 'fov': 35}),
    'gear': ([('tool_cart', -5.6, -1, 15, 1), ('fuel_cans', -4.2, -1.4, 0, 0), ('drum', -3.3, -.6, 0, 0), ('drum', -2.75, -.2, 40, 2), ('generator', -.4, 1, -48, 1), ('toilet', 2.0, .8, -10, 0), ('toilet', 3.3, 1, -8, 2), ('speaker_stack', 4.9, -.4, -20, 0),
              ('barrier_crowd', -3.6, -3.4, 8, 0), ('barrier_crowd', -1.2, -3.3, -4, 0), ('fence_panel', 2.6, -2.6, 0, 0), ('boat_dolly', -8.8, 1.5, 28, 0)], {'pos': (-1.6, 2.6, -14.5), 'look': (-1.5, .9, 0), 'fov': 40}),
    'dock': ([('pit_dock', -6, 0, 0, 0), ('pit_dock', .2, 0, 0, 0), ('hydro_boat', -3, -4.2, 90, 3), ('barge_committee', 7.6, 1.5, 38, 0)], {'pos': (-3, 4.2, -21), 'look': (.4, .8, 0), 'fov': 34}),
}


def sheet_of(name, level=0):
    rows, view = SHEETS[name]
    items = []
    for n, x, z, h, i in rows:
        M = move(x, 0, z) @ rot('y', -h)
        if n == 'crane_sling' or (name == 'crane' and n == 'hydro_boat'):
            t = crane_tip()
            M = M @ move(0, CRANE_AT['hook'][1] - (0 if n == 'crane_sling' else 3.3 + .85), t[2] - .35)
        elif n == 'start_clock_hand':
            M = M @ move(0, 3.35, -.16) @ rot('z', -40)
        elif name == 'dock' and n == 'hydro_boat':
            M = move(0, -.42, 0) @ M
        items.append((dressed(n, level, i), M))
    pictures(f'raceday-{name}' + (f'-{level}' if level else ''), items, view, (1500, 800), on='water' if name == 'dock' else 'ground', sun=(38, 44))


if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if args:
        level = int(args[-1]) if args[-1].isdigit() else 0
        for name in [a for a in args if not a.isdigit()] or list(SHEETS):
            sheet_of(name, level)
    else:
        print(save('raceday', [piece(n) for n in PARTS], max_kb=260, shades=16, grid=.002))
