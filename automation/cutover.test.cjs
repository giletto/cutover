'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { runInNewContext } = require('node:vm');
const { openStore } = require('../src/store.cjs');
const { createServer } = require('../src/server.cjs');
const examples = require('../src/demo.js');
const flow = require('./cutover.json');
const execute = process.env.CUTOVER_ENGINE_DIR ? require('./engine.cjs') : walk;

// Portable contract check for the exact subset of nodes in this trusted export.
// Only expressions checked into the repo are code. Fixtures are passed as data.
async function walk(graph, entry, body, request = {}) {
  const nodes = new Map(graph.nodes.map(n => [n.name, n]));
  const results = new Map();
  let json = body ? { body, headers: { 'content-type': 'application/json', ...request.headers } } : {};
  let name = entry;
  function evaluate(source) {
    if (!source.startsWith('={{')) return source;
    const $ = key => ({ first: () => ({ json: results.get(key) }) });
    return runInNewContext(source.slice(3, -2), { $json: json, $ }, { timeout: 300 });
  }
  for (let i = 0; i < graph.nodes.length; i++) {
    const { type, parameters: p } = nodes.get(name);
    let output = 0;
    switch (type.split('.')[1]) {
      case 'manualTrigger':
      case 'webhook':
        break;
      case 'set':
        json = p.mode === 'raw' ? JSON.parse(p.jsonOutput)
          : Object.fromEntries(p.assignments.assignments.map(a => [a.name, evaluate(a.value)]));
        break;
      case 'httpRequest': {
        const result = await fetch(p.url, {
          method: p.method, headers: { 'content-type': 'application/json' },
          body: JSON.stringify(evaluate(p.jsonBody)), redirect: 'error',
          signal: AbortSignal.timeout(p.options.timeout),
        });
        json = { statusCode: result.status, body: await result.json() };
        break;
      }
      case 'if': {
        const [condition] = p.conditions.conditions;
        assert.equal(condition.operator.operation, 'true');
        output = evaluate(condition.leftValue) === true ? 0 : 1;
        break;
      }
      case 'stopAndError':
        return { node: name, error: evaluate(p.errorMessage) };
      default:
        assert.fail('Unsupported node ' + type);
    }
    results.set(name, json);
    if (!graph.connections[name]) return { node: name, receipt: json };
    name = graph.connections[name].main[output][0].node;
  }
  assert.fail('Unexpected cycle');
}

async function fixture(t, adapt = store => store, template = flow) {
  const store = openStore(':memory:');
  const server = createServer(adapt(store));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(() => { store.close(); resolve(); })));
  const run = (body, request) => {
    const graph = structuredClone(template);
    for (const { type, parameters } of graph.nodes) {
      if (type !== 'n8n-nodes-base.httpRequest') continue;
      assert.match(parameters.url, /^http:\/\/127\.0\.0\.1:4317\/api\/(runs|outbox|rehearsal\/(payroll|meeting|policy|stage|submit|lookup|retry))$/);
      parameters.url = parameters.url.replace(':4317/', ':' + server.address().port + '/');
    }
    const start = graph.nodes.find(n => n.type.endsWith(body ? '.webhook' : '.manualTrigger'));
    return execute(graph, start.name, body, request);
  };
  return { store, run, server };
}

test('inactive local workflow has valid links, bounded retries and no credentials', () => {
  const names = new Set(flow.nodes.map(n => n.name));
  assert.equal(names.size, flow.nodes.length);
  assert.equal(flow.active, false);
  assert.equal(flow.settings.saveDataSuccessExecution, 'none');
  assert.equal(flow.settings.saveDataErrorExecution, 'none');
  for (const n of flow.nodes) {
    assert.equal(n.credentials, undefined);
    if (n.type.endsWith('.webhook')) {
      assert.equal(n.parameters.httpMethod, 'POST');
      assert.equal(n.parameters.responseMode, 'lastNode');
      assert.equal(n.parameters.options.ipWhitelist, '127.0.0.1,::1,::ffff:127.0.0.1');
    }
    if (n.type.endsWith('.httpRequest')) {
      assert.equal(n.retryOnFail, true);
      assert.equal(n.maxTries, 2);
      assert.equal(n.parameters.options.redirect.redirect.followRedirects, false);
      assert.equal(n.parameters.options.response.response.fullResponse, true);
      assert.equal(n.parameters.options.response.response.neverError, true);
    }
    for (const link of flow.connections[n.name]?.main.flat() || []) assert.ok(names.has(link.node));
  }
});

