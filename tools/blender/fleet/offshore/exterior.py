"""Builds assets/fleet/offshore.glb: everything of the Cigarette 42X outside the cockpit opening.

    nice -n ... node tools/blender/run.mjs tools/blender/fleet/offshore/exterior.py -- [--draft] [--shots a,b] [--export]

shape.py holds the lines, art.py the artwork, stern.py platform and transom. This file makes the skin from them: hull
with steps, deck with its exact opening, engine hatch with air slots, vents and pad, hardware, occlusion, proxy, export.
"""
import sys

import numpy as np

import hz
import kf
from kf import fair, skin
from kf.core import Mesh, unit
from kf.fittings import Fittings
from kf.skin import both
from kf.soft import hardware as W
from kf.soft.base import detail_of

sys.path.insert(0, str(hz.paths.TOOLS / 'fleet' / 'offshore'))
import art  # noqa: E402
import shape as S  # noqa: E402
import stern  # noqa: E402
from finish import BLACK, BOTTOM, PADDED, PIPING, PLATE, SEAL, SILVER, SKIN, STEEL, VINYL, WHITE, full, half_of, wall  # noqa: E402


# ---- helpers --------------------------------------------------------------------------------------

def stations(a, b, step, *extra):
    """Mesh stations from a to b, closer near the bow where the shape turns, with the given ones in place."""
    z = [a]
    while z[-1] < b:
        z.append(z[-1] + step * np.clip(.35 + (z[-1] - S.BOW) / 1.6, .35, 1))
    z = np.array([q for q in z if q < b - step * .3] + [b])
    inside = [e for e in extra if a < e < b]
    for e in inside:
        z = z[np.abs(z - e) > step * .28]
    return np.unique(np.r_[a, z, inside, b])


def with_lines(us, *extra):
    """Mesh lines with some exact values among them, for the borders of painted fields."""
    us = np.asarray(us, float)
    for e in extra:
        us = us[np.abs(us - e) > .02]
    return np.unique(np.r_[us, extra])


def within(u0, u1, z0, z1):
    """Picks faces inside a field in surface coordinates."""
    return lambda uz: (uz[:, 0] > u0) & (uz[:, 0] < u1) & (uz[:, 1] > z0) & (uz[:, 1] < z1)


def outside(*fields):
    return lambda uz: ~np.any([within(*f)(uz) for f in fields], axis=0)


def loop(half, radius, step=.05):
    """Plan curve from its corners, rounded and with points close enough for the mesh."""
    return fair.densify(fair.rounded(np.asarray(half, float), radius, closed=False, steps=5), step)


def half_hole(curve_uz, beyond):
    """A hole that crosses the centreline: the starboard outline closed behind u = beyond."""
    c = np.asarray(curve_uz, float)
    return np.vstack([c, (beyond, c[-1, 1]), (beyond, c[0, 1])])


# ---- hull -----------------------------------------------------------------------------------------

LENGTHS = [S.BOW, *S.STEPS, S.STERN]
SCRIPT, OVAL = (.545, .985, -.66, 3.60), (.335, .825, 4.52, 5.61)      # lettering fields on the topside: u, z


def _lengths(step):
    """Stations of the three lengths of the hull, one behind each step."""
    near = [s + d for s in S.STEPS for d in (.05, .13, .22, .32, .44)]
    for a, b in zip(LENGTHS[:-1], LENGTHS[1:]):
        z = stations(a, b, step, *near, 5.3, *SCRIPT[2:], *OVAL[2:])
        z[0], z[-1] = a + 1e-6 * (a != S.BOW), b - 1e-6 * (b != S.STERN)
        yield z


