#!/usr/bin/env node
/**
 * Stunts Horizon: Blender runner.
 *
 *   node tools/blender/run.mjs [runner options] <script.py | builtin> [-- script args...]
 *
 * Spawns `blender --background --factory-startup --python-exit-code 1 --python <script> -- args`,
 * with tools/blender/lib on sys.path (so scripts can `import hz`), streams the output, keeps a full log,
 * enforces a timeout and exits non-zero when Blender fails or prints a Python traceback.
 * Each call is an isolated Blender process, so many agents can run it in parallel.
 *
 * Runner options (must come before the script):
 *   --timeout <sec>     kill Blender after this many seconds (default 1200 = 20 min)
 *   --log <file>        full output log (default <HZ_TMP>/blender-logs/<script>-<time>-<pid>.log)
 *   --verbose           print everything (default hides "Fra:" render progress and blank lines)
 *   --quiet             print only [hz] lines, warnings, errors and the summary
 *   --blender <exe>     Blender executable (default $BLENDER or the 5.2 install)
 *   --threads <n>       processor threads for Blender (default 4: many builders share this PC)
 *   --gpu-slots <n>     max concurrent GPU renders/bakes across all processes (default 3, env HZ_GPU_SLOTS)
 *   --dry-run           print the command line and exit
 *
 * Builtins (scripts in tools/blender/lib/cli/):
 *   preview   render a GLB (or .blend) to PNG:  run.mjs preview -- --in model.glb --out shot.png [--engine cycles]
 *   info      print a GLB's nodes, materials, extensions, triangle counts:  run.mjs info -- model.glb
 *   selftest  exercise the hz library end to end:  run.mjs selftest
 *
 * Exit codes: 0 ok, 1 Blender/Python error (traceback seen or non-zero Blender exit), 124 timeout, 2 usage.
 * A script may print `HZ_RESULT {json}` (hz.util.result) - the last one is echoed in the summary line.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { workSlot } from '../gpu-slots.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LIB = path.join(HERE, 'lib');
const ROOT = path.resolve(HERE, '..', '..');
const DEFAULT_BLENDER = 'C:/Program Files/Blender Foundation/Blender 5.2/blender.exe';

function defaultTmp() {
  if (process.env.HZ_TMP) return process.env.HZ_TMP;
  // The session scratch area of the Stunts workspace, when it exists; otherwise the OS temp dir.
  const scratch = path.join(os.tmpdir(), 'claude', 'G--My-Drive-Claude-Personal-Stunts',
    'da50f2a4-fb57-4bad-ad86-f40cbe8b6e9f', 'scratchpad');
  if (fs.existsSync(scratch)) return path.join(scratch, 'hz');
  return path.join(os.tmpdir(), 'hz-blender');
}

function usage(msg) {
  if (msg) console.error(`run.mjs: ${msg}`);
  console.error('usage: node tools/blender/run.mjs [--timeout s] [--log file] [--verbose|--quiet] [--blender exe] <script.py|preview|info|selftest> [-- args...]');
  process.exit(2);
}

// ---- argument parsing -------------------------------------------------------------------------
const argv = process.argv.slice(2);
const opts = { timeout: 1200, log: null, verbose: false, quiet: false, blender: process.env.BLENDER || DEFAULT_BLENDER, dry: false, gpuSlots: null, threads: '4' };
let script = null;
let scriptArgs = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--') { scriptArgs = argv.slice(i + 1); break; }
  if (script) { scriptArgs.push(a); continue; } // args after the script without '--' are passed through
  if (a === '--timeout') opts.timeout = Number(argv[++i]);
  else if (a === '--log') opts.log = argv[++i];
  else if (a === '--verbose') opts.verbose = true;
  else if (a === '--quiet') opts.quiet = true;
  else if (a === '--blender') opts.blender = argv[++i];
  else if (a === '--gpu-slots') opts.gpuSlots = argv[++i];
  else if (a === '--threads') opts.threads = argv[++i];
  else if (a === '--dry-run') opts.dry = true;
  else if (a === '-h' || a === '--help') usage();
  else if (a.startsWith('--')) usage(`unknown option ${a}`);
  else script = a;
}
if (!script) usage('no script given');
if (!Number.isFinite(opts.timeout) || opts.timeout <= 0) usage('bad --timeout');

let scriptPath = path.resolve(script);
if (!fs.existsSync(scriptPath)) {
  const builtin = path.join(LIB, 'cli', `${script.replace(/\.py$/, '')}.py`);
  if (fs.existsSync(builtin)) scriptPath = builtin;
  else usage(`script not found: ${script}`);
}
if (!fs.existsSync(opts.blender)) usage(`Blender not found at ${opts.blender} (set --blender or $BLENDER)`);

const HZ_TMP = defaultTmp();
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');
const logFile = path.resolve(opts.log || path.join(HZ_TMP, 'blender-logs', `${path.basename(scriptPath, '.py')}-${stamp}-${process.pid}.log`));
fs.mkdirSync(path.dirname(logFile), { recursive: true });

// Python bootstrap: library on sys.path, line-buffered output so the stream is live.
const py = (s) => s.replace(/\\/g, '/');
const bootstrap = [
  'import sys, os',
  'sys.dont_write_bytecode = True',  // no __pycache__ churn inside Google Drive
  `sys.path.insert(0, ${JSON.stringify(py(LIB))})`,
  'sys.stdout.reconfigure(line_buffering=True)',
  'sys.stderr.reconfigure(line_buffering=True)',
].join('; ');

const blenderArgs = [
  '--background', '--factory-startup', '--threads', opts.threads,
  '--python-exit-code', '1',
  '--python-expr', bootstrap,
  '--python', scriptPath,
  '--', ...scriptArgs,
];

if (opts.dry) {
  console.log([opts.blender, ...blenderArgs].map((s) => (/[\s"]/.test(s) ? JSON.stringify(s) : s)).join(' '));
  process.exit(0);
}

const env = { ...process.env, HZ_ROOT: ROOT, HZ_TMP, HZ_LIB: LIB, HZ_LOG: logFile, OPENBLAS_NUM_THREADS: process.env.OPENBLAS_NUM_THREADS || '1' };
if (opts.gpuSlots) env.HZ_GPU_SLOTS = String(opts.gpuSlots);

// ---- run ----------------------------------------------------------------------------------------
await workSlot(); // given back when this process ends
const t0 = Date.now();
const log = fs.createWriteStream(logFile);
log.write(`# ${new Date().toISOString()}  ${opts.blender} ${blenderArgs.join(' ')}\n`);
const child = spawn(opts.blender, blenderArgs, { cwd: ROOT, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });

let tracebacks = 0;
let crashed = false;
let lastResult = null;
let timedOut = false;
const tail = [];
const ERROR_RE = /Traceback \(most recent call last\)|^Error: Python|EXCEPTION_ACCESS_VIOLATION|Segmentation fault|^Error\s*:\s*EXCEPTION/;

function showLine(line, isErr) {
  if (opts.verbose) return true;
  if (!line.trim()) return false;
  if (/^Fra:\d+/.test(line)) return false; // render progress spam
  if (opts.quiet) return /^\[hz\]|HZ_RESULT|Error|Warning|WARN|Traceback|^\s+File "|Exception|error/i.test(line) || isErr;
  return true;
}

function handleLine(line, isErr) {
  log.write(line + '\n');
  if (ERROR_RE.test(line)) {
    if (/Traceback/.test(line)) tracebacks++;
    if (/EXCEPTION|Segmentation/.test(line)) crashed = true;
  }
  if (line.startsWith('HZ_RESULT ')) {
    try { lastResult = JSON.parse(line.slice(10)); } catch { /* ignore malformed */ }
  }
  tail.push(line); if (tail.length > 60) tail.shift();
  if (showLine(line, isErr)) (isErr ? process.stderr : process.stdout).write(line + '\n');
}

