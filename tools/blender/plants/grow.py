"""Growth of the kit plants. Pure numpy, y up, metres, foot of the plant at the origin.

A Plant is a list of elements instead of a mesh. The runtime (src/world/plant-mesh.js) turns them into triangles:
    tubes   polyline with a radius per point: trunks, limbs, roots, knees
    cards   leaf cards per level of detail: centre, frame, size, atlas tile
    fronds  palm leaves: foot, direction, length, droop

Broadleaved crowns are grown from the outside in. First leaf clumps are spread over the crown outline, then a skeleton
of limbs reaches for every clump (nearest branch that does not have to turn back), then the limbs get the thickness
that the leaves behind them need (pipe model). Clumps give the lit domes and the dark gaps that make a crown readable.
"""
import math

import numpy as np

UP = np.array([0.0, 1.0, 0.0])


def unit(v):
    v = np.asarray(v, np.float64)
    n = np.linalg.norm(v)
    return v / n if n > 1e-9 else UP.copy()


def flat(v):
    return np.array([v[0], 0.0, v[2]])


def side_of(a):
    b = UP if abs(a[1]) < 0.9 else np.array([1.0, 0, 0])
    return unit(np.cross(a, b))


def turn(v, axis, angle):
    axis = unit(axis)
    c, s = math.cos(angle), math.sin(angle)
    return v * c + np.cross(axis, v) * s + axis * float(np.dot(axis, v)) * (1 - c)


def bezier(a, b, c, n):
    t = np.linspace(0, 1, n)[:, None]
    return (1 - t) ** 2 * a + 2 * t * (1 - t) * b + t * t * c


class Plant:
    def __init__(self):
        self.tubes = []
        self.cards = {0: [], 1: [], 2: []}
        self.fronds = []

    def tube(self, pts, radii, bark, level=0, phase=0.0, sway=(0.0, 0.0), flutes=(0, 0.0), rough=0.0, last=2):
        """level: 0 trunk, 1 limb, 2 twig. last: the farthest level of detail that still draws it."""
        pts = np.asarray(pts, np.float64)
        radii = np.broadcast_to(np.asarray(radii, np.float64), (len(pts),)).copy()
        t = np.linspace(0, 1, len(pts))
        self.tubes.append(dict(pts=pts, radii=radii, bark=bark, level=level, phase=phase % 1,
                               sway=sway[0] + (sway[1] - sway[0]) * t ** 1.4, flutes=flutes, rough=rough, last=last))

    def card(self, lod, p, axis, front, size, tile, out=None, sway=0.5, phase=0.0, tone=0.0, bent=0.65):
        """axis: where the twig points. front: the side the leaves face. out: shading normal of this part of the crown."""
        front = np.asarray(front, np.float64)
        axis = unit(axis)
        front = front - axis * float(np.dot(front, axis))
        front = unit(front) if np.linalg.norm(front) > 1e-3 else side_of(axis)
        self.cards[lod].append(dict(p=np.asarray(p, np.float64), axis=axis, front=front, size=size, tile=tile,
                                    out=unit(out if out is not None else front), sway=min(1.0, sway), phase=phase % 1,
                                    tone=tone, bent=bent))

    def frond(self, p, d, length, droop, sway=0.5, phase=0.0, age=0.0, width=1.0, kind=0, roll=0.0):
        self.fronds.append(dict(p=np.asarray(p, np.float64), d=unit(d), length=length, droop=droop, sway=sway,
                                phase=phase % 1, age=age, width=width, kind=kind, roll=roll))


# ------------------------------------------------------------------------------------------------ crown outline

SHAPES = {
    # relative crown radius over the height of the crown, 0 = lowest leaves, 1 = top
    'round': lambda h: math.sqrt(max(0.0, 1 - (2 * h - 1) ** 2)) ** 0.8,
    'dome': lambda h: (0.86 + 0.14 * min(1, h * 5)) * math.sqrt(max(0.0, 1 - h ** 2.4)),
    'oval': lambda h: math.sin(math.pi * min(1, max(0, h)) ** 0.80) ** 0.65,
    'vase': lambda h: math.sin(math.pi * min(1, max(0, h)) ** 1.35) ** 0.6,
    'column': lambda h: min(1, h * 6 + 0.35) ** 0.8 * max(0.0, 1 - h ** 3.2) ** 0.62,
    'umbrella': lambda h: math.sqrt(max(0.0, 1 - max(0, (h - 0.25) / 0.75) ** 2.0)) * min(1, 0.72 + h * 1.6),
    'spreading': lambda h: math.sqrt(max(0.0, 1 - max(0, h) ** 2.0)) ** 0.85 * min(1, 0.80 + 0.9 * h),
    'cone': lambda h: max(0.0, 1 - h) ** 0.85 * min(1, h * 9 + 0.45),
    'mound': lambda h: math.sqrt(max(0.0, 1 - h * h)),
    'box': lambda h: 0.96 * max(0.0, 1 - max(0.0, (h - 0.80) / 0.20) ** 2.5) ** 0.5 if h < 1 else 0.0,
}


