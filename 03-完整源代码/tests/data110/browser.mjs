import { build } from 'esbuild';
import { launchChromium } from '../e2e/browser-runtime.mjs';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const cwd = process.cwd();
const evidence = resolve(cwd, 'evidence/data110'); mkdirSync(evidence, { recursive: true });
const baseline = process.env.CCN_BASELINE_SOURCE || resolve(cwd, '../baseline-106/ChatGPT-Conversation-Navigator-v1.0.6/03-完整源代码');
const legacyAvailable = existsSync(resolve(baseline, 'packages/storage/index.ts'));
const entry = `import { ConversationStore } from './packages/storage/index';
import { parseConversation, contentHash } from './packages/core/index';
${legacyAvailable ? `import { ConversationStore as LegacyStore } from ${JSON.stringify(resolve(baseline, 'packages/storage/index.ts'))};` : 'const LegacyStore = null;'}
window.__CCN_DATA_TEST = { ConversationStore, LegacyStore, parseConversation, contentHash };`;
const bundle = await build({ stdin: { contents: entry, resolveDir: cwd, loader: 'ts' }, bundle: true, write: false, format: 'iife', platform: 'browser', target: 'es2022', charset: 'ascii' });
const browser = await launchChromium({ args: ['--enable-precise-memory-info'] });
const errors = []; const page = await browser.newPage(); page.on('pageerror', error => errors.push(error.message));
await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><meta charset="utf-8"></head><body>CCN isolated IndexedDB fixture</body></html>' }));
await page.goto('https://ccn-data110.test/'); await page.addScriptTag({ content: bundle.outputFiles[0].text });
try {
  const result = await page.evaluate(async () => {
    const { ConversationStore, LegacyStore, parseConversation, contentHash } = window.__CCN_DATA_TEST;
    const assertions = [], check = (name, value) => { if (!value) throw new Error(name); assertions.push({ name, passed: true }); };
    const time = () => performance.now(); const epoch = Date.now() + 10000;
    const fixture = (size, id = 'c') => {
      const mapping = {}; let parent = null;
      for (let i = 0; i < size; i++) { const key = `node-${String(i).padStart(6, '0')}`; mapping[key] = { parent, children: i + 1 < size ? [`node-${String(i + 1).padStart(6, '0')}`] : [], message: { id: `uuid-${key}`, author: { role: i % 2 ? 'assistant' : 'user' }, content: { content_type: 'text', parts: [`中文消息 ${i} — 公式 α + β = γ\n\n${'结构化回复 '.repeat(20)}`] }, create_time: epoch / 1000, update_time: epoch / 1000 } }; parent = key; }
      return parseConversation({ id, title: 'CCN 1.1.0 合成缓存样例', current_node: parent, mapping }, { scope: 'synthetic-account', source: 'network', observedAt: epoch, requestStartedAt: epoch });
    };
    const legacyName = `legacy-106-${Date.now()}`;
    if (LegacyStore) {
      const old = new LegacyStore(legacyName), c = fixture(30, 'legacy'); c.nodes['node-000000'].bookmark = true; c.nodes['node-000000'].note = '来自 v1.0.6 的原有收藏';
      await old.saveDelta(c, Object.keys(c.nodes)); await old.setSetting('ccn:theme', 'dark'); old.close();
      const upgraded = new ConversationStore(legacyName); const restored = await upgraded.loadConversation(c.scope, c.id);
      check('unmodified v1.0.6 database loads with all 30 messages', Object.keys(restored.nodes).length === 30);
      check('v1.0.6 bookmark, note and preference survive', restored.nodes['node-000000'].bookmark === true && restored.nodes['node-000000'].note === '来自 v1.0.6 的原有收藏' && await upgraded.getSetting('ccn:theme', 'light') === 'dark');
      check('database version remains 2', (await upgraded.dbPromise).version === 2);
      const maintenance = await upgraded.compact(c.scope); check('legacy nodes receive hashes without deleting content', maintenance.repairedRows === 30 && (await upgraded.loadConversation(c.scope, c.id)).nodes['node-000000'].bookmark);
      upgraded.close();
    }
    const store = new ConversationStore(`native-110-${Date.now()}`), c = fixture(10000); c.nodes['node-000002'].note = '跨会话保留的备注'; c.nodes['node-000002'].bookmark = true;
    const heapBefore = performance.memory?.usedJSHeapSize || null;
    let start = time(); await store.saveDelta(c, Object.keys(c.nodes)); const initialWriteMs = time() - start; const firstWrite = { ...store.lastWrite };
    start = time(); await store.saveDelta(c, Object.keys(c.nodes)); const identicalScanMs = time() - start; const repeatWrite = { ...store.lastWrite };
    check('identical 10,000-node scan performs zero message puts', repeatWrite.written === 0 && repeatWrite.unchanged === 10000 && repeatWrite.bytesSerialized === 0);
    const originalGetAll = IDBObjectStore.prototype.getAll; let maxMessageBatch = 0, unboundedMessageReads = 0;
    IDBObjectStore.prototype.getAll = function(query, count) { if (this.name === 'messages') { maxMessageBatch = Math.max(maxMessageBatch, count || 0); if (!count) unboundedMessageReads++; } return originalGetAll.call(this, query, count); };
    start = time(); const loaded = await store.loadConversation(c.scope, c.id); const readMs = time() - start; IDBObjectStore.prototype.getAll = originalGetAll;
    check('bounded native IndexedDB batches restore every message', Object.keys(loaded.nodes).length === 10000 && loaded.activePath.length === 10000 && maxMessageBatch === 512 && unboundedMessageReads === 0);
    c.nodes['node-000055'].content += '\n一条增量修订'; c.nodes['node-000055'].updatedAt++; c.nodes['node-000055'].contentHash = contentHash(c.nodes['node-000055'].content); c.lastRequestAt++;
    start = time(); await store.saveDelta(c, Object.keys(c.nodes)); const oneChangeMs = time() - start; const changedWrite = { ...store.lastWrite };
    check('one changed message causes one put and one revision', changedWrite.written === 1 && (await store.revisions(c.scope, c.id, 'node-000055')).length === 1);
    const heapAfter = performance.memory?.usedJSHeapSize || null;
    const small = fixture(12, 'small'); small.nodes['node-000000'].reasoning = '公开摘要：解释符号与边界条件'; small.nodes['node-000000'].note = '中文备份 π ∑'; const sampleStore = new ConversationStore(`sample-110-${Date.now()}`); await sampleStore.saveDelta(small, Object.keys(small.nodes));
    const compressed = await sampleStore.exportCompressedBackup(small.scope); const recovered = new ConversationStore(`restore-110-${Date.now()}`); await recovered.importBackup(compressed, 'restore-account'); const restored = await recovered.loadConversation('restore-account', 'small');
    check('native gzip backup restores Chinese notes and public recap', restored.nodes['node-000000'].note === '中文备份 π ∑' && restored.nodes['node-000000'].reasoning.includes('公开摘要'));
    const stats = await store.stats(c.scope); check('native cache totals include revision bytes', stats.messages === 10000 && stats.revisions === 1 && stats.revisionBytes > 0);
    const hidden = fixture(4, 'hidden-tail'); hidden.nodes['node-000003'].role = 'structural'; hidden.nodes['node-000003'].hidden = true; hidden.nodes['node-000003'].content = '';
    const hiddenStore = new ConversationStore(`hidden-tail-110-${Date.now()}`); await hiddenStore.saveDelta(hidden,Object.keys(hidden.nodes));
    check('visible terminal with a hidden tail counts as one branch', (await hiddenStore.stats(hidden.scope)).branches === 1);
    hidden.nodes['hidden-new'] = { ...hidden.nodes['node-000001'], id:'hidden-new',messageId:'hidden-new',parentId:'node-000003',children:[],content:'新的可见分支',updatedAt:epoch+2 };hidden.lastRequestAt++;
    await hiddenStore.saveDelta(hidden,['hidden-new']);check('sparse descendant updates visible leaf index across hidden nodes', (await hiddenStore.stats(hidden.scope)).branches === 1 && (await hiddenStore.loadConversation(hidden.scope,hidden.id)).nodes['node-000003'].children.includes('hidden-new'));
    await hiddenStore.compact(hidden.scope);check('compaction preserves hidden-tail branch statistics', (await hiddenStore.stats(hidden.scope)).branches === 1);hiddenStore.close();
    const backup = await sampleStore.exportBackup(small.scope); check('backup omits account scope', !JSON.stringify(backup).includes('synthetic-account'));
    store.close(); sampleStore.close(); recovered.close();
    return { assertions, baseline106CodeAvailable: !!LegacyStore, timings: { initialWriteMs, identicalScanMs, readMs, oneChangeMs }, writes: { firstWrite, repeatWrite, changedWrite }, readBounds: { maxMessageBatch, unboundedMessageReads }, memory: { heapBefore, heapAfter, caveat: 'Process JS heap snapshots include fixtures and test harness; this is not an isolated allocation profile.' }, stats, compressed, backup };
  });
  writeFileSync(resolve(evidence, 'CCN-110-cache-sample.compressed.json'), JSON.stringify(result.compressed, null, 2));
  writeFileSync(resolve(evidence, 'CCN-110-cache-sample.json'), JSON.stringify(result.backup, null, 2));
  delete result.compressed; delete result.backup;
  const report = { generatedAt: new Date().toISOString(), browser: browser.version(), environment: 'isolated synthetic origin, native Chromium IndexedDB', ...result, pageErrors: errors };
  if (errors.length) throw new Error(errors.join('\n'));
  writeFileSync(resolve(evidence, 'native-indexeddb-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally { await browser.close(); }
