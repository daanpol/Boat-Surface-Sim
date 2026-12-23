"""Fittings of a dash: air vents, loudspeakers, cup holders, handles, stereo and radio, sockets, valves, indicators.
Like all parts they stand on w = 0 and look along +w. Functions that need depth say which hole the panel must have.

    vent(d)             billet turbine vent, needs hole circle(vent_hole(d))
    speaker(d)          marine loudspeaker with split spokes
    cup_holder(d)       polished ring with a deep cup, needs hole circle(d * .43)
    pull_handle(w, d)   polished loop that stands out from a door     grab_handle(w, h)  oval on a side wall
    grab_rail(points)   tube rail on two feet
    stereo_remote(), stereo_head(), vhf()                             fuel_selector(), trim_box(), fire_handle(), socket()
"""
import math

import numpy as np

from . import draw
from .geo import (Geo, arc, bezier, chunk, circle, frame, frames, grid_faces, lathe, move, near, outline, rbox, rect, rot, segs,
                  sheet, slot, spline, sweep, tube, unit)
from .switches import knob, nut, printed, screw

MM = .001


def vent_hole(d):
    return d * .40


def vent(d=.090, blades=9, mat='alloy_satin', depth=.022, turn=0.):
    """Two-step billet ring with thin twisted blades round a small hub, dark throat behind them."""
    R, r = d / 2, d * .385
    g = lathe([(R * .965, 0), (R * .965, .0045, .0004), (R * .93, .0050, .0003), (R * .93, .0058, .0003), (R, .0064, .0005), (R, .0125, .0016),
               (r, .0125, .0014), (r * .985, .0095)], mat, 40, pseg=2)
    g.add(lathe([(r * .985, .0096), (r * .93, -depth * .35), (r * .55, -depth), (0, -depth)], 'plastic_black_throat', 20, smooth=50))
    hub = d * .048
    g.add(lathe([(hub, -.008), (hub, .0085, .0008), (hub * .55, .0085, .0004), (hub * .5, .003), (0, .003)], mat, 14, pseg=2))
    n = segs(4, 1)
    s = np.linspace(0, 1, n + 1)
    one = Geo()
    a, t = np.radians(34 - 12 * s), .00075                      # blade: thin plate, twisted along its length
    x = hub * .8 + (r * .975 - hub * .8) * s
    w0, w1 = .0078, -.0065
    across = np.stack([np.sin(a), np.cos(a)], 1)                # direction of the chord in (v, w)
    c = (w0 - w1) * .62
    front = np.stack([x, c * across[:, 0] * .5, (w0 + w1) / 2 + c * across[:, 1] * .75], 1)
    back = np.stack([x, -c * across[:, 0] * .5, (w0 + w1) / 2 - c * across[:, 1] * .75], 1)
    nn = np.stack([0 * x, across[:, 1], -across[:, 0]], 1)
    for k in (-1, 1):
        P = np.concatenate([front, back]) + np.tile(nn, (2, 1)) * k * t
        one.add(chunk(mat, P, np.tile(nn * k, (2, 1)), np.zeros((len(P), 2)), grid_faces(2, n + 1)))
    P = np.concatenate([front + nn * t, front - nn * t])
    one.add(chunk(mat, P, np.broadcast_to((0, 0, 1.), P.shape), np.zeros((len(P), 2)), grid_faces(2, n + 1)))
    if not near():
        blades = max(6, blades - 2)
    for i in range(blades):
        g.add(one, rot('z', 90 + turn - 360 * i / blades))
    return g


