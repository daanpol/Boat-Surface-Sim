import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { once } from 'node:events';
import { relay } from './serve.mjs';

const base = { x: 4, z: 2, span: 36, size: 9, time: 0.75, wind: 5, direction: 32, wave: 1.4, period: 3.2 };
const post = (body, extra = {}) => ({
  method: 'POST', headers: { 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(body)
});
async function launch(t, adapter) {
  const app = relay({ adapter });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => new Promise(resolve => {
    app.close(resolve);
    app.closeAllConnections();
  }));
  return 'http://127.0.0.1:' + app.address().port;
}

test('relay rejects invalid frames and reports unavailable provider', async t => {
  const url = await launch(t);
  const grid = url + '/grid';
  assert.deepEqual(await (await fetch(url + '/status')).json(), { available: false });
  assert.equal((await fetch(grid, post({ ...base, size: 257 }))).status, 400);
  assert.equal((await fetch(grid, post({ ...base, span: -1 }))).status, 400);
  assert.equal((await fetch(grid, post(base, { 'Content-Type': 'text/plain' }))).status, 415);
  assert.equal((await fetch(grid, post(base, { Origin: 'https://other.invalid' }))).status, 403);
  assert.equal((await fetch(grid, post(base))).status, 503);
});

// Independently solve the Gerstner phase by bisection for each requested point.
function analytic(r, x, z) {
  const w = 2 * Math.PI / r.period, k = w * w / 9.80665;
  const dir = r.direction * Math.PI / 180;
  const phase = k * (Math.sin(dir) * x - Math.cos(dir) * z) - w * r.time;
  const steepness = Math.min(0.35, r.wave * 0.5 * k);
  let lo = phase - 1, hi = phase + 1;
  for (let i = 0; i < 50; i++) {
    const mid = 0.5 * (lo + hi);
    if (mid - steepness * Math.sin(mid) < phase) lo = mid;
    else hi = mid;
  }
  return 0.5 * r.wave * Math.cos(lo);
}

test('C++ adapter serves accurate moving Gerstner grids, resets and accepts split I/O', {
  skip: !process.env.KEEL_REFERENCE && 'Build reference.cpp and set KEEL_REFERENCE to the executable'
}, async t => {
  const url = await launch(t, process.env.KEEL_REFERENCE);
  assert.deepEqual(await (await fetch(url + '/status')).json(), { available: true });
  for (const options of [{}, { size: 256, time: 2.8, direction: 145, wave: 2.8 },
    { time: 0, direction: 90, period: 4 }, { x: -40, z: 5, time: 10, wave: 0 }]) {
    const r = { ...base, ...options };
    const response = await fetch(url + '/grid', post(r));
    assert.equal(response.status, 200);
    const frame = new DataView(await response.arrayBuffer());
    assert.equal(frame.byteLength, r.size * r.size * 4);
    for (let i = 0; i < r.size * r.size; ++i) {
      const x = r.x + r.span * ((i % r.size) / (r.size - 1) - 0.5);
      const z = r.z + r.span * (Math.floor(i / r.size) / (r.size - 1) - 0.5);
      const error = Math.abs(frame.getFloat32(i * 4, true) - analytic(r, x, z));
      assert.ok(error < 1e-6, 'Unexpected height at sample ' + i);
    }
  }
});
