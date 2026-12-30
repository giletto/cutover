'use strict';
const assert = require('node:assert/strict');
const { openStore } = require('./src/store.cjs');
const { money } = require('./src/engine');
const examples = require('./src/demo');
const batch = process.argv[2];
assert.ok(Object.hasOwn(examples, batch));
const store = openStore(':memory:');
try {
  const first = store.dispatch(examples[batch]);
  const retry = store.dispatch(examples[batch]);
  assert.equal(first.runId, retry.runId);
  assert.equal(retry.handoff.replayed, true);
  assert.equal(store.audit().length, 1);
  const fmt = (cents) => (cents === null ? 'Pending' : money(cents));
  console.log('## Payroll preflight · ' + batch);
  console.log('\n' + first.handoff.message + '\n');
  console.log('| IDs | Flagged | Net | Gross | Simulated queue |');
  console.log('| ---: | ---: | ---: | ---: | --- |');
  console.log(
    '| ' +
      [
        first.employees,
        first.issues,
        fmt(first.varianceCents),
        fmt(first.grossCents),
        first.handoff.channel,
      ].join(' | ') +
      ' |',
  );
  console.log('\nTwo submissions produced one stored handoff. All records are fictional.');
} finally {
  store.close();
}
