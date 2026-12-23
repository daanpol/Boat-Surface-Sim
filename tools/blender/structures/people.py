"""people.glb - spectators, crew and rescue people for shores, docks, stands and pits.

    run.mjs tools/blender/structures/people.py              export
    run.mjs tools/blender/structures/people.py -- look      pictures of every figure and level

Front at -z, feet on y = 0. Read figures.py for the meaning of UV0 (tint slot and wave weight).
"""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from st import *  # noqa: E402,F401,F403
import st  # noqa: E402
from figures import FREE, HAIR, SHIRT, SHORTS, SKIN, MATERIAL, Body, Dresser, rgb  # noqa: E402

mat(MATERIAL, '#ffffff', .78, 0)

SKINS = ['#f0c8a6', '#e6b48f', '#d9a27c', '#c68a63', '#a2694a', '#7c4c34', '#553224']
HAIRS = ['#1d1713', '#2e2119', '#4a3323', '#6b4a2e', '#9a7445', '#c9a86c', '#8d8a86', '#d8d5cf']
CAPS = ['#1d2a44', '#c8402f', '#e9e7e1', '#23262b', '#2f6fb0', '#6d6a5c', '#d9d2bf', '#e0a92e']
SHIRTS = ['#f2f2ef', '#f2f2ef', '#1f2937', '#23272e', '#8d949b', '#2c5fa8', '#c23b30', '#16324f', '#e4c04a', '#3f8a5b', '#e98a4b',
          '#d9728f', '#7fb4d8', '#6a4d8c', '#8b2f3a', '#b9c3a4']
BOTTOMS = ['#b9a688', '#8c8168', '#2b3442', '#24272c', '#5b6b7d', '#7d8790', '#d8d3c6', '#3d5a80', '#6b3b34', '#4f5a44']
TINTS = {'1': SHIRTS, '2': BOTTOMS, '3': SKINS, '4': HAIRS}


def prop(geo, wave=0.):
    """Something a figure holds or sits on: own colours, no tint."""
    for c in geo.chunks:
        hexes = c.mat
        c.C = np.concatenate([np.tile(rgb(hexes), (len(c.P), 1)), np.ones((len(c.P), 1))], 1) if hexes.startswith('#') else c.C
        c.mat, c.uv = MATERIAL, np.tile([.5 / 8, wave], (len(c.P), 1))
    return geo


def hang(s, x=.27, y=.905, z=.0):
    """An arm that hangs beside the body."""
    return dict(at=(s * x, y, z), elbow=(s * .25, 0, 1), fingers=(s * .02, -1, -.18), palm=(-s, 0, -.25))


def akimbo(s, y=1.03):
    """Hand on the hip."""
    return dict(at=(s * .245, y, .015), elbow=(s, .05, .35), fingers=(-s * .45, -.55, -.7), palm=(-s * .8, -.2, .2))


def stand(x=.12, z=0., s=1, out=.25, lift=0.):
    return dict(at=(s * x, .072 + lift, z), knee=(s * .12, 0, -1), toe=(s * out, 0, -1))


def camp_chair(level, colour='#27437c'):
    """Folding chair of cloth and tube, seat at .42 m."""
    g = Geo()
    seat = [(-.27, .45, .16), (-.27, .43, -.26), (.27, .43, -.26), (.27, .45, .16)]
    if level == 2:
        g.add(quad((-.27, .43, -.26), (.27, .43, -.26), (.27, .44, .18), (-.27, .44, .18), colour, True))
        g.add(quad((-.27, .44, .18), (.27, .44, .18), (.27, .90, .30), (-.27, .90, .30), colour, True))
        return g
    n = 5 if level == 0 else 3
    x = np.linspace(-.27, .27, n)
    sag = .045 * (1 - (x / .27) ** 2)
    rows = [[(a, .44 - s, -.27) for a, s in zip(x, sag)], [(a, .41 - s, -.02) for a, s in zip(x, sag)], [(a, .43 - s * .6, .17) for a, s in zip(x, sag)],
            [(a, .68, .235 + s) for a, s in zip(x, sag)], [(a, .92, .30 + s * .7) for a, s in zip(x, sag)]]
    for flip in (False, True):
        g.add(patch(rows, colour, flip=flip))
    k = 4 if level == 0 else 3
    for s in (-1, 1):
        g.add(rod((s * .29, 0, .25), (s * .29, .92, .32), .011, '#3a3d42', k, caps=False))
        g.add(rod((s * .29, 0, -.27), (s * .29, .64, -.29), .011, '#3a3d42', k, caps=False))
        g.add(rod((s * .29, .02, .25), (s * .27, .43, -.27), .009, '#3a3d42', k, caps=False))
        g.add(rod((s * .29, .02, -.27), (s * .27, .44, .18), .009, '#3a3d42', k, caps=False))
        g.add(quad((s * .29 - .035, .645, -.31), (s * .29 + .035, .645, -.31), (s * .29 + .035, .655, .26), (s * .29 - .035, .655, .26), colour, True))
    return g


