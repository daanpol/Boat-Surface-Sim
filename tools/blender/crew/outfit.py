"""Builds the people of KEEL: one GLB per outfit.

    node tools/blender/run.mjs tools/blender/crew/outfit.py -- offshore [more outfits] [--draft]

Everything is made in the rest pose of the figure and then settled in the driving pose of a boat that uses the outfit.
That pose becomes the bind pose of the skin: folds sit where they belong and the game only bends a figure a little.
The raw GLB goes through tools/pack-glb.mjs to assets/crew/<outfit>.glb.
"""
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE / 'gear')]

import bpy  # noqa: E402
import numpy as np  # noqa: E402

import figure  # noqa: E402
import garment  # noqa: E402
import hz  # noqa: E402
import wardrobe  # noqa: E402

ROOT = HERE.parents[2]


def bind_here(fig):
    """Make the current pose the rest pose of the armature. All meshes must have been settled in it."""
    hz.scene.select([fig.armature])
    bpy.ops.object.mode_set(mode='POSE')
    bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode='OBJECT')


def skin_to(fig, obj):
    obj.parent = fig.armature
    m = obj.modifiers.new('crew', 'ARMATURE')
    m.object = fig.armature


def export(fig, objs, name, shares):
    raw = hz.paths.tmp('crew', 'raw', name + '.glb')
    for o in objs:
        skin_to(fig, o)
        if shares:
            hz.scene.props(o, lods=list(shares))
    fig.armature['outfit'] = name
    hz.export.export_glb(raw, [fig.armature], tangents=False, apply_modifiers=False, vertex_colors='ACTIVE',
                         export_skins=True, export_influence_nb=4, export_def_bones=False, export_rest_position_armature=True,
                         copyright='KEEL. Body: Human Base Meshes, Blender Studio, CC0')
    out = ROOT / 'assets' / 'crew' / (name + '.glb')
    done = subprocess.run(['node', str(ROOT / 'tools' / 'pack-glb.mjs'), str(raw), str(out), '--error', '0.08',
                           '--colour', '84', '--data', '84', '--normal', '88'], capture_output=True, text=True, cwd=ROOT)
    print(done.stdout[-3000:], done.stderr[-2000:], flush=True)
    if done.returncode:
        hz.fail('pack-glb failed')
    return out


def build(name, draft):
    hz.scene.reset()
    spec = wardrobe.OUTFITS[name]
    fig = figure.load()
    fig.bind()
    fig.pose(figure.game_pose('--boat', spec['boat'], '--both'))
    objs = spec['make'](fig, draft)
    for o in (fig.body, fig.eye_l, fig.eye_r, *fig.__dict__.get('surfaces', {}).values()):
        hz.scene.delete(o)
    bpy.context.view_layer.update()
    bind_here(fig)
    return export(fig, objs, name, (.34, .09))


def main():
    p = hz.parser('build crew outfits')
    p.add_argument('names', nargs='+')
    p.add_argument('--draft', action='store_true', help='no cloth simulation, no baking')
    a = p.parse()
    made = [str(build(n, a.draft)) for n in a.names]
    hz.result(made=made)


main()