def topside(step):
    """The painted side, with the inlets of the steps cut out. Returns the parts by chart name."""
    H, end = S.raked(S.SIDE), S.SIDE.at[-1]
    us = with_lines(np.linspace(0, end, 9), *SCRIPT[:2], *OVAL[:2])
    zs = np.unique(np.concatenate(list(_lengths(step))))
    zs = zs[np.r_[True, np.diff(zs) > 1e-4]]
    holes = []
    for s in S.STEPS:
        z = s + np.array([0, 0, .03, .08, .14, .2, .27, .34, .42, .5, .7, .9, 1.1, 1.3, 1.49])
        line = S.inlet_uz(z)
        line[0, 0] = -.05
        holes.append(np.vstack([line, (-.05, z[-1])]))
    flat = skin.Girth(S.SIDE, 0, end, S.BOW, S.STERN, zero=end)
    girth = lambda uz: flat(np.stack([uz[:, 0], H(uz[:, 0], uz[:, 1])[:, 2]], 1))       # metres under the rail are negative
    sh = skin.sheet(H, us, zs, holes=holes)
    return {'side': sh.part('', SKIN, girth, outside(SCRIPT, OVAL)), 'script': sh.part('', SKIN, girth, within(*SCRIPT)),
            'oval': sh.part('', SKIN, girth, within(*OVAL))}


def bottom(step):
    """Running surface in three lengths, one behind each step, with the faces of the steps."""
    H, parts = S.raked(S.BOTTOM), []
    us = S.BOTTOM.lines([.3, .1, .3, .1, .3, .2], bend=1)
    for z in _lengths(step * 1.15):
        parts.append(skin.sheet(H, us, z).part('', BOTTOM))
    for s in S.STEPS:
        front, back = H(us, np.full(len(us), s - 1e-6)), H(us, np.full(len(us), s + 1e-6))
        parts.append(skin.strip([front, back], np.tile([0., 0, 1], (2, len(us), 1)), False, BOTTOM))
    return Mesh.join(parts)


def rail():
    """Stainless strip over the joint, all along the side."""
    z = np.r_[S.BOW + .006, S.BOW + .03, np.linspace(S.BOW + .07, -5.6, 9), np.linspace(-5.4, S.STERN + .008, 62)]
    q = S.rail(np.minimum(z, S.STERN))
    path = np.stack([q[:, 0], q[:, 1] + .003, z], 1)
    k = np.clip((z - S.BOW) / .3, .35, 1)
    p = np.vstack([[(-.004, .0125)], skin.arc((-.001, .0045), .0085, 70, 0, 3), skin.arc((-.001, -.0045), .0085, 0, -70, 3), [(-.004, -.0125)]])
    return skin.sweep(path, p[::-1] * [-1, 1], scale=k, material=STEEL)


# ---- deck -----------------------------------------------------------------------------------------

OPEN_EDGE = loop(S.OPENING, [0, 0, 0, .05, .06, .3, .5, .5, .5, .5, .2, .04, .04, 0, 0])
HATCH_EDGE = loop([(0, S.HATCH_FRONT - .003), (S.SEAM_X, S.HATCH_FRONT - .003), (S.SEAM_X, S.HINGE + .003), (0, S.HINGE + .003)], [0, .035, .035, 0])
LID = loop([(0, -.470), (.352, -.470), (.352, -1.262), (0, -1.262)], [0, .045, .045, 0])      # cabin hatch in the foredeck
SPEAR = (-6.06, 1.155)                  # the field with stripes, script and emblem, from z to z
SPEAR_WIDE = .575
SCOOPS = ((1.548, 2.440), (1.330, 5.957))       # recesses above the cleats in the side of the deck: foot y, z


def on_side(y, z):
    """Surface coordinates of a point on the white side of the deck, below the crease, at a height."""
    D = S.DECK
    return np.stack([fair.locate(D, np.array([float(y)]), 1, np.array([float(z)]), 0, D.u_of('edge')), [float(z)]], 1)


