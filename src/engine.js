'use strict';

// A single reconciliation engine runs in the browser, CLI and webhook service.
const Cutover = (() => {
  const rates = Object.freeze({ basic: 4200, plus: 9500, waive: 0 });
  const headers = { roster: 'employee_id,name,plan', deductions: 'employee_id,plan,amount' };
  const limit = 2000;

  class InputError extends Error {}
  function check(valid, message) {
    if (!valid) throw new InputError(message);
  }
  function fields(value, keys) {
    check(
      value &&
        typeof value === 'object' &&
        !Array.isArray(value) &&
        Object.keys(value).length === keys.length &&
        keys.every((k) => Object.hasOwn(value, k)),
      'Expected exactly ' + keys.join(', ') + '.',
    );
  }

  // One physical line per record keeps source references unambiguous.
  function parseLine(line, location) {
    const cells = [];
    let position = 0;
    for (;;) {
      let value = '';
      if (line[position] === '"') {
        position++;
        for (;;) {
          check(position < line.length, location + ' has an unclosed quote.');
          const c = line[position++];
          if (c !== '"') value += c;
          else if (line[position] === '"') {
            value += '"';
            position++;
          } else break;
        }
        check(position === line.length || line[position] === ',', location + ' has text after a quote.');
      } else {
        while (position < line.length && line[position] !== ',') {
          check(line[position] !== '"', location + ' has an unexpected quote.');
          value += line[position++];
        }
      }
      cells.push(value.trim());
      if (position === line.length) break;
      position++;
    }
    check(cells.length === 3, location + ' needs three columns.');
    return cells;
  }
  function parse(csv, kind) {
    check(typeof csv === 'string' && csv.length <= 250000, 'Invalid or oversized ' + kind + ' file.');
    const lines = csv
      .replace(/^\uFEFF/, '')
      .replace(/\r\n/g, '\n')
      .replace(/\n+$/, '')
      .split('\n');
    check(lines.shift() === headers[kind], 'Expected the ' + kind + ' header ' + headers[kind] + '.');
    check(lines.length <= limit, 'Each file is limited to ' + limit + ' rows.');
    if (kind === 'roster') check(lines.length > 0, 'The roster needs at least one person.');
    const byId = new Map();
    lines.forEach((line, index) => {
      const number = index + 2;
      const at = kind + ' line ' + number;
      check(line.length <= 512 && !/[\x00-\x1f\x7f]/.test(line), at + ' is invalid or too long.');
      const [id, second, third] = parseLine(line, at);
      check(/^[A-Z][A-Z0-9-]{1,23}$/.test(id), at + ' needs an uppercase employee ID.');
      const plan = kind === 'roster' ? third : second;
      check(Object.hasOwn(rates, plan), at + ' needs basic, plus or waive.');
      const record = { plan, line: number };
      if (kind === 'roster') {
        check(second.length > 0 && second.length <= 80, at + ' needs a name of 1–80 characters.');
        record.name = second;
      } else {
        check(
          /^(0|[1-9]\d{0,5})\.\d\d$/.test(third),
          at + ' needs a nonnegative amount with two decimals.',
        );
        record.cents = Number(third.replace('.', ''));
      }
      if (!byId.has(id)) byId.set(id, []);
      byId.get(id).push(record);
    });
    return byId;
  }
  const money = (cents) =>
    (cents < 0 ? '−' : '') +
    '$' +
    (Math.abs(cents) / 100).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  const reasons = {
    duplicate: ['Duplicate election', 'Obtain a single confirmed election before comparing deductions.'],
    orphan: ['No election', 'Confirm the employee ID and locate the missing election.'],
    repeated: ['Duplicate deduction', 'Check the payroll export for a repeated deduction.'],
    missing: ['Missing deduction', 'Request the missing payroll row for this election.'],
    plan: ['Plan mismatch', 'Reconcile the payroll plan with the signed election.'],
    amount: ['Amount mismatch', 'Check the per-period rate against the payroll export.'],
    match: ['Matched', 'No action needed.'],
  };
  function compare(id, elections = [], posted = []) {
    const election = elections[0];
    const expected = elections.length > 1 ? null : election ? rates[election.plan] : 0;
    const actual = posted.reduce((sum, row) => sum + row.cents, 0);
    const problems = [];
    if (!election) problems.push('orphan');
    if (elections.length > 1) problems.push('duplicate');
    if (posted.length > 1) problems.push('repeated');
    if (elections.length === 1) {
      if (!posted.length && expected !== 0) problems.push('missing');
      if (posted.some((row) => row.plan !== election.plan)) problems.push('plan');
      if (posted.length && actual !== expected) problems.push('amount');
    }
    return {
      id,
      name: election?.name ?? 'Unlisted employee',
      elections,
      posted,
      expected,
      actual,
      difference: expected === null ? null : actual - expected,
      status: problems[0] || 'match',
      problems,
    };
  }
  function reconcile(input) {
    fields(input, ['eventId', 'roster', 'deductions']);
    const { eventId, roster, deductions } = input;
    check(
      typeof eventId === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(eventId),
      'Use a 1–64 character event ID with letters, digits, hyphens or underscores.',
    );
    const elections = parse(roster, 'roster');
    const payroll = parse(deductions, 'deductions');
    const ids = new Set([...elections.keys(), ...payroll.keys()]);
    const rows = [...ids].map((id) => compare(id, elections.get(id), payroll.get(id)));
    const issues = rows.filter((row) => row.problems.length).length;
    const unresolved = rows.some((row) => row.difference === null);
    const varianceCents = unresolved ? null : rows.reduce((sum, row) => sum + row.difference, 0);
    const grossCents = unresolved ? null : rows.reduce((sum, row) => sum + Math.abs(row.difference), 0);
    return {
      summary: {
        eventId,
        route: issues ? 'review' : 'ready',
        employees: rows.length,
        issues,
        varianceCents,
      },
      grossCents,
      rows,
    };
  }
  function handoff(summary) {
    const { employees, issues, varianceCents } = summary;
    const net = varianceCents === null ? 'unresolved' : money(varianceCents);
    return issues
      ? {
          channel: 'ops-review',
          message:
            'Hold the launch. ' +
            issues +
            ' of ' +
            employees +
            ' records need review. Net variance is ' +
            net +
            '. Request a corrected export before handoff.',
        }
      : {
          channel: 'launch-desk',
          message:
            'All ' +
            employees +
            ' records match the rate card. The reconciliation is ready for human sign-off.',
        };
  }
  function report(result) {
    return {
      ...result.summary,
      grossCents: result.grossCents,
      exceptions: result.rows
        .filter((r) => r.problems.length)
        .map((r) => ({
          reasons: r.problems,
          electionLines: r.elections.map((e) => e.line),
          payrollLines: r.posted.map((p) => p.line),
          differenceCents: r.difference,
        })),
    };
  }
  return { rates, reasons, fields, check, InputError, money, reconcile, handoff, report };
})();
if (typeof module !== 'undefined') module.exports = Cutover;
