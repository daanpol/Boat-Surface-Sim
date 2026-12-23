"""Print a GLB's nodes (with extras), triangle counts, materials, textures, extensions and size, plus problems
that would hurt in the game (default material names, missing tangents with normal maps, Draco, bad names).

    node tools/blender/run.mjs info -- assets/models/generated/test/wheel.glb [--max-tris 300000] [--json out.json]

Pure parsing: no Blender scene is touched (fast, ~1 s).
"""
import json
from pathlib import Path

import hz
from hz import export, paths

ap = hz.parser('inspect a GLB')
ap.add_argument('glb')
ap.add_argument('--max-tris', type=int)
ap.add_argument('--json')
a = ap.parse()
p = Path(a.glb)
if not p.is_absolute():
    p = paths.ROOT / p
info = export.glb_info(p)
export.print_info(info)
problems = export.check(info, max_tris=a.max_tris)
for pr in problems:
    hz.warn(pr)
if a.json:
    Path(a.json).write_text(json.dumps(info, indent=2))
hz.result(glb=p, mb=round(info['bytes'] / 1e6, 2), tris=info['tris'], problems=problems)
