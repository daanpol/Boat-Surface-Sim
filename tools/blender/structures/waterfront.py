"""Small things at the water's edge: marks, buoys, lifts, lamps, poles, boulders, the towers around Marathon.
Boards with numbers are drawn by the engine on `mark_pile`. Docks and sea walls are generated from their lines."""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from st import *  # noqa: E402,F403

mat('timber_pile', '#86796a', .92)
mat('timber_new', '#a58c68', .88)
mat('timber_thatch', '#8f7d5f', .97)
mat('metal_galv', '#a7abad', .5)
mat('metal_alu', '#c3c7c9', .4)
mat('plain_white', '#eef0ee', .4)
mat('plain_black', '#1a1c1e', .5)
mat('plain_red', '#b3271e', .45)
mat('plain_green', '#1c7a3f', .45)
mat('plain_orange', '#e2571c', .5)
mat('plain_blue', '#24507a', .4)
mat('plain_buoy', '#f2f2ec', .45)
mat('steel_light', '#7d4a34', .7)
mat('concrete_pad', '#b6b1a5', .88)
mat('fabric_flag_tint_sway', '#ffffff', .8)
mat('fabric_red_sway', '#a32030', .85)
mat('fabric_pale_sway', '#f0eee8', .85)
mat('fabric_canton_sway', '#22335e', .85)
mat('rock_coral', '#b9b09c', .95)
mat('rock_grey', '#8f8c85', .93)
mat('light_white', '#fff3da', .3)
mat('light_red', '#ff4030', .3)


def stand(geo):                                 # lathe turns about w: put its axis upright
    return geo.moved(rot('x', -90))


def pile(r, y0, y1, material='timber_pile', seg=9, lean=(0, 0)):
    return tube([(0, y0, 0), (lean[0], y1, lean[1])], [r * 1.08, r], material, seg)


def around(degrees, r):
    a = math.radians(degrees)
    return r * math.cos(a), r * math.sin(a)


def marks():
    out = []
    p = part('mark_pile', height=5.2, blocks=[{'r': .4}])
    p.add(pile(.17, -4, 5.2)).add(stand(lathe([(.19, 5.16), (.19, 5.24), (0, 5.3)], 'metal_galv', 9)))
    out.append(p)
    # Three piles tied together with a platform, lantern and battery box: lighted marks and channel entrances.
    p = part('mark_dolphin', height=6.0, blocks=[{'r': 1.2}], lamps=[[0, 6.55, 0, '#ff4030']])
    for a in (90, 210, 330):
        (x0, z0), (x1, z1) = around(a, 1.15), around(a, .42)
        p.add(tube([(x0, -4, z0), (x1, 5.6, z1)], [.19, .16], 'timber_pile', 9))
    for y in (1.6, 4.2):
        for a in (90, 210, 330):
            k = 1.15 - (y + 4) / 9.6 * .73
            (x0, z0), (x1, z1) = around(a, k), around(a + 120, k)
            p.add(bar((x0, y, z0), (x1, y, z1), .07, .22, 'timber_pile'))
    p.add(block(1.3, .09, 1.3, 'timber_pile', .01).moved(move(0, 5.55, 0)))
    p.add(block(.42, .34, .3, 'metal_galv', .02).moved(move(-.3, 5.64, .2)))
    p.add(rod((.1, 5.64, 0), (.1, 6.35, 0), .05, 'metal_galv'))
    p.add(stand(lathe([(.09, 0), (.12, .05), (.12, .22), (.05, .3), (0, .3)], 'light_red', 10)).moved(move(.1, 6.35, 0)))
    p.add(quad((-.32, 6.0, .33), (.12, 6.0, .33), (.12, 6.4, .05), (-.32, 6.4, .05), 'plain_black', True))
    for i in range(9):
        p.add(rod((-.18, .3 + .5 * i, 1.12 - .062 * i), (.18, .3 + .5 * i, 1.12 - .062 * i), .015, 'metal_galv', 5))
    out.append(p)
    for name, m, flat_top in (('buoy_can', 'plain_green', True), ('buoy_nun', 'plain_red', False)):
        p = part(name, float=True, length=1.2, height=1.6)
        prof = [(0, -1.1), (.5, -1.0), (.62, -.3), (.62, .1), (.48, .2)]
        prof += [(.48, 1.45), (.42, 1.52), (0, 1.52)] if flat_top else [(.52, .62), (.16, 1.62), (.08, 1.68), (0, 1.68)]
        y = 1.5 if flat_top else 1.66
        p.add(stand(lathe(prof, m, 18, r=.03)))
        p.add(tube([(-.09, y, 0), (-.07, y + .2, 0), (.07, y + .2, 0), (.09, y, 0)], .018, 'metal_galv', 6))
        out.append(p)
    p = part('buoy_mooring', float=True, length=.6, height=.4)
    p.add(stand(lathe([(0, -.3), (.2, -.24), (.3, 0), (.24, .2), (.1, .29), (0, .3)], 'plain_buoy', 16)))
    p.add(stand(lathe([(.292, -.045), (.306, 0), (.292, .05)], 'plain_blue', 16)))
    p.add(tube([(-.05, .28, 0), (-.04, .37, 0), (.04, .37, 0), (.05, .28, 0)], .012, 'metal_galv', 5))
    out.append(p)
    p = part('buoy_info', float=True, length=.8, height=1.5)      # white slow speed buoy with orange bands
    p.add(stand(lathe([(0, -.9), (.3, -.85), (.36, -.1), (.23, .0), (.23, 1.35), (.18, 1.42), (0, 1.42)], 'plain_white', 14)))
    for y in (.35, .95, 1.22):
        p.add(stand(lathe([(.237, y), (.237, y + .07)], 'plain_orange', 14)))
    out.append(p)
    return out


