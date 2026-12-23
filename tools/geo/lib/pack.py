"""Containers of the world files. The reader is src/world/pack.js, keep both in step.

A pack is: 'KWP1', uint32 length of the header, header JSON, then the sections, each gzip'd.
Header: {"sections": {name: {"at": offset, "size": bytes in the file, ...facts of the writer}}}

Heights travel as whole centimetres in a pyramid: every sample is predicted from its four
neighbours of the coarser level, and the rounded difference is stored. The prediction uses the
already rounded neighbours, so the error of every sample stays below half a step.
"""
import gzip, json, struct
import numpy as np


def write_pack(file, sections, **facts):
    """sections: {name: (bytes-like, facts)}"""
    head, body, at = {}, [], 0
    for name, (raw, more) in sections.items():
        data = gzip.compress(bytes(memoryview(raw).cast('B') if isinstance(raw, np.ndarray) else raw), 9, mtime=0)
        head[name] = {'at': at, 'size': len(data), **more}
        body.append(data)
        at += len(data)
    text = json.dumps({'sections': head, **facts}, separators=(',', ':')).encode()
    text += b' ' * (-(8 + len(text)) % 4)
    with open(file, 'wb') as f:
        f.write(b'KWP1' + struct.pack('<I', len(text)) + text + b''.join(body))
    return {name: h['size'] for name, h in head.items()}


def lattices(n):
    """Every pass of the pyramid, coarse to fine: (first row, first column, reach, kind)."""
    s = top_stride(n) // 2
    while s:
        yield s, s, s, 'x'          # centres, from the four diagonal neighbours
        yield 0, s, s, '+'          # edges, from the four straight neighbours
        yield s, 0, s, '+'
        s //= 2


def top_stride(n):
    top = 1
    while top < n - 1:
        top *= 2
    return top


def _predict(a, r, c, s, kind):
    n = len(a)
    up, left = np.abs(r - s), np.abs(c - s)
    down, right = np.where(r + s < n, r + s, up), np.where(c + s < n, c + s, left)
    if kind == 'x':
        total = a[np.ix_(up, left)] + a[np.ix_(up, right)] + a[np.ix_(down, left)] + a[np.ix_(down, right)]
    else:
        total = a[np.ix_(up, c)] + a[np.ix_(down, c)] + a[np.ix_(r, left)] + a[np.ix_(r, right)]
    return (total + 2) >> 2


def step_at(p, step, slope):
    return step + ((np.abs(p) * slope) >> 10)


def encode_heights(metres, step=2, slope=0):
    """Square grid of metres -> (residuals as bytes, facts, the heights the reader will see)."""
    want = np.round(np.nan_to_num(metres) * 100).astype(np.int64)
    n = len(want)
    assert want.shape == (n, n), 'the pyramid needs a square grid'
    got = np.zeros_like(want)
    top = top_stride(n)
    first = np.floor(want[::top, ::top] / step + .5).astype(np.int64)
    got[::top, ::top] = first * step
    out = [first.ravel()]
    for r0, c0, s, kind in lattices(n):
        r, c = np.arange(r0, n, 2 * s), np.arange(c0, n, 2 * s)
        p = _predict(got, r, c, s, kind)
        q = step_at(p, step, slope)
        k = np.floor((want[np.ix_(r, c)] - p) / q + .5).astype(np.int64)
        got[np.ix_(r, c)] = p + k * q
        out.append(k.ravel())
    k = np.concatenate(out)
    assert np.abs(k).max() < 32000, 'height step too small'
    zigzag = np.where(k < 0, -2 * k - 1, 2 * k).astype(np.uint16)
    planes = np.concatenate([(zigzag & 255).astype(np.uint8), (zigzag >> 8).astype(np.uint8)])
    return planes, {'n': n, 'step': step, 'slope': slope}, got.astype(np.float32) / 100


def decode_heights(planes, n, step, slope=0):
    """The reader of the page in Python, to stand things on exactly the ground that will be drawn."""
    low, high = planes[:n * n].astype(np.int64), planes[n * n:2 * n * n].astype(np.int64)
    zigzag = low | high << 8
    k = np.where(zigzag & 1, -((zigzag + 1) >> 1), zigzag >> 1)
    got, top, at = np.zeros((n, n), np.int64), top_stride(n), 0
    base = got[::top, ::top]
    base[...] = k[:base.size].reshape(base.shape) * step
    at = base.size
    for r0, c0, s, kind in lattices(n):
        r, c = np.arange(r0, n, 2 * s), np.arange(c0, n, 2 * s)
        p = _predict(got, r, c, s, kind)
        got[np.ix_(r, c)] = p + k[at:at + p.size].reshape(p.shape) * step_at(p, step, slope)
        at += p.size
    return got.astype(np.float32) / 100
