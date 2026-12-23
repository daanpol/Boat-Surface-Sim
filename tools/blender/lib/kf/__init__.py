"""kf - the KEEL fleet library on top of hz (Blender 5.2, headless, through tools/blender/run.mjs).

    import kf
    old = kf.legacy.load('cat')            the KEEL 41 mesh: sections, feature lines, pivots
    kf.fair                                fair curves and section surfaces (plain numpy)
    kf.skin                                meshes of them: exact openings, panel gaps, lids, pads, sweeps
    kf.livery, kf.bake                     unique unwrap, vector artwork, occlusion
    kf.view                                previews, zebra, comparison with photos, deviation
    kf.station                             driver reach and clearance from station.json
    kf.pack                                levels of detail, export, tools/pack-glb.mjs

See tools/blender/README-kf.md. All coordinates are hull-local metres (x starboard, y up, z aft).
"""
import hz  # noqa: F401
from . import bake, core, fair, legacy, livery, pack, photos, skin, station, view  # noqa: F401
from .core import Mesh, hull, material, quality, to_hull  # noqa: F401