def dock_gear():
    out = []
    p = part('pile_cap', height=1.6)
    p.add(pile(.14, -4, 1.6)).add(stand(lathe([(.17, 1.56), (.17, 1.62), (0, 1.76)], 'plain_white', 9)))
    out.append(p)
    p = part('pile_plain', height=1.75)
    p.add(tube([(0, -4, 0), (.02, 1.72, .01), (.02, 1.76, .01)], [.15, .135, .10], 'timber_pile', 8))
    out.append(p)
    p = part('boat_lift', length=4.4, beam=4.0, height=3.4)       # four piles, two beams, cradle with bunks
    for x in (-2, 2):
        for z in (-1.7, 1.7):
            p.add(pile(.15, -4, 3.3, seg=8).moved(move(x, 0, z)))
        p.add(shape_beam((x, 3.2, -2.1), (x, 3.2, 2.1), i_section(.15, .25, .014, .01), 'metal_alu'))
        p.add(rod((x, 3.42, -2.0), (x, 3.42, 2.0), .04, 'metal_galv', 7))
        p.add(block(.3, .3, .34, 'plain_white', .03).moved(move(x, 3.36, -1.85)))
        for z in (-1.4, 1.4):
            p.wire([(x, 3.4, z), (x, .85, z)], .008, '#8d9194')
    for z in (-1.4, 1.4):
        p.add(shape_beam((-2, .75, z), (2, .75, z), i_section(.13, .22, .014, .01), 'metal_alu'))
    for x in (-.75, .75):
        p.add(bar((x, 1.0, -2.2), (x, 1.0, 2.2), .12, .2, 'timber_new', chamfer=.01))
    out.append(p)
    p = part('dock_box', height=.7)
    p.add(block(1.4, .55, .6, 'plain_white', .03, 2, taper=.96)).add(block(1.46, .09, .66, 'plain_white', .03).moved(move(0, .55, 0)))
    out.append(p)
    p = part('power_pedestal', height=1.1)
    p.add(block(.26, 1.0, .22, 'plain_white', .02)).add(block(.28, .1, .24, 'light_white', .02).moved(move(0, 1.0, 0)))
    out.append(p)
    p = part('dock_ladder', height=1.6)
    for x in (-.2, .2):
        p.add(tube([(x, -1.1, 0), (x, .95, 0), (x, 1.05, .12), (x, .9, .3)], .02, 'metal_alu', 6))
    for i in range(6):
        p.add(rod((-.2, -.9 + .3 * i, 0), (.2, -.9 + .3 * i, 0), .014, 'metal_alu', 5))
    out.append(p)
    p = part('fuel_pump', height=1.9)
    p.add(block(.9, .12, .7, 'concrete_pad', .02)).add(block(.6, 1.35, .42, 'plain_white', .03, 2).moved(move(0, .12, 0)))
    p.add(block(.64, .3, .46, 'plain_red', .03).moved(move(0, 1.47, 0)))
    p.add(quad((-.22, 1.05, .216), (.22, 1.05, .216), (.22, 1.35, .216), (-.22, 1.35, .216), 'plain_black'))
    p.add(tube([(.31, .9, 0), (.45, .5, .05), (.42, .25, .1), (.33, .6, .16), (.31, 1.1, .12)], .018, 'plain_black', 6))
    out.append(p)
    p = part('tiki_hut', height=5.2)                               # palm thatch on four posts, every bar in the Keys has one
    for x in (-2.3, 2.3):
        for z in (-2.3, 2.3):
            p.add(pile(.12, 0, 2.6, 'timber_new', 8).moved(move(x, 0, z)))
    rng = np.random.default_rng(3)
    a = np.linspace(0, 2 * math.pi, 28, endpoint=False)
    sq = .8 / np.maximum(np.abs(np.cos(a)), np.abs(np.sin(a))) ** .7
    for r0, y0, r1, y1 in ((4.3, 2.15, 2.7, 3.35), (3.1, 3.05, 1.5, 4.2), (1.9, 3.95, .1, 5.2)):
        lo = np.stack([r0 * sq * np.cos(a), y0 + rng.uniform(-.09, .09, 28), r0 * sq * np.sin(a)], 1)
        hi = np.stack([r1 * sq * np.cos(a), np.full(28, y1), r1 * sq * np.sin(a)], 1)
        p.add(patch(np.stack([lo, hi], 1)[::-1], 'timber_thatch', wrap_u=True))
        p.add(tinted(patch(np.stack([lo - [0, .12, 0], hi - [0, .14, 0]], 1), 'timber_thatch', wrap_u=True), .35))
    out.append(p)
    return out


