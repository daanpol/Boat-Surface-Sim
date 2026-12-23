"""Designs painted on clothes, gloves and skin. All positions are metres on the upright figure (+X his right, +Y ahead,
+Z up), so a stripe is where a tailor would put it. Colours of a team are in PALETTES."""
import numpy as np

import figure
import garment
import paint
from paint import band, soft

PALETTES = {
    # base, side panels, piping, yoke (None: takes the colour of the boat), belt, number and role
    'race-h1': dict(base='#17408f', panel='#e9d62e', pipe='#f2f2ee', yoke='#0f2c66', belt='#0c1a38', word='U-11', role='DRIVER'),
    'race-f1': dict(base='#a90f18', panel='#17181b', pipe='#e8c451', yoke='#17181b', belt='#101113', word='KEEL 1', role='DRIVER'),
    'offshore': dict(base='#2a2d32', panel='#17191c', pipe='#d9dad8', yoke=None, belt='#0f1012', word='KEEL 42', role='CREW'),
    'rider': dict(base='#1b1d20', panel='#33373c', pipe='#c9cbca', yoke=None, belt='#101113', word='KEEL 42', role='42'),
}


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def mirrored(p):
    """Both sides of the body as if they were the starboard side."""
    return p * np.where(p[..., :1] < 0, (-1, 1, 1), (1, 1, 1))


def around(angle, at):
    """Distance between two angles."""
    return np.abs(np.angle(np.exp(1j * (angle - at))))


def limb(fig, p, start, end):
    """Position along a limb (0..1), distance from its bone, angle around it (0 ahead, positive outwards)."""
    a, b = fig.joints[start + '_R'].head, fig.joints[end + '_R'].head
    d = b - a
    t = (mirrored(p) - a) @ d / (d @ d)
    off = mirrored(p) - a - t[..., None] * d
    u = d / np.linalg.norm(d)
    ahead = np.array([0, 1.0, 0]) - u * u[1]
    ahead /= np.linalg.norm(ahead)
    out = np.cross(ahead, u)
    out *= 1 if out[0] > 0 else -1
    return t, np.linalg.norm(off, axis=-1), np.arctan2(off @ out, off @ ahead)