test('manual example holds launch and replay preserves the original receipt', async t => {
  const { store, run } = await fixture(t);
  const first = await run();
  const replay = await run();
  const rows = store.audit();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].varianceCents, -3600);
  assert.equal(first.node, 'Return receipt');
  assert.deepEqual(first.receipt, { runId: rows[0].runId, channel: 'ops-review', replayed: false });
  assert.deepEqual(replay.receipt, { ...first.receipt, replayed: true });
  assert.doesNotMatch(rows[0].message, /Asha|Sam|E00[12]/);
});

test('a clean webhook completes a previously interrupted run and matches CLI replay', async t => {
  const { store, run } = await fixture(t);
  const pending = store.run(examples.ready);
  assert.equal(store.audit()[0].channel, null);
  const { receipt } = await run(examples.ready);
  assert.deepEqual(receipt, { runId: pending.runId, channel: 'launch-desk', replayed: false });
  assert.equal(store.dispatch(examples.ready).handoff.replayed, true);
});

test('scoped webhook hands off a correction without bypassing independent sign-off', async t => {
  const { run, store } = await fixture(t);
  const { review, ready } = require('../src/launch.js');
  const verify = require('../examples/signoff/verify.json');
  const approve = require('../examples/signoff/approve.json');
  assert.equal((await run(review)).receipt.channel, 'ops-review');
  assert.equal((await run(ready)).receipt.channel, 'launch-desk');
  const [held, corrected] = store.audit();
  assert.equal(held.history.at(-1).replacement, ready.eventId);
  assert.equal(corrected.history.at(-1).status, 'pending');
  assert.throws(() => store.decide({ ...verify, actor: 'iris' }), /different reviewer/);
  assert.equal(store.decide(verify).status, 'verified');
  assert.equal(store.decide(approve).status, 'approved');
  assert.equal((await run(ready)).receipt.replayed, true);
  assert.equal(store.audit().length, 2);
  assert.equal(store.audit()[1].history.length, 3);
});

test('ambiguous elections with unknown variance escalate', async t => {
  const { run, store } = await fixture(t);
  const { receipt } = await run(examples.ambiguous);
  assert.equal(receipt.channel, 'ops-review');
  assert.equal(store.audit()[0].varianceCents, null);
});

test('bad files and reused IDs stop before queuing', async t => {
  const { run, store } = await fixture(t);
  assert.equal((await run({ eventId: 'bad' })).node, 'Do not queue');
  store.run(examples.ready);
  const result = await run({ ...examples.review, eventId: examples.ready.eventId });
  assert.match(result.error, /conflict/i);
  assert.deepEqual(store.audit().map(row => row.channel), [null]);
});

test('the bridge rejects browser origins and non-JSON posts', async t => {
  const { run, store } = await fixture(t);
  for (const headers of [{ origin: 'https://client.example' }, { 'content-type': 'text/plain' }]) {
    assert.equal((await run(examples.ready, { headers })).node, 'Do not queue');
  }
  assert.equal(store.audit().length, 0);
});

test('an inconsistent ready response cannot pass the routing gate', async t => {
  const { run, store } = await fixture(t, db => ({
    ...db, run: input => ({ ...db.run(input), route: 'ready' }),
  }));
  assert.equal((await run(examples.review)).node, 'Do not queue');
  assert.equal(store.audit()[0].channel, null);
});

test('a mismatched receipt fails visibly, then the original event restores certainty', async t => {
  let first = true;
  const { run, store } = await fixture(t, db => ({
    ...db, outbox: input => {
      const receipt = db.outbox(input);
      if (!first) return receipt;
      first = false;
      return { ...receipt, runId: 'run-stale' };
    },
  }));
  assert.equal((await run(examples.review)).node, 'Replay same event');
  assert.equal((await run(examples.review)).receipt.replayed, true);
  assert.equal(store.audit().length, 1);
});

if (process.env.CUTOVER_ENGINE_DIR) {
  test('n8n webhook rejects a simulated off-host client', async t => {
    const { run, store } = await fixture(t);
    assert.equal((await run(examples.ready, { ip: '192.0.2.1' })).status, 403);
    assert.equal(store.audit().length, 0);
  });

  test('n8n retries a dropped acknowledgement without duplicating the handoff', async t => {
    const { run, store, server } = await fixture(t);
    let attempts = 0;
    server.prependListener('request', (request, response) => {
      if (request.url !== '/api/outbox' || ++attempts !== 1) return;
      // Simulate a disconnect after the first commit, before the client gets its receipt.
      response.end = () => response.destroy();
    });
    const { receipt } = await run(examples.ready);
    assert.equal(attempts, 2);
    assert.equal(receipt.replayed, true);
    assert.equal(store.audit().length, 1);
  });
}