def flag_pole(name, **extras):
    p = part(name, height=9, **extras)
    p.add(stand(lathe([(.22, 0), (.22, .2, .02), (.075, .22), (.045, 8.9), (.045, 8.95), (.09, 9.0), (.09, 9.1), (0, 9.17)], 'metal_alu', 9)))
    return p


def cloth(w, h, y, kinds, n=14, off=0.):
    """Flag that streams to -z from the pole, one material per strip from the foot up. UV0.x = distance from the hoist."""
    g, m = Geo(), len(kinds)
    for j, kind in enumerate(kinds):
        a, b = y - h + h * j / m, y - h + h * (j + 1) / m
        for s in (1, -1):
            V = [(s * off, v, -w * i / n) for i in range(n + 1) for v in (a, b)]
            g.add(chunk(kind, V, [(s, 0, 0)] * len(V), [(w * i / n, v) for i in range(n + 1) for v in (a, b)], grid_faces(n + 1, 2)))
    return g


def flags():
    us = flag_pole('flag_us')
    us.add(cloth(2.4, 1.4, 8.8, ['fabric_red_sway' if j % 2 == 0 else 'fabric_pale_sway' for j in range(13)]))
    us.add(cloth(.96, 1.4 * 7 / 13, 8.8, ['fabric_canton_sway'] * 3, 6, .012))
    plain = flag_pole('flag_plain', tints=['#c23a28', '#1f4f86', '#e8b81f', '#ffffff', '#1e7a4b'])
    plain.add(cloth(2.2, 1.3, 8.8, ['fabric_flag_tint_sway'] * 4))
    return [us, plain]