BODIES = {}


def body(kind):
    if kind not in BODIES:
        BODIES[kind] = {
            'man': lambda: Body('male', age=.6, muscle=.55, weight=.58, height=.56),
            'big': lambda: Body('male', age=.72, muscle=.5, weight=.84, height=.55),
            'woman': lambda: Body('female', age=.55, muscle=.5, weight=.47, height=.52),
            'girl': lambda: Body('female', age=.42, muscle=.5, weight=.45, height=.5),
            'child': lambda: Body('male', age=.19, muscle=.5, weight=.5, height=.5),
        }[kind]()
    return BODIES[kind]


# ---- clothes -------------------------------------------------------------------------------------

def tee(d, **kw):
    d.shirt(**{'ease': .020, 'hang': .10, **kw})
    k = d.r['sleeve']
    for s in 'rl':
        d.tube('arm', s, k, kw.get('slot', SHIRT), [.018, .034][-len(k):], kw.get('colour', (1, 1, 1)), .003, shoulder=.014)
        d.tube('arm', s, d.r['arm'], SKIN)


def tank(d, **kw):
    top = .84
    d.shirt(**{'ease': .008, 'hang': .55, 'top': top, 'flare': .012, **kw})
    for s in 'rl':
        d.tube('arm', s, (.4, *d.r['arm'][1:]) if d.level == 0 else d.r['arm'][1:], SKIN, shoulder=0.)
    # Skin above the neckline: its lower edge hides under the cloth.
    d.shirt(ease=-.004, hang=9, fold=0, flare=0, slot=SKIN, hem=.69, top=1.0)
    if d.level == 0:                                                    # straps
        for s in (-1, 1):
            q = [d.section(t, 24, .007) for t in (.82, .91, .93, .91, .82)]
            i = [3, 4, 6, 9, 10]
            P = np.array([[r[k] * np.sin(a[k]) * .82, y + (.012 if k == 6 else 0), -r[k] * np.cos(a[k])] for (y, a, r), k in zip(q, i)]) * (s, 1, 1)
            d.out.add(ribbon(d, d.posed.trunk(P), .017, SHIRT))


def ribbon(d, path, half, slot):
    """A strap over the shoulder: one row of quads that faces away from the body."""
    from figures import Shell
    P = np.asarray(path)
    x = d.posed.Rc[:, 0] * half
    sh = Shell()
    a, b = sh.points(P - x), sh.points(P + x)
    sh.strip(a, b, slot, closed=False)
    g = sh.geo()
    mid = P.mean(0) - d.posed.Rc[:, 1] * .15
    for c in g.chunks:
        n = np.cross(c.P[c.F[:, 1]] - c.P[c.F[:, 0]], c.P[c.F[:, 2]] - c.P[c.F[:, 0]])
        bad = np.einsum('ij,ij->i', n, c.P[c.F].mean(1) - mid) < 0
        c.F[bad] = c.F[bad][:, ::-1]
        c.N[:] = unit(c.P - mid)
    return g