class Crown:
    """Outline of a crown: base height, height, radius, and slow bumps so that no two sides are alike."""

    def __init__(self, rng, base, top, radius, shape, bumps=0.16, offset=(0, 0)):
        self.base, self.top, self.radius = base, top, radius
        self.shape = SHAPES[shape]
        self.offset = np.array([offset[0], 0, offset[1]])
        self.waves = [(n, m, rng.uniform(0, 2 * math.pi), bumps * rng.uniform(0.5, 1) / n ** 0.5) for n, m in ((1, 2), (2, 3), (3, 1), (4, 4))]
        self.middle = np.array([offset[0], base + 0.42 * (top - base), offset[1]])

    def reach(self, h, az):
        b = 1 + sum(w * math.sin(n * az + m * 3 * h + f) for n, m, f, w in self.waves)
        return self.radius * self.shape(h) * b

    def point(self, h, az, f):
        r = self.reach(h, az) * f
        return self.offset + np.array([r * math.cos(az), self.base + h * (self.top - self.base), r * math.sin(az)])

    def out(self, p, up=0.35):
        """Direction out of the crown at p, tilted to the sky."""
        d = p - self.middle
        d = d / np.array([self.radius, 0.62 * (self.top - self.base), self.radius])
        return unit(unit(d) + UP * up)


def clumps(rng, crown, count, size, shell=0.55, tries=60, low=0.0):
    """Clump centres spread over the outer part of the crown, as even as chance allows."""
    out = []
    for _ in range(count):
        best, far = None, -1.0
        for _ in range(tries):
            h = low + (1 - low) * rng.random()
            az = rng.uniform(0, 2 * math.pi)
            if rng.random() > crown.shape(h) + 0.12:
                continue
            f = 1 - (1 - shell) * rng.random() ** 1.6
            p = crown.point(h, az, f)
            d = min((np.linalg.norm(p - q[0]) for q in out), default=9e9)
            if d > far:
                best, far = p, d
        if best is not None:
            out.append((best, size * math.exp(rng.normal(0, 0.20))))
    return out


# ------------------------------------------------------------------------------------------------ skeleton

class Skeleton:
    def __init__(self):
        self.pos, self.parent, self.dir, self.load, self.limb = [], [], [], [], []

    def node(self, p, parent, limb):
        self.pos.append(np.asarray(p, np.float64))
        self.parent.append(parent)
        self.dir.append(unit(self.pos[-1] - self.pos[parent]) if parent >= 0 else UP.copy())
        self.load.append(0.0)
        self.limb.append(limb)
        return len(self.pos) - 1

    def path(self, pts, parent, limb):
        for p in pts:
            parent = self.node(p, parent, limb)
        return parent

    def reach(self, rng, target, low, rise=0.3, angle=1.1, steps=6, sag=0.0, wobble=0.05):
        """Grow a limb to target from the branch that gets there with the least detour. Returns its last node."""
        pos = np.array(self.pos)
        d = target - pos
        dist = np.linalg.norm(d, axis=1)
        ahead = np.einsum('ij,ij->i', d, np.array(self.dir)) / np.maximum(dist, 1e-6)
        cost = dist * (1 + angle * (1 - ahead) * 0.5) + 1.2 * np.maximum(0, pos[:, 1] - target[1] + 0.1 * dist)
        cost[pos[:, 1] < low] = 1e9
        i = int(np.argmin(cost))
        if self.parent[i] < 0:
            i = min(i + 1, len(self.pos) - 1)
        a = self.pos[i]
        L = float(np.linalg.norm(target - a))
        start = unit(self.dir[i] * 0.45 + unit(target - a) * 0.75 + UP * rise)
        pts = bezier(a, a + start * L * 0.5 - UP * sag * L, target, steps + 1)[1:]
        pts[:-1] += rng.normal(0, wobble * L / steps, (len(pts) - 1, 3))
        limb = self.limb[i] if self.limb[i] else len(self.pos)
        return self.path(pts, i, limb)

    def settle(self, trunk_radius, power=2.35, tip=0.012):
        """Thickness from the leaves that hang behind each node."""
        load = np.array(self.load)
        for i in range(len(self.pos) - 1, 0, -1):
            load[self.parent[i]] += load[i]
        load = np.maximum(load, 0.3)
        r = load ** (1 / power)
        self.radius = np.maximum(tip, r * trunk_radius / r[0])

    def chains(self):
        """Split the tree into continuous branches, always following the thickest child."""
        kids = [[] for _ in self.pos]
        for i, p in enumerate(self.parent):
            if p >= 0:
                kids[p].append(i)
        out, todo = [], [(0, -1, 0)]
        while todo:
            i, come, depth = todo.pop()
            ids = [come, i] if come >= 0 else [i]
            while kids[i]:
                k = max(kids[i], key=lambda j: self.radius[j])
                todo += [(j, i, depth + 1) for j in kids[i] if j != k]
                ids.append(k)
                i = k
            out.append((ids, depth))
        return out


