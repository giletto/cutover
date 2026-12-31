'use strict';
(() => {
  const { money, handoff, reasons, reconcile, report } = Cutover;
  const $ = (id) => document.getElementById(id);
  const safe = (value) =>
    String(value)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  const paths = {
    grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
    clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v5l3 2',
    outbox: 'M3 13l3-9h12l3 9v7H3z M3 13h5l1 3h6l1-3h5',
    external: 'M6 18 18 6 M6 6h12v12',
    play: 'M6 4l13 8-13 8z',
    file: 'M5 3h10l4 4v14H5z M14 3v5h5 M8 12h8 M8 16h5',
    arrow: 'M4 12h16m-6-6 6 6-6 6',
    search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6',
    back: 'm14 6-6 6 6 6',
    right: 'm10 6 6 6-6 6',
    download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
    close: 'M5 5l14 14M5 19 19 5',
    split: 'M5 5v14h4M5 10h8V5h6M13 10v9h6M16 2l3 3-3 3M16 16l3 3-3 3',
    compare: 'M4 7h16l-4-4M20 17H4l4 4M20 7l-4 4M4 17l4-4',
    scan: 'M3 9V4h5M16 4h5v5M21 15v5h-5M8 20H3v-5M8 12l3 3 5-6',
    hash: 'M10 3 6 21M18 3l-4 18M4 9h17M3 15h17',
    replay: 'M3 5v6h6M3 11a9 9 0 1 1 2 7',
  };
  const icon = (key) =>
    '<svg width="18" height="18" aria-hidden="true" viewBox="0 0 24 24"><path d="' +
    paths[key] +
    '"/></svg>';
  document.querySelectorAll('[data-icon]').forEach((el) => {
    el.innerHTML = icon(el.dataset.icon);
  });
  const runs = new Map();
  const receipts = new Map();
  const { operators, labels, submit, decide } = LaunchReview;
  const examples = { ...launchCases, july: LaunchFixtures.correction };
  const currentStatus = (run) => run.history.at(-1)?.status;
  function loadExample(key) {
    try {
      if (key === 'ready' && !runs.has(examples.review.eventId)) run(examples.review, true);
      run(examples[key]);
    } catch (error) {
      $('feedback').textContent = error.message;
    }
    $('feedback').scrollIntoView({ block: 'nearest' });
  }
  let active;
  let page = 0;
  let issuesOnly = true;
  const perPage = 6;
  const amount = (n) => (n === null ? 'Pending' : money(n));
  const difference = (n) => (n > 0 ? '+' : '') + amount(n);

  function run(input, initial = false) {
    const sample = Object.values(examples).find((x) => x.eventId === input.eventId);
    if (sample && (input.roster !== sample.roster || input.deductions !== sample.deductions))
      throw new Error('This event ID belongs to a demo. Use a new ID for edited files.');
    const prior = runs.get(input.eventId);
    if (
      prior &&
      (input.roster !== prior.input.roster ||
        input.deductions !== prior.input.deductions ||
        JSON.stringify(prior.input.batch) !== JSON.stringify(input.batch))
    )
      throw new Error('This event ID is already recorded. Use a new ID for changed files.');
    if (!prior) {
      const result = reconcile(input);
      const history = [];
      if (input.batch) {
        const b = input.batch;
        const prev = [...runs.values()]
          .reverse()
          .find((r) => r.input.batch?.client === b.client && r.input.batch.period === b.period);
        const prior = prev ? { ...prev.result.summary, status: currentStatus(prev) } : null;
        const same =
          prev &&
          JSON.stringify(Cutover.population(prev.result)) === JSON.stringify(Cutover.population(result));
        const { first, replaced } = submit(result.summary, prior, same, new Date().toISOString());
        if (replaced) prev.history.push(replaced);
        history.push(first);
      }
      runs.set(input.eventId, { input, result, message: handoff(result.summary), replays: 0, history });
    } else prior.replays++;
    if (initial) {
      active = runs.get(input.eventId);
      render();
    } else show(input.eventId);
    $('feedback').textContent = initial
      ? ''
      : prior
        ? 'Replay detected. Reused ' + input.eventId + ' and skipped the duplicate message.'
        : 'Processed ' +
          input.eventId +
          '. Queued one local handoff for #' +
          active.message.channel +
          '.';
  }
  function show(id) {
    active = runs.get(id);
    if (location.hash && location.hash !== '#reconcile') location.hash = 'reconcile';
    $('search').value = '';
    page = 0;
    issuesOnly = active.result.summary.issues > 0;
    $('feedback').textContent = '';
    render();
  }
  function render() {
    const section = ['#history', '#outbox'].includes(location.hash)
      ? location.hash.slice(1)
      : 'reconcile';
    const main = section === 'reconcile';
    $('heading').textContent = {
      reconcile: 'Payroll preflight',
      history: 'Run history',
      outbox: 'Outbox',
    }[section];
    $('eyebrow').textContent =
      'Benefits onboarding    /    ' + (main ? active.input.eventId : 'This session');
    document.querySelectorAll('nav a').forEach((link) => {
      if (link.hash === '#' + section) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    $('count').textContent = runs.size;
    $('log').hidden = main;
    $('workspace').hidden = !main;
    document.querySelector('.actions').hidden = !main;
    if (!main) {
      $('log').innerHTML =
        '<p>' +
        (section === 'history'
          ? 'Select a run to inspect its inputs and results.'
          : 'One local handoff per run. No external messages are sent.') +
        '</p>' +
        [...runs.values()]
          .reverse()
          .map(({ result, message, replays, history, delivery }) => {
            const s = result.summary;
            return `<button class="entry panel" data-run="${s.eventId}"><b>${s.eventId}</b><span>${
              section === 'history'
                ? s.employees +
                  ' records · ' +
                  s.issues +
                  ' flagged · ' +
                  replays +
                  ' replays' +
                  (history.length ? ' · ' + labels[history.at(-1).status] : '')
                : delivery ? 'Signed batch · ' + Delivery.labels[delivery.state] + ' · ' +
                  delivery.writes + ' submissions · ' + delivery.checks + ' lookups'
                : '#' + message.channel + ' · ' + message.message
            }</span>${icon('right')}</button>`;
          })
          .join('');
      return;
    }
    const { summary: s, grossCents } = active.result;
    const { channel, message } = active.message;
    const status = currentStatus(active);
    const context = s.batch;
    $('approvalStrip').innerHTML = context
      ? `<div><b>Northline Studio</b><span>${context.period} &nbsp;·&nbsp; Card ${context.rateCard}</span></div>
      <button id="signoff">${labels[status]} ${icon('right')}</button>`
      : '<span>Standalone comparison · No client or approval attached</span>';
    if (context) $('signoff').onclick = approval;
    const reviewLabel = status ? labels[status] : s.issues ? 'Launch on hold' : 'Rates match';
    const settled = status === 'approved' || (!status && !s.issues);
    const stages = [
      ['file', 'Import CSVs', '2 files parsed'],
      ['compare', 'Join by ID', s.employees + ' unique IDs'],
      ['scan', 'Check rates', s.issues ? s.issues + ' flagged' : 'All matched'],
      ['split', 'Route report', '#' + channel],
    ];
    $('pipeline').innerHTML = stages
      .map(
        ([key, label, n]) =>
          `<div class="step"><span class="tile">${icon(key)}</span><div><b>${label}</b><small>${n}</small></div></div>`,
      )
      .join('<span class="connector">' + icon('right') + '</span>');
    const matched = s.employees - s.issues;
    const cells = Math.min(s.employees, 48);
    const marks = Math.round((cells * matched) / s.employees);
    $('stats').innerHTML = `
      <div class="match"><small>Matched records</small><strong>${matched}<em> / ${s.employees}</em></strong>
      <div class="meter" aria-hidden="true">${'<i></i>'.repeat(marks)}${'<i class="flag"></i>'.repeat(cells - marks)}</div></div>
      <div><small>Needs review</small><strong>${s.issues}</strong><span class="pill ${settled ? 'green' : ''}">${reviewLabel}</span></div>
      <div><small>Net variance</small><strong>${difference(s.varianceCents)}</strong><small>Payroll − expected</small></div>
      <div><small>Gross variance</small><strong>${amount(grossCents)}</strong>${
        s.issues && grossCents !== null
          ? '<button id="explainVariance" class="link">Explain totals ' + icon('arrow') + '</button>'
          : '<small>Absolute differences</small>'
      }</div>`;
    if ($('explainVariance')) $('explainVariance').onclick = () =>
      showVariance(report(active.result), context ? approval : null);
    $('handoff').innerHTML =
      `<div class="label">${icon('outbox')} Local outbox <span>${status === 'superseded' ? 'History' : 'Queued'}</span></div>
      <h2>${icon('hash')}${channel}</h2><p>${status === 'approved'
        ? 'Signed off · ' + (active.delivery ? Delivery.labels[active.delivery.state] : 'Ready for a simulated handoff.') : message}</p>
      ${status === 'approved' ? '<button id="openDelivery">Check delivery ' + icon('right') + '</button>' : ''}
      <small class="receipt">${active.replays ? active.replays + ' replays · 1 handoff' : ''}</small>
      <button id="replay">${icon('replay')}Replay event</button>`;
    if ($('openDelivery')) $('openDelivery').onclick = approval;
    $('replay').onclick = () => {
      run(active.input);
      $('replay').focus({ preventScroll: true });
    };
    $('issueCount').textContent = s.issues;
    $('allCount').textContent = s.employees;
    document
      .querySelectorAll('[data-example]')
      .forEach((btn) =>
        btn.setAttribute(
          'aria-pressed',
          String(
            examples[btn.dataset.example].eventId === s.eventId &&
              active.input.roster === examples[btn.dataset.example].roster &&
              active.input.deductions === examples[btn.dataset.example].deductions,
          ),
        ),
      );
    table();
  }
  function table() {
    const query = $('search').value.trim().toLowerCase();
    const matches = active.result.rows.filter(
      (r) => (!issuesOnly || r.problems.length) && (r.id + ' ' + r.name).toLowerCase().includes(query),
    );
    $('exceptions').setAttribute('aria-pressed', String(issuesOnly));
    $('all').setAttribute('aria-pressed', String(!issuesOnly));
    const start = page * perPage;
    const visible = matches.slice(start, start + perPage);
    $('page').textContent = matches.length
      ? start + 1 + '–' + (start + visible.length) + ' of ' + matches.length
      : '0 records';
    $('prev').disabled = page === 0;
    $('next').disabled = start + perPage >= matches.length;
    document.querySelector('.pager').hidden = matches.length <= perPage;
    $('table').innerHTML = visible.length
      ? `
      <div class="row labels"><span>Employee</span><span>Result</span><span>Expected</span><span>Payroll</span><span>Difference</span></div>
      ${visible
        .map((r) => {
          const initials = r.name
            .split(/\s+/)
            .slice(0, 2)
            .map((word) => Array.from(word)[0])
            .join('');
          return `<button class="row" data-id="${r.id}"><span class="person"><span class="avatar" aria-hidden="true">${safe(initials)}</span>
          <span><b>${safe(r.name)}</b><small>${r.id}</small></span></span>
          <span class="status ${r.problems.length ? '' : 'ok'}">${reasons[r.status][0]}</span>
          <span class="sum"><span class="sr">Expected </span>${amount(r.expected)}</span>
          <span class="sum"><span class="sr">Payroll </span>${money(r.actual)}</span>
          <b class="delta"><span class="sr">Difference </span>${difference(r.difference)}</b>${icon('right')}</button>`;
        })
        .join('')}`
      : '<p class="empty">' +
        (query ? 'No employee matched your search.' : 'No exceptions on this run.') +
        '</p>';
  }
  function dialog(title, content) {
    $('title').textContent = title;
    $('content').innerHTML = content;
    $('modal').showModal();
  }
  function inspect(id) {
    const r = active.result.rows.find((item) => item.id === id);
    function source(rows, heading) {
      return (
        '<h3>' +
        heading +
        '</h3>' +
        (rows
          .map(
            (row) =>
              '<p>Line ' +
              row.line +
              ' · ' +
              row.plan +
              ' · ' +
              money(
                row.cents ??
                  r.expected ??
                  Cutover.cards[active.input.batch?.rateCard]?.rates[row.plan] ??
                  Cutover.rates[row.plan],
              ) +
              '</p>',
          )
          .join('') || '<p>No row for this ID.</p>')
      );
    }
    dialog(
      r.name + ' · ' + id,
      source(r.elections, 'Election and rate card') +
        source(r.posted, 'Payroll export') +
        '<h3>Difference &nbsp; ' +
        difference(r.difference) +
        '</h3>' +
        (r.problems.length ? r.problems : ['match'])
          .map((k) => '<p><b>' + reasons[k][0] + '.</b> ' + reasons[k][1] + '</p>')
          .join('') +
        '<button id="openFiles">View inputs</button>',
    );
    $('openFiles').onclick = () => {
      $('modal').close();
      edit();
    };
  }
  function approval() {
    const { summary: s } = active.result;
    const log = active.history;
    const status = currentStatus(active);
    const step = log.length;
    const duty = status === 'pending' ? 'verify' : 'approve';
    const ready = status === 'pending' || status === 'verified';
    const reasonLabels = LaunchReview.reasons;
    const options = Object.entries(operators).filter(([, op]) => op.client === s.batch.client);
    const recommendation = options.find(
      ([key, op]) => op.duties.includes(duty) && !log.some((e) => e.actor === key),
    )?.[0];
    const canCorrect = ['blocked', 'returned'].includes(status);
    const last = log.at(-1);
    const info = {
      blocked:
        'A correction is required before sign-off. The replacement must include the same employee IDs.',
      returned: 'The reviewer requested a new version. The original decisions stay in the history.',
      superseded: 'The original report is retained. Continue with the replacement batch.',
      pending:
        'An operations reviewer must check the totals and source files. The submitter cannot verify their own work.',
      verified: 'A controller who did not submit or check this batch must sign off separately.',
      approved: 'The simulated review is complete. No payment or payroll instruction was sent.',
    };
    dialog(
      'Batch review',
      `<div class="scope"><b>${s.eventId}</b> · ${s.batch.period} · ${s.batch.rateCard}</div>
      <h3 id="reviewState">${labels[status]}</h3><p>${info[status]}</p>
      <p>${s.issues} flagged of ${s.employees} IDs · Net ${amount(s.varianceCents)} · Gross ${amount(active.result.grossCents)}</p>
      ${s.batch.replaces ? `<button class="link" id="prior">View original · ${s.batch.replaces}</button>` : ''}
      <ol class="audit">${log
        .map(
          (e) => `<li><b>${operators[e.actor].name}</b> · ${labels[e.status]}
        <small>${e.action === 'submit' ? 'Submitted' : reasonLabels[e.reason] || 'Replaced by ' + e.replacement} · ${new Date(e.at).toLocaleTimeString('en-US')}</small></li>`,
        )
        .join('')}</ol>
      ${
        ready
          ? `<form id="decision">
        <label>Simulate reviewer<select id="actor">${options.map(([key, op]) => `<option value="${key}" ${recommendation === key ? 'selected' : ''}>${op.name} · ${op.duties.join(' / ')}</option>`).join('')}</select></label>
        <label>Decision<select id="decisionType">
          <option value="${duty}">${duty === 'verify' ? 'Verify totals' : 'Sign off'}</option>
          <option value="return">Request correction</option>
        </select></label>
        <label id="returnLabel" hidden>Reason<select id="returnReason"><option value="source">Source needs correction</option><option value="period">Check pay period</option><option value="consent">Missing client confirmation</option></select></label>
        <label class="consent"><input type="checkbox" id="confirmed" required> I have reviewed the files and this decision.</label>
        <div id="error" role="alert"></div><button class="primary">Record decision</button></form>`
          : ''
      }
      ${canCorrect ? `<button class="primary" id="correction">${s.eventId === examples.review.eventId ? 'Run corrected payroll' : s.eventId === examples.renewal.eventId ? 'Run July correction' : 'Submit a correction'}</button>` : ''}
      ${last.replacement ? `<button id="replacement">View ${last.replacement}</button>` : ''}
      ${status === 'approved' ? '<section id="delivery" aria-label="Delivery rehearsal"></section><button id="receipt">Download review record</button>' : ''}`,
    );
    const visit = (id) => {
      $('modal').close();
      show(id);
      approval();
    };
    if ($('prior')) $('prior').onclick = () => visit(s.batch.replaces);
    if ($('replacement')) $('replacement').onclick = () => visit(last.replacement);
    if ($('correction'))
      $('correction').onclick = () => {
        $('modal').close();
        if (s.eventId === examples.review.eventId) {
          loadExample('ready');
          approval();
        } else if (s.eventId === examples.renewal.eventId) {
          loadExample('july');
          approval();
        } else edit(true);
      };
    if ($('receipt')) {
      $('receipt').onclick = download;
      deliveryView();
    }
    if (!ready) return;
    $('decisionType').onchange = () => {
      $('returnLabel').hidden = $('decisionType').value !== 'return';
      $('confirmed').checked = false;
    };
    $('actor').onchange = $('returnReason').onchange = () => {
      $('confirmed').checked = false;
    };
    $('decision').onsubmit = (e) => {
      e.preventDefault();
      const action = $('decisionType').value;
      const reason =
        action === 'return' ? $('returnReason').value : action === 'verify' ? 'balanced' : 'authorized';
      try {
        log.push(
          decide(
            s,
            log,
            { eventId: s.eventId, expectedStep: step, actor: $('actor').value, action, reason },
            new Date().toISOString(),
          ),
        );
        $('modal').close();
        render();
        $('feedback').textContent = 'Decision recorded · ' + labels[currentStatus(active)];
        approval();
      } catch (err) {
        $('error').textContent = err.message;
      }
    };
  }
  function deliveryView() {
    const host = $('delivery');
    const ticket = Delivery.notice(report(active.result), active.history);
    const job = active.delivery || Delivery.start(ticket);
    const initial = !job.log.length;
    const action = job.state === 'checking' ? 'Look up receipt' : initial ? 'Submit notice' : 'Retry notice';
    host.innerHTML = `<h3>Delivery rehearsal</h3>
      <p>Send a local close notice with the batch reference and headcount. This receiver cannot write to payroll.</p>
      <div class="delivery-result" role="status">
        <b>${Delivery.labels[job.state]}${job.receipt ? ' · '+job.receipt : ''}</b>
        <p>${job.writes} submitted · ${job.checks} checked · ${Number(receipts.has(ticket.reference))} stored</p>
      </div>
      ${initial ? `<label>Simulate the first response<select id="fault">
        <option value="lost">Accepted, then reply lost</option>
        <option value="unavailable">Unavailable before saving</option>
        <option value="mismatch">Receipt for the wrong batch</option>
        <option value="none">Normal reply</option></select></label>`
      : '<ol class="audit">' + job.log.map(code => '<li>' + Delivery.notes[code] + '</li>').join('') + '</ol>'}
      ${['ready','checking'].includes(job.state) ? '<button id="deliveryStep" class="primary">' + action + '</button>' : ''}`;
    if ($('deliveryStep')) $('deliveryStep').onclick = () => {
      active.delivery = Delivery.simulate(job, receipts, $('fault')?.value ?? 'none');
      deliveryView();
      render();
      ($('deliveryStep') || $('receipt')).focus();
    };
  }
  function edit(correction = false) {
    const batch = active.input.batch;
    const prices = batch ? Cutover.cards[batch.rateCard].rates : Cutover.rates;
    dialog(
      correction ? 'Submit correction' : 'Workflow inputs',
      `<form id="inputs">
      <p>Use fictional data only. Each changed pair of files needs a new event ID. Nothing leaves this tab.</p>
      <p>${correction ? 'Replaces ' + active.input.eventId + ' · ' + batch.period + ' · ' + batch.rateCard : 'New IDs here use standalone rates ($42 basic, $95 plus). Use the review panel to submit a linked correction.'}</p>
      <p>Current batch · basic ${money(prices.basic)} · plus ${money(prices.plus)} · waive $0</p>
      <label>Event ID<input name="eventId" maxlength="64" required></label>
      <label>Enrollment roster · CSV<textarea name="roster" spellcheck="false" rows="5" required></textarea></label>
      <label>Payroll deductions · CSV<textarea name="deductions" spellcheck="false" rows="5" required></textarea></label>
      <div id="error" role="alert"></div><button class="primary">Run workflow</button></form>`,
    );
    const form = $('inputs');
    for (const key of ['eventId', 'roster', 'deductions']) form.elements[key].value = active.input[key];
    if (correction) form.elements.eventId.value = 'revision-' + (runs.size + 1);
    form.onsubmit = (event) => {
      event.preventDefault();
      try {
        const input = Object.fromEntries(new FormData(form));
        if (correction) input.batch = { ...batch, replaces: active.input.eventId };
        else if (input.eventId === active.input.eventId && batch) input.batch = batch;
        run(input);
        $('modal').close();
        if (correction) approval();
      } catch (err) {
        $('error').textContent = err.message;
      }
    };
  }
  $('close').onclick = () => $('modal').close();
  $('edit').onclick = () => edit();
  $('run').onclick = () => {
    dialog(
      'Run next batch',
      `<p>Choose a fictional pair of CSVs. The workflow will compare every ID and queue the result locally.</p>
      <button data-load="review">Original payroll · four exceptions</button>
      <button data-load="ready">Corrected payroll · clean handoff</button>
      <button data-load="ambiguous">Conflicting elections · unknown variance</button>
      <button data-load="renewal">July rate change · old export</button>
      <button class="primary" id="custom">Enter custom CSVs</button>`,
    );
    $('custom').onclick = () => {
      $('modal').close();
      edit();
    };
    document.querySelectorAll('[data-load]').forEach((btn) => {
      btn.onclick = () => {
        $('modal').close();
        loadExample(btn.dataset.load);
      };
    });
  };
  $('prev').onclick = () => {
    page--;
    table();
  };
  $('next').onclick = () => {
    page++;
    table();
  };
  $('exceptions').onclick = () => {
    page = 0;
    issuesOnly = true;
    table();
  };
  $('all').onclick = () => {
    page = 0;
    issuesOnly = false;
    table();
  };
  $('search').oninput = () => {
    page = 0;
    table();
  };
  $('table').onclick = (event) => {
    const row = event.target.closest('[data-id]');
    if (row) inspect(row.dataset.id);
  };
  $('log').onclick = (event) => {
    const btn = event.target.closest('[data-run]');
    if (btn) show(btn.dataset.run);
  };
  document.querySelectorAll('[data-example]').forEach((btn) => {
    btn.onclick = () => {
      loadExample(btn.dataset.example);
    };
  });
  $('download').onclick = download;
  function download() {
    const blob = new Blob(
      [JSON.stringify({ ...report(active.result), history: active.history, delivery: active.delivery }, null, 2)],
      {
        type: 'application/json',
      },
    );
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = active.input.eventId + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  window.onhashchange = () => {
    $('feedback').textContent = '';
    render();
    window.scrollTo(0, 0);
  };
  const params = new URLSearchParams(location.search);
  if (location.protocol === 'file:' && params.has('offline')) {
    $('launchRoom').href = 'launch/index.html?offline#lost';
    document.querySelector('.storyLink').href = 'replay/index.html?offline';
  }
  run(params.get('case') === 'launch' ? examples.renewal : examples.review, true);
  if (params.get('explore') === 'variance' && !$('workspace').hidden) $('explainVariance')?.click();
})();
