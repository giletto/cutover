'use strict';
(() => {
  const { icon, element, draw } = Panels;
  const $ = (id) => document.getElementById(id);
  const pad = (n) => String(n).padStart(2, '0');
  const cases = LaunchRoom.cases;
  const groups = [
    'Cutover · Payroll',
    'Afterword · Meeting',
    'Briefbase · Policy',
    'n8n · Handoff',
    'n8n · Outcome',
  ];
  const projects = ['cutover', 'afterword', 'briefbase'];
  const chapters = [...document.querySelectorAll('.chapters button')];
  const offline = location.protocol === 'file:' && new URLSearchParams(location.search).has('offline');
  if (offline) $('recording').href = 'watch.html?offline';
  const prefixes = Object.fromEntries(
    projects.map((app) => [
      app,
      offline
        ? new URL('../../' + app + '/index.html?offline', location.href).href
        : app === 'cutover'
          ? new URL('../index.html', location.href).href
          : 'https://giletto.github.io/' + app + '/',
    ]),
  );
  function projectLink(app, key, value) {
    const url = new URL(prefixes[app]);
    url.searchParams.set(key, value);
    if (app === 'briefbase' && key === 'case') url.hash = 'policy';
    return url.href;
  }
  const roomLink = (scenario, review = false) => {
    const url = new URL('../launch/index.html', location.href);
    if (offline) url.searchParams.set('offline', '');
    if (review) url.searchParams.set('review', scenario);
    url.hash = scenario;
    return url.href;
  };

  for (const node of document.querySelectorAll('[data-icon]')) node.append(icon(node.dataset.icon));
  for (const a of document.querySelectorAll('[data-app]')) {
    a.href = projectLink(a.dataset.app, 'explore', a.dataset.mode);
    a.target = '_blank';
    a.rel = 'noopener';
  }
  for (const [value, [name]] of Object.entries(cases)) $('scenario').add(new Option(name, value));

  let story,
    index,
    timer = null;
  const end = () => index === story.frames.length - 1;
  const totals = { verified: 'Verified', review: 'Human review', investigate: 'Quarantined' };
  const clock = () => {
    const playing = timer !== null;
    $('segments').classList.toggle('playing', playing);
    $('play').replaceChildren(
      icon(playing ? 'pause' : end() ? 'replay' : 'play'),
      playing ? 'Pause' : end() ? 'Replay' : index ? 'Continue' : 'Play walkthrough',
    );
  };
  function stop() {
    clearInterval(timer);
    timer = null;
    clock();
  }
  function paint() {
    const frame = story.frames[index];
    const selected = frame.group;
    $('headline').replaceChildren(frame.title, element('span', '', frame.accent));
    $('note').textContent = frame.note;
    $('kicker').textContent = groups[selected];
    $('count').textContent = pad(index + 1) + ' / ' + pad(story.frames.length);
    $('back').disabled = !index;
    $('next').disabled = end();
    $('linkNotice').hidden = $('fallback').hidden = true;
    const review = story.review && end();
    $('saveText').textContent = review ? 'Save review' : end() ? 'Save receipt' : 'Save checkpoint';
    $('room').href = roomLink(story.scenario);
    const open = $('open');
    open.href =
      selected < 3 ? projectLink(projects[selected], 'case', 'launch') : roomLink(story.scenario, review);
    open.replaceChildren(
      selected < 3
        ? 'Open ' + groups[selected].split(' · ')[0]
        : review
          ? 'Resume review'
          : 'Try it yourself',
      icon('external'),
    );
    for (const [i, b] of chapters.entries()) b.setAttribute('aria-pressed', String(i === selected));
    for (const [i, b] of [...$('segments').children].entries()) {
      b.className = i < index ? 'past' : '';
      b.setAttribute('aria-pressed', String(i === index));
    }
    $('outcomeText').textContent = end() ? totals[story.trace.route] : 'Receipt or review';
    draw($('screen'), frame);
    if (end()) stop();
    else clock();
    const description = frame.title + ' ' + frame.accent;
    $('announcement').textContent = 'Scene ' + (index + 1) + '. ' + description + ' ' + frame.note;
    document.title = description + ' · Workflow replay';
    const hash = '#' + story.scenario + '/' + frame.id;
    if (location.hash !== hash) history.replaceState(null, '', hash);
  }
  function seek(n, play = false) {
    if (!play) stop();
    index = Math.min(story.frames.length - 1, Math.max(0, n));
    paint();
  }
  function load(hash) {
    ({ story, index } = Story.locationFor(hash));
    $('scenario').value = story.scenario;
    $('segments').replaceChildren(
      ...story.frames.map((frame, i) => {
        const b = element('button', '', element('span', ''));
        b.title = i + 1 + '. ' + frame.title + ' ' + frame.accent;
        b.setAttribute('aria-label', b.title);
        b.onclick = () => seek(i);
        return b;
      }),
    );
    seek(index);
  }
  $('play').onclick = () => {
    if (timer !== null) return stop();
    if (end()) seek(0);
    timer = setInterval(() => seek(index + 1, true), 4200);
    clock();
  };
  $('back').onclick = () => seek(index - 1);
  $('next').onclick = () => seek(index + 1);
  chapters.forEach((b, group) => {
    b.onclick = () => seek(story.frames.findIndex((f) => f.group === group));
  });
  $('scenario').onchange = () => load('#' + $('scenario').value);
  // Keyboard shortcuts are limited to the player and leave native selects,
  // copy fields, dialogs and assistive browser shortcuts untouched.
  $('player').addEventListener('keydown', (event) => {
    if (
      event.target.closest('select, input') ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.shiftKey
    )
      return;
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    seek(index + (event.key === 'ArrowLeft' ? -1 : 1));
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
  });
  window.addEventListener('hashchange', () => load(location.hash));
  $('projectsLink').onclick = () => {
    stop();
    $('directoryTitle').focus({ preventScroll: true });
    $('projects').scrollIntoView({ block: 'start' });
  };
  $('copy').onclick = async () => {
    stop();
    const link = 'https://giletto.github.io/cutover/replay/' + location.hash;
    const line = $('linkNotice');
    try {
      await navigator.clipboard.writeText(link);
      line.textContent = 'Public link to this scene copied.';
    } catch {
      $('fallback').value = link;
      $('fallback').hidden = false;
      $('fallback').select();
      line.textContent = 'Copy the selected public link.';
    }
    line.hidden = false;
  };
  $('save').onclick = () => {
    stop();
    const frame = story.frames[index];
    const record = end() ? story.download : LaunchRoom.receipt(frame.state);
    const a = document.createElement('a');
    const blob = new Blob([JSON.stringify(record, null, 2) + '\n'], { type: 'application/json' });
    a.href = URL.createObjectURL(blob);
    a.download = 'northline-' + story.scenario + '-' + frame.id + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  };
  $('trace').onclick = () => {
    stop();
    const frame = story.frames[index];
    $('traceTitle').textContent = cases[story.scenario][0] + ' · n8n trace';
    $('traceSummary').textContent =
      frame.nodes.length +
      ' of ' +
      story.trace.path.length +
      ' nodes reached on this route. Each HTTP call can cover several review steps.';
    const names = { webhook: 'Webhook', httpRequest: 'HTTP', set: 'Return' };
    $('visited').replaceChildren(
      ...story.trace.path.map((n, i) => {
        const done = i < frame.nodes.length;
        const detail = n.type === 'if' ? (n.branch ? 'Yes' : 'No') : names[n.type];
        return element(
          'li',
          done ? 'reached' : '',
          element('span', '', pad(i + 1)),
          element('strong', '', n.name),
          element('span', '', done ? detail : 'Later'),
        );
      }),
    );
    $('routeDialog').showModal();
  };
  $('compare').onclick = () => {
    stop();
    const head = element(
      'div',
      'compare-row captions',
      ...['Incident', 'Submit', 'Lookup', 'Stored', 'Outcome'].map((s) => element('span', '', s)),
    );
    const rows = Object.keys(cases).map((key) => {
      const item = Story.build(key);
      const d = item.result.delivery;
      const title = cases[key][0];
      const button = element(
        'button',
        'compare-row',
        element('b', '', title),
        ...[d.submissions, d.lookups, d.records].map((c) => element('span', '', c)),
        element(
          'span',
          'status ' + (item.trace.route === 'verified' ? 'green' : 'amber'),
          totals[item.trace.route],
        ),
      );
      button.setAttribute(
        'aria-label',
        title +
          '. Submissions ' +
          d.submissions +
          ', lookups ' +
          d.lookups +
          ', stored ' +
          d.records +
          '. ' +
          totals[item.trace.route],
      );
      button.onclick = () => {
        $('matrix').close();
        load('#' + key + '/' + item.frames.at(-1).id);
        $('play').focus({ preventScroll: true });
      };
      return button;
    });
    $('comparison').replaceChildren(head, ...rows);
    $('matrix').showModal();
  };
  for (const b of document.querySelectorAll('.close')) b.onclick = () => b.closest('dialog').close();
  load(location.hash);
  const address = new URL(location.href);
  const view = address.searchParams.get('view');
  if (['compare', 'trace', 'projects'].includes(view)) {
    address.searchParams.delete('view');
    history.replaceState(null, '', address);
    $(view === 'projects' ? 'projectsLink' : view).click();
  }
})();
