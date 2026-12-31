'use strict';
const assert = require('node:assert/strict');
const { runInNewContext } = require('node:vm');

// Portable contract check for the exact subset of nodes in this trusted export.
// Only expressions checked into the repo are code. Fixtures are passed as data.
async function walk(graph, entry, body, request = {}, visit = () => {}) {
  const nodes = new Map(graph.nodes.map((n) => [n.name, n]));
  const results = new Map();
  let json = body ? { body, headers: { 'content-type': 'application/json', ...request.headers } } : {};
  let name = entry;
  function evaluate(source) {
    if (!source.startsWith('={{')) return source;
    const $ = (key) => ({ first: () => ({ json: results.get(key) }) });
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
        json =
          p.mode === 'raw'
            ? JSON.parse(p.jsonOutput)
            : Object.fromEntries(p.assignments.assignments.map((a) => [a.name, evaluate(a.value)]));
        break;
      case 'httpRequest': {
        const result = await fetch(p.url, {
          method: p.method,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(evaluate(p.jsonBody)),
          redirect: 'error',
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
    visit({ name, type: type.split('.')[1], output, json });
    results.set(name, json);
    if (!graph.connections[name]) return { node: name, receipt: json };
    name = graph.connections[name].main[output][0].node;
  }
  assert.fail('Unexpected cycle');
}

module.exports = walk;
