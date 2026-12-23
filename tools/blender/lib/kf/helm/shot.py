"""Pictures of helm parts and cockpits in Cycles, in daylight under a real sky.

    shot('gauges.png', eye=(0, .1, .5), look=(0, 0, 0), fov=40)       simulator axes, metres, vertical field in degrees
"""
import math
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix

import hz

from .geo import unit
from .node import TURN

SKIES = Path('G:/My Drive/Claude/Personal/Stunts/horizon/assets/hdri')       # CC0, only for previews
SKY = 'kloofendal_48d_partly_cloudy_puresky'


def sky(name=SKY, turn=0., strength=1., res='4k'):
    """Light the scene with a sky photograph. turn: degrees, moves the sun clockwise seen from above."""
    p = SKIES / name / f'{name}_{res}.hdr'
    if not p.exists():
        p = hz.paths.studio_hdri('courtyard')
    sc = bpy.context.scene
    w = sc.world = sc.world or bpy.data.worlds.new('sky')
    t = w.node_tree
    t.nodes.clear()
    env = t.nodes.new('ShaderNodeTexEnvironment')
    env.image = bpy.data.images.load(str(p), check_existing=True)
    m, c = t.nodes.new('ShaderNodeMapping'), t.nodes.new('ShaderNodeTexCoord')
    m.inputs['Rotation'].default_value = (0, 0, math.radians(turn))
    bg, out = t.nodes.new('ShaderNodeBackground'), t.nodes.new('ShaderNodeOutputWorld')
    bg.inputs['Strength'].default_value = strength
    for a, b in ((c.outputs['Generated'], m.inputs[0]), (m.outputs[0], env.inputs[0]), (env.outputs[0], bg.inputs[0]), (bg.outputs[0], out.inputs[0])):
        t.links.new(a, b)


def camera(eye, look, fov=40., roll=0.):
    """Look from eye to look. fov: vertical field of view in degrees."""
    cam = bpy.data.objects.get('helm_cam') or hz.scene.new_object('helm_cam', bpy.data.cameras.new('helm_cam'))
    e, w = np.asarray(eye, float), unit(np.asarray(eye, float) - np.asarray(look, float))
    u = unit(np.cross((0, 1, 0), w)) if abs(w[1]) < .999 else np.array([1., 0, 0])
    v = np.cross(w, u)
    c, s = math.cos(math.radians(roll)), math.sin(math.radians(roll))
    M = np.eye(4)
    M[:3, 0], M[:3, 1], M[:3, 2], M[:3, 3] = u * c + v * s, v * c - u * s, w, e
    cam.matrix_world = Matrix(TURN @ M)               # a camera looks along its own -Z: no turn back
    d = cam.data
    d.sensor_fit, d.angle, d.clip_start = 'VERTICAL', math.radians(fov), .005
    bpy.context.scene.camera = cam
    return cam


def shot(out, eye=None, look=None, fov=40., size=(1600, 1000), samples=96, roll=0., exposure=0., light=None, hide=()):
    """Render what is in the scene. light: arguments for sky(). Without `eye` the camera of the scene stays."""
    out = Path(out)
    sky(**(light or {}))
    if eye is not None:
        camera(eye, look, fov, roll)
    sc = bpy.context.scene
    r = sc.render
    r.resolution_x, r.resolution_y, r.resolution_percentage = *size, 100
    r.film_transparent = False
    r.image_settings.file_format, r.image_settings.quality = ('JPEG', 93) if out.suffix == '.jpg' else ('PNG', 90)
    hz.bake.cycles(sc, samples=samples, denoise=True)
    c = sc.cycles
    c.max_bounces, c.glossy_bounces, c.transparent_max_bounces, c.transmission_bounces = 8, 6, 24, 8
    c.sample_clamp_indirect = 8
    sc.view_settings.view_transform = 'AgX'
    sc.view_settings.look = 'AgX - Medium High Contrast'
    sc.view_settings.exposure = exposure
    out.parent.mkdir(parents=True, exist_ok=True)
    r.filepath = str(out)
    for o in hide:
        o.hide_render = True
    with hz.gpu_slot(), hz.timer(f'shot {out.name}'):
        bpy.ops.render.render(write_still=True)
    for o in hide:
        o.hide_render = False
    return out
