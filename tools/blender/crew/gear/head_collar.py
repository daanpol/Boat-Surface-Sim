"""Head and neck restraint: a carbon yoke on the shoulders, a high back behind the helmet and two tethers."""
import numpy as np

import hz
from head_shell import Skin, both, boxed, finish, polar, ribbon, sheet, soften, stud, unit

# Middle line of the starboard leg from its tip on the chest over the shoulder to the back of the neck.
LEG = [(.066, .140, 1.330), (.071, .128, 1.375), (.077, .100, 1.425), (.082, .058, 1.470), (.083, .012, 1.500), (.074, -.034, 1.512), (.046, -.066, 1.506), (0, -.080, 1.500)]
GAP, THICK = .0135, .0055        # room for the suit under the collar, thickness of the carbon
# The back: height, distance behind the middle, half width.
BACK = [(1.492, -.079, .080), (1.512, -.091, .066), (1.540, -.105, .054), (1.575, -.1165, .050), (1.612, -.1225, .052), (1.640, -.1235, .053), (1.652, -.1230, .046)]
POST = np.array([.1175, -.030, 1.607])       # head of the tether post of the helmets


def materials():
    m = hz.materials.pbr
    return dict(carbon=m('carbon_collar', '#17181a', 0, .3), pad=m('foam_collar', '#222327', 0, .95), clip=m('plastic_clip', '#d8621c', 0, .4),
                tether=m('fabric_webbing_tether', '#c4551a', 0, .85), screw=m('alloy_screw', '#c3c6ca', 1, .28), ring=m('alloy_clip', '#b4b8bd', 1, .3))


def leg_rows(skin, steps=14, lanes=4):
    """Grid over one shoulder: rows across the leg, columns along it, a constant gap above the skin and free of its ripples."""
    path = np.array(hz.shape2d.resample(hz.shape2d.catmull_rom(LEG, 8), steps))
    along = unit(np.gradient(path, axis=0))
    n = np.array([skin.near(p)[1] for p in path])
    for _ in range(4):
        n[1:-1] = n[:-2] + 2 * n[1:-1] + n[2:]
        n[0], n[-1] = n[0] + n[1], n[-1] * [0, 1, 1]
        n = unit(n)
    b = unit(np.cross(along, n))
    width = np.interp(np.linspace(0, 1, steps), [0, .06, .2, .6, .85, 1], [.018, .023, .026, .027, .028, .026])
    rows = []
    for a in np.linspace(-1, 1, lanes):
        row = path + (a * width)[:, None] * b
        lift = np.array([(p - skin.near(p)[0]) @ m for p, m in zip(row, n)])
        rows.append(row + (GAP - lift)[:, None] * n)
    rows = np.array(rows)
    for _ in range(3):
        rows[:, 1:-1] = (rows[:, :-2] + 2 * rows[:, 1:-1] + rows[:, 2:]) / 4
        rows[1:-1] = (rows[:-2] + 2 * rows[1:-1] + rows[2:]) / 4
    return rows


def slab(name, rows, m, thick=THICK):
    """A carbon shell with a padded underside and bevelled rim from a grid of points."""
    o = sheet(name, rows, m['carbon'], m['pad'], closed=False, face='keep')
    if (np.array(o.data.polygons[len(o.data.polygons) // 2].normal) @ [0, -.5, 1]) < 0:
        hz.mesh.flip(o)
    mod = hz.hardsurface.solidify(o, thick, offset=1.0)
    mod.material_offset = 1
    hz.hardsurface.bevel(o, .0014, segments=1, angle=50)
    hz.hardsurface.weighted_normal(o)
    return boxed(o)


def back_panel(m):
    """High back plate, bent round the helmet, flaring into the shoulders."""
    z, y, w = np.array(BACK).T
    x = np.linspace(-1, 1, 7)
    rows = [np.stack([x * w[i], y[i] + 2.6 * (x * w[i]) ** 2, np.full(7, z[i])], -1) for i in range(len(z))]
    return slab('collar_back', rows, m)


def fittings(m):
    """Brackets on the back plate and the band that runs through them to both tethers."""
    path = [np.array([x, -.1290 + 2.6 * x * x, 1.592]) for x in np.linspace(-.062, .062, 7)]
    ups = [unit([5.2 * p[0], -1, 0]) for p in path]
    out = [ribbon('collar_band', path, ups, [(-.0095, 0), (-.0095, .0018), (.0095, .0018), (.0095, 0)], m['pad'], closed_profile=True, cap=True, sharp=range(4))]
    p = np.array([.033, -.1262, 1.592])
    up = unit([.17, -1, 0])
    bracket = ribbon('collar_bracket', [p - [0, 0, .021], p - [0, 0, .014], p + [0, 0, .014], p + [0, 0, .021]], [up] * 4,
                     [(-.0055, 0), (-.0045, .0062), (.0045, .0062), (.0055, 0)], m['clip'], cap=False, scales=[(.6, .5), (1, 1), (1, 1), (.6, .5)])
    out += both(bracket)
    for dz in (-.0165, .0165):
        out += both(stud('bracket_screw', p + [0, -.0042, dz], up, [(-.001, .0036), (.0014, .0036), (.0020, 0)], m['screw'], 6))
    return out


def tethers(m):
    """Webbing from the band on the back plate to the clips on the helmet posts. Its ends follow chest and head."""
    start, end = np.array([.060, -.1205, 1.592]), POST + [.0030, -.004, 0]
    path = np.array(hz.shape2d.catmull_rom([tuple(start), tuple(.55 * start + .45 * end + [.020, -.012, -.002]), tuple(end)], 3))
    ups = unit(np.linspace(0, 1, len(path))[:, None] * [1, -.25, -.1] + (1 - np.linspace(0, 1, len(path)))[:, None] * [.6, -1, 0])
    band = ribbon('tether', path, ups, [(-.0085, 0), (-.0085, .0020), (.0085, .0020), (.0085, 0)], m['tether'], closed_profile=True, cap=True, sharp=range(4))
    clip = stud('tether_clip', POST - [.004, 0, 0], unit([.86, -.42, -.28]), [(-.001, .0125), (.0045, .0125), (.0060, .0106), (.0060, 0)], m['ring'], 9)
    o = finish('hans_tethers', [*both(band), *both(clip)], bone='', detail=1.0)
    x = np.abs(np.array([v.co.x for v in o.data.vertices]))
    share = np.clip((x - .062) / (.098 - .062), 0, 1)
    head, chest = o.vertex_groups.new(name='head'), o.vertex_groups.new(name='chest')
    for i, w in enumerate(share):
        head.add([i], float(w), 'REPLACE')
        chest.add([i], float(1 - w), 'REPLACE')
    return o


def hans(fig, detail='near'):
    """Collar in two objects (behind the neck and the two legs) and the tethers. At most 1,600 triangles."""
    m, skin = materials(), Skin(fig)
    rows = leg_rows(skin)
    split = 7                                     # column on top of the shoulder where the leg passes into the rear part
    legs = both(slab('collar_leg', rows[:, :split + 1], m))
    rear = np.concatenate([rows[:, split:], rows[:, -2:split - 1:-1] * [-1, 1, 1]], 1)
    return [finish('hans_rear', [slab('collar_rear', rear, m), back_panel(m), *fittings(m)], bone='chest', layer=1, detail=1.1),
            finish('hans_legs', legs, bone='chest', layer=0, detail=1.1), tethers(m)]