def scoop(y, z, long=.215, tall=.135, deep=.034):
    """A moulded finger recess above a cleat: (outline in surface coordinates, Mesh of the hollow)."""
    D, uz = S.DECK, on_side(y, z)
    A, B = np.meshgrid(np.linspace(-1, 1, 9), np.linspace(0, 1, 7))
    half = .30 + .70 * np.sqrt(1 - B ** 2)
    Z = z + A * half * long / 2
    U = uz[0, 0] + B * tall * skin._tangent_step(D, uz, np.array([[0, 1., 0]]))[0, 0]
    P = D(U.ravel(), Z.ravel())
    n = fair.normal(D, U.ravel(), Z.ravel())
    dip = deep * (1 - B.ravel()) ** .7 * np.sqrt(np.clip(1 - A.ravel() ** 2, 0, 1))
    Q = (P - n * dip[:, None]).reshape(7, 9, 3)
    N = unit(np.cross(np.gradient(Q, axis=1), np.gradient(Q, axis=0))).reshape(-1, 3)
    N = np.where(((N * n).sum(1) < 0)[:, None], -N, N)
    faces = [(i * 9 + j, i * 9 + j + 1, i * 9 + j + 10, i * 9 + j + 9) for i in range(6) for j in range(8)]
    hollow = Mesh(Q.reshape(-1, 3), N, faces, materials=[WHITE]).oriented()
    foot = wall(P[:9], Q[0], [0, 9., 0], WHITE)
    G = np.stack([U, Z], -1)
    outline = np.vstack([G[:, 0], G[-1, 1:], G[::-1, -1][1:], G[0, ::-1][1:-1]])
    return outline, Mesh.join([hollow, foot])


def deck(step):
    """Painted deck inside the crease, plain white side of the deck outside it, gaps and rolled edges."""
    D = S.DECK
    centre, border = D.u_of('centre'), D.u_of('edge') + D.half[3]       # painted behind the rounding of the crease
    us = with_lines(D.lines([.2, .1, .13, .19] + [.2] * (len(D.runs) - 4), bend=2, u1=centre), border)
    c = S.CREASE
    zs = stations(S.BOW, S.STERN, step, c - .035, c - .012, c + .012, c + .035, 1.08, 1.115, 1.145, 1.18, 5.63, 5.665, 5.695, 5.73, 6.065, 6.095, 6.125, 6.155)
    hollow = [scoop(*q) for q in SCOOPS]
    holes = [half_hole(S.deck_uz(q), centre + .3) for q in (OPEN_EDGE, HATCH_EDGE)] + [q for q, _ in hollow]
    lid = skin.Gap(half_hole(S.deck_uz(LID), centre + .3), 'lid', .005, .002, .014)
    girth = skin.Girth(D, 0, centre, S.BOW, S.STERN, zero=centre)
    metres = lambda uz: girth(uz) * [-1, 1]             # metres from the centreline outwards
    z = np.linspace(*SPEAR, 90)
    side = S.deck_uz(np.stack([np.minimum(SPEAR_WIDE, .82 * S.edge(z)[0]), z], 1))
    field = np.vstack([side, (centre + .3, z[-1]), (centre + .3, z[0])])
    sh = skin.sheet(D, us, zs, holes=holes, gaps=[lid], splits={'spear': field})
    parts = {'deck': sh.part('', SKIN, metres, lambda uz: uz[:, 0] > border), 'spear': Mesh.join([sh.part(n, SKIN, metres) for n in ('spear', 'lid')])}
    plain = Mesh.join([sh.part('', WHITE, metres, lambda uz: uz[:, 0] < border), *(m for _, m in hollow)])
    edges = [skin.rim(D, S.deck_uz(q), skin.roll(.006, .05, 2), side=-1, closed=False, material=SKIN) for q in (OPEN_EDGE, HATCH_EDGE)]
    walls = skin.gap_walls(D, lid, SKIN, SEAL).pick(lambda P: P[:, 0] > 1e-4)
    # The end of the deck: rolled over and down to the joint.
    u = us[us <= centre + 1e-9]
    P = D(u, np.full(len(u), S.STERN))
    r = np.clip(P[:, 1] - S.transom_top(P[:, 0]) - .002, .001, .014)[:, None]
    rows, normals = [], []
    for a in np.radians([0, 30, 60, 90]):
        n = np.array([0, np.cos(a), np.sin(a)])
        rows.append(P - [0, 1, 0] * r + n * r)
        normals.append(np.tile(n, (len(u), 1)))
    low = np.stack([P[:, 0], S.transom_top(P[:, 0]) - .004, rows[-1][:, 2]], 1)
    end = skin.strip([*rows, low], [*normals, normals[-1]], False, SKIN)
    return parts, plain, [*edges, walls, end]