def suit(fig, look):
    """One-piece race suit: contrast side panels, piped seams, quilted yoke, stretch knees, zip, belt, lettering."""
    def draw(c):
        p, n, m = c.t.p, c.t.n, c.t.metres
        x, y, z = np.abs(p[..., 0]), p[..., 1], p[..., 2]
        arm_t, arm_r, arm_a = limb(fig, p, 'upperArm', 'hand')
        leg_t, leg_r, leg_a = limb(fig, p, 'thigh', 'foot')
        arm = (x > .19) & (z > .80) & (arm_r < .15) & (arm_t > .10)
        leg = (z < .90) & ~arm
        trunk = ~arm & ~leg
        only = lambda where, d: np.where(where, d, 9.0)

        # Side panels run from the armpit over the hip to the ankle, and along the sleeve.
        side = only(trunk & (x > .095), np.abs(y + .015) - (.034 + .02 * smooth(1.35, 1.05, z)))
        side = np.where(leg, leg_r * around(leg_a, 1.55) - .042, side)
        side = np.where(arm, arm_r * around(arm_a, 1.75) - .030, side)
        c.fill(soft(side, m), look['panel'])
        c.fill(soft(np.abs(side) - .0022, m), look['pipe'], rough=.55, height=.0009)
        c.seam(np.abs(side - .0045), .0016)

        # Quilted yoke over the shoulders and the collar.
        yoke = np.where(arm, arm_r * 0 + (arm_t - .115) * .54, 1.418 - .10 * np.clip(x - .06, 0, 1) - z)
        yoke = np.where(leg, 9, yoke)
        quilt = np.minimum(np.abs(np.mod(p[..., 0] + p[..., 1], .034) - .017), np.abs(np.mod(p[..., 0] - p[..., 1], .034) - .017))
        ym = soft(yoke, m)
        c.fill(ym, look['yoke'] or '#e9e9e6', accent=0.0 if look['yoke'] else 1.0)
        c.height += ym * (.0009 - .0011 * np.exp(-(quilt / .0022) ** 2))
        c.fill(soft(np.abs(yoke) - .0018, m), look['pipe'], height=.0008)

        # Knitted stretch panels over the knees.
        knee = only(leg, np.maximum((np.abs(leg_t - .50) - .085) * .87, leg_r * np.abs(leg_a) - .062))
        k, ribs = soft(knee, m), .5 + .5 * np.cos(2 * np.pi * leg_t * .87 / .0085)
        c.fill(k, look['panel'], rough=.88)
        c.height += k * .0011 * ribs
        c.occlusion *= 1 - .3 * k * (1 - ribs)
        c.seam(np.abs(knee), .002)

        # Seams of the pattern: inner leg, under the arm, armhole.
        for d in (only(leg, leg_r * around(leg_a, -1.7)), only(arm, arm_r * around(arm_a, -1.45)), only(arm, .55 * np.abs(arm_t - .10))):
            c.seam(d, .002)
        belt = band(z, 1.027, 1.066, m) * trunk
        c.fill(belt, look['belt'], rough=.6, height=.0016)
        for edge in (1.030, 1.063):
            c.seam(only(trunk, np.abs(z - edge)), .0013, thread='#c9c9c4', along=p[..., 0] * 1.2)
        c.fill(belt * soft(x - .026, m) * (n[..., 1] > .3), '#9a9da1', rough=.35, metal=1, height=.0022)

        # Zip under a flap.
        ahead = trunk & (n[..., 1] > .15) & (z > .93)
        c.fill(soft(only(ahead, x - .013), m), look['belt'], height=.0008)
        c.seam(only(ahead, np.abs(x - .0125)), .0014, thread=look['pipe'], along=z)
        c.fill(soft(only(ahead & (z > .97), x - .0028), m) * (np.mod(z, .0036) < .0021), '#8f9296', rough=.4, metal=1, height=.0006)

        # Pockets on the thighs.
        pocket = only(leg, np.maximum((np.abs(leg_t - .27) - .075) * .87, leg_r * np.abs(leg_a - .55) - .055))
        c.seam(np.abs(pocket), .0016, thread=look['pipe'], along=leg_t * .87)
        c.fill(soft(only(leg, np.maximum((np.abs(leg_t - .205) - .012) * .87, leg_r * np.abs(leg_a - .55) - .055)), m), height=.0015)

        # Lettering: number on the starboard chest, role on a strip to port, team across the back, 42 on the sleeves.
        white, up = look['pipe'], (0, 0, 1)
        c.decal(paint.text(look['word'], slant=.18), (.092, .16, 1.352), (-1, 0, 0), up, .098, white, rough=.5, height=.0004)
        c.fill(paint.box(p, (-.142, .02, 1.334), (-.048, .30, 1.366), .004, m) * (n[..., 1] > .2), '#0e0f11', height=.0006)
        c.decal(paint.text(look['role'], 'arial', spacing=.06), (-.095, .16, 1.350), (-1, 0, 0), up, .072, '#f0f0ec', rough=.5)
        c.decal(paint.text('KEEL 42', slant=.18), (0, -.14, 1.335), (1, 0, 0), up, .235, white, rough=.5, height=.0004)
        c.decal(paint.text('OFFSHORE RACING', 'arial', spacing=.12), (0, -.14, 1.288), (1, 0, 0), up, .200, white, rough=.5)
        for s in (1, -1):
            c.decal(paint.text('42', 'black'), (.236 * s, .012, 1.335), (0, s, 0), (-.42 * s, 0, .9), .062, white, depth=.09, rough=.5)

        age(c, p)
    return draw


