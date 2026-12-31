'use strict';
(() => {
  const $ = (id) => document.getElementById(id);
  const offline = location.protocol === 'file:' && new URLSearchParams(location.search).has('offline');
  const demo = (file) => {
    const url = new URL(file, location.href);
    if (offline) url.searchParams.set('offline', '');
    return url.href;
  };
  const lab = (project, name) =>
    demo(
      (offline ? '../../' + project + '/index.html' : 'https://giletto.github.io/' + project + '/') +
        '?explore=' +
        name,
    );
  if (offline) document.querySelectorAll('[data-demo]').forEach((a) => (a.href = demo('index.html')));
  const scenes = [
    [demo('index.html'), $('description').textContent],
    [
      demo('index.html#lost/meeting'),
      'Afterword masks a staff ID and an email. A reviewer assigns the briefing to Mara. The deadline scan queues one reminder and leaves two for later.',
    ],
    [
      demo('index.html#lost/policy'),
      'The handbook and email disagree. Briefbase withholds the reply until a second reviewer approves the $80 replacement effective July 1.',
    ],
    [
      demo('index.html#lost/timeout'),
      'The workflow binds three approvals. The receiver stores a notice but loses its reply. Looking up the original reference confirms one stored notice without a duplicate submission.',
    ],
    [
      lab('cutover', 'variance'),
      'In a separate June batch, $148 over and $78 short give a $70 net difference. Previewing a fix for the $95 duplicate changes the net to $25 short. The original stays intact.',
    ],
    [
      lab('afterword', 'model'),
      'At 0.63, the classifier finds 13 of 16 requests with two false alarms. At 0.40, it finds 14 with three false alarms. The trial uses 32 labeled examples and never changes a meeting.',
    ],
    [
      lab('briefbase', 'impact'),
      'Restricting a handbook would hold one reply. Pausing Drive instead holds both ready drafts. The demo rechecks all six requests.',
    ],
    [
      demo('index.html?view=compare'),
      'Three cases finish verified. Three need renewed human review. One mismatched receipt is quarantined even though a record exists.',
    ],
    [
      demo('index.html#revision/review'),
      'A revised transcript cancels the briefing. The workflow retires the staged packet and leaves two checks valid. No notice goes out. Select Resume review to take over.',
    ],
  ];
  const video = $('movie');
  const buttons = [...document.querySelectorAll('[data-time]')];
  const chapter = new URLSearchParams(location.search).get('chapter');
  const start = buttons.find((button) => button.dataset.chapter === chapter);
  let selected = false;
  let active = -1;
  function update() {
    const index = buttons.findLastIndex((b) => +b.dataset.time <= video.currentTime);
    if (index < 0 || index === active) return;
    active = index;
    buttons.forEach((b, i) => b.setAttribute('aria-current', String(i === active)));
    $('moment').textContent = buttons[index].lastChild.textContent;
    $('description').textContent = scenes[index][1];
    $('experiment').href = scenes[index][0];
  }
  buttons.forEach((button, i) => {
    button.onclick = () => {
      selected = true;
      video.currentTime = Number(button.dataset.time);
      update();
      video.play().catch(() => {
        if (video.error) $('fallbackVideo').hidden = false;
      });
      if (matchMedia('(max-width: 880px)').matches) video.scrollIntoView({ block: 'start' });
    };
    const entry = document.createElement('li');
    const link = document.createElement('a');
    link.href = scenes[i][0];
    link.textContent = button.firstElementChild.textContent + ' · ' + button.lastChild.textContent;
    entry.append(link, document.createTextNode(scenes[i][1]));
    $('transcript').append(entry);
  });
  video.addEventListener('timeupdate', update);
  video.addEventListener('seeked', update);
  // Delay seeking until metadata is available and never autoplay a shared chapter.
  function seekToStart() {
    if (!start || selected) return;
    video.currentTime = Number(start.dataset.time);
    update();
  }
  if (video.readyState >= 1) seekToStart();
  else video.addEventListener('loadedmetadata', seekToStart, { once: true });
  $('experiment').addEventListener('focus', () => video.pause());
  video.addEventListener('error', () => {
    $('fallbackVideo').hidden = false;
  });
  video.querySelector('source').addEventListener('error', () => {
    $('fallbackVideo').hidden = false;
  });
  update();
})();