def shorts(d, ease=.030, slot=SHORTS, colour=(1, 1, 1), hem=None):
    d.pelvis(slot, colour)
    for s in 'rl':
        k = list(d.r['short'])
        if hem:
            k[-1] = hem
        d.tube('leg', s, k, slot, [-.012, ease * .7, ease][:len(k)] if len(k) == 3 else [-.004, ease], colour, .003)
        legs = list(d.r['leg'])
        if hem and hem < .8:
            legs = [hem - .12] + legs[(0 if hem < .7 else 1):]
        d.tube('leg', s, legs, SKIN)


def trousers(d, ease=.020, slot=SHORTS, colour=(1, 1, 1)):
    d.pelvis(slot, colour)
    k = (.10, .5, .98, 1.12, 1.5, 1.93) if d.level == 0 else (.10, 1.0, 1.95)
    for s in 'rl':
        d.tube('leg', s, k, slot, np.interp(k, (0, .15, .5, 1, 2), (-.014, -.010, ease * .7, ease, ease * 1.5)), colour, .004)


def shoes(d, kind='sneaker', colour='#e9e9e6', sole='#f4f4f2', skin=SKIN):
    for s in 'rl':
        d.foot(s, kind, colour, sole, skin=skin)


def hands(d, right=25, left=25, grip='', **kw):
    d.hand('r', right, grip='r' in grip, **kw)
    d.hand('l', left, grip='l' in grip, **kw)


# ---- the figures ---------------------------------------------------------------------------------

def stand_man(L):
    d = Dresser(body('man'), dict(hip=(.02, .950, .0), pelvis=(-4, 0, 3), chest=(4, 1, -2), head=(24, 4, 0), hand_r=hang(1, .275, .93, -.01), hand_l=akimbo(-1, 1.05),
                                  foot_r=stand(.17, -.09, 1, .45), foot_l=stand(.09, .03, -1, .2)), L, 1)
    tee(d), shorts(d), shoes(d), hands(d, 28, 30), d.neck(), d.head(), d.shell_of_hair(), d.shades()
    return d.out


def stand_woman(L):
    d = Dresser(body('woman'), dict(hip=(-.02, .885, .0), pelvis=(6, 0, -4), chest=(-6, 0, 3), head=(-18, 2, -3), hand_r=dict(at=(.17, 1.12, -.27), elbow=(.5, -1, .2), fingers=(-.45, .3, -1), palm=(-1, .1, .2)),
                                    hand_l=hang(-1, .235, .86, .01), foot_r=stand(.08, .02, 1, .15), foot_l=stand(.13, -.10, -1, .35)), L, 2)
    tank(d, hem=-.10), shorts(d, .022, hem=.42), shoes(d, 'flip', sole='#4b3a2c'), hands(d, 45, 22, 'r'), d.neck(), d.head(), d.shell_of_hair('long'), d.shades()
    if L == 0:
        d.out.add(prop(tube([(.095, 1.07, -.345), (.085, 1.20, -.350)], [.032, .043], '#c03327', 7)))
    return d.out


def cheer(L):
    d = Dresser(body('man'), dict(hip=(0, .950, .0), pelvis=(0, -2, 0), chest=(-4, -7, -4), head=(-4, -8, 0), wave='arm_r',
                                  hand_r=dict(at=(.30, 1.93, -.10), elbow=(1, -.1, .2), fingers=(-.05, 1, -.15), palm=(-.2, .15, -1), lift=(.055, .025, .0)),
                                  hand_l=dict(at=(-.30, 1.34, -.26), elbow=(-.6, -1, .25), fingers=(.2, 1, -.2), palm=(.9, 0, .3)),
                                  foot_r=stand(.16, .02, 1, .3), foot_l=stand(.16, -.05, -1, .3)), L, 3)
    tee(d), shorts(d), shoes(d, colour='#2c2f35'), hands(d, 78, 80, 'rl'), d.neck(), d.head(), d.eyes(), d.cap()
    return d.out