def polo(fig, trim):
    """Pique polo: placket with three buttons, collar and cuffs in the second colour, small mark on the chest."""
    def draw(c):
        p, n, m = c.t.p, c.t.n, c.t.metres
        x, y, z = np.abs(p[..., 0]), p[..., 1], p[..., 2]
        t, r, _ = limb(fig, p, 'upperArm', 'forearm')
        arm = (x > .175) & (r < .13)
        c.fill(soft(np.where(arm, (.485 - t) * .29, 9), m), trim, height=.0007)
        c.seam(np.where(arm, np.abs(t - .485) * .29, 9), .0014)
        collar = 1.468 - .22 * np.maximum(y, 0) - z + .12 * np.maximum(x - .07, 0)
        c.fill(soft(np.where(arm, 9, collar), m), trim, height=.0014)
        c.seam(np.where(arm, 9, np.abs(collar)), .0016)
        flap = np.where((y > 0) & (z > 1.30), np.maximum(x - .016, 1.315 - z), 9)
        c.fill(soft(flap, m), None, height=.0009)
        c.seam(np.abs(flap), .0012)
        for at in (1.335, 1.375, 1.415):
            c.fill(soft(np.where(y > 0, np.hypot(x, z - at) - .0048, 9), m), '#e8e4da', rough=.3, height=.0014)
        c.seam(np.where(arm, 9, np.abs(np.abs(y + .02) - .0) + np.maximum(0, .1 - x)), .0016)
        c.seam(np.where(arm, 9, np.abs(z - .925)), .0012)
        c.decal(paint.text('KEEL', slant=.18), (-.088, .16, 1.345), (-1, 0, 0), (0, 0, 1), .042, trim, rough=.6, height=.0003)
        knit = np.cos(2 * np.pi * p[..., 0] / .0022) * np.cos(2 * np.pi * z / .0026)
        c.height += .00006 * knit
        age(c, p)
    return draw


def linen(fig):
    """Linen shirt: button front, chest pocket, slubs in the yarn, rolled sleeves."""
    def draw(c):
        p, n, m = c.t.p, c.t.n, c.t.metres
        x, y, z = np.abs(p[..., 0]), p[..., 1], p[..., 2]
        t, r, _ = limb(fig, p, 'upperArm', 'forearm')
        arm = (x > .175) & (r < .14)
        roll = np.where(arm, (.88 - t) * .29, 9)
        c.fill(soft(roll, m), None, height=.0022)
        c.seam(np.abs(roll), .0018)
        front = np.where(y > 0, np.abs(x - .017), 9)
        c.seam(np.where(arm, 9, front), .0012, thread='#d5d0c2', along=z)
        for k in range(6):
            at = 1.36 - .078 * k
            c.fill(soft(np.where(y > 0, np.hypot(x, z - at) - .0055, 9), m), '#cfc6b2', rough=.25, height=.0016)
        pocket = np.where((y > .02) & (p[..., 0] < 0), np.maximum(np.abs(x - .092) - .046, np.abs(z - 1.315) - .052), 9)
        c.seam(np.abs(pocket), .0014, thread='#d5d0c2', along=x + z)
        slub = paint.noise(p * [1.0, 1.0, .12], .0035, 81, 2) + .6 * paint.noise(p * [.12, .3, 1.0], .0035, 82, 2)
        c.tint(smooth(.1, .8, slub), (.93, .92, .89))
        c.height += .00012 * slub
        age(c, p)
    return draw


def trousers(fig):
    """Waistband, fly, side seams, slanted pockets, belt loops, hems."""
    def draw(c):
        p, n, m = c.t.p, c.t.n, c.t.metres
        x, y, z = np.abs(p[..., 0]), p[..., 1], p[..., 2]
        t, r, a = limb(fig, p, 'thigh', 'shin')
        leg = z < .90
        c.seam(np.where(leg, r * around(a, 1.57), np.abs(y) + 9 * (x < .1)), .0018)
        c.seam(np.where(leg, r * around(a, -1.6), 9), .0018)
        c.seam(np.abs(z - 1.012), .0014, thread='#cfc9bb', along=p[..., 0] + y)
        c.seam(np.where((y > 0) & (z > .90), np.abs(p[..., 0] - .012), 9), .0014)
        slant = np.where((y > -.02) & (z > .86) & (x > .06), np.abs((x - .115) + .45 * (z - .95)), 9)
        c.seam(slant, .0018, thread='#cfc9bb', along=z)
        c.seam(np.where((y < 0) & (z > .85) & (z < .96), np.abs(np.maximum(np.abs(x - .075) - .055, np.abs(z - .915) - .012)), 9), .0014)
        age(c, p)
    return draw


