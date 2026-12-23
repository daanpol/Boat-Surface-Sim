"""What each outfit consists of. Colours, cuts and gear are decided here, the craft is in garment.py."""
import numpy as np

import bake
import cloth
import dye
import figure
import garment
import hz
import paint
from bake import Piece
from garment import parts


UNDER_SUIT = parts('torso', 'belly', 'pelvis', 'upper_R', 'upper_L', 'lower_R', 'lower_L', 'thigh_R', 'thigh_L',
                   'shin_R', 'shin_L')


def suit_cut(fig, ease=.019):
    """The pattern of a one-piece race suit in the rest pose, and what of it is held: collar, cuffs, ankles, belt."""
    def keep(c):
        neck = (c[:, 2] > 1.44) & (np.hypot(c[:, 0], c[:, 1] - .01) < .10)
        return (c[:, 2] > .115) & (~neck | (c[:, 2] < 1.522 - .12 * c[:, 1]))
    o = garment.cut(fig, 1, UNDER_SUIT + parts('head'), 'suit', lambda c: keep(c) & (c[:, 2] < 1.55))
    garment.largest(o)
    co = figure.coordinates(o.data)
    side = np.where(co[:, 0] > 0, 'R', 'L')
    along = {n: np.zeros(len(co)) for n in ('forearm', 'shin')}
    for s in 'LR':
        m = side == s
        j = fig.joints
        for n, a, b in (('forearm', j['forearm_' + s].head, j['hand_' + s].head), ('shin', j['shin_' + s].head, j['foot_' + s].head)):
            along[n][m] = ((co[m] - a) @ (b - a)) / ((b - a) @ (b - a))
    arm = np.abs(co[:, 0]) > .30
    cuff = np.where(arm, np.clip((along['forearm'] - .84) / .08, 0, 1), 0)
    ankle = np.where(co[:, 2] < .45, np.clip((along['shin'] - .78) / .08, 0, 1), 0)
    collar = np.clip((co[:, 2] - 1.478 + .25 * np.maximum(co[:, 1], 0)) / .02, 0, 1) * (np.hypot(co[:, 0], co[:, 1]) < .11)
    waist = np.where(arm, 0, np.exp(-((co[:, 2] - 1.045) / .018) ** 2)) * .8
    pin = np.maximum.reduce([cuff, ankle, collar, waist])
    # Loose at elbows, knees and seat, snug at the waist.
    loose = ease + .010 * np.where(arm, np.exp(-((along['forearm'] - .05) / .35) ** 2), 0) \
        + .012 * np.exp(-((co[:, 2] - .50) / .16) ** 2) - .55 * ease * np.maximum(waist, .7 * pin)
    garment.relax(o, 14, loose)
    return o, pin


def suit(fig, draft, look):
    o, pin = suit_cut(fig)
    if draft:
        garment.settle(fig, o)
    else:
        cloth.drape(fig, o, pin, UNDER_SUIT)
    garment.hem(o)
    tris = 2 * len(o.data.polygons)
    return Piece(o, share=11500 / tris, paint=dye.suit(fig, look), colour=look['base'], rough=.80)


def glove_cut(fig, level, cuff):
    wrist = {s: fig.joints['hand_' + s].head for s in 'LR'}
    axis = {s: figure._unit(fig.joints['forearm_' + s].head - wrist[s]) for s in 'LR'}

    def along(c):
        out = np.empty(len(c))
        for s, m in (('R', c[:, 0] > 0), ('L', c[:, 0] <= 0)):
            out[m] = (c[m] - wrist[s]) @ axis[s]
        return out
    return garment.cut(fig, level, parts('hand_R', 'hand_L', 'lower_R', 'lower_L'), 'gloves', lambda c: along(c) < cuff), along


def gloves(fig, thick=.0014, cuff=.075):
    """Racing gloves over the sleeve: the hand itself, a little thicker, with a cuff up the forearm."""
    o, along = glove_cut(fig, 2, cuff)
    flare = np.clip((along(figure.coordinates(o.data)) + .005) / .03, 0, 1)
    garment.relax(o, 2, thick + flare * .0155)
    garment.settle(fig, o, 3)
    garment.hem(o, .003, .002)
    return Piece(o, share=10500 / (2 * len(o.data.polygons)), density=2.4, paint=dye.glove(fig), mirror=True, rough=.7)


