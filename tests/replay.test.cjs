'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const engine = require('../launch/engine');
const story = require('../replay/story');
const traces = require('../replay/routes');
const { record, bundle } = require('../automation/traces.cjs');

test('every published node name, HTTP checkpoint, and conditional branch matches the n8n contract', async () => {
  const actual = await record();
  assert.deepEqual(actual, traces);
  assert.equal(readFileSync(join(__dirname, '../replay/routes.js'), 'utf8'), bundle(actual));
  assert.doesNotMatch(JSON.stringify(actual), /@|E1041|northline:|transcript|127\.0\.0\.1/);
});

test('the replay reconstructs the same seven unattended outcomes and every intermediate receipt', () => {
  assert.deepEqual(Object.keys(traces), Object.keys(engine.cases));
  for (const key of Object.keys(engine.cases)) {
    const { trace, frames, result, download, review } = story.build(key);
    assert.deepEqual(engine.receipt(engine.fromFile(download)), result);
    assert.equal(trace.path.at(-1).step, result.commands.length);
    assert.deepEqual(frames.at(-1).nodes, trace.path);
    assert.deepEqual(
      frames.map((f) => f.group).filter((n, i, list) => i === list.indexOf(n)),
      [0, 1, 2, 3, 4],
    );
    for (const f of frames) {
      assert.equal(f.state.commands.length, f.step);
      const checkpoint = engine.receipt(f.state);
      assert.deepEqual(engine.receipt(engine.verify(checkpoint)), checkpoint);
      assert.ok(f.nodes.every((n) => n.step <= f.step));
      assert.doesNotMatch(JSON.stringify(checkpoint), /example\.test|E1041|Mara Chen/);
    }
    if (review) {
      assert.equal(result.passed, 2);
      assert.equal(result.delivery.submissions, 0);
      assert.equal(result.retired, 1);
      assert.equal(result.packet, null);
      assert.equal(
        engine.next(engine.fromFile(download)).code,
        { revision: 'withdraw', revoked: 'propose', access: 'restore' }[key],
      );
    } else assert.deepEqual(result, engine.receipt(engine.run(key)));
  }
});

test('timeout and retry positions replay only the commands visible at that point', () => {
  for (const scenario of ['lost', 'outage']) {
    const { frames } = story.build(scenario);
    const f = frames.find((f) => f.id === 'timeout');
    assert.deepEqual(f.state.job.log, ['post', 'unknown']);
    assert.equal(engine.next(f.state).code, 'lookup');
    assert.equal(f.state.receipts.size, scenario === 'lost' ? 1 : 0);
    assert.equal(f.nodes.at(-1).name, 'Receipt uncertain?');
    assert.equal(f.nodes.at(-1).branch, true);
  }
  const missing = story.build('outage').frames.find((f) => f.id === 'retry');
  assert.deepEqual(missing.state.job.log, ['post', 'unknown', 'lookup', 'missing']);
  assert.equal(missing.state.receipts.size, 0);
  assert.equal(engine.next(missing.state).code, 'submit');
});

test('links can select built-in chapters but cannot supply approvals', () => {
  const { story: review, index } = story.locationFor('#revision/review');
  assert.equal(review.frames[index].view.status, 'hold');
  for (const value of ['#revision/verified', '#mismatch/submit', '#lost/9999', '#__proto__/anything', '']) {
    const { story: current, index } = story.locationFor(value);
    assert.equal(index, 0);
    assert.equal(current.frames[index].state.history[0].status, 'blocked');
    assert.equal(current.frames[index].view.passed, 0);
  }
});