def limbs(plant, sk, bark, flutes=(0, 0.0), flare=0.35, flare_height=0.8, sway=1.0, min_radius=0.0, foot=1.6, trunk_flex=0.0):
    """Turn the skeleton into tubes. The trunk goes `foot` metres into the ground or under water."""
    for ids, depth in sk.chains():
        pts = np.array([sk.pos[i] for i in ids])
        r = np.array([sk.radius[i] for i in ids])
        if depth:
            r[0] = min(sk.radius[ids[0]] * 0.8, r[1] * 1.18)
        else:
            r = r * (1 + flare * np.exp(-np.maximum(pts[:, 1], 0) / flare_height))
            pts = np.concatenate([[pts[0] - UP * foot], pts])
            r = np.concatenate([[r[0] * 1.12], r])
        if r.max() < min_radius:
            continue
        limb = sk.limb[ids[-1]]
        far = np.array([sk_distance(sk, i) for i in (ids[1 if depth else 0], ids[-1])])
        w = np.clip(far / max(1e-6, sk.span), 0, 1) * sway
        level = 0 if depth == 0 else 1 if r.max() > 0.022 else 2
        plant.tube(pts, r, bark, level, phase_of(limb), (w[0] if depth else trunk_flex * 0, w[1]), flutes if depth == 0 else (0, 0.0),
                   last=2 if r.max() > 0.13 else 1 if r.max() > 0.07 else 0)


def phase_of(limb):
    return (limb * 0.61803) % 1


def sk_distance(sk, i):
    """Way along the branches from the trunk."""
    if not hasattr(sk, 'far'):
        far = np.zeros(len(sk.pos))
        for j in range(1, len(sk.pos)):
            p = sk.parent[j]
            far[j] = far[p] + (np.linalg.norm(sk.pos[j] - sk.pos[p]) if sk.limb[j] else 0)
        sk.far, sk.span = far, max(1.0, float(far.max()))
    return sk.far[i]


# ------------------------------------------------------------------------------------------------ leaves on clumps

def ball(rng, n, up=0.35, out=None, lean=0.8):
    """n even directions, with more of them towards the sky and out of the crown."""
    g = 2.399963
    f0 = rng.uniform(0, 2 * math.pi)
    res = []
    for i in range(n):
        y = 1 - 2 * (i + 0.5) / n
        r = math.sqrt(1 - y * y)
        d = np.array([r * math.cos(g * i + f0), y, r * math.sin(g * i + f0)])
        res.append(unit(d + UP * up + (out * lean if out is not None else 0) + rng.normal(0, 0.18, 3)))
    return res


def leaf_clump(plant, rng, crown, c, r, spec, sway, phase):
    """Cards of all levels for one clump: shingles that face outwards, plus twigs that stick out and break the outline."""
    out = crown.out(c)
    near, far = spec['tiles']
    n0, n1, n2 = spec['cards']
    s0, s1, s2 = spec['card_size']
    squash = np.array([1, spec.get('clump_flat', 0.8), 1])
    lift, lay = spec.get('leaf_up', 0.25), spec.get('lay', 0.0)
    tone = rng.normal(0, 0.30)

    def place(lod, d, depth, size, tile, stick, push=0.0):
        p = c + d * r * depth * squash
        o = unit(d * 0.75 + crown.out(p) * 0.65)
        o = unit(o * (1 - lay) + UP * lay)          # flat tiers turn their leaves to the sky
        if stick:
            axis = unit(d + UP * lift + rng.normal(0, 0.25, 3))
            front = turn(side_of(axis), axis, rng.uniform(0, 2 * math.pi))
            front = front if np.dot(front, o) > 0 else -front
        else:
            # Turned well away from the outline. Cards that lie flat on it show their own round edge.
            front = unit(o + rng.normal(0, 0.50, 3))
            axis = unit(turn(side_of(front), front, rng.uniform(0, 2 * math.pi)) * 0.7 + UP * (0.35 + lift) + d * 0.4)
        plant.card(lod, p + o * push, axis, front, size * math.exp(rng.normal(0, 0.10)), tile, o, sway + 0.12, phase,
                   tone + rng.normal(0, 0.45))
    # Species without a near level get these cards too. They carry the light for the other levels and are dropped later.
    if n0 or near:
        for i, d in enumerate(ball(rng, n0 or 18, 0.30, out)):
            place(0, d, rng.uniform(0.62, 1.0) if i % 4 else rng.uniform(0.2, 0.55), s0, near, i % 3 == 0)
    for i, d in enumerate(ball(rng, n1, 0.30, out, 1.0)):
        place(1, d, rng.uniform(0.35, 0.95), s1, far, i % 2 == 0)
    for i, d in enumerate(ball(rng, n2, 0.35, out, 1.4)):
        place(2, d, rng.uniform(0.30, 0.60), s2, far, i % 2 == 1)


