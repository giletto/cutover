'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { DatabaseSync } = require('node:sqlite');
const { createHash } = require('node:crypto');
const { once } = require('node:events');
const { openStore, Conflict } = require('../src/store.cjs');
const { createServer } = require('../src/server.cjs');
const { reconcile, report, InputError } = require('../src/engine');
const inputs = require('../src/launch');
const { review, ready, renewal } = inputs;
const verify = require('../examples/signoff/verify.json');
const approve = require('../examples/signoff/approve.json');
const get = (t, filename = ':memory:', options = {}) => {
  const s = openStore(filename, options);
  t.after(() => s.close());
  return s;
};
function tmp(t) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'cutover-review-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return join(dir, 'cutover.sqlite');
}
function submitPair(s) {
  s.dispatch(review);
  s.dispatch(ready);
}
test('scoped fixtures match the UI and distinguish the next effective rate version', () => {
  for (const [name, v] of Object.entries(inputs))
    assert.deepEqual(v, require('../examples/signoff/' + name + '.json'));
  assert.equal(reconcile(ready).summary.issues, 0);
  assert.equal(reconcile(renewal).summary.issues, 20);
  assert.equal(reconcile(renewal).summary.varianceCents, -6000);
  for (const patch of [
    { period: '2026-13' },
    { period: '2026-06' },
    { client: 'orchid' },
    { rateCard: 'toString' },
    { period: '2027-01' },
  ]) {
    assert.throws(() => reconcile({ ...renewal, batch: { ...renewal.batch, ...patch } }), InputError);
  }
});
test('a corrected record supersedes the hold and needs two named independent reviews', (t) => {
  const s = get(t);
  s.dispatch(review);
  assert.throws(() => s.decide({ ...verify, eventId: review.eventId }), Conflict);
  s.dispatch(ready);
  assert.throws(() => s.decide({ ...verify, eventId: review.eventId, expectedStep: 2 }), Conflict);
  assert.throws(() => s.decide({ ...verify, actor: 'iris' }), /different/);
  assert.throws(() => s.decide({ ...verify, actor: 'remy' }), /client/);
  assert.throws(() => s.decide({ ...verify, actor: 'alex' }), /permission/);
  assert.throws(() => s.decide({ ...approve, expectedStep: 1 }), /step/);
  assert.equal(s.decide({ ...verify, actor: 'kim' }).status, 'verified');
  assert.throws(() => s.decide({ ...approve, actor: 'kim' }), /different/);
  assert.equal(s.decide(approve).status, 'approved');
  assert.throws(() => s.decide(approve), /step/);
  const [first, second] = s.audit();
  assert.equal(first.history.at(-1).replacement, ready.eventId);
  assert.deepEqual(
    second.history.map((e) => e.status),
    ['pending', 'verified', 'approved'],
  );
  assert.equal(s.dispatch(ready).handoff.replayed, true);
  assert.deepEqual(s.audit(), [first, second]);
  assert.doesNotMatch(JSON.stringify(s.audit()), /E1041|Nora Flores/);
});
test('a fork, cross-period correction, changed employee set and rate substitution all fail atomically', (t) => {
  const s = get(t);
  assert.throws(() => s.dispatch(ready), Conflict);
  s.dispatch(review);
  const original = s.audit();
  for (const batch of [
    { ...ready.batch, replaces: null },
    { ...ready.batch, period: '2026-05' },
  ]) {
    assert.throws(() => s.dispatch({ ...ready, batch }), Conflict);
  }
  const dropped = {
    ...ready,
    roster: ready.roster.split('\n').slice(0, -1).join('\n'),
    deductions: ready.deductions.split('\n').slice(0, -1).join('\n'),
  };
  assert.throws(() => s.dispatch(dropped), /roster/);
  assert.throws(
    () => s.dispatch({ ...review, batch: { ...review.batch, period: '2026-05' } }),
    Conflict,
  );
  assert.deepEqual(s.audit(), original);
  s.dispatch(ready);
  assert.throws(() => s.dispatch({ ...ready, eventId: 'fork' }), /latest/);
  assert.throws(
    () =>
      s.dispatch({ ...ready, eventId: 'ignore', batch: { ...ready.batch, replaces: ready.eventId } }),
    /not open/,
  );
});
test('an incomplete outbox prevents approval and a late receipt cannot revive a superseded batch', (t) => {
  const s = get(t);
  const pending = s.run(review);
  s.run(ready);
  assert.throws(() => s.decide(verify), /handoff/);
  assert.throws(
    () => s.outbox({ runId: pending.runId, channel: 'ops-review', message: pending.suggestedMessage }),
    /superseded/,
  );
  s.dispatch(ready);
  assert.equal(s.decide(verify).status, 'verified');
});
test('returning a batch requires a reason and a fresh check on its replacement', (t) => {
  const s = get(t);
  submitPair(s);
  s.decide(verify);
  const correction = { ...approve, action: 'return', reason: 'source' };
  assert.throws(() => s.decide({ ...correction, reason: 'arbitrary' }), /reason/);
  s.decide(correction);
  assert.throws(() => s.decide({ ...approve, expectedStep: 3 }), Conflict);
  const v3 = { ...ready, batch: { ...ready.batch, replaces: ready.eventId }, eventId: 'nl-june-v3' };
  s.dispatch(v3);
  assert.equal(s.audit()[2].history.at(-1).status, 'pending');
});
test('an independent SQLite connection cannot approve an old review step', (t) => {
  const f = tmp(t);
  const a = get(t, f);
  const b = get(t, f);
  submitPair(a);
  a.decide(verify);
  assert.throws(() => b.decide(verify), /changed/);
  b.decide(approve);
  assert.deepEqual(a.audit(), b.audit());
});
test('replays reuse the frozen verdict and message without calling replacement business logic', (t) => {
  const f = tmp(t);
  const s = openStore(f);
  submitPair(s);
  const before = s.dispatch(ready);
  s.close();
  const next = get(t, f, { compare: () => assert.fail('recalculated historical verdict') });
  assert.deepEqual(next.dispatch(ready), before);
  assert.equal(next.run(ready).suggestedMessage, before.handoff.message);
});
test('a pre-upgrade database preserves the original legacy report', (t) => {
  const f = tmp(t);
  const db = new DatabaseSync(f);
  const input = require('../src/demo').ready;
  const snapshot = report(reconcile(input));
  const digest = createHash('sha256')
    .update(JSON.stringify([input.roster, input.deductions]))
    .digest('hex');
  db.exec(
    'CREATE TABLE runs(run_id TEXT PRIMARY KEY,event_id TEXT UNIQUE NOT NULL,digest TEXT NOT NULL,report TEXT NOT NULL,created_at TEXT DEFAULT CURRENT_TIMESTAMP)',
  );
  db.prepare('INSERT INTO runs(run_id,event_id,digest,report) VALUES(?,?,?,?)').run(
    'run-11111111-1111-1111-1111-111111111111',
    input.eventId,
    digest,
    JSON.stringify(snapshot),
  );
  db.close();
  const s = get(t, f);
  assert.equal(s.dispatch(input).replayed, true);
  assert.equal(s.audit().length, 1);
  assert.throws(() => s.decide({ ...verify, eventId: input.eventId }), /scoped/);
});
test('HTTP clients cannot grant themselves a different launch scope or record reviews', async (t) => {
  const db = get(t);
  const server = createServer(db);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const send = (route, body) =>
    fetch('http://127.0.0.1:' + server.address().port + '/api/' + route, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-client': 'orchid' },
      body: JSON.stringify(body),
    });
  const other = {
    ...review,
    eventId: 'other-client',
    batch: { ...review.batch, client: 'orchid', rateCard: 'OR-26' },
  };
  assert.equal((await send('dispatch', other)).status, 409);
  assert.equal((await send('decide', verify)).status, 404);
  assert.equal(db.audit().length, 0);
  assert.equal((await send('dispatch', review)).status, 200);
  assert.equal((await send('dispatch', ready)).status, 200);
  assert.equal(db.audit()[1].history.length, 1);
});
