// Optional local transport for Keel surface fields. No external dependencies.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';

const settings = {
  x: [-1e8, 1e8], z: [-1e8, 1e8], span: [0.01, 1e5], size: [2, 256],
  time: [0, 1e9], wind: [0, 200], direction: [-360, 360],
  wave: [0, 100], period: [0.001, 1000]
};

// Only pass the numeric fields, in the order expected by grid.hpp.
function parameters(json) {
  const values = JSON.parse(json);
  const fields = {};
  for (const [k, [lower, upper]] of Object.entries(settings)) {
    const n = values[k];
    if (!Number.isFinite(n) || n < lower || n > upper ||
        (k === 'size' && !Number.isInteger(n))) throw Error('Invalid parameter');
    fields[k] = n;
  }
  return fields;
}

function provider(file, timeout) {
  if (!file) return { available: false, close() {} };
  const path = resolve(file);
  const child = spawn(path, [], {
    shell: false, stdio: ['pipe', 'pipe', 'inherit'], cwd: dirname(path), windowsHide: true
  });
  let active = true;
  let current = null;

  // There is no frame delimiter in the binary stream. After an I/O fault,
  // never reuse it, even if a partial response arrives late.
  function stop(reason) {
    if (!active) return;
    active = false;
    if (current) {
      clearTimeout(current.timer);
      current.reject(new Error(reason));
      current = null;
    }
    child.kill();
  }
  child.on('error', err => {
    console.error('Cannot open surface adapter:', err.message);
    stop('Cannot start surface adapter');
  });
  child.on('exit', () => stop('Surface adapter exited'));
  child.stdin.on('error', () => stop('Surface adapter input failed'));
  child.stdout.on('error', () => stop('Surface adapter output failed'));
  child.stdout.on('data', data => {
    if (!current || data.length > current.bytes.length - current.offset)
      return stop('Unexpected surface adapter output');
    current.offset += data.copy(current.bytes, current.offset);
    if (current.offset !== current.bytes.length) return;
    const { bytes, timer, accept } = current;
    for (let i = 0; i < bytes.length; i += 4) {
      if (!Number.isFinite(bytes.readFloatLE(i))) return stop('Non-finite wave height');
    }
    clearTimeout(timer);
    current = null;
    accept(bytes);
  });
  return {
    get available() { return active; },
    get busy() { return !!current; },
    close() { stop('Relay stopped'); },
    read(request) {
      return new Promise((accept, reject) => {
        current = {
          bytes: Buffer.alloc(request.size ** 2 * 4), offset: 0, accept, reject,
          timer: setTimeout(() => stop('Surface adapter timed out'), timeout)
        };
        child.stdin.write(JSON.stringify(request) + '\n');
      });
    }
  };
}

export function relay({
  adapter, html = new URL('../Keel.html', import.meta.url), timeout = 10000
} = {}) {
  const engine = provider(adapter, timeout);
  const server = createServer(async (req, res) => {
    function reply(code, body, type = 'text/plain; charset=utf-8') {
      res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY' });
      res.end(body);
    }
    const host = '127.0.0.1:' + req.socket.localPort;
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== 'http://' + host))
      return reply(403, 'Use the local simulator address');
    if (req.method === 'GET' && req.url === '/') {
      try { reply(200, await readFile(html), 'text/html; charset=utf-8'); }
      catch { reply(500, 'Build Keel.html in the project root first'); }
      return;
    }
    if (req.method === 'GET' && req.url === '/status')
      return reply(200, JSON.stringify({ available: engine.available }), 'application/json');
    if (req.method !== 'POST' || req.url !== '/grid') return reply(404, 'Unknown request');
    if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json')
      return reply(415, 'Expected application/json');
    let body = '', request;
    try {
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 1024) return reply(413, 'Request too large');
      }
      request = parameters(body);
    } catch { return reply(400, 'Invalid grid parameters'); }
    if (!engine.available) return reply(503, 'No active surface adapter');
    if (engine.busy) return reply(409, 'Wait for the previous frame');
    try { reply(200, await engine.read(request), 'application/octet-stream'); }
    catch (error) { reply(502, error.message); }
  });
  server.on('close', () => engine.close());
  server.on('error', () => engine.close());
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = relay({ adapter: process.argv[2] });
  server.on('error', err => {
    console.error('Cannot start local relay:', err.message);
    process.exitCode = 1;
  });
  server.listen(8765, '127.0.0.1', () => {
    console.log('Keel     http://127.0.0.1:8765/');
    if (!process.argv[2]) console.log('No external surface adapter. Built-in ocean only.');
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      server.close();
      server.closeAllConnections();
    });
  }
}
