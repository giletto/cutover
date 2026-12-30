'use strict';

// Actors are fictional fixtures. A real integration must supply a verified principal.
const LaunchReview = (() => {
  const operators = {
    iris: { name: 'Iris Lee', client: 'northline', duties: ['submit', 'verify'] },
    noa: { name: 'Noa Cruz', client: 'northline', duties: ['verify'] },
    kim: { name: 'Kim Roy', client: 'northline', duties: ['verify', 'approve'] },
    alex: { name: 'Alex Lim', client: 'northline', duties: ['approve'] },
    sam: { name: 'Sam Patel', client: 'orchid', duties: ['submit'] },
    remy: { name: 'Remy Park', client: 'orchid', duties: ['verify'] },
    lea: { name: 'Lea Shah', client: 'orchid', duties: ['approve'] },
  };
  const labels = {
    blocked: 'Exceptions open',
    pending: 'Operations check',
    verified: 'Controller review',
    approved: 'Signed off',
    returned: 'Correction requested',
    superseded: 'Replaced',
  };
  const reasons = {
    balanced: 'Files and totals checked',
    authorized: 'Independent review complete',
    source: 'Source needs correction',
    period: 'Check the pay period',
    consent: 'Missing client confirmation',
  };
  class ReviewError extends Error {}
  function ensure(ok, message) {
    if (!ok) throw new ReviewError(message);
  }
  function event(actor, action, status, reason, at) {
    return { actor, action, status, reason, at };
  }
  function submit(report, previous, samePopulation, at) {
    const { batch: b, eventId, issues } = report;
    ensure(b, 'Only scoped batches can be reviewed.');
    if (previous) {
      ensure(previous.eventId === b.replaces, 'The correction must reference the latest event.');
      ensure(
        previous.batch.client === b.client &&
          previous.batch.period === b.period &&
          previous.batch.rateCard === b.rateCard,
        'The client, pay period and rates must match.',
      );
      ensure(
        ['blocked', 'returned'].includes(previous.status),
        'This batch is not open for a correction.',
      );
      ensure(samePopulation, 'Correction changed the roster of employee IDs. Resolve this separately.');
      ensure(eventId !== b.replaces, 'A correction needs a new event ID.');
    } else {
      ensure(b.replaces === null, 'The referenced batch is unavailable for this client and period.');
    }
    const maker = Object.keys(operators).find(
      (k) => operators[k].client === b.client && operators[k].duties.includes('submit'),
    );
    ensure(maker, 'No intake operator for this client.');
    const first = event(
      maker,
      'submit',
      issues ? 'blocked' : 'pending',
      issues ? 'exceptions' : 'balanced',
      at,
    );
    const replaced = previous
      ? { ...event(maker, 'replace', 'superseded', 'correction', at), replacement: eventId }
      : null;
    return { first, replaced };
  }
  function decide(report, history, request, at) {
    const allowed = ['eventId', 'expectedStep', 'actor', 'action', 'reason'];
    ensure(
      request &&
        typeof request === 'object' &&
        !Array.isArray(request) &&
        Object.keys(request).length === allowed.length &&
        allowed.every((k) => Object.hasOwn(request, k)),
      'Supply event ID, expected step, actor, action and reason.',
    );
    const { actor, action, reason, eventId, expectedStep } = request;
    ensure(
      report.batch && report.eventId === eventId && history.length,
      'Review requires a scoped event.',
    );
    ensure(expectedStep === history.length, 'Review changed. Reload the current step.');
    const status = history.at(-1).status;
    ensure(
      !report.issues &&
        report.varianceCents === 0 &&
        report.route === 'ready' &&
        ['pending', 'verified'].includes(status),
      'This batch cannot advance.',
    );
    const duty = status === 'pending' ? 'verify' : 'approve';
    ensure(action === duty || action === 'return', 'Decision does not match the current step.');
    ensure(
      typeof actor === 'string' &&
        Object.hasOwn(operators, actor) &&
        operators[actor].client === report.batch.client,
      'Select an operator assigned to this client.',
    );
    ensure(!history.some((item) => item.actor === actor), 'Use a different reviewer at each step.');
    ensure(operators[actor].duties.includes(duty), 'Reviewer lacks permission for this step.');
    if (action === 'return') {
      ensure(
        ['source', 'period', 'consent'].includes(reason),
        'Select a reason for returning the batch.',
      );
      return event(actor, action, 'returned', reason, at);
    }
    ensure(reason === (action === 'verify' ? 'balanced' : 'authorized'), 'Confirm the required review.');
    return event(actor, action, action === 'verify' ? 'verified' : 'approved', reason, at);
  }
  return { operators, labels, reasons, submit, decide, ReviewError };
})();
if (typeof module !== 'undefined') module.exports = LaunchReview;