def shade_eyes(L):
    d = Dresser(body('big'), dict(hip=(.015, .945, .0), pelvis=(3, 0, 2), chest=(8, 2, 0), head=(14, 2, 0),
                                  hand_r=dict(at=(.235, 1.655, -.155), elbow=(1, -.35, -.1), fingers=(-1, .16, -.30), palm=(0, -.9, -.45), lift=(.03, .01, .0)),
                                  hand_l=akimbo(-1, 1.06), foot_r=stand(.17, -.04, 1, .35), foot_l=stand(.12, .02, -1, .3)), L, 4)
    tee(d, hang=.06), shorts(d, .036), shoes(d, 'flip', sole='#33291f'), hands(d, 8, 30), d.neck(), d.head('bald'), d.eyes(), d.brim_hat('#cbbf9e', .06, FREE, '#5a5140', .5)
    return d.out


def photo(L):
    d = Dresser(body('girl'), dict(hip=(0, .885, .0), pelvis=(0, 0, -3), chest=(0, -3, 2), head=(0, -2, 0), wave=None,
                                   hand_r=dict(at=(.115, 1.40, -.285), elbow=(.55, -1, .1), fingers=(-.25, 1, -.25), palm=(-1, -.1, .25)),
                                   hand_l=dict(at=(-.115, 1.40, -.285), elbow=(-.55, -1, .1), fingers=(.25, 1, -.25), palm=(1, -.1, .25)),
                                   foot_r=stand(.09, -.02, 1, .2), foot_l=stand(.12, .04, -1, .3)), L, 5)
    tee(d, hang=.45, hem=-.06), shorts(d, .018, hem=.45), shoes(d), hands(d, 35, 35, 'rl'), d.neck(), d.head(), d.shell_of_hair('tail')
    if L < 2:
        d.out.add(prop(block(.155, .078, .010, '#15171b', 0)), at((0, 1.455, -.335), -4))
    return d.out


def sit_chair(L):
    d = Dresser(body('big'), dict(hip=(0, .515, .06), pelvis=(0, -16, 0), chest=(0, -10, 0), head=(-14, 4, 0), wave=None,
                                  hand_r=dict(at=(.295, .70, -.20), elbow=(.9, -.4, .6), fingers=(-.1, -.15, -1), palm=(0, -1, .1)),
                                  hand_l=dict(at=(-.16, .66, -.17), elbow=(-1, -.3, .5), fingers=(.6, -.1, -1), palm=(.3, -1, 0)),
                                  foot_r=dict(at=(.17, .072, -.46), knee=(.15, 1, -.5), toe=(.3, 0, -1)), foot_l=dict(at=(-.19, .072, -.36), knee=(-.2, 1, -.5), toe=(-.3, 0, -1))), L, 6)
    tee(d), shorts(d, .032), shoes(d, colour='#dcdcd8'), hands(d, 24, 16), d.neck(), d.head(), d.cap(), d.shades()
    d.out.add(prop(camp_chair(L)))
    return d.out


def sit_ground(L):
    d = Dresser(body('woman'), dict(hip=(0, .125, .12), pelvis=(0, -14, 0), chest=(0, 12, 0), head=(10, -4, 0), wave=None,
                                    hand_r=dict(at=(.12, .475, -.42), elbow=(1, -.3, .3), fingers=(-.7, -.35, -.7), palm=(.1, -1, .2)),
                                    hand_l=dict(at=(-.09, .50, -.44), elbow=(-1, -.3, .3), fingers=(.8, -.35, -.5), palm=(-.1, -1, .2)),
                                    foot_r=dict(at=(.13, .070, -.52), knee=(.14, 1, 0), toe=(.15, 0, -1)), foot_l=dict(at=(-.14, .070, -.46), knee=(-.16, 1, 0), toe=(-.2, 0, -1))), L, 7)
    tank(d, hem=-.08, hang=.3), shorts(d, .018, hem=.42), shoes(d, 'flip', sole='#2b2b2e'), hands(d, 20, 20), d.neck(), d.head(), d.shell_of_hair('tail', hat=True), d.eyes(), d.brim_hat('#dcc794', .095, FREE, '#7a2f2a')
    return d.out