def speaker(d=.195, spokes=6, body='alloy_cast_gunmetal', name='JL AUDIO', turn=0.):
    """Loudspeaker in a dark tray: raised rim, split spokes, dust cap, cone behind."""
    R = d / 2
    g = lathe([(R, 0), (R, .0060, .002), (R * .955, .0125, .003), (R * .87, .0125, .0022), (R * .845, .0060)], 'plastic_satin_black', 48)
    g.add(lathe([(R * .85, .0070), (R * .74, -.004, .004), (R * .42, -.020), (R * .30, -.022)], 'plastic_black_throat', 40, smooth=60))
    g.add(lathe([(R * .80, .0015), (R * .74, .0035, .003), (R * .67, .0005)], 'rubber', 40, smooth=60))
    g.add(lathe([(R * .275, -.02), (R * .275, .0115, .0016), (R * .235, .0130, .0008), (R * .225, .0105, .0004), (R * .12, .0118), (0, .0122)], body, 32))
    if near():
        one = Geo()
        bar = outline([(-.0021, 0), (.0021, 0), (.0021, .0045, .0012), (-.0021, .0045, .0012)], 0., 2)
        for k in (-1, 1):                                       # the two legs run together at the hub and part outwards
            p = [(k * .0030, R * .25, .0060), (k * .0040, R * .50, .0085), (k * R * .090, R * .72, .0100), (k * R * .115, R * .885, .0092)]
            one.add(sweep(bar, spline(p, 7), body, up=(0, 0, 1)))
        one.add(sheet(rect(R * .15, .010, .003, 3), body, .008, .0015, 2), move(0, R * .885, .0132))
        one.add(screw(.0062, 'socket', 'plastic_satin_black', 10), move(0, R * .905, .0132))
        one.add(sheet(outline([(-.0040, 0), (.0040, 0), (.0034, R * .34), (-.0034, R * .34)], 0.), body, .004, .001, 1), move(0, R * .26, .0085))
    else:
        one = sheet(outline([(-.006, 0), (.006, 0), (R * .10, R * .66), (-R * .10, R * .66)], 0.), body, .006, .001, 1).moved(move(0, R * .24, .010))
    for i in range(spokes):
        g.add(one, rot('z', turn - 360 * i / spokes))
    if name:
        g.add(printed(f'spk_{name}', .034, .034 * .22, lambda c: c.text(name, 0, 0, 3.4, '#aeb1b4', 'bold', track=.08, sx=1.1)),
              rot('z', 180 + turn + 30) @ move(0, R * .912, .0126) @ rot('z', 180))
    return g


def cup_holder(d=.090, depth=.075, mat='chrome'):
    """Stepped polished ring, dark cup with a drain."""
    R = d / 2
    g = lathe([(R, 0), (R, .0035, .0016), (R * .93, .0055, .0012), (R * .90, .0048, .001), (R * .86, .0066, .0018), (R * .79, .0060, .002), (R * .765, -.004)], mat, 48, pseg=3)
    g.add(lathe([(R * .765, -.0035), (R * .75, -depth, .006), (0, -depth)], 'alloy_brushed', 40))
    return g.add(lathe([(R * .22, -depth + .001), (R * .22, -depth + .003, .001), (R * .16, -depth + .003), (R * .14, -depth + .0005), (0, -depth + .0005)], 'rubber', 16))


def pull_handle(width=.235, reach=.062, thick=.021, mat='alloy_polished', lock=True):
    """Racetrack loop in the u-w plane: its back lies on the door, the front bar is the grip."""
    c, k = reach / 2, reach / 2 - .004
    x = width / 2 - k - .0068
    p = [(-x, .004), (x, .004), *arc(x, c, k, -90, 90, 9)[1:], (x * .4, reach + .002), (-x * .4, reach + .002), *arc(-x, c, k, 90, 270, 9)[:-1]]
    q = spline(np.array([(a, 0, b) for a, b in p]), segs(56, 16), closed=True)
    s = np.array([[1. + .35 * max(0, (z - c) / c), 1. + .18 * max(0, (z - c) / c)] for z in q[:, 2]])
    bar = outline([(-.0068, -thick / 2, .005), (.0068, -thick / 2, .005), (.0068, thick / 2, .005), (-.0068, thick / 2, .005)], 0., 3 if near() else 1)
    g = sweep(bar, q, mat, closed=True, ups=np.broadcast_to((0, 1., 0), q.shape), size=s)
    if lock and near():
        M = frame((-x * .95, thick * .30, reach * .86), (-.25, .72, .65))
        g.add(lathe([(.0088, 0), (.0088, .0010, .0005), (.0062, .0014, .0004), (.0058, .0004), (0, .0004)], 'chrome', 18), M)
        g.add(rbox(.0012, .0060, .0010, 'plastic_black', .0002), M)
    return g