def seam_floor():
    """Dark strips under the seams round the engine hatch, so no daylight comes through."""
    x, a, b = S.SEAM_X, S.HATCH_FRONT, S.HINGE
    z = np.linspace(a - .02, b + .02, 14)
    y = S.deck(x, z) - .045
    up = lambda n: np.tile([0., 1, 0], (2, n, 1))
    parts = [skin.strip([np.stack([0 * z + x + .03, y, z], 1), np.stack([0 * z + x - .05, y, z], 1)], up(14), False, SEAL)]
    for q in (a, b):
        xx = np.linspace(0, x + .02, 6)
        yy = S.deck(xx, q) - .045
        parts.append(skin.strip([np.stack([xx, yy, 0 * xx + q - .03], 1), np.stack([xx, yy, 0 * xx + q + .03], 1)], up(6), False, SEAL))
    return Mesh.join(parts)


# ---- engine hatch ---------------------------------------------------------------------------------

def hatch(step):
    """The lid over the engines. Returns painted parts, painted edges, everything else."""
    H = S.HATCH
    names = [k.name for k in H.knots]
    centre, rim_u, border = H.u_of('centre'), H.u_of('rim'), H.u_of('rim') + H.half[names.index('rim')]
    us = with_lines(H.lines([.1, .05, .03, .05, .035] + [.15] * (len(H.runs) - 5), bend=1, u1=centre), border)
    z0, z1 = S.HATCH_FRONT, S.HINGE
    zs = stations(z0, z1, step, 3.945, 3.97, 4.0, 4.05, 4.1, 4.16, S.WELL, 4.235, 4.27, 5.53, 5.58, 5.63, 5.68, 5.73, 5.78, 5.84, 5.88, 5.90, 5.92)
    # The well in front of the vents is open to the front, the stepped panel in the aft slope is open at the hinge.
    front = np.array([(rim_u, z) for z in np.linspace(z0 - .05, S.WELL, 14)] + [(centre + .3, S.WELL), (centre + .3, z0 - .05)])
    rec = fair.densify(fair.rounded(S.RECESS, [0, .035, 0], closed=False, steps=4), .05)
    girth = skin.Girth(H, 0, centre, z0, z1, zero=centre)
    metres = lambda uz: girth(uz) * [-1, 1]
    sh = skin.sheet(H, us, zs, holes=[front, half_hole(S.hatch_uz(rec), centre + .3)])
    slot = lambda uz: (uz[:, 0] > H.u_of('slot_low') + .008) & (uz[:, 0] < H.u_of('slot_high') - .004)
    side = [sh.part('', SILVER, metres, lambda uz: (uz[:, 0] < border) & ~slot(uz)), sh.part('', BLACK, metres, slot)]
    # Nose of the cheeks and their inner walls.
    u = us[us <= rim_u + 1e-9]
    side.append(skin.rim(H, np.stack([u, np.full(len(u), z0)], 1), skin.roll(.014, .11, 3), side=1, closed=False, material=SILVER))
    z = np.linspace(z0 + .002, S.WELL + .02, 12)
    P = H(np.full(12, rim_u), z)
    side.append(wall(P, np.stack([P[:, 0], S.well(P[:, 0], z)[:, 1] - .01, z], 1), [0, 1.7, 4.1], SILVER))
    # Edge at the hinge.
    u = us[us > border - 1e-9]
    aft = skin.rim(H, np.stack([u, np.full(len(u), z1)], 1), skin.roll(.003, .03, 1), side=1, closed=False, material=SKIN)
    # Stepped panel: floor and the wall round it.
    deep = lambda x, z: S.hatch_top(x, z) - np.array([0, S.RECESS_DEEP, 0])
    floor = skin.sheet(deep, np.linspace(-.52, .52, 9), np.r_[5.94, 6.0, 6.08, 6.17, z1], keep=full(rec), flip=True, centre=False)
    step_ = wall(S.hatch_top(rec[:, 0], rec[:, 1]), deep(rec[:, 0], rec[:, 1]), [0, 1.5, 6.4], SKIN)
    parts = {'hatch': sh.part('', SKIN, metres, lambda uz: uz[:, 0] > border), 'panel': half_of(floor.part('', SKIN))}
    return parts, [aft.pick(lambda Q: Q[:, 0] > S.RECESS[-1, 0]), step_], Mesh.join(side)