def face(fig, colour):
    """The head as skin, with the relief of the sculpted surface for the paint."""
    o = garment.cut(fig, 2, parts('head'), 'face')
    add_relief(o)
    sets = figure.face_sets(o.data)
    garment.settle(fig, o, 0)
    return Piece(o, share=7000 / (2 * len(o.data.polygons)), paint=lambda c: dye.skin(fig, sets, c.t.extra['relief'])(c),
                 colour=colour, rough=.52, data={'weave': 0, 'thin': thin_ears(o)}, extra=('relief',))


def thin_ears(o):
    rest = garment.rest_of(o)
    return np.clip((np.abs(rest[:, 0]) - .082) / .012, 0, 1) * (rest[:, 2] > 1.60)


def add_relief(o, rounds=14):
    """Height of the surface over its own smoothed shape, in metres."""
    co = figure.coordinates(o.data)
    edges, _ = garment.neighbours(o)
    n = garment.normals(co, o)
    h = np.einsum('ij,ij->i', co - garment.smooth_values(co, edges, rounds), n)
    o.data.attributes.new('relief', 'FLOAT', 'POINT').data.foreach_set('value', h)


def eyeballs(fig):
    """White, iris and pupil. The iris looks ahead (+Y)."""
    objs = []
    for e in (fig.eye_l, fig.eye_r):
        d = hz.scene.duplicate(e, 'eyeball')
        garment.carry(d, 'head')
        garment.settle(fig, d, 0)
        objs.append(d)
    o = hz.scene.join(objs, 'eyes')

    def draw(c):
        p = c.t.p
        q = p - np.where(p[..., :1] > 0, fig_eye(fig, 1), fig_eye(fig, -1))
        r = np.hypot(q[..., 0], q[..., 2]) + 9 * (q[..., 1] < 0)
        c.fill(dye.smooth(.006, .013, r) * (r < 1), '#c9a79c', amount=.5)
        ray = paint.noise(np.stack([np.arctan2(q[..., 2], q[..., 0]) * .02, r, r], -1), .003, 3, 2)
        c.fill(paint.soft(r - .0058, c.t.metres), '#5c6f72')
        c.tint(paint.soft(r - .0058, c.t.metres) * (.5 + .5 * ray), (.6, .62, .6))
        c.fill(np.exp(-((r - .0057) / .0006) ** 2), '#1d2224')
        c.fill(paint.soft(r - .0023, c.t.metres), '#050505')
    return Piece(o, paint=draw, colour='#ded7cf', rough=.10, data={'weave': 0}, density=1.6)


def fig_eye(fig, side):
    o = fig.eye_r if side > 0 else fig.eye_l
    return figure.coordinates(o.data).mean(0)


def balaclava(fig, colour='#e4e4df'):
    """Fireproof hood: closes the neck into the collar and frames the face."""
    def keep(c):
        opening = (np.abs(c[:, 0]) / .052) ** 2 + ((c[:, 2] - 1.645) / .058) ** 2 < 1
        torso = c[:, 2] < 1.46
        return ~(opening & (c[:, 1] > .03)) & ~torso
    o = garment.cut(fig, 1, parts('head', 'torso'), 'balaclava', lambda c: keep(c) & (np.abs(c[:, 0]) < .13) & (c[:, 2] > 1.44))
    garment.largest(o)
    garment.relax(o, 6, .003)
    garment.settle(fig, o, 3)
    garment.hem(o, .003, .002)

    def draw(c):
        p = c.t.p
        c.seam(np.abs(p[..., 0]), .0016)
        c.height += .0004 * np.cos(2 * np.pi * p[..., 2] / .004)
    return Piece(o, share=.35, paint=draw, colour=colour, rough=.9)


def shoes(fig):
    o = garment.cut(fig, 1, [13, 14, 25, 26, *range(27, 64)], 'shoes', keep=lambda c: c[:, 2] < .14)
    garment.relax(o, 16, .006)
    garment.settle(fig, o)
    garment.hem(o)
    return Piece(o, share=.3, colour='#17181a', rough=.75, mirror=True, data={'weave': 0})