def grab_handle(width=.205, height=.105, stand=.030, thick=.020, mat='alloy_polished', dish=None):
    """Oval ring on a side wall: the lower bar lies on the wall, the grip stands off. dish: material behind it."""
    a, b = width / 2 - thick / 2, height / 2 - thick / 2
    t = np.linspace(0, 2 * math.pi, segs(52, 16), endpoint=False)
    e = .72                                                     # flatter than an ellipse
    x, y = a * np.sign(np.cos(t)) * np.abs(np.cos(t)) ** e, b * np.sign(np.sin(t)) * np.abs(np.sin(t)) ** e
    z = stand * (.42 + .58 * np.clip(y / b * .5 + .6, 0, 1))
    bar = outline([(-.0085, -.0070, .005), (.0085, -.0070, .005), (.0085, .0070, .005), (-.0085, .0070, .005)], 0., 3)
    q = np.stack([x, y, z], 1)
    g = sweep(bar, q, mat, closed=True, ups=np.broadcast_to((0, 0, 1.), q.shape))
    if dish:
        g.add(sheet(np.stack([x, y], 1) * .93, dish, .002, .001, 1).moved(move(z=.0025)))
    return g


def grab_rail(points, r=.014, mat='alloy_anodised_blue', foot=(.044, .044), foot_mat=None, bend=.028, normal=(0, 0, 1)):
    """Tube through points (feet first and last) with square flanges and four screws each."""
    P = np.asarray(points, float)
    path = [P[0]]
    for i in range(1, len(P) - 1):
        a, b = unit(P[i - 1] - P[i]), unit(P[i + 1] - P[i])
        path += list(bezier(P[i] + a * bend, P[i] + a * bend * .42, P[i] + b * bend * .42, P[i] + b * bend, segs(7, 3)))
    path.append(P[-1])
    g = tube(path, r, mat, 16, caps=None)
    for q in (P[0], P[-1]):
        M = frame(q, normal, (0, 1, 0) if abs(normal[1]) < .9 else (0, 0, -1))
        g.add(rbox(*foot, .004, foot_mat or mat, .004, .001, 2), M)
        g.add(lathe([(r * 1.35, .004), (r * 1.02, .0075, .003), (r, .010)], foot_mat or mat, 18, smooth=60), M)
        for x in (-1, 1):
            for y in (-1, 1):
                g.add(screw(.007, 'pan', 'chrome', 10), M @ move(x * (foot[0] / 2 - .007), y * (foot[1] / 2 - .007), .004))
    return g


# ---- sound and radio -------------------------------------------------------------------------------------------

def fusion_word(c, x, y, h, ink='#e9ebec'):
    """Stereo maker's word in wide letters."""
    c.text('FUSION', x, y, h, ink, 'bold', sx=1.35, track=.02)


def _remote_front(c):
    w, h = c.w, c.h
    c.fill('#0a0b0d')
    c.rect(3, 6., w - 10, h - 16, '#0d1013', .8)
    fusion_word(c, 6, h / 2 - 5.2, 3.6)
    c.text('SELECT BLUETOOTH DEVICE', 12, 6, 2.1, '#33454a', 'narrow')
    y, k = -h / 2 + 6.2, '#dfe2df'
    c.rect(4, y, w - 8, 10.4, '#24262a', .8)
    xs = np.linspace(-w / 2 + 14, w / 2 - 8, 6)
    for a, b in zip(xs, xs[1:]):
        c.rect((a + b) / 2, y, .25, 8., '#101114')
    x = xs[0]                                                   # power, list, source, back, play, next
    c.band(x, y, 1.5, 2.05, 35, 325, k)
    c.rect(x, y + 1.5, .55, 2., k)
    for j in (-1.3, 0, 1.3):
        c.rect(xs[1] + .3, y + j, 3., .55, k)
        c.rect(xs[1] - 1.9, y + j, .6, .55, k)
    c.ring(xs[2], y, 1.2, 1.75, k)
    c.shape([np.array([(-.3, -.3), (2.2, 1.2), (.2, 1.9)]) + (xs[2], y)], k)
    for x, s in ((xs[3], -1), (xs[5], 1)):
        for q in (-1.5, .3):
            c.shape([np.array([(x + s * q, y - 1.3), (x + s * (q + 1.7), y), (x + s * q, y + 1.3)])], k)
        c.rect(x + s * 2.3, y, .5, 2.6, k)
    c.shape([np.array([(-2., -1.3), (0, 0), (-2., 1.3)]) + (xs[4], y)], k)
    for q in (.9, 2.1):
        c.rect(xs[4] + q, y, .6, 2.6, k)


