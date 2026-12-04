import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConversationStore } from '../../packages/storage';
import { contentHash, parseConversation } from '../../packages/core';
import { gunzipSync, strFromU8 } from 'fflate';
import type { Conversation } from '../../packages/core/types';

const stores: ConversationStore[] = [];
function store(name = `data110-${crypto.randomUUID()}`) { const result = new ConversationStore(name); stores.push(result); return result; }
const epoch = 1_800_000_000_000;
function conversation(count = 6, scope = 'account-a'): Conversation {
  const mapping: any = {}; let parent: string | null = null;
  for (let i = 0; i < count; i++) { const id = `n${String(i).padStart(5, '0')}`; mapping[id] = { parent, children: i + 1 < count ? [`n${String(i + 1).padStart(5, '0')}`] : [], message: { id: `m-${id}`, author: { role: i % 2 ? 'assistant' : 'user' }, content: { content_type: 'text', parts: [`中文消息 ${i}\n\n${'结构化内容 '.repeat(10)}`] }, create_time: epoch / 1000, update_time: epoch / 1000 } }; parent = id; }
  return parseConversation({ id: 'c', title: '中文缓存迁移样例', current_node: parent, mapping }, { scope, source: 'network', observedAt: epoch, requestStartedAt: epoch })!;
}
async function rawDb(s: ConversationStore): Promise<IDBDatabase> { return (s as any).dbPromise; }
async function transaction(db: IDBDatabase, stores: string[], body: (tx: IDBTransaction) => void) { await new Promise<void>((resolve, reject) => { const tx = db.transaction(stores, 'readwrite'); body(tx); tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error); tx.onerror = () => reject(tx.error); }); }
afterEach(() => { for (const s of stores) s.close(); stores.length = 0; vi.restoreAllMocks(); });

