"""Round instruments: turned bezel, recessed printed face, separate needle, domed lens, and dome compasses.

    gauge(node, 'livorsi', 'rpm', .098, at(...), side='P', hi=8000)
    gauge(node, 'vdo_riva', 'rpm', .100, surf.at(u, v))        the cone sinks into the dash: cut hole('vdo_riva', .100)
    compass(node, 'constellation', at(...))

d is the largest diameter in metres. `at` puts the middle of the back on the panel, w out to the driver.
A gauge adds bezel, face and lens to `node` and hangs a node gauge_<signal>[_P|_S] with the child `needle` under it.
Scales come from SCALES and can be changed by keyword: lo hi (in the unit of the signal), major (step between
numerals), minor (ticks per step), start sweep (degrees, clockwise from straight up), show (value -> numeral),
title (lines), red (from, to), marks ((value, fraction), ...) for uneven scales.
"""
import math

import numpy as np

from . import draw
from .geo import Geo, arc, at, chunk, circle, detail, grid_faces, lathe, move, near, outline, rot, segs, sheet, tube, unit
from .node import Node

MM = .001


def _k(v):
    return f'{v / 1000:g}'


# Signals with their usual scale. `family_signal` entries win.
SCALES = {
    'rpm': dict(lo=0, hi=6000, major=1000, minor=10, start=-135, sweep=270, show=_k, title=['RPM x 1000'], unit='rpm'),
    'speed_mph': dict(lo=0, hi=120, major=20, minor=10, start=-135, sweep=270, title=['MPH'], unit='mph'),
    'speed_kn': dict(lo=0, hi=80, major=10, minor=5, start=-135, sweep=270, title=['KNOTS'], unit='kn'),
    'oil': dict(lo=0, hi=80, major=20, minor=5, start=-105, sweep=210, title=['OIL', 'PRESS PSI'], unit='psi'),
    'oil_temp': dict(lo=140, hi=340, major=40, minor=5, start=-105, sweep=210, title=['OIL', 'TEMP'], unit='F'),
    'water': dict(lo=100, hi=260, major=40, minor=5, start=-105, sweep=210, title=['WATER', 'TEMP'], unit='F'),
    'fuel': dict(lo=0, hi=1, major=.5, minor=2, start=-105, sweep=210, title=['FUEL', 'LEVEL'], unit='', show=lambda v: {0: 'E', .5: '1/2', 1: 'F'}.get(v, '')),
    'fuel_press': dict(lo=0, hi=15, major=3, minor=3, start=-135, sweep=270, title=['FUEL', 'PRESS'], unit='psi'),
    'volts': dict(lo=8, hi=16, major=2, minor=4, start=-105, sweep=210, title=['VOLTS'], unit='V'),
    'trim': dict(lo=-6, hi=14, major=5, minor=2, start=-105, sweep=210, title=['TRIM'], unit='deg', show=lambda v: {-6: 'DN', 14: 'UP'}.get(v, '')),
    'boost': dict(lo=-30, hi=30, major=10, minor=5, start=-135, sweep=270, title=['VACUUM', 'BOOST'], unit='psi', show=lambda v: f'{abs(v):g}'),
    'hours': dict(lo=0, hi=9999, start=0, sweep=0, major=0, minor=0, title=['HOURS'], unit='h'),
    'gaffrig_oil_temp': dict(lo=140, hi=320, major=0, minor=0, start=-80, sweep=160, ticks=(140, 160, 180, 210, 250, 280, 320), marks=((140, 0), (210, .33), (250, .67), (320, 1)), title=['OIL', 'TEMP'], unit='F', thin=1),
    'gaffrig_water': dict(lo=100, hi=240, major=0, minor=0, start=-80, sweep=160, ticks=(100, 130, 160, 180, 210, 240), marks=((100, 0), (160, .4), (190, .62), (240, 1)), title=['WATER', 'TEMP'], unit='F', thin=1),
    'gaffrig_volts': dict(lo=8, hi=16, major=2, minor=2, start=-80, sweep=160, title=['VOLTS'], unit='V', thin=1),
    'gaffrig_oil': dict(lo=0, hi=100, major=25, minor=5, start=-135, sweep=270, title=['OIL', 'PRESS'], unit='psi'),
    'gaffrig_pitot_speed_mph': dict(lo=20, hi=100, major=10, minor=5, start=172, sweep=236, show=lambda v: f'{v / 10:g}', title=[], unit='mph',
                                    marks=((20, 0), (30, .045), (40, .105), (50, .2), (60, .34), (70, .47), (80, .62), (90, .79), (100, 1))),
    'livorsi_rpm': dict(lo=0, hi=8000, major=1000, minor=5, start=-138, sweep=270, show=_k, title=['RPM', 'x 1000'], unit='rpm'),
    'vdo_riva_rpm': dict(lo=0, hi=4500, major=500, minor=5, start=-98, sweep=226, show=lambda v: f'{v / 100:g}', title=['RPM x 100'], unit='rpm'),
    'vdo_riva_speed_kn': dict(lo=0, hi=45, major=5, minor=5, start=-98, sweep=226, title=['KNOTS'], unit='kn'),
    'vdo_riva_oil': dict(lo=0, hi=10, major=2, minor=4, start=-60, sweep=120, title=['OLIO', 'kg/cm2'], unit='bar'),
    'vdo_riva_water': dict(lo=40, hi=120, major=40, minor=4, start=-60, sweep=120, title=['ACQUA', '°C'], unit='C'),
    'vdo_riva_fuel': dict(lo=0, hi=1, major=.5, minor=4, start=-60, sweep=120, title=['BENZINA'], unit='', show=lambda v: {0: '0', .5: '1/2', 1: '1/1'}.get(v, '')),
    'vdo_riva_volts': dict(lo=8, hi=16, major=4, minor=4, start=-60, sweep=120, title=['VOLT'], unit='V'),
    'searay_rpm': dict(lo=0, hi=7000, major=1000, minor=10, start=-142, sweep=258, show=_k, title=['RPM', 'x 1000'], unit='rpm'),
}

