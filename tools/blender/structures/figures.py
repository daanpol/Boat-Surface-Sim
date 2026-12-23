"""figures - people of a few hundred triangles, cut as rings from the free MakeHuman body (CC0 data, read by crew/mh.py).

    b = Body('female', age=.5, weight=.45)            rest pose, simulator axes: x right hand side, y up, looks to -z
    g = figure(b, pose, outfit, level=0)              Geo of one person, level 0, 1 or 2

A pose names places, not angles: hip centre, turn of pelvis, chest and head, and for each hand and foot the place of
wrist or ankle plus the side to which elbow or knee points. Two-bone inverse kinematics does the rest.

One material for everything, `skin_people_slots`: UV0.x = (slot + .5) / 8 tells which colour of the instance a corner
takes (0 none, 1 shirt, 2 shorts, 3 skin, 4 hair or cap), UV0.y how far it follows the wave about extras.pivot.
"""
import math
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'crew'))
import mh  # noqa: E402
from lake import Chunk, Geo, rgb, unit  # noqa: E402

MATERIAL = 'skin_people_slots'
FREE, SHIRT, SHORTS, SKIN, HAIR = range(5)


# ---- the body in rest pose -----------------------------------------------------------------------

class Body(mh.Body):
    JOINTS = {'shoulder': 'r-shoulder', 'elbow': 'r-elbow', 'wrist': 'r-hand', 'hip': 'r-upper-leg', 'knee': 'r-knee',
              'ankle': 'r-ankle', 'neck': 'neck', 'head': 'head', 'palm': 'r-hand-3', 'thumb': 'r-finger-1-4',
              'middle': 'r-finger-3-4', 'knuckle': 'r-finger-3-1', 'eye': 'r-eye', 'toe': 'r-toe-2-4'}
    LIMBS = {'arm': ('upperarm', 'lowerarm', 'hand', 'index', 'middle', 'ring', 'pinky', 'thumb'), 'leg': ('thigh', 'calf', 'foot', 'ball')}

    def __init__(self, gender='male', **shape):
        self.gender = gender
        super().__init__(**shape)
        self.P = np.stack([-self.co[:, 0], self.co[:, 2], self.co[:, 1]], 1)
        F = [t for v, _, g in self.faces if g == 'body' for t in ([v[:3]] + ([[v[0], v[2], v[3]]] if len(v) > 3 else []))]
        self.F = np.array(F)
        self.tall = self.P[np.unique(self.F)][:, 1].max()
        self.J = {k: self._place(v) for k, v in self.JOINTS.items()}
        self.parts = self._regions()

    def _apply(self, name, weight):
        super()._apply(name.replace('male-', 'female-') if self.gender == 'female' else name, weight)

    def _place(self, joint):
        x, y, z = self.joint(joint)
        return np.array([-x, z, y])

    def _regions(self):
        """Triangles of the trunk with the head, of the right arm and of the right leg."""
        import json
        rig = json.load(open(mh.DATA / 'rigs/standard/weights.game_engine.json'))['weights']
        w = {k: np.zeros(len(self.P)) for k in self.LIMBS}
        for bone, rows in rig.items():
            for limb, names in self.LIMBS.items():
                if bone.rsplit('_', 1)[0].split('_')[0] in names and rows:
                    i, v = np.array(rows).T
                    w[limb][i.astype(int)] += v
        f = {k: v[self.F].mean(1) for k, v in w.items()}
        right = self.P[self.F][:, :, 0].mean(1) > 0
        return {'trunk': self.F[(f['arm'] < .5) & (f['leg'] < .62)], 'low': self.F[f['arm'] < .3], 'arm': self.F[(f['arm'] > .3) & right],
                'leg': self.F[(f['leg'] > .3) & right]}

    def radii(self, region, origin, right, ahead, angles):
        """Distance from an axis point to the skin in a plane. angles in degrees from `ahead` towards `right`."""
        T = self.P[self.parts[region]]
        A, e1, e2 = T[:, 0], T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]
        out = []
        for a in np.radians(angles):
            d = np.asarray(ahead) * math.cos(a) + np.asarray(right) * math.sin(a)
            h = np.cross(d, e2)
            det = np.einsum('ij,ij->i', e1, h)
            ok = np.abs(det) > 1e-12
            f = np.where(ok, 1 / np.where(ok, det, 1), 0)
            s = np.asarray(origin) - A
            u = f * np.einsum('ij,ij->i', s, h)
            q = np.cross(s, e1)
            v = f * (q @ d)
            t = f * np.einsum('ij,ij->i', e2, q)
            hit = t[ok & (u >= -1e-6) & (v >= -1e-6) & (u + v <= 1 + 1e-6) & (t > 1e-4)]
            out.append(hit.max() if len(hit) else np.nan)
        out = np.array(out)
        good = ~np.isnan(out)
        return np.interp(np.arange(len(out)), np.nonzero(good)[0], out[good], period=len(out)) if good.any() else out


# ---- a shell: welded points, faces with a slot ----------------------------------------------------

