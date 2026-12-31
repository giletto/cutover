'use strict';
const Panels = (() => {
  const paths = {
    external: 'M6 18 18 6M7 6h11v11',
    fork: 'M6 4v16M6 12c0-6 12 0 12-7M3 4a3 3 0 1 0 6 0 3 3 0 0 0-6 0M3 20a3 3 0 1 0 6 0 3 3 0 0 0-6 0M15 5a3 3 0 1 0 6 0 3 3 0 0 0-6 0',
    layers: 'm2 7 10-5 10 5-10 5zm0 5 10 5 10-5M2 17l10 5 10-5',
    book: 'M4 3h5q3 0 3 3v15q0-3-3-3H3V3zM20 3h-5q-3 0-3 3v15q0-3 3-3h6V3z',
    receipt: 'M5 21V3l3 1.6L12 3l4 1.6L19 3v18l-3-1.6-4 1.6-4-1.6zM9 9h6m-6 4h4',
    wave: 'M3 10v4m4-8v12m5-16v20m5-15v10m4-7v4',
    check: 'm5 12 4 4 10-10',
    line: 'M6 12h12',
    down: 'm6 9 6 6 6-6',
    left: 'M20 12H4m6-6-6 6 6 6',
    right: 'M4 12h16m-6-6 6 6-6 6',
    save: 'M4 15v5h16v-5M12 3v13m-5-6 5 6 5-6',
    play: 'M6 4v16l13-8z',
    pause: 'M6 4h3v16H6zm9 0h3v16h-3z',
    replay: 'M3 5v6h6M3 11a9 9 0 1 1 2 7',
    link: 'M9 15l6-6m-7 1-3 3a4.4 4.4 0 0 0 6 6l3-3m2-2 3-3a4.4 4.4 0 0 0-6-6l-3 3',
    email: 'M3 5h18v14H3zM3 6l9 7 9-7',
    clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
    warn: 'M12 7v6m0 4v.2M2 12a10 10 0 1 1 20 0 10 10 0 1 1-20 0',
  };
  function icon(key) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', paths[key]);
    if (key === 'play' || key === 'pause') path.setAttribute('fill', 'currentColor');
    svg.append(path);
    return svg;
  }
  function element(tag, cls, ...children) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    n.append(...children);
    return n;
  }
  const box = (cls, ...children) => element('div', cls, ...children);
  const label = (text) => element('span', '', String(text));
  const bold = (text) => element('strong', '', String(text));
  function sheet(title, symbol, badge, tone, rows, caption) {
    return box(
      'sheet',
      box('sheet-top', box('sheet-title', icon(symbol), bold(title)), labelTag(badge, tone)),
      box('sheet-body', ...rows),
      box('sheet-foot', ...caption),
    );
  }
  const labelTag = (text, tone) => element('span', 'status ' + tone, text);
  const metric = (name, text) => box('metric', label(name), bold(text));
  const stat = (name, text) => box('stat', bold(text), label(name));
  const row = (left, right) => box('pair', label(left), bold(right));

  function payroll({ state }) {
    const { summary, rows } = state.batch;
    const live = summary.issues;
    const marks = box('marks');
    marks.setAttribute('aria-hidden', 'true');
    for (const r of rows)
      marks.append(box(r.problems.length ? 'short' : 'matched', icon(r.problems.length ? 'line' : 'check')));
    return sheet(
      'Payroll check',
      'layers',
      live ? 'On hold' : 'Signed off',
      live ? 'amber' : 'green',
      [
        box(
          'metrics',
          metric('Net difference', Cutover.money(summary.varianceCents)),
          metric('Matched', rows.length - live + ' / ' + rows.length),
        ),
        marks,
        box('legend', label(live ? live + ' short by $3' : '20 corrected'), label('4 waived')),
      ],
      [label(summary.eventId.toUpperCase()), label(live ? 'July rate card' : '2 independent checks')],
    );
  }
  function meeting({ state }) {
    const m = state.meeting;
    const tasks = m.packet?.tasks ?? m.tasks;
    const task = tasks.find((t) => t.key === 'brief the managers');
    const line = m.lines.find((l) => l.number === task.evidence[0]);
    return sheet(
      'Meeting follow-up',
      'wave',
      m.packet ? 'Reviewed' : 'Needs owner',
      m.packet ? 'green' : 'amber',
      [
        box('quote', element('small', '', line.speaker + ' · Line ' + line.number), '“' + line.text + '”'),
        row('Owner', task.owner || 'Unassigned'),
        row('Due', 'Friday, July ' + Number(task.due.slice(-2))),
      ],
      [label('1 line masked'), label(state.scan ? state.scan.staged + ' reminder staged' : '3 action items')],
    );
  }
  function policy({ view }) {
    const active = view.checks.policy;
    const records = view.commuter.evidence;
    const amounts = records.map((source) =>
      box(
        'quote-card',
        box(
          'sender',
          icon(source.provider === 'Gmail' ? 'email' : 'book'),
          label(active ? 'Approved replacement' : source.provider + ' · ' + source.id),
        ),
        bold('$' + source.claim.split('-')[0]),
        label('per month'),
      ),
    );
    return sheet(
      'Commuter benefit',
      'book',
      active ? 'Cited' : 'Conflict',
      active ? 'green' : 'amber',
      [box('quotes', ...amounts), row('Reply', active ? 'Cites ' + view.commuter.citations[0] : 'Withheld')],
      [label('Employee audience'), label(active ? 'Effective July 1' : '2 active sources')],
    );
  }
  function packet({ view, state }) {
    const v = view.checks;
    const checks = [
      ['Payroll', v.payroll, state.batch.summary.eventId],
      ['Meeting', v.meeting, 'Revision ' + state.meeting.meeting.revision],
      ['Policy', v.policy, [view.commuter.citations[0], view.enrollment.citations[0]].join(' + ')],
    ];
    return sheet(
      'Release packet',
      'fork',
      state.retired ? 'Retired' : 'Staged',
      state.retired ? 'amber' : 'green',
      checks.map(([name, pass, value]) =>
        box(
          'checkrow',
          box(pass ? 'ok' : 'hold', icon(pass ? 'check' : 'warn')),
          bold(name),
          label(pass ? value : 'Review required'),
        ),
      ),
      [label(view.passed + ' of 3 checks valid'), label('0 submitted')],
    );
  }
  function delivery({ state, view }) {
    const job = state.job;
    const done = view.status === 'verified';
    const held = view.status === 'quarantined';
    const missing = job.state === 'ready';
    return sheet(
      'Delivery receipt',
      'receipt',
      done ? 'Verified' : held ? 'Quarantined' : missing ? 'Retry allowed' : 'Unconfirmed',
      done ? 'green' : 'amber',
      [
        box(
          'stats',
          stat('Submitted', job.writes),
          stat('Lookups', job.checks),
          stat('Stored', view.status === 'checking' ? '?' : state.receipts.size),
        ),
        row('Reference', job.ticket.reference),
        row('Receipt', done ? job.receipt : held ? 'Mismatch' : missing ? 'Absent' : 'Unknown'),
      ],
      [
        label(job.ticket.eventId.toUpperCase()),
        label(done ? 'Batch matched' : held ? 'Stop delivery' : missing ? 'Retry once' : 'Lookup required'),
      ],
    );
  }
  function draw(target, frame) {
    target.dataset.group = frame.group;
    target.dataset.state = frame.state.retired || frame.view.status === 'quarantined' ? 'blocked' : 'current';
    const render = [payroll, meeting, policy][frame.group] ?? (frame.state.job ? delivery : packet);
    target.replaceChildren(
      box('screen-top', label('JUL 01, 2026'), label(frame.state.log.at(-1).at.slice(11, 16) + ' UTC')),
      render(frame),
      box('screen-bottom', icon('clock'), label('Simulated clock')),
    );
  }
  return { draw, icon, element };
})();
