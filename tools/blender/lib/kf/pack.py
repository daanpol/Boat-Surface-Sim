"""From Blender objects to the GLB the simulator loads.

    kf.pack.export(objs, 'assets/fleet/cat.glb', max_kb=1600, max_tris=60000)

Writes a raw GLB (PNG textures, exact normals, no compression) to the scratch folder and lets tools/pack-glb.mjs do the
rest: weld, levels of detail, meshopt, WebP. Object names become node names. Custom properties become extras:

    obj['lods'] = [.35, .08]        ask for <name>_LOD1 and <name>_LOD2 (or use kf.pack.lods(obj))
    obj['node_name'] = 'needle'     the final name of needle.003
    root['id'], root['length']      anything else is kept for the engine
"""
import json
import subprocess
from pathlib import Path

import hz

LODS = (.35, .08)


def lods(*objs, shares=LODS):
    """Ask the packer for levels of detail of these objects."""
    for o in objs:
        o['lods'] = list(shares)
    return objs


def root(name, **extras):
    """The top node of a boat file with its extras, for example root('cat', id='cat', length=10.3632, beam=3.048)."""
    return hz.scene.props(hz.scene.empty(name), **extras)


def export(objs, path, colour=86, data=92, normal=94, error=.05, max_texture=4096, max_kb=None, max_tris=None):
    """Export the objects with their children and pack them. Raises when a budget is missed.
    Returns {'bytes', 'triangles': [near, LOD1, LOD2], 'draws'}."""
    out = Path(path)
    out = out if out.is_absolute() else hz.paths.ROOT / out
    raw = hz.paths.tmp('kf-pack', out.stem + '-raw.glb')
    # Shared material maps come with the engine, tangents are made in the shader.
    hz.export.export_glb(raw, objs, tangents=False, images='AUTO', vertex_colors='ACTIVE', copyright='KEEL')
    options = {'colour': colour, 'data': data, 'normal': normal, 'error': error, 'max-texture': max_texture,
               'max-kb': max_kb, 'max-tris': max_tris}
    args = [str(v) for k, value in options.items() if value is not None for v in (f'--{k}', value)]
    run = subprocess.run(['node', str(hz.paths.ROOT / 'tools' / 'pack-glb.mjs'), str(raw), str(out), *args],
                         capture_output=True, text=True, encoding='utf8', cwd=hz.paths.ROOT)
    print(run.stdout, flush=True)
    if run.returncode:
        hz.fail(f'pack-glb.mjs: {run.stderr.strip() or run.returncode}')
    line = next(l for l in run.stdout.splitlines() if l.startswith('PACK_RESULT '))
    return json.loads(line[12:])
