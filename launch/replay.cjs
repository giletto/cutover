#!/usr/bin/env node
'use strict';
const { run, receipt, verify, cases, handoff, fromFile } = require('./engine');

async function input() {
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 65536) throw Error('Invalid size.');
    chunks.push(chunk);
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
}

async function main() {
  const [scenario = 'lost', ...extra] = process.argv.slice(2);
  if (scenario === '--handoff' && extra.length === 1) {
    const { phase } = require('./bridge.cjs');
    const checkpoint = ['payroll', 'meeting', 'policy', 'stage'].reduce((input, name) => phase(name, input), {
      scenario: extra[0],
    });
    console.log(JSON.stringify(handoff(verify(checkpoint)), null, 2));
    return;
  }
  if (extra.length) throw Error();
  if (scenario === '--matrix') {
    console.log('## Northline launch rehearsal\n');
    console.log('| Scenario | Checks passed | Retired packets | Submissions | Lookups | Stored | Outcome |');
    console.log('| --- | ---: | ---: | ---: | ---: | ---: | --- |');
    for (const [key, [label]] of Object.entries(cases)) {
      const item = receipt(run(key));
      const r = receipt(verify(item));
      if (r.status !== (key === 'mismatch' ? 'quarantined' : 'verified') || r.delivery.records !== 1)
        throw Error();
      console.log(
        '| ' +
          [
            label,
            r.passed + '/3',
            r.retired,
            r.delivery.submissions,
            r.delivery.lookups,
            r.delivery.records,
            r.status,
          ].join(' | ') +
          ' |',
      );
    }
    console.log('\nFictional approvals and an in-memory receiver. No external delivery.');
    return;
  }
  if (scenario === '--verify') {
    const r = receipt(fromFile(await input()));
    console.log(
      JSON.stringify({ reproduced: true, scenario: r.scenario, status: r.status, steps: r.commands.length }),
    );
    return;
  }
  console.log(JSON.stringify(receipt(run(scenario)), null, 2));
}
main().catch(() => {
  console.error(
    'Unable to replay. Choose a bundled scenario, --handoff revision|access|revoked or --verify on stdin.',
  );
  process.exitCode = 1;
});