const rehearsal = require('./launch.json');
test('launch exercise graph is local, bounded and has only reachable nodes', () => {
  assert.equal(rehearsal.active,false);
  assert.equal(rehearsal.settings.saveManualExecutions,false);
  assert.equal(rehearsal.settings.saveDataSuccessExecution,'none');
  assert.equal(rehearsal.settings.saveDataErrorExecution,'none');
  const nodes = new Map(rehearsal.nodes.map(n=>[n.name,n]));
  const seen = new Set();
  function visit(name, stack=[]) {
    assert.ok(nodes.has(name));
    assert.ok(!stack.includes(name),'No unbounded cycles');
    seen.add(name);
    for (const link of rehearsal.connections[name]?.main.flat() || []) visit(link.node,[...stack,name]);
  }
  for (const n of rehearsal.nodes) {
    assert.equal(n.credentials,undefined);
    if (n.type.endsWith('.webhook') || n.type.endsWith('.manualTrigger')) visit(n.name);
    if (n.type.endsWith('.webhook')) assert.equal(n.parameters.options.ipWhitelist,'127.0.0.1,::1,::ffff:127.0.0.1');
    if (n.type.endsWith('.httpRequest')) {
      assert.equal(n.maxTries,2);
      assert.equal(n.parameters.options.redirect.redirect.followRedirects,false);
      assert.equal(n.parameters.options.timeout,5000);
    }
  }
  assert.equal(seen.size,rehearsal.nodes.length);
});

test('the combined manual n8n run looks up a lost reply without writing to live operator tables', async t=>{
  const {run,store} = await fixture(t,undefined,rehearsal);
  const result = await run();
  assert.equal(result.node,'Verified handoff');
  assert.deepEqual(result.receipt,{route:'verified',scenario:'lost',status:'verified',checks:3,packetRetired:0,
    submissions:1,lookups:1,stored:1,receipt:'ACK-1'});
  assert.deepEqual(store.audit(),[]);
});

test('combined n8n late changes retire the packet and return for review before submission', async t=>{
  const {run} = await fixture(t,undefined,rehearsal);
  for(const scenario of ['revision','access','revoked']){
    const result = await run({scenario});
    assert.equal(result.node,'Return for review');
    const {fromFile, next, inspect, advance} = require('../launch/engine');
    const replay = fromFile(result.receipt);
    assert.equal(replay.scenario,scenario);
    assert.equal(result.receipt.submissions,0);
    assert.equal(result.receipt.packetRetired,1);
    assert.equal(next(replay).code, {revision:'withdraw',access:'restore',revoked:'propose'}[scenario]);
    for (let i=0; i<8 && next(replay); i++) {
      const {code,options} = next(replay);
      advance(replay,options.length ? {code,choice:options[0]} : {code});
    }
    assert.equal(inspect(replay).status,'verified');
    assert.equal(replay.receipts.size,1);
  }
});

test('the combined n8n retry branch requires a confirmed absence, and wrong receipts never report success', async t=>{
  const {run} = await fixture(t,undefined,rehearsal);
  const clean = await run({scenario:'clean'});
  assert.equal(clean.receipt.lookups,0);
  assert.equal(clean.receipt.submissions,1);
  const retry = await run({scenario:'outage'});
  assert.equal(retry.receipt.submissions,2);
  assert.equal(retry.receipt.lookups,1);
  assert.equal(retry.receipt.stored,1);
  const wrong = await run({scenario:'mismatch'});
  assert.equal(wrong.node,'Hold for reconciliation');
  assert.equal(wrong.receipt.status,'quarantined');
  assert.equal(wrong.receipt.receipt,'none');
  assert.equal(wrong.receipt.submissions,1);
});

test('the launch webhook refuses caller-defined approvals, unknown cases and browser-origin submissions', async t=>{
  const {run} = await fixture(t,undefined,rehearsal);
  assert.equal((await run({scenario:'lost',actor:'alex'})).node,'Do not queue');
  assert.equal((await run({scenario:'unsupported'})).node,'Do not queue');
  assert.equal((await run({scenario:'lost'},{headers:{origin:'http://example.test'}})).node,'Do not queue');
});