def lamps():
    out = []
    p = part('street_lamp', height=9.5, lamps=[[0, 9.3, -2.1, '#ffd9a0']])
    p.add(stand(lathe([(.24, 0), (.24, .25, .03), (.10, .3), (.065, 9.0), (0, 9.05)], 'metal_galv', 9)))
    p.add(tube([(0, 8.9, 0), (0, 9.35, -.5), (0, 9.5, -1.5)], .035, 'metal_galv', 7))
    p.add(block(.3, .12, .75, 'metal_galv', .03).moved(move(0, 9.4, -1.8))).add(block(.22, .03, .5, 'light_white', 0).moved(move(0, 9.375, -1.8)))
    out.append(p)
    p = part('dock_lamp', height=3.2, lamps=[[0, 3.0, 0, '#ffd9a0']])
    p.add(stand(lathe([(.09, 0), (.05, .15), (.04, 2.75), (.05, 2.8)], 'plain_black', 8)))
    p.add(stand(lathe([(.05, 2.8), (.13, 2.85), (.14, 3.05), (.06, 3.15)], 'light_white', 9)))
    p.add(stand(lathe([(.18, 3.12), (.03, 3.26), (0, 3.27)], 'plain_black', 9)))
    out.append(p)
    p = part('wood_pole', height=11, stretch=5, clamps=[[-1.1, 10.5, 0], [0, 11.1, 0], [1.1, 10.5, 0]])
    p.add(tube([(0, -1, 0), (0, 11, 0)], [.17, .11], 'timber_pile', 9)).add(bar((-1.25, 10.2, .13), (1.25, 10.2, .13), .1, .12, 'timber_pile'))
    for x in (-1.1, 0, 1.1):
        p.add(stand(lathe([(.03, 0), (.055, .04), (.03, .09), (.055, .14), (.02, .2), (0, .2)], 'plain_black', 7)).moved(move(x, 10.27 if x else 11, .13 if x else 0)))
    p.add(stand(lathe([(0, 0), (.24, .02), (.24, .78), (.2, .84), (0, .86)], 'metal_galv', 12)).moved(move(.36, 8.4, 0)))
    out.append(p)
    return out


def boulders():
    from mathutils import noise
    out = []
    for i in range(4):
        rng = np.random.default_rng(20 + i)
        size = np.array([.75, .54, .62]) * rng.uniform(.85, 1.15, 3)
        g = []
        for a in range(17):
            line = []
            for b in range(12):
                th, ph = 2 * math.pi * a / 17, math.pi * b / 11
                d = Vector((math.sin(ph) * math.cos(th), math.cos(ph), math.sin(ph) * math.sin(th)))
                k = 1 + .30 * noise.noise(d * 1.4 + Vector((i * 7, 0, 0))) + .13 * noise.noise(d * 3.4 + Vector((0, i * 5, 0)))
                line.append(np.array(d) * min(k, .98 + .12 * abs(noise.noise(d * .9))) * size)      # broken faces
            g.append(line)
        p = part(f'boulder_{i + 1}', height=1.0)
        p.add(patch(np.array(g)[::-1], 'rock_coral' if i % 2 == 0 else 'rock_grey', wrap_u=True))
        out.append(p)
    return out