function pipeLines(stream, isErr) {
  let buf = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) { handleLine(buf.slice(0, i).replace(/\r$/, ''), isErr); buf = buf.slice(i + 1); }
  });
  stream.on('end', () => { if (buf) handleLine(buf.replace(/\r$/, ''), isErr); buf = ''; });
}
pipeLines(child.stdout, false);
pipeLines(child.stderr, true);

function killTree() {
  if (child.exitCode !== null) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else child.kill('SIGKILL');
}
const timer = setTimeout(() => { timedOut = true; handleLine(`[run.mjs] TIMEOUT after ${opts.timeout}s - killing Blender (pid ${child.pid})`, true); killTree(); }, opts.timeout * 1000);
process.on('exit', () => { if (child.signalCode === null) killTree(); });
for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) {
  try { process.on(sig, () => { killTree(); process.exit(130); }); } catch { /* signal not supported */ }
}

child.on('error', (err) => { console.error(`run.mjs: failed to start Blender: ${err.message}`); process.exit(1); });
child.on('close', (code, signal) => {
  clearTimeout(timer);
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  let exit = 0;
  let status = 'ok';
  if (timedOut) { exit = 124; status = 'TIMEOUT'; }
  else if (code !== 0 || signal) { exit = 1; status = `FAILED (blender exit ${code ?? signal})`; }
  else if (tracebacks > 0 || crashed) { exit = 1; status = `FAILED (${tracebacks} Python traceback(s)${crashed ? ', crash' : ''})`; }
  if (exit !== 0 && !opts.verbose) {
    // Make sure the error context is visible even in quiet mode.
    const ctx = tail.filter((l) => l.trim() && !/^Fra:/.test(l)).slice(-25);
    process.stderr.write(`[run.mjs] last output:\n${ctx.map((l) => '  | ' + l).join('\n')}\n`);
  }
  const summary = `[run.mjs] ${status} in ${secs}s  script=${path.relative(ROOT, scriptPath).replace(/\\/g, '/')}  log=${logFile}`;
  log.end(summary + '\n');
  console.log(summary);
  if (lastResult) console.log(`[run.mjs] result ${JSON.stringify(lastResult)}`);
  log.on('finish', () => process.exit(exit));
});