def sit_bench(L):
    d = Dresser(body('man'), dict(hip=(0, .535, .04), pelvis=(0, -4, 0), chest=(0, 20, 0), head=(-10, 0, 0), wave=None,
                                  hand_r=dict(at=(.10, .665, -.40), elbow=(1, -.35, .2), fingers=(-.75, -.45, -.5), palm=(-.2, -.4, .9)),
                                  hand_l=dict(at=(-.10, .655, -.42), elbow=(-1, -.35, .2), fingers=(.75, -.45, -.45), palm=(.2, -.4, .9)),
                                  foot_r=dict(at=(.17, .072, -.40), knee=(.12, 1, -.5), toe=(.2, 0, -1)), foot_l=dict(at=(-.18, .072, -.34), knee=(-.15, 1, -.5), toe=(-.25, 0, -1))), L, 8)
    tee(d), shorts(d), shoes(d, colour='#3a3f47'), hands(d, 28, 28), d.neck(), d.head(), d.shell_of_hair(), d.shades()
    return d.out


def sit_clap(L):
    d = Dresser(body('woman'), dict(hip=(0, .520, .04), pelvis=(0, -4, 0), chest=(5, 2, 0), head=(6, -4, 0), wave='body',
                                    hand_r=dict(at=(.075, .86, -.33), elbow=(.8, -1, .2), fingers=(-.35, .8, -.6), palm=(-1, -.2, -.1)),
                                    hand_l=dict(at=(-.075, .84, -.33), elbow=(-.8, -1, .2), fingers=(.35, .8, -.6), palm=(1, -.2, -.1)),
                                    foot_r=dict(at=(.10, .072, -.36), knee=(.08, 1, -.5), toe=(.12, 0, -1)), foot_l=dict(at=(-.11, .072, -.42), knee=(-.1, 1, -.5), toe=(-.15, 0, -1))), L, 9)
    tee(d, hang=.4, hem=-.08), trousers(d, .012), shoes(d, colour='#efefec'), hands(d, 6, 6), d.neck(), d.head(), d.shell_of_hair('long', hat=True), d.eyes(), d.cap(colour=rgb('#e8e6e0'), slot=FREE)
    return d.out


def lean_rail(L):
    d = Dresser(body('man'), dict(hip=(.02, .925, .20), pelvis=(0, 12, 3), chest=(0, 30, 0), head=(12, 6, 0), wave=None,
                                  hand_r=dict(at=(.09, 1.125, -.50), elbow=(1, -.45, .35), fingers=(-.7, -.35, -.6), palm=(0, -1, .1), lift=(.03, 0, .02)),
                                  hand_l=dict(at=(-.10, 1.125, -.48), elbow=(-1, -.45, .35), fingers=(.7, -.35, -.6), palm=(0, -1, .1), lift=(.03, 0, .02)),
                                  foot_r=stand(.15, .10, 1, .25), foot_l=stand(.10, .34, -1, .2, .0)), L, 10)
    tee(d), shorts(d), shoes(d), hands(d, 22, 22), d.neck(), d.head(), d.eyes(), d.cap()
    return d.out


def fisher(L):
    d = Dresser(body('big'), dict(hip=(0, .950, .02), pelvis=(-10, 0, 0), chest=(-6, 3, 0), head=(-6, 10, 0), wave=None,
                                  hand_r=dict(at=(.155, 1.045, -.225), elbow=(1, -.7, .5), fingers=(-.55, .05, -.8), palm=(-.5, -.8, .2)),
                                  hand_l=dict(at=(-.055, 1.13, -.375), elbow=(-1, -.8, .2), fingers=(.45, .35, -.8), palm=(.3, .8, .5)),
                                  foot_r=stand(.17, .10, 1, .45), foot_l=stand(.13, -.12, -1, .1)), L, 11)
    tee(d, hang=.05), trousers(d, .024), shoes(d, colour='#5a4632', sole='#2a2521'), hands(d, 50, 50, 'rl'), d.neck(), d.head(), d.eyes(), d.brim_hat('#8d8a5f', .062, FREE, '#5d5b40', .45)
    if L < 2:
        a, b = np.array((.115, .985, -.155)), np.array((-.045, 1.36, -.72))
        d.out.add(prop(tube([a - (b - a) * .35, a, a + (b - a) * .62], [.013, .015, .008], '#2a2320', 5 if L == 0 else 3)))
        if L == 0:
            d.out.add(prop(tube([a + (b - a) * .30 + (.0, -.075, .0) + (-.03, 0, 0), a + (b - a) * .30 + (.03, -.075, 0)], .030, '#8f959b', 7)))
    return d.out