def shares(co, fig):
    """Per vertex: position along the upper arm, the whole arm and the thigh (0..1), and whether it is on an arm."""
    upper, r, _ = dye.limb(fig, co, 'upperArm', 'forearm')
    leg, _, _ = dye.limb(fig, co, 'thigh', 'shin')
    arm = (np.abs(co[:, 0]) > .175) & (r < .11) & (upper > -.05) & (co[:, 2] > .8)
    return upper, leg, arm


def top(fig, draft, sleeve, ease, fabric, hem_at, neck, name):
    """A shirt: trunk and sleeves up to a share of the upper arm, open at the bottom, falling from the shoulders."""
    def keep(c):
        upper, _, arm = shares(c, fig)
        opening = np.hypot(c[:, 0], c[:, 1] + .005) < .075
        throat = (c[:, 1] > .02) & (np.abs(c[:, 0]) < neck * np.clip((c[:, 2] - 1.36) / .13, 0, 1))
        return (c[:, 2] > hem_at) & np.where(arm, upper < sleeve, True) & ~(opening & (c[:, 2] > 1.50)) & ~throat & (c[:, 2] < 1.535)
    o = garment.cut(fig, 1, parts('torso', 'belly', 'pelvis', 'upper_R', 'upper_L', 'lower_R', 'lower_L', 'head'), name, keep)
    garment.largest(o)
    co = figure.coordinates(o.data)
    upper, _, arm = shares(co, fig)
    pin = np.clip((co[:, 2] - 1.462) / .03, 0, 1) * (np.hypot(co[:, 0], co[:, 1]) < .12)
    loose = ease * (1 + .5 * np.where(arm, np.clip(upper, 0, 1), np.clip((1.25 - co[:, 2]) / .3, 0, 1)))
    garment.relax(o, 18, loose * (1 - .6 * pin), keep_border=.3)
    if draft:
        garment.settle(fig, o)
    else:
        cloth.drape(fig, o, pin * .9, UNDER_SUIT, fabric)
    garment.hem(o, .012, .0015)
    flutter = np.clip(np.where(arm_of(o, fig), 1.1, .35 + 1.6 * np.clip((1.15 - garment.rest_of(o)[:, 2]) / .25, 0, 1)), 0, 1) \
        * (1 - np.clip((garment.rest_of(o)[:, 2] - 1.40) / .08, 0, 1))
    return o, flutter


def arm_of(o, fig):
    return shares(garment.rest_of(o), fig)[2]


def polo(fig, draft, colour='#f1efe8', trim='#1d2b45'):
    o, flutter = top(fig, draft, .52, .017, 'jersey', .905, .012, 'polo')
    return Piece(o, share=7000 / (2 * len(o.data.polygons)), paint=dye.polo(fig, trim), colour=colour, rough=.86, data={'flutter': .8 * flutter})


def linen(fig, draft, colour='#e9e6db'):
    o, flutter = top(fig, draft, 1.02, .024, 'linen', .87, .062, 'linen')
    return Piece(o, share=9000 / (2 * len(o.data.polygons)), paint=dye.linen(fig), colour=colour, rough=.9, data={'flutter': flutter})


def bottoms(fig, draft, length, ease, colour, fabric='canvas', name='shorts'):
    """Shorts or trousers: `length` is a share of the thigh, or 2 for the whole leg."""
    def keep(c):
        _, leg, arm = shares(c, fig)
        return (c[:, 2] < 1.055) & ~arm & (leg < length if length < 1.5 else c[:, 2] > .105)
    o = garment.cut(fig, 1, parts('belly', 'pelvis', 'thigh_R', 'thigh_L', 'shin_R', 'shin_L', 'torso'), name, keep)
    garment.largest(o)
    co = figure.coordinates(o.data)
    waist = np.clip((co[:, 2] - 1.005) / .03, 0, 1)
    _, leg, _ = shares(co, fig)
    garment.relax(o, 14, ease * (1 + .7 * np.clip(leg, 0, 1)) * (1 - .7 * waist), keep_border=.3)
    if draft:
        garment.settle(fig, o)
    else:
        cloth.drape(fig, o, waist, UNDER_SUIT, fabric)
    garment.hem(o, .014, .0015)
    _, leg, _ = shares(garment.rest_of(o), fig)
    return Piece(o, share=(5000 if length < 1.5 else 8000) / (2 * len(o.data.polygons)), paint=dye.trousers(fig), colour=colour,
                 rough=.88, data={'flutter': .5 * np.clip((leg - .2) / .4, 0, 1)})


