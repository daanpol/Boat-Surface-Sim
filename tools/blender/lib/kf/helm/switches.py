"""Switches, keys, lamps, screws and print. Every function returns a Geo in panel axes: the panel is w = 0, the part
stands out along +w. Put it in place with node.add(part, H.at(...)) or node.add(part, surf.at(u, v)).

    toggle('bullet' | 'boot' | 'bat' | 'paddle', throw)     throw: degrees the lever stands up (+) or down (-)
    missile(raised)                                        toggle under a red guard
    rocker(w, h, icon, kind)                               'sealed' (black, lit pictogram) or 'concave' (ivory)
    push(d, kind, cap)                                     'mushroom', 'steel' (ring light), 'flat'
    lamp(d, colour)    key(kind)    breaker(amps)    knob(d, kind)    screw(d, kind)
    plate(w, h, mat, screws)                               switch plate with its screws
    printed(name, w, h, draw, clear)                       print on a panel: lettering, plaques, warning labels
"""
import math

import numpy as np

from . import draw
from .geo import Geo, chunk, circle, detail, grid_faces, lathe, move, near, outline, rbox, rect, ring_of, rot, segs, sheet, slot, sweep, tube, unit

MM = .001


# ---- print -----------------------------------------------------------------------------------------------------

def printed(name, w, h, paint, clear=True, surf=None, lift=.00015, mat=None, shape=None, ppm=None):
    """A printed area of w x h metres. paint(canvas) draws in millimetres. clear: only the ink is there (letters on a
    panel), else the drawing covers the area. shape: outline of a plate that is not a rectangle.
    surf: lay it on a curved panel, as (Surf, u, v)."""
    if not near() and clear:
        return Geo()

    def make():
        c = draw.Canvas(w / MM, h / MM, ppm=ppm or draw.PPM)
        paint(c)
        return c
    draw.label(name, make)
    mat = mat or ('plastic_label_clear' if clear else 'plastic_label')
    if shape is not None:
        g = sheet(shape, mat, 0., 0.)
        p = g.chunks[-1]
        out = chunk(mat, p.P + (0, 0, lift), p.N, p.P[:, :2] / (w, h) + .5, p.F, name)
        return out
    n, m = (1, 1) if surf is None else (max(1, int(w / .02)), max(1, int(h / .02)))
    u, v = np.meshgrid(np.linspace(-.5, .5, n + 1), np.linspace(-.5, .5, m + 1), indexing='ij')
    uv = np.stack([u + .5, v + .5], -1)
    if surf is None:
        P = np.stack([u * w, v * h, 0 * u + lift], -1)
        N = np.broadcast_to((0, 0, 1.), P.shape)
    else:
        S, u0, v0 = surf
        a, b = (u * w + u0).ravel(), (v * h + v0).ravel()
        P, N = S(a, b, np.full(len(a), lift)), S.frame(a, b)[3]
    return chunk(mat, P, N, uv, grid_faces(n + 1, m + 1), name)


def words(name, rows, size=3., font='narrowb', color='#f2f3f3', surf=None, lead=1.55, **kw):
    """Lines of lettering, size = capital height in mm. The area fits the text."""
    rows = [rows] if isinstance(rows, str) else rows
    g = [np.concatenate(draw.glyphs(r, font, kw.get('track', 0.))) if r.strip() else np.zeros((1, 2)) for r in rows]
    w = max(np.ptp(b[:, 0]) for b in g) * size * kw.get('sx', 1.) + size
    h = size * (1.5 + lead * (len(rows) - 1))
    return printed(name, w * MM, h * MM, lambda c: c.lines(rows, 0, size * lead * (len(rows) - 1) / 2, size, color, lead=lead, font=font, **kw), surf=surf)


# ---- small metal -----------------------------------------------------------------------------------------------