# Bezel shapes in shares of the radius and in mm: face radius, height of the face, height of the lens rim, bulge
FAMILY = {
    'gaffrig': dict(face=.735, w=1.2, lens=8.5, bulge=2.2), 'gaffrig_pitot': dict(face=.80, w=1.5, lens=9., bulge=1.5),
    'livorsi': dict(face=.755, w=2., lens=11.5, bulge=2.5), 'vdo_riva': dict(face=.70, w=-15., lens=-9., bulge=.8, hole=.945),
    'searay': dict(face=.80, w=1., lens=9., bulge=5.), 'race': dict(face=.86, w=1., lens=7., bulge=2.),
    'classic': dict(face=.88, w=1., lens=6., bulge=2.5),
}


def hole(family, d):
    """Outline of the panel cut-out that a sunk instrument needs, else None."""
    k = FAMILY[family].get('hole')
    return circle(d / 2 * k, 40) if k else None


def _seg(d):
    return int(np.clip(16 + d * 330, 28, 52))


def _bezel(family, d):
    """Turned parts. Profiles are walked up the outside and then inwards."""
    R, n = d / 2, _seg(d)
    f = FAMILY[family]
    r, w, z = f['face'] * R, f['w'] * MM, f['lens'] * MM
    g = Geo()
    if family == 'gaffrig':
        g.add(lathe([(R, 0), (R, 3.4 * MM, 1.6 * MM), (.955 * R, 5.2 * MM, 1.5 * MM), (.90 * R, 4.4 * MM)], 'alloy_anodised_red', n))
        g.add(lathe([(.925 * R, 3 * MM), (.925 * R, 8.2 * MM, 2.4 * MM), (.865 * R, 8.2 * MM, 1.8 * MM), (.862 * R, 6.6 * MM, .4 * MM), (.852 * R, 6.6 * MM, .4 * MM),
                     (.852 * R, 11.2 * MM, 2.6 * MM), (.765 * R, 11.2 * MM, 2. * MM), (r, z - .4 * MM)], 'rubber', n, pseg=4))
        g.add(lathe([(r, z), (r - .0004, w)], 'plastic_grey_wall', n))
    elif family == 'gaffrig_pitot':
        k = 24                                                   # knurled rim
        t = np.linspace(0, 2 * math.pi, segs(k * 6) + 1)
        dip = np.clip(np.cos(t * k) * 3 - 1.4, 0, 1)
        P = np.stack([np.stack([rr * np.cos(t), rr * np.sin(t), 0 * t + h], 1) for rr, h in
                      ((R * (1 - .045 * dip), 0 * t), (R * (1 - .045 * dip), 0 * t + 8.5 * MM), (R * (.985 - .035 * dip), 0 * t + 10.3 * MM), (.955 * R + 0 * t, 0 * t + 11 * MM))])
        N = np.stack([np.stack([np.cos(t) * a, np.sin(t) * a, 0 * t + b], 1) for a, b in ((1, 0), (.96, .28), (.6, .8), (.05, 1))])
        g.add(chunk('plastic_satin_black', P, N, np.zeros((P.shape[0] * P.shape[1], 2)), grid_faces(4, len(t))))
        g.add(lathe([(.955 * R, 11 * MM), (.86 * R, 11 * MM, 2 * MM), (r, z)], 'plastic_satin_black', n))
        g.add(lathe([(r, z), (r - .0004, w)], 'plastic_grey_wall', n))
    elif family == 'livorsi':
        g.add(lathe([(R, 0), (R, 4 * MM, 1.4 * MM), (.86 * R, 5.6 * MM)], 'alloy_anodised_red', n))
        g.add(lathe([(.885 * R, 4 * MM), (.885 * R, 9 * MM, 1.2 * MM), (.915 * R, 11 * MM, 1.4 * MM), (.915 * R, 15.2 * MM, 2.6 * MM), (.80 * R, 15.2 * MM, 2.6 * MM), (r, z)], 'chrome', n, pseg=5))
        g.add(lathe([(r, z), (r - .0006, w)], 'plastic_black', n))
    elif family == 'vdo_riva':
        g.add(lathe([(R, 0), (R, 2.6 * MM, 1.5 * MM), (.957 * R, 2.6 * MM, .9 * MM), (.952 * R, 1.4 * MM)], 'chrome', n, pseg=4))
        g.add(lathe([(.956 * R, 1.8 * MM), (.93 * R, .8 * MM, 1. * MM), (r + 1.2 * MM, z + .8 * MM, 1.2 * MM), (r, z)], 'plastic_satin_black', n))
        g.add(lathe([(r, z), (r - .0003, w)], 'plastic_satin_black', n))
    elif family == 'searay':
        g.add(lathe([(R, 0), (R, 4 * MM, 1.8 * MM), (.955 * R, 5.4 * MM, .9 * MM), (.94 * R, 9.5 * MM, 1.8 * MM), (.885 * R, 11.2 * MM, 1.6 * MM), (.845 * R, z)], 'chrome', n, pseg=4))
        g.add(lathe([(.845 * R, z), (r, w + 1.5 * MM), (r, w)], 'plastic_satin_black', n))
    elif family == 'race':
        g.add(lathe([(R, 0), (R, 4.5 * MM, 1.4 * MM), (.955 * R, 6.6 * MM, 1.2 * MM), (.91 * R, 6.6 * MM, .9 * MM), (.90 * R, z - 1.5 * MM)], 'alloy_polished', n))
        g.add(lathe([(.905 * R, z - 1.2 * MM), (r, w + .4 * MM), (r, w)], 'plastic_satin_black', n))
    else:
        g.add(lathe([(R, 0), (R, 4 * MM, 1.8 * MM), (.95 * R, 7.4 * MM, 2.2 * MM), (r + .0008, z)], 'chrome', n, pseg=4))
        g.add(lathe([(r + .0008, z), (r, w)], 'plastic_satin_black', n))
    return g, r, w, z, f['bulge'] * MM