def broadleaf(rng, spec):
    """Trees and big shrubs with one or several stems and a crown made of clumps."""
    plant = Plant()
    H = spec['height'] * math.exp(rng.normal(0, 0.05))
    R = spec['radius'] * math.exp(rng.normal(0, 0.05))
    base = spec['base'] * H
    lean = rng.normal(0, spec.get('lean', 0.04), 2) * H
    crown = Crown(rng, base, H, R, spec['shape'], spec.get('bumps', 0.16), lean * 0.8)
    sk = Skeleton()
    stems = spec.get('stems', 1)
    fork = spec.get('fork', 0.45) * (H - base) + base
    root = sk.node((0, 0, 0), -1, 0)
    for k in range(stems):
        az = 2 * math.pi * (k + rng.uniform(0, 0.4)) / stems
        spread = spec.get('stem_spread', 0.0) * R
        foot = np.array([math.cos(az), 0, math.sin(az)]) * spec.get('stem_gap', 0.0) * (stems > 1)
        top = np.array([lean[0] * 0.5 + spread * math.cos(az), fork * rng.uniform(0.9, 1.1), lean[1] * 0.5 + spread * math.sin(az)])
        n = max(5, int(fork / 0.7))
        pts = bezier(foot, foot * 0.6 + np.array([rng.normal(0, 0.06) * H, fork * 0.5, rng.normal(0, 0.06) * H]) * spec.get('bend', 0.6) + top * 0.2, top, n + 1)
        sk.path(pts[1:], root, 0 if stems == 1 else len(sk.pos))
    marks = clumps(rng, crown, spec['clumps'], spec['clump_size'], spec.get('shell', 0.55))
    marks.sort(key=lambda m: np.linalg.norm(m[0] - np.array([0, fork, 0])))
    ends = []
    for c, r in marks:
        inner = c - crown.out(c) * r * 0.55
        e = sk.reach(rng, inner, spec.get('first_limb', 0.55) * fork, spec.get('rise', 0.3), spec.get('angle', 1.1),
                     sag=spec.get('sag', 0.0), wobble=spec.get('wobble', 0.06))
        sk.load[e] += r ** 2
        ends.append(e)
    sk.settle(spec['trunk'])
    sk_distance(sk, 0)
    limbs(plant, sk, spec['bark'], spec.get('flutes', (0, 0.0)), spec.get('flare', 0.35), spec.get('flare_height', 0.8),
          foot=spec.get('foot', 1.0))
    for (c, r), e in zip(marks, ends):
        w, ph = 0.25 + 0.6 * sk_distance(sk, e) / sk.span, phase_of(sk.limb[e])
        for k in range(spec.get('twigs', 3)):
            d = unit(crown.out(c) * 0.6 + rng.normal(0, 0.6, 3) + UP * 0.2)
            a = sk.pos[e]
            plant.tube(bezier(a, a + unit(sk.dir[e] + d) * r * 0.45, c + d * r * 0.75, 4), np.linspace(1, 0.35, 4) * min(0.022, sk.radius[e]),
                       spec['bark'], 2, ph, (w, w + 0.15), last=0)
        leaf_clump(plant, rng, crown, c, r, spec, w, ph)
    for extra in spec.get('extras', ()):
        extra(plant, rng, spec, crown, sk)
    return plant


# ------------------------------------------------------------------------------------------------ extras

def prop_roots(plant, rng, spec, crown, sk):
    """Red mangrove: arched roots from the stem, straight ones that drop from the lower limbs."""
    trunk = [i for i, p in enumerate(sk.pos) if sk.limb[i] == 0 or p[1] < 1.6]
    H = spec['height']
    for k in range(spec.get('roots', 22)):
        i = trunk[int(rng.integers(len(trunk)))]
        a = sk.pos[i] * np.array([1, 0, 1]) + UP * rng.uniform(0.35, min(2.1, 0.42 * H))
        az = k * 2.39996 + rng.normal(0, 0.3)
        reach = rng.uniform(0.5, 1.0) * min(2.3, 0.42 * H) * (0.5 + 0.5 * a[1])
        d = np.array([math.cos(az), 0, math.sin(az)])
        r = rng.uniform(0.016, 0.034)
        foot = a * np.array([1, 0, 1]) + d * reach - UP * 1.7
        knee = a + d * reach * 0.72 + UP * 0.12 * reach
        plant.tube(bezier(a, knee, foot, 9), np.linspace(r * 1.1, r * 0.85, 9), spec['root_bark'], 1 if k % 3 else 0, rng.random(),
                   last=2 if k % 3 == 0 else 1)
        if rng.random() < 0.6:
            t = rng.uniform(0.35, 0.6)
            b = bezier(a, knee, foot, 9)[int(t * 8)]
            e = turn(d, UP, rng.choice([-1, 1]) * rng.uniform(0.5, 1.1))
            f = b * np.array([1, 0, 1]) + e * reach * 0.45 - UP * 1.7
            plant.tube(bezier(b, b + e * reach * 0.34, f, 7), np.linspace(r * 0.8, r * 0.6, 7), spec['root_bark'], 1, rng.random(), last=0)
    low = [p for i, p in enumerate(sk.pos) if sk.limb[i] and 1.0 < p[1] < 0.55 * H]
    for _ in range(min(len(low), spec.get('drops', 9))):
        p = low[int(rng.integers(len(low)))]
        q = np.array([p[0] + rng.normal(0, 0.12), -1.7, p[2] + rng.normal(0, 0.12)])
        r = rng.uniform(0.010, 0.018)
        plant.tube(bezier(p, (p + q) / 2 + rng.normal(0, 0.08, 3), q, 6), np.linspace(r * 0.8, r, 6), spec['root_bark'], 2, rng.random(), last=0)


def knees(plant, rng, spec, crown, sk):
    """Bald cypress: cones of root wood that stand out of the water round the trunk."""
    for k in range(spec.get('knees', 14)):
        az = rng.uniform(0, 2 * math.pi)
        r = spec['trunk'] * 2.2 + rng.uniform(0.2, 3.2) * (0.4 + 0.6 * rng.random())
        h = rng.uniform(0.15, 0.95) * (1.1 - 0.12 * r)
        w = 0.07 + 0.12 * h
        p = np.array([r * math.cos(az), -1.6, r * math.sin(az)])
        q = p * np.array([1, 0, 1]) + UP * h + rng.normal(0, 0.05, 3)
        pts = bezier(p, (p + q) / 2, q, 7)
        plant.tube(pts, w * np.array([1.8, 1.55, 1.3, 1.05, 0.85, 0.62, 0.10]), spec['bark'], 0 if k % 3 == 0 else 1, 0.0, flutes=(3, 0.10),
                   last=2 if h > 0.6 else 1 if h > 0.3 else 0)


