/** Load the exact shipped MV3 bundle. No substituted scripts or relaxed CORS.
 * A browser without extension support is BLOCKED, never passed. Set
 * CCN_REQUIRE_EXTENSION=1 to make an environment block fail a release gate.
 */
import { chromium } from 'playwright';
import { readFile, writeFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import { browserLaunchOptions, safeBrowserArgs } from './browser-runtime.mjs';
import { makeFixture, mockHTML } from '../fixtures/mock-chat.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.join(root, 'evidence/v110/distribution-browser');
await mkdir(out, { recursive: true });
const extPath = path.join(root, 'dist/edge-extension');
const report = { startedAt: new Date().toISOString(), status: 'running', scope: 'Actual unpacked MV3 output, unmodified browser origin checks, synthetic ChatGPT HTTP. This is not Microsoft Edge on Windows or a signed-in ChatGPT server.', checks: [], errors: [] };
const names = [
  'MV3 background service worker starts from the actual extension folder',
  'MAIN and ISOLATED scripts load and show structured conversation',
  'Real extension cache RPC persists annotations in background IndexedDB',
  'Top-layer export dialog in actual MV3 content context',
  'Extension popup and options scripts parse without errors',
];
const check = async (name, fn) => {
  try { const detail = await fn(); report.checks.push({ name, status: 'passed', detail }); console.log('PASS', name); }
  catch (e) { report.checks.push({ name, status: 'failed', error: String(e) }); console.log('FAIL', name, String(e)); throw e; }
};
let context, profile;
try {
  // Missing packaged files are a product failure, not an environment block.
  const manifest = JSON.parse(await readFile(path.join(extPath, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3); assert.equal(manifest.version, '1.1.0');
  for (const file of [manifest.background.service_worker, ...manifest.content_scripts.flatMap(x => x.js), 'popup.html', 'options.html']) await readFile(path.join(extPath, file));
  report.packagedVersion = manifest.version;
  profile = await mkdtemp(path.join(tmpdir(), 'ccn-mv3-110-'));
  const launch = await browserLaunchOptions({
    args: ['--disable-extensions-except=' + extPath, '--load-extension=' + extPath],
    ignoreDefaultArgs: ['--disable-extensions'], headless: true,
    viewport: { width: 1440, height: 900 }, locale: 'zh-CN', acceptDownloads: true,
  });
  launch.args = safeBrowserArgs(launch.args.filter(a => a.split('=')[0] !== '--disable-extensions' && a.split('=')[0] !== '--single-process'));
  report.browserExecutable = launch.executablePath; report.launchArgs = launch.args;
  try { context = await chromium.launchPersistentContext(profile, launch); }
  catch (e) {
    report.status = 'blocked'; report.blockedReason = 'The configured browser could not start a persistent extension context.';
    report.launchFailure = String(e); report.checks.push({ name: names[0], status: 'blocked', detail: report.blockedReason });
  }
  if (context) {
    report.browser = context.browser()?.version();
    const fixture = makeFixture(40, 'demo');
    await context.route('https://chatgpt.com/**', route => {
      const u = new URL(route.request().url());
      if (u.pathname === '/api/auth/session') return route.fulfill({ json: { user: { id: 'distribution-test-user' }, account: { id: 'synthetic-workspace' }, accessToken: 'SYNTHETIC-TOKEN' } });
      if (u.pathname.startsWith('/backend-api/accounts/')) return route.fulfill({ json: { accounts: {} } });
      if (u.pathname.startsWith('/backend-api/conversation/')) return route.fulfill({ json: fixture });
      return route.fulfill({ contentType: 'text/html', body: mockHTML() });
    });
    const page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', e => report.errors.push(e.message));
    const worker = context.serviceWorkers().find(w => w.url().startsWith('chrome-extension://')) || await context.waitForEvent('serviceworker', { predicate: w => w.url().startsWith('chrome-extension://'), timeout: 12000 }).catch(() => null);
    if (!worker) {
      report.status = 'blocked';
      report.blockedReason = 'No extension service worker was observed in the available Chromium build within 12 seconds. Actual MV3 execution could not be verified in this environment.';
      report.checks.push({ name: names[0], status: 'blocked', detail: report.blockedReason }); console.log('BLOCKED', report.blockedReason);
    } else {
      report.extensionId = new URL(worker.url()).hostname;
      report.checks.push({ name: names[0], status: 'passed', detail: { serviceWorker: worker.url(), manifestVersion: manifest.version } }); console.log('PASS', names[0]);
      await check(names[1], async () => {
        await page.goto('https://chatgpt.com/c/demo'); await page.locator('#ccn-root').waitFor({ state: 'attached' });
        await page.waitForFunction(() => document.querySelector('#ccn-root')?.shadowRoot?.querySelector('.meta')?.textContent?.includes('结构化'), undefined, { timeout: 15000 });
        assert.equal(await page.locator('#ccn-root .version').innerText(), '1.1.0');
        return { rootCount: await page.locator('#ccn-root').count(), visibleRows: await page.locator('#ccn-root .item').count() };
      });
      await check(names[2], async () => {
        await page.locator('#ccn-root .item').first().getByRole('button', { name: '收藏消息', exact: true }).click();
        await page.waitForTimeout(1200); await page.getByRole('button', { name: '缓存与历史', exact: true }).click();
        const download = page.waitForEvent('download'); await page.getByRole('button', { name: '导出完整备份', exact: true }).click();
        const file = await download; await file.saveAs(path.join(out, 'extension-backup.json'));
        const backup = JSON.parse(await readFile(path.join(out, 'extension-backup.json'), 'utf8'));
        assert.equal(backup.conversations.length, 1); assert.ok(Object.values(backup.conversations[0].nodes).some(n => n.bookmark));
        await page.locator('#ccn-root dialog').getByRole('button', { name: '关闭', exact: true }).click(); return { conversations: backup.conversations.length, bookmarkPreserved: true };
      });
      await check(names[3], async () => {
        await page.getByRole('button', { name: '导出中心', exact: true }).click();
        assert.equal(await page.locator('#ccn-root dialog').evaluate(e => e.matches(':modal')), true); assert.equal(await page.locator('#ccn-root [data-format]').count(), 17);
        await page.screenshot({ path: path.join(out, 'extension-export-center.png') }); await page.locator('#ccn-root dialog').getByRole('button', { name: '关闭', exact: true }).click(); return { formats: 17 };
      });
      await check(names[4], async () => {
        const popup = await context.newPage(); popup.on('pageerror', e => report.errors.push(e.message));
        await popup.goto('chrome-extension://' + report.extensionId + '/popup.html'); assert.ok(await popup.locator('body').innerText());
        const options = await context.newPage(); options.on('pageerror', e => report.errors.push(e.message));
        await options.goto('chrome-extension://' + report.extensionId + '/options.html'); assert.match(await options.locator('body').innerText(), /1\.1\.0/); return { popup: true, options: true };
      });
      assert.deepEqual(report.errors, []); report.status = 'passed';
    }
  }
} catch (e) { report.status = 'failed'; report.failure = String(e); }
finally {
  await context?.close().catch(() => {});
  if (profile) await rm(profile, { recursive: true, force: true });
  // Remove only the generated profile left by the earlier draft of this test.
  await rm(path.join(out, 'temporary-profile'), { recursive: true, force: true }); report.profileCleaned = true;
}
for (const name of names) if (!report.checks.some(x => x.name === name)) report.checks.push({ name, status: 'not-run', reason: report.status === 'blocked' ? 'Extension runtime was unavailable.' : 'A preceding assertion failed.' });
report.passed = report.status === 'passed'; report.finishedAt = new Date().toISOString();
await writeFile(path.join(out, 'results.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ status: report.status, passed: report.passed, checks: report.checks, blockedReason: report.blockedReason, failure: report.failure, errors: report.errors }, null, 2));
if (report.status === 'failed' || report.status === 'blocked' && process.env.CCN_REQUIRE_EXTENSION === '1') process.exitCode = 1;