def stereo_remote(w=.112, h=.072):
    """Wired stereo remote (Fusion class): dark glass, aluminium cheeks, rotary at the lower left, six keys."""
    g = rbox(w, h, .013, 'plastic_satin_black', .003, .0022, 3)
    g.add(printed('fusion_remote', w - .016, h - .004, _remote_front, False), move(0, 0, .0131))
    for s in (-1, 1):
        g.add(rbox(.0085, h + .001, .0150, 'alloy_anodised_black', .0025, .002, 3), move(s * (w / 2 - .0040)))
    return g.add(knob(.0275, 'knurled', 'plastic_satin_black', .017), move(-w / 2 + .024, -h * .02, .0125))


def stereo_head(w=.190, h=.062, cover=False):
    """Stereo head unit. cover: with its rubber sun cover (Sea Ray)."""
    if cover:
        g = rbox(.140, .110, .024, 'rubber', .009, .006, 4)
        hood = outline([(-.070, 0), (-.004, 0), (-.004, .034, .012), (-.018, .046, .02), (-.066, .046, .01)], 0., 5)
        g.add(sweep(hood, [(0, -.036, .010), (0, .036, .010)], 'rubber', up=(0, 0, 1)))
        return g.add(printed('fusion_cover', .055, .012, lambda c: fusion_word(c, 0, 0, 6.2, '#2b2d30')), move(.032, .002, .0242))
    g = rbox(w, h, .022, 'plastic_satin_black', .012, .006, 4)

    def front(c):
        c.fill('#0a0b0c')
        c.rect(22, 3, 74, 26, '#0c1210', 1.5)
        c.rect(22, 3, 74, 26, '#2a2d30', 1.5, line=.5)
        c.text('87.9', 12, 4, 8, '#3f5a4a', 'mono')
        fusion_word(c, 60 - 22, -15.5, 2.6)
        for i in range(6):
            c.rect(-26 + 13 * i, -17, 10, 5, '#1d1f22', 1.)
            c.text('123456'[i], -26 + 13 * i, -17, 2.2, '#c9cccc', 'narrowb')
    g.add(printed('fusion_head', w - .022, h - .014, front, False, shape=rect(w - .022, h - .014, .006)), move(z=.0221))
    return g.add(knob(.034, 'knurled', 'plastic_satin_black', .016), move(-w / 2 + .034, .002, .0215))