def child(L):
    d = Dresser(body('child'), dict(hip=(0, .640, .0), pelvis=(0, 0, 3), chest=(-4, -3, -4), head=(-6, -4, 0), wave='arm_r',
                                    hand_r=dict(at=(.235, 1.235, -.12), elbow=(1, -.35, .2), fingers=(.10, 1, -.1), palm=(-.2, .0, -1), lift=(.03, .01, 0)),
                                    hand_l=hang(-1, .19, .60, -.03), foot_r=dict(at=(.095, .058, -.03), knee=(.1, 0, -1), toe=(.3, 0, -1)),
                                    foot_l=dict(at=(-.085, .058, .03), knee=(-.1, 0, -1), toe=(-.25, 0, -1))), L, 12)
    tee(d, ease=.014), shorts(d, .024), shoes(d, colour='#3f6fb4'), hands(d, 8, 25), d.neck(), d.head(), d.eyes(), d.shell_of_hair()
    return d.out


def crew(L):
    d = Dresser(body('man'), dict(hip=(-.01, .950, .0), pelvis=(0, 0, -3), chest=(6, 2, 2), head=(26, 6, 0), wave=None,
                                  hand_r=dict(at=(.165, 1.17, -.235), elbow=(.8, -1, .2), fingers=(-.6, .1, -.8), palm=(-.3, .9, .3)), hand_l=akimbo(-1, 1.05),
                                  foot_r=stand(.11, .02, 1, .25), foot_l=stand(.17, -.08, -1, .4)), L, 13)
    tee(d, sides=FREE if L == 0 else None), shorts(d), shoes(d, colour='#24272c', sole='#d8d8d4'), hands(d, 34, 30, 'r'), d.neck(), d.head(), d.cap(), d.shades()
    if L == 0:                                                          # headset with microphone
        c, eye, chin, zc = d._head_frame()
        w = 0.
        for s in (-1, 1):
            d.out.add(prop(block(.028, .075, .060, '#16181b', .006).moved(np.block([[d.posed.Rh, d.posed.face(np.array([[s * .083, eye - .040, zc + .010]])).T], [np.zeros((1, 3)), np.ones((1, 1))]]))))
        arc_ = np.array([[x, eye + .010 + math.sqrt(max(0, .0095 - x * x)) * 1.42, zc + .020] for x in np.linspace(-.090, .090, 7)])
        d.out.add(prop(tube(d.posed.face(arc_), .008, '#16181b', 4, caps=None)))
        d.out.add(prop(tube(d.posed.face(np.array([[-.088, eye - .045, zc], [-.060, chin + .035, zc - .095]])), .005, '#16181b', 3)))
    if L < 2:                                                           # clip board
        d.out.add(prop(block(.225, .008, .30, '#e6e2d6', 0)), at((.065, 1.215, -.335), 18, 12))
    return d.out


