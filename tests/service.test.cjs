'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { openStore } = require('../src/store.cjs');
const { createServer } = require('../src/server.cjs');
const { review, ready } = require('../src/demo');

async function setup(t) {
  const store = openStore(':memory:');
  const server = createServer(store);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(
    () =>
      new Promise((resolve) =>
        server.close(() => {
          store.close();
          resolve();
        }),
      ),
  );
  const url = 'http://127.0.0.1:' + server.address().port;
  const post = (route, body, headers = {}) =>
    fetch(url + route, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  return { store, url, post };
}
test('concurrent retries admit one first writer and one outbox row', async (t) => {
  const { post, store } = await setup(t);
  const results = await Promise.all(
    Array.from({ length: 10 }, async () => {
      const res = await post('/api/dispatch', review);
      assert.equal(res.status, 200);
      return res.json();
    }),
  );
  assert.equal(new Set(results.map((r) => r.runId)).size, 1);
  assert.equal(results.filter((r) => !r.handoff.replayed).length, 1);
  assert.equal(store.audit().length, 1);
});
test('error responses are bounded and do not reflect sensitive input', async (t) => {
  const { post, store, url } = await setup(t);
  for (const [route, body, status, headers] of [
    ['/api/runs', '{private', 400],
    ['/api/dispatch', null, 400],
    ['/api/runs', ready, 415, { 'content-type': 'text/plain' }],
    ['/api/runs', ready, 403, { origin: 'https://example.invalid' }],
    ['/api/runs', 'a'.repeat(1000001), 413],
    ['/api/outbox', {}, 400],
    ['/unknown', ready, 404],
  ]) {
    const r = await post(route, body, headers);
    assert.equal(r.status, status);
    assert.doesNotMatch((await r.json()).error, /private|E1041|Nora/);
  }
  assert.equal((await fetch(url + '/api/runs')).status, 405);
  assert.deepEqual(store.audit(), []);
});
test('a conflicting event returns HTTP 409 and leaves the first result usable', async (t) => {
  const { post } = await setup(t);
  const initial = await (await post('/api/runs', ready)).json();
  assert.equal((await post('/api/runs', { ...review, eventId: ready.eventId })).status, 409);
  const res = await post('/api/outbox', {
    runId: initial.runId,
    channel: 'launch-desk',
    message: initial.suggestedMessage,
  });
  assert.equal(res.status, 200);
});
test('file intake isolates malformed files, never mutates inputs and survives process restarts', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cutover-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'a.json');
  fs.writeFileSync(file, JSON.stringify(review));
  fs.writeFileSync(path.join(dir, 'b.json'), '{bad file');
  fs.writeFileSync(path.join(dir, 'c.json'), JSON.stringify(ready));
  const cli = (...args) =>
    spawnSync(process.execPath, [path.resolve(__dirname, '../cli.cjs'), ...args], {
      cwd: dir,
      encoding: 'utf8',
    });
  const first = cli('inbox', dir);
  assert.equal(first.status, 1);
  const rows = JSON.parse(first.stdout);
  assert.equal(rows[0].handoff.channel, 'ops-review');
  assert.equal(rows[1].error, 'Malformed JSON.');
  assert.equal(rows[2].handoff.channel, 'launch-desk');
  assert.equal(JSON.parse(cli('run', file).stdout).handoff.replayed, true);
  assert.equal(JSON.parse(cli('audit').stdout).length, 2);
  assert.equal(fs.readFileSync(file, 'utf8'), JSON.stringify(review));
});