def screw(d=.008, kind='pan', mat='chrome', seg=14):
    """Head of a screw: 'pan' with a cross, 'button' and 'socket' with a hexagon, 'cap' (soft black cap), 'dome'."""
    r = d / 2
    if not near():
        return lathe([(r, 0), (r * .7, r * .4), (0, r * .5)], mat, 6, smooth=80) if d > .006 else Geo()
    if kind == 'cap':
        return lathe([(r, 0), (r * .97, r * .25), (r * .8, r * .55), (r * .45, r * .75), (0, r * .82)], mat, seg + 4, smooth=60)
    if kind == 'dome':
        return lathe([(r, 0), (r * .8, r * .42), (r * .42, r * .62), (0, r * .68)], mat, seg, smooth=60)
    h = r * (.62 if kind != 'socket' else 1.6)
    k = r * .56
    if kind == 'pan':
        a, b = k, k * .30
        q = [(-b, -a), (b, -a), (b, -b), (a, -b), (a, b), (b, b), (b, a), (-b, a), (-b, b), (-a, b), (-a, -b), (-b, -b)]
    else:
        q = [(k * math.cos(math.radians(60 * i)), k * math.sin(math.radians(60 * i))) for i in range(6)]
    g = lathe([(r, 0), (r, h * .35, h * .3), (r * .72, h, r * .3), (r * .64, h)], mat, seg)
    g.add(sheet(circle(r * .64, seg), mat, h * .5, 0., holes=[q]), move(z=h))
    return g.add(sheet(q, 'plastic_black', 0., 0.), move(z=h * .5))


def nut(d, h, mat='chrome', bore=0.):
    """Hexagon nut or hexagonal flange with chamfered corners. d: across the corners."""
    r = d / 2
    q = [(r * math.cos(math.radians(60 * i + 30)), r * math.sin(math.radians(60 * i + 30))) for i in range(6)]
    return sheet(q, mat, h, h * .18, 2, holes=[circle(bore / 2, 16)] if bore else ()).moved(move(z=h))


# ---- switches --------------------------------------------------------------------------------------------------

def toggle(kind='boot', throw=12., tip='alloy_nickel', turn=0.):
    """bullet: nickel domed tip on a black shaft (MTI). boot: rubber cap over everything (Apache, Cigarette).
    bat: chrome bat with a blue dot (Sea Ray). paddle: flat black lever (race dash)."""
    g = Geo()
    lean = rot('z', turn) @ rot('x', -throw)
    if kind == 'bullet':
        g.add(nut(.0180, .0018, 'plastic_satin_black'))
        g.add(lathe([(.0080, .0010), (.0080, .0030, .0010), (.0066, .0036, .0004), (.0072, .0046, .0009), (.0060, .0056, .0004), (.0064, .0066, .0009), (.0038, .0076, .0010)], 'plastic_satin_black', 16, pseg=2))
        g.add(lathe([(.0040, .004), (.0040, .0172)], 'plastic_satin_black', 10), lean)
        g.add(lathe([(.0043, .0160), (.0055, .0172, .0006), (.0055, .0230, .0008), (.0040, .0272, .0022), (0, .0286)], tip, 14, pseg=2), lean)
    elif kind == 'boot':
        g.add(nut(.0165, .0026, 'plastic_satin_black'))
        g.add(lathe([(.0072, .0018), (.0072, .0042, .001), (.0056, .0050, .0005), (.0064, .0064, .0012), (.0050, .0076, .0005), (.0054, .0088, .0010), (.0040, .0102, .001)], 'rubber', 16, pseg=2))
        g.add(lathe([(.0043, .0080), (.0036, .0118, .003), (.0033, .0200), (.0033, .0240, .0030), (0, .0243)], tip if tip != 'alloy_nickel' else 'rubber', 12, pseg=2), lean)
    elif kind == 'bat':
        g.add(nut(.0170, .0024, 'chrome'))
        g.add(lathe([(.0060, .002), (.0060, .0060, .0010), (.0044, .0064, .0010), (.0040, .0052)], 'chrome', 16, pseg=2))
        g.add(lathe([(.0017, .003), (.0022, .012), (.0034, .0205, .001), (.0034, .0222, .0012), (.0024, .0230)], 'chrome', 12, pseg=2), lean)
        g.add(lathe([(.0024, .0229), (.0016, .0236, .0006), (0, .0237)], 'plastic_blue', 10), lean)
    else:
        g.add(lathe([(.0070, 0), (.0070, .0030, .0010), (.0045, .0040, .0010), (.0040, .0040)], 'plastic_satin_black', 16, pseg=2))
        g.add(sweep(rect(.0085, .0042, .0016, 2), [(0, 0, .003), (0, 0, .011), (0, 0, .022)], 'plastic_satin_black', up=(0, 1, 0), size=[.55, .75, 1.]), lean)
    return g