class Shell:
    """Smooth skin over a grid of rings. Colour, slot and wave belong to points and faces until it is emitted."""

    def __init__(self):
        self.P, self.C, self.W, self.F, self.S, self.k = [], [], [], [], [], 0

    def points(self, P, colour=(1, 1, 1), wave=0.):
        P = np.asarray(P, float).reshape(-1, 3)
        i = np.arange(self.k, self.k + len(P))
        self.P.append(P)
        self.C.append(np.broadcast_to(np.asarray(colour, float), P.shape).copy())
        self.W.append(np.broadcast_to(np.asarray(wave, float), (len(P),)).copy())
        self.k += len(P)
        return i

    def tri(self, a, b, c, slot):
        self.F.append((a, b, c))
        self.S.append(slot)

    def strip(self, a, b, slot, closed=True):
        """Quads between two rings of equal count. slot: one, or one per quad."""
        n = len(a)
        m = n if closed else n - 1
        s = [slot] * m if np.isscalar(slot) else slot
        for i in range(m):
            j = (i + 1) % n
            self.tri(a[i], a[j], b[j], s[i])
            self.tri(a[i], b[j], b[i], s[i])

    def close(self, ring, slot, tip=None, colour=(1, 1, 1), wave=0.):
        """Fan over a ring, to a point of its own or without one."""
        ring = list(ring)
        if tip is not None:
            t = self.points([tip], colour, wave)[0]
            for i in range(len(ring)):
                self.tri(ring[i], ring[(i + 1) % len(ring)], t, slot)
        else:
            for i in range(1, len(ring) - 1):
                self.tri(ring[0], ring[i], ring[i + 1], slot)

    def split(self):
        """Every connected piece as a shell of its own: for figures made of loose bars."""
        F = np.array(self.F)
        P = np.concatenate(self.P)
        label = np.arange(len(P))
        _, same = np.unique(np.round(P, 6), axis=0, return_inverse=True)
        while True:
            low = np.minimum.reduce([label[F[:, k]] for k in range(3)])
            new = label.copy()
            for k in range(3):
                np.minimum.at(new, F[:, k], low)
            least = np.full(same.max() + 1, len(P))
            np.minimum.at(least, same.reshape(-1), new)
            new = np.minimum(new, least[same.reshape(-1)])
            if (new == label).all():
                break
            label = new
        out = Geo()
        for v in np.unique(label[F[:, 0]]):
            pick = np.nonzero(label[F[:, 0]] == v)[0]
            one = Shell()
            one.P, one.C, one.W, one.k = self.P, self.C, self.W, self.k
            one.F, one.S = [self.F[i] for i in pick], [self.S[i] for i in pick]
            out.add(one.geo())
        return out

    def geo(self, centre=None):
        """Smooth normals over the whole shell, faces turned outwards (away from the axis points in `centre`)."""
        P, C, W = np.concatenate(self.P), np.concatenate(self.C), np.concatenate(self.W)
        F, S = np.array(self.F), np.array(self.S)
        n = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
        keep = np.linalg.norm(n, axis=1) > 1e-10
        F, S, n = F[keep], S[keep], n[keep]
        # Signed volume tells on which side the faces of a (nearly) closed shell look.
        mid = P[F].reshape(-1, 3).mean(0)
        if np.einsum('ij,ij->', P[F].mean(1) - mid, n) < 0:
            F, n = F[:, ::-1], -n
        N = np.zeros_like(P)
        for k in range(3):
            e0, e1 = unit(P[F[:, (k + 1) % 3]] - P[F[:, k]]), unit(P[F[:, (k + 2) % 3]] - P[F[:, k]])
            ang = np.arccos(np.clip(np.einsum('ij,ij->i', e0, e1), -1, 1))
            np.add.at(N, F[:, k], unit(n) * ang[:, None])
        N = unit(N)
        i = F.ravel()
        uv = np.stack([(np.where(np.repeat(S, 3) > HAIR, FREE, np.repeat(S, 3)) + .5) / 8, W[i]], 1)
        col = np.concatenate([C[i], np.ones((len(i), 1))], 1)
        return Geo([Chunk(MATERIAL, P[i], N[i], uv, np.arange(len(i)).reshape(-1, 3), C=col)])


# ---- posing ---------------------------------------------------------------------------------------

def turn(yaw=0., pitch=0., roll=0.):
    """Degrees. yaw: to the figure's right. pitch: forwards (nod, bow). roll: towards the figure's right side."""
    y, p, r = np.radians([-yaw, -pitch, -roll])
    cy, sy, cp, sp, cr, sr = math.cos(y), math.sin(y), math.cos(p), math.sin(p), math.cos(r), math.sin(r)
    Y = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    X = np.array([[1, 0, 0], [0, cp, -sp], [0, sp, cp]])
    Z = np.array([[cr, -sr, 0], [sr, cr, 0], [0, 0, 1]])
    return Y @ X @ Z


def _slerp(A, B, t):
    D = A.T @ B
    a = math.acos(np.clip((np.trace(D) - 1) / 2, -1, 1))
    if a < 1e-6:
        return A
    axis = np.array([D[2, 1] - D[1, 2], D[0, 2] - D[2, 0], D[1, 0] - D[0, 1]]) / (2 * math.sin(a))
    return A @ about(axis, a * t)


def about(axis, a):
    x, y, z = unit(axis)
    c, s, k = math.cos(a), math.sin(a), 1 - math.cos(a)
    return np.array([[c + x * x * k, x * y * k - z * s, x * z * k + y * s], [y * x * k + z * s, c + y * y * k, y * z * k - x * s],
                     [z * x * k - y * s, z * y * k + x * s, c + z * z * k]])


def basis(along, side):
    """Rotation with y along a bone and x along its hinge."""
    y = unit(along)
    x = unit(np.asarray(side, float) - y * (y @ np.asarray(side, float)))
    return np.stack([x, y, np.cross(x, y)], 1)


def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def reach(a, target, l1, l2, pole):
    """Middle joint of a two-bone chain from a to target, bent towards pole. The target is pulled in if too far."""
    d = np.asarray(target, float) - a
    L = np.linalg.norm(d)
    if L > (l1 + l2) * .999:
        d *= (l1 + l2) * .999 / L
        L = np.linalg.norm(d)
    u = d / L
    x = (l1 * l1 - l2 * l2 + L * L) / (2 * L)
    h = math.sqrt(max(l1 * l1 - x * x, 1e-9))
    p = np.asarray(pole, float) - u * (u @ np.asarray(pole, float))
    return a + u * x + unit(p) * h, a + d


