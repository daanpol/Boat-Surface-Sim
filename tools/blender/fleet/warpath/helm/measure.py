"""Cameras and points of the Apache cockpit from its photos. Plain Python with scipy, no Blender:

    python tools/blender/fleet/warpath/helm/measure.py        writes cameras.json and points beside this file

The plan photos 141 and 149 keep the cameras of the exterior builder (../cameras.json), so both of us work in one frame:
run this again when that file changes. 147 and twelve hand-held photos are solved together with all points. Hull axes.
"""
import json
import math
import sys
from pathlib import Path

import numpy as np
from scipy.optimize import least_squares
from scipy.sparse import lil_matrix
from scipy.spatial.transform import Rotation

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
from marks import CROPS, PLAN, SOFT, pixels  # noqa: E402

B = np.array([[1., 0, 0], [0, 0, -1], [0, 1, 0]])                # hull -> Blender
W, H = 2048, 1365


def outer():
    for p in (HERE.parent / 'cameras.json', Path('C:/Claude Scratch/BoatSim/wt/boat-warpath/tools/blender/fleet/warpath/cameras.json')):
        if p.exists():
            return json.loads(p.read_text(encoding='utf8'))
    raise SystemExit('no cameras.json of the exterior')


def to_params(c):
    """kf.view camera -> rotation (rows right, down, forward in hull axes), eye, log f, principal point."""
    R = np.array(c['R']) @ B
    return np.stack([R[0], -R[1], -R[2]]), B.T @ np.array(c['eye']), math.log(c['f'] * W), np.array(c['c']) * W


def project(R, eye, logf, c, X):
    d = (X - eye) @ R.T if R.ndim == 2 else np.einsum('nij,nj->ni', R, X - eye)
    return d[:, :2] / d[:, 2:] * np.exp(np.reshape(logf, (-1, 1))) + c


def solve(known, seen, ideas):
    """Camera from known points: many starts, reprojection."""
    X, uv = np.array([known[n] for n in seen]), np.array([seen[n] for n in seen])
    best = None
    for eye in ideas:
        f = X.mean(0) - eye
        f /= np.linalg.norm(f)
        r = np.cross(f, (0, 1, 0)) if abs(f[1]) < .97 else np.cross(f, (1, 0, 0))
        r /= np.linalg.norm(r)
        R = np.stack([r, np.cross(f, r), f])
        for lf in (1800, 3200):
            p0 = np.r_[Rotation.from_matrix(R).as_rotvec(), eye, math.log(lf)]
            fun = lambda p: (project(Rotation.from_rotvec(p[:3]).as_matrix(), p[3:6], p[6], np.array([W, H]) / 2, X) - uv).ravel()
            try:
                s = least_squares(fun, p0, loss='soft_l1', f_scale=20, max_nfev=200)
            except ValueError:
                continue
            front = ((X - s.x[3:6]) @ Rotation.from_rotvec(s.x[:3]).as_matrix().T)[:, 2].min() > 0
            if front and (best is None or s.cost < best[0]):
                best = (s.cost, s.x)
    e = np.linalg.norm((project(Rotation.from_rotvec(best[1][:3]).as_matrix(), best[1][3:6], best[1][6], np.array([W, H]) / 2, X) - uv), axis=1)
    return best[1], e