def missile(raised=False, cap='plastic_red'):
    """Toggle under a hinged guard."""
    g = toggle('bat', 14 if raised else -14)
    g.add(rbox(.020, .036, .0022, 'alloy_brushed', .0008))
    lid = outline([(0, -.016), (.013, -.016, .003), (.019, .004, .006), (.012, .017, .004), (0, .017)], 0.)
    t = np.array([[0, 0, 1, 0], [0, 1, 0, 0], [-1, 0, 0, 0], [0, 0, 0, 1.]])
    box = Geo()
    for x in (-.0085, .0085):
        box.add(sheet(lid, cap, .0012, .0004, 1, back=True).moved(rot('y', -90)), move(x + .0006))
    o = lid[0]
    top = o[(o[:, 0] > .0005)]
    P = np.stack([np.stack([np.full(len(top), x), top[:, 1], top[:, 0]], 1) for x in (-.0085, .0085)])
    N = np.stack([np.stack([np.zeros(len(top)), lid[1][o[:, 0] > .0005][:, 1], lid[1][o[:, 0] > .0005][:, 0]], 1)] * 2)
    box.add(chunk(cap, P, N, np.zeros((2 * len(top), 2)), grid_faces(2, len(top))))
    hinge = move(0, .017, .001) @ rot('x', -105 if raised else 0) @ move(0, -.017, -.001)
    return g.add(box, move(z=.002) @ hinge)


ICONS = {}


def icon(name):
    """Pictogram for a rocker or a button, drawn about (0, 0) at a height of 8 mm. Registered by @icon('name')."""
    def keep(f):
        ICONS[name] = f
        return f
    return keep


@icon('light')
def _(c, k):
    c.ring(0, 0, 1.3, 1.9, k)
    for i in range(8):
        c.tick(45 * i, 2.6, 3.9, .7, k)


@icon('horn')
def _(c, k):
    c.shape([np.array([(-3.8, -.8), (-1.2, -.8), (2.6, -2.6), (2.6, 2.6), (-1.2, .8), (-3.8, .8)])], k)
    c.band(1.2, 0, 2.8, 3.4, 55, 125, k)


@icon('pump')
def _(c, k):
    c.ring(0, 0, 1.9, 2.6, k)
    c.rect(2.6, 1.6, 3.4, 1.2, k)
    c.shape([np.array([(-.9, -1.), (1.2, 0), (-.9, 1.)])], k)


@icon('blower')
def _(c, k):
    for i in range(3):
        a = np.radians(np.linspace(0, 80, 8) + 120 * i)
        c.shape([np.concatenate([[(0, 0)], np.stack([3.4 * np.cos(a) * np.linspace(.5, 1, 8), 3.4 * np.sin(a) * np.linspace(.5, 1, 8)], 1)])], k)
    c.disc(0, 0, .8, k)


@icon('anchor')
def _(c, k):
    c.ring(0, 2.8, .5, 1.1, k)
    c.rect(0, -.4, .7, 5.4, k)
    c.rect(0, 1.1, 3.2, .7, k)
    c.band(0, 0, 2.7, 3.4, 100, 260, k)


@icon('nav')
def _(c, k):
    c.shape([np.array([(-3.6, -1.4), (3.6, -1.4), (2.4, -3.), (-2.6, -3.)])], k)
    c.rect(-.2, .6, .6, 4., k)
    c.disc(-.2, 3., .9, k)


