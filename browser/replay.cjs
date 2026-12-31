'use strict';
const assert = require('node:assert/strict');
const Story = require('../replay/story');
const Launch = require('../launch/engine');

module.exports = async (page, { landing, mobile, audit, download }) => {
  const base = new URL(landing.startsWith('https:') ? 'replay/' : 'replay/index.html', landing);
  const text = (selector) => page.locator(selector).innerText();
  const go = async (url) => {
    const response = await page.goto(url);
    if (url.startsWith('https:') && response) assert.equal(response.status(), 200);
  };
  await go(base.href);
  await page.waitForSelector('#headline:not(:empty)');
  assert.match(await text('#headline'), /\$60 short/);
  assert.equal(await page.locator('.marks .short').count(), 20);
  assert.equal(await page.locator('.marks .matched').count(), 4);
  await audit(page, 'replay start');
  const size = page.viewportSize();
  for (const width of mobile ? [320, 360, 390, 430, 620] : [741, 768, 825, 880, 915, 1024, 1280, 1440]) {
    await page.setViewportSize({ ...size, width });
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'Overflow on replay at ' + width,
    );
  }
  await page.setViewportSize(size);
  await page.click('#play');
  assert.equal(await text('#play'), 'Pause');
  await page.click('#play');
  assert.equal(await text('#play'), 'Play walkthrough');
  await page.click('#next');
  assert.equal(await page.locator('.marks .matched').count(), 24);
  await page.click('#back');
  await page.getByRole('button', { name: /Afterword/ }).click();
  assert.match(await text('#screen'), /Unassigned/);
  assert.match(await page.getAttribute('#open', 'href'), /afterword\/.*case=launch/);
  await page.click('#next');
  assert.match(await text('#screen'), /1 reminder staged/);
  await page.click('#next');
  assert.match(await text('#screen'), /Withheld/);
  await audit(page, 'policy conflict in replay');
  await page.click('#next');
  assert.match(await text('#screen'), /Cites P01/);
  await page.click('#next');
  assert.match(await text('#screen'), /0 submitted/);
  await page.click('#next');
  assert.match(await text('#screen'), /Unconfirmed/);
  assert.deepEqual(await page.locator('.stat strong').allTextContents(), ['1', '0', '?']);
  assert.equal((await download(page, '#save')).delivery.state, 'checking');
  await page.click('#trace');
  assert.equal(await page.locator('#visited .reached').count(), 9);
  await audit(page, 'route trace');
  await page.keyboard.press('Escape');
  await page.click('#compare');
  assert.equal(await page.locator('button.compare-row').count(), 7);
  await audit(page, 'compare all routes');
  await page.getByRole('button', { name: /Wrong receipt/ }).click();
  assert.match(await text('#screen'), /Quarantined/);
  assert.equal((await download(page, '#save')).status, 'quarantined');
  await page.click('#play');
  await page.click('#play');
  assert.ok(page.url().endsWith('#mismatch/start'));
  for (const key of Object.keys(Launch.cases)) {
    const story = Story.build(key);
    await page.selectOption('#scenario', key);
    await page.locator('.chapters button').last().click();
    assert.ok(page.url().endsWith('#' + key + '/' + story.frames.at(-1).id));
    assert.deepEqual(await download(page, '#save'), story.download);
    assert.equal(await page.isDisabled('#next'), true);
    if (story.review) {
      await audit(page, 'take over ' + key);
      const resume = await page.getAttribute('#open', 'href');
      await go(resume);
      await page.waitForSelector('#advance');
      assert.equal(await text('#passCount'), '2');
      assert.deepEqual(await download(page, '#export'), story.result);
      assert.ok(!new URL(page.url()).searchParams.has('review'));
      await page.click('#reset');
      assert.equal(await text('#passCount'), '0');
      await go(base.href);
    }
  }
  await go(base.href + '#outage/retry');
  await page.waitForSelector('.stats');
  assert.deepEqual(await page.locator('.stat strong').allTextContents(), ['1', '1', '0']);
  await page.click('#next');
  assert.deepEqual(await page.locator('.stat strong').allTextContents(), ['2', '1', '1']);
  await audit(page, 'recovered after confirmed absence');
  await page.click('#recording');
  await page.waitForSelector('#movie');
  // Video metadata may arrive before the poster. Navigating at that point
  // can cancel an image response that is still on its way from Pages.
  await page.waitForLoadState('load');
  const dimensions = await page.locator('#movie').evaluate(async (video) => {
    const image = new Image();
    image.src = video.poster;
    await image.decode();
    return [image.naturalWidth, image.naturalHeight];
  });
  assert.deepEqual(dimensions, [1440, 900]);
  await page.waitForFunction(() => document.querySelector('#movie').readyState >= 1);
  assert.deepEqual(
    await page.locator('#movie').evaluate((video) => [video.duration, video.videoWidth, video.videoHeight]),
    [75, 1440, 900],
  );
  assert.equal(await page.locator('#transcript li').count(), 9);
  await go(new URL('watch.html?chapter=afterword', base).href);
  await page.waitForSelector('[data-chapter="afterword"][aria-current="true"]');
  await page.waitForFunction(() => {
    const v = document.querySelector('#movie');
    return v.paused && !v.seeking && v.readyState >= 2 && v.currentTime === 47;
  });
  for (const [time, link] of [
    [39, 'variance'],
    [47, 'model'],
    [55, 'impact'],
    [69, '#revision/review'],
  ]) {
    await page.click('[data-time="' + time + '"]');
    await page.waitForFunction((t) => {
      const v = document.querySelector('#movie');
      return !v.paused && !v.seeking && v.currentTime > t + 0.08 && v.currentTime < t + 4;
    }, time);
    await page.locator('#movie').evaluate((v) => v.pause());
    assert.equal(await page.getAttribute('.index [aria-current="true"]', 'data-time'), String(time));
    assert.ok((await page.getAttribute('#experiment', 'href')).endsWith(link));
  }
  await page.locator('#movie').evaluate((v) => {
    v.currentTime = v.duration - 0.4;
    return v.play();
  });
  await page.waitForFunction(() => document.querySelector('#movie').ended);
  assert.equal(await page.locator('#movie').evaluate((v) => v.error?.code ?? null), null);
  assert.equal(await page.isVisible('#fallbackVideo'), false);
  await page.click('summary');
  await audit(page, 'video and linked transcript');
  await page.click('#experiment');
  await page.waitForSelector('.chapters button[aria-pressed="true"]');
  assert.equal(await text('#open'), 'Resume review');
  await go(new URL('?explore=variance', landing).href);
  await page.waitForSelector('#variance[open]');
  assert.equal(await text('#grossEstimate'), '$226.00');
};
