'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');
const { openStore } = require('../src/store.cjs');
const { receiver, step, exchange } = require('../src/receiver.cjs');
const D = require('../src/delivery');
const { review, ready } = require('../src/launch');
const verify = require('../examples/signoff/verify.json');
const approve = require('../examples/signoff/approve.json');
const id = ready.eventId;
function dbPath(t) {
  const dir = mkdtempSync(join(tmpdir(), 'cutover-sandbox-'));
  t.after(() => rmSync(dir, { recursive: true }));
  return join(dir, 'source.sqlite');
}
function approved(file = ':memory:') {
  const store = openStore(file);
  store.dispatch(review);
  store.dispatch(ready);
  store.decide(verify);
  store.decide(approve);
  return store;
}
async function sandbox(t, fault = 'none') {
  const store = approved();
  const remote = await receiver(':memory:', fault);
  t.after(async () => {
    store.close();
    await remote.close();
  });
  return { store, remote };
}

test('only an independently approved scoped correction produces a valid notice', (t) => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.dispatch(require('../src/demo').ready);
  assert.throws(() => store.delivery(require('../src/demo').ready.eventId), /sign-off/);
  store.dispatch(review);
  store.dispatch(ready);
  assert.throws(() => store.delivery(id), /sign-off/);
  store.decide(verify);
  assert.throws(() => store.delivery(id), /sign-off/);
  store.decide(approve);
  assert.throws(() => store.delivery(review.eventId), /sign-off/);
  const report = store.audit().at(-1);
  assert.deepEqual(store.delivery(id).ticket, {
    reference: 'northline:2026-06',
    eventId: id,
    rateCard: 'NL-26A',
    employees: 24,
  });
  report.history[1].actor = 'iris';
  assert.throws(() => D.notice(report, report.history), /different/);
  assert.throws(() => D.notice({ ...report, grossCents: 1 }, report.history), /sign-off/);
});

test('a dropped HTTP reply is reconciled after both SQLite ledgers and HTTP receiver restart', async (t) => {
  const path = dbPath(t);
  let store = approved(path);
  let remote = await receiver(path + '.receipts.sqlite', 'lost');
  const pending = await step(store, id, remote.base);
  assert.equal(pending.state, 'checking');
  assert.equal(remote.count(), 1);
  store.close();
  await remote.close();
  store = openStore(path);
  remote = await receiver(path + '.receipts.sqlite');
  t.after(async () => {
    store.close();
    await remote.close();
  });
  const done = await step(store, id, remote.base);
  assert.equal(done.receipt, 'ACK-1');
  assert.deepEqual(done.log, ['post', 'unknown', 'lookup', 'confirmed']);
  assert.deepEqual(await step(store, id, remote.base), done);
  assert.equal(remote.count(), 1);
  assert.equal(store.audit().length, 2);
});

test('503 before commit requires a negative lookup before resubmission', async (t) => {
  const { store, remote } = await sandbox(t, 'unavailable');
  assert.equal((await step(store, id, remote.base)).state, 'checking');
  assert.equal(remote.count(), 0);
  assert.equal((await step(store, id, remote.base)).state, 'ready');
  const result = await step(store, id, remote.base);
  assert.deepEqual(result.log, ['post', 'unknown', 'lookup', 'missing', 'post', 'confirmed']);
  assert.equal(remote.count(), 1);
});

test('a mismatched receipt freezes the job even when the receiver actually committed', async (t) => {
  const { store, remote } = await sandbox(t, 'mismatch');
  const stopped = await step(store, id, remote.base);
  assert.equal(stopped.state, 'mismatch');
  assert.equal(stopped.receipt, null);
  assert.deepEqual(await step(store, id, remote.base), stopped);
  assert.equal(remote.count(), 1);
  assert.throws(() => store.claim(id, stopped.log.length), /closed/);
});

test('two workers cannot overwrite each other and a crash before HTTP resumes with lookup', async (t) => {
  const file = dbPath(t);
  const a = approved(file),
    b = openStore(file);
  const remote = await receiver(':memory:');
  t.after(async () => {
    a.close();
    b.close();
    await remote.close();
  });
  const intent = a.claim(id, 0);
  assert.throws(() => b.claim(id, 0), /worker/);
  assert.equal((await step(b, id, remote.base)).state, 'ready');
  assert.throws(() => a.settle(id, intent.log.length, { kind: 'unknown' }), /worker/);
  assert.equal((await step(a, id, remote.base)).receipt, 'ACK-1');
  assert.equal(remote.count(), 1);
});

