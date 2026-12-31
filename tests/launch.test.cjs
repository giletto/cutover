'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { join } = require('node:path');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { fresh, advance, next, inspect, cases, run, receipt, verify } = require('../launch/engine');
const { phase } = require('../launch/bridge.cjs');
const { state: syncState } = require('../launch/partners').sync;
const manifest = require('../launch/sources.json');

test('the offline adapter matches its recorded snapshot and exposes all eight local modules', () => {
  const contents = readFileSync(join(__dirname, '../launch/partners.js'), 'utf8');
  const digest = (value) => createHash('sha256').update(value).digest('hex');
  assert.equal(digest(contents), manifest['partners.js']);
  const pieces = contents.split('// Source: https://github.com/giletto/').slice(1);
  assert.equal(pieces.length, 8);
  for (const piece of pieces) {
    const newline = piece.indexOf('\n');
    const key = piece.slice(0, newline).replace('/blob/main', '');
    const source = piece.slice(newline + 1).split('\n\nreturn {workflow, privacy, Followups, policy:')[0];
    // The generator separates modules with two newlines.
    const raw = piece === pieces.at(-1) ? source : source.slice(0, -2);
    assert.equal(digest(raw), manifest[key], key);
  }
});

const move = (s, index = 0) => {
  const step = next(s);
  return advance(
    s,
    step.options.length ? { code: step.code, choice: step.options[index] } : { code: step.code },
  );
};
function until(scenario, code) {
  const s = fresh(scenario);
  for (let i = 0; i < 24; i++) {
    if (next(s)?.code === code) return s;
    assert.ok(next(s));
    move(s);
  }
  assert.fail('Did not reach ' + code);
}

test('intake independently identifies the July rates, hidden contact and disputed allowance', () => {
  const s = fresh('lost');
  assert.equal(s.batch.summary.issues, 20);
  assert.equal(s.batch.summary.varianceCents, -6000);
  assert.equal(s.meeting.tasks.filter((t) => !t.owner).length, 1);
  assert.deepEqual(receipt(s).meeting.protectedLines, [5]);
  assert.equal(inspect(s).commuter.reason, 'conflict');
  assert.equal(inspect(s).passed, 0);
  assert.equal(s.staged, null);
  assert.throws(() => advance(s, { code: 'submit' }), /step/);
  move(s);
  assert.equal(s.originalHistory.at(-1).replacement, s.batch.summary.eventId);
  assert.equal(s.batch.summary.issues, 0);
  assert.equal(inspect(s).passed, 0);
  assert.throws(() => advance(s, { code: 'sign' }), /step/);
});

test('all 48 owner, amount and incident paths reproduce from the same receipts at every checkpoint', () => {
  let paths = 0;
  function walk(s) {
    const r = receipt(s);
    assert.deepEqual(receipt(verify(JSON.parse(JSON.stringify(r)))), r);
    const nextStep = next(s);
    if (!nextStep) {
      paths++;
      assert.equal(r.status, r.scenario === 'mismatch' ? 'quarantined' : 'verified');
      assert.equal(r.delivery.records, 1);
      assert.equal(r.passed, 3);
      assert.equal(r.retired, Number(['revision', 'revoked', 'access'].includes(s.scenario)));
      return;
    }
    if (r.passed < 3) assert.equal(r.delivery.submissions, 0);
    for (let i = 0; i < Math.max(1, nextStep.options.length); i++) walk(move(verify(r), i));
  }
  for (const scenario of Object.keys(cases)) walk(fresh(scenario));
  assert.equal(paths, 48);
});

test('a withdrawn guide date and briefing require explicit reapproval and the old reminder is reused', () => {
  const s = until('revision', 'withdraw');
  assert.equal(s.retired, 1);
  assert.equal(s.staged, null);
  assert.equal(receipt(s).reminders.paused, 3);
  assert.throws(() => advance(s, { code: 'submit' }));
  move(s);
  assert.equal(s.meeting.packet.changes.length, 1);
  assert.equal(s.meeting.packet.withdrawals[0].reason, 'cancelled');
  assert.equal(inspect(s).checks.meeting, false);
  move(s);
  assert.equal(s.scan.due, 2);
  assert.equal(s.scan.staged, 1);
  assert.equal(s.scan.routes[0].ref, 'R1-T1');
  assert.equal(inspect(s).version.meeting, 2);
});

test('revocation and access loss retire stale packets without reviving older answers', () => {
  const blocked = until('access', 'restore');
  assert.equal(syncState(blocked.sources).D01, true);
  assert.deepEqual(inspect(blocked).enrollment.evidence, []);
  assert.equal(inspect(blocked).version, null);
  assert.equal(blocked.staged, null);
  assert.equal(run('access').staged.sourceSequence, 2);
  const rejected = until('revoked', 'revoke');
  move(rejected);
  const view = inspect(rejected);
  assert.equal(view.terms.status, 'revoked');
  assert.deepEqual(view.commuter.evidence, []);
  assert.equal(view.checks.policy, false);
  assert.equal(rejected.receipts.size, 0);
  assert.equal(run('revoked').staged.policy, 'P04');
});

