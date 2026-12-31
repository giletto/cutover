#!/usr/bin/env node
'use strict';
process.umask(0o077);
const { openStore } = require('./src/store.cjs');
const { receiver, step } = require('./src/receiver.cjs');
const { review, ready } = require('./src/launch');
const verify = require('./examples/signoff/verify.json');
const approve = require('./examples/signoff/approve.json');

async function run() {
  const [event, fault = 'none', ...rest] = process.argv.slice(2);
  const demo = event === '--demo';
  if (!event || rest.length || !['none', 'lost', 'unavailable', 'mismatch'].includes(fault)) {
    throw Error('usage');
  }
  const db = demo ? ':memory:' : process.env.CUTOVER_DB || 'cutover.sqlite';
  const store = openStore(db);
  const id = demo ? ready.eventId : event;
  let sandbox;
  try {
    if (demo) {
      store.dispatch(review);
      store.dispatch(ready);
      store.decide(verify);
      store.decide(approve);
    }
    store.delivery(id); // Reject invalid or unsigned batches before opening a receiver.
    sandbox = await receiver(demo ? ':memory:' : db + '.receipts.sqlite', fault);
    let job;
    do {
      job = await step(store, id, sandbox.base);
    } while (demo && ['ready', 'checking'].includes(job.state));
    const received = sandbox.count();
    console.log(JSON.stringify({ ...job, received }, null, 2));
    if (job.state === 'exhausted' || job.state === 'mismatch') process.exitCode = 2;
  } finally {
    if (sandbox) await sandbox.close();
    store.close();
  }
}
run().catch((error) => {
  console.error(
    error.message === 'usage'
      ? 'Usage: node delivery.cjs EVENT_ID|--demo [none|lost|unavailable|mismatch]'
      : 'Delivery stopped. Check independent approvals, the local ledgers and loopback availability.',
  );
  process.exitCode = 1;
});
