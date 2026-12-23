"""Small utilities shared by all hz modules.

    log(*msg)                      print a '[hz]' line (flushed, so run.mjs streams it live)
    warn(*msg)                     print a '[hz] WARNING' line
    fail(msg)                      raise HZError(msg) (-> traceback -> run.mjs exits 1)
    script_args()                  list of command line args after '--'
    parser(description)            argparse.ArgumentParser that parses script_args() via .parse()
    result(**data)                 print 'HZ_RESULT {json}' (run.mjs echoes the last one)
    timer(label)                   context manager that logs elapsed time
    gpu_slot(slots=None)           cross-process semaphore around GPU renders/bakes (env HZ_GPU_SLOTS, default 3)
    color(c)                       '#rrggbb' / (r,g,b[,a]) in sRGB -> linear RGBA tuple for Blender sockets
    srgb_to_linear(x)              scalar sRGB -> linear
"""
import argparse
import contextlib
import json
import os
import sys
import time


class HZError(RuntimeError):
    pass


def log(*msg):
    print('[hz]', *msg, flush=True)


def warn(*msg):
    print('[hz] WARNING:', *msg, flush=True)


def fail(msg):
    raise HZError(msg)


def script_args():
    argv = sys.argv
    return argv[argv.index('--') + 1:] if '--' in argv else []


class _Parser(argparse.ArgumentParser):
    def parse(self):
        return self.parse_args(script_args())

    def error(self, message):  # raise instead of sys.exit(2) so run.mjs reports it as a failure
        raise HZError(f'argument error: {message}\n{self.format_usage()}')


def parser(description=''):
    return _Parser(description=description, prog=os.path.basename(sys.argv[sys.argv.index('--python') + 1])
                   if '--python' in sys.argv else 'script')


def _jsonable(v):
    if isinstance(v, dict):
        return {str(k): _jsonable(x) for k, x in v.items()}
    if isinstance(v, (list, tuple, set)):
        return [_jsonable(x) for x in v]
    if isinstance(v, (str, int, float, bool)) or v is None:
        return v
    if hasattr(v, '__fspath__'):
        return os.fspath(v).replace('\\', '/')
    try:
        return [float(x) for x in v]
    except Exception:
        return str(v)


def result(**data):
    print('HZ_RESULT ' + json.dumps(_jsonable(data)), flush=True)


@contextlib.contextmanager
def timer(label):
    t = time.perf_counter()
    try:
        yield
    finally:
        log(f'{label}: {time.perf_counter() - t:.2f}s')


_HELD = False


@contextlib.contextmanager
def gpu_slot(slots=None, timeout=3600.0, poll=0.25):
    """Hold one of N machine-wide GPU slots (file locks in <TMP>/locks) while rendering or baking, so ten parallel
    builders do not all hit the GPU at once. Locks are released automatically if the process dies.
    Inside another gpu_slot() of the same process it is free: wrap a series of pictures to queue only once."""
    global _HELD
    if _HELD:
        yield -1
        return
    from . import paths
    slots = int(slots or os.environ.get('HZ_GPU_SLOTS') or 3)
    lock_dir = paths.TMP / 'locks'
    lock_dir.mkdir(parents=True, exist_ok=True)
    deadline = time.time() + timeout
    waited = False
    while True:
        for i in range(slots):
            f = open(lock_dir / f'gpu{i}.lock', 'a+b')
            try:
                _lock(f)
            except OSError:
                f.close()
                continue
            if waited:
                log(f'gpu slot {i} acquired')
            _HELD = True
            try:
                yield i
            finally:
                _HELD = False
                try:
                    _unlock(f)
                finally:
                    f.close()
            return
        if not waited:
            log(f'waiting for a free GPU slot ({slots} busy)')
            waited = True
        if time.time() > deadline:
            fail('timed out waiting for a GPU slot')
        time.sleep(poll)


if os.name == 'nt':
    import msvcrt

    def _lock(f):
        f.seek(0)
        msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)

    def _unlock(f):
        f.seek(0)
        msvcrt.locking(f.fileno(), msvcrt.LK_UNLCK, 1)
else:
    import fcntl

    def _lock(f):
        fcntl.flock(f.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)

    def _unlock(f):
        fcntl.flock(f.fileno(), fcntl.LOCK_UN)


def srgb_to_linear(x):
    x = float(x)
    return x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4


def linear_to_srgb(x):
    x = max(0.0, float(x))
    return x * 12.92 if x <= 0.0031308 else 1.055 * x ** (1 / 2.4) - 0.055


def color(c, alpha=1.0):
    """'#rrggbb', '#rrggbbaa', 0xRRGGBB or an sRGB (r, g, b[, a]) tuple in 0..1 -> linear (r, g, b, a).
    Colours are given the way a colour picker or a reference photo shows them (sRGB); Blender sockets and glTF
    factors are linear, so they are converted here."""
    if c is None:
        return None
    if isinstance(c, int):
        c = f'#{c:06x}'
    if isinstance(c, str):
        h = c.lstrip('#')
        if len(h) not in (6, 8):
            fail(f'bad colour {c!r}')
        vals = [int(h[i:i + 2], 16) / 255 for i in range(0, len(h), 2)]
        rgb, a = vals[:3], (vals[3] if len(vals) == 4 else alpha)
    else:
        vals = list(c)
        rgb, a = vals[:3], (vals[3] if len(vals) == 4 else alpha)
    return tuple(srgb_to_linear(v) for v in rgb) + (float(a),)


def linear(c, alpha=1.0):
    """Already-linear (r, g, b[, a]) -> RGBA tuple (no conversion)."""
    vals = list(c)
    return tuple(float(v) for v in vals[:3]) + (float(vals[3]) if len(vals) == 4 else float(alpha),)