class Posed:
    """Transforms of trunk, head and limbs of a body in a pose."""
    WAIST = (.97, 1.32)                       # part of the height (of a 1.74 m body) over which the spine bends

    def __init__(self, body, pose):
        self.b, self.p = body, pose
        self.k = body.tall / 1.7416
        self.Rp, self.Rc, self.Rh = (turn(*pose.get(n, (0, 0, 0))) for n in ('pelvis', 'chest', 'head'))
        self.hip = np.array(pose['hip'], float)              # posed centre between the hip joints
        self.rest_hip = np.array([0, body.J['hip'][1], body.J['hip'][2]])
        ys = np.linspace(.60, 1.60, 101) * self.k
        R = [_slerp(self.Rp, self.Rc, smooth(y / self.k, *self.WAIST)) for y in ys]
        at = np.zeros((101, 3))
        i0 = int(np.argmin(np.abs(ys - self.rest_hip[1])))
        at[i0] = self.hip + self.Rp @ np.array([0, ys[i0] - self.rest_hip[1], 0])
        for i in range(i0 + 1, 101):
            at[i] = at[i - 1] + (R[i - 1] + R[i])[:, 1] / 2 * (ys[i] - ys[i - 1])
        for i in range(i0 - 1, -1, -1):
            at[i] = at[i + 1] - self.Rp[:, 1] * (ys[i + 1] - ys[i])
        self.ys, self.R, self.spine = ys, np.array(R), at
        self.limbs = {}
        for side, s in (('r', 1), ('l', -1)):
            self.limbs['arm_' + side] = self._arm(pose['hand_' + side], s)
            self.limbs['leg_' + side] = self._leg(pose['foot_' + side], s)
        neck, head = body.J['neck'], body.J['head']
        self.neck = self.trunk(neck[None])[0]
        Rn = _slerp(self.Rc, self.Rh, .5)
        self.skull = self.neck + Rn @ (head - neck)

    def trunk(self, P):
        """Rest points of trunk and shoulders to posed ones."""
        P = np.asarray(P, float).reshape(-1, 3)
        i = np.clip(np.searchsorted(self.ys, P[:, 1]), 0, 100)
        return self.spine[i] + np.einsum('nij,nj->ni', self.R[i], np.stack([P[:, 0], P[:, 1] - self.ys[i], P[:, 2]], 1))

    def face(self, P):
        """Rest points of the head to posed ones."""
        return self.skull + (np.asarray(P, float).reshape(-1, 3) - self.b.J['head']) @ self.Rh.T

    def throat(self, P):
        """Neck: between trunk and head."""
        P = np.asarray(P, float).reshape(-1, 3)
        t = smooth(P[:, 1], self.b.J['neck'][1] - .01, self.b.J['head'][1] - .03)[:, None]
        return self.trunk(P) * (1 - t) + self.face(P) * t

    def _chain(self, a, b, c, A, target, pole, bend):
        """Rest joints a b c, posed first joint A: rotations of the two bones and the posed joints."""
        B, C = reach(A, target, np.linalg.norm(b - a), np.linalg.norm(c - b), pole)
        rest = np.cross(b - a, c - b) if np.linalg.norm(np.cross(unit(b - a), unit(c - b))) > .05 else np.asarray(bend, float)
        now = np.cross(B - A, C - B)
        now = now if np.linalg.norm(np.cross(unit(B - A), unit(C - B))) > .02 else np.cross(B - A, np.asarray(pole, float)) * -1
        R1 = basis(B - A, now) @ basis(b - a, rest).T
        R2 = basis(C - B, now) @ basis(c - b, rest).T
        return R1, R2, B, C

    def _arm(self, spec, s):
        """spec: wrist place, elbow side, fingers direction, palm direction[, shoulder lift (up, in, ahead)]."""
        J, m = self.b.J, np.array([s, 1, 1])
        a, b, c = J['shoulder'] * m, J['elbow'] * m, J['wrist'] * m
        up, inn, fwd = spec.get('lift', (0, 0, 0))
        A = self.trunk((a + np.array([-s * inn, up, -fwd]))[None])[0]
        R1, R2, B, C = self._chain(a, b, c, A, spec['at'], spec['elbow'], (0, 0, 1))
        along0 = unit(J['middle'] * m - c)
        across0 = unit(J['thumb'] * m - J['middle'] * m)
        palm0 = unit(np.cross(along0, across0)) * -s                        # out of the palm
        along = unit(spec.get('fingers', C - B))
        palm = np.asarray(spec.get('palm', (0, 0, 1)), float)
        R3 = basis(along, palm) @ basis(along0, palm0).T
        # The forearm turns with the palm.
        ax = unit(C - B)
        p0, p1 = R2 @ palm0, unit(palm - ax * (ax @ palm))
        p0 = unit(p0 - ax * (ax @ p0))
        twist = math.atan2(np.cross(p0, p1) @ ax, p0 @ p1)
        return dict(rest=(a, b, c), now=(A, B, C), R=(R1, R2, R3), twist=twist, s=s, along=along, palm=unit(palm - along * (along @ palm)))

    def _leg(self, spec, s):
        J, m = self.b.J, np.array([s, 1, 1])
        a, b, c = J['hip'] * m, J['knee'] * m, J['ankle'] * m
        A = self.trunk(a[None])[0]
        R1, R2, B, C = self._chain(a, b, c, A, spec['at'], spec['knee'], (1, 0, 0))
        return dict(rest=(a, b, c), now=(A, B, C), R=(R1, R2), twist=0., s=s, toe=spec['toe'], sole=spec.get('sole', (0, 1, 0)))

    def limb(self, L, P, w):
        """Rest points of a limb to posed ones. w: per point (first bone, second bone), adding up to one."""
        P = np.asarray(P, float).reshape(-1, 3)
        (a, b, c), (A, B, C) = L['rest'], L['now']
        one = A + (P - a) @ L['R'][0].T
        q = (P - b) @ L['R'][1].T
        if L['twist']:
            ax = unit(C - B)
            f = np.clip((q @ ax) / np.linalg.norm(C - B), 0, 1)
            q = np.stack([about(ax, L['twist'] * t) @ v for t, v in zip(f, q)])
        return one * w[:, :1] + (B + q) * w[:, 1:]


# ---- clothes and skin -----------------------------------------------------------------------------

RINGS = {  # per level: trunk heights (0 hip joint, 1 neck), points around; arm and leg stations (0, 1, 2 = joints), points around
    0: dict(trunk=(-.14, .10, .36, .62, .82, .91, 1.0), nt=10, sleeve=(.30, .64), arm=(.46, .98, 1.33, 1.98), na=5,
            short=(.10, .5, .93), leg=(.80, 1.06, 1.36, 1.94), nl=6, head=8),
    1: dict(trunk=(-.14, .30, .70, .91), nt=6, sleeve=(.62,), arm=(.55, 1.05, 1.98), na=3, short=(.10, .93), leg=(.85, 1.94), nl=4, head=5),
    2: dict(trunk=(-.16, .75, .97), nt=4, sleeve=(), arm=(), na=3, short=(), leg=(), nl=3, head=4),
}


def _fold(seed, n, amount, shift=0.):
    """Slow waves around a ring: folds of cloth that run on from ring to ring."""
    a = np.arange(n) * 2 * math.pi / n
    r = np.random.default_rng(seed)
    out = np.zeros(n)
    for k in (2, 3, 4):
        out += np.sin(k * a + r.uniform(0, 6.28) + shift * r.uniform(.5, 1.5)) * r.uniform(.3, 1)
    return out * amount / 1.6