def vents():
    """Four mesh windows in a white frame under the front edge of the hatch, the headrest roll and the painted lip.
    Returns (frame and floor, mesh for the livery, lip for the livery, roll over both sides)."""
    x = S.rim_line(S.WELL) - .004
    a, b = np.array([0, S.plateau(S.WELL) + .006, S.WELL - .002]), np.array([0, 1.742, S.WELL - .070])
    tall = np.linalg.norm(b - a)
    d = (b - a) / tall
    n = np.array([0, d[2], -d[1]]) * (1 if -d[1] < 0 else -1)            # towards the seats
    face = lambda depth: (lambda u, v: a + np.asarray(u)[..., None] * np.array([1., 0, 0]) + np.asarray(v)[..., None] * d + n * depth)
    kw = dict(flip=bool(np.cross([1., 0, 0], d) @ n < 0), centre=False)
    box = lambda x0, x1, v0, v1: fair.densify(fair.rounded([(x0, v0), (x1, v0), (x1, v1), (x0, v1)], .008, steps=2), .08, closed=True)
    windows = [(.022, .340, .026, .118), (.375, .545, .026, .098)]
    frame = fair.densify(fair.rounded([(-.02, .010), (.575, .010), (.590, .112), (.372, .112), (.358, .132), (-.02, .132)],
                                      [0, .012, .012, .008, .008, 0], steps=2), .06, closed=True)
    F = face(.004)
    starboard = lambda m: m.pick(lambda P: P[:, 0] > 0)
    out = [starboard(skin.sheet(face(0), np.r_[0, np.linspace(.1, x, 5)], np.linspace(-.006, tall, 3), **kw).part('', SILVER)),
           starboard(skin.sheet(F, np.r_[-.03, 0, np.linspace(.03, .60, 9)], np.linspace(0, .14, 5), keep=frame, holes=[box(*w) for w in windows], **kw).part('', WHITE)),
           starboard(skin.rim(F, frame, skin.roll(.0015, .005, 1), side=-1, material=WHITE, flip=kw['flip']))]
    mesh = []
    for w in windows:
        out.append(skin.rim(F, box(*w), skin.roll(.001, .007, 1), side=1, material=WHITE, flip=kw['flip']))
        g = skin.sheet(face(-.002), [w[0] - .002, w[1] + .002], [w[2] - .002, w[3] + .002], **kw).part('', PLATE)
        g.uv0 = np.stack([g.P[:, 0], (g.P - a) @ d], 1)
        mesh.append(g)
    f = Fittings()
    for u, v in ((.012, .020), (.200, .018), (.360, .018), (.565, .020), (.578, .102), (.385, .104), (.200, .125), (.340, .125)):
        f.at(W.screw.shell(.007, detail='far'), F(np.array([u]), np.array([v]))[0], n)
    out.append(f.mesh())
    out.append(skin.sheet(S.well, np.linspace(0, .67, 5), np.r_[3.962, 4.03, 4.10, b[2] + .01], flip=True).part('', SILVER))
    # Headrest roll with its red piping.
    outline = fair.densify(fair.rounded(full([(0, 3.972), (.632, 3.972), (.600, 4.128), (0, 4.128)]), [0, .03, .03, 0, .03, .03], steps=3), .08, closed=True)
    pad = skin.pad(S.well, np.linspace(-.66, .66, 13), np.linspace(3.96, 4.14, 5), outline, (), .046, .022, VINYL, flip=True, bends=3, depth=.05)
    front = np.linspace(-.612, .612, 25)
    piping = skin.tube(S.well(front, 0 * front + 3.968) + [0, .026, 0], .0042, 6, material=PIPING)
    # The lip in front of it is a half round that carries the stripes across.
    xs = np.unique(np.r_[np.linspace(0, .668, 7), art.CROSS])
    lip = np.stack([xs, S.well(xs, 0 * xs)[:, 1] + .006, 0 * xs + 3.943], 1)
    bar = skin.sweep(lip, np.vstack([(-.019, -.03), skin.arc((0, 0), .019, 180, 0, 8), (.019, -.05)]), material=SKIN)
    bar.uv0 = np.stack([bar.P[:, 0], np.full(len(bar.P), 4.262)], 1)
    return Mesh.join(out), Mesh.join(mesh), bar, Mesh.join([pad, piping])