def spanish_moss(plant, rng, spec, crown, sk):
    """Grey beards that hang from the limbs."""
    low = [i for i, p in enumerate(sk.pos) if sk.limb[i] and p[1] > 0.32 * spec['height']]
    n = spec.get('moss', 60)
    for k in range(n):
        i = low[int(rng.integers(len(low)))]
        p = sk.pos[i] + np.array([rng.normal(0, 0.35), -rng.uniform(0.0, 0.3), rng.normal(0, 0.35)])
        s = rng.uniform(0.7, 1.7) * spec.get('moss_size', 1.0)
        az = rng.uniform(0, 2 * math.pi)
        front = np.array([math.cos(az), 0, math.sin(az)])
        o = unit(flat(p - crown.middle) + UP * 0.2)
        front = front if np.dot(front, o) > 0 else -front
        for lod in ((0, 1, 2) if k % 4 == 0 else (0, 1) if k % 2 == 0 else (0,)):
            f = {0: 1.0, 1: 1.3, 2: 1.75}[lod]
            plant.card(lod, p - UP * s * f * 0.5, -UP, front, s * f, 'moss', o, 0.9, rng.random(), rng.normal(0, 0.4))


# ------------------------------------------------------------------------------------------------ conifers

def conifer(rng, spec):
    """A straight stem with whorls of drooping boughs."""
    plant = Plant()
    H = spec['height'] * math.exp(rng.normal(0, 0.05))
    R = spec['radius']
    lean = rng.normal(0, 0.012, 2) * H
    n = 16
    t = np.linspace(0, 1, n)
    trunk = np.stack([lean[0] * t ** 2 + np.sin(t * 7) * 0.004 * H * rng.normal(), t * H * 0.985, lean[1] * t ** 2], axis=1)
    radius = spec['trunk'] * (1 - t) ** 0.85 * (1 + 0.45 * np.exp(-t * H / 0.9)) + 0.025
    plant.tube(np.concatenate([[trunk[0] - UP], trunk]), np.concatenate([[radius[0]], radius]), spec['bark'], 0, 0, (0, 0))
    base = spec['base'] * H
    crown = Crown(rng, base, H, R, spec['shape'], spec.get('bumps', 0.14))
    y, k = base, 0
    gap = spec['gap']
    while y < H * 0.985:
        h = (y - base) / (H - base)
        count = int(round(spec['whorl'] * (1 - 0.35 * h)))
        for i in range(count):
            az = k * 1.1 + 2 * math.pi * i / count + rng.normal(0, 0.25)
            if rng.random() < spec.get('gaps', 0.10) * (1.4 - h):
                continue
            L = max(0.35, crown.reach(h, az) * rng.choice([rng.uniform(0.45, 0.8), rng.uniform(0.8, 1.15)], p=[0.35, 0.65]))
            y1 = y + rng.uniform(-0.75, 0.75) * gap
            c = trunk[min(n - 1, int(y1 / H * (n - 1)))]
            a = np.array([c[0], y1, c[2]])
            d = np.array([math.cos(az), 0, math.sin(az)])
            droop = spec['droop'] * (1 - 0.75 * h) + rng.normal(0, 0.06)
            rise = spec.get('rise', 0.12) + 0.55 * h ** 2
            tip = a + d * L + UP * L * (rise - droop)
            mid = a + d * L * 0.55 + UP * L * (rise * 0.9 - droop * 0.15)
            pts = bezier(a, mid, tip, 6)
            ph = phase_of(k * 7 + i + 1)
            r0 = min(0.055, 0.006 + 0.010 * L)
            plant.tube(pts, np.linspace(r0, r0 * 0.25, 6), spec['bark'], 1, ph, (0, 0.7), last=1 if r0 > 0.03 else 0)
            boughs(plant, rng, spec, crown, pts, L, ph, i + k)
        y += gap * (1 - 0.45 * h) * rng.uniform(0.75, 1.25)
        k += 1
    # The leader.
    top = trunk[-1]
    for lod, s, m in ((1, 1.3, 3), (2, 1.9, 2)):
        for i in range(m):
            az = i * 2.2 + 0.4
            f = np.array([math.cos(az), 0, math.sin(az)])
            plant.card(lod, top + UP * s * 0.22, UP, f, s, spec['tiles'][0], unit(f + UP), 0.5, 0.3)
    return plant