def lens(r, w, bulge, mat='glass_dial', seg=36):
    """Watch glass of radius r with its rim at w."""
    if not near():
        return Geo()
    q = (r * r + bulge * bulge) / (2 * bulge)
    a = math.degrees(math.asin(min(1, r / q)))
    p = [(q * math.sin(math.radians(x)), w + q * math.cos(math.radians(x)) - q + bulge) for x in np.linspace(a, 0, 5)]
    return lathe(p, mat, min(seg, _seg(2 * r)), smooth=60)


# ---- faces -----------------------------------------------------------------------------------------------------

def _angle(s, v):
    m = s.get('marks')
    f = np.interp(v, [q[0] for q in m], [q[1] for q in m]) if m else (v - s['lo']) / (s['hi'] - s['lo'])
    return s['start'] + s['sweep'] * f


def _scale(c, s, R, ink, r1, long, short, num, size, font, wide=(.55, .32), mid=None, sx=1., red='#d8261c'):
    """Ticks and numerals. Lengths in shares of the face radius R (mm)."""
    show = s.get('show') or (lambda v: f'{v:g}')
    if s.get('red'):
        c.band(0, 0, (r1 - short) * R, r1 * R, _angle(s, s['red'][0]), _angle(s, s['red'][1]), red)
    if s.get('ticks'):
        for v in s['ticks']:
            c.tick(_angle(s, v), (r1 - long) * R, r1 * R, wide[0], ink)
        values = [q[0] for q in s['marks']]
    else:
        n = int(round((s['hi'] - s['lo']) / s['major'])) if s['major'] else 0
        for i in range(n * s['minor'] + 1 if n else 0):
            v = s['lo'] + s['major'] * i / s['minor']
            big, half = i % s['minor'] == 0, s['minor'] % 2 == 0 and i % s['minor'] == s['minor'] // 2
            length = long if big else (mid or (long + short) / 2) if half else short
            c.tick(_angle(s, v), (r1 - length) * R, r1 * R, wide[0] if big else wide[1], ink)
        values = [s['lo'] + s['major'] * i for i in range(n + 1)] if n else []
        if s.get('marks') and s['major'] == 0:
            values = [q[0] for q in s['marks']]
    for v in values:
        t = str(show(v))
        # the first and last numeral stand beside the needle's stop, not under it
        aside = (9 if v == values[0] else -5 if v == values[-1] else 0) if abs(s['sweep']) > 200 else 0
        a = math.radians(_angle(s, v) + aside)
        k = num - (.03 * (len(t) - 1) * abs(math.sin(a)))
        c.text(t, k * R * math.sin(a), k * R * math.cos(a), size, ink, font, sx=sx)