def wetsuit(fig, look):
    """Watercraft suit: smooth-skin panels, taped flatlock seams, printed knees and forearms, a team stripe."""
    def draw(c):
        p, n, m = c.t.p, c.t.n, c.t.metres
        x, y, z = np.abs(p[..., 0]), p[..., 1], p[..., 2]
        at, ar, aa = limb(fig, p, 'upperArm', 'hand')
        lt, lr, la = limb(fig, p, 'thigh', 'foot')
        arm = (x > .19) & (z > .80) & (ar < .14) & (at > .08)
        leg = (z < .90) & ~arm
        only = lambda where, d: np.where(where, d, 9.0)
        side = only(~arm & ~leg & (x > .09), np.abs(y + .01) - .045)
        side = np.where(leg, lr * around(la, 1.5) - .040, side)
        side = np.where(arm, ar * around(aa, 1.6) - .026, side)
        c.fill(soft(side, m), look['panel'], rough=.45)
        c.fill(soft(np.abs(side) - .0035, m), '#0d0e10', height=.0005)
        stripe = np.abs(side + .013) - .0045
        c.fill(soft(np.where(arm | leg, stripe, 9), m), '#ecece8', accent=1.0, rough=.5)
        knee = only(leg, np.maximum((np.abs(lt - .5) - .10) * .87, lr * np.abs(la) - .06))
        dots = np.hypot(np.mod(p[..., 0], .009) - .0045, np.mod(z, .009) - .0045) - .0030
        c.fill(soft(np.maximum(knee, dots), m), '#3e4247', rough=.4, height=.0009)
        for d in (only(leg, lr * around(la, -1.7)), only(arm, ar * around(aa, -1.45)), only(~arm & ~leg, np.abs(z - 1.05))):
            c.seam(np.abs(d - .0016), .0012)
            c.seam(np.abs(d + .0016), .0012)
        c.decal(paint.text('KEEL', 'black', slant=.2), (.265, .0, 1.23), (0, 1, 0), (-.35, 0, .94), .085, '#ecece8', depth=.09, rough=.45)
        c.decal(paint.text('KEEL', 'black', slant=.2), (-.265, .0, 1.23), (0, -1, 0), (.35, 0, .94), .085, '#ecece8', depth=.09, rough=.45)
        age(c, p, .5)
    return draw


def age(c, p, amount=1.0):
    """Nothing worn at sea is evenly clean."""
    wear = paint.noise(p, .12, 3, 5)
    c.tint(amount * smooth(.05, .7, wear), (.92, .92, .92))
    c.tint(amount * smooth(-.1, -.7, wear), (1.04, 1.04, 1.03))
    c.rough += .04 * paint.noise(p, .04, 5, 3)


def hand_space(fig, p):
    """Positions in the frame of the hand: across to the index finger, towards the knuckles, out of the palm."""
    j = figure.frame(fig.joints['hand_R'])
    q = (mirrored(p) - j[:3, 3]) @ j[:3, :3]
    return q[..., 0], q[..., 1], q[..., 2]


def finger_space(fig, p):
    """Of the nearest finger bone: finger index, bone number, share along it, sideways, palm side; and its distance."""
    q, best, out = mirrored(p), np.full(p.shape[:-1], 9.0), np.zeros((*p.shape[:-1], 5))
    for fi, f in enumerate(figure.FINGERS):
        for b in (1, 2, 3):
            j = fig.joints[f'{f}{b}_R']
            m, length = figure.frame(j), np.linalg.norm(j.tail - j.head)
            l = (q - m[:3, 3]) @ m[:3, :3]
            past = np.maximum(np.maximum(-l[..., 1], l[..., 1] - length), 0)
            d = np.hypot(np.hypot(l[..., 0], l[..., 2]), past * 1.4)
            near = d < best
            best[near] = d[near]
            out[near] = np.stack([np.full(near.sum(), fi), np.full(near.sum(), b), l[..., 1][near] / length, l[..., 0][near], l[..., 2][near]], -1)
    return [out[..., i] for i in range(5)], best


