"""Shared ground of the soft kit: detail levels, names of finishes, the part wrapper and the few
helpers that belong to kf.core. While kf.core is not there yet the stand-ins below keep this kit
usable on its own; they disappear by themselves."""
import functools
import math

from mathutils import Matrix, Vector

try:
    from kf.core import hull, material, to_hull  # noqa: F401
except ImportError:
    import bpy
    from hz import materials as _hz

    SURFACES = ('paint carbon teak mahogany leather rubber chrome alloy glass gelcoat nonskid fabric plastic '
                'screen light skin suit').split()

    def hull(x, y, z):
        """Hull-local simulator metres (x starboard, y up, z aft) to Blender axes."""
        return Vector((x, -z, y))

    def to_hull(v):
        return (v[0], v[2], -v[1])

    def material(name, color='#808080', roughness=.5, metallic=0., **extra):
        """The first call of a name defines the finish, later calls reuse it."""
        known = bpy.data.materials.get(name)
        if known:
            return known
        if name.split('_')[0] not in SURFACES:
            raise ValueError('unknown surface in material name ' + name)
        return _hz.pbr(name, color, metallic, roughness, **extra)


# Largest distance between a drawn facet and the true curve, in metres.
# Close parts are seen from 0.4 m, where one pixel is about 0.4 mm.
TOLERANCE = {'near': .00016, 'mid': .0005, 'far': .0014}


class Detail:
    """Segment counts of one detail level, so all parts share one density."""

    def __init__(self, name):
        if name not in TOLERANCE:
            raise ValueError('detail is near, mid or far, not ' + str(name))
        self.name, self.tol = name, TOLERANCE[name]
        self.near = name == 'near'
        self.far = name == 'far'

    def sides(self, radius, least=None, most=96):
        least = least or {'near': 8, 'mid': 6, 'far': 5}[self.name]
        step = 2 * math.acos(max(-1., 1 - self.tol / max(radius, self.tol)))
        return int(min(most, max(least, math.ceil(2 * math.pi / step))))

    def arc(self, radius, angle=math.pi / 2):
        """Steps along an arc. Small edge radii keep two steps close by and one further away."""
        least = 2 if radius >= {'near': .0011, 'mid': .0025, 'far': 1.}[self.name] else 1
        return max(least, math.ceil(self.sides(radius, 4) * abs(angle) / (2 * math.pi)))

    def pick(self, near, mid, far):
        return {'near': near, 'mid': mid, 'far': far}[self.name]


def detail_of(d):
    return d if isinstance(d, Detail) else Detail(d)


def frame(origin, out=(0, 0, 1), forward=(0, 1, 0)):
    """Placement matrix: local Z points along `out`, local Y as close to `forward` as possible."""
    z = Vector(out).normalized()
    y = Vector(forward)
    y = y - z * y.dot(z)
    if y.length < 1e-6:
        y = z.orthogonal()
    y.normalize()
    x = y.cross(z)
    m = Matrix((x, y, z)).transposed().to_4x4()
    m.translation = Vector(origin)
    return m


PARTS = {}


def part(build):
    """Turn build(shell, detail, ...) into a maker of one mesh object and register it for the contact sheet.

    thing(detail='near', name=None, ...) -> object      origin at the mount, +Z out of the surface, +Y to the bow
    thing.shell(detail='near', ...) -> Shell            to join many parts into one mesh:
                                                        shell.join(thing.shell(), frame(point, normal))
    """
    from .shell import Shell

    def shell(*a, detail='near', **kw):
        s = Shell()
        build(s, detail_of(detail), *a, **kw)
        return s

    @functools.wraps(build)
    def make(*a, detail='near', name=None, **kw):
        return shell(*a, detail=detail, **kw).object(name or build.__name__)
    make.shell = shell
    PARTS[build.__name__] = make
    return make


def finish(key):
    """Material of the kit by short key, see FINISHES. A full material name or a material passes through."""
    if not isinstance(key, str):
        return key
    if key in FINISHES:
        name, color, roughness, metallic = FINISHES[key]
        return material(name, color, roughness, metallic)
    return material(key)


# Finishes most boats need. A builder may define a name first with another
# colour through kf.core.material; the first definition wins.
FINISHES = {
    'chrome': ('chrome', '#d6d7d8', .05, 1.),
    'steel': ('alloy_polished', '#cfd0d0', .14, 1.),
    'alloy': ('alloy_brushed', '#b9bcc0', .32, 1.),
    'black_alloy': ('alloy_anodised_black', '#17181a', .38, .9),
    'exhaust': ('alloy_cast_soot', '#2b2622', .7, .6),
    'black': ('plastic_black', '#1a1b1d', .5, 0.),
    'gloss_black': ('plastic_gloss_black', '#0c0c0e', .1, 0.),
    'rubber': ('rubber_black', '#161617', .72, 0.),
    'slot': ('rubber_slot', '#070708', .9, 0.),
    'gasket': ('rubber_gasket', '#1b1b1c', .62, 0.),
    'carbon': ('carbon', '#16181b', .3, 0.),
    'gelcoat': ('gelcoat', '#efede6', .15, 0.),
    'glass': ('glass', '#dfe6e4', .03, 0.),
    'smoke': ('glass_smoke', '#4a4a44', .05, 0.),
    'lamp': ('glass_lamp', '#eef2f4', .05, 0.),
    'glass_edge': ('plastic_gloss_glass_edge', '#7fa79a', .12, 0.),
    'red_plastic': ('plastic_red', '#b3161c', .4, 0.),
    'mirror': ('glass_mirror', '#c9ced2', .02, 1.),
    'red_light': ('light_red', '#b3131a', .25, 0.),
    'green_light': ('light_green', '#0c7f4a', .25, 0.),
    'white_light': ('light_white', '#f3f1e6', .3, 0.),
    'thread': ('fabric_braid_thread', '#c9ccd0', .7, 0.),
    'webbing': ('fabric_webbing', '#17181a', .75, 0.),
    'vinyl_white': ('leather_vinyl_white', '#e6e3da', .46, 0.),
    'vinyl_black': ('leather_vinyl_black', '#202226', .5, 0.),
    'vinyl_grey': ('leather_vinyl_grey', '#6f7276', .5, 0.),
    'vinyl_blue': ('leather_vinyl_blue', '#2f9fee', .45, 0.),
    'leather_twill_black': ('leather_twill_black', '#1c1e24', .55, 0.),
    'foam': ('rubber_eva_black', '#1c1f24', .85, 0.),
    'eva_line': ('rubber_eva_grey', '#8b9096', .85, 0.),
    'teak': ('teak', '#a5835a', .62, 0.),
    'mahogany': ('mahogany', '#7a3516', .2, 0.),
    'caulk': ('rubber_caulk', '#15140f', .7, 0.),
    'nonskid': ('nonskid_diamond', '#dfddd5', .6, 0.),
    'carpet': ('fabric_carpet_grey', '#6e6c70', .95, 0.),
    'binding': ('fabric_weave_grey', '#4c4c50', .85, 0.),
    'alcantara': ('leather_alcantara_black', '#1a1a1c', .92, 0.),
    'textile': ('fabric_weave_seat', '#77766f', .9, 0.),
}