def _weave(x, y):
    """Printed carbon ground of the Livorsi faces."""
    u, v = (x + y) / 1.7, (x - y) / 1.7
    k = .012 + .010 * ((np.floor(u) + np.floor(v)) % 2) * (np.abs(np.sin(math.pi * u)) * .6 + .4)
    return np.stack([k, k * 1.02, k * 1.12], -1)


def _g_logo(c, x, y, h, ink):
    """Maker's line of the red race dials: a large letter and a small line."""
    c.text('G', x, y, h * 1.45, ink, 'heavy', align='l', skew=.12)
    c.text('AFFRIG', x + h * 1.62, y + h * .1, h * .78, ink, 'heavy', align='l', skew=.12)
    c.text('PERFORMANCE', x + h * 1.62, y - h * .58, h * .26, ink, 'narrowb', align='l', track=.15)


def _oval(c, x, y, w, h, ink, line=.35):
    t = np.linspace(0, 2 * math.pi, 48, endpoint=False)
    e = np.stack([np.cos(t), np.sin(t)], 1)
    c.shape([e * (w / 2, h / 2) + (x, y), (e * (w / 2 - line, h / 2 - line) + (x, y))[::-1]], ink)


def _face(family, s, R):
    """Draw a dial of radius R mm."""
    c = draw.Canvas(2 * R + 1, 2 * R + 1, ppm=draw.PPM if R > 20 else 8)
    big = R > 32
    ink = '#eef0ee'
    if family in ('gaffrig', 'gaffrig_pitot'):
        c.fill('#0b0b0d')
        if family == 'gaffrig_pitot':
            c.ring(0, 0, .965 * R, .975 * R, ink)
            _scale(c, s, R, ink, .965, .13, .075, .70, 8.2, 'bold', (.9, .5))
            c.text('MPH X10', .30 * R, .06 * R, 2.7, ink, 'narrowb')
            _g_logo(c, .10 * R, -.12 * R, 3.9, ink)
            c.curved('SAFETY GLASS', .80 * R, 148, 2., '#b9bcbd', 'narrow', inward=True)
            hull = [(-.42, .17), (-.36, .25), (-.17, .29), (-.05, .36), (.10, .36), (.17, .29), (.36, .27), (.30, .18)]     # race boat
            c.shape([np.array(hull) * R], ink)
            c.shape([np.array([(-.32, .19), (-.27, .235), (.24, .245), (.2, .195)]) * R], '#0b0b0d')
        elif s.get('thin'):
            _scale(c, s, R, ink, .90, .17, .11, .60, 3.5, 'wide', (.75, .4), sx=.86)
            c.lines(s['title'], .10 * R, -.03 * R, 2.5, ink, font='wide', sx=.85)
            _g_logo(c, -.32 * R, -.52 * R, 3.2, ink)
        else:
            _scale(c, s, R, ink, .95, .13, .065, .72, 5.2 if big else 3.3, 'wide', (.8, .4), sx=.84, mid=.09)
            if big:
                c.text(s['title'][0], 0, -.32 * R, 2.5, ink, 'wide', sx=.85)
                _g_logo(c, -.32 * R, -.62 * R, 4., ink)
            else:
                c.lines(s['title'], 0, .36 * R, 2.2, ink, font='wide', sx=.8)
                _g_logo(c, -.34 * R, -.60 * R, 3., ink)
    elif family == 'livorsi':
        c.fill('#0c0d10')
        c.disc(0, 0, R + 1, _weave)
        full = abs(s['sweep']) > 240
        _scale(c, s, R, ink, .955, .12, .055, .725 if big else .70, 5.6 if big else 4.1, 'din', (.7, .42), sx=1.12)
        _oval(c, 0, .30 * R if full else -.02 * R, .56 * R, .30 * R, ink)
        c.text('CIGARETTE', 0, .30 * R if full else -.02 * R, .085 * R, ink, 'serif', sx=1.12)
        c.shape([np.array([(-.026, .13), (.03, .13), (.03, -.13), (-.026, -.13)]) * R + (0, (.30 if full else -.02) * R)], '#c0202a', .9)
        c.text(s['title'][0], 0, -.52 * R, 4.6 if big else 3.5, ink, 'din', sx=1.2)
        if len(s['title']) > 1:
            c.text(s['title'][1], 0, -.66 * R, 2. if big else 1.7, ink, 'din', sx=1.2)
        c.curved('LIVORSI MARINE', .91 * R, 180, 1.25 if big else 1., '#aeb2b4', 'narrowb', inward=True, track=.1)
    elif family == 'vdo_riva':
        ink, dim = '#a9bdb2', '#8fa69a'
        c.fill('#0e1212')
        c.disc(0, 0, R, '#121817')
        wide = abs(s['sweep']) > 160
        _scale(c, s, R, ink, .93, .12 if wide else .13, .10 if wide else .09, .66 if wide else .60, 3.9 if big else 3.6, 'gothicb', (.62, .36))
        c.text('Riva', 0, .34 * R if wide else -.18 * R, 3.2 if big else 2.8, dim, 'scriptb')
        c.lines(s['title'], 0, -.40 * R, 2. if big else 1.9, dim, font='gothicb', lead=1.7)
        c.text('VDO', 0, -.76 * R, 1.5, dim, 'gothicb', track=.15)
    elif family == 'searay':
        ink, dim = '#c9c58a', '#93914f'
        c.fill('#17171a')
        c.disc(0, 0, R, '#131316')
        if s.get('quad'):
            _quad(c, R, ink, dim)
        else:
            _scale(c, s, R, dim, .96, .13, .085, .74, 4.6, 'din', (.7, .36))
            c.band(0, 0, .90 * R, .955 * R, _angle(s, 5000), _angle(s, 6000), '#d9d9d2')
            c.lines(s['title'], 0, .30 * R, 2.8, ink, font='din')
            c.rect(0, -.34 * R, .52 * R, .20 * R, '#20241f', 1.)
            c.rect(0, -.34 * R, .52 * R, .20 * R, '#5c5e4a', 1., line=.25)
            c.text('20.6 h', 0, -.34 * R, 3.6, '#a8ad8c', 'mono')
    elif family == 'race':
        c.fill('#08090a')
        _scale(c, s, R, '#f4f4f2', .95, .13, .07, .70, 6.4 if big else 3.6, 'narrowb', (1., .5), sx=1.1)
        c.lines(s['title'], 0, -.38 * R if big else -.46 * R, 3.4 if big else 2.5, '#f4f4f2', font='narrowb')
    else:                                                        # classic: ivory or black
        paper, ink = ('#ece2c6', '#1d1c1a') if s.get('ivory') else ('#0f1011', '#ece9df')
        c.fill(paper)
        c.ring(0, 0, .93 * R, .945 * R, ink)
        _scale(c, s, R, ink, .93, .12, .06, .69, 5. if big else 3.4, 'gothicb', (.7, .4))
        c.lines(s['title'], 0, -.42 * R, 2.8 if big else 2.1, ink, font='gothicb')
    c.disc(0, 0, .02 * R, '#26282a')
    return c