def towers():
    out = []
    # Water tower of the aqueduct authority: sphere on a stem.
    p = part('water_tower', height=38)
    p.add(stand(lathe([(3.6, 0), (2.2, 2.6), (1.5, 6), (1.35, 25), (2.0, 27.5), (4.6, 29.2), (6.2, 31.8), (6.4, 33.4), (5.7, 35.8), (3.6, 37.6), (1.2, 38.3), (0, 38.4)], 'plain_white', 28, smooth=60)))
    p.add(stand(lathe([(.9, 38.3), (.9, 39.0), (0, 39.1)], 'metal_galv', 10)))
    out.append(p)
    # Radio mast of Boot Key, guyed, red and white. Lines keep it from flickering at 3 km.
    p = part('radio_mast', height=92)
    H, w = 92, .45
    for k in range(12):
        y0, y1, c = H * k / 12, H * (k + 1) / 12, '#c23a28' if k % 2 == 0 else '#e8e8e2'
        for a in (90, 210, 330):
            (x, z), (u, v) = around(a, w), around(a + 120, w)
            p.wire([(x, y0, z), (x, y1, z)], .05, c)
            p.wire([(x, y0, z), (u, (y0 + y1) / 2, v), (x, y1, z)], .022, c)
    for y, r in ((30, 34), (60, 48), (90, 62)):
        for a in (30, 150, 270):
            x, z = around(a, r)
            p.wire([(0, y, 0), (x, 0, z)], .012, '#6d7275')
    p.add(block(2.4, .8, 2.4, 'concrete_pad', .05)).add(block(.5, .5, .5, 'light_red', .05).moved(move(0, H, 0)))
    out.append(p)
    # Sombrero Key light: iron skeleton of 1858 on piles, 48 m over all.
    p = part('sombrero_light', height=48)
    H = 38

    def corner(k, y):
        x, z = around(45 * k, 8.5 - 6.1 * max(y, 0) / H)
        return x, y, z
    for k in range(8):
        p.add(tube([corner(k, -3), corner(k, 0), corner(k, H)], .17, 'steel_light', 7))
        for y in (4.5, 11.5, 18.5, 25.5, 32):
            p.add(bar(corner(k, y), corner(k + 1, y), .16, .2, 'steel_light'))
        for y0, y1 in ((0, 4.5), (4.5, 11.5), (11.5, 18.5), (18.5, 25.5), (25.5, 32), (32, H)):
            p.wire([corner(k, y0), corner(k + 1, y1)], .035, '#6b4030').wire([corner(k + 1, y0), corner(k, y1)], .035, '#6b4030')
    p.add(stand(lathe([(1.05, 9), (1.05, 38)], 'steel_light', 14)))
    p.add(stand(lathe([(0, 11.4), (5.2, 11.4), (5.2, 11.6), (0, 11.62)], 'steel_light', 16))).add(block(6, 3.2, 6, 'plain_white', .05).moved(move(0, 11.6, 0)))
    p.add(stand(lathe([(4.6, 14.8), (.8, 17), (0, 17)], 'steel_light', 8))).add(stand(lathe([(0, H), (3.3, H), (3.3, H + .2), (0, H + .22)], 'steel_light', 16)))
    p.add(stand(lathe([(1.7, H + .2), (1.7, H + 1.4)], 'steel_light', 16))).add(stand(lathe([(1.65, H + 1.4), (1.65, H + 4)], 'glass_lantern', 16)))
    p.add(stand(lathe([(1.95, H + 4), (1.5, H + 4.9), (.35, H + 5.8), (.2, H + 6.4), (0, H + 6.5)], 'steel_light', 16)))
    out.append(p)
    return out


def all_parts():
    return marks() + dock_gear() + flags() + lamps() + boulders() + towers()


if __name__ == '__main__':
    if 'look' in sys.argv:
        small = [p for p in all_parts() if p.extras.get('height', 1) < 12]
        half = len(small) // 2 + 1
        items = [(p, move(4.6 * (i % half), 0, -9 * (i // half))) for i, p in enumerate(small)]
        shot('waterfront', items, {'pos': (2.3 * half, 5, 34), 'look': (2.3 * half, 2.2, 0), 'fov': 46}, (1800, 800), sun=(200, 45), bake=True, samples=40)
    else:
        export('waterfront', all_parts(), max_kb=130)