def coil_cord(a, b, r=.0055, wire=.0018, turns=26, sag=.12, mat='rubber'):
    """Coiled cord hanging between two points."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    t = np.linspace(0, 1, segs(turns * 9, turns * 4))[:, None]
    mid = a + (b - a) * t + np.array([0, -1, 0]) * sag * 4 * t * (1 - t)
    _, R, U = frames(mid, (0, 0, 1))
    w = t * 2 * math.pi * turns
    return tube(mid + (R * np.cos(w) + U * np.sin(w)) * r, wire, mat, 5, caps=None)


def vhf(w=.130, h=.080, mic=True):
    """Fixed VHF radio with a fist microphone in its clip."""
    g = rbox(w, h, .034, 'plastic_satin_black', .008, .004, 3)

    def front(c):
        c.fill('#101113')
        c.rect(14, 8, 56, 30, '#5c6a5e', 1.5)
        c.text('16', 22, 8, 16, '#101510', 'bold')
        c.text('INT', -2, 16, 3.4, '#101510', 'narrowb')
        c.text('25W', -2, 6, 3.4, '#101510', 'narrowb')
        c.text('Raymarine', -34, 27, 3.2, '#d9dcdc', 'uib')
        for i, t in enumerate(('DSC', 'CH', 'SCAN', 'MENU')):
            c.rect(-12 + 17 * i, -20, 13, 7, '#26282c' if i else '#a01c22', 1.5)
            c.text(t, -12 + 17 * i, -20, 2.2, '#e6e8e8', 'narrowb')
    g.add(printed('vhf_front', w - .010, h - .010, front, False), move(z=.0341))
    g.add(knob(.022, 'knurled', h=.014), move(-w / 2 + .022, .010, .034)).add(knob(.018, 'knurled', h=.012), move(-w / 2 + .022, -.020, .034))
    if mic:
        body = [(-.026, -.045, .012), (.026, -.045, .012), (.032, .030, .014), (.020, .044, .01), (-.020, .044, .01), (-.032, .030, .014)]
        m = sheet(outline(body, 0., 4), 'plastic_satin_black', .030, .007, 4, back=True).moved(move(z=.030))
        for i in range(5 if near() else 0):
            m.add(sheet(slot(.030, .0028, 4, 0, .022 - .0062 * i), 'plastic_black_throat', .0002, 0.), move(z=.0302))
        g.add(m, move(w / 2 + .045, -.006, 0))
        g.add(coil_cord((w / 2 + .045, -.050, .012), (.02, -h / 2, .012), sag=.16))
    return g


def socket(kind='12v'):
    """12 V socket or USB with a round cap on a hinge."""
    g = lathe([(.0175, 0), (.0175, .0035, .0015), (.0150, .0048, .001), (.0142, .0042)], 'plastic_satin_black', 28)
    g.add(lathe([(.0150, .003), (.0150, .0085, .0025), (0, .0095)], 'rubber', 28))
    g.add(rbox(.010, .008, .008, 'rubber', .002), move(0, .0165))
    return g.add(printed(f'socket_{kind}', .018, .010, lambda c: c.text('12V' if kind == '12v' else 'USB', 0, 0, 4., '#8f9498', 'narrowb')), move(z=.0097))


# ---- valves, handles, indicators ---------------------------------------------------------------------------------

def fuel_selector(name='fuel_system', w=.290, h=.135, dials=(-.066, .066), marks=('OFF', 'REAR', 'MID', 'FRONT'), title='FUEL SYSTEM', turns=(0, 0), handle='plastic_yellow'):
    """Selector plate of the Apache: engraved gloss plate, two cranked dipped handles on chrome acorn nuts."""
    def face(c):
        c.fill('#0a0b0c')
        c.text(title, 0, 47, 6.2, '#e8eaea', 'gothic', track=.05)
        for x in dials:
            c.ring(x / MM, -3, 47.3, 48., '#e4e6e6')
            for t, a in zip(marks, (0, 90, 180, 270)):
                c.text(t, x / MM + 37 * math.sin(math.radians(a)), -3 + 39 * math.cos(math.radians(a)), 4.2, '#e8eaea', 'gothic')
    g = sheet(rect(w, h, .002, 2), 'plastic_gloss_black', .003, .0006, 1).moved(move(z=.003))
    g.add(printed(name, w - .002, h - .002, face, False, mat='plastic_label_gloss'), move(z=.0030))
    for x in (-w / 2 + .010, 0, w / 2 - .010):
        for y in (-h / 2 + .010, h / 2 - .010):
            g.add(screw(.0085, 'pan', 'chrome'), move(x, y, .003) @ rot('z', 1500 * x + 40))
    for x, turn in zip(dials, turns):
        one = sheet(outline([(-.014, -.016, .010), (.014, -.016, .010), (.012, .016, .004), (-.012, .016, .004)], 0., 4), 'plastic_white', .002, .0006, 1).moved(move(z=.004))
        one.add(nut(.019, .0065), move(z=.004)).add(lathe([(.0072, .010), (.0072, .014, .002), (.0045, .0215, .004), (0, .0225)], 'chrome', 18, smooth=60))
        p = [(0, .006, .005), (0, .022, .0065), (0, .034, .014), (0, .052, .030), (0, .066, .034), (0, .104, .036)]
        bar = outline([(-.0125, -.0022, .002), (.0125, -.0022, .002), (.0125, .0022, .002), (-.0125, .0022, .002)], 0., 3)
        k = segs(18, 7)
        one.add(sweep(bar, spline(p, k), handle, up=(0, 0, 1), size=np.stack([np.linspace(.80, 1.08, k), np.ones(k)], 1)))
        g.add(one, move(x, -.003, .003) @ rot('z', -turn))
    return g


def trim_box(node, at, w=.200, l=.440, h=.035, badge=None):
    """Mechanical drive and tab indicator (Apache): gloss box, scale plate, four sliding rods as nodes TrimIndicator_P/_S
    and TabIndicator_P/_S that move along their local Y. Lies flat: v points to the bow."""
    g = sheet(rect(w, l, .003, 2), 'plastic_gloss_black', .006, .001, 1).moved(move(z=.006))
    box = l * .52
    g.add(rbox(w - .012, box, h, 'plastic_gloss_black', .003, .0025, 3), move(0, l / 2 - box / 2 - .006, .004))
    for s in (-1, 1):
        for y in (.18, .02):
            g.add(screw(.008, 'pan'), move(s * (w / 2 - .0045), y, .006))

    def scale(c):
        W, H = c.w, c.h
        c.fill('#0b0c0d')
        for k, t, a, b in ((-1, 'DRIVES', 'OUT', 'IN'), (1, 'TABS', 'DOWN', 'UP')):
            x = k * W * .25
            c.text(t, x, -H / 2 + 9, 7, '#f0f1f1', 'tight')
            for i in range(8):
                c.rect(x, H / 2 - 10 - i * 14.5, W * .36, 1., '#f0f1f1' if i != 3 else '#d3222a')
            c.text(a, x - W * .12, -H / 2 + 24, 3., '#f0f1f1', 'tight', turn=90)
            c.text(b, x + W * .12, -H / 2 + 24, 3., '#f0f1f1', 'tight', turn=90)
    s = l - box - .014
    g.add(printed('trim_scale', w - .014, s, scale, False, mat='plastic_label_gloss'), move(0, -l / 2 + s / 2 + .005, .0061))
    if badge:
        g.add(printed('trim_badge', .115, .115, badge, True), move(0, l / 2 - box * .45, h + .0041))
    node.add(g, at)
    y0 = l / 2 - box - .004
    for name, x in (('TrimIndicator_P', -.066), ('TrimIndicator_S', -.028), ('TabIndicator_P', .028), ('TabIndicator_S', .066)):
        q = node.child(name, at @ move(x * w / .2, y0, .019), travel=.055)
        q.add(tube([(0, .05, 0), (0, -.075, 0)], .0030, 'chrome', 10))
        q.add(lathe([(.0046, 0), (.0046, .020, .001), (.0036, .021)], 'plastic_satin_black', 12), move(0, -.066) @ rot('x', 90))
        q.add(lathe([(.0036, .0205), (.0036, .0245, .0012), (0, .0250)], 'plastic_red', 12), move(0, -.066) @ rot('x', 90))


def fire_handle(label='FIRE', mat='plastic_red'):
    """T-shaped pull with a warning plate."""
    def face(c):
        c.fill('#c3131b')
        c.rect(0, 0, 57, 37, '#f5f5f3', 2, line=.8)
        c.text(label, 0, 11, 7, '#f5f5f3', 'bold')
        c.text('PULL', 0, -12, 5, '#f5f5f3', 'bold')
    g = printed('fire_plate', .060, .040, face, False)
    g.add(lathe([(.009, 0), (.009, .006, .001), (.006, .008), (.004, .008), (.004, .030)], 'alloy_brushed', 18))
    return g.add(tube([(-.026, 0, .034), (.026, 0, .034)], .0085, mat, 16, caps='round'))


def strap(points, ups, width=.045, thick=.0022, mat='fabric_webbing_black'):
    """Flat webbing along a path."""
    return sweep(outline([(-width / 2, 0, .0008), (width / 2, 0, .0008), (width / 2, thick, .0008), (-width / 2, thick, .0008)], 0., 1), points, mat, ups=ups)
