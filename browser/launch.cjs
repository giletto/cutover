'use strict';
const assert = require('node:assert/strict');
const { verify, inspect, run, receipt } = require('../launch/engine');

module.exports = async function launch(page, { mobile, audit, download }) {
  const text = (selector) => page.locator(selector).innerText();
  const goto = async (url) => {
    const r = await page.goto(url);
    if (url.startsWith('https:')) assert.equal(r.status(), 200);
    await page.waitForSelector('#payrollValue:not(:empty)');
  };
  const source = page.url();
  const launchURL = new URL(source.startsWith('https:') ? 'launch/' : 'launch/index.html', source).href;
  await goto(launchURL);
  assert.match(await text('#payrollValue'), /20 short/);
  assert.match(await text('#evidence'), /60\.00/);
  await audit(page, 'launch map');
  const viewport = page.viewportSize();
  for (const width of mobile
    ? [320, 360, 375, 390, 420, 500, 600]
    : [721, 768, 797, 820, 900, 990, 1000, 1100, 1280, 1440]) {
    await page.setViewportSize({ width, height: viewport.height });
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'horizontal overflow at ' + width,
    );
  }
  await page.setViewportSize(viewport);
  await page.click('#help');
  await audit(page, 'launch guide');
  await page.keyboard.press('Escape');
  for (const [key, slug] of Object.entries({
    payroll: 'cutover',
    meeting: 'afterword',
    policy: 'briefbase',
  })) {
    await page.click('[data-node=' + key + ']');
    const link = new URL(await page.locator('#openProject').getAttribute('href'));
    assert.ok(link.pathname.includes('/' + slug + '/'));
    assert.equal(link.searchParams.get('case'), 'launch');
  }
  await page.click('#play');
  await page.click('#play');
  assert.equal(await text('#play'), 'Continue');
  assert.equal(await page.isDisabled('#advance'), false);
  await page.click('#reset');
  assert.equal(await text('#passCount'), '0');
  for (const scenario of ['lost', 'outage', 'access', 'revision', 'revoked', 'mismatch', 'clean']) {
    const chosen = await page.inputValue('#scenario');
    if (chosen !== scenario) {
      await page.selectOption('#scenario', scenario);
      await page.waitForFunction(() => document.querySelector('#progress').textContent.endsWith('Start'));
    }
    const expected = receipt(run(scenario));
    for (const [i, item] of expected.commands.entries()) {
      if (item.code === 'assign' && scenario === 'revision') await page.selectOption('#choice', '2');
      if (item.code === 'propose' && scenario === 'access') await page.selectOption('#choice', '1');
      await page.click('#advance');
      assert.match(await text('#progress'), new RegExp('Step ' + String(i + 1).padStart(2, '0'), 'i'));
      if (['revision', 'revoke', 'restrict'].includes(item.code)) {
        assert.equal(await text('#passCount'), '2');
        assert.equal(await text('#deliveryTitle'), 'Waiting');
        assert.equal((await download(page, '#export')).packet, null);
      }
      if (item.code === 'submit' && scenario === 'lost') {
        assert.match(await text('#advance'), /Look up/);
        await audit(page, 'lost reply');
      }
    }
    const result = await download(page, '#export');
    assert.equal(inspect(verify(result)).status, expected.status);
    if (!['revision', 'access'].includes(scenario)) assert.deepEqual(result, expected);
    else assert.ok(result.commands.some((c) => c.option > 0));
    assert.equal(await text('#deliveryTitle'), scenario === 'mismatch' ? 'Stopped' : 'Verified');
    assert.equal(await text('#passCount'), '3');
    if (scenario === 'mismatch') await audit(page, 'quarantined notice');
    if (scenario === 'lost') {
      await page.click('#verify');
      const verifyFile = async (value) => {
        await page
          .locator('#receiptFile')
          .setInputFiles({
            name: 'receipt.json',
            mimeType: 'application/json',
            buffer: Buffer.from(JSON.stringify(value)),
          });
      };
      await verifyFile(result);
      await page.locator('#fileResult.positive').waitFor();
      assert.match(await text('#fileResult'), /Replay matches/);
      await audit(page, 'receipt verification');
      await verifyFile({ ...result, passed: 0 });
      await page.locator('#fileResult:not(.positive)').waitFor();
      assert.match(await text('#fileResult'), /Could not reproduce/);
      assert.equal(await page.isVisible('#loadRun'), false);
      await page.keyboard.press('Escape');
      await page.locator('#events button').last().click();
      assert.equal(await text('#evidenceTitle'), 'Launch checks');
    }
  }
  await page.click('#advance');
  await page.waitForSelector('#progress');
  await page.waitForFunction(
    () =>
      document.querySelector('#scenario').value === 'lost' &&
      document.querySelector('#progress').textContent.endsWith('Start'),
  );
  await page.click('#play');
  await page.getByText('Launch packet verified', { exact: true }).waitFor({ timeout: 30000 });
  assert.deepEqual(await download(page, '#export'), receipt(run('lost')));
  const sample = require('../launch/return-for-review.json');
  await page.click('#verify');
  await page
    .locator('#receiptFile')
    .setInputFiles({
      name: 'review.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(sample)),
    });
  await page.waitForSelector('#loadRun');
  assert.equal(await page.inputValue('#scenario'), 'lost');
  assert.match(await text('#fileResult'), /Confirm withdrawal/);
  await page.click('#loadRun');
  assert.equal(await page.inputValue('#scenario'), 'revision');
  assert.ok(page.url().endsWith('#revision'));
  assert.equal(await text('#passCount'), '2');
  assert.match(await text('#advance'), /Confirm withdrawal/);
  assert.deepEqual(await download(page, '#export'), sample.checkpoint);
  await audit(page, 'recovered operator handoff');
  for (const action of ['Confirm withdrawal', 'Check deadlines', 'Stage packet', 'Submit notice']) {
    assert.equal((await text('#advance')).trim(), action);
    await page.click('#advance');
  }
  assert.deepEqual(await download(page, '#export'), receipt(run('revision')));
  await page.goto(new URL('?case=launch', source).href);
  assert.equal(await text('#issueCount'), '20');
  await page.click('#signoff');
  await page.click('#correction');
  assert.equal(await text('#issueCount'), '0');
  await audit(page, 'July correction');
};