def bare(fig, colour, sleeve, trouser):
    """Everything the clothes leave free: head, neck, arms from the sleeve on, hands, legs below the trousers."""
    def keep(c):
        upper, leg, arm = shares(c, fig)
        lower = np.isin(ids, parts('lower_R', 'lower_L', 'hand_R', 'hand_L'))
        shin = np.isin(ids, parts('shin_R', 'shin_L'))
        thigh = np.isin(ids, parts('thigh_R', 'thigh_L'))
        chest = np.isin(ids, parts('torso')) & (c[:, 2] > 1.33) & (np.abs(c[:, 0]) < .13)
        return np.isin(ids, parts('head')) | lower | (np.isin(ids, parts('upper_R', 'upper_L')) & (upper > sleeve - .12)) \
            | (shin & (c[:, 2] > .055) & (trouser < 1.5)) | (thigh & (leg > trouser - .12)) | chest
    ids = figure.face_sets(garment.surface(fig, 2).data)
    o = garment.cut(fig, 2, parts('head', 'torso', 'upper_R', 'upper_L', 'lower_R', 'lower_L', 'hand_R', 'hand_L', 'thigh_R',
                                  'thigh_L', 'shin_R', 'shin_L'), 'bare', keep)
    add_relief(o)
    sets = figure.face_sets(o.data)
    garment.settle(fig, o, 2)
    return o, sets


def skin_pieces(fig, colour, sleeve, trouser):
    """Hands get far more texture than legs. Limbs share one side's texture, the face does not."""
    o, sets = bare(fig, colour, sleeve, trouser)
    out = []
    for name, wanted, density, mirror, tris in (('hands', parts('hand_R', 'hand_L'), 2.6, True, 11000),
                                                ('head', parts('head', 'torso'), 1.7, False, 9000),
                                                ('limbs', None, 1.0, True, 6000)):
        d = hz.scene.duplicate(o, 'skin_' + name)
        mine = np.isin(sets, wanted) if wanted else ~np.isin(sets, parts('hand_R', 'hand_L', 'head', 'torso'))
        garment.keep_faces(d, mine)
        s = figure.face_sets(d.data)
        out.append(Piece(d, share=min(1, tris / (2 * max(1, len(d.data.polygons)))), density=density, mirror=mirror,
                         paint=(lambda s: lambda c: dye.skin(fig, s, c.t.extra['relief'])(c))(s), colour=colour, rough=.5,
                         data={'weave': 0, 'thin': thin_ears(d) if name == 'head' else .25 if name == 'hands' else 0}, extra=('relief',)))
    hz.scene.delete(o)
    return out


def hair(fig, colour='#5b4a3b', grey=.35, height=.011):
    """Short hair as one brushed mass: thick on the crown, thin at the temples, combed back."""
    turn = [0, .55, .95, 1.12, 1.30, 1.50, 1.75, 2.2, 3.15]
    line = [1.735, 1.726, 1.700, 1.664, 1.692, 1.690, 1.628, 1.600, 1.592]

    def over(c):
        return c[:, 2] - np.interp(np.arctan2(np.abs(c[:, 0]), c[:, 1] - .02), turn, line)
    o = garment.cut(fig, 2, parts('head'), 'hair', lambda c: over(c) > 0)
    garment.largest(o)
    co = figure.coordinates(o.data)
    rise = np.clip(over(co) / .035, 0, 1) ** .6
    q = co * [1, .35, 1]
    lump = paint.noise(q, .020, 71, 3)
    garment.relax(o, 6, .0012 + rise * height * (1 + .35 * lump), keep_border=.9)
    garment.settle(fig, o, 0)
    garment.hem(o, .002, .003)

    def draw(c):
        p = c.t.p
        flow = np.stack([p[..., 0] * 1.0, p[..., 1] * .10 + p[..., 2] * .10, p[..., 2] * .35], -1)
        strand = paint.noise(flow, .0018, 72, 2)
        lock = paint.noise(flow, .012, 73, 2)
        c.fill(dye.smooth(-.2, .8, strand + .4 * lock), '#8d8478', amount=grey)
        c.tint(dye.smooth(.1, .9, -strand), (.45, .43, .42))
        c.height += .0011 * strand + .0016 * lock
        c.occlusion *= .75 + .25 * dye.smooth(-.5, .4, strand)
        c.rough += .1 * strand
    return Piece(o, share=3200 / (2 * len(o.data.polygons)), paint=draw, colour=colour, rough=.52, density=1.5, data={'weave': 0})