def _quad(c, R, ink, dim):
    """Four small arcs in one dial: fuel, trim, oil, water."""
    for x, y, name, ends in ((-.42, .40, 'FUEL', 'EF'), (.42, .40, 'TRIM', 'DU'), (-.42, -.40, 'OIL', 'LH'), (.42, -.40, 'TEMP', 'CH')):
        for i in range(9):
            c.tick(-60 + 15 * i, .30 * R - (1.7 if i % 4 == 0 else 1.), .30 * R, .4, dim, x * R, y * R - .08 * R)
        c.text(name, x * R, y * R - .22 * R, 1.8, ink, 'din')
        c.text(ends[0], x * R - .30 * R, y * R + .02 * R, 1.6, ink, 'din')
        c.text(ends[1], x * R + .30 * R, y * R + .02 * R, 1.6, ink, 'din')


# ---- needles ---------------------------------------------------------------------------------------------------

def _blade(length, tail, w0, w1, wt, mat, z, ridge=.0005):
    """Flat pointer along +v with a faint ridge: root width w0, tip w1, tail end wt."""
    g = Geo()
    st = [(-tail, wt), (0, w0), (length * .92, w1), (length, w1 * .35)] if tail else [(0, w0), (length * .97, w1), (length, w1 * .6)]
    y, w = np.array([s[0] for s in st]), np.array([s[1] / 2 for s in st])
    for a in (-1, 1):
        P = np.concatenate([np.stack([a * w, y, 0 * y + z], 1), np.stack([0 * y, y, 0 * y + z + ridge], 1)])
        N = np.broadcast_to(unit((a * ridge * 1.2, 0, max(w[1], 1e-4))), P.shape)
        g.add(chunk(mat, P, N, P[:, :2], grid_faces(2, len(y))))
        Q = np.concatenate([np.stack([a * w, y, 0 * y + z], 1), np.stack([a * w, y, 0 * y + z - .0005], 1)])
        g.add(chunk(mat, Q, np.broadcast_to((float(a), 0, 0), Q.shape), Q[:, 1:], grid_faces(2, len(y))))
    return g


