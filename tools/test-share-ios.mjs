import assert from 'node:assert/strict';
import { webkit, devices } from 'playwright';
import { encodeSharePayload } from '../netlify/functions/_shared/row-codec.mjs';

const baseUrl = process.env.TUBETALLY_E2E_URL;
if (!baseUrl) throw new Error('Missing TUBETALLY_E2E_URL');

const testData = {
  fieldName: 'Shared iPhone Field 🍎',
  startedAt: '2026-11-28 08:00',
  rows: { 1: 'green', 2: 'red', 3: 'yellow' },
  currentRow: 4,
};
const link = new URL(baseUrl);
link.searchParams.set('d', '1.' + Buffer.from(encodeSharePayload(testData)).toString('base64url'));

const browser = await webkit.launch({ headless: true });
const context = await browser.newContext({ ...devices['iPhone 13'], locale: 'en-US' });
const page = await context.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const appName = page.locator('#fieldNameLabel');

async function assertSharedView(expectedName = testData.fieldName) {
  await page.waitForFunction(name =>
    document.querySelector('#fieldNameLabel')?.textContent === name
      && document.querySelector('#viewModeBadge')?.textContent === 'View only'
      && document.querySelector('#btnBack')?.textContent === 'EDIT', expectedName, { timeout: 15000 });
  assert(page.url().includes('d=1.'), 'The shared payload must survive Safari refreshes while viewing');
  assert.equal(await page.locator('#btnSlow').isVisible(), false, 'Status editing controls must be hidden');
  assert.equal(await page.locator('#history [data-row="3"] .history-badge').textContent(), 'Fast');
}

try {
  // Cold iPhone Safari launch triggers TubeTally's version-reload path.
  await page.goto(link.href, { waitUntil: 'domcontentloaded' });
  await assertSharedView();
  await page.waitForFunction(() => sessionStorage.getItem('tubetally.reloadedFor') === '2.1');
  await assertSharedView();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await assertSharedView();
  console.log('PASS: Safari-engine cold shared URL survives automatic version reload and remains view-only');

  // Ignore Netlify's injected Deploy Preview drawer; it can cover bottom app controls.
  await page.locator('[data-netlify-deploy-id]').evaluateAll(nodes => nodes.forEach(node => node.remove()));
  await page.locator('#btnBack').click();
  assert(!page.url().includes('d='), 'Edit must remove the stale share payload');
  await page.locator('#btnSlow').click();
  assert.equal(await page.locator('#currentRow').textContent(), '5');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#currentRow')?.textContent === '5');
  assert.equal(await page.locator('#btnSlow').isVisible(), true);
  assert.equal(await appName.textContent(), testData.fieldName);
  console.log('PASS: Safari-engine Edit makes an independent field without replaying the shared URL');

  // Viewing must be non-destructive even if the receiver has an active field.
  // Only Edit should ask for confirmation before replacing that field.
  await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('tubetally.v1'));
    state.fieldName = 'iPhone existing work';
    state.startedAt = '2026-11-27 08:00';
    state.rows = { 1: 'red' };
    state.currentRow = 2;
    localStorage.setItem('tubetally.v1', JSON.stringify(state));
  });
  await page.goto(link.href, { waitUntil: 'domcontentloaded' });
  await assertSharedView();
  assert.equal(await page.locator('#confirmDialog[open]').count(), 0,
    'Opening a shared field in view mode must not prompt at startup');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('tubetally.v1')).fieldName),
    'iPhone existing work', 'Previewing must not overwrite the existing active field');

  await page.locator('[data-netlify-deploy-id]').evaluateAll(nodes => nodes.forEach(node => node.remove()));
  await page.locator('#btnBack').click();
  await page.locator('#confirmDialog[open]').waitFor();
  assert.match(await page.locator('#confirmDialogBody').textContent(), /replace your current active field/);
  await page.locator('#confirmDialog [data-dialog-close]').click();
  await page.locator('#confirmDialog[open]').waitFor({ state: 'hidden' });
  await assertSharedView();
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('tubetally.v1')).fieldName),
    'iPhone existing work', 'Declining Edit retains original work');

  await page.locator('#btnBack').click();
  await page.locator('#confirmDialog[open]').waitFor();
  await page.locator('#confirmDialogPrimary').click();
  await page.waitForFunction(() => document.querySelector('#viewModeBadge')?.classList.contains('hidden'));
  assert(!page.url().includes('d='), 'Accepting Edit discards the shared URL payload');
  assert.equal(await appName.textContent(), testData.fieldName);
  console.log('PASS: Safari-engine viewing preserves existing work; Edit confirms before replacement');

  // An 800-row field exceeds Apple's documented Messages long-query detection
  // issue threshold. Real builder output must split base64 into <=180-char pieces.
  const longLink = await page.evaluate(() => buildShareUrl({
    fieldName: 'Long iMessage field',
    startedAt: '2026-11-28 08:00',
    rows: Object.fromEntries(Array.from({ length: 800 }, (_, i) => [
      i + 1, ['green', 'red', 'yellow'][i % 3],
    ])),
    currentRow: 801,
  }));
  const parts = new URL(longLink).searchParams.get('d').substring(2).split('.');
  assert(parts.length > 4, 'Long share must be divided into iMessage-safe URL segments');
  assert(parts.every(part => part.length > 0 && part.length <= 180),
    'Every URL query segment must remain below the Apple Messages link detection threshold');
  assert(longLink.length > 900, 'Test URL must actually be long enough to expose the issue');

  await page.goto(longLink, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() =>
    document.querySelector('#fieldNameLabel')?.textContent === 'Long iMessage field'
      && document.querySelector('#viewModeBadge')?.textContent === 'View only');
  assert.equal(await page.locator('#history [data-row="800"] .history-badge').textContent(), 'Slow');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() =>
    document.querySelector('#fieldNameLabel')?.textContent === 'Long iMessage field'
      && document.querySelector('#viewModeBadge')?.textContent === 'View only');
  assert.equal(await page.locator('#history [data-row="800"] .history-badge').textContent(), 'Slow');
  assert(page.url().includes('d=1.'), 'Segmented URL remains intact in Safari through reload');
  console.log('PASS: 800-row iMessage-safe segmented link opens and survives Safari refresh');

  // Netlify's preview environment occasionally denies its service-worker script.
  // This isn't a share-import error; fail on all other uncaught JavaScript errors.
  const applicationErrors = errors.filter(error =>
    !/\/service-worker\.js due to access control checks\./.test(error));
  assert.deepEqual(applicationErrors, [], 'No uncaught Safari-engine application errors');
} catch (error) {
  console.error('iPhone WebKit test failure:', error.message);
  console.error('Page errors:', errors.join(' | '));
  await page.screenshot({ path: '/tmp/iphone-share-failure.png', fullPage: true }).catch(() => {});
  process.exitCode = 1;
} finally {
  await context.close();
  await browser.close();
}
