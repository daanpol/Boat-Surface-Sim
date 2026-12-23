"""Project paths for hz scripts.

    hz.paths.ROOT       the Stunts Horizon project folder (HZ)
    hz.paths.ASSETS     HZ/assets
    hz.paths.TEXTURES   HZ/assets/textures        (CC0 texture sets, read-only for most builders)
    hz.paths.GENERATED  HZ/assets/models/generated
    hz.paths.TMP        scratch folder for previews, logs, bakes in progress (env HZ_TMP)

    hz.paths.texture('asphalt_01/asphalt_01_color.jpg')  -> absolute path inside TEXTURES (or an absolute path as-is)
    hz.paths.generated("cars", "gt86.glb")                -> HZ/assets/models/generated/cars/gt86.glb (path only)
    hz.paths.tmp('previews', 'wheel.png')                 -> <TMP>/previews/wheel.png (parent dir created)
"""
import os
import tempfile
from pathlib import Path

LIB = Path(__file__).resolve().parent.parent            # tools/blender/lib
TOOLS = LIB.parent                                      # tools/blender
ROOT = Path(os.environ.get('HZ_ROOT') or TOOLS.parent.parent).resolve()
ASSETS = ROOT / 'assets'
TEXTURES = ASSETS / 'textures'
MODELS = ASSETS / 'models'
GENERATED = MODELS / 'generated'
BLENDER_DATAFILES = None  # filled lazily by studio_hdri()


def _default_tmp():
    env = os.environ.get('HZ_TMP')
    if env:
        return Path(env)
    scratch = Path(tempfile.gettempdir()) / 'claude' / 'G--My-Drive-Claude-Personal-Stunts' / \
        'da50f2a4-fb57-4bad-ad86-f40cbe8b6e9f' / 'scratchpad'
    if scratch.exists():
        return scratch / 'hz'
    return Path(tempfile.gettempdir()) / 'hz-blender'


TMP = _default_tmp()


def ensure_parent(p):
    p = Path(p)
    p.parent.mkdir(parents=True, exist_ok=True)
    return p


def tmp(*parts):
    """Path inside the scratch folder; parent directories are created."""
    return ensure_parent(TMP.joinpath(*parts))


def generated(*parts):
    """Path inside HZ/assets/models/generated (nothing is created; hz.export creates the folder on write)."""
    return GENERATED.joinpath(*parts)


def texture(rel):
    """Resolve a texture path: absolute paths are returned unchanged, others are relative to HZ/assets/textures."""
    p = Path(rel)
    if p.is_absolute():
        return p
    return TEXTURES / p


def studio_hdri(name='studio'):
    """Path of one of Blender's bundled CC0 Poly Haven HDRIs: studio, city, courtyard, forest, interior, night,
    sunrise, sunset (datafiles/studiolights/world/<name>.exr)."""
    import bpy
    base = Path(bpy.utils.system_resource('DATAFILES')) / 'studiolights' / 'world'
    p = base / f'{name}.exr'
    if not p.exists():
        raise FileNotFoundError(f'no bundled HDRI {name!r} in {base}')
    return p
