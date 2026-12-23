"""What lies between shell and head, the same way in every helmet: padding, cheek pads, neck roll, straps, posts."""
import numpy as np

from head_shell import ribbon, sheet, stud, unit

GAZE = np.array([0, .19, 1.664])       # a point ahead of the eyes: padding bulges towards it


def quarters(n):
    """Four places to cut a ring for the unwrap."""
    return 0, n // 4, n // 2, n - n // 4


def port_lining(net, skin, s, start, end, last, material, goals=None, puff=.006, wall=-.026):
    """Padding from the moulding of the eye port to the face.

    start   inner row of the moulding, one point per column
    end     where the inner wall of the chin guard meets the neck band, one point per column
    last    columns up to this one run to the skin, those below it down the inner wall of the chin guard
    goals   [(column, x, y, z), ...] points on the starboard side near the skin to run to; without it the nearest skin
    """
    u = np.minimum(s, 1 - s)
    goal = start
    if goals is not None:
        g = np.array(goals)
        goal = np.stack([np.interp(u, g[:, 0], g[:, k]) for k in (1, 2, 3)], -1)
        goal[s > .5, 0] *= -1
    touch = [skin.near(p) for p in goal]
    q, n = (np.array(v) for v in zip(*touch))
    rows = [start]
    for part, lift in ((.45, puff), (.85, .8 * puff), (1.0, None)):
        p = start + part * (q - start)
        to_face = q - .002 * n if lift is None else p + lift * unit(GAZE - p)
        down = end if lift is None else net.form.at(net.at(.12 + .74 * part, s), wall)
        rows.append(np.where((u <= last)[:, None], to_face, down))
    return sheet('port_lining', rows, material, face='keep', cuts=quarters(len(s)))


def rim_lining(skin, rim, start, hang, puff, material):
    """Padding all round an open helmet, from the inner row `start` (across, up) of its edge trim to the skin.
    hang    metres the padding stands out of the opening, one per point of the rim
    puff    metres it bulges, one per point"""
    first = rim.at(*start)
    lip = rim.at(start[0] - np.asarray(hang), start[1] - .002)
    goal = [skin.near(p - .012 * n) for p, n in zip(first, rim.n)]
    q, n = (np.array(v) for v in zip(*goal))
    out = -unit(rim.b + .3 * rim.n)
    middle = lip + .55 * (q - lip) - np.asarray(puff)[:, None] * -out
    return sheet('rim_lining', [first, lip, middle, q - .002 * n - .004 * out], material, face='keep', cuts=quarters(len(first)))


def neck_roll(skin, edge, start, below, last, material):
    """Cheek pads and neck roll from cheek to cheek round the nape.

    edge    the neck edge of the shell
    start   (across, up) of the inner row of the neck band
    below   [(column, metres)] how far the padding hangs out under the edge
    last    column where it ends at the cheeks
    """
    s = edge.s
    u = np.minimum(s, 1 - s)
    out = np.interp(u, *np.array(below, float).T)
    rows = [edge.at(*start), edge.at(-out, start[1] - .0005), edge.at(-out - .0015, start[1] - .012)]
    q = np.array([skin.near(p + [0, 0, .004])[0] for p in rows[-1] - .022 * edge.n])
    rows += [rows[-1] + .6 * (q - rows[-1]) + [0, 0, .004], q + [0, 0, .010]]
    keep = np.flatnonzero(u <= last)
    order = np.concatenate([keep[keep > len(s) // 2], keep[keep <= len(s) // 2]])       # from port cheek round the nape
    return sheet('neck_roll', [r[order] for r in rows], material, closed=False, face='flip')


def chin_strap(material, half, width=.022):
    """Webbing under the chin. half: [(point, outward direction), ...] on starboard, from the shell to the middle."""
    path, ups = (np.array([h[k] for h in half], float) for k in (0, 1))
    path, ups = (np.concatenate([v, v[::-1] * [-1, 1, 1]]) for v in (path, ups))
    w = width / 2
    return ribbon('chin_strap', path, unit(ups), [(-w, 0), (-w, .0018), (w, .0018), (w, 0)], material, closed_profile=True, sharp=range(4))


def tether_post(form, direction, material, sides=8):
    """Post for the tether of a head restraint: foot, neck and mushroom head."""
    profile = [(-.002, .0115), (.0022, .0115), (.0032, .0052), (.0095, .0052), (.0102, .0088), (.0132, .0080), (.0138, 0)]
    return stud('tether_post', form.at(direction), form.normal(direction), profile, material, sides)