@icon('wiper')
def _(c, k):
    c.band(0, -3., 5., 5.7, -48, 48, k)
    c.line([(0, -3), (2.6, 1.8)], .7, k)
    c.disc(0, -3, .8, k)


@icon('fridge')
def _(c, k):
    c.rect(0, 0, 4.2, 6.6, k, .6, line=.6)
    c.rect(0, 1.2, 4.2, .6, k)
    c.rect(-1.1, -.8, .5, 1.6, k)


@icon('usb')
def _(c, k):
    c.rect(0, 0, 6., 3.4, k, .5, line=.6)
    c.rect(0, .35, 4., .9, k)


@icon('up')
def _(c, k):
    c.shape([np.array([(-1.8, -1), (1.8, -1), (0, 1.6)])], k)


@icon('down')
def _(c, k):
    c.shape([np.array([(-1.8, 1), (0, -1.6), (1.8, 1)])], k)


@icon('tabs')
def _(c, k):
    c.rect(0, 1.6, 6.4, .8, k)
    c.shape([np.array([(-3., .6), (3., .6), (3., -.2), (-3., -2.4)])], k)


def rocker(w=.0225, h=.044, mark=None, kind='sealed', state=0, lit=False):
    """sealed: black marine rocker with a pictogram and a lens. concave: ivory cap in a black frame (Apache)."""
    g = Geo()
    lean = rot('x', 9 * (state or -1))
    if kind == 'concave':
        g.add(rbox(w, h, .004, 'plastic_black', .0015, .001, 2))
        q = [(-h * .44, 0), (h * .44, 0), (h * .44, .0095, .0012), (h * .10, .0052, .02), (-h * .10, .0052, .02), (-h * .44, .0095, .0012)]
        body = sweep(outline(q, 0., 3), [(-w * .42, 0, 0), (w * .42, 0, 0)], 'plastic_ivory', up=(0, 0, 1))
        return g.add(body.moved(rot('z', 0)), move(z=.0035) @ rot('x', 4 * (state or -1)))
    g.add(rbox(w, h, .0022, 'plastic_black', .0025, .0008, 2))
    q = [(-h * .46, 0), (h * .46, 0), (h * .46, .0060, .002), (.0, .0098, .03), (-h * .46, .0060, .002)]
    g.add(sweep(outline(q, 0., 3), [(-w * .43, 0, 0), (w * .43, 0, 0)], 'plastic_satin_black', up=(0, 0, 1)), move(z=.0016) @ lean)
    if mark and near():
        tint = '#ffb347' if lit else '#e9eceb'
        g.add(printed(f'rocker_{mark}_{int(lit)}', .012, .012, lambda c: ICONS[mark](c, tint), mat='plastic_label_clear'), move(0, h * .20, .0016 + .0092) @ lean)
        g.add(rbox(.0055, .0028, .0006, 'light_red' if lit else 'glass_lamp', .001, .0003, 1), move(0, -h * .24, .0100) @ lean)
    return g


def push(d=.022, kind='flat', cap='plastic_red', ring='chrome', depth=None):
    """flat: cap in a ring. mushroom: large anodised cap that stands proud. steel: vandal proof button, ring light."""
    r = d / 2
    if kind == 'mushroom':
        h = depth or .018
        g = lathe([(r * .74, 0), (r * .74, h * .36)], 'alloy_anodised_black', 24)
        g.add(lathe([(r * .96, h * .30), (r, h * .36, .0006), (r, h * .84, .0022), (r * .9, h, .0018), (0, h * 1.04)], cap, 28, pseg=4))
        return g
    if kind == 'steel':
        g = lathe([(r, 0), (r, .0024, .0014), (r * .80, .0030, .0006), (r * .76, .0022)], 'alloy_machined', 28)
        g.add(lathe([(r * .77, .0021), (r * .66, .0021)], cap if cap.startswith('light') else 'light_white', 28))
        g.add(lathe([(r * .66, .0016), (r * .66, .0028, .0006), (r * .3, .0032), (0, .0032)], 'alloy_machined', 28, smooth=20))
        return g
    h = depth or .006
    g = lathe([(r, 0), (r, h * .55, .001), (r * .84, h * .8, .001), (r * .76, h * .5)], ring, 24)
    return g.add(lathe([(r * .74, h * .2), (r * .74, h * 1.05, .0014), (0, h * 1.12)], cap, 24))


