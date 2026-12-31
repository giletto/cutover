'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const scenarios = require('./scenarios.cjs');

async function download(page, selector) {
  const result = page.waitForEvent('download');
  await page.click(selector);
  return JSON.parse(fs.readFileSync(await (await result).path(), 'utf8'));
}
async function audit(page, screen) {
  const issues = await page.evaluate(async () =>
    (await window.axe.run(document, { preload: false })).violations.map((issue) => ({
      id: issue.id,
      targets: issue.nodes.map((n) => n.target),
    })),
  );
  assert.deepEqual(issues, [], 'Accessibility issues on ' + screen + ': ' + JSON.stringify(issues));
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, screen + ' exceeds viewport by ' + overflow + ' pixels');
}
async function test() {
  const live = process.argv.includes('--live');
  const local = pathToFileURL(path.resolve(__dirname, '../index.html')).href;
  const url = live ? 'https://giletto.github.io/cutover/' : local;
  const browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
  try {
    for (const width of [1440, 390]) {
      const mobile = width === 390;
      const context = await browser.newContext({
        viewport: { width, height: mobile ? 844 : 970 },
        hasTouch: mobile,
        isMobile: mobile,
      });
      try {
        const page = await context.newPage();
        page.setDefaultTimeout(12000);
        const errors = [];
        const resources = [];
        page.on('pageerror', (e) => errors.push(e.message));
        page.on('console', (m) => {
          if (m.type() === 'error') errors.push(m.text());
        });
        // Chrome cancels successful byte ranges after reading metadata or seeking.
        // Only tolerate that specific case. The video test also checks actual playback.
        const servedRanges = new WeakSet();
        const video = new URL('replay/benefits.mp4', url).href;
        page.on('requestfailed', (r) => {
          const detail = r.failure()?.errorText;
          if (servedRanges.has(r) && detail === 'net::ERR_ABORTED') return;
          errors.push('Failed request: ' + r.url() + ' ' + detail);
        });
        page.on('websocket', (ws) => resources.push(ws.url()));
        page.on('response', (r) => {
          const request = r.request();
          if (r.url() === video && [200, 206].includes(r.status()) &&
              request.resourceType() === 'media' && request.headers().range?.startsWith('bytes=')) {
            servedRanges.add(request);
          }
          if (r.status() >= 400) errors.push(r.status() + ' ' + r.url());
        });
        page.on('request', (r) => {
          if (
            ['fetch', 'xhr', 'beacon', 'websocket', 'eventsource'].includes(r.resourceType()) ||
            new URL(r.url()).origin !== new URL(url).origin
          )
            resources.push(r.url());
        });
        await page.addInitScript({ path: require.resolve('axe-core/axe.min.js') });
        const response = await page.goto(url, { timeout: 30000 });
        if (live) {
          assert.equal(response.status(), 200);
          assert.equal(page.url(), url);
        }
        for (const w of mobile ? [320, 360, 390] : [768, 980, 1024, 1280, 1440]) {
          await page.setViewportSize({ width: w, height: mobile ? 844 : 970 });
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth,
          );
          assert.ok(overflow <= 0, 'Overflow at width ' + w);
        }
        await audit(page, 'landing');
        await scenarios(page, { audit, download, mobile });
        assert.deepEqual(errors, []);
        assert.deepEqual(resources, [], 'Unexpected data connection');
        console.log('PASS cutover', live ? 'Pages' : 'local', width, 'Chrome', browser.version());
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
}
test().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
