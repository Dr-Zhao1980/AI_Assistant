/** Actual Chromium, actual v1.1.0 source bundles, real IndexedDB and UI clicks.
 * Only ChatGPT HTTP responses are synthetic. No signed-in account/Edge claim. */
import { build } from 'esbuild';
import { launchChromium } from './browser-runtime.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.join(root, 'evidence/scan110/browser'); await mkdir(out, { recursive: true });
const bundled = await build({ stdin: { contents: `
import {installScanPageBridge,installResourcePageBridge} from './packages/scan';
import {installPageObserver} from './packages/adapters/page-world';
import {startRuntime} from './packages/ui/runtime';
installResourcePageBridge(); installScanPageBridge(); installPageObserver();
window.ccnTestMessages=[]; window.addEventListener('message',e=>{if(e.data?.channel==='CCN_SCAN_V110')window.ccnTestMessages.push(e.data)});
startRuntime('userscript').then(async r=>{window.ccnRuntime=r;await fetch('/api/auth/session');for(let i=0;i<100&&(!r.identity||r.pageIdentityPending);i++)await new Promise(resolve=>setTimeout(resolve,10));await fetch('/backend-api/conversation/current',{headers:{'chatgpt-account-id':'synthetic-workspace'}});});
`, resolveDir: root, sourcefile: 'scan-browser-entry.ts', loader: 'ts' }, bundle: true, format: 'iife', target: 'chrome116', write: false, charset: 'ascii', logLevel: 'warning' });
const code = bundled.outputFiles[0].text;
const browser = await launchChromium();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', acceptDownloads: true });
const report = { browser: browser.version(), scope: 'actual source compiled by esbuild; real Chromium DOM and IndexedDB; synthetic same-origin ChatGPT HTTP only', checks: [], pageErrors: [], requests: [] };
const fixture = id => ({ conversation_id: id, title: '合成历史 ' + id, current_node: 'a2', mapping: {
  root: { id: 'root', parent: null, children: ['q'], message: null },
  q: { id: 'q', parent: 'root', children: ['a1', 'a2'], message: { id: 'q', author: { role: 'user' }, content: { parts: ['请比较两个分支。'] } } },
  a1: { id: 'a1', parent: 'q', children: [], message: { id: 'a1', author: { role: 'assistant' }, content: { parts: ['旧分支：公式 $x^2+y^2=1$。'] } } },
  a2: { id: 'a2', parent: 'q', children: [], message: { id: 'a2', author: { role: 'assistant' }, content: { parts: ['当前分支：中文和代码都保留。'] } } },
} });
let mode = 'normal', listingSeen = false, held = false;
await context.route('https://chatgpt.com/**', async route => {
  const u = new URL(route.request().url());
  report.requests.push({ path: u.pathname, query: Object.fromEntries(u.searchParams), method: route.request().method() });
  if (u.pathname === '/api/auth/session') return route.fulfill({ json: { user: { id: 'synthetic-user' }, account: { id: 'synthetic-workspace' }, accessToken: 'DO-NOT-LOG-TEST-TOKEN' } });
  if (u.pathname === '/backend-api/conversations') {
    listingSeen = true;
    if (mode === 'offline') return route.fulfill({ status: 404, json: {} });
    return route.fulfill({ json: u.searchParams.get('is_archived') === 'true' ? { items: [{ id: 'archived' }], total: 1 } : u.searchParams.has('cursor') ? { items: [{ id: 'history2' }], total: null, cursor: null } : { items: [{ id: 'current' }, { id: 'history1' }], total: null, cursor: 'second-page' } });
  }
  if (u.pathname === '/backend-api/gizmos/snorlax/sidebar') return mode === 'offline' ? route.fulfill({ status: 404, json: {} }) : route.fulfill({ json: { items: [{ gizmo: { gizmo: { id: 'g-p-fixture' } } }], cursor: null } });
  if (u.pathname === '/backend-api/gizmos/g-p-fixture/conversations') return route.fulfill({ json: { items: [{ id: 'current' }, { id: 'project' }], cursor: null } });
  if (u.pathname.startsWith('/backend-api/conversation/')) {
    const id = u.pathname.split('/').at(-1);
    if (mode === 'cancel' && id === 'history1') { held = true; await new Promise(r => setTimeout(r, 500)); }
    const c = fixture(id);
    if (listingSeen && id === 'current') c.current_node = 'a1';
    return route.fulfill({ json: c }).catch(() => {});
  }
  return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="zh-CN"><head><title>扫描集成测试</title><style>body{font-family:Arial,sans-serif;margin:0;background:#f7faf9}header{height:64px;background:#fff;padding:0 28px;display:flex;align-items:center;border-bottom:1px solid #ddd}main{padding:32px;max-width:850px}article{background:white;border:1px solid #dde8e4;border-radius:18px;margin:20px 0;padding:26px}</style></head><body><header>ChatGPT · Synthetic test fixture</header><main><article data-message-author-role="user" data-message-id="q">请比较两个分支。</article><article data-message-author-role="assistant" data-message-id="a2">当前分支：中文和代码都保留。</article></main></body></html>' });
});
await context.addInitScript({ content: `if(location.hostname==='chatgpt.com'){${code}\n}` });
const page = await context.newPage(); page.on('pageerror', e => report.pageErrors.push(e.stack || e.message)); page.setDefaultTimeout(15_000);
const check = async (name, fn) => { const start = Date.now(); try { const detail = await fn(); report.checks.push({ name, status: 'passed', ms: Date.now() - start, detail }); console.log('PASS', name); } catch (e) { report.checks.push({ name, status: 'failed', ms: Date.now() - start, error: String(e) }); console.log('FAIL', name, String(e)); await page.screenshot({ path: path.join(out, 'failure-' + report.checks.length + '.png') }).catch(() => {}); } };
try {
  await page.goto('https://chatgpt.com/c/current');
  await page.waitForFunction(() => window.ccnRuntime?.current?.completeness === 'complete' && window.ccnRuntime.scope.startsWith('account:')).catch(async e=>{report.startup=await page.evaluate(()=>({identity:window.ccnRuntime?.identity,scope:window.ccnRuntime?.scope,status:window.ccnRuntime?.status,errors:window.ccnRuntime?.errors,completeness:window.ccnRuntime?.current?.completeness,diag:window.ccnRuntime?.diagnostics()}));throw e;});
  await check('manual scan button uses top-layer modal and makes no history-list request before Start', async () => {
    assert.equal(listingSeen, false);
    await page.getByRole('button', { name: '加载全部对话', exact: true }).click();
    assert.equal(listingSeen, false);
    assert.equal(await page.locator('#ccn-root dialog').evaluate(e => e.matches(':modal')), true);
    const bounds = await page.locator('#ccn-root .modal').boundingBox(); assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= 1441 && bounds.y + bounds.height <= 901);
    return bounds;
  });
  await check('full scan through UI persists cursor, archive and project mappings and preserves current branch/bookmark', async () => {
    await page.evaluate(async () => { await window.ccnRuntime.action('annotate', { nodeId: 'q', patch: { bookmark: true, note: '保留 v1.0.6 风格的本地批注' } }); await window.ccnRuntime.flush(); window.beforeScanPath = [...window.ccnRuntime.current.activePath]; window.beforeScanLocation = location.href; window.scanPositionWrites = []; const old = HTMLElement.prototype.scrollTo; HTMLElement.prototype.scrollTo = function(...args) { window.scanPositionWrites.push(args); return old.apply(this, args); }; });
    await page.getByRole('button', { name: '开始全局扫描', exact: true }).click();
    await page.waitForFunction(() => window.ccnRuntime.scanState?.running === false && window.ccnRuntime.scanState?.completed === 5);
    const state = await page.evaluate(async () => { const r = window.ccnRuntime; const rows = await r.store.listConversations(r.scope); const current = await r.store.loadConversation(r.scope, 'current'); return { rows: rows.map(x => x.id).sort(), path: r.current.activePath, before: window.beforeScanPath, bookmark: current.nodes.q.bookmark, note: current.nodes.q.note, hiddenBranch: !!current.nodes.a1, positionWrites: window.scanPositionWrites.length, url: location.href, beforeUrl: window.beforeScanLocation, status: r.scanState }; });
    assert.deepEqual(state.rows, ['archived', 'current', 'history1', 'history2', 'project']); assert.deepEqual(state.path, state.before); assert.equal(state.bookmark, true); assert.match(state.note, /保留/); assert.equal(state.hiddenBranch, true); assert.equal(state.positionWrites, 0); assert.equal(state.url, state.beforeUrl);
    assert.match(await page.locator('#ccn-root [data-scan-status]').innerText(), /扫描完成/); await page.screenshot({ path: path.join(out, 'global-scan-complete.png') });
    const backup=await page.evaluate(()=>window.ccnRuntime.store.exportBackup(window.ccnRuntime.scope));await writeFile(path.join(out,'global-scan-backup.json'),JSON.stringify(backup,null,2));return state;
  });
  await check('rerun keeps annotations and does not duplicate stored nodes', async () => {
    const before = await page.evaluate(async () => window.ccnRuntime.store.stats(window.ccnRuntime.scope));
    await page.getByRole('button', { name: '开始全局扫描', exact: true }).click();
    await page.waitForFunction(() => window.ccnRuntime.scanState?.running === false && window.ccnRuntime.scanState?.completed === 5);
    const after = await page.evaluate(async () => window.ccnRuntime.store.stats(window.ccnRuntime.scope));
    assert.equal(after.conversations, before.conversations); assert.equal(after.messages, before.messages); return { before, after };
  });
  await check('Cancel button stops a pending mapping and keeps completed caches', async () => {
    mode = 'cancel'; held = false;
    await page.getByRole('button', { name: '开始全局扫描', exact: true }).click();
    for (let i = 0; i < 100 && !held; i++) await page.waitForTimeout(20);
    assert.equal(held, true); await page.getByRole('dialog', { name: '加载全部对话 · 全局扫描', exact: true }).getByRole('button', { name: '取消扫描', exact: true }).click();
    await page.waitForFunction(() => window.ccnRuntime.scanState?.running === false);
    assert.match(await page.locator('#ccn-root [data-scan-status]').innerText(), /取消/);
    const rows = await page.evaluate(async () => window.ccnRuntime.store.listConversations(window.ccnRuntime.scope)); assert.equal(rows.length, 5);
    await page.waitForTimeout(550); mode = 'normal'; return { cachedConversations: rows.length };
  });
  await check('structured API unavailable reports bounded DOM fallback without overwriting complete branches', async () => {
    mode = 'offline'; await page.getByRole('button', { name: '开始全局扫描', exact: true }).click();
    await page.waitForFunction(() => window.ccnRuntime.scanState?.running === false && window.ccnRuntime.scanState?.warning?.includes('结构化接口暂不可用'));
    const state = await page.evaluate(async () => { const r = window.ccnRuntime; await r.flush(); const c = await r.store.loadConversation(r.scope, 'current'); return { current: r.current.completeness, cached: c.completeness, alt: !!c.nodes.a1, bookmark: c.nodes.q.bookmark, writes: window.scanPositionWrites.length, warning: r.scanState.warning }; });
    assert.equal(state.current, 'complete'); assert.equal(state.cached, 'complete'); assert.equal(state.alt, true); assert.equal(state.bookmark, true); assert.equal(state.writes, 0); return state;
  });
  await check('diagnostics/protocol never contain the synthetic auth token or raw account selector', async () => {
    const serialized = await page.evaluate(() => JSON.stringify({ diagnostics: window.ccnRuntime.diagnostics(), messages: window.ccnTestMessages }));
    assert.ok(!serialized.includes('DO-NOT-LOG-TEST-TOKEN')); assert.ok(!serialized.includes('synthetic-user')); assert.ok(!serialized.includes('synthetic-workspace')); return { clean: true };
  });
} finally {
  report.finishedAt = new Date().toISOString(); report.passed = report.checks.every(x => x.status === 'passed') && report.pageErrors.length === 0;
  await writeFile(path.join(out, 'results.json'), JSON.stringify(report, null, 2)); await context.close(); await browser.close();
}
console.log(JSON.stringify({ passed: report.passed, checks: report.checks.length, pageErrors: report.pageErrors })); if (!report.passed) process.exitCode = 1;
