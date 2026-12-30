'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { reconcile, report, handoff, InputError } = require('../src/engine');
const { openStore, Conflict } = require('../src/store.cjs');
const { review, ready, ambiguous } = require('../src/demo');
const sample = (roster, deductions) => ({
  eventId: 'test',
  roster: 'employee_id,name,plan\n' + roster,
  deductions: 'employee_id,plan,amount\n' + deductions,
});

test('all published fixtures agree with the browser', () => {
  for (const key of ['review', 'ready', 'ambiguous'])
    assert.deepEqual(require('../examples/' + key + '.json'), require('../src/demo')[key]);
});
test('gross variance reveals discrepancies hidden by netting', () => {
  const r = reconcile(review);
  assert.equal(r.summary.varianceCents, 7000);
  assert.equal(r.grossCents, 22600);
  assert.deepEqual(
    r.rows.slice(0, 4).map((x) => x.status),
    ['amount', 'plan', 'missing', 'repeated'],
  );
  assert.deepEqual(
    r.rows[3].posted.map((p) => p.line),
    [4, 25],
  );
  assert.equal(r.summary.issues, 4);
});
test('equal opposite amounts are still blocked', () => {
  const r = reconcile(sample('E1,A,basic\nE2,B,basic', 'E2,basic,42.01\nE1,basic,41.99'));
  assert.equal(r.summary.varianceCents, 0);
  assert.equal(r.grossCents, 2);
  assert.equal(handoff(r.summary).channel, 'ops-review');
});
test('duplicate elections keep both source lines and prevent publishing an estimate', () => {
  const r = reconcile(ambiguous);
  assert.equal(r.summary.varianceCents, null);
  assert.equal(r.grossCents, null);
  assert.deepEqual(report(r).exceptions[0].electionLines, [2, 26]);
  assert.equal(r.rows.at(-1).status, 'orphan');
});
test('a missing waived row is allowed and a plan-only difference is flagged', () => {
  const r = reconcile(sample('E1,A,waive\nE2,B,basic', 'E2,plus,42.00'));
  assert.equal(r.rows[0].status, 'match');
  assert.deepEqual(r.rows[1].problems, ['plan']);
});
test('accept BOM, CRLF, quotes and commas in names', () => {
  const input = sample('E1,"Patel, ""AJ""",plus', 'E1,plus,95.00');
  input.roster = '\uFEFF' + input.roster.replace('\n', '\r\n') + '\r\n';
  assert.equal(reconcile(input).rows[0].name, 'Patel, "AJ"');
});
test('reports and default outbox exclude employee names and IDs', () => {
  const r = reconcile(review);
  assert.doesNotMatch(JSON.stringify([report(r), handoff(r.summary)]), /Nora|Flores|E1041/);
});
test('invalid values, shapes and headers fail closed', () => {
  for (const input of [
    null,
    { ...ready, eventId: '../job' },
    { ...ready, extra: true },
    { ...ready, roster: '' },
    { ...ready, roster: 'employee_id,name,plan\n' },
    sample('E1,A,constructor', ''),
    sample('e1,A,plus', ''),
    sample('E1,"A,plus', ''),
    sample('E1,"A"x,plus', ''),
    sample('E1,A,plus,x', ''),
    sample('E1,,plus', ''),
    ...['1', '-1.00', '31.234', '1e3', '0x12', 'NaN', '001.00', ''].map((s) =>
      sample('E1,A,plus', 'E1,plus,' + s),
    ),
  ])
    assert.throws(() => reconcile(input), InputError);
});
test('upper row and file bounds are enforced', () => {
  assert.throws(() => reconcile(sample('E1,A,plus\n'.repeat(2001), '')), InputError);
  assert.throws(() => reconcile(sample('E1,A,plus', 'x'.repeat(250001))), InputError);
});
test('row order cannot change aggregate outcomes', () => {
  for (const input of [ready, review, ambiguous]) {
    const [header, ...body] = input.deductions.split('\n');
    for (let i = 0; i < body.length; i++) {
      body.unshift(body.pop());
      assert.deepEqual(
        reconcile({ ...input, deductions: [header, ...body].join('\n') }).summary,
        reconcile(input).summary,
      );
    }
  }
});
test('reject changed content with the same ID and preserve first handoff', () => {
  const s = openStore(':memory:');
  try {
    const first = s.dispatch(review);
    assert.throws(() => s.dispatch({ ...ready, eventId: review.eventId }), Conflict);
    assert.equal(s.audit().length, 1);
    assert.equal(s.dispatch(review).handoff.runId, first.runId);
    assert.equal(s.dispatch(review).replayed, true);
  } finally {
    s.close();
  }
});
test('interruption between run and outbox can be repaired on a later dispatch', () => {
  const s = openStore(':memory:');
  try {
    const run = s.run(ready);
    assert.equal(s.audit()[0].channel, null);
    assert.throws(
      () => s.outbox({ runId: run.runId, message: 'test', channel: 'ops-review' }),
      Conflict,
    );
    assert.throws(
      () => s.outbox({ runId: run.runId, message: 'unreviewed text', channel: 'launch-desk' }),
      Conflict,
    );
    const recovered = s.dispatch(ready);
    assert.equal(recovered.replayed, true);
    assert.equal(recovered.handoff.replayed, false);
    assert.equal(recovered.handoff.channel, 'launch-desk');
    assert.throws(
      () => s.outbox({ runId: run.runId, message: 'changed', channel: 'launch-desk' }),
      Conflict,
    );
    assert.equal(s.audit()[0].message, recovered.handoff.message);
  } finally {
    s.close();
  }
});