def _needle(family, s, r):
    z = .0030
    if family == 'vdo_riva':
        return _blade(.80 * r, .0, .0022, .0017, 0, 'plastic_white', z).add(lathe([(.0018, z - .001), (.0018, z + .0006), (0, z + .0006)], 'plastic_black', 10))
    if family == 'searay':
        return _blade(.84 * r, .1 * r, .0016, .0010, .0012, 'plastic_white', z).add(lathe([(.08 * r, z - .001), (.08 * r, z + .002, .001), (0, z + .002)], 'plastic_black', 16))
    if s.get('thin'):
        return _blade(.72 * r, .0, .0019, .0011, 0, 'plastic_red', z).add(lathe([(.0022, z - .001), (.0022, z + .0008), (0, z + .0008)], 'plastic_black', 10))
    mat = {'classic': 'plastic_red'}.get(family, 'plastic_orange')
    g = _blade(.86 * r, .25 * r, .095 * r, .030 * r, .085 * r, mat, z)
    return g.add(lathe([(.105 * r, z - .0014), (.105 * r, z + .0014, .0008), (0, z + .0018)], mat, 18, smooth=40))


def gauge(node, family, signal, d, at, side='', name=None, **change):
    """See the top of this file. Returns the gauge node. name: another node name than the signal."""
    s = dict(SCALES.get(f'{family}_{signal}') or SCALES.get(signal) or SCALES['rpm'])
    s.update(change)
    g, r, w, z, bulge = _bezel(family, d)
    key = f'dial_{family}_{signal}_{round(d * 1e4)}_' + '_'.join(f'{k}={v}' for k, v in sorted(change.items()) if not callable(v))
    R = r / MM
    draw.label(key, lambda: _face(family, s, R))
    p, n = circle(r, _seg(d))
    F = np.array([(0, i, i + 1) for i in range(1, len(p) - 1)])
    side_mm = 2 * R + 1
    g.add(chunk('plastic_dial', np.concatenate([p, np.full((len(p), 1), w)], 1), np.broadcast_to((0, 0, 1.), (len(p), 3)), p / MM / side_mm + .5, F, key))
    g.add(lens(r + .0004, z, bulge))
    node.add(g, at)
    extras = dict(min=float(s['lo']), max=float(s['hi']), start=math.radians(s['start']), sweep=math.radians(s['sweep']), unit=s['unit'])
    if s.get('marks'):
        extras['marks'] = [[float(a), float(b)] for a, b in s['marks']]
    q = node.child('gauge_' + (name or signal) + (f'_{side}' if side else ''), at @ move(z=w), **extras)
    if s['sweep']:
        q.child('needle', rot('z', -s['start'])).add(_needle(family, s, r))
    return q


