"""hz - the Stunts Horizon Blender asset library (Blender 5.2, run headless through tools/blender/run.mjs).

    import hz                                  # tools/blender/lib is put on sys.path by run.mjs
    hz.scene.reset()                           # empty metric scene
    obj = hz.mesh.revolve([(0, 0.1), (0.05, 0.1)], 64, axis='X', name='hub')
    mat = hz.materials.pbr('hub_alloy', '#c8c9cb', metallic=1, roughness=0.25)
    hz.materials.assign(obj, mat)
    hz.export.export_glb(hz.paths.generated('props', 'hub.glb'), [obj])
    hz.render.render_preview(hz.paths.tmp('previews', 'hub.png'), [obj])

Modules: paths, util, scene, shape2d, mesh, loft, hardsurface, uv, materials, textures, bake, lod, export, render,
validate, parts (parametric parts, e.g. hz.parts.wheel). See docs/blender-pipeline.md for conventions.
"""
from . import paths, util  # noqa: F401
from .util import log, warn, fail, result, script_args, parser, timer, gpu_slot  # noqa: F401
from . import scene, shape2d, mesh, hardsurface, loft, uv, materials, textures, bake, lod, export, render, validate  # noqa: F401,E402

__version__ = '1.0.0'