def boughs(plant, rng, spec, crown, pts, L, ph, index):
    """Cards along one branch. One hangs in the plane of the branch, others lie on it, so it has body from every side."""
    lying, hanging = spec['tiles']
    a, b = pts[0], pts[-1]
    d = unit(b - a)
    side = unit(np.cross(d, UP))
    up = np.cross(side, d)
    out = unit(crown.out((a + b) / 2, 0.25) * 0.8 + UP * 0.25)
    stretch = spec.get('stretch', 1.12)

    def put(lod, tile, roll, size, at=0.56, drop=0.0):
        front = unit(up * math.cos(roll) + side * math.sin(roll))
        p = a + (b - a) * at + UP * (0.10 * L * math.sin(math.pi * at) - drop * size)
        axis = unit(d - UP * spec.get('hang', 0.1) + rng.normal(0, 0.05, 3))
        plant.card(lod, p, axis, front, size * rng.uniform(0.92, 1.08), tile, unit(out + front * 0.35), 0.45, ph, rng.normal(0, 0.55), 0.75)
    long = max(0.9, L * stretch)
    half = math.pi / 2
    if spec.get('hanging', True):
        put(1, hanging, half, long, drop=0.10)
        put(1, lying, (0.45, -0.5)[index % 2], long * 0.95)
        if L > 0.55 * spec['radius']:
            put(1, lying, (-0.7, 0.75)[index % 2], long * 0.72, 0.68)
        put(2, hanging if index % 3 else lying, half if index % 3 else 0.5, max(1.5, long * 1.22), 0.50, drop=0.06)
    else:
        for k, roll in enumerate((0.3, -0.9, 1.3)[:2 + (L > 0.6 * spec['radius'])]):
            put(1, lying, roll + rng.normal(0, 0.2), long * (1 - 0.15 * k), 0.55 + 0.12 * k)
        put(2, lying, (0.6, -0.6)[index % 2], long * 1.25)


# ------------------------------------------------------------------------------------------------ columns, curtains, hedges

def core(plant, crown, bark='dark', fill=0.55, foot=0.0):
    """A dark body inside dense foliage. It closes the view through and costs a handful of triangles."""
    h = np.linspace(0.02, 0.94, 8)
    pts = np.array([crown.offset + UP * (crown.base + x * (crown.top - crown.base)) for x in h])
    r = np.array([crown.radius * crown.shape(x) * fill for x in h])
    pts[0, 1] = max(foot, crown.base * 0.6)
    plant.tube(pts, np.maximum(r, 0.02), bark, 0, 0, (0, 0.05))


def shingled(rng, spec):
    """Dense columns and mounds: Italian cypress, clipped hedges, garden shrubs. Cards lie on the outline like tiles."""
    plant = Plant()
    H = spec['height'] * math.exp(rng.normal(0, 0.06))
    R = spec['radius'] * math.exp(rng.normal(0, 0.05))
    crown = Crown(rng, spec['base'] * H, H, R, spec['shape'], spec.get('bumps', 0.08))
    if spec.get('trunk'):
        plant.tube([(0, -0.6, 0), (0, 0, 0), (0, H * 0.3, 0), (0, H * 0.8, 0)], np.array([1.2, 1.1, 0.8, 0.2]) * spec['trunk'], spec['bark'], 0)
    if spec.get('core', 0.55):
        core(plant, crown, fill=spec.get('core', 0.55))
    up = spec.get('leaf_up', 0.8)
    for lod in (0, 1, 2):
        n = spec['cards'][lod]
        size = spec['card_size'][lod]
        tile = spec['tiles'][0 if lod == 0 else 1]
        for i in range(n):
            # Equal area: more cards where the outline is wide.
            for _ in range(40):
                h = rng.random()
                if rng.random() < crown.shape(h) + 0.1:
                    break
            az = i * 2.399963 + rng.normal(0, 0.2)
            stick = i % 4 == 3
            p = crown.point(h, az, 0.94 if not stick else 1.0)
            o = crown.out(p, 0.15 + 0.5 * h ** 4)
            if stick:
                axis = unit(o * (1 - 0.5 * up) + UP * up + rng.normal(0, 0.2, 3))
                front = turn(side_of(axis), axis, rng.uniform(0, 2 * math.pi))
                front = front if np.dot(front, o) > 0 else -front
            else:
                front = unit(o + rng.normal(0, 0.20, 3))
                axis = unit(UP * up + side_of(o) * rng.normal(0, 0.5) + o * 0.15)
            plant.card(lod, p, axis, front, size * math.exp(rng.normal(0, 0.12)), tile, o, spec.get('sway', 0.25) * (0.4 + h),
                       (az / 6.2832) % 1, rng.normal(0, 0.55))
    for extra in spec.get('extras', ()):
        extra(plant, rng, spec, crown, None)
    return plant