def lamp(d=.010, colour='red', collar='plastic_satin_black', dome=.45):
    """Pilot lamp or LED with collar. As a node with its own signal use lamp_node()."""
    r = d / 2
    g = lathe([(r * 1.45, 0), (r * 1.45, r * .5, r * .25), (r * 1.02, r * .62, r * .2), (r * .98, r * .2)], collar, 18, pseg=2)
    return g.add(_lens(r, colour, dome))


def _lens(r, colour, dome):
    p = [(r * math.cos(math.radians(a)), r * .4 + r * 2 * dome * math.sin(math.radians(a))) for a in np.linspace(0, 90, 6)]
    return lathe([(r, 0), *p], f'light_{colour}', 16, smooth=70)


def lamp_node(node, signal, at, d=.010, colour='red', collar='plastic_satin_black', dome=.45):
    """Collar in `node`, lens as node lamp_<signal> that the game switches."""
    r = d / 2
    node.add(lathe([(r * 1.45, 0), (r * 1.45, r * .5, r * .25), (r * 1.02, r * .62, r * .2), (r * .98, r * .2)], collar, 18, pseg=2), at)
    q = node.child(f'lamp_{signal}', at)
    q.add(_lens(r, colour, dome))
    return q


def mercury_mark(c, x, y, r, ink, line=.45):
    """Round engine maker's mark of our own drawing: an M with a wave in a ring."""
    c.ring(x, y, r - line, r, ink)
    k = r * .56
    c.line([(x - k, y - k * .55), (x - k * .45, y + k * .8), (x + k * .05, y - k * .15), (x + k * .62, y + k * .8), (x + k * .95, y - k * .55)], r * .22, ink)
    for i in range(2):
        c.line([(x - r * .72, y - r * (.42 + .22 * i)), (x - r * .1, y - r * (.36 + .22 * i)), (x + r * .55, y - r * (.50 + .22 * i))], r * .10, ink)


def key(kind='mercury', turn=0., lanyard=False):
    """mercury: black stepped lock with a nut and the black engine key in it. barrel: chrome lock with a flat key."""
    g = Geo()
    if kind == 'mercury':
        g.add(nut(.0335, .0045, 'plastic_satin_black', .026))
        g.add(lathe([(.0145, .001), (.0145, .0085, .0012), (.0120, .0095, .0006), (.0120, .0130, .0012), (.0098, .0138, .0005), (.0098, .0165, .0014), (.0040, .0172)], 'plastic_satin_black', 26, pseg=2))
        body = Geo()
        body.add(lathe([(.0052, .014), (.0052, .0235, .0008), (.0040, .0242)], 'plastic_satin_black', 14))
        bow = outline([(-.0062, 0, .002), (.0062, 0, .002), (.0122, .013, .007), (.0100, .030, .009), (-.0100, .030, .009), (-.0122, .013, .007)], 0., 5)
        body.add(sheet(bow, 'plastic_satin_black', .0086, .0028, 3, back=True), move(0, 0, .0043) @ np.eye(4))
        if near():
            body.add(printed('key_mark', .014, .014, lambda c: mercury_mark(c, 0, 0, 6., '#8d9194', .5)), move(0, .017, .0044))
        fob = Geo()
        for c in body.chunks[1:]:
            fob.chunks.append(c)
        g.add(Geo(body.chunks[:1]), rot('z', turn))
        g.add(fob, rot('z', turn) @ move(z=.022) @ rot('x', 90) @ rot('y', 0))
    else:
        g.add(lathe([(.0125, 0), (.0125, .0030, .0012), (.0098, .0060, .0014), (.0092, .0110, .0012), (.0030, .0114)], 'chrome', 24, pseg=3))
        bow = outline([(-.0016, 0), (.0016, 0), (.0020, .008), (.0105, .012, .005), (.0105, .026, .006), (-.0105, .026, .006), (-.0105, .012, .005), (-.0020, .008)], 0., 4)
        g.add(sheet(bow, 'alloy_brushed', .0018, .0005, 1, holes=[circle(.0032, 12, 0, .0205)], back=True), rot('z', turn) @ move(z=.010) @ rot('x', 90) @ move(z=.0009))
    if lanyard:
        t = np.linspace(0, 1, 90)
        a = t * 2 * math.pi * 14
        p = np.stack([.006 * np.cos(a), -.03 - .10 * t + .006 * np.sin(a) * .3, .030 + .006 * np.sin(a) + .01 * np.sin(t * 3)], 1)
        g.add(tube(p, .0014, 'fabric_webbing_red', 6))
    return g