test('one timeout recovers without a retry, while an explicit absence permits a second post', () => {
  const result = receipt(run('lost'));
  assert.deepEqual(result.delivery, {
    state: 'confirmed',
    receipt: 'ACK-1',
    submissions: 1,
    lookups: 1,
    records: 1,
  });
  const outage = receipt(run('outage'));
  assert.equal(outage.delivery.submissions, 2);
  assert.equal(outage.delivery.records, 1);
  const mismatch = receipt(run('mismatch'));
  assert.equal(mismatch.delivery.receipt, null);
  assert.equal(mismatch.status, 'quarantined');
});

test('replay rejects altered, injected, missing, reordered and oversized decision sequences', () => {
  const r = receipt(run('lost'));
  const reverse = Object.fromEntries(Object.entries(r).reverse());
  assert.deepEqual(receipt(verify(reverse)), r);
  for (const commands of [
    null,
    [],
    r.commands.slice().reverse(),
    Array(25).fill({ code: 'sign' }),
    [{ code: 'correct', option: 0 }],
    [...r.commands, { code: 'submit' }],
    [null],
  ]) {
    assert.throws(() => verify({ ...r, commands }));
  }
  for (const patch of [
    { scenario: 'constructor' },
    { status: 'hold' },
    { schema: 'v2' },
    { extra: 'raw' },
    { passed: 1 },
    { packet: null },
    { delivery: { ...r.delivery, records: 2 } },
    { scenario: 'clean' },
  ])
    assert.throws(() => verify({ ...r, ...patch }));
  const changed = structuredClone(r);
  changed.commands.find((x) => x.code === 'assign').option = 99;
  assert.throws(() => verify(changed));
  assert.doesNotMatch(JSON.stringify(r), /Mara|Jules|Alex|E1041|payroll@|transcript|eligibility roster/);
});

test('n8n bridge will not resume a skipped approval, submit unsigned data or retry on uncertainty', () => {
  const a = phase('payroll', { scenario: 'lost' });
  assert.throws(() => phase('stage', a));
  assert.throws(() => phase('payroll', { scenario: 'lost', approved: true }));
  const b = phase('meeting', a);
  const c = phase('policy', b);
  assert.throws(() => phase('submit', c));
  const d = phase('stage', c);
  assert.throws(() => phase('submit', { ...d, retired: 1 }));
  const e = phase('submit', d);
  assert.equal(e.status, 'checking');
  assert.throws(() => phase('retry', e));
  assert.throws(() => phase('submit', e));
  assert.equal(phase('lookup', e).status, 'verified');
});

test('the receipt CLI reproduces a browser artifact and never echoes rejected content', () => {
  const command = join(__dirname, '../launch/replay.cjs');
  const cli = (name, input) => spawnSync(process.execPath, [command, name], { input, encoding: 'utf8' });
  const r = cli('revision');
  assert.deepEqual(JSON.parse(r.stdout), receipt(run('revision')));
  assert.equal(JSON.parse(cli('--verify', r.stdout).stdout).reproduced, true);
  const bad = cli('--verify', 'untrusted data'.repeat(6000));
  assert.notEqual(bad.status, 0);
  assert.doesNotMatch(bad.stderr, /untrusted data/);
  assert.equal(cli('--matrix').status, 0);
});

test('the saved n8n handoff matches the command-line producer and resumes at the withdrawal', () => {
  const { fromFile } = require('../launch/engine');
  const saved = require('../launch/return-for-review.json');
  const file = join(__dirname, '../launch/replay.cjs');
  const made = spawnSync(process.execPath, [file, '--handoff', 'revision'], { encoding: 'utf8' });
  assert.equal(made.status, 0);
  assert.deepEqual(JSON.parse(made.stdout), saved);
  const s = fromFile(saved);
  assert.equal(next(s).code, 'withdraw');
  assert.deepEqual(receipt(s), saved.checkpoint);
  assert.equal(s.receipts.size, 0);
  for (let i = 0; i < 8 && next(s); i++) move(s);
  assert.deepEqual(receipt(s), receipt(run('revision')));
  const valid = spawnSync(process.execPath, [file, '--verify'], {
    input: JSON.stringify(saved),
    encoding: 'utf8',
  });
  assert.equal(valid.status, 0);
  assert.equal(JSON.parse(valid.stdout).status, 'hold');
});

test('a modified review envelope, a premature checkpoint or a substituted final result cannot resume', () => {
  const { fromFile } = require('../launch/engine');
  const saved = require('../launch/return-for-review.json');
  for (const invalid of [
    { ...saved, checks: 3 },
    { ...saved, submissions: 1 },
    { ...saved, receipt: 'ACK-1' },
    { ...saved, scenario: 'access' },
    { ...saved, operator: 'other' },
    { ...saved, checkpoint: receipt(fresh('revision')) },
    { ...saved, checkpoint: receipt(run('revision')) },
    { ...saved, checkpoint: { ...saved.checkpoint, retired: 0 } },
  ])
    assert.throws(() => fromFile(invalid));
  assert.deepEqual(receipt(fromFile(saved.checkpoint)), saved.checkpoint);
});