def main():
    ext = outer()
    fixed = {k: to_params(ext[k]) for k in PLAN}
    marks = {k: pixels(k) for k in CROPS}
    names = sorted({n for m in marks.values() for n in m})
    # first guess: plan position from 141 / 149 / 147 at a height of 1.60, then heights follow in the bundle
    guess = {}
    for k in PLAN[::-1]:
        R, eye, lf, c = fixed[k]
        for n, uv in marks[k].items():
            d = np.r_[(np.array(uv) - c) / math.exp(lf), 1] @ R
            guess[n] = eye + d * (1.60 - eye[1]) / d[1]
    P = ext['points']
    anchors = {'lockP': [-P['lock_f'][0], *P['lock_f'][1:]], 'lockS': P['lock_f'], 'bar_iP': [-P['bar_i'][0], *P['bar_i'][1:]], 'bar_iS': P['bar_i']}
    guess.update({n: np.array(v, float) for n, v in anchors.items()})
    shown = {n: uv for n, uv in marks['apache-147'].items() if n in guess}
    cam = {}
    cam['apache-147'], e = solve(guess, shown, [np.array([0, 5.5, 2.2])])
    print('147 start', e.mean().round(1))
    R, eye, lf = Rotation.from_rotvec(cam['apache-147'][:3]).as_matrix(), cam['apache-147'][3:6], cam['apache-147'][6]
    for n, uv in marks['apache-147'].items():
        if n not in guess:
            y = 1.68 if n[0] in 'gtfr' and n[:2] not in ('gs', 'g2') or n.startswith('fp') or n in ('g2',) else 1.78 if n[:2] in ('cs', 'fs') else 1.60
            d = np.r_[(np.array(uv) - np.array([W, H]) / 2) / math.exp(lf), 1] @ R
            guess[n] = eye + d * (y - eye[1]) / d[1]
    ideas = [np.array([x, y, z]) for x in (-1.4, -.5, .5, 1.4) for y in (2.1, 2.7) for z in (.6, 2.2, 3.6)]
    for k in marks:
        if k in fixed or k in cam:
            continue
        shown = {n: uv for n, uv in marks[k].items() if n in guess and (n[:2] in ('pp', 'cp', 'tp', 'bs', 'gs', 'cs', 'fs', 'fp') or n == 'grommet')}
        cam[k], e = solve(guess, shown, ideas)
        print(k, 'start', len(shown), 'marks', e.mean().round(1), 'px, eye', cam[k][3:6].round(2), 'f', round(math.exp(cam[k][6])))
    # points without a guess: nearest point of their rays
    for n in names:
        if n in guess:
            continue
        A, b = np.zeros((3, 3)), np.zeros(3)
        for k, m in marks.items():
            if n in m and k in cam:
                R = Rotation.from_rotvec(cam[k][:3]).as_matrix()
                d = np.r_[(np.array(m[n]) - np.array([W, H]) / 2) / math.exp(cam[k][6]), 1] @ R
                d /= np.linalg.norm(d)
                M = np.eye(3) - np.outer(d, d)
                A, b = A + M, b + M @ cam[k][3:6]
        guess[n] = np.linalg.solve(A + 1e-6 * np.eye(3), b)
    free = list(cam)
    ci = {k: i for i, k in enumerate(free)}
    pi = {n: i for i, n in enumerate(names)}
    rows = [(k, n, *uv) for k, m in marks.items() for n, uv in m.items()]
    nc = 7 * len(free)
    x0 = np.r_[np.concatenate([cam[k] for k in free]), np.concatenate([guess[n] for n in names])]
    who = np.array([ci.get(k, -1) for k, *_ in rows])
    pt = np.array([pi[n] for _, n, *_ in rows])
    uv = np.array([r[2:] for r in rows], float)
    weight = np.array([(1.6 if k in fixed else 1.) / SOFT.get(n, 1) for k, n, *_ in rows])
    fk = [np.array([fixed[k][j] if k in fixed else fixed[PLAN[0]][j] for k, *_ in rows]) for j in range(4)]
    a_i = np.array([pi[n] for n in anchors])
    a_x = np.array([anchors[n] for n in anchors], float)

    def fun(x):
        C, X = x[:nc].reshape(-1, 7), x[nc:].reshape(-1, 3)
        R, eye, lf, c = (f.copy() for f in fk)
        m = who >= 0
        R[m], eye[m], lf[m], c[m] = Rotation.from_rotvec(C[who[m], :3]).as_matrix(), C[who[m], 3:6], C[who[m], 6], np.array([W, H]) / 2
        r = (project(R, eye, lf, c, X[pt]) - uv) * weight[:, None]
        return np.r_[r.ravel(), ((X[a_i] - a_x) / .003).ravel(), (C[ci['apache-147'], 6] - fixed[PLAN[0]][2]) / .002]     # 147: the same drone lens
    J = lil_matrix((2 * len(rows) + 3 * len(a_i) + 1, len(x0)), dtype=int)
    J[-1, 7 * ci['apache-147'] + 6] = 1
    for i in range(len(rows)):
        if who[i] >= 0:
            J[2 * i:2 * i + 2, 7 * who[i]:7 * who[i] + 7] = 1
        J[2 * i:2 * i + 2, nc + 3 * pt[i]:nc + 3 * pt[i] + 3] = 1
    for j, i in enumerate(a_i):
        J[2 * len(rows) + 3 * j:2 * len(rows) + 3 * j + 3, nc + 3 * i:nc + 3 * i + 3] = 1
    x = x0
    for scale in (30, 8, 0, 8, 3):
        if not scale:                                            # cameras that started wrong: again, from the points of the others
            X = {n: x[nc + 3 * i:nc + 3 * i + 3] for n, i in pi.items()}
            e = np.linalg.norm(fun(x)[:2 * len(rows)].reshape(-1, 2) / weight[:, None], axis=1)
            for k in free:
                if np.median(e[[i for i, r in enumerate(rows) if r[0] == k]]) > 3 or not 1500 < math.exp(x[7 * ci[k] + 6]) < 9000:
                    x[7 * ci[k]:7 * ci[k] + 7], f = solve(X, {n: q for n, q in marks[k].items() if sum(n in m for m in marks.values()) > 2}, ideas + [np.array([2.2, y, z]) for y in (2.2, 3.) for z in (1., 3., 4.)])
                    print('again', k, f.mean().round(1))
            continue
        s = least_squares(fun, x, jac_sparsity=J, loss='soft_l1', f_scale=scale, x_scale='jac', max_nfev=300)
        x = s.x
    e = np.linalg.norm(fun(x)[:2 * len(rows)].reshape(-1, 2) / weight[:, None], axis=1)
    X = {n: x[nc + 3 * i:nc + 3 * i + 3] for n, i in pi.items()}
    print(f'{len(rows)} marks, median {np.median(e):.1f} px, 90 % below {np.percentile(e, 90):.1f}')
    out = {'note': 'Written by measure.py from marks.py. R: right, up, back in Blender axes. eye: Blender metres. f, c: photo widths.'}
    for k in marks:
        m = [i for i, r in enumerate(rows) if r[0] == k]
        worst = sorted(m, key=lambda i: -e[i])[:4]
        c = x[7 * ci[k]:7 * ci[k] + 7] if k in ci else None
        print(k, len(m), f'median {np.median(e[m]):.1f}', 'worst', ', '.join(f'{rows[i][1]} {e[i]:.0f}' for i in worst), '' if c is None else f'eye {c[3:6].round(2)} f {math.exp(c[6]):.0f}')
        if c is None:
            out[k] = ext[k]
        else:
            R = Rotation.from_rotvec(c[:3]).as_matrix()
            out[k] = {'R': (np.stack([R[0], -R[1], -R[2]]) @ B.T).round(7).tolist(), 'eye': (B @ c[3:6]).round(5).tolist(), 'f': round(math.exp(c[6]) / W, 6), 'c': [.5, round(H / W / 2, 6)], 'size': [W, H]}
    out['points'] = {n: X[n].round(4).tolist() for n in names}
    text = ',\n'.join(f' {json.dumps(k)}: {json.dumps(v)}' for k, v in out.items())
    (HERE / 'cameras.json').write_text('{\n' + text + '\n}\n', encoding='utf8', newline='\n')
    for n in names:
        print(f'{n:8}', X[n].round(3), sum(n in m for m in marks.values()))


if __name__ == '__main__':
    main()
