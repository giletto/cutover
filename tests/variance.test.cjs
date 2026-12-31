'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { preview } = require('../src/variance');
const { report, reconcile } = require('../src/engine');
const { review, ambiguous, renewal } = require('../src/launch');

test('all sixteen June correction combinations agree with the remaining row amounts', () => {
  const source = report(reconcile(review));
  const copy = structuredClone(source);
  for (let mask = 0; mask < 16; mask++) {
    const amounts = [-3600, 5300, -4200, 9500];
    const fixed = new Set(amounts.map((_, i) => i).filter((i) => (mask >> i) & 1));
    const keep = amounts.filter((_, i) => !fixed.has(i));
    const { over, short, net, gross, remaining } = preview(source, fixed);
    assert.equal(
      net,
      keep.reduce((a, b) => a + b, 0),
    );
    assert.equal(
      gross,
      keep.reduce((a, b) => a + Math.abs(b), 0),
    );
    assert.equal(remaining, keep.length);
    assert.equal(over + short, gross);
    assert.equal(over - short, net);
  }
  assert.deepEqual(source, copy);
  assert.equal(preview(source, new Set([3])).net, -2500);
});

test('a zero net preview never implies a clean file', () => {
  const sample = { exceptions: [100, -100, 0].map((differenceCents) => ({ differenceCents })) };
  assert.deepEqual(preview(sample), { over: 100, short: 100, gross: 200, net: 0, remaining: 3 });
  assert.equal(preview(sample, new Set([0, 1])).remaining, 1);
  assert.equal(preview(report(reconcile(renewal)), new Set([1, 17])).net, -5400);
});

test('a preview cannot clear ambiguity or silently skip an invalid selection', () => {
  assert.throws(() => preview(report(reconcile(ambiguous)), new Set([0])), /duplicate/);
  for (const invalid of [new Set([-1]), new Set([1.5]), new Set([4]), [1]])
    assert.throws(() => preview(report(reconcile(review)), invalid), /existing/);
});
