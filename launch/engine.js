'use strict';

// The only inputs are a scenario ID and an ordered set of fictional decisions.
// Rebuild state from the fixtures on every replay. Never trust a supplied verdict.
const LaunchRoom = (() => {
  const node = typeof module !== 'undefined';
  const payroll = node ? require('../src/engine') : Cutover;
  const approval = node ? require('../src/review') : LaunchReview;
  const delivery = node ? require('../src/delivery') : Delivery;
  const { workflow, privacy, Followups, policy, sync, triage } = node
    ? require('./partners')
    : LaunchPartners;
  const { JulyLaunch } = node ? require('./partners') : LaunchPartners;
  const files = { ...(node ? require('./fixtures') : LaunchFixtures), ...JulyLaunch };
  const cases = {
    lost: ['Lost receipt', 'The receiver saves the notice, but its reply never arrives.'],
    revision: ['Revised meeting', 'A new transcript changes a deadline and cancels an assignment.'],
    revoked: ['Policy withdrawn', 'The reviewer revokes the approved amount before handoff.'],
    access: ['Access removed', 'The enrollment handbook becomes restricted after approval.'],
    outage: ['Receiver offline', 'The first submission fails before the receiver saves anything.'],
    mismatch: ['Wrong receipt', 'The receiver returns a receipt for a different correction.'],
    clean: ['Normal handoff', 'Follow a launch without any interruption.'],
  };
  const time = (step) => new Date(Date.UTC(2026, 6, 1, 9, step)).toISOString();
  const fail = (message) => {
    throw Error(message);
  };

  function fresh(scenario) {
    if (typeof scenario !== 'string' || !Object.hasOwn(cases, scenario)) fail('Choose a supported scenario.');
    const initial = payroll.reconcile(files.initial);
    const report = payroll.report(initial);
    const meeting = workflow.ingest(null, files.meeting).record;
    return {
      scenario,
      initial,
      batch: initial,
      history: [approval.submit(report, null, false, time(0)).first],
      meeting,
      queue: Followups.sync(null, meeting),
      scan: null,
      decisions: [],
      sources: [],
      staged: null,
      retired: 0,
      incident: false,
      job: null,
      receipts: new Map(),
      commands: [],
      log: [
        { at: time(0), area: 'intake', code: 'open', text: 'Checked payroll, meeting notes and policies.' },
      ],
    };
  }

  function inspect(s) {
    const context = { events: s.decisions, sourceEvents: s.sources, asOf: files.day };
    const commuter = triage('What is the monthly transit allowance?', 'employee', context);
    const enrollment = triage('When do new hires enroll in benefits?', 'employee', context);
    const terms = policy.read(s.decisions, files.day);
    const checks = {
      payroll: s.history.at(-1).status === 'approved' && s.batch.summary.issues === 0,
      meeting: Boolean(
        s.meeting.packet &&
          s.scan?.revision === s.meeting.meeting.revision &&
          s.scan.asOf === files.day &&
          s.scan.overdue === 0,
      ),
      policy:
        terms.status === 'active' &&
        commuter.citations[0] === terms.current?.id &&
        enrollment.citations[0] === 'D01',
    };
    const passed = Object.values(checks).filter(Boolean).length;
    const version =
      passed !== 3
        ? null
        : {
            payroll: s.batch.summary.eventId,
            meeting: s.meeting.meeting.revision,
            policy: terms.current.id,
            enrollment: enrollment.citations[0],
            decisionRevision: terms.revision,
            sourceSequence: s.sources.length,
          };
    const current = version && JSON.stringify(version) === JSON.stringify(s.staged);
    const status = !current
      ? 'hold'
      : s.job?.state === 'confirmed'
        ? 'verified'
        : ['mismatch', 'exhausted'].includes(s.job?.state)
          ? 'quarantined'
          : s.job?.state === 'checking'
            ? 'checking'
            : 'staged';
    return { commuter, enrollment, terms, checks, passed, version, status };
  }

  function next(s, view = inspect(s)) {
    const choice = (area, code, label, options = []) => ({ area, code, label, options });
    const stage = s.history.at(-1).status;
    if (stage === 'blocked') return choice('payroll', 'correct', 'Check July export');
    if (stage === 'pending') return choice('payroll', 'verify', 'Verify as Noa');
    if (stage === 'verified') return choice('payroll', 'sign', 'Sign off as Alex');
    if (!s.meeting.packet)
      return s.meeting.meeting.revision === 1
        ? choice('meeting', 'assign', 'Approve masked recap', files.meeting.people)
        : choice('meeting', 'withdraw', 'Confirm withdrawal');
    if (!s.scan) return choice('meeting', 'scan', 'Check deadlines');
    if (sync.state(s.sources).D01) return choice('policy', 'restore', 'Restore access');
    if (view.terms.current?.state === 'pending') return choice('policy', 'approve', 'Approve as Dana');
    if (view.terms.status !== 'active')
      return choice('policy', 'propose', 'Propose allowance', s.incident ? [60, 80] : [80, 60]);
    if (!view.version) fail('A launch check has no resolution.');
    if (!s.staged) return choice('gate', 'stage', 'Stage packet');
    if (!s.incident) {
      if (s.scenario === 'revision') return choice('meeting', 'revision', 'Process new notes');
      if (s.scenario === 'revoked') return choice('policy', 'revoke', 'Withdraw policy');
      if (s.scenario === 'access') return choice('policy', 'restrict', 'Restrict handbook');
    }
    if (view.status === 'checking') return choice('delivery', 'lookup', 'Look up receipt');
    if (view.status === 'staged')
      return choice('delivery', 'submit', s.job ? 'Retry notice' : 'Submit notice');
    return null;
  }

  // Explicit allowlist of transitions. UI and CLI both use this reducer.
  function advance(s, input) {
    const view = inspect(s);
    const action = next(s, view);
    if (
      !action ||
      !input ||
      typeof input !== 'object' ||
      Array.isArray(input) ||
      input.code !== action.code ||
      Object.keys(input).sort().join(',') !== (action.options.length ? 'choice,code' : 'code') ||
      (action.options.length && !action.options.includes(input.choice))
    ) {
      fail('That action does not match the current step.');
    }
    const { code, choice } = input;
    const index = action.options.indexOf(choice);
    const at = time(s.log.length);
    const append = (command) => {
      s.decisions = policy.append(s.decisions, { ...command, expected: s.decisions.length }, at);
    };
    const report = payroll.report(s.batch);
    let text;
    switch (code) {
      case 'correct': {
        const updated = payroll.reconcile(files.correction);
        const same =
          JSON.stringify(payroll.population(updated)) === JSON.stringify(payroll.population(s.batch));
        const prev = { ...report, status: s.history.at(-1).status };
        const change = approval.submit(payroll.report(updated), prev, same, at);
        s.originalHistory = [...s.history, change.replaced];
        s.history = [change.first];
        s.batch = updated;
        text = updated.summary.issues + ' exceptions after the July correction.';
        break;
      }
      case 'verify':
      case 'sign': {
        const verify = code === 'verify';
        const request = {
          eventId: report.eventId,
          expectedStep: s.history.length,
          action: verify ? 'verify' : 'approve',
          actor: verify ? 'noa' : 'alex',
          reason: verify ? 'balanced' : 'authorized',
        };
        s.history.push(approval.decide(report, s.history, request, at));
        text = verify ? 'Operations verified the corrected totals.' : 'Controller signed the July batch.';
        break;
      }
      case 'assign':
      case 'withdraw': {
        const choices =
          code === 'assign'
            ? {
                reviewer: 'jordan',
                privacyReviewed: true,
                edits: [{ key: 'brief the managers', owner: choice }],
              }
            : { reviewer: 'mina', confirmedWithdrawals: ['brief the managers'] };
        s.meeting.packet = workflow.approve(s.meeting, choices, at);
        s.queue = Followups.sync(s.queue, s.meeting);
        text =
          code === 'assign'
            ? 'Assigned the briefing and approved the masked recap.'
            : 'Confirmed the withdrawal and revised deadline.';
        break;
      }
      case 'scan': {
        const { id, revision } = s.meeting.meeting;
        const run = Followups.scan(s.queue, s.meeting, { id, revision, asOf: files.day });
        s.scan = run.receipt;
        s.queue = run.queue;
        text =
          s.scan.due +
          ' due today · ' +
          s.scan.staged +
          (s.scan.staged === 1 ? ' new reminder.' : ' new reminders.');
        break;
      }
      case 'propose':
        append({
          type: 'propose',
          actor: 'ari',
          amount: choice,
          effective: files.day,
          supersedes: ['D02', 'G02'],
        });
        text = 'Owner proposed $' + choice + ' per month.';
        break;
      case 'approve':
        append({ type: 'approve', actor: 'dana', confirmed: true });
        text = 'Independent review approved ' + view.terms.current.id + '.';
        break;
      case 'stage':
        if (!view.version) fail('Current approval evidence is incomplete.');
        s.staged = view.version;
        text = 'Bound the packet to all three current approvals.';
        break;
      case 'revision':
        s.meeting = workflow.ingest(s.meeting, files.replacement).record;
        s.queue = Followups.sync(s.queue, s.meeting);
        s.scan = null;
        text = 'Revised notes paused the prior reminders.';
        break;
      case 'revoke':
        append({ type: 'revoke', actor: 'dana', reason: 'budget' });
        text = 'Reviewer withdrew the policy. No fallback quote.';
        break;
      case 'restrict':
      case 'restore':
        s.sources = sync.append(s.sources, { seq: s.sources.length + 1, target: 'D01', change: code });
        text =
          code === 'restrict'
            ? 'Removed the handbook and its summaries.'
            : 'Restored and rechecked the enrollment citation.';
        break;
      case 'submit':
      case 'lookup': {
        if (!view.version || JSON.stringify(view.version) !== JSON.stringify(s.staged))
          fail('Recheck the approval versions before delivery.');
        const job = s.job || delivery.start(delivery.notice(report, s.history));
        const faults = { lost: 'lost', outage: 'unavailable', mismatch: 'mismatch' };
        s.job = delivery.simulate(job, s.receipts, !s.incident ? faults[s.scenario] : 'none');
        s.incident = true;
        text = delivery.notes[s.job.log.at(-1)];
        break;
      }
    }
    if (s.staged && JSON.stringify(inspect(s).version) !== JSON.stringify(s.staged)) {
      s.incident = true;
      s.staged = null;
      s.retired++;
      text += ' Packet retired.';
    }
    // Store choice indices rather than names. Replay uses the same fixed fixture.
    s.commands.push(index === -1 ? { code } : { code, option: index });
    s.log.push({ at, area: action.area, code, text });
    return s;
  }

  function run(scenario, commands) {
    const s = fresh(scenario);
    if (commands !== undefined) {
      if (!Array.isArray(commands) || commands.length > 24) fail('Invalid step list.');
      for (const entry of commands) {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) fail('Invalid step.');
        const action = next(s);
        if (!action || entry.code !== action.code) fail('Unexpected step.');
        const hasChoice = action.options.length > 0;
        if (
          Object.keys(entry).sort().join(',') !== (hasChoice ? 'code,option' : 'code') ||
          (hasChoice &&
            (!Number.isInteger(entry.option) || entry.option < 0 || entry.option >= action.options.length))
        ) {
          fail('Invalid choice.');
        }
        advance(
          s,
          hasChoice ? { code: entry.code, choice: action.options[entry.option] } : { code: entry.code },
        );
      }
    } else return play(s, false);
    return s;
  }

  function play(s, stopForReview) {
    for (let n = 0; n < 24; n++) {
      if (stopForReview && s.retired) return s;
      const action = next(s);
      if (!action) return s;
      advance(s, action.options.length
        ? { code: action.code, choice: action.options[0] }
        : { code: action.code });
    }
    fail('Step limit reached.');
  }

  // The unattended route has no authority to resolve a late change. These
  // steps are checked against the exported graph and real loopback requests.
  const unattended = (scenario) => play(fresh(scenario), true);

  function receipt(s) {
    const v = inspect(s);
    return {
      schema: 'northline-launch/v1',
      scenario: s.scenario,
      asOf: files.day,
      commands: structuredClone(s.commands),
      status: v.status,
      passed: v.passed,
      packet: s.staged,
      retired: s.retired,
      payroll: {
        initialIssues: s.initial.summary.issues,
        initialNetCents: s.initial.summary.varianceCents,
        issues: s.batch.summary.issues,
        netCents: s.batch.summary.varianceCents,
        approvals: s.history.map((e) => e.status),
      },
      meeting: privacy.receipt(s.meeting),
      reminders: Followups.summary(s.queue),
      policy: { status: v.terms.status, citations: [...v.commuter.citations, ...v.enrollment.citations] },
      delivery: {
        state: s.job?.state ?? 'waiting',
        receipt: s.job?.receipt ?? null,
        submissions: s.job?.writes ?? 0,
        lookups: s.job?.checks ?? 0,
        records: s.receipts.size,
      },
    };
  }
  // JSON member order can change between tools. Array order is significant.
  function matches(expected, actual) {
    if (!expected || typeof expected !== 'object') return expected === actual;
    return (
      actual &&
      typeof actual === 'object' &&
      Array.isArray(expected) === Array.isArray(actual) &&
      Object.keys(expected).length === Object.keys(actual).length &&
      Object.keys(expected).every((k) => Object.hasOwn(actual, k) && matches(expected[k], actual[k]))
    );
  }

  function verify(input) {
    if (!input || input.schema !== 'northline-launch/v1' || !Array.isArray(input.commands))
      fail('Choose an exported launch receipt.');
    const s = run(input.scenario, input.commands);
    if (!matches(receipt(s), input)) fail('Results differ from the replay.');
    return s;
  }
  // Only n8n's three late-change branches may produce an operator handoff.
  // Rebuild the summary instead of treating any field in a file as permission.
  function handoff(s) {
    const r = receipt(s);
    const blockedOn = { revision: 'revision', revoked: 'revoke', access: 'restrict' };
    if (
      !Object.hasOwn(blockedOn, r.scenario) ||
      r.commands.at(-1)?.code !== blockedOn[r.scenario] ||
      r.passed !== 2 ||
      r.retired !== 1 ||
      r.status !== 'hold' ||
      r.packet ||
      s.job
    )
      fail('Expected a retired packet awaiting a decision.');
    return {
      route: 'review',
      scenario: r.scenario,
      status: r.status,
      checks: r.passed,
      packetRetired: r.retired,
      submissions: 0,
      lookups: 0,
      stored: 0,
      receipt: 'none',
      checkpoint: r,
    };
  }

  function fromFile(input) {
    if (input?.route !== 'review') return verify(input);
    const replay = verify(input.checkpoint);
    if (!matches(handoff(replay), input)) fail('Inconsistent operator handoff.');
    return replay;
  }

  return { cases, fresh, inspect, next, advance, run, unattended, receipt, verify, handoff, fromFile };
})();
if (typeof module !== 'undefined') module.exports = LaunchRoom;
