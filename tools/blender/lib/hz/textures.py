"""Procedural texture authoring with numpy (fast, deterministic) and image I/O.

Arrays are float32, values 0..1, shape (H, W) for grey or (H, W, C) for colour, row 0 = TOP of the image
(numpy convention). Blender images store rows bottom-up; to_image()/from_image() flip for you.

    to_image(arr, name, colorspace='Non-Color', path=None)   -> bpy Image (saved as PNG when path is given, packed otherwise)
    from_image(img) -> (H, W, 4) array
    save_png(arr, path, colorspace='Non-Color', depth=8)      write a PNG (sRGB arrays: colorspace='sRGB')
    load(path) -> (H, W, 4) array
    fbm(w, h, scale=8, octaves=5, persistence=0.5, seed=0)     tileable fractal value noise 0..1
    blur(a, sigma_px, wrap=(True, True))                      separable gaussian
    height_to_normal(height_m, texel_m, wrap=(True, True))    OpenGL (glTF) tangent-space normal map from heights in metres
    normal_to_height-free helpers: combine_normals(a, b)      detail-normal blend (UDN)
    pack_orm(ao, roughness, metallic) -> (H, W, 3)            glTF occlusion/roughness/metallic packing
    text_mask(text, size=0.05, ppm=2000, font=None)          anti-aliased text coverage at a metric size (Blender render)
    paste(dst, src, cx, cy, wrap_x=True, mode='max')          composite a small array into a big one (centre in pixels)
    resample(a, new_w, new_h)                                 bilinear resize
    remap(a, lo, hi), smoothstep(e0, e1, x)
"""
import math
import os
from pathlib import Path

import bpy
import numpy as np

from . import paths
from .util import fail, log


def to_image(arr, name, colorspace='Non-Color', path=None, float_buffer=False, depth=8):
    a = np.asarray(arr, dtype=np.float32)
    if a.ndim == 2:
        a = np.repeat(a[:, :, None], 3, axis=2)
    h, w, c = a.shape
    if c == 3:
        a = np.concatenate([a, np.ones((h, w, 1), np.float32)], axis=2)
    elif c == 1:
        a = np.concatenate([np.repeat(a, 3, axis=2), np.ones((h, w, 1), np.float32)], axis=2)
    img = bpy.data.images.get(name)
    if img is not None and (img.size[0] != w or img.size[1] != h):
        bpy.data.images.remove(img)
        img = None
    if img is None:
        img = bpy.data.images.new(name, w, h, alpha=True, float_buffer=float_buffer)
    img.colorspace_settings.name = colorspace
    img.pixels.foreach_set(np.ascontiguousarray(a[::-1]).ravel())
    if path is not None:
        p = paths.ensure_parent(path)
        img.filepath_raw = str(p)
        img.file_format = 'PNG'
        if depth == 16:
            _save_16bit(img, p)
        else:
            img.save()
        img.filepath = str(p)
        img.reload() if depth == 16 else None
    else:
        img.pack()
    return img


def _save_16bit(img, p):
    scene = bpy.context.scene
    s = scene.render.image_settings
    old = (s.file_format, s.color_depth, s.color_mode)
    view = scene.view_settings.view_transform
    try:
        s.file_format = 'PNG'
        s.color_depth = '16'
        s.color_mode = 'RGBA'
        scene.view_settings.view_transform = 'Standard'
        img.save_render(str(p), scene=scene)
    finally:
        s.file_format, s.color_depth, s.color_mode = old
        scene.view_settings.view_transform = view


def from_image(img):
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    return px.reshape(h, w, 4)[::-1].copy()


def load(path, colorspace='Non-Color'):
    img = bpy.data.images.load(str(paths.texture(path)), check_existing=False)
    img.colorspace_settings.name = colorspace
    a = from_image(img)
    bpy.data.images.remove(img)
    return a


def save_png(arr, path, colorspace='Non-Color', depth=8):
    name = '_hz_save_' + Path(path).stem
    img = to_image(arr, name, colorspace=colorspace, path=path, depth=depth)
    log(f'wrote {path}')
    return img


def remap(a, lo, hi):
    return lo + (hi - lo) * np.asarray(a)


