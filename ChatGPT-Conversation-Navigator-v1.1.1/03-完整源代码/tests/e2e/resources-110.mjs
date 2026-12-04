import { build } from 'esbuild';
import { launchChromium } from './browser-runtime.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.join(root, 'evidence/scan110/resources-browser'); await mkdir(out, { recursive: true });
const compiled = await build({ stdin: { contents: `import {ResourceClient,installResourcePageBridge} from './packages/scan/resources';import{installPageObserver}from './packages/adapters/page-world';installResourcePageBridge();installPageObserver();window.client=new ResourceClient();window.events=[];window.addEventListener('message',e=>{if(e.data?.channel==='CCN_RESOURCE_V110')window.events.push(e.data)});`, resolveDir: root, loader: 'ts' }, bundle: true, format: 'iife', target: 'chrome116', charset: 'ascii', write: false, logLevel: 'warning' });
const browser = await launchChromium();
const context = await browser.newContext();
await context.addCookies([{ name: 'page_cookie', value: 'PAGE_COOKIE_SECRET', domain: 'chatgpt.com', path: '/', secure: true, sameSite: 'None' }, { name: 'cdn_cookie', value: 'CDN_COOKIE_SECRET', domain: 'resourcefixture.oaiusercontent.com', path: '/', secure: true, sameSite: 'None' }]);
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAe0lEQVR4nO3XwQ2AIAwF0LZxFTd0AAZwQ4epN2NCP14oPfg5UtL/QiABdXepHFaaLiIbKuztmLo1Vzs1mg93YHb4qGcHyAgf9bavBdkIQ4VViPJbQAABBBBAAAEEEEDAA0Dv9ozxzjJUWBHeAbIRUe/wDGQgUE/9/e/4BoR9Kjv2+yVjAAAAAElFTkSuQmCC', 'base64');
const requests = [], report = { browser: browser.version(), security: 'normal Chromium web security, no disable-web-security or insecure-content flags', checks: [], errors: [], scope: 'real browser fetch/CORS/structured-clone transport, mocked same-origin metadata and signed CDN' };
await context.route('https://chatgpt.com/**', async route => {
  const u = new URL(route.request().url()); requests.push({ path: u.pathname, headers: await route.request().allHeaders() });
  if (u.pathname === '/api/auth/session') return route.fulfill({ json: { user: { id: 'resource-user' }, account: { id: 'resource-workspace' }, accessToken: 'RESOURCE_TOKEN_SECRET' } });
  if (u.pathname.includes('/files/download/')) { const id = u.pathname.split('/').at(-1); if (id === 'file-denied') return route.fulfill({ status: 403, json: {} }); return route.fulfill({ json: { status: 'success', download_url: 'https://resourcefixture.oaiusercontent.com/' + (id === 'file-corsblocked' ? 'blocked' : 'image') + '.png?sig=SIGNED_URL_SECRET' } }); }
  return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Resource transport fixture</title><main>Resource fixture</main>' });
});
await context.route('https://resourcefixture.oaiusercontent.com/**', async route => {
  const u = new URL(route.request().url()); requests.push({ path: u.pathname, headers: await route.request().allHeaders() });
  // Playwright adds permissive CORS headers if omitted; use an explicitly
  // mismatched origin to exercise the browser's real blocking behavior.
  return route.fulfill({ contentType: 'image/png', body: png, headers: { 'access-control-allow-origin': u.pathname.startsWith('/blocked') ? 'https://different-origin.invalid' : 'https://chatgpt.com' } });
});
const page = await context.newPage(); page.on('pageerror', e => report.errors.push(e.message));
await page.goto('https://chatgpt.com/c/resource-test'); await page.addScriptTag({ content: compiled.outputFiles[0].text });
await page.evaluate(async () => {
  const hash = async s => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))).map(b => b.toString(16).padStart(2, '0')).join('');
  const userKey = await hash('resource-user'), workspaceKey = await hash('resource-workspace');
  window.resourceContext = { userKey, workspaceKey, identityEpoch: 0, routeEpoch: 0, route: location.href, conversationId: 'resource-test', scope: 'account:' + userKey + ':' + workspaceKey };
});
async function check(name, fn) { try { await fn(); report.checks.push({ name, status: 'passed' }); console.log('PASS', name); } catch (e) { report.checks.push({ name, status: 'failed', error: String(e) }); console.log('FAIL', name, String(e)); } }
try {
  await check('file-service pointer resolves real PNG bytes with no CDN credentials', async () => {
    const result = await page.evaluate(async () => { const r = await client.resolveFile('file-service://file-allowed', resourceContext); return r && { mime: r.mime, bytes: [...r.bytes] }; });
    assert.equal(result.mime, 'image/png'); assert.deepEqual(result.bytes, [...png]); await writeFile(path.join(out, 'resolved-file.png'), Buffer.from(result.bytes));
    const meta = requests.find(r => r.path.includes('/files/download/')); assert.equal(meta.headers.authorization, 'Bearer RESOURCE_TOKEN_SECRET'); assert.ok(meta.headers.cookie?.includes('PAGE_COOKIE_SECRET'));
    const cdn = requests.find(r => r.path === '/image.png'); assert.equal(cdn.headers.authorization, undefined); assert.equal(cdn.headers.cookie, undefined); assert.equal(cdn.headers.referer, undefined);
  });
  await check('CDN with mismatched Access-Control-Allow-Origin fails closed under real browser CORS', async () => { const result = await page.evaluate(() => client.resolveFile('sediment://file-corsblocked', resourceContext)); assert.equal(result, null); });
  await check('file metadata 403 returns unavailable without forwarding credentials to another host', async () => { const before = requests.filter(r => r.path === '/image.png').length; assert.equal(await page.evaluate(() => client.resolveFile('file-denied', resourceContext)), null); assert.equal(requests.filter(r => r.path === '/image.png').length, before); });
  await check('postMessage contains neither signed URLs, auth tokens nor raw workspace IDs', async () => { const s = await page.evaluate(() => JSON.stringify(events)); for (const secret of ['SIGNED_URL_SECRET', 'RESOURCE_TOKEN_SECRET', 'resource-user', 'resource-workspace', 'COOKIE_SECRET']) assert.ok(!s.includes(secret)); });
} finally { report.passed = report.checks.every(x => x.status === 'passed') && !report.errors.length; report.finishedAt = new Date().toISOString(); report.requestCounts = { session: requests.filter(x => x.path === '/api/auth/session').length, metadata: requests.filter(x => x.path.includes('/files/download/')).length, cdn: requests.filter(x => x.path.endsWith('.png')).length }; await writeFile(path.join(out, 'results.json'), JSON.stringify(report, null, 2)); await context.close(); await browser.close(); }
console.log(JSON.stringify({ passed: report.passed, checks: report.checks.length, errors: report.errors })); if (!report.passed) process.exitCode = 1;
