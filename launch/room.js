'use strict';
(() => {
  const $ = (id) => document.getElementById(id);
  const { cases, fresh, inspect, next, advance, receipt, fromFile } = LaunchRoom;
  const icons = {
    branch:
      'M6 4v14m0-6c0-6 12 0 12-6 M3 5a3 3 0 1 0 6 0 3 3 0 1 0-6 0 M3 19a3 3 0 1 0 6 0 3 3 0 1 0-6 0 M15 5a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
    restart: 'M3 10a9 9 0 1 1 1 7 M3 4v6h6',
    external: 'M6 18 18 6 M7 6h11v11',
    layers: 'm3 7 9-5 9 5-9 5-9-5 M3 12l9 5 9-5 M3 17l9 5 9-5',
    wave: 'M3 10v4m4-8v12m5-15v18m5-14v10m4-7v4',
    book: 'M3 4h5q4 0 4 3v14q0-3-4-3H3zM21 4h-5q-4 0-4 3v14q0-3 4-3h5z',
    receipt: 'M5 21V3l3 1.6L12 3l4 1.6L19 3v18l-3-1.6-4 1.6-4-1.6zM9 9h6m-6 4h4',
    check: 'm6 12 4 4 8-9M2 12a10 10 0 1 1 20 0 10 10 0 1 1-20 0',
    warning: 'M12 8v5m0 3v.2M2 12a10 10 0 1 1 20 0 10 10 0 1 1-20 0',
    download: 'M4 15v5h16v-5M12 3v13m-5-6 5 6 5-6',
    play: 'M6 4v16l13-8z',
    pause: 'M7 4h3v16H7zM14 4h3v16h-3z',
    arrow: 'M4 12h16m-6-6 6 6-6 6',
  };
  function glyph(key) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    const path = document.createElementNS(ns, 'path');
    svg.setAttribute('class', 'glyph');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('viewBox', '0 0 24 24');
    path.setAttribute('d', icons[key]);
    if (['play', 'pause'].includes(key)) path.setAttribute('fill', 'currentColor');
    svg.append(path);
    return svg;
  }
  document.querySelectorAll('[data-icon]').forEach((el) => el.replaceChildren(glyph(el.dataset.icon)));
  const node = (tag, text, cls) => {
    const el = document.createElement(tag);
    el.textContent = text;
    if (cls) el.className = cls;
    return el;
  };
  const projects = { payroll: 'cutover', meeting: 'afterword', policy: 'briefbase' };
  const title = {
    payroll: 'Payroll preflight',
    meeting: 'Meeting follow-ups',
    policy: 'Policy evidence',
    gate: 'Launch checks',
    delivery: 'Receiver ledger',
  };
  const steps = {
    correct: 'The July rate rose by $3. Check the replacement file against the same 24 elections.',
    verify: 'Noa Cruz checks the corrected file. The submitter cannot verify it.',
    sign: 'Alex Lim is the controller. Only a third person can sign off.',
    assign: 'Review the masked staff ID and email. Choose who will brief the managers.',
    withdraw: 'The guide moved to Wednesday. Confirm the cancelled briefing before approving.',
    scan: 'Stage reminders for actions due today. Later tasks stay in the queue.',
    propose: 'Select the monthly amount to replace both conflicting records.',
    approve: 'A second reviewer checks the amount, start date and both original records.',
    stage: 'Bind the approved batch, recap and current policy citations to one packet.',
    revision: 'A revised transcript arrived before handoff. Check which actions changed.',
    revoke: 'The reviewer is withdrawing the commuter policy. Retire the old packet.',
    restrict: 'The employee audience is losing access to the enrollment policy.',
    restore: 'Restore the original permission, then recheck employee access.',
    lookup: 'The result is uncertain. Check the receiver before trying another submission.',
    submit: 'Only the approved batch reference and headcount go to the local receiver.',
  };
  const offline = location.protocol === 'file:' && new URLSearchParams(location.search).has('offline');
  const projectLinks = Object.fromEntries(
    [...document.querySelectorAll('[data-project]')].map((link) => {
      const project = link.dataset.project;
      if (offline) link.href = '../../' + project + '/index.html?offline';
      link.target = '_blank';
      link.rel = 'noopener';
      const target = new URL(link.href);
      target.searchParams.set('case', 'launch');
      if (project === 'briefbase') target.hash = 'policy';
      return [project, target.href];
    }),
  );
  const controls = [...document.querySelectorAll('[data-node]')];
  const control = (name) => controls.find((el) => el.dataset.node === name);
  let state,
    selected,
    timer = null;

  function diagram(view) {
    const { batch, history, meeting, scan, job } = state;
    const { passed, status, checks, terms } = view;
    const last = history.at(-1).status;
    const entry = (key, description, flag) => {
      const valid = checks[key];
      $(key + 'Value').textContent = description;
      $(key + 'Tag').classList.toggle('pass', valid);
      $(key + 'Tag').replaceChildren(...(valid ? [glyph('check'), 'Ready'] : [flag]));
      $(key + 'Path').classList.toggle('pass', valid);
    };
    entry(
      'payroll',
      batch.summary.issues
        ? batch.summary.issues + ' short deductions'
        : batch.summary.employees + ' matched records',
      last === 'blocked' ? 'On hold' : last === 'pending' ? 'Verify' : 'Sign off',
    );
    entry(
      'meeting',
      !meeting.packet
        ? meeting.meeting.revision === 1
          ? '1 unassigned task'
          : 'Revised transcript'
        : !scan
          ? 'Recap approved'
          : scan.due + ' due · ' + scan.waiting + ' waiting',
      meeting.packet ? 'Scan' : 'Review',
    );
    const restricted = !view.enrollment.draft;
    entry(
      'policy',
      restricted
        ? 'Handbook restricted'
        : checks.policy
          ? terms.current.id + ' · $' + terms.current.amount + ' monthly'
          : terms.current?.state === 'pending'
            ? 'Proposed $' + terms.current.amount
            : terms.status === 'revoked'
              ? 'Policy withdrawn'
              : '$60 vs $80 monthly',
      restricted
        ? 'Access'
        : terms.current?.state === 'pending'
          ? 'Review'
          : terms.status === 'revoked'
            ? 'On hold'
            : 'Conflict',
    );
    $('arc').dataset.value = passed;
    $('passCount').textContent = passed;
    $('gateTitle').textContent =
      passed !== 3 ? 'On hold' : !state.staged ? 'Ready to stage' : 'Packet staged';
    $('gateValue').textContent =
      passed === 3 ? 'All checks passed' : 3 - passed + ' pending ' + (passed === 2 ? 'check' : 'checks');
    const delivered = status === 'verified';
    const stopped = status === 'quarantined';
    control('gate').classList.toggle('pass', passed === 3);
    control('delivery').classList.toggle('pass', delivered);
    control('delivery').classList.toggle('stop', stopped || status === 'checking');
    $('deliveryTitle').textContent = {
      verified: 'Verified',
      quarantined: 'Stopped',
      checking: 'Check receipt',
      staged: job ? 'Retry allowed' : 'Ready to send',
      hold: 'Waiting',
    }[status];
    $('deliveryValue').textContent = job?.receipt
      ? job.receipt + ' · 1 record'
      : stopped
        ? 'Receipt mismatch'
        : status === 'checking'
          ? 'Unconfirmed'
          : 'Receiver receipt';
    $('receiptIcon').replaceChildren(
      glyph(delivered ? 'check' : stopped || status === 'checking' ? 'warning' : 'receipt'),
    );
    $('deliveryPath').classList.toggle('pass', delivered);
  }

  function row(ref, label, text) {
    const r = node('div', '', 'e-row');
    const body = node('div', '');
    body.append(node('b', label), node('p', text));
    r.append(node('span', ref), body);
    return r;
  }
  function table(labels, rows) {
    const table = document.createElement('table');
    const header = table.createTHead().insertRow();
    labels.forEach((label) => {
      const th = node('th', label);
      th.scope = 'col';
      header.append(th);
    });
    const body = table.createTBody();
    rows.forEach((values) => {
      const tr = body.insertRow();
      for (const value of values) tr.append(node('td', value));
    });
    return table;
  }
  function evidence(view) {
    const host = $('evidence');
    const { batch, initial, history, meeting, queue, job, receipts } = state;
    const project = projects[selected];
    $('evidenceTitle').textContent = title[selected];
    const link = $('openProject');
    link.hidden = !project;
    if (project) {
      link.href = projectLinks[project];
      link.replaceChildren('Open ' + project[0].toUpperCase() + project.slice(1), glyph('external'));
    }
    controls.forEach((el) => el.setAttribute('aria-pressed', String(el.dataset.node === selected)));
    host.replaceChildren();
    const para = (value, cls) => host.append(node('p', value, cls));
    if (selected === 'payroll') {
      const summary = batch.summary;
      const corrected = summary.issues === 0;
      para(summary.eventId + '  /  ' + summary.batch.rateCard, 'micro');
      para(
        corrected
          ? 'Every deduction now matches July rates. The corrected file contains the same employee IDs as the original.'
          : 'The July file still uses June rates. Across 24 employees, the deductions are ' +
              Cutover.money(-initial.summary.varianceCents) +
              ' short.',
      );
      const groups = ['basic', 'plus', 'waive'].map((plan) => {
        const rows = batch.rows.filter((r) => r.elections[0].plan === plan);
        return [
          plan === 'waive' ? 'Waived' : plan === 'basic' ? 'Basic' : 'Plus',
          rows.length,
          Cutover.money(rows[0].actual),
          Cutover.money(rows[0].expected),
        ];
      });
      host.append(table(['Plan', 'People', 'File', 'July rate'], groups));
      para(
        corrected
          ? history
              .map((e) => LaunchReview.operators[e.actor].name + ' · ' + LaunchReview.labels[e.status])
              .join(' → ')
          : 'Both paid plans increased by $3. Waived elections remain at zero.',
        'caption',
      );
    } else if (selected === 'meeting') {
      const masked = LaunchPartners.privacy.protectedLines(meeting);
      para(
        'Recap ' + meeting.meeting.revision + ' / ' + (meeting.packet ? 'approved' : 'in review'),
        'micro',
      );
      if (masked.length) para('Line ' + masked.join(', ') + ' · ' + meeting.lines[masked[0] - 1].text);
      else
        para(
          'New notes move the guide to 1 July and cancel the manager briefing. Earlier reminders pause during review.',
        );
      const work = meeting.packet?.tasks || meeting.tasks;
      work.forEach((task, i) => {
        const slot = meeting.packet && queue.slots[i];
        host.append(
          row(
            'L' + task.evidence.join('/'),
            task.action[0].toUpperCase() + task.action.slice(1),
            (task.owner || 'Owner required') +
              ' · ' +
              task.due +
              (slot && state.scan ? ' · ' + slot.state : ''),
          ),
        );
      });
      if (meeting.cancelled.length) para('Cancelled · ' + meeting.cancelled[0].action, 'caption');
    } else if (selected === 'policy') {
      const { terms, commuter, enrollment } = view;
      para('Employee view / 01 Jul 2026', 'micro');
      para(commuter.draft || commuter.explanation);
      if (commuter.draft)
        host.append(row(terms.current.id, 'Commuter allowance', 'Approved by independent review for July.'));
      else if (terms.status === 'conflict')
        commuter.evidence.forEach((e) => host.append(row(e.id, e.title, e.text)));
      if (terms.current?.state === 'pending')
        para('Proposed amount · $' + terms.current.amount + ' per month. Awaiting review.', 'caption');
      host.append(
        row(enrollment.citations[0] || 'Hold', 'Enrollment', enrollment.draft || enrollment.explanation),
      );
    } else if (selected === 'gate') {
      para(state.staged ? 'Bound to current versions' : 'Waiting for current versions', 'micro');
      para('A changed approval or a missing citation invalidates the packet before handoff.');
      for (const [key, allowed] of Object.entries(view.checks)) {
        const detail =
          key === 'payroll'
            ? batch.summary.eventId
            : key === 'meeting'
              ? 'Recap ' + meeting.meeting.revision
              : [...view.commuter.citations, ...view.enrollment.citations].join(' + ');
        host.append(row(allowed ? 'Pass' : 'Hold', title[key], allowed ? detail : 'Review required'));
      }
      para(state.retired + ' earlier packets retired.', 'caption');
    } else {
      para('Local receiver / northline:2026-07', 'micro');
      para(
        !job
          ? 'The local receiver accepts one notice per client and period. The notice excludes the roster, meeting text and employee records.'
          : Delivery.notes[job.log.at(-1)],
      );
      host.append(
        table(
          ['Submitted', 'Lookups', 'Stored', 'Receipt'],
          [[job?.writes || 0, job?.checks || 0, receipts.size, job?.receipt || '—']],
        ),
      );
      if (job) job.log.forEach((code, i) => host.append(row('0' + (i + 1), Delivery.notes[code], '')));
      else
        para('A timeout triggers a lookup. Only a confirmed absence allows another submission.', 'caption');
    }
  }

  function timeline() {
    $('clock').textContent = state.log.at(-1).at.slice(11, 16) + ' UTC';
    const items = state.log
      .slice()
      .reverse()
      .map((e) => {
        const li = node('li', '');
        const btn = node('button', '', 'timeline');
        const time = node('time', e.at.slice(11, 16));
        time.dateTime = e.at;
        btn.append(time, node('i', ''), node('span', e.text));
        btn.onclick = () => select(e.area === 'intake' ? 'gate' : e.area, true);
        li.append(btn);
        return li;
      });
    if (items.length === 1) {
      const intro = node('li', '', 'empty');
      intro.append(
        node('h3', cases[state.scenario][0]),
        node('p', cases[state.scenario][1]),
        node('p', 'Run the scenario to watch the sample decisions, or take one step with the button above.'),
      );
      items.push(intro);
    }
    $('events').replaceChildren(...items);
    $('events').scrollTop = 0;
  }
  function playButton() {
    const running = timer !== null;
    $('play').replaceChildren(
      glyph(running ? 'pause' : 'play'),
      running ? 'Pause' : !next(state) ? 'Run again' : state.commands.length ? 'Continue' : 'Run scenario',
    );
    $('scenario').disabled = running;
    $('advance').disabled = running;
    $('choice').disabled = running;
  }
  function stop() {
    clearInterval(timer);
    timer = null;
    playButton();
  }
  function select(key, scroll = false) {
    stop();
    selected = key;
    evidence(inspect(state));
    if (scroll || matchMedia('(max-width: 720px)').matches)
      $('evidenceTitle').scrollIntoView({ block: 'nearest' });
  }
  function paint() {
    $('replayLink').href = '../replay/index.html' + (offline ? '?offline' : '') + '#' + state.scenario;
    const view = inspect(state);
    const action = next(state, view);
    const last = state.log.at(-1);
    if (!action) stop();
    $('progress').textContent =
      cases[state.scenario][0] +
      ' · ' +
      (state.commands.length ? 'Step ' + String(state.commands.length).padStart(2, '0') : 'Start');
    diagram(view);
    timeline();
    evidence(view);
    const choice = $('choice');
    choice.hidden = !action?.options.length;
    choice.replaceChildren();
    if (action) {
      for (const [i, value] of action.options.entries()) {
        choice.add(new Option(typeof value === 'number' ? '$' + value + ' / month' : value, i));
      }
      $('stepLead').textContent =
        view.status === 'checking'
          ? 'Receipt not confirmed'
          : last.code === 'lookup'
            ? 'No receipt found'
            : 'Next · ' + title[action.area];
      $('stepHint').textContent = steps[action.code];
      $('advance').replaceChildren(action.label, glyph('arrow'));
    } else {
      const ok = view.status === 'verified';
      $('stepLead').textContent = ok ? 'Launch packet verified' : 'Delivery stopped';
      $('stepHint').textContent = ok
        ? 'Three checks passed. The receiver has one matching notice.'
        : 'The receipt is for another batch. Keep the packet on hold and investigate.';
      $('advance').replaceChildren('Next scenario', glyph('arrow'));
    }
    $('announcement').textContent = last.text + ' ' + $('stepLead').textContent;
    playButton();
  }
  function showRun(replay) {
    if (state) stop();
    state = replay;
    selected = next(state)?.area ?? 'delivery';
    $('scenario').value = state.scenario;
    paint();
  }
  function initialize(scenario) {
    showRun(fresh(scenario));
  }
  function changeCase(scenario) {
    if (location.hash !== '#' + scenario) location.hash = scenario;
    else initialize(scenario);
  }
  function takeStep() {
    const action = next(state);
    if (!action) {
      const ids = Object.keys(cases);
      changeCase(ids[(ids.indexOf(state.scenario) + 1) % ids.length]);
      return;
    }
    const input = { code: action.code };
    if (action.options.length) input.choice = action.options[Number($('choice').value)];
    advance(state, input);
    selected = next(state)?.area ?? action.area;
    paint();
  }
  $('play').onclick = () => {
    if (timer !== null) return stop();
    if (!next(state)) initialize(state.scenario);
    timer = setInterval(takeStep, 1250);
    takeStep();
  };
  $('advance').onclick = takeStep;
  $('reset').onclick = () => initialize(state.scenario);
  controls.forEach((el) => {
    el.onclick = () => select(el.dataset.node);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
  });
  $('help').onclick = () => {
    stop();
    $('guide').showModal();
  };
  let verifiedRun = null;
  $('fileCheck').onclose = () => {
    verifiedRun = null;
    $('receiptFile').value = '';
    $('loadRun').hidden = true;
  };
  $('loadRun').onclick = () => {
    if (!verifiedRun) return;
    // A fragment identifies the fixture only. Never put the file in the URL.
    window.history.replaceState(null, '', '#' + verifiedRun.scenario);
    showRun(verifiedRun);
    $('fileCheck').close();
    $('advance').focus();
  };
  $('verify').onclick = () => {
    stop();
    verifiedRun = null;
    $('loadRun').hidden = true;
    $('receiptFile').value = '';
    $('fileResult').textContent = '';
    $('fileCheck').showModal();
  };
  document.querySelectorAll('.close').forEach((b) => {
    b.onclick = () => b.closest('dialog').close();
  });
  $('export').onclick = () => {
    stop();
    const link = document.createElement('a');
    const file = new Blob([JSON.stringify(receipt(state), null, 2)], { type: 'application/json' });
    link.href = URL.createObjectURL(file);
    link.download = 'northline-' + state.scenario + '-' + state.commands.length + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1500);
  };
  $('receiptFile').onchange = async (event) => {
    const file = event.target.files[0];
    const result = $('fileResult');
    verifiedRun = null;
    $('loadRun').hidden = true;
    result.textContent = '';
    result.className = '';
    if (!file) return;
    if (file.size > 65536) {
      result.textContent = 'Choose a launch receipt of 64 KiB or less.';
      return;
    }
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      if (file !== $('receiptFile').files[0] || !$('fileCheck').open) return;
      const replay = fromFile(JSON.parse(text));
      verifiedRun = replay;
      $('loadRun').hidden = false;
      result.className = 'positive';
      result.textContent =
        'Replay matches · ' +
        cases[replay.scenario][0] +
        ' · ' +
        replay.commands.length +
        (replay.commands.length === 1 ? ' step' : ' steps') +
        ' · ' +
        inspect(replay).status +
        '.' +
        (next(replay) ? ' Next action is “' + next(replay).label + '”.' : ' This run has ended.');
    } catch {
      if (file !== $('receiptFile').files[0] || !$('fileCheck').open) return;
      result.textContent = 'Could not reproduce this file. Check the receipt version, steps and totals.';
    }
  };
  for (const [id, [label]] of Object.entries(cases)) $('scenario').add(new Option(label, id));
  $('scenario').onchange = () => changeCase($('scenario').value);
  const load = () =>
    initialize(Object.hasOwn(cases, location.hash.slice(1)) ? location.hash.slice(1) : 'lost');
  window.addEventListener('hashchange', load);
  // Consume the review link once. Only a built-in case ID can select a run.
  // Reload and Restart both return to the original exercise.
  const review = new URLSearchParams(location.search).get('review');
  if (['revision', 'revoked', 'access'].includes(review) && location.hash === '#' + review) {
    const url = new URL(location.href);
    url.searchParams.delete('review');
    window.history.replaceState(null, '', url);
    showRun(LaunchRoom.fromFile(LaunchRoom.handoff(LaunchRoom.unattended(review))));
  } else load();
})();