def glove(fig, base='#17181a', back='#e3e3df', pad='#2c2d30', accent=1.0):
    """Racing glove: suede palm with silicone print, outside seams along the fingers, knit knuckles, wrist strap."""
    def draw(c):
        p, m = c.t.p, c.t.metres
        x, y, z = hand_space(fig, p)
        (name, bone, t, across, palm), d = finger_space(fig, p)
        only = lambda where, v: np.where(where, v, 9.0)
        finger = (d < .016) & (((name > 0) & (y > .098)) | ((name == 0) & (bone > 1)))
        inner = np.where(finger, palm > -.001, z > .004)
        cuff = y < -.004
        c.fill(inner * 1.0, pad, rough=.92)
        # Back of the hand in the colour of the team, in one panel.
        panel = only(z < 0, np.maximum(np.abs(x + .1 * (y - .05)) - .027, np.abs(y - .046) - .036))
        c.fill(soft(panel, m), back, rough=.7, height=.0007, accent=accent)
        c.seam(np.abs(panel), .0016)
        # Seams on both sides of every finger, sewn outside.
        side = only(finger, np.abs(palm))
        c.height += .0010 * np.exp(-(side / .0009) ** 2)
        c.seam(np.abs(side - .0016), .0010)
        c.seam(only(~finger & ~cuff & (y < .1), np.abs(z - .004)), .0014)
        # Knit over the knuckles and the middle joints.
        joint = np.abs(np.where(bone == 1, t - 1, t)) - .20
        for area, s in ((only((z < 0) & ~finger, np.maximum(np.abs(y - .092) - .010, np.abs(x) - .036)), y),
                        (only(finger & (palm < 0) & (name > 0), .040 * joint), t * .04)):
            k = soft(area, m)
            c.fill(k, base, rough=.95)
            c.height += .0009 * k * np.cos(2 * np.pi * s / .0042)
        # Creases where the palm folds, printed dots for grip.
        for at, slope in ((.078, .10), (.060, -.22)):
            c.seam(only(inner & ~finger, np.abs(y - at - slope * x)), .0030, .0010)
        dots = np.hypot(np.mod(x, .0052) - .0026, np.mod(y + np.floor(x / .0052) * .0026, .0052) - .0026)
        c.fill(soft(only(inner & (y > -.002), dots - .0011), m), '#0c0c0d', rough=.45, height=.00025)
        # Strap with tab, binding of the cuff.
        strap = only(y < .02, np.abs(y + .013))
        c.fill(soft(strap - .0115, m), '#0e0f10', rough=.6, height=.0016)
        c.seam(np.abs(strap - .0095), .0010, thread='#cfcfca', along=x + z)
        tab = only((z < 0) & (y < .02), np.maximum(np.abs(y + .013) - .008, np.abs(x) - .013))
        c.fill(soft(tab, m), '#d7d7d2', rough=.5, height=.0010)
        j = figure.frame(fig.joints['hand_R'])
        ahead, dorsal = j[:3, 1], -j[:3, 2]
        c.decal(paint.text('KEEL'), j[:3, 3] - ahead * .013 + dorsal * .02, np.cross(ahead, dorsal), ahead, .019, '#101112', depth=.05)
        c.fill(soft(only(y < -.03, np.abs(y + .070) - .005), m), '#0d0e0f', rough=.7, height=.0008)
        c.tint(smooth(.1, .8, paint.noise(p, .03, 8, 4)) * inner, (.75, .74, .73))
    return draw