describe('v1.1.0 incremental cache and v1.0.6 compatibility', () => {
  it('retains the exact version-2 schema and loads rows written without v1.1.0 hashes', async () => {
    const s = store(); await s.ready(); const c = conversation(), db = await rawDb(s);
    c.nodes.n00000.bookmark = true; c.nodes.n00000.note = '旧版重要收藏';
    const { nodes, ...meta } = c;
    await transaction(db, ['messages', 'conversations'], tx => {
      const rows = Object.values(nodes).map(node => ({ scope: c.scope, conversationId: c.id, id: node.id, node, bytes: new TextEncoder().encode(JSON.stringify(node)).length }));
      for (const row of rows) tx.objectStore('messages').put(row);
      tx.objectStore('conversations').put({ ...meta, nodeCount: rows.length, branchCount: 1, bytes: rows.reduce((a, n) => a + n.bytes, 0) });
    });
    expect(db.version).toBe(2); expect([...db.objectStoreNames]).toEqual(['conversations', 'event_log', 'message_revisions', 'messages', 'settings', 'tombstones']);
    const loaded = await s.loadConversation(c.scope, c.id); expect(loaded?.nodes.n00000.note).toBe('旧版重要收藏'); expect(loaded?.nodes.n00000.bookmark).toBe(true); expect(loaded?.activePath).toEqual(c.activePath);
    const compacted = await s.compact(c.scope); expect(compacted.repairedRows).toBe(6); expect((await s.loadConversation(c.scope, c.id))?.nodes.n00000.note).toBe('旧版重要收藏');
  });
  it('writes zero message rows and serializes zero node bytes on an identical full scan', async () => {
    const s = store(), c = conversation(100); await s.saveDelta(c, Object.keys(c.nodes));
    const original = IDBObjectStore.prototype.put, writes: string[] = [];
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function(this: IDBObjectStore, value: any, key?: IDBValidKey) { if (this.name === 'messages') writes.push(value.id); return key === undefined ? original.call(this, value) : original.call(this, value, key); });
    await s.saveDelta(structuredClone(c), Object.keys(c.nodes)); expect(writes).toEqual([]); expect(s.lastWrite).toEqual({ requested: 100, written: 0, unchanged: 100, bytesSerialized: 0 });
  });
  it('writes only the changed node and preserves all unchanged branches and bookmarks', async () => {
    const s = store(), c = conversation(100); c.nodes.n00002.bookmark = true; c.nodes.n00002.note = 'keep'; await s.saveDelta(c, Object.keys(c.nodes));
    c.nodes.n00055.content += '\n新增内容'; c.nodes.n00055.contentHash = contentHash(c.nodes.n00055.content); c.nodes.n00055.updatedAt++; c.lastRequestAt++;
    await s.saveDelta(c, Object.keys(c.nodes)); expect(s.lastWrite.written).toBe(1); expect(s.lastWrite.unchanged).toBe(99);
    const loaded = await s.loadConversation(c.scope, c.id); expect(Object.keys(loaded!.nodes)).toHaveLength(100); expect(loaded!.nodes.n00002.bookmark).toBe(true); expect(loaded!.nodes.n00055.content).toContain('新增内容'); expect(await s.revisions(c.scope, c.id, 'n00055')).toHaveLength(1);
  });
  it('does not confuse an equal or forged content hash with equal content', async () => {
    const s = store(), c = conversation(); await s.saveDelta(c, Object.keys(c.nodes)); const oldHash = c.nodes.n00001.contentHash;
    c.nodes.n00001.content = '相同哈希也必须保存的新正文'; c.nodes.n00001.contentHash = oldHash; c.nodes.n00001.updatedAt++; c.lastRequestAt++;
    await s.saveDelta(c, ['n00001']); expect(s.lastWrite.written).toBe(1); const loaded = await s.loadConversation(c.scope, c.id); expect(loaded!.nodes.n00001.content).toBe('相同哈希也必须保存的新正文'); expect(loaded!.nodes.n00001.contentHash).toBe(contentHash(loaded!.nodes.n00001.content));
  });
  it('protects authoritative topology from sparse DOM writes', async () => {
    const s = store(), c = conversation(); await s.saveDelta(c, Object.keys(c.nodes));
    const sparse = { ...c, source: 'dom' as const, completeness: 'partial' as const, lastRequestAt: epoch + 1, nodes: { n00001: { ...c.nodes.n00001, source: 'dom' as const, confidence: 'observed' as const, parentId: 'n00004', children: ['n00000'], content: '短' } } };
    await s.saveDelta(sparse, ['n00001']); const loaded = await s.loadConversation(c.scope, c.id); expect(loaded!.nodes.n00001.parentId).toBe('n00000'); expect(loaded!.activePath).toEqual(c.activePath); expect(loaded!.nodes.n00001.content).toBe(c.nodes.n00001.content);
  });
  it('keeps newer cross-tab bookmarks and notes during full rescans', async () => {
    const name = `multi-${crypto.randomUUID()}`, s = store(name), other = store(name), c = conversation(); await s.saveDelta(c, Object.keys(c.nodes));
    const stale = structuredClone(c); c.nodes.n00000.bookmark = true; c.nodes.n00000.note = '新备注'; c.nodes.n00000.annotationsUpdatedAt = epoch + 10; await s.saveDelta(c, ['n00000']);
    stale.lastRequestAt += 100; await other.saveDelta(stale, Object.keys(stale.nodes)); const loaded = await s.loadConversation(c.scope, c.id); expect(loaded!.nodes.n00000.note).toBe('新备注'); expect(loaded!.nodes.n00000.bookmark).toBe(true);
  });
  it('reports per-conversation bytes, scoped revision bytes and portable compressed backups', async () => {
    const s = store(), c = conversation(100); c.nodes.n00000.note = '中文注释 公式 π ∑'; await s.saveDelta(c, Object.keys(c.nodes));
    c.nodes.n00001.content += 'changed'; c.nodes.n00001.updatedAt++; c.lastRequestAt++; await s.saveDelta(c, ['n00001']);
    const b = conversation(2, 'account-b'); await s.saveDelta(b, Object.keys(b.nodes));
    const stats = await s.stats(c.scope); expect(stats.revisions).toBe(1); expect(stats.revisionBytes).toBeGreaterThan(0); expect((await s.listConversations(c.scope))[0].bytes).toBeGreaterThan(0);
    const envelope = await s.exportCompressedBackup(c.scope); expect(envelope.bytes).toBeLessThan(envelope.originalBytes);
    const decoded = strFromU8(gunzipSync(Uint8Array.from(atob(envelope.data), c => c.charCodeAt(0)))); expect(decoded).not.toContain('account-a'); expect(decoded).not.toContain('account-b'); expect(decoded).toContain('中文注释 公式 π ∑');
    const restored = store(); await restored.importBackup(envelope, 'chosen'); expect((await restored.loadConversation('chosen', 'c'))?.nodes.n00000.note).toBe('中文注释 公式 π ∑'); expect((await restored.stats('chosen')).revisions).toBe(1);
  });
  it('rejects invalid compressed lengths before allocating a decompression buffer', async () => {
    const s = store(); await expect(s.importBackup({ format: 'ccn-backup-gzip', version: 1, encoding: 'base64', originalBytes: 999_999_999, data: 'AAAA' }, 'a')).rejects.toThrow(/oversized/);
    const c = conversation(); await s.saveDelta(c, Object.keys(c.nodes)); const compressed = await s.exportCompressedBackup(c.scope);
    await expect(s.importBackup({ ...compressed, originalBytes: compressed.originalBytes + 1 }, 'b')).rejects.toThrow(/mismatch/); expect(await s.listConversations('b')).toEqual([]);
  });
  it('detects corrupted persisted content and leaves it untouched during maintenance', async () => {
    const s = store(), c = conversation(); await s.saveDelta(c, Object.keys(c.nodes)); const db = await rawDb(s);
    await transaction(db, ['messages'], tx => { const store = tx.objectStore('messages'), request = store.get([c.scope, c.id, 'n00001']); request.onsuccess = () => store.put({ ...request.result, node: { ...request.result.node, content: 'corrupt persisted content' } }); });
    await expect(s.loadConversation(c.scope, c.id)).rejects.toThrow(/integrity/); await expect(s.compact(c.scope)).rejects.toThrow(/integrity/); expect((await s.stats(c.scope)).messages).toBe(6);
  });
  it('deletes only the chosen conversation and keeps another account intact', async () => {
    const s = store(), a = conversation(), b = conversation(2, 'account-b'); await s.saveDelta(a, Object.keys(a.nodes)); await s.saveDelta(b, Object.keys(b.nodes));
    await s.deleteConversation('account-a', 'c'); expect(await s.loadConversation('account-a', 'c')).toBeNull(); expect((await s.loadConversation('account-b', 'c'))?.activePath).toHaveLength(2);
  });
  it('counts a visible terminal followed by hidden structural records as one branch', async () => {
    const s = store(), c = conversation(4); c.nodes.n00002.role = 'structural'; c.nodes.n00002.hidden = true; c.nodes.n00003.role = 'structural'; c.nodes.n00003.hidden = true;
    await s.saveDelta(c, Object.keys(c.nodes)); expect((await s.stats(c.scope)).branches).toBe(1); expect((await s.listConversations(c.scope))[0].branchCount).toBe(1);
    await s.compact(c.scope); expect((await s.stats(c.scope)).branches).toBe(1);
  });
  it('updates visible leaves through hidden chains with sparse additions and role changes', async () => {
    const s = store(), c = conversation(3); c.nodes.n00002.role = 'structural'; c.nodes.n00002.hidden = true; c.nodes.n00002.content = ''; c.nodes.n00002.contentHash = contentHash('');
    await s.saveDelta(c, Object.keys(c.nodes)); expect((await s.stats(c.scope)).branches).toBe(1);
    for (const id of ['b', 'd']) {
      c.nodes[id] = { ...c.nodes.n00001, id, messageId: 'message-' + id, parentId: 'n00002', children: [], updatedAt: epoch + 10, content: id, contentHash: contentHash(id) };
      c.lastRequestAt++; await s.saveDelta(c, [id]);
    }
    expect((await s.stats(c.scope)).branches).toBe(2);
    c.nodes.d = { ...c.nodes.d, hidden: true, role: 'structural', content: '', updatedAt: epoch + 20 }; c.lastRequestAt++;
    await s.saveDelta(c, ['d']); expect((await s.stats(c.scope)).branches).toBe(1); expect((await s.loadConversation(c.scope, c.id))?.nodes.n00002.children.sort()).toEqual(['b', 'd']);
    c.nodes.b = { ...c.nodes.b, hidden: true, role: 'structural', content: '', updatedAt: epoch + 30 }; c.lastRequestAt++;
    await s.saveDelta(c, ['b']); expect((await s.stats(c.scope)).branches).toBe(1);
  });
  it('recalculates old v1.0.6 hidden-tail branch statistics lazily without a schema migration', async () => {
    const s = store(), c = conversation(3), db = await rawDb(s); c.nodes.n00002.role = 'structural'; c.nodes.n00002.hidden = true; c.nodes.n00002.content = ''; c.nodes.n00002.contentHash = contentHash('');
    const {nodes,...fields}=c;
    await transaction(db,['messages','conversations'],tx=>{let bytes=0;for(const node of Object.values(nodes)){const size=new TextEncoder().encode(JSON.stringify(node)).length;bytes+=size;tx.objectStore('messages').put({scope:c.scope,conversationId:c.id,id:node.id,node,bytes:size});}tx.objectStore('conversations').put({...fields,nodeCount:2,branchCount:0,bytes});});
    await s.saveDelta(c,[]);expect((await s.stats(c.scope)).branches).toBe(1);expect(s.lastWrite.written).toBe(0);expect(db.version).toBe(2);
  });
  it('streams 10,000 messages and skips all unchanged rows on the second scan', async () => {
    const s = store(), c = conversation(10_000); const start = performance.now(); await s.saveDelta(c, Object.keys(c.nodes)); const writtenAt = performance.now();
    await s.saveDelta(c, Object.keys(c.nodes)); const secondAt = performance.now(); expect(s.lastWrite.written).toBe(0); expect(s.lastWrite.bytesSerialized).toBe(0);
    const read = await s.loadConversation(c.scope, c.id); const end = performance.now(); expect(Object.keys(read!.nodes)).toHaveLength(10_000); expect(read!.activePath).toHaveLength(10_000);
    console.log(JSON.stringify({ benchmark: 'data110-10000', engine: 'fake-indexeddb', firstWriteMs: +(writtenAt - start).toFixed(1), identicalScanMs: +(secondAt - writtenAt).toFixed(1), readMs: +(end - secondAt).toFixed(1), unchanged: s.lastWrite.unchanged, serializedNodeBytesOnRepeat: s.lastWrite.bytesSerialized }));
  });
});
