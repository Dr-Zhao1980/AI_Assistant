import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConversationStore } from '../../packages/storage';
import { mergeConversation, parseConversation, parseConversationDelta } from '../../packages/core';

const stores: ConversationStore[] = [];
const now = () => Date.now();
function store(name = `test-${crypto.randomUUID()}`) { const s = new ConversationStore(name); stores.push(s); return s; }
function conversation(scope = 'account-a', ids = ['u', 'a'], request = now() + 1000) { return parseConversation({ id: 'c', title: '测试', current_node: ids.at(-1), mapping: Object.fromEntries(ids.map((id, i) => [id, { parent: i ? ids[i - 1] : null, message: { id: `m-${id}`, author: { role: i % 2 ? 'assistant' : 'user' }, content: { parts: [`内容 ${id}`] } } }])) }, { scope, source: 'network', observedAt: request, requestStartedAt: request })!; }
afterEach(() => { stores.forEach(s => s.close()); stores.length = 0; });

describe('transactional scoped IndexedDB', () => {
  it('persists and restores graph with no hidden content', async () => { const s = store(), c = conversation(); await s.saveDelta(c, Object.keys(c.nodes)); expect((await s.loadConversation(c.scope, c.id))?.activePath).toEqual(['u', 'a']); expect((await s.stats(c.scope)).messages).toBe(2); });
  it('strictly isolates same conversation ID in two account scopes', async () => { const s = store(); await s.saveDelta(conversation('a'), ['u', 'a']); const b = conversation('b'); b.nodes.a.content = 'B 内容'; await s.saveDelta(b, ['u', 'a']); expect((await s.loadConversation('a', 'c'))?.nodes.a.content).toBe('内容 a'); expect((await s.loadConversation('b', 'c'))?.nodes.a.content).toBe('B 内容'); expect(await s.listConversations('unknown')).toEqual([]); });
  it('writes only changed rows and keeps omitted ancestors in a sparse RPC delta', async () => { const s = store(), c = conversation(); await s.saveDelta(c, ['u', 'a']); c.nodes.a.note = '备注'; c.nodes.a.updatedAt = now() + 2000; const sparse = parseConversationDelta({ ...c, nodes: { a: c.nodes.a } }, { scope: c.scope, source: 'cache', requestStartedAt: c.lastRequestAt })!; await s.saveDelta(sparse, ['a']); const restored = await s.loadConversation(c.scope, c.id); expect(restored?.nodes.u).toBeDefined(); expect(restored?.activePath).toEqual(['u', 'a']); expect(restored?.nodes.a.note).toBe('备注'); });
  it('unions simultaneous tab branches, keeping the newest current head', async () => { const name = `concurrent-${crypto.randomUUID()}`, one = store(name), two = store(name); const request = now() + 1000; await one.saveDelta(conversation('a', ['u', 'a'], request), ['u', 'a']); await Promise.all([one.saveDelta(conversation('a', ['u', 'b'], request + 20), ['u', 'b']), two.saveDelta(conversation('a', ['u', 'c'], request + 10), ['u', 'c'])]); const final = await one.loadConversation('a', 'c'); expect(final?.nodes.u.children.sort()).toEqual(['a', 'b', 'c']); expect(final?.currentNodeId).toBe('b'); });
  it('retains complete path when an unrelated partial observation arrives', async () => { const s = store(), c = conversation('a', ['u', 'a', 'u2', 'a2']); await s.saveDelta(c, Object.keys(c.nodes)); const partial = { ...conversation('a', ['u'], c.lastRequestAt + 1), completeness: 'partial' as const }; await s.saveDelta(partial, ['u']); expect((await s.loadConversation('a', 'c'))?.activePath).toEqual(['u', 'a', 'u2', 'a2']); });
  it('stores deduplicated completed revisions', async () => { const s = store(), c = conversation(); await s.saveDelta(c, Object.keys(c.nodes)); const r = { nodeId: 'a', content: '旧版本', contentHash: 'hash', revision: 1, updatedAt: now() }; await s.saveDelta(c, ['a'], [r, r]); expect(await s.revisions(c.scope, c.id, 'a')).toHaveLength(1); });
  it('does not persist temporary chats by default', async () => { const s = store(), c = conversation(); c.temporary = true; await s.saveDelta(c, ['u', 'a']); expect(await s.listConversations(c.scope)).toEqual([]); });
  it('prevents an in-flight old save from resurrecting cleared data', async () => { const s = store(), c = conversation('a', ['u', 'a'], now() - 10); await s.saveDelta(c, ['u', 'a']); await s.clearScope('a'); await s.saveDelta(c, ['u', 'a']); expect(await s.listConversations('a')).toEqual([]); });
  it('deletes only the selected conversation/scope', async () => { const s = store(); await s.saveDelta(conversation('a'), ['u', 'a']); await s.saveDelta(conversation('b'), ['u', 'a']); await s.deleteConversation('a', 'c'); expect(await s.loadConversation('a', 'c')).toBeNull(); expect(await s.loadConversation('b', 'c')).not.toBeNull(); });
  it('round-trips a backup and ignores imported account namespaces', async () => { const s = store(), c = conversation(); c.nodes.u.bookmark = true; c.nodes.u.note = '重要'; await s.saveDelta(c, ['u', 'a']); const backup = await s.exportBackup(c.scope); expect(JSON.stringify(backup)).not.toContain(c.scope); const t = store(); await t.importBackup(backup, 'target-account'); expect((await t.loadConversation('target-account', 'c'))?.nodes.u.note).toBe('重要'); expect(await t.listConversations('import')).toEqual([]); });
  it('rejects corrupt mixed imports before saving any conversation', async () => { const s = store(); await expect(s.importBackup([conversation(), { random: true }], 'a')).rejects.toThrow(/Invalid/); expect(await s.listConversations('a')).toHaveLength(0); });
  it('migrates a version-1 database without dropping messages', async () => { const name = `migration-${crypto.randomUUID()}`; await new Promise<void>((resolve, reject) => { const request = indexedDB.open(name, 1); request.onupgradeneeded = () => { const settings = request.result.createObjectStore('settings', { keyPath: 'key' }); settings.put({ key: 'theme', value: 'dark' }); }; request.onsuccess = () => { request.result.close(); resolve(); }; request.onerror = () => reject(request.error); }); const s = store(name); expect(await s.getSetting('theme', 'light')).toBe('dark'); await s.saveDelta(conversation(), ['u', 'a']); expect((await s.listConversations('account-a')).length).toBe(1); });
  it('enforces expiry in the chosen account', async () => { const s = store(), c = conversation(); c.updatedAt = now() - 10 * 86_400_000; await s.saveDelta(c, ['u', 'a']); const result = await s.enforceLimits(c.scope, { maxStorageMB: 10, retentionDays: 1 }); expect(result.deleted).toBe(1); expect(result.remainingBytes).toBe(0); });
  it('protects the current conversation and reports an unresolved storage budget', async () => {
    const s = store(), c = conversation(); c.nodes.a.content = 'x'.repeat(1_100_000); await s.saveDelta(c, ['u', 'a']);
    const old = conversation(); old.id = 'old'; old.updatedAt = now() - 10 * 86_400_000; await s.saveDelta(old, ['u', 'a']);
    const result = await s.enforceLimits(c.scope, { maxStorageMB: 1, retentionDays: 1, protectedConversationId: c.id });
    expect(result.deletedIds).toEqual(['old']); expect(result.overBudget).toBe(true); expect(await s.loadConversation(c.scope, c.id)).not.toBeNull();
  });
  it('bounds content-free event records during normal writes without maintenance', async () => {
    const s = store(), c = conversation(); await s.saveDelta(c, ['u', 'a']);
    const db = await (s as any).dbPromise as IDBDatabase;
    await new Promise<void>((resolve, reject) => { const tx = db.transaction('event_log', 'readwrite'); for (let i = 0; i < 700; i++) tx.objectStore('event_log').add({ scope: c.scope, conversationId: c.id, operation: 'save', changed: 1, at: i }); tx.objectStore('event_log').add({ scope: 'other', operation: 'save', at: 1 }); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
    await s.saveDelta(c, []);
    const rows = await new Promise<any[]>((resolve, reject) => { const request = db.transaction('event_log').objectStore('event_log').getAll(); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    expect(rows.filter(r => r.scope === c.scope)).toHaveLength(500); expect(rows.filter(r => r.scope === 'other')).toHaveLength(1); expect(JSON.stringify(rows)).not.toContain('内容');
  });
  it('captures stored completed revisions for sparse extension RPC writes', async () => {
    const s = store(), c = conversation(); await s.saveDelta(c, ['u', 'a']); const next = structuredClone(c); next.nodes.a.content = 'new completed answer'; next.nodes.a.contentHash = 'new'; next.nodes.a.updatedAt += 10; next.lastRequestAt += 10;
    await s.saveDelta(next, ['a']); expect((await s.revisions(c.scope, c.id, 'a')).map(r => r.content)).toEqual(['内容 a']);
    const outline = structuredClone(next); outline.nodes.a.content = 'new'; outline.nodes.a.status = 'unavailable'; outline.nodes.a.updatedAt += 10; outline.lastRequestAt += 10; await s.saveDelta(outline, ['a']);
    expect(await s.revisions(c.scope, c.id, 'a')).toHaveLength(1); expect((await s.loadConversation(c.scope, c.id))?.nodes.a.content).toBe('new completed answer');
  });
  it('keeps newest local annotations across later network writes and stale tabs', async () => {
    const name = `notes-${crypto.randomUUID()}`, s = store(name), t = store(name), c = conversation(); await s.saveDelta(c, ['u', 'a']);
    const olderTab = structuredClone(c); c.nodes.a.note = '本地重要备注'; c.nodes.a.bookmark = true; c.nodes.a.annotationsUpdatedAt = now() + 2000; await s.saveDelta(c, ['a']);
    olderTab.lastRequestAt += 5000; olderTab.nodes.a.updatedAt += 5000; olderTab.nodes.a.content += ' 后续网络正文'; await t.saveDelta(olderTab, ['a']);
    let restored = await s.loadConversation(c.scope, c.id); expect(restored?.nodes.a.note).toBe('本地重要备注'); expect(restored?.nodes.a.bookmark).toBe(true); expect(restored?.nodes.a.content).toContain('后续网络正文');
    c.nodes.a.note = ''; c.nodes.a.bookmark = false; c.nodes.a.annotationsUpdatedAt = now() + 6000; await s.saveDelta(c, ['a']); restored = await s.loadConversation(c.scope, c.id); expect(restored?.nodes.a.note).toBe(''); expect(restored?.nodes.a.bookmark).toBe(false);
  });
  it('aborts all writes when a node put fails, and can recover on retry', async () => {
    const s = store(), c = conversation(); await s.ready(); const original = IDBObjectStore.prototype.put;
    const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function(this: IDBObjectStore, value: any, key?: IDBValidKey) { if (this.name === 'messages' && value.id === 'a') throw new DOMException('Injected quota failure', 'QuotaExceededError'); return key === undefined ? original.call(this, value) : original.call(this, value, key); });
    try { await expect(s.saveDelta(c, ['u', 'a'])).rejects.toThrow('quota'); } finally { spy.mockRestore(); }
    expect(await s.loadConversation(c.scope, c.id)).toBeNull(); expect((await s.stats(c.scope)).messages).toBe(0);
    await s.saveDelta(c, ['u', 'a']); expect((await s.stats(c.scope)).messages).toBe(2);
  });
});