def rescue(L):
    red, black = rgb('#e2531f'), rgb('#17191d')
    d = Dresser(body('man'), dict(hip=(0, .950, .0), pelvis=(0, 0, 0), chest=(0, 1, 0), head=(-12, 3, 0), wave=None, hand_r=hang(1, .30, .93, -.05), hand_l=dict(at=(-.13, 1.20, -.22), elbow=(-1, -.5, .2), fingers=(.8, .1, -.4), palm=(.2, 0, 1)),
                                  foot_r=stand(.17, -.02, 1, .3), foot_l=stand(.17, .02, -1, .3)), L, 14)
    d.shirt(slot=FREE, colour=black, ease=.022, hang=.25, hem=-.10)
    k = (.4, .98, 1.4, 1.95) if L == 0 else (1.0, 1.97)
    for s in 'rl':
        d.tube('arm', s, k, FREE, .014, red, .003, shoulder=.016)
    trousers(d, .016, FREE, black)
    # Life vest: a second, thicker shell over the chest.
    d.shirt(slot=SHIRT, ease=.060, hang=.0, hem=.16, top=.86, fold=.002)
    hands(d, 26, 35), shoes(d, colour='#1b1d20', sole='#1b1d20'), d.neck(FREE, black), d.head('bald'), d.eyes()
    n = d.r['head']
    c, eye, chin, zc = d._head_frame()
    H = c - eye
    from figures import Shell
    h, ids, ang = Shell(), [], np.array(d.ANGLES[n], float)
    for f, g in ((-.42, .012), (.30, .028), (.85, .030)):
        P = d.skull_ring(eye + H * min(f, .9), ang, g)
        P[:, 1] = eye + H * (f + .02) + (np.cos(np.radians(ang)) > .5) * (.9 * H if f < 0 else 0)
        ids.append(h.points(d.posed.face(P), (1, 1, 1), 0))
    for a, b in zip(ids, ids[1:]):
        h.strip(a, b, HAIR)
    h.close(ids[-1], HAIR, d.posed.face(np.array([[0, c + .035, zc]]))[0])
    d.out.add(h.geo())
    return d.out


FIGURES = {
    'stand_man': (stand_man, {}), 'stand_woman': (stand_woman, {}), 'cheer': (cheer, {'cap': 1}), 'shade_eyes': (shade_eyes, {}), 'photo': (photo, {}),
    'sit_chair': (sit_chair, {'cap': 1}), 'sit_ground': (sit_ground, {}), 'sit_bench': (sit_bench, {'seat': .43}), 'sit_clap': (sit_clap, {'seat': .43}),
    'lean_rail': (lean_rail, {'cap': 1, 'rail': [1.07, -.42]}), 'fisher': (fisher, {}), 'child': (child, {}), 'crew': (crew, {'cap': 1}), 'rescue': (rescue, {'cap': 1}),
}


def dressed(geo, colours):
    """For pictures: put the tints of one person into the vertex colours."""
    out = Geo()
    for c in geo.chunks:
        C = c.C.copy() if c.C is not None else np.ones((len(c.P), 4))
        slot = np.floor(c.uv[:, 0] * 8).astype(int)
        for k, v in colours.items():
            C[slot == int(k), :3] *= rgb(v)
        out.chunks.append(Chunk(c.mat, c.P, c.N, c.uv, c.F, c.label, C))
    return out


def look(names, seed=5, levels=(0,), out='people', view=None, spacing=.95, size=(1600, 900), samples=48):
    r = np.random.default_rng(seed)
    items = []
    for i, n in enumerate(names):
        make, extra = FIGURES[n]
        look_ = {'1': r.choice(SHIRTS), '2': r.choice(BOTTOMS), '3': r.choice(SKINS), '4': r.choice(CAPS if extra.get('cap') else HAIRS)}
        for j, L in enumerate(levels):
            g = make(L)
            p = part(f'{n}_{L}')
            p.add(dressed(g, look_))
            print(f'[people] {n} level {L}: {g.tris()} triangles, {len(np.unique(np.round(np.concatenate([np.concatenate([c.P, c.N], 1) for c in g.chunks]), 4), axis=0))} points')
            items.append((p, move((i - (len(names) - 1) / 2) * spacing, 0, j * 1.6)))
    w = len(names) * spacing
    st.shot(f'C:/Claude Scratch/BoatSim/shots/structures-seattle/{out}.png', items, view or {'pos': (0, 1.5, -w * 1.55 - 2), 'look': (0, .92, 0), 'fov': 32},
            size, on='ground', sun=(38, 46), samples=samples)


CLOSE = {'pos': (.9, 1.62, -5.2), 'look': (0, .93, 0), 'fov': 24}


if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if args and args[0] == 'look':
        names = list(FIGURES)
        for i, k in enumerate(args[1:] or '012'):
            look(names[int(k) * 5:int(k) * 5 + 5], out='people-' + k, view=CLOSE, seed=5 + int(k), size=(1400, 700))