def willow(rng, spec):
    """A broad dome of arching limbs with curtains that reach for the ground."""
    plant = broadleaf(rng, spec)
    H, R = spec['height'], spec['radius']
    for lod, n, s in ((1, spec['curtains'], 2.6), (2, spec['curtains'] // 3, 4.4)):
        for i in range(n):
            az = i * 2.399963
            f = ((i + 0.5) / n) ** 0.5
            h = math.sqrt(max(0.0, 1 - f * f))
            bump = 1 + 0.10 * math.sin(3 * az + 1) + 0.07 * math.sin(7 * az)
            top = np.array([R * f * bump * math.cos(az), H * (0.44 + 0.55 * h * bump), R * f * bump * math.sin(az)])
            o = unit(np.array([f * math.cos(az), 0.25 + 0.9 * h, f * math.sin(az)]))
            away = unit(flat(o) + 1e-6)
            # The first length follows the dome, the others fall straight.
            axis = unit(away * (0.35 + 0.9 * h) - UP * (0.35 + 0.8 * f))
            p = top + axis * s * 0.42
            plant.card(lod, p, axis, o, s, 'willow', o, 0.5, (az * 0.5) % 1, rng.normal(0, 0.5))
            q = top + axis * s * 0.85
            # Every curtain has its own start, length and number of pieces, or the tree shows tiers like a roof.
            q = q - UP * rng.uniform(-0.25, 0.55) * s
            drop = q[1] - rng.uniform(0.06, 0.34) * H * (1.2 - f)
            rows = max(0, int(round(drop / (s * rng.uniform(0.62, 1.05))))) if f > 0.45 else 0
            for k in range(rows):
                c = q - UP * (k + 0.5) * drop / rows + away * 0.10 * k
                front = unit(away + rng.normal(0, 0.35, 3) * np.array([1, 0.2, 1]))
                plant.card(lod, c, unit(-UP + flat(rng.normal(0, 0.06, 3))), front, drop / rows * 1.2, 'willow', unit(away + UP * 0.2),
                           0.6 + 0.35 * k / max(1, rows), (az * 0.5) % 1, rng.normal(0, 0.5))
    return plant


# ------------------------------------------------------------------------------------------------ palms

def palm(rng, spec):
    """A single stem with a head of fronds. kind: 0 feather (coconut, royal), 1 fan (cabbage palm)."""
    plant = Plant()
    H = spec['height'] * math.exp(rng.normal(0, 0.10))
    lean = spec.get('lean', 0.1) * H * rng.uniform(0.4, 1.4)
    az = rng.uniform(0, 2 * math.pi)
    d = np.array([math.cos(az), 0, math.sin(az)])
    n = 14
    t = np.linspace(0, 1, n)
    sweep = spec.get('sweep', 1.7)
    pts = np.outer(lean * t * (sweep - (sweep - 1) * t), d) + np.outer(t * H, UP) + np.outer(np.sin(t * 3.1) * rng.normal(0, 0.012) * H, side_of(d))
    r = spec['trunk'] * (1 - spec.get('taper', 0.3) * t + spec.get('bulb', 0.6) * np.exp(-t * H / 0.35) + spec.get('belly', 0) * np.exp(-((t - 0.45) / 0.22) ** 2))
    plant.tube(np.concatenate([[pts[0] - UP * 0.8], pts]), np.concatenate([[r[0]], r]), spec['bark'], 0, 0, (0, 0))
    top = pts[-1]
    axis = unit(pts[-1] - pts[-2])
    if spec.get('shaft'):
        # Royal palm: the smooth green shaft of leaf bases.
        s = spec['shaft']
        q = np.array([top + axis * x for x in np.linspace(0, s, 6)])
        plant.tube(q, spec['trunk'] * np.array([0.80, 0.98, 0.95, 0.80, 0.55, 0.30]), 'shaft', 0)
        top = top + axis * s * 0.86
    count = spec['fronds']
    side = side_of(axis)
    for i in range(count):
        f = (i + 0.5) / count                    # 0 young and upright, 1 old and hanging
        a = i * 2.399963 + rng.normal(0, 0.12)
        el = math.radians(spec['open'][0] + (spec['open'][1] - spec['open'][0]) * f ** spec.get('open_power', 0.85) + rng.normal(0, 5))
        out = turn(side, axis, a)
        dd = unit(axis * math.cos(el) + out * math.sin(el))
        L = spec['length'] * (0.72 + 0.28 * math.sin(math.pi * min(1, 0.25 + 0.6 * f))) * rng.uniform(0.9, 1.08)
        plant.frond(top + dd * spec['trunk'] * 0.6 - axis * 0.25 * f, dd, L, spec['bend'] * (0.65 + 0.7 * f) * rng.uniform(0.85, 1.15), 0.55,
                    rng.random(), max(0.0, (f - 0.72) / 0.28) if rng.random() < spec.get('old', 0.4) else 0.0, spec.get('width', 1.0),
                    spec['kind'], rng.normal(0, 0.75 if spec['kind'] else 0.35))
    for i in range(spec.get('nuts', 0)):
        a = rng.uniform(0, 2 * math.pi)
        p = top + turn(side, axis, a) * rng.uniform(0.16, 0.30) - axis * rng.uniform(0.05, 0.40)
        plant.tube([p - UP * 0.11, p - UP * 0.07, p, p + UP * 0.07, p + UP * 0.10], [0.02, 0.085, 0.11, 0.08, 0.02], 'nut', 1, last=1)
    return plant


# ------------------------------------------------------------------------------------------------ low plants

def tufts(rng, spec):
    """Grass, reeds, sedge: upright cards that cross each other. All levels share the tile."""
    plant = Plant()
    W, H = spec['radius'], spec['height']
    aspect = spec['aspect']
    for lod in (0, 1, 2):
        n = spec['cards'][lod]
        for i in range(n):
            az = i * math.pi / n * 1.03 + rng.normal(0, 0.2)
            r = W * math.sqrt(rng.random()) * 0.75
            b = rng.uniform(0, 2 * math.pi)
            p = np.array([r * math.cos(b), 0, r * math.sin(b)]) if n > 2 else np.zeros(3)
            s = H * (rng.uniform(0.78, 1.12) if n > 2 else 1.02) * (1.0 if lod == 0 else 1.05 if lod == 1 else 1.12)
            front = np.array([math.cos(az), 0.0, math.sin(az)])
            axis = unit(UP + flat(p) / max(W, 1e-3) * spec.get('splay', 0.18) + rng.normal(0, 0.03, 3))
            plant.card(lod, p + UP * (s * 0.5 - spec.get('sink', 0.04) * H), axis, front, s, spec['tiles'][0],
                       unit(UP * 0.75 + front * 0.35 + flat(p) * 0.5), spec.get('sway', 0.7), (az / 3.1416) % 1, rng.normal(0, 0.5), 0.8)
    return plant


def pads(rng, spec):
    """Water lilies: cards that float."""
    plant = Plant()
    for lod in (0, 1, 2):
        n = spec['cards'][lod]
        for i in range(n):
            a, r = i * 2.39996, spec['radius'] * math.sqrt((i + 0.3) / n) * 0.85
            t = rng.uniform(0, 2 * math.pi)
            plant.card(lod, (r * math.cos(a), 0.022 + 0.004 * i, r * math.sin(a)), (math.cos(t), 0.0, math.sin(t)), UP, spec['card_size'][lod],
                       'lily', UP, 0.0, rng.random(), rng.normal(0, 0.4), 1.0)
    return plant


# ------------------------------------------------------------------------------------------------ light inside the crown

def along(density, d):
    """For every cell the sum of the density on the ray that leaves it in direction d, by doubling the ray length."""
    total = density
    for k in range(int(math.ceil(math.log2(max(density.shape) * 1.75)))):
        s = np.round(d * 2 ** k).astype(int)
        far = np.zeros_like(total)
        here = tuple(slice(max(0, -n), min(m, m - n)) for n, m in zip(s, total.shape))
        there = tuple(slice(max(0, n), min(m, m + n)) for n, m in zip(s, total.shape))
        if all(h.stop > h.start for h in here):
            far[here] = total[there]
        total = total + far
    return total


def openness(plant, lai, size_of, foot=0.0):
    """How much of the sky every card and stem sees, as a constant and a direction (first order harmonics).

    The leaves of the best level are poured into a density grid that is scaled to a natural leaf area index. Rays
    are marched through the grid in 48 directions. A leaf at the surface facing the sun gets about 1, one in the
    middle of a dense crown about .05, whatever level it belongs to."""
    level = 0 if plant.cards[0] else 1
    src = plant.cards[level]
    pts, area = [], []
    g = np.linspace(-0.4, 0.4, 5)
    for c in src:
        w, h = size_of(c)
        s = np.cross(c['axis'], c['front'])
        for u in g:
            for v in g:
                pts.append(c['p'] + s * u * w + c['axis'] * v * h)
        area += [w * h / 25] * 25
    for f in plant.fronds:
        for x in np.linspace(0.15, 1, 8):
            drop = f['droop'] * x * x * f['length'] * 0.5
            pts.append(f['p'] + f['d'] * f['length'] * x * (1 - 0.15 * x) - UP * drop)
            area.append(f['length'] * 1.2 / 8)
    if not pts:                     # bare wood, which brings its own light
        return
    pts, area = np.array(pts), np.array(area)
    lo, hi = pts.min(0) - 0.3, pts.max(0) + 0.3
    cell = max(0.12, float((hi - lo).max()) / 44)
    dims = np.ceil((hi - lo) / cell).astype(int) + 1
    grid = np.zeros(dims)
    idx = ((pts - lo) / cell).astype(int)
    np.add.at(grid, tuple(idx.T), area)
    shade = float(len(np.unique(idx[:, 0] * 10000 + idx[:, 2]))) * cell ** 2      # ground area under the crown
    grid *= lai * shade / grid.sum() / cell ** 3
    k = 48
    y = 1 - 2 * (np.arange(k) + 0.5) / k
    a = 2.399963 * np.arange(k)
    dirs = np.stack([np.sqrt(1 - y * y) * np.cos(a), y, np.sqrt(1 - y * y) * np.sin(a)], axis=1)
    columns = [along(grid * cell * 0.5, d) for d in dirs]

    def see(q):
        v = np.ones((len(q), k))
        for j, d in enumerate(dirs):
            i = np.floor((q + d * cell * 0.8 - lo) / cell).astype(int)
            ok = np.all((i >= 0) & (i < dims), axis=1)
            i = i[ok]
            v[ok, j] = np.exp(-columns[j][i[:, 0], i[:, 1], i[:, 2]])
        return np.concatenate([v.mean(1)[:, None], 3 * (v[..., None] * dirs[None]).mean(1)], axis=1)
    where = np.array([x['p'] + x['out'] * 0.12 * size_of(x)[1] for x in src]) if src else np.zeros((0, 3))
    light = see(where) if src else np.zeros((0, 4))
    for x, v in zip(src, light):
        x['open'] = v
    # A card of a coarser level stands for the leaves one can see in its place, not for a leaf at its centre.
    for lod in range(level + 1, 3):
        for x in plant.cards[lod]:
            d = np.linalg.norm(np.array([y['p'] for y in src]) - (x['p'] + x['out'] * 0.2 * size_of(x)[1]), axis=1) / (0.55 * max(size_of(x)))
            w = np.exp(-2 * d * d) * (0.05 + np.clip(light[:, 0], 0, 1) ** 2)
            x['open'] = (light * w[:, None]).sum(0) / max(1e-9, w.sum()) if w.sum() > 1e-6 else light[int(np.argmin(d))]
    for t in (t for t in plant.tubes if 'open' not in t):
        t['open'] = see(t['pts'] + UP * 0.02)
    for f, v in zip(plant.fronds, see(np.array([f['p'] + f['d'] * f['length'] * 0.55 for f in plant.fronds])) if plant.fronds else ()):
        f['open'] = v