def breaker(amps=10, w=.0):
    """Push-to-reset breaker with its rating on the cap."""
    g = lathe([(.0078, 0), (.0078, .0022, .0008), (.0060, .0030, .0006), (.0056, .0020)], 'plastic_satin_black', 20, pseg=2)
    g.add(lathe([(.0046, .001), (.0046, .0072, .0010), (0, .0074)], 'plastic_black', 16))
    return g.add(printed(f'breaker_{amps}', .009, .009, lambda c: c.text(str(amps), 0, 0, 3.4, '#f0f0ee', 'narrowb')), move(z=.0075))


def knob(d=.030, kind='knurled', mat='plastic_satin_black', h=None, line='#f4f4f2'):
    """knurled: round knob with fine grip. wing: pointer knob. Pointer up."""
    r, h = d / 2, h or d * .55
    if kind == 'wing':
        g = lathe([(r, 0), (r, h * .28, .001), (r * .8, h * .36)], mat, 28)
        q = outline([(-r * .28, -r * .95, r * .2), (r * .28, -r * .95, r * .2), (r * .20, r * .98, r * .12), (-r * .20, r * .98, r * .12)], 0.)
        g.add(sheet(q, mat, h * .75, .0012, 3), move(z=h))
        return g.add(sheet(rect(.0012, r * .9, 0, 1, 0, r * .42), 'plastic_white', .0002, 0.), move(z=h + .0002))
    n = segs(72, 18)
    t = np.linspace(0, 2 * math.pi, n + 1)
    k = r * (1 - .022 * (np.arange(n + 1) % 2))
    P = np.stack([np.stack([k * np.cos(t), k * np.sin(t), 0 * t + z], 1) for z in (0, h * .86)])
    N = np.stack([np.stack([np.cos(t), np.sin(t), 0 * t], 1)] * 2)
    g = chunk(mat, P, N, np.zeros((2 * (n + 1), 2)), grid_faces(2, n + 1))
    return g.add(lathe([(r * .985, h * .86), (r * .94, h, .0010), (r * .80, h, .0004), (r * .78, h * .97), (0, h * .97)], mat, 36))


def plate(w, h, mat='carbon', screws=4, r=.006, t=.003, screw_d=.0075, inset=.010, kind='pan', screw_mat='chrome', shape=None, holes=()):
    """Switch plate lying on the panel, face at w = t, with a screw in every corner (4) or also between them (6)."""
    g = sheet(shape or rect(w, h, r), mat, t, min(.0008, t * .4), 2, holes=holes).moved(move(z=t))
    xs = [-w / 2 + inset, w / 2 - inset] + ([0] if screws == 6 else [])
    for x in xs if screws else []:
        for y in (-h / 2 + inset, h / 2 - inset):
            g.add(screw(screw_d, kind, screw_mat), move(x, y, t) @ rot('z', 37 + 1900 * x + 700 * y))
    return g