# ---- compasses -------------------------------------------------------------------------------------------------

def _card(R, ink='#f2f3f0', step=30, letters=None):
    """Printed drum of a dome compass: 360 degrees unrolled, circumference x height in mm."""
    w, h = 2 * math.pi * R, .42 * R
    c = draw.Canvas(w, h, '#0a0b0c')
    for a in range(0, 360, 5):
        x = w * (a / 360 - .5)
        k = .34 if a % 30 == 0 else .24 if a % 10 == 0 else .14
        c.rect(x, h * .5 - h * k / 2, .75 if a % 10 == 0 else .45, h * k, ink)
    for a in range(0, 360, step):
        t = {0: 'N', 90: 'E', 180: 'S', 270: 'W'}.get(a) or f'{a}'
        for x in (w * (a / 360 - .5), w * (a / 360 + .5)):
            c.text(t, x, -h * .20, h * (.36 if t.isalpha() else .30), ink, 'narrowb', sx=1.05)
    return c


def compass(node, kind, at, name='compass'):
    """Dome compass standing on a deck: `at` with w up. kinds: constellation (Danforth class, 175 mm flange),
    dash (110 mm, chrome ring), small (80 mm). The card is a child node that the game turns about its local Y."""
    D, flange, ring_mat = {'constellation': (.112, .175, 'plastic_satin_black'), 'dash': (.070, .110, 'chrome'), 'small': (.056, .084, 'plastic_satin_black')}[kind]
    r, R = D / 2, flange / 2
    g = Geo()
    if kind == 'constellation':
        g.add(lathe([(R, 0), (R, 3 * MM, 1.5 * MM), (R - 7 * MM, 4.6 * MM, 2 * MM), (r + 7 * MM, 4.6 * MM, 1.5 * MM), (r + 3.5 * MM, -1. * MM, 1.5 * MM), (r, -1. * MM)], ring_mat, 56))
        for i in range(10 if near() else 0):
            a = math.radians(18 + 36 * i)
            g.add(_dot(.0024, 'chrome'), move((R - .010) * math.cos(a), (R - .010) * math.sin(a), .0046))
        g.add(lathe([(.0042, 0), (.0042, .013, .001), (0, .013)], 'plastic_yellow', 8), move(-(r + .0075), 0, .0))
    else:
        g.add(lathe([(R, 0), (R, 5 * MM, 2.5 * MM), (r + 7 * MM, 15 * MM, 4 * MM), (r + 1.5 * MM, 15 * MM, 1.5 * MM), (r, 12.5 * MM)], ring_mat if kind == 'small' else 'plastic_satin_black', 48))
        if kind == 'dash':
            g.add(lathe([(r + 6 * MM, 13.5 * MM), (r + 6 * MM, 17 * MM, 1.5 * MM), (r + .5 * MM, 17 * MM, 1.2 * MM), (r, 13 * MM)], 'chrome', 48))
    base = 0. if kind == 'constellation' else .013
    dome = [(r * math.cos(math.radians(a)), base + r * math.sin(math.radians(a))) for a in np.linspace(0, 90, segs(12, 5) + 1)]
    g.add(lathe(dome, 'glass_dial', 40, smooth=60))
    g.add(lathe([(r * .97, base - .001), (0, base - .001)], 'plastic_black', 32))
    node.add(g, at)
    c = node.child(name, at @ move(z=base) @ rot('x', 90))      # local Y up, Z towards the user
    rc = r * .80
    key = draw.label(f'card_{kind}', lambda: _card(rc / MM))
    n = segs(48, 16)
    t = np.linspace(0, 2 * math.pi, n + 1)
    h = .42 * rc                                                 # slightly conical drum, read from behind and above
    P = np.concatenate([np.stack([q * np.sin(t), 0 * t + y, -q * np.cos(t)], 1) for q, y in ((rc, .004), (rc * .80, .004 + h))])
    N = np.concatenate([np.stack([np.sin(t) * .9, 0 * t + .43, -np.cos(t) * .9], 1)] * 2)
    # the south side of the card faces the helmsman when the bow points north
    u = np.tile((t / (2 * math.pi) + .5) % 1.0000001, 2)
    u[n + 1:], u[:n + 1] = t / (2 * math.pi), t / (2 * math.pi)
    uv = np.stack([u, np.repeat([0., 1.], n + 1)], 1)
    card = chunk('plastic_dial', P, N, uv, grid_faces(2, n + 1), key)
    card.add(lathe([(rc * .80, 0), (rc * .30, .004), (0, .004)], 'plastic_black', 32), move(y=.004 + h) @ rot('x', -90))
    c.child('card').add(card)
    c.add(tube([(0, .001, rc * 1.06), (0, h + .012, rc * .88)], .0007, 'plastic_white', 6))        # lubber line
    return c


def _dot(r, mat):
    """Low screw or rivet head."""
    return lathe([(r, 0), (r * .8, r * .45), (0, r * .6)], mat, 10, smooth=70)