EMBLEM = (4.765, 5.295, .552)           # field of the emblem on the pad: z, z, half breadth


def sun_pad():
    """The padded cover on the hatch. Its emblem lies in a field of its own."""
    outline = fair.densify(fair.rounded(full(S.PAD), [0, .035, .045, .06, .045, .035], steps=4), .07, closed=True)
    lift, r = .016, .008
    T = skin.lifted(S.hatch_top, lift, True)
    border = skin.offset(S.hatch_top, outline, -r, True)
    xs = np.unique(np.r_[np.linspace(-.4, .4, 5), -.60, .60, -EMBLEM[2], EMBLEM[2]])
    zs = np.unique(np.r_[4.28, 4.45, 4.60, EMBLEM[0], 4.9, 5.05, 5.2, EMBLEM[1], 5.45, 5.6, 5.78, 5.89])
    sh = skin.sheet(T, xs, zs, keep=border, flip=True, centre=False)
    field = lambda q: (np.abs(q[:, 0]) < EMBLEM[2]) & (q[:, 1] > EMBLEM[0]) & (q[:, 1] < EMBLEM[1])
    side = skin.rim(T, border, skin.roll(r, lift + .002, 3), side=-1, flip=True, material=VINYL)
    groove = skin.rim(S.hatch_top, outline, [(-.003, .0006), (.004, .0006)], side=-1, flip=True, material=SEAL)
    return half_of(sh.part('', PADDED, None, field)), Mesh.join([sh.part('', VINYL, None, lambda q: ~field(q)), side, groove])


# ---- hardware -------------------------------------------------------------------------------------

HOOKS = (1.095, 1.962, 2.867, 3.795, 4.710, 5.656)


def stern_lamp():
    """Black oval lamp body on the corner of the deck."""
    s, d = W.Shell(), detail_of('mid')
    ring = W.stadium(.125, .066, d)
    W.plate(s, ring, .012, 'gloss_black', .004, 'mid')
    W.plate(s, ring * .72, .006, 'smoke', .002, 'mid', z=.012)
    return s


def hardware():
    """Cleats, fillers, hinges, hooks and outlets. Starboard; places from the calibrated photos."""
    D, d = S.DECK, 'mid'
    f = Fittings(D, lambda x, z: S.deck_uz([(x, z)]))
    side = Fittings(D, on_side)
    for x, z, turn in ((.361, -5.345, .42), (1.066, -1.572, .05)):              # pop-up cleats along the rail
        f.put(W.cleat_flush.shell(length=.150, width=.030, detail=d), x, z, forward=(-turn, 0, -1))
    for y, z in SCOOPS:                                                         # and in the side under their recesses
        side.put(W.cleat_flush.shell(length=.150, width=.028, detail=d), y - .022, z)
    side.put(W.filler.shell(.092, detail=d), 1.648, 1.500)                      # fuel
    side.put(W.vent_round.shell(.088, detail=d), 1.300, 6.185)
    f.put(stern_lamp(), 1.052, 6.185)
    for z in HOOKS:                                                             # hooks for the cover, on the groove
        side.put(W.snap_stud.shell(.013, detail='far'), float(S.groove(z)[1]) + .012, z)
    for z in (5.955, 6.028, 6.101):                                             # bilge outlets in the black
        u = fair.locate(S.SIDE, np.array([1.096 - .09 * (z - 5.955)]), 1, np.array([z]), 0, S.SIDE.at[-1])
        side.at(W.socket_round.shell(.044, 'steel', detail=d), S.SIDE(u, np.array([z]))[0], fair.normal(S.SIDE, u, np.array([z]))[0])
    aft = Fittings(S.hatch_top, lambda x, z: (x, z), flip=True)
    aft.put(W.hinge_flush.shell((.060, .046), .010, detail=d), .604, 6.288, lift=.002)
    for x, y in ((.62, 1.310), (1.075, 1.295)):
        aft.at(W.snap_stud.shell(.018, detail='far'), (x, y, S.STERN + .0145), (0, 0, 1), (0, 1, 0))
    return Mesh.join([f.mesh(), side.mesh(), aft.mesh()])