def skin(fig, sets, relief):
    """Skin of hands, arms, legs and face. `sets` is the face set per polygon, `relief(p)` the height of the fine
    surface over a smoothed one in metres: creases are darker and redder, ridges paler."""
    def draw(c):
        p = c.t.p
        x, y, z = hand_space(fig, p)
        ids = np.where(c.t.inside, sets[np.maximum(c.t.face, 0)], 0)
        hand, face = np.isin(ids, garment.parts('hand_R', 'hand_L')), np.isin(ids, garment.parts('head'))
        (name, bone, t, across, palm), _ = finger_space(fig, p)
        c.tint(smooth(-.2, .7, paint.noise(p, .035, 21, 4)), (1.04, .93, .90))
        c.tint(smooth(.1, .8, paint.noise(p, .09, 22, 3)), (.93, .90, .88))
        c.tint(np.clip(-relief / .0009, 0, 1), (.74, .56, .52))
        c.tint(np.clip(relief / .0014, 0, 1) * .6, (1.07, 1.04, 1.02))
        # Palm and finger pads: no sun, more blood.
        inner = hand * smooth(.002, .010, np.where((name > 0) & (y > .098), palm, z))
        c.fill(inner, '#cf9a80', amount=.72)
        c.tint(hand * (bone == 3) * smooth(.55, 1.0, t), (1.03, .88, .85))
        # Knuckles: redder, thicker, matt.
        knuckle = np.exp(-(np.where(bone == 1, t - 1, t) * 3.6) ** 2) * (name > 0) * (palm < 0) * hand * (y > .1)
        knuckle = np.maximum(knuckle, .8 * np.exp(-((y - .093) / .010) ** 2) * (z < 0) * hand)
        c.tint(knuckle, (.96, .80, .76))
        c.rough += .08 * knuckle
        # Veins on the back of the hand and the forearm shimmer blue green.
        vein = np.abs(paint.noise(p * [1, 1, .45], .045, 31, 2))
        lower = np.isin(ids, garment.parts('lower_R', 'lower_L'))
        c.tint((1 - smooth(.0, .055, vein)) * ((hand & (z < -.002)) | lower) * .5, (.86, .97, 1.0))
        nail = np.isin(ids, NAILS)
        c.fill(nail, '#d9a595', rough=.30, amount=.8)
        c.fill(nail * smooth(.92, 1.0, t), '#ecdccb', amount=.8)
        # Fine hair on forearm and shin: short strokes along the limb.
        hairy = (lower & (z < .015)) | np.isin(ids, garment.parts('shin_R', 'shin_L'))
        c.tint(hairy * smooth(.42, .7, paint.noise(p * [5, 5, 1.0], .004, 41, 1)) * .55, (.62, .58, .55))
        if face.any():
            features(c, face)
        c.rough += .05 * paint.noise(p, .02, 9, 3)
    return draw


NAILS = [83, 87, 91, 95, 99, 103, 67, 71, 75, 79]


def features(c, face):
    """Lips, brows, shaved beard, cheeks and the oily middle of the face."""
    p = c.t.p
    x, y, z = np.abs(p[..., 0]), p[..., 1], p[..., 2]
    lips = np.exp(-((x / .026) ** 4)) * np.exp(-(((z - 1.5915) + .0014 * (x / .012) ** 2) / .0072) ** 4) * (y > .115)
    c.fill(lips * face, '#a8655a', rough=.38, amount=.62)
    beard = face * smooth(1.622, 1.600, z + .32 * np.maximum(x - .035, 0)) * (y > .02) * smooth(1.50, 1.53, z)
    c.tint(beard * (.55 + .45 * smooth(-.1, .5, paint.noise(p, .0012, 51, 1))) * (1 - lips), (.80, .82, .86))
    c.rough += .05 * beard
    cheek = np.exp(-(((x - .045) / .020) ** 2 + ((z - 1.632) / .018) ** 2))
    nose = np.exp(-((x / .016) ** 2 + ((z - 1.632) / .016) ** 2)) * (y > .13)
    c.tint((cheek + nose) * face, (1.05, .86, .83))
    arch = 1.6865 + .004 * np.cos((x - .036) / .014)
    brow = np.exp(-((z - arch) / .0042) ** 2) * smooth(.010, .016, x) * smooth(.060, .050, x) * (y > .08)
    c.fill(brow * smooth(-.35, .25, paint.noise(p * [1.0, 1, 3.2], .0035, 61, 1)) * face, '#3a2b20', rough=.7, amount=.9)
    c.rough -= .07 * face * np.exp(-((x / .05) ** 2)) * smooth(1.60, 1.70, z)