test('a receiver accepts simultaneous duplicates once and rejects changed facts under the same key', async (t) => {
  const { store, remote } = await sandbox(t);
  const job = D.claim(store.delivery(id));
  const results = await Promise.all(Array.from({ length: 10 }, () => exchange(remote.base, job)));
  assert.ok(results.every((r) => r.receipt.id === 'ACK-1'));
  assert.equal(
    (await exchange(remote.base, { ...job, ticket: { ...job.ticket, employees: 23 } })).kind,
    'mismatch',
  );
  assert.equal(remote.count(), 1);
  await assert.rejects(exchange('https://example.test', job), /loopback/);
});

test('receipt validation rejects malformed, untrusted or unexpected responses without retaining content', async (t) => {
  const { store, remote } = await sandbox(t);
  const job = D.claim(store.delivery(id));
  for (const receipt of [
    null,
    { id: 'ACK-1' },
    { id: 'ACK-1', ticket: { ...job.ticket, extra: 'private' } },
    { id: 'private', ticket: job.ticket },
    { id: 'ACK-1', ticket: { ...job.ticket, employees: 23 } },
  ]) {
    const result = D.settle(job, { kind: 'accepted', receipt });
    assert.equal(result.state, 'mismatch');
    assert.doesNotMatch(JSON.stringify(result), /private/);
  }
  assert.equal(D.settle(job, { kind: 'missing' }).state, 'mismatch');
  const url = remote.base + '/receipts/' + job.ticket.reference;
  const post = (ticket, headers = {}) =>
    fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(ticket),
    });
  assert.equal((await post({ ...job.ticket, roster: 'private' })).status, 400);
  assert.equal((await post(job.ticket, { origin: 'http://example.test' })).status, 403);
  assert.equal((await post({ ...job.ticket, reference: 'northline:2026-05' })).status, 409);
  assert.equal(remote.count(), 0);
});

test('simulated incidents have the same transition history as the local HTTP worker', async (t) => {
  for (const fault of ['none', 'lost', 'unavailable', 'mismatch']) {
    const { store, remote } = await sandbox(t, fault);
    let job = store.delivery(id);
    const receipts = new Map();
    for (let i = 0; i < 4 && ['ready', 'checking'].includes(job.state); i++) {
      job = D.simulate(job, receipts, i === 0 ? fault : 'none');
      assert.deepEqual(await step(store, id, remote.base), job);
      assert.equal(receipts.size, remote.count());
    }
    assert.equal(job.state, fault === 'mismatch' ? 'mismatch' : 'confirmed');
  }
});

test('uncertainty and repeated negative lookups have independent bounded budgets', (t) => {
  const store = approved();
  t.after(() => store.close());
  let job = store.delivery(id);
  for (let i = 0; i < 6; i++) job = D.simulate(job, new Map(), 'unavailable');
  assert.deepEqual([job.state, job.writes, job.checks], ['exhausted', 1, 5]);
  assert.throws(() => D.claim(job), /closed/);
  job = store.delivery(id);
  for (let i = 0; i < 3; i++) {
    job = D.simulate(job, new Map(), 'unavailable');
    job = D.simulate(job, new Map());
  }
  assert.deepEqual([job.state, job.writes, job.checks], ['exhausted', 3, 3]);
});

test('CLI rehearsal and independent process retry return one receiver receipt', (t) => {
  const path = dbPath(t);
  approved(path).close();
  function run(...args) {
    const result = spawnSync(
      process.execPath,
      ['--no-warnings', join(__dirname, '../delivery.cjs'), ...args],
      { env: { CUTOVER_DB: path }, encoding: 'utf8' },
    );
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  }
  assert.equal(run(id, 'lost').state, 'checking');
  assert.equal(run(id).state, 'confirmed');
  assert.equal(run(id).received, 1);
  assert.deepEqual(run('--demo', 'lost').log, ['post', 'unknown', 'lookup', 'confirmed']);
});
