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
    if (prior && (input.roster !== prior.input.roster || input.deductions !== prior.input.deductions))
      throw new Error('This event ID is already recorded. Use a new ID for changed files.');
    if (!prior) {
      const result = reconcile(input);
      runs.set(input.eventId, { input, result, message: handoff(result.summary), replays: 0 });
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
          .map(({ result, message, replays }) => {
            const s = result.summary;
            return `<button class="entry panel" data-run="${s.eventId}"><b>${s.eventId}</b><span>${
              section === 'history'
                ? s.employees + ' records · ' + s.issues + ' flagged · ' + replays + ' replays'
                : '#' + message.channel + ' · ' + message.message
            }</span>${icon('right')}</button>`;
          })
          .join('');
      return;
    }
    const { summary: s, grossCents } = active.result;
    const { channel, message } = active.message;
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
      <div><small>Needs review</small><strong>${s.issues}</strong><span class="pill ${s.issues ? '' : 'green'}">${s.issues ? 'Launch on hold' : 'Ready to review'}</span></div>
      <div><small>Net variance</small><strong>${difference(s.varianceCents)}</strong><small>Payroll − expected</small></div>
      <div><small>Gross variance</small><strong>${amount(grossCents)}</strong><small>Absolute differences</small></div>`;
    $('handoff').innerHTML = `<div class="label">${icon('outbox')} Local outbox <span>Queued</span></div>
      <h2>${icon('hash')}${channel}</h2><p>${message}</p>
      <button id="replay">${icon('replay')}Replay event</button>`;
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
              money(row.cents ?? Cutover.rates[row.plan]) +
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
  function edit() {
    dialog(
      'Workflow inputs',
      `<form id="inputs">
      <p>Use fictional data only. Each changed pair of files needs a new event ID. Nothing leaves this tab.</p>
      <p>Per pay period · basic $42 · plus $95 · waive $0</p>
      <label>Event ID<input name="eventId" maxlength="64" required></label>
      <label>Enrollment roster · CSV<textarea name="roster" spellcheck="false" rows="5" required></textarea></label>
      <label>Payroll deductions · CSV<textarea name="deductions" spellcheck="false" rows="5" required></textarea></label>
      <div id="error" role="alert"></div><button class="primary">Run workflow</button></form>`,
    );
    const form = $('inputs');
    for (const [key, value] of Object.entries(active.input)) form.elements[key].value = value;
    form.onsubmit = (event) => {
      event.preventDefault();
      try {
        run(Object.fromEntries(new FormData(form)));
        $('modal').close();
      } catch (err) {
        $('error').textContent = err.message;
      }
    };
  }
  $('close').onclick = () => $('modal').close();
  $('edit').onclick = edit;
  $('run').onclick = () => {
    dialog(
      'Run next batch',
      `<p>Choose a fictional pair of CSVs. The workflow will compare every ID and queue the result locally.</p>
      <button data-load="review">Original payroll · four exceptions</button>
      <button data-load="ready">Corrected payroll · clean handoff</button>
      <button data-load="ambiguous">Conflicting elections · unknown variance</button>
      <button class="primary" id="custom">Enter custom CSVs</button>`,
    );
    $('custom').onclick = () => {
      $('modal').close();
      edit();
    };
    document.querySelectorAll('[data-load]').forEach((btn) => {
      btn.onclick = () => {
        $('modal').close();
        run(examples[btn.dataset.load]);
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
      try {
        run(examples[btn.dataset.example]);
      } catch (err) {
        $('feedback').textContent = err.message;
      }
    };
  });
  $('download').onclick = () => {
    const blob = new Blob([JSON.stringify(report(active.result), null, 2)], {
      type: 'application/json',
    });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = active.input.eventId + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  window.onhashchange = () => {
    $('feedback').textContent = '';
    render();
    window.scrollTo(0, 0);
  };
  run(examples.review, true);
})();