def wetsuit(fig, look):
    """Neoprene: tight, so it follows the muscles and creases only where a joint bends."""
    o = garment.cut(fig, 1, UNDER_SUIT + parts('head'), 'wetsuit', lambda c: (c[:, 2] > .115) & ((np.hypot(c[:, 0], c[:, 1] - .01) > .10) | (c[:, 2] < 1.515)) & (c[:, 2] < 1.55))
    garment.largest(o)
    garment.relax(o, 5, .0038)
    garment.settle(fig, o, 2)
    garment.hem(o)
    return Piece(o, share=11000 / (2 * len(o.data.polygons)), paint=dye.wetsuit(fig, look), colour=look['base'], rough=.62, data={'weave': .5})


def racer(key):
    look = dye.PALETTES[key]

    def make(fig, draft):
        # Up to the collar bone the hood lies inside the suit, the visible face is skin.
        body = bake.finish('suit', [suit(fig, draft, look), gloves(fig), balaclava(fig), shoes(fig)], 2048, draft=draft)
        skin = bake.finish('skin_head', [face(fig, '#b5805f'), eyeballs(fig)], 1024, draft=draft)
        body.name, skin.name = 'body', 'head'
        return [body, skin]
    return make


def casual(shirt, lower, sleeve, trouser, tone, head_piece):
    def make(fig, draft):
        cloths = [shirt(fig, draft), lower(fig, draft), shoes(fig)]
        body = bake.finish('suit', cloths, 2048, draft=draft)
        pieces = skin_pieces(fig, tone, sleeve, trouser)
        limbs = bake.finish('skin_body', [p for p in pieces if p.obj.name != 'skin_head'], 2048, draft=draft)
        face = bake.finish('skin_head', [p for p in pieces if p.obj.name == 'skin_head'] + [eyeballs(fig), *head_piece(fig)], 1024, draft=draft)
        body.name, limbs.name, face.name = 'body', 'limbs', 'head'
        return [body, limbs, face]
    return make


def rider(fig, draft):
    look = dye.PALETTES['rider']
    body = bake.finish('suit', [wetsuit(fig, look), gloves(fig), balaclava(fig, '#15171a'), shoes(fig)], 2048, draft=draft)
    skin = bake.finish('skin_head', [face(fig, '#a87455'), eyeballs(fig)], 1024, draft=draft)
    body.name, skin.name = 'body', 'head'
    return [body, skin]


OUTFITS = {
    'race-h1': {'boat': 'unlimited', 'make': racer('race-h1')},
    'race-f1': {'boat': 'f1', 'make': racer('race-f1')},
    'offshore': {'boat': 'warpath', 'make': racer('offshore')},
    'casual-riva': {'boat': 'aquarama', 'make': casual(linen, lambda f, d: bottoms(f, d, 2, .016, '#b9a988', name='chinos'), 1.02, 2,
                                                       '#b07a58', lambda f: [hair(f)])},
    'casual-sport': {'boat': 'cat', 'make': casual(polo, lambda f, d: bottoms(f, d, .66, .018, '#3c4454'), .52, .66,
                                                   '#b98263', lambda f: [hair(f, '#3b2c21', .05, .008)])},
    'rider': {'boat': 'pwc', 'make': rider},
}
