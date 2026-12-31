'use strict';

// Only an approved report can produce a close notice. The sandbox receives
// counts and the exact revision, never a roster, amounts, names or actor IDs.
const Delivery = (() => {
  const review = typeof module !== 'undefined' ? require('./review') : LaunchReview;
  const core = typeof module !== 'undefined' ? require('./engine') : Cutover;
  const labels = {
    ready: 'Ready to submit',
    checking: 'Receipt required',
    confirmed: 'Receipt verified',
    mismatch: 'Receipt mismatch',
    exhausted: 'Manual reconciliation',
  };
  const notes = {
    post: 'Submitted the signed batch reference',
    lookup: 'Checked the receiver by client and period',
    unknown: 'No reliable response. Check the receiver before retrying.',
    missing: 'The receiver confirmed there is no record. A retry is safe.',
    confirmed: 'The receipt matches this exact correction.',
    mismatch: 'The response does not match the approved batch. Stop for investigation.',
    exhausted: 'Automatic attempts stopped. Ask Operations to reconcile the two ledgers.',
  };
  function validate(ticket) {
    core.fields(ticket, ['reference', 'eventId', 'rateCard', 'employees']);
    const { reference, eventId, rateCard, employees } = ticket;
    const card = typeof rateCard === 'string' && Object.hasOwn(core.cards, rateCard) && core.cards[rateCard];
    if (
      !card ||
      typeof reference !== 'string' ||
      !/^[a-z]+:20\d\d-(0[1-9]|1[0-2])$/.test(reference) ||
      !reference.startsWith(card.client + ':') ||
      reference.slice(-7) < card.from ||
      reference.slice(-7) > card.to ||
      typeof eventId !== 'string' ||
      !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(eventId) ||
      !Number.isSafeInteger(employees) ||
      employees < 1 ||
      employees > 2000
    ) {
      throw Error('Invalid batch notice.');
    }
    return ticket;
  }
  function notice(report, history) {
    if (
      !report?.batch ||
      report.route !== 'ready' ||
      report.issues !== 0 ||
      report.varianceCents !== 0 ||
      report.grossCents !== 0 ||
      !Array.isArray(history) ||
      history.length !== 3 ||
      history[0].action !== 'submit' ||
      history[0].status !== 'pending' ||
      history[2].status !== 'approved'
    )
      throw Error('Independent sign-off is required.');
    const maker = Object.hasOwn(review.operators, history[0].actor) && review.operators[history[0].actor];
    if (!maker || maker.client !== report.batch.client || !maker.duties.includes('submit'))
      throw Error('Intake operator does not match this client.');
    for (const i of [1, 2]) {
      const { actor, action, reason, at, status } = history[i];
      const checked = review.decide(
        report,
        history.slice(0, i),
        { eventId: report.eventId, expectedStep: i, actor, action, reason },
        at,
      );
      if (checked.status !== status) throw Error('Review trail is inconsistent.');
    }
    const { client, period, rateCard } = report.batch;
    return validate({
      reference: client + ':' + period,
      eventId: report.eventId,
      rateCard,
      employees: report.employees,
    });
  }
  const same = (a, b) => ['reference', 'eventId', 'rateCard', 'employees'].every((k) => a[k] === b[k]);

  function start(ticket) {
    return { ticket: validate({ ...ticket }), state: 'ready', writes: 0, checks: 0, receipt: null, log: [] };
  }

  // Persist this intent before any I/O. A crash always resumes with a lookup.
  function claim(job) {
    if (!['ready', 'checking'].includes(job.state)) throw Error('Delivery is closed.');
    const operation = job.state === 'ready' ? 'post' : 'lookup';
    const writes = job.writes + Number(operation === 'post');
    const checks = job.checks + Number(operation === 'lookup');
    if (writes > 3 || checks > 5) return { ...job, state: 'exhausted', log: [...job.log, 'exhausted'] };
    return { ...job, writes, checks, state: 'checking', log: [...job.log, operation] };
  }

  function settle(job, result) {
    const operation = job.log.at(-1);
    if (job.state !== 'checking' || !['post', 'lookup'].includes(operation))
      throw Error('No outstanding attempt.');
    const finish = (state, event, receipt = null) => ({ ...job, state, receipt, log: [...job.log, event] });
    if (result?.kind === 'unknown')
      return job.checks === 5 ? finish('exhausted', 'exhausted') : finish('checking', 'unknown');
    if (operation === 'lookup' && result?.kind === 'missing')
      return job.writes >= 3 ? finish('exhausted', 'exhausted') : finish('ready', 'missing');
    if (result?.kind === 'accepted') {
      const r = result.receipt;
      try {
        core.fields(r, ['id', 'ticket']);
        if (
          typeof r.id === 'string' &&
          /^ACK-[1-9]\d{0,12}$/.test(r.id) &&
          same(validate(r.ticket), job.ticket)
        )
          return finish('confirmed', 'confirmed', r.id);
      } catch {
        /* Malformed receipts are quarantined without retaining their body. */
      }
    }
    return finish('mismatch', 'mismatch');
  }

  // Browser-only, in-memory counterpart of the separate SQLite receiver.
  function simulate(job, receipts, fault = 'none') {
    const pending = claim(job);
    if (pending.state === 'exhausted') return pending;
    const { ticket } = pending;
    const operation = pending.log.at(-1);
    if (fault === 'unavailable') return settle(pending, { kind: 'unknown' });
    if (operation === 'post' && !receipts.has(ticket.reference)) {
      receipts.set(ticket.reference, { id: 'ACK-' + (receipts.size + 1), ticket: { ...ticket } });
    }
    const receipt = receipts.get(ticket.reference);
    if (fault === 'lost') return settle(pending, { kind: 'unknown' });
    if (fault === 'mismatch')
      return settle(pending, {
        kind: 'accepted',
        receipt: {
          id: 'ACK-1',
          ticket: { ...ticket, eventId: ticket.eventId === 'other' ? 'wrong' : 'other' },
        },
      });
    return settle(pending, receipt ? { kind: 'accepted', receipt } : { kind: 'missing' });
  }
  return { labels, notes, notice, validate, same, start, claim, settle, simulate };
})();
if (typeof module !== 'undefined') module.exports = Delivery;