def centre_ware():
    """Fittings on the centreline and the one lamp that stands on port only."""
    f, d = Fittings(S.DECK, lambda x, z: S.deck_uz([(abs(x), z)])), 'mid'
    f.put(W.latch_round.shell(.060, detail=d), 0, .080)                         # cap on the spear in front of the screen
    f.put(W.fairlead.shell(.105, detail=d), 0, -6.045, forward=(1, 0, 0))
    P, n = f.spot(.866, -3.200)
    f.at(W.puck.shell(.062, .036, 'steel', detail=d), P * [-1, 1, 1], n * [-1, 1, 1])
    f.at(W.latch_round.shell(.066, detail=d), (0, 1.322, S.STERN + .0145), (0, 0, 1), (0, 1, 0))        # eye in the painted end of the deck
    for x in (-.085, .085):
        f.at(W.snap_stud.shell(.016, detail='far'), (x, 1.300, S.STERN + .0145), (0, 0, 1), (0, 1, 0))
    z = -5.72                                                                   # towing eye in the stem
    n = unit(np.array([0, -1., (S.keel_y(z + .01) - S.keel_y(z - .01)) / .02]))
    f.at(W.u_bolt.shell(.062, .010, .042, detail=d), np.array([0, S.keel_y(z) + .004, z]) + n * .002, n, (0, 1, -.5))
    return f.mesh()


# ---- everything -----------------------------------------------------------------------------------

def geometry(step=.13):
    """All meshes before paint: {chart: (starboard half, density, cuts, across)}, painted edges, hull rest, deck rest."""
    side = topside(step)
    top, plain, edges = deck(step)
    lid, lid_edges, lid_side = hatch(step)
    frame, screen, bar, roll = vents()
    logo, pad = sun_pad()
    plate, plate_logo, brackets = stern.platform()
    fields = {'side': (side['side'], 1., (.35,), False), 'script': (side['script'], 1.7, (1.45,), False), 'oval': (side['oval'], 3., (), False),
              'deck': (top['deck'], .8, (0.,), False), 'spear': (top['spear'], 1.6, (-2.4,), True), 'hatch': (lid['hatch'], 1.2, (), False),
              'panel': (lid['panel'], 1.6, (), True), 'logo': (logo, 2.6, (), True), 'vents': (screen, 5., (), False), 'plate': (plate_logo, 2., (), True)}
    wet = Mesh.join([both(bottom(step), stern.transom(), rail())])
    ware = Mesh.join([both(plain, seam_floor(), lid_side, frame, hardware(), stern.underwater(), brackets), roll, pad, plate, centre_ware()])
    return fields, [('deck', e) for e in edges] + [('hatch', e) for e in (*lid_edges, bar)], wet, ware


def unpainted():
    """Meshes without livery for a quick look."""
    fields, edges, wet, ware = geometry()
    painted = Mesh.join([m for m, *_ in fields.values()] + [e for _, e in edges])
    painted.uv1 = None
    return {'painted': both(painted), 'wet': wet, 'ware': ware}