class Dresser:
    """Cuts rings from a rest body, adds cloth, poses them and collects shells."""

    def __init__(self, body, pose, level, seed=1):
        self.b, self.level, self.seed, self.r = body, level, seed, RINGS[level]
        self.posed = Posed(body, pose)
        self.pose = pose
        self.y0, self.y1 = body.J['hip'][1], body.J['neck'][1]
        self.out = Geo()

    def wave(self, kind, P=None, side=None):
        """Weight of the movement: an arm about its shoulder, or everything above the hips."""
        w = self.pose.get('wave')
        n = len(P)
        if w == 'arm_' + str(side) and kind == 'arm':
            return 1.
        if w == 'body' and kind in ('trunk', 'arm', 'head'):
            return np.clip((np.asarray(P)[:, 1] - self.y0) / (self.y1 - self.y0), 0, 1) if kind == 'trunk' else 1.
        return np.zeros(n)

    def section(self, t, n, ease=.0):
        """Trunk ring at height t: directions (degrees from the front to the right) and radii."""
        y = self.y0 + t * (self.y1 - self.y0)
        ang = np.arange(n) * 360 / n
        r = self.b.radii('trunk', (0, y, 0), (1, 0, 0), (0, 0, -1), ang)
        # The arms are cut off: the shoulder ends at its joint.
        lim = self.b.J['shoulder'][0] * np.interp(t, (.70, .86, .91, .96, 1.0), (1.0, 1.0, .88, .50, .34))
        if t > .62:
            side = np.abs(np.sin(np.radians(ang)))
            r = np.minimum(r, lim / np.maximum(side, .25))
        return y, np.radians(ang), r + ease

    def trunk_ring(self, y, ang, r, squash=1.):
        return np.stack([r * np.sin(ang), np.full(len(ang), y), -r * np.cos(ang) * squash], 1)

    def shirt(self, kind='tee', slot=SHIRT, colour=(1, 1, 1), ease=.016, hang=.12, hem=-.14, fold=.007, flare=.014, top=1.0, sides=None, over=.030):
        """A shirt that hangs from chest and shoulders. hang: metres it may narrow per metre downwards. flare: extra
        width at the hem, so that it covers the shorts."""
        ts = [t for t in self.r['trunk'] if hem - .01 <= t <= top + .001]
        if hem < ts[0] - .02:                                          # a dress goes on below the hips
            ts = [*np.linspace(hem, ts[0], 4 if self.level == 0 else 2)[:-1], *ts]
        n, s = self.r['nt'], Shell()
        rows, prev, yp = [], None, None
        for t in reversed(ts):
            y, ang, r = self.section(max(t, -.14), n, ease * (1 if t < .9 else .5) + flare * max(0, 1 - max(t, -.14) / .30) * (.55 + .45 * abs(np.sin(np.arange(n) * 2 * math.pi / n))))
            if t < -.14:
                y = self.y0 + t * (self.y1 - self.y0)
            if t < .1:                                                  # the hem goes round the thighs and their shorts
                r = np.maximum(r, self.b.radii('low', (0, y, 0), (1, 0, 0), (0, 0, -1), np.degrees(ang)) * 1.05 + over)
            if prev is not None and t < .8:
                r = np.maximum(r, prev - hang * (yp - y))
                r = r + _fold(self.seed, n, fold * (1 - max(t, 0)), t * 5)
            rows.append((t, y, ang, r))
            prev, yp = r, y
        ids = []
        for t, y, ang, r in rows[::-1]:
            P = self.trunk_ring(y, ang, r)
            c = np.tile(np.asarray(colour, float), (n, 1))
            ids.append(s.points(self.posed.trunk(P), c, self.wave('trunk', P)))
        for i in range(len(ids) - 1):
            sl = slot
            if sides:                                                   # panels under the arms in another slot
                sl = [sides if abs(math.sin((j + .5) * 2 * math.pi / n)) > .8 else slot for j in range(n)]
            s.strip(ids[i], ids[i + 1], sl)
        self.out.add(s.geo())
        return rows

    def pelvis(self, slot=SHORTS, colour=(1, 1, 1), ease=.004):
        n, s = max(6, self.r['nt'] - 2), Shell()
        ids = []
        ts = (-.19, -.10)
        for t in ts:
            y, ang, r = self.section(max(t, -.13), n, ease)
            y = self.y0 + t * (self.y1 - self.y0)
            r = r * {-.19: .62}.get(t, 1)
            P = self.trunk_ring(y, ang, r)
            ids.append(s.points(self.posed.trunk(P), colour, 0.))
        for a, b in zip(ids, ids[1:]):
            s.strip(a, b, slot)
        s.close(ids[0], slot)
        self.out.add(s.geo())

    def stations(self, limb, side, ss, n, ease, fold=0., region=None):
        """Rings of a limb: rest points and bone weights."""
        J = self.b.J
        a, b, c = (J[k] for k in (('shoulder', 'elbow', 'wrist') if limb == 'arm' else ('hip', 'knee', 'ankle')))
        m = np.array([1 if side == 'r' else -1, 1, 1])
        rings = []
        for i, s in enumerate(ss):
            o = a + (b - a) * s if s <= 1 else b + (c - b) * (s - 1)
            t = smooth(s, .8, 1.2)
            d = unit(unit(b - a) * (1 - t) + unit(c - b) * t)
            ahead = unit(np.array([0, 0, -1.]) - d * (d @ np.array([0, 0, -1.])))
            right = np.cross(d, ahead) * -1                             # to the figure's right for a hanging limb
            ang = np.arange(n) * 360 / n + (0 if n != 4 else 45)
            r = self.b.radii(limb, o, right, ahead, ang)
            r = np.minimum(r, 1.35 * np.median(r))
            r = r + (ease[i] if not np.isscalar(ease) else ease) + _fold(self.seed + 7, n, fold, s * 4)
            P = o + np.cos(np.radians(ang))[:, None] * ahead * r[:, None] + np.sin(np.radians(ang))[:, None] * right * r[:, None]
            w = smooth(s, .84, 1.16)
            rings.append((P * m, np.tile([1 - w, w], (n, 1))))
        return rings

    def tube(self, limb, side, ss, slot, ease=0., colour=(1, 1, 1), fold=0., cap=False, n=None, shoulder=None):
        """Skin or cloth around a limb. shoulder: ease of two more rings that join an arm to the collar bone."""
        s, L = Shell(), self.posed.limbs[f'{limb}_{side}']
        n = n or self.r['na' if limb == 'arm' else 'nl']
        ids = []
        if shoulder is not None:
            ids += [s.points(P, colour, self.wave(limb, P, side) * f) for P, f in self.shoulder(L, side, n, shoulder)]
        for i, (P, w) in enumerate(self.stations(limb, side, ss, n, ease, fold)):
            c = colour[i] if np.ndim(colour) == 2 else colour
            ids.append(s.points(self.posed.limb(L, P, w), c, self.wave(limb, P, side)))
        for a, b in zip(ids, ids[1:]):
            s.strip(a, b, slot)
        if cap:
            s.close(ids[-1], slot)
        self.out.add(s.geo())

    def shoulder(self, L, side, n, ease):
        """Rings between collar bone and arm: the round of the shoulder follows both."""
        A = L['now'][0]
        neck = self.posed.trunk(self.b.J['neck'][None] - (0, .035, 0))[0]
        out = unit(A - neck)
        (P, _), = self.stations('arm', side, (.06,), n, ease)
        a, b, _ = L['rest']
        d = unit(b - a)
        # The rest bone turned onto the collar bone, about the axis front to back.
        ahead = self.posed.Rc @ np.array([0, 0, -1.])
        Rc = basis(out, ahead) @ basis(d, (0, 0, -1)).T
        rest = P - (a + d * .06 * np.linalg.norm(b - a))
        half = _slerp(Rc, L['R'][0], .5)
        k = self.b.tall / 1.7416
        down = self.posed.Rc[:, 1] * -.013 * k
        return [(A - out * .090 * k + down * 1.2 + rest @ Rc.T * .52, .0), (A - out * .010 * k + down + rest @ half.T * .95, .6)]

    def hand(self, side, curl=20., slot=SKIN, colour=(1, 1, 1), grip=False, spread=1.):
        """A mitten with a thumb. curl: degrees the fingers bend towards the palm per joint."""
        L = self.posed.limbs['arm_' + side]
        W, d, q = L['now'][2], L['along'], L['palm']
        k = np.linalg.norm(self.b.J['middle'] - self.b.J['wrist']) / .185
        across = np.cross(d, q) * (1 if side == 'r' else -1)            # towards the thumb
        s = Shell()
        w = self.wave('arm', np.zeros((1, 3)), side)
        w = float(np.ravel(w)[0])
        if self.level == 1:
            u = d * math.cos(math.radians(curl)) + q * math.sin(math.radians(curl))
            r = s.points([W + across * .034 * k, W + q * .024 * k - across * .02 * k, W - q * .022 * k - across * .02 * k], colour, w)
            m = s.points([W + d * .09 * k + across * .042 * k, W + d * .09 * k - across * .034 * k + q * .016 * k, W + d * .09 * k - across * .034 * k - q * .014 * k], colour, w)
            s.strip(r, m, slot)
            s.close(m, slot, W + d * .09 * k + u * (.05 if curl >= 60 else .095) * k, colour, w)
            self.out.add(s.geo())
            return
        rings, o, a, last = [], W - d * .014 * k, 0., 0.
        fist = curl >= 60
        for step, half, thick in ((0, .029, .022), (.066, .043, .030), (.108, .036, .026)) if fist else ((0, .029, .021), (.090, .044, .016), (.147, .040, .012), (.198, .024, .008)):
            dd = d * math.cos(a) + q * math.sin(a)
            nn = q * math.cos(a) - d * math.sin(a)
            o = o + dd * (step - last) * k
            last = step
            P = [o + across * half * k, o + nn * thick * k, o - across * half * .95 * k, o - nn * thick * k]
            rings.append(s.points(P, colour, w))
            if step >= .08 and not fist:
                a += math.radians(curl) * 1.4
        for a_, b_ in zip(rings, rings[1:]):
            s.strip(a_, b_, slot)
        s.close(rings[-1], slot)
        o = W + d * .035 * k + across * .028 * k                         # thumb
        u = unit(d * .75 + across * (.15 if grip else .55) + q * (.7 if grip else .25)) if not fist else unit(d * .7 - across * .5 + q * .5)
        v = unit(np.cross(u, q))
        t = s.points([o + v * .014 * k, o + q * .014 * k - v * .006 * k, o - v * .012 * k - q * .008 * k], colour, w)
        s.close(t, slot, o + u * .072 * k, colour, w)
        self.out.add(s.geo())

    def foot(self, side, kind='sneaker', colour='#e9e9e6', sole='#f4f4f2', slot=FREE, skin=SKIN):
        """Shoe or bare foot on a sandal, along the toe direction of the pose, sole on the ground."""
        L = self.posed.limbs['leg_' + side]
        A, z, y = L['now'][2], unit(np.asarray(L['toe'], float)), unit(np.asarray(L['sole'], float))
        x = np.cross(z, y)                                              # to the right
        y = np.cross(x, z)
        k = self.b.tall / 1.7416 * (1 if self.b.tall > 1.4 else 1.08)
        base = A - y * self.b.J['ankle'][1] * 1.0
        out = 1 if side == 'r' else -1
        c0, c1 = rgb(colour), rgb(sole)
        s = Shell()
        if self.level > 0:
            p = lambda u, v, w: base + z * u * k + y * v * k + x * w * k
            q = s.points([p(-.07, 0, -.035), p(-.07, 0, .035), p(.19, 0, .042), p(.19, 0, -.042), p(-.055, .09, 0), p(.06, .085, 0), p(.2, .035, 0)], c0)
            for f in ((0, 4, 1), (0, 3, 5), (0, 5, 4), (1, 4, 5), (1, 5, 2), (3, 6, 5), (2, 5, 6), (2, 6, 3)):
                s.tri(*q[list(f)], slot)
            self.out.add(s.geo())
            return
        #      along, half width, height of the upper, shift outwards, narrowing of the top
        cut = ((-.068, .034, .070, 0, .7), (.020, .038, .090, .001, .62), (.115, .048, .050, .006, .7), (.200, .026, .028, -.002, .6))
        if kind == 'flip':
            cut = ((-.064, .030, .082, 0, .8), (.020, .034, .096, .001, .6), (.115, .044, .042, .006, .75), (.195, .024, .024, -.002, .7))
        ids = []
        for u, half, h, off, top in cut:
            o = base + z * u * k + x * off * out * k
            P = [o - x * half * k, o - x * half * 1.04 * k + y * .022 * k, o - x * half * top * k + y * h * k, o + x * half * top * k + y * h * k,
                 o + x * half * 1.04 * k + y * .022 * k, o + x * half * k]
            c = np.array([c1, c1 * .9, c0, c0, c1 * .9, c1])
            ids.append(s.points(P, c if kind != 'flip' else np.array([c1, c1, [1, 1, 1], [1, 1, 1], c1, c1])))
        sl = [FREE, slot, slot, slot, FREE] if kind != 'flip' else [FREE, skin, skin, skin, FREE]
        for a, b in zip(ids, ids[1:]):
            s.strip(a, b, sl, closed=False)
        for ring in (ids[0], ids[-1]):
            s.close(ring, sl[1])
        self.out.add(s.geo())

    def neck(self, slot=SKIN, colour=(.92, .9, .9)):
        n, s = 6 if self.level == 0 else 4, Shell()
        J = self.b.J
        ang = np.radians(np.arange(n) * 360 / n)
        ids = []
        for y, r, z in ((J['neck'][1] - .035, .066, .012), (J['head'][1] - .02, .054, -.034)):
            k = self.b.tall / 1.7416 if self.b.tall > 1.4 else .80
            r = r * k * (.9 if self.b.gender == 'female' else 1)
            P = np.stack([r * np.sin(ang), np.full(n, y), z * k - r * np.cos(ang)], 1)
            ids.append(s.points(self.posed.throat(P), colour, self.wave('head', P)))
        s.strip(*ids, slot)
        self.out.add(s.geo())

    # ---- head --------------------------------------------------------------------------------------

    ANGLES = {10: (0, 24, 55, 92, 135, 180, 225, 268, 305, 336), 8: (0, 27, 72, 125, 180, 235, 288, 333), 6: (0, 50, 110, 180, 250, 310), 5: (0, 65, 140, 220, 295), 4: (0, 90, 180, 270)}

    def _head_frame(self):
        """Heights of chin and crown and the axis of the skull, rest pose."""
        crown = self.b.tall
        eye = self.b.J['eye'][1]
        return crown, eye, crown - 2.05 * (crown - eye), self.b.J['head'][2] - .008

    def skull_ring(self, y, ang, grow=0.):
        z = self._head_frame()[3]
        r = self.b.radii('trunk', (0, y, z), (1, 0, 0), (0, 0, -1), ang) + grow
        a = np.radians(ang)
        return np.stack([r * np.sin(a), np.full(len(ang), y), z - r * np.cos(a)], 1)

    def head(self, hair='short', hairline=.55, brow=True):
        """Face and skull. hair: 'short' or 'bald'. Everything above the hairline (0 eyes, 1 crown) takes slot HAIR."""
        n = self.r['head']
        ang = np.array(self.ANGLES[n], float)
        crown, eye, chin, zc = self._head_frame()
        H = crown - eye
        s = Shell()
        if self.level == 0:
            rows = [(chin - eye) + .004, (chin - eye) * .60, (chin - eye) * .28, H * .02, H * .45, H * .86]
        else:
            rows = [(chin - eye) * .85, 0., H * .75]
        ids = []
        for i, dy in enumerate(rows):
            P = self.skull_ring(eye + dy, ang)
            c = np.ones((n, 3))
            if self.level == 0:
                if i == 0:                                              # under the chin
                    P[:, 0] *= .8
                    P[np.abs(((ang + 180) % 360) - 180) > 100] = self.skull_ring(eye + rows[1], ang)[np.abs(((ang + 180) % 360) - 180) > 100] * (1, 1, 1) - (0, .02, 0)
                if i == 3 and brow:                                     # eyes and brows
                    c[[1, -1]] = .30, .22, .20
                if i == 1:
                    c[0] = .93, .80, .78                                # mouth
                if i == 2:
                    P[0, 2] -= .012                                     # nose
            ids.append(s.points(self.posed.face(P), c, self.wave('head', P)))
        back = [abs((((ang[j] + (ang[(j + 1) % n] - ang[j]) % 360 / 2) + 180) % 360) - 180) for j in range(n)]
        for i in range(len(ids) - 1):
            mid = (rows[i] + rows[i + 1]) / 2 / H
            sl = [HAIR if hair != 'bald' and (mid > hairline or (mid > -.35 and back[j] > 78 and (mid > .1 or back[j] > 100))) else SKIN for j in range(n)]
            s.strip(ids[i], ids[i + 1], sl)
        top = self.posed.face(np.array([[0, crown, zc]]))[0]
        w = np.ravel(self.wave('head', np.zeros((1, 3))))[0]
        s.close(ids[-1], HAIR if hair != 'bald' else SKIN, top, (1, 1, 1), w)
        s.close(ids[0], SKIN)
        self.out.add(s.geo())

    def shell_of_hair(self, kind='short', slot=HAIR, hat=False):
        """Volume over the scalp. long: falls behind the shoulders. tail: a pony tail."""
        if self.level > 0 and kind == 'short':
            return
        n = self.r['head']
        ang = np.array(self.ANGLES[n], float)
        crown, eye, chin, zc = self._head_frame()
        H = crown - eye
        front = np.abs(((ang + 180) % 360) - 180)                       # 0 ahead, 180 behind
        low = {'short': np.interp(front, (0, 30, 60, 95, 140, 180), (.60, .60, .40, -.05, -.55, -.62)),
               'long': np.interp(front, (0, 30, 60, 90, 130, 180), (.62, .58, -.2, -1.6, -2.3, -2.5)),
               'tail': np.interp(front, (0, 30, 60, 95, 140, 180), (.60, .58, .36, -.05, -.45, -.5))}[kind]
        low = np.minimum(low, .20) if hat else low
        g = {'short': .012, 'long': .020, 'tail': .010}[kind]
        s = Shell()
        ids = []
        rows = (0, .5, 1) if self.level == 0 and kind != 'long' else (0, .3, .65, 1) if self.level == 0 else (0, 1)
        for f in rows:
            y = eye + H * (low * (1 - f) + (.38 if hat else .80) * f)
            g_ = g * (.55 if f == 0 and kind != 'long' else .3 if hat and f > .6 else 1)
            P = np.stack([self.skull_ring(max(v, chin + .01), ang, g_)[j] for j, v in enumerate(y)])
            if kind == 'long':
                under = y < chin + .03
                P[under, 1] = y[under]
                P[under] += np.stack([0 * y[under], 0 * y[under], np.full(under.sum(), .012)], 1)
            ids.append(s.points(self.posed.face(P), (1, 1, 1) if f else (.8, .8, .8), self.wave('head', P)))
        for a, b in zip(ids, ids[1:]):
            s.strip(a, b, slot)
        w = np.ravel(self.wave('head', np.zeros((1, 3))))[0]
        if not hat:
            s.close(ids[-1], slot, self.posed.face(np.array([[0, crown + g, zc]]))[0], (1, 1, 1), w)
        self.out.add(s.geo())
        if kind == 'tail':
            t, last = Shell(), None
            for dy, dz, r in ((.25, .085, .012), (.10, .145, .026), (-.55, .165, .026), (-1.3, .150, .012)):
                c = np.array([0, eye + H * dy, zc + dz])
                P = c + np.array([[r, 0, 0], [0, r * .4, r], [-r, 0, 0], [0, -r * .4, -r]])
                q = t.points(self.posed.face(P), (1, 1, 1), self.wave('head', P))
                if last is not None:
                    t.strip(last, q, slot)
                last = q
            t.close(last, slot)
            self.out.add(t.geo())

    def cap(self, slot=HAIR, colour=(1, 1, 1), visor=True, back=False, visor_colour=None, visor_slot=None):
        """Baseball cap."""
        n = self.r['head']
        ang = np.array(self.ANGLES[n], float)
        crown, eye, chin, zc = self._head_frame()
        H = crown - eye
        s, ids = Shell(), []
        for f, g in (((.34, .008), (.72, .016), (.97, .012)) if self.level == 0 else ((.34, .010), (.86, .016))):
            P = self.skull_ring(eye + H * min(f, .93), ang, g)
            P[:, 1] = eye + H * f - (.10 * H * np.cos(np.radians(ang)) if f < .5 else 0) * -.5
            ids.append(s.points(self.posed.face(P), colour, self.wave('head', P)))
        for a, b in zip(ids, ids[1:]):
            s.strip(a, b, slot)
        w = np.ravel(self.wave('head', np.zeros((1, 3))))[0]
        s.close(ids[-1], slot, self.posed.face(np.array([[0, crown + .022, zc + .004]]))[0], colour, w)
        self.out.add(s.geo())
        if visor:
            v = Shell()
            turn_ = 180 if back else 0
            aa = np.radians(np.array((-62, -34, 0, 34, 62) if self.level == 0 else (-55, 0, 55)) + turn_)
            y = eye + H * .37
            inner = self.skull_ring(y, np.degrees(aa) % 360, .009)
            reach_ = np.array((.0, .058, .072, .058, .0) if self.level == 0 else (0, .075, 0))
            outer = inner + np.stack([np.sin(aa) * reach_ * .35, -.012 - reach_ * .28, -np.cos(turn_ * math.pi / 180) * reach_], 1)
            col = colour if visor_colour is None else rgb(visor_colour)
            sl = slot if visor_slot is None else visor_slot
            for dy, flip in ((0, 0), (-.004, 1)):
                a = v.points(self.posed.face(inner + (0, dy, 0)), np.asarray(col) * (1 if not flip else .5), w)
                b = v.points(self.posed.face(outer + (0, dy, 0)), np.asarray(col) * (1 if not flip else .5), w)
                for i in range(len(a) - 1):
                    f = ((a[i], b[i], b[i + 1]), (a[i], b[i + 1], a[i + 1]))
                    for q in f:
                        v.tri(*(q if not flip else q[::-1]), sl)
            g = v.geo()
            self._outward(g, up=self.posed.Rh[:, 1])
            self.out.add(g)

    @staticmethod
    def _outward(geo, up):
        """Two-sided sheet: the first half of the faces looks along `up`, the second half against it."""
        for c in geo.chunks:
            n = np.cross(c.P[c.F[:, 1]] - c.P[c.F[:, 0]], c.P[c.F[:, 2]] - c.P[c.F[:, 0]])
            half = len(c.F) // 2
            want = np.r_[np.ones(half), -np.ones(len(c.F) - half)]
            bad = (n @ up) * want < 0
            c.F[bad] = c.F[bad][:, ::-1]
            N = np.repeat(unit(np.where(bad[:, None], -n, n)), 3, 0)
            c.N[c.F.ravel()] = N

    def brim_hat(self, colour='#d9c08a', brim=.075, slot=FREE, band='#4a3a28', droop=.35):
        """Straw or bucket hat."""
        n = 10 if self.level == 0 else 6
        ang = np.arange(n) * 360 / n
        crown, eye, chin, zc = self._head_frame()
        H = crown - eye
        w = np.ravel(self.wave('head', np.zeros((1, 3))))[0]
        c, b = rgb(colour) if slot == FREE else np.ones(3), rgb(band)
        s = Shell()
        base = self.skull_ring(eye + H * .42, ang, .012)
        a = np.radians(ang)
        out = base + np.stack([np.sin(a) * brim, -brim * droop * (1 + .3 * np.cos(2 * a)), -np.cos(a) * brim], 1)
        ids = [s.points(self.posed.face(out), c, w), s.points(self.posed.face(base), c * .9, w)]
        top = self.skull_ring(eye + H * .85, ang, .010)
        top[:, 1] = crown + .025
        if self.level == 0:
            band_ = base * .75 + top * .25
            ids.append(s.points(self.posed.face(band_), b if slot == FREE else c, w))
        ids.append(s.points(self.posed.face(top), c, w))
        for p, q in zip(ids, ids[1:]):
            s.strip(p, q, slot)
        s.close(ids[-1], slot, self.posed.face(np.array([[0, crown + .035, zc]]))[0], c, w)
        self.out.add(s.geo())
        u = Shell()                                                     # underside of the brim
        # Same order as above: another diagonal in a bent quad would cut through the top.
        p, q = u.points(self.posed.face(out - (0, .003, 0)), c * .45, w), u.points(self.posed.face(base - (0, .003, 0)), c * .35, w)
        u.strip(p, q, slot)
        g = u.geo()
        ch = g.chunks[0]
        nrm = np.cross(ch.P[ch.F[:, 1]] - ch.P[ch.F[:, 0]], ch.P[ch.F[:, 2]] - ch.P[ch.F[:, 0]])
        bad = nrm @ self.posed.Rh[:, 1] > 0
        ch.F[bad] = ch.F[bad][:, ::-1]
        ch.N[:] = -self.posed.Rh[:, 1]
        self.out.add(g)

    def shades(self, colour='#0b0c0e'):
        """Sunglasses: a dark band before the eyes."""
        if self.level > 0:
            return
        crown, eye, chin, zc = self._head_frame()
        w = np.ravel(self.wave('head', np.zeros((1, 3))))[0]
        ang = np.array((-84, -48, -22, 0, 22, 48, 84), float)
        s = Shell()
        rows = [self.skull_ring(eye + dy, ang % 360, .010) for dy in (-.020, .016)]
        lo, hi = rows
        lo[3] = lo[3] * .5 + hi[3] * .5 + (0, -.004, 0)                 # nose
        lo[[0, 6], 1] += .024
        a, b = s.points(self.posed.face(lo), rgb(colour), w), s.points(self.posed.face(hi), rgb(colour), w)
        s.strip(a, b, FREE, closed=False)
        g = s.geo()
        self._ahead(g)
        self.out.add(g)

    def eyes(self, colour='#1a1210'):
        """Two dark slits with their brows: the only thing of a face that is left at 20 m."""
        if self.level > 0:
            return
        crown, eye, chin, zc = self._head_frame()
        w = np.ravel(self.wave('head', np.zeros((1, 3))))[0]
        s = Shell()
        for side in (1, -1):
            a = np.array([(10, 34), (10, 34)]) * side
            P = np.concatenate([self.skull_ring(eye + dy, a[0] % 360, .0035) for dy in (-.010, .007)])
            q = s.points(self.posed.face(P), rgb(colour), w)
            s.tri(q[0], q[1], q[3], FREE), s.tri(q[0], q[3], q[2], FREE)
        g = s.geo()
        self._ahead(g)
        self.out.add(g)

    def _ahead(self, g):
        front = -self.posed.Rh[:, 2]
        mid = self.posed.face(np.array([[0, self._head_frame()[1], self._head_frame()[3]]]))[0]
        for c in g.chunks:
            n = np.cross(c.P[c.F[:, 1]] - c.P[c.F[:, 0]], c.P[c.F[:, 2]] - c.P[c.F[:, 0]])
            out = np.einsum('ij,ij->i', n, c.P[c.F].mean(1) - mid)
            bad = out < 0
            c.F[bad] = c.F[bad][:, ::-1]
            c.N[:] = unit(c.P - mid + front * .02)