def smoothstep(e0, e1, x):
    t = np.clip((np.asarray(x) - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def value_noise(w, h, cells_x, cells_y=None, seed=0):
    """Tileable value noise (H, W) in 0..1 with cells_x x cells_y lattice cells."""
    cells_y = cells_y or max(1, round(cells_x * h / w))
    rng = np.random.default_rng(seed)
    lat = rng.random((cells_y, cells_x), dtype=np.float32)
    x = np.arange(w, dtype=np.float32) * cells_x / w
    y = np.arange(h, dtype=np.float32) * cells_y / h
    x0 = np.floor(x).astype(int)
    y0 = np.floor(y).astype(int)
    tx = x - x0
    ty = y - y0
    tx = tx * tx * (3 - 2 * tx)
    ty = ty * ty * (3 - 2 * ty)
    x0 %= cells_x
    y0 %= cells_y
    x1 = (x0 + 1) % cells_x
    y1 = (y0 + 1) % cells_y
    a = lat[np.ix_(y0, x0)]
    b = lat[np.ix_(y0, x1)]
    c = lat[np.ix_(y1, x0)]
    d = lat[np.ix_(y1, x1)]
    top = a + (b - a) * tx[None, :]
    bot = c + (d - c) * tx[None, :]
    return top + (bot - top) * ty[:, None]


def fbm(w, h, scale=8, octaves=5, persistence=0.5, seed=0, aspect=None):
    """Tileable fractal noise (H, W) normalised to 0..1. scale = lattice cells across the width at octave 0."""
    out = np.zeros((h, w), np.float32)
    amp = 1.0
    total = 0.0
    sy = aspect if aspect is not None else h / w
    for o in range(octaves):
        cx = int(scale * 2 ** o)
        cy = max(1, int(round(cx * sy)))
        out += amp * value_noise(w, h, cx, cy, seed + 101 * o)
        total += amp
        amp *= persistence
    out /= total
    lo, hi = out.min(), out.max()
    return (out - lo) / max(hi - lo, 1e-6)


def _gauss_kernel(sigma):
    r = max(1, int(math.ceil(sigma * 3)))
    x = np.arange(-r, r + 1, dtype=np.float32)
    k = np.exp(-(x * x) / (2 * sigma * sigma))
    return k / k.sum(), r


def blur(a, sigma, wrap=(True, True)):
    """Separable gaussian blur, sigma in pixels (x then y). wrap per axis (x, y)."""
    a = np.asarray(a, dtype=np.float32)
    if sigma <= 0:
        return a.copy()
    k, r = _gauss_kernel(sigma)
    out = a
    for axis, wr in ((1, wrap[0]), (0, wrap[1])):
        pad = [(0, 0)] * out.ndim
        pad[axis] = (r, r)
        p = np.pad(out, pad, mode='wrap' if wr else 'edge')
        acc = np.zeros_like(out)
        n = out.shape[axis]
        for i, kv in enumerate(k):
            sl = [slice(None)] * out.ndim
            sl[axis] = slice(i, i + n)
            acc += kv * p[tuple(sl)]
        out = acc
    return out


def height_to_normal(height_m, texel_m=(0.001, 0.001), wrap=(True, True), strength=1.0):
    """Tangent-space normal map (H, W, 3) in 0..1, OpenGL / glTF convention (+X = +U, +Y = +V = image up),
    from a height field in metres. texel_m = metres per pixel along U and V."""
    h = np.asarray(height_m, dtype=np.float32) * strength
    tx, ty = texel_m
    if wrap[0]:
        dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) / (2 * tx)
    else:
        dx = np.gradient(h, axis=1) / tx
    if wrap[1]:
        dy = (np.roll(h, 1, axis=0) - np.roll(h, -1, axis=0)) / (2 * ty)   # +V = up = previous row
    else:
        dy = -np.gradient(h, axis=0) / ty
    n = np.stack([-dx, -dy, np.ones_like(h)], axis=2)
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return n * 0.5 + 0.5


def combine_normals(base, detail):
    """Whiteout/UDN blend of two 0..1 encoded normal maps (H, W, 3)."""
    a = np.asarray(base)[..., :3] * 2 - 1
    b = np.asarray(detail)[..., :3] * 2 - 1
    n = np.stack([a[..., 0] + b[..., 0], a[..., 1] + b[..., 1], a[..., 2] * b[..., 2]], axis=-1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5


def resample(a, new_w, new_h):
    """Bilinear resize of a (H, W) or (H, W, C) array."""
    a = np.asarray(a, dtype=np.float32)
    h, w = a.shape[:2]
    ys = (np.arange(new_h, dtype=np.float32) + 0.5) * h / new_h - 0.5
    xs = (np.arange(new_w, dtype=np.float32) + 0.5) * w / new_w - 0.5
    y0 = np.clip(np.floor(ys).astype(int), 0, h - 1)
    x0 = np.clip(np.floor(xs).astype(int), 0, w - 1)
    y1 = np.clip(y0 + 1, 0, h - 1)
    x1 = np.clip(x0 + 1, 0, w - 1)
    fy = np.clip(ys - y0, 0, 1)
    fx = np.clip(xs - x0, 0, 1)
    if a.ndim == 3:
        fy = fy[:, None, None]
        fx = fx[None, :, None]
    else:
        fy = fy[:, None]
        fx = fx[None, :]
    top = a[y0][:, x0] * (1 - fx) + a[y0][:, x1] * fx
    bot = a[y1][:, x0] * (1 - fx) + a[y1][:, x1] * fx
    return top * (1 - fy) + bot * fy


def paste(dst, src, cx, cy, wrap_x=True, mode='max'):
    """Composite src into dst centred at pixel (cx, cy) (column, row; row 0 = top). mode 'max' | 'add' | 'over'.
    With wrap_x the paste wraps around horizontally (seamless around a revolution)."""
    h, w = src.shape[:2]
    H, W = dst.shape[:2]
    x0 = int(round(cx - w / 2))
    y0 = int(round(cy - h / 2))
    ys = slice(max(0, y0), min(H, y0 + h))
    sy = slice(ys.start - y0, ys.stop - y0)
    cols = np.arange(x0, x0 + w)
    if wrap_x:
        cols = cols % W
        keep = np.ones(w, bool)
    else:
        keep = (cols >= 0) & (cols < W)
    cols_k = cols[keep]
    region = dst[ys][:, cols_k]
    s = src[sy][:, keep]
    if mode == 'max':
        out = np.maximum(region, s)
    elif mode == 'add':
        out = region + s
    else:
        out = s
    dst[ys.start:ys.stop, cols_k] = out
    return dst


def pack_orm(ao=None, roughness=None, metallic=None, shape=None):
    ref = next(x for x in (ao, roughness, metallic) if x is not None and np.ndim(x) == 2) if shape is None else None
    hw = shape or ref.shape

    def ch(x, default):
        if x is None:
            return np.full(hw, default, np.float32)
        if np.ndim(x) == 0:
            return np.full(hw, float(x), np.float32)
        return np.asarray(x, np.float32)
    return np.stack([ch(ao, 1.0), ch(roughness, 0.5), ch(metallic, 0.0)], axis=2)


def text_mask(text, size=0.05, ppm=2000.0, font=None, pad=4, spacing=1.0):
    """Render `text` (Blender font size `size` in metres) with Workbench at `ppm` pixels per metre and return
    (coverage (H, W) 0..1 anti-aliased, (width_m, height_m) of the image). Text reads left to right, top row first.
    font = path to a .ttf/.otf, or None for Blender's built-in font. Use it for decals, signage and lettering
    painted straight into UV space."""
    from . import mesh as _mesh
    from . import scene as _scene
    probe = _mesh.text_mesh(text, size=size, depth=0.0, font=font, name='_hz_text_measure', spacing=spacing)
    lo, hi = _scene.bounds([probe])
    _scene.delete(probe)
    w_m, h_m = hi.x - lo.x, hi.y - lo.y
    cx, cy = (hi.x + lo.x) / 2, (hi.y + lo.y) / 2
    res_x = int(math.ceil(w_m * ppm)) + 2 * pad
    res_y = int(math.ceil(h_m * ppm)) + 2 * pad
    sc = bpy.data.scenes.new('_hz_text')
    try:
        cu = bpy.data.curves.new('_hz_text', 'FONT')
        cu.body = text
        cu.size = size
        cu.space_character = spacing
        cu.align_x = 'CENTER'
        cu.align_y = 'CENTER'
        if font:
            cu.font = bpy.data.fonts.load(str(font), check_existing=True)
        ob = bpy.data.objects.new('_hz_text', cu)
        sc.collection.objects.link(ob)
        cam_data = bpy.data.cameras.new('_hz_text_cam')
        cam_data.type = 'ORTHO'
        cam_data.sensor_fit = 'HORIZONTAL'
        cam_data.ortho_scale = res_x / ppm
        cam = bpy.data.objects.new('_hz_text_cam', cam_data)
        sc.collection.objects.link(cam)
        sc.camera = cam
        cam.location = (cx, cy, 1.0)
        r = sc.render
        r.engine = 'BLENDER_WORKBENCH'
        r.resolution_x, r.resolution_y, r.resolution_percentage = res_x, res_y, 100
        r.film_transparent = True
        r.image_settings.file_format = 'PNG'
        r.image_settings.color_mode = 'RGBA'
        sc.display.shading.light = 'FLAT'
        sc.display.shading.color_type = 'SINGLE'
        sc.display.shading.single_color = (1, 1, 1)
        sc.display.render_aa = '16'
        sc.view_settings.view_transform = 'Standard'
        out = paths.tmp('text', f'text_{os.getpid()}.png')
        r.filepath = str(out)
        bpy.ops.render.render(write_still=True, scene=sc.name)
        img = bpy.data.images.load(str(out))
        a = from_image(img)
        bpy.data.images.remove(img)
        return a[:, :, 3].copy(), (res_x / ppm, res_y / ppm)
    finally:
        for o in list(sc.objects):
            data = o.data
            bpy.data.objects.remove(o, do_unlink=True)
            if isinstance(data, bpy.types.Camera):
                bpy.data.cameras.remove(data)
            elif isinstance(data, bpy.types.Curve):
                bpy.data.curves.remove(data)
        bpy.data.scenes.remove(sc)
