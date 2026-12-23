"""What each outfit consists of. Colours, cuts and gear are decided here, the craft is in garment.py."""
import numpy as np

import cloth
import figure
import garment
import hz
from garment import parts


def flat(name, colour, rough):
    return hz.materials.pbr(name, colour, 0, rough)


def dress(obj, material):
    obj.data.materials.clear()
    obj.data.materials.append(material)
    for p in obj.data.polygons:
        p.material_index = 0
    return obj


def lighten(obj, share):
    """Fewer triangles where the shape is calm. UV borders and open edges stay."""
    m = obj.modifiers.new('light', 'DECIMATE')
    m.ratio = share
    m.delimit = {'UV'}
    hz.scene.apply_modifiers(obj)
    garment.set_weights(obj, garment.weights(obj))
    return obj


UNDER_SUIT = parts('torso', 'belly', 'pelvis', 'upper_R', 'upper_L', 'lower_R', 'lower_L', 'thigh_R', 'thigh_L',
                   'shin_R', 'shin_L')


def suit_cut(fig, ease=.019):
    """The pattern of a one-piece race suit in the rest pose, and what of it is held: collar, cuffs, ankles, belt."""
    def keep(c):
        neck = (c[:, 2] > 1.44) & (np.hypot(c[:, 0], c[:, 1] - .01) < .10)
        return (c[:, 2] > .115) & (~neck | (c[:, 2] < 1.522 - .12 * c[:, 1]))
    o = garment.cut(fig, 1, UNDER_SUIT + parts('head'), 'suit', lambda c: keep(c) & (c[:, 2] < 1.55))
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


def suit(fig, draft):
    o, pin = suit_cut(fig)
    if draft:
        garment.settle(fig, o)
    else:
        cloth.drape(fig, o, pin, UNDER_SUIT)
    garment.hem(o)
    return lighten(o, .22)


def gloves(fig, thick=.0014, cuff=.075):
    """Racing gloves over the sleeve: the hand itself, a little thicker, with a cuff up the forearm."""
    wrist = {s: fig.joints['hand_' + s].head for s in 'LR'}
    axis = {s: fig.joints['forearm_' + s].head - wrist[s] for s in 'LR'}
    axis = {s: v / np.linalg.norm(v) for s, v in axis.items()}

    def keep(c):
        side = np.where(c[:, 0] > 0, 'R', 'L')
        along = np.array([(p - wrist[s]) @ axis[s] for p, s in zip(c, side)])
        return along < cuff
    o = garment.cut(fig, 1, parts('hand_R', 'hand_L', 'lower_R', 'lower_L'), 'gloves', keep)
    co = figure.coordinates(o.data)
    along = np.array([(p - wrist[s]) @ axis[s] for p, s in zip(co, np.where(co[:, 0] > 0, 'R', 'L'))])
    flare = np.clip((along + .005) / .03, 0, 1)
    garment.relax(o, 1, thick + flare * .0155)
    garment.hem(o, .003, .002)
    garment.settle(fig, o, 2)
    return o


def head(fig):
    o = garment.cut(fig, 1, parts('head'), 'head')
    garment.remember_rest(o)
    garment.settle(fig, o, 0)
    eyes = []
    for e in (fig.eye_l, fig.eye_r):
        d = hz.scene.duplicate(e, 'eye')
        garment.carry(d, 'head')
        garment.settle(fig, d, 0)
        eyes.append(dress(d, flat('skin_eye', '#d8d2cc', .15)))
    dress(o, flat('skin_head', '#b98a6c', .5))
    return hz.scene.join([o, *eyes], 'head')


def shoes(fig):
    o = garment.cut(fig, 1, [13, 14, 25, 26, *range(27, 64)], 'shoes', keep=lambda c: c[:, 2] < .14)
    garment.relax(o, 16, .006)
    garment.hem(o)
    garment.settle(fig, o)
    return lighten(o, .3)


def racer(suit_colour, glove_colour='#1a1b1d'):
    def make(fig, draft):
        body = [dress(suit(fig, draft), flat('suit_cloth', suit_colour, .82)), dress(gloves(fig), flat('suit_glove', glove_colour, .7)),
                dress(shoes(fig), flat('suit_shoe', '#17181a', .75))]
        return [hz.scene.join(body, 'body'), head(fig)]
    return make


OUTFITS = {
    'race-h1': {'boat': 'unlimited', 'make': racer('#1c3f86')},
    'race-f1': {'boat': 'f1', 'make': racer('#a3161c')},
    'offshore': {'boat': 'warpath', 'make': racer('#2b2e33')},
    'casual-riva': {'boat': 'aquarama', 'make': racer('#dcd8cc', '#b98a6c')},
    'casual-sport': {'boat': 'cat', 'make': racer('#2d3f58', '#b98a6c')},
    'rider': {'boat': 'pwc', 'make': racer('#191b1e')},
}