def far(body, pose, legs=SHORTS, shins=SKIN, sleeves=SHIRT, hands=SKIN, top=HAIR, hem=-.16, short=.93, colours=None, chest=SHIRT):
    """Level 2: about 45 triangles with the outline and the areas of colour of the whole figure."""
    d = Dresser(body, pose, 2)
    p, s = d.posed, Shell()

    def put(P, slot, wave):
        return s.points(P, (colours or {}).get(slot, (1, 1, 1)), wave)
    w = pose.get('wave')
    body_wave = 1. if w == 'body' else 0.
    ids = []
    for t, k in ((hem, 1.04), (.80, 1.06), (.985, .85)):                    # trunk
        _, _, r = d.section(max(t, -.13), 4, .02)
        front, side, back = r[0] * .80 * k, r[1] * .93 * k, r[2] * .80 * k
        y = d.y0 + t * (d.y1 - d.y0)
        ids.append(put(p.trunk([(side, y, -front), (side, y, back), (-side, y, back), (-side, y, -front)]), chest, body_wave * np.clip(t, 0, 1)))
    s.strip(ids[0], ids[1], chest)
    s.strip(ids[1], ids[2], chest)
    tri = np.radians((0, 120, 240))
    for side, m in (('r', 1), ('l', -1)):
        A, B, C = p.limbs['leg_' + side]['now']
        toe = unit(np.asarray(p.limbs['leg_' + side]['toe'], float))
        cut = A + (B - A) * (short + .07)                               # short trousers end earlier
        for a, b, ra, rb, slot in ((A, cut, .098, .075, legs), (cut, B, .070, .058, shins), (B, C, .056, .050, shins)):
            if short > .9 and a is cut:
                continue
            u = unit(b - a)
            x = unit(np.cross(u, (0, 0, 1) if abs(u[2]) < .8 else (0, 1, 0)))
            z = np.cross(u, x)
            q = [put(o + np.cos(tri)[:, None] * x * r + np.sin(tri)[:, None] * z * r, slot, 0.) for o, r in ((a, ra), (b, rb))]
            if a is B:
                foot = put([C + toe * .10 - (0, .065, 0)], shins, 0.)[0]
                for i in range(3):
                    s.tri(q[0][i], q[0][(i + 1) % 3], foot, shins)
            else:
                s.strip(q[0], q[1], slot)
        A, B, C = p.limbs['arm_' + side]['now']
        tip = C + p.limbs['arm_' + side]['along'] * .13
        wave = 1. if w in ('arm_' + side, 'body') else 0.
        u = unit(B - A)
        x = unit(np.cross(u, (0, 0, 1) if abs(u[2]) < .8 else (0, 1, 0)))
        z = np.cross(u, x)
        a = put(A + np.cos(tri)[:, None] * x * .065 + np.sin(tri)[:, None] * z * .065, sleeves, wave)
        b = put(B + np.cos(tri)[:, None] * x * .046 + np.sin(tri)[:, None] * z * .046, sleeves, wave)
        s.strip(a, b, sleeves)
        b, t = put(B + np.cos(tri)[:, None] * x * .046 + np.sin(tri)[:, None] * z * .046, hands, wave), put([tip], hands, wave)[0]
        for i in range(3):
            s.tri(b[i], b[(i + 1) % 3], t, hands)
    crown, eye, chin, zc = d._head_frame()
    m = d.skull_ring(eye + .01, np.array((0, 90, 180.)), .004)
    box = lambda y, kx, kz: np.array([(m[1, 0] * kx, y, zc + (m[0, 2] - zc) * kz), (m[1, 0] * kx, y, zc + (m[2, 2] - zc) * kz),
                                      (-m[1, 0] * kx, y, zc + (m[2, 2] - zc) * kz), (-m[1, 0] * kx, y, zc + (m[0, 2] - zc) * kz)])
    jaw, brow = put(p.face(box(chin - .01, .62, .70)), SKIN, body_wave), put(p.face(box(eye + .02, .90, .86)), SKIN, body_wave)
    rim = put(p.face(box(eye + .02, 1.02, .98)), top, body_wave)
    tip = put(p.face([[0, crown + .03, zc]]), top, body_wave)[0]
    s.strip(jaw, brow, SKIN)
    for i in range(4):
        s.tri(rim[i], rim[(i + 1) % 4], tip, top)
    d.out.add(s.split())
    return d.out
