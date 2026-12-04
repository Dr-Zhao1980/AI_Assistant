import { branchLeaves, contentHash, getPath, isVisible, parseConversation, repairGraph, shouldAcceptNode } from '../core';
import { encodeStoredNode, nodeFingerprint, sameNode } from './fingerprint';
import { Gzip, gunzipSync, strToU8, strFromU8 } from 'fflate';
import type { Conversation, ConversationSummary, MessageNode, Revision } from '../core/types';

const DB_VERSION = 2;
const STORES = ['conversations', 'messages', 'message_revisions', 'settings', 'tombstones', 'event_log'] as const;
type StoredMessage = { scope: string; conversationId: string; id: string; node: MessageNode; bytes: number; hash?: string };
type StoredConversation = Omit<Conversation, 'nodes'> & { nodeCount: number; branchCount: number; bytes: number; visibleLeafIds?: string[] };
type Topology = Pick<MessageNode, 'id'|'parentId'|'children'|'role'|'hidden'>;
const topology = (n: MessageNode): Topology => ({ id: n.id, parentId: n.parentId, children: [...n.children], role: n.role, hidden: n.hidden });
const topologyVisible = (n: Topology | null | undefined) => !!n && !n.hidden && n.role !== 'structural';
const sameTopology = (a: MessageNode, b: MessageNode) => a.parentId === b.parentId && a.role === b.role && a.hidden === b.hidden && a.children.length === b.children.length && a.children.every((id, i) => id === b.children[i]);
const req = <T>(request: IDBRequest<T>): Promise<T> => new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error || new Error('IndexedDB request failed')); });
const finished = (tx: IDBTransaction): Promise<void> => new Promise((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted')); tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed')); });
const sizeOf = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).byteLength;
async function visitConversationRows(store: IDBObjectStore, scope: string, id: string, visit: (row: StoredMessage) => void): Promise<void> {
  // IndexedDB sorts string message IDs below array keys. The upper sentinel
  // includes precisely this scope/conversation, regardless of UUID spelling.
  let lower: IDBValidKey = [scope, id], open = false;
  for (;;) {
    const rows: StoredMessage[] = await req<StoredMessage[]>(store.getAll(IDBKeyRange.bound(lower, [scope, id, []], open, false), 512));
    for (const row of rows) visit(row);
    if (rows.length < 512) return;
    lower = [scope, id, rows[rows.length - 1].id]; open = true;
  }
}
const copy = <T>(value: T): T => structuredClone(value);
const assertScope = (scope: string) => { if (!scope || typeof scope !== 'string' || scope.length > 512) throw new Error('Account/workspace scope is required'); };
const assertId = (id: string) => { if (!id || typeof id !== 'string' || id.length > 512) throw new Error('Conversation ID is required'); };
const summary = (c: StoredConversation): ConversationSummary => ({ id: c.id, scope: c.scope, title: c.title, updatedAt: c.updatedAt, nodeCount: c.nodeCount, branchCount: c.branchCount, completeness: c.completeness, bytes: c.bytes });

export interface CompactionResult { conversations: number; messages: number; repairedRows: number; bytesBefore: number; bytesAfter: number; }
export interface CompressedBackup { format: 'ccn-backup-gzip'; version: 1; encoding: 'base64'; data: string; bytes: number; originalBytes: number; }
export interface StorageWriteMetrics { requested: number; written: number; unchanged: number; bytesSerialized: number; }
export interface StorageStats { conversations: number; messages: number; branches: number; bytes: number; revisions: number; revisionBytes: number; }
export interface Backup { format: 'ccn-backup'; version: 1; exportedAt: string; conversations: Conversation[]; revisions: { conversationId: string; revision: Revision }[]; }
export interface StorageChange { scope: string; conversationId?: string; operation: 'save' | 'delete' | 'clear'; timestamp: number; }

export class ConversationStore {
  private dbPromise: Promise<IDBDatabase>;
  private channel?: BroadcastChannel;
  private listeners = new Set<(event: StorageChange) => void>();
  /** Numeric diagnostics only; no content, IDs or fingerprints are exposed here. */
  lastWrite: StorageWriteMetrics = { requested: 0, written: 0, unchanged: 0, bytesSerialized: 0 };
  constructor(readonly name = 'ccn-local-v1') {
    this.dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB is unavailable; persistence is disabled')); return; }
      const open = indexedDB.open(name, DB_VERSION);
      open.onupgradeneeded = () => {
        const db = open.result;
        const ensure = (name: string, options: IDBObjectStoreParameters): IDBObjectStore => db.objectStoreNames.contains(name) ? open.transaction!.objectStore(name) : db.createObjectStore(name, options);
        const conv = ensure('conversations', { keyPath: ['scope', 'id'] });
        if (!conv.indexNames.contains('byScope')) conv.createIndex('byScope', 'scope');
        if (!conv.indexNames.contains('byUpdatedAt')) conv.createIndex('byUpdatedAt', ['scope', 'updatedAt']);
        const messages = ensure('messages', { keyPath: ['scope', 'conversationId', 'id'] });
        if (!messages.indexNames.contains('byConversation')) messages.createIndex('byConversation', ['scope', 'conversationId']);
        if (!messages.indexNames.contains('byScope')) messages.createIndex('byScope', 'scope');
        const revisions = ensure('message_revisions', { keyPath: ['scope', 'conversationId', 'nodeId', 'contentHash'] });
        if (!revisions.indexNames.contains('byConversation')) revisions.createIndex('byConversation', ['scope', 'conversationId']);
        if (!revisions.indexNames.contains('byMessage')) revisions.createIndex('byMessage', ['scope', 'conversationId', 'nodeId']);
        if (!revisions.indexNames.contains('byScope')) revisions.createIndex('byScope', 'scope');
        ensure('settings', { keyPath: 'key' });
        const tombstones = ensure('tombstones', { keyPath: ['scope', 'id'] });
        if (!tombstones.indexNames.contains('byScope')) tombstones.createIndex('byScope', 'scope');
        const events = ensure('event_log', { keyPath: 'id', autoIncrement: true });
        if (!events.indexNames.contains('byScope')) events.createIndex('byScope', 'scope');
      };
      open.onsuccess = () => { open.result.onversionchange = () => open.result.close(); resolve(open.result); };
      open.onerror = () => reject(open.error || new Error('IndexedDB could not be opened'));
      open.onblocked = () => reject(new Error('Close other CCN tabs to finish database migration'));
    });
    // Ensure a rejected open is observed even if caller postpones ready().
    void this.dbPromise.catch(() => undefined);
    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(`${name}:changes`);
      this.channel.onmessage = e => { const v = e.data; if (v && typeof v.scope === 'string' && ['save', 'delete', 'clear'].includes(v.operation)) for (const listener of this.listeners) listener(v); };
    }
  }
  async ready(): Promise<void> { await this.dbPromise; }
  onChange(listener: (event: StorageChange) => void): () => void { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  private publish(event: StorageChange): void { this.channel?.postMessage(event); }
  async getSetting<T>(key: string, fallback: T): Promise<T> { const db = await this.dbPromise; const v = await req(db.transaction('settings').objectStore('settings').get(key)); return v && 'value' in v ? v.value as T : fallback; }
  async setSetting(key: string, value: unknown): Promise<void> { const db = await this.dbPromise; const tx = db.transaction('settings', 'readwrite'); const done = finished(tx); tx.objectStore('settings').put({ key, value }); await done; }
  async listConversations(scope: string): Promise<ConversationSummary[]> {
    assertScope(scope); const db = await this.dbPromise;
    const rows = await req<StoredConversation[]>(db.transaction('conversations').objectStore('conversations').index('byScope').getAll(IDBKeyRange.only(scope)));
    return rows.map(summary).sort((a, b) => b.updatedAt - a.updatedAt);
  }
  async loadConversation(scope: string, id: string): Promise<Conversation | null> {
    assertScope(scope); assertId(id); const db = await this.dbPromise; const tx = db.transaction(['conversations', 'messages']);
    const meta = await req<StoredConversation | undefined>(tx.objectStore('conversations').get([scope, id]));
    if (!meta) return null;
    const { nodeCount: _n, branchCount: _b, bytes: _bytes, visibleLeafIds: _leaves, ...fields } = meta;
    const nodes: Record<string, MessageNode> = Object.create(null);
    // Bounded 512-row batches avoid a complete StoredMessage[] allocation and
    // reduce one-cursor-event-per-message overhead on very long conversations.
    await visitConversationRows(tx.objectStore('messages'), scope, id, row => {
      if (row.hash && nodeFingerprint(row.node) !== row.hash) throw new Error('Cached message integrity check failed; export a backup before repairing this conversation');
      nodes[row.id] = row.node;
    });
    repairGraph(nodes);
    const conv: Conversation = { ...fields, nodes };
    // An explicitly observed DOM tail can have unknown parent links. Keep its validated order.
    const path = fields.activePath.filter(nodeId => isVisible(nodes[nodeId]));
    conv.activePath = path.length ? path : getPath(conv);
    return conv;
  }
  async saveDelta(conversation: Conversation, ids: string[], revisions: Revision[] = []): Promise<Conversation> {
    assertScope(conversation.scope); assertId(conversation.id);
    if (conversation.temporary) return conversation;
    const db = await this.dbPromise; const tx = db.transaction([...STORES], 'readwrite'); const done = finished(tx); void done.catch(() => undefined);
    const convStore = tx.objectStore('conversations'), messageStore = tx.objectStore('messages'), revisionStore = tx.objectStore('message_revisions');
    try {
      const [stored, deleted, cleared] = await Promise.all([
        req<StoredConversation | undefined>(convStore.get([conversation.scope, conversation.id])),
        req<any>(tx.objectStore('tombstones').get([conversation.scope, conversation.id])),
        req<any>(tx.objectStore('tombstones').get([conversation.scope, '*']))
      ]);
      const deletionAt = Math.max(deleted?.deletedAt || 0, cleared?.deletedAt || 0);
      if (deletionAt && conversation.lastRequestAt <= deletionAt) { await done; return conversation; }
      // A small terminal-ID index fixes hidden-tail counts without scanning the
      // whole graph after every body update. Old v1.0.6 records get one lazy read.
      const cachedTopology = new Map<string, Topology | null>();
      let oldLeafIds = stored?.visibleLeafIds;
      if (stored && !oldLeafIds) {
        const oldNodes: Record<string, MessageNode> = Object.create(null);
        await visitConversationRows(messageStore, conversation.scope, conversation.id, row => { const item = topology(row.node); cachedTopology.set(item.id, item); oldNodes[item.id] = item as MessageNode; });
        oldLeafIds = branchLeaves({ ...conversation, nodes: oldNodes });
      }
      const visibleLeaves = new Set(oldLeafIds || []);
      const topologyUpdates = new Map<string, Topology>();
      const affectedTopology = new Set<string>();
      const affectedParents = new Set<string>();
      const changed = [...new Set(stored ? ids : Object.keys(conversation.nodes))].filter(id => conversation.nodes[id]);
      let nodeCount = stored?.nodeCount || 0, branchCount = stored?.branchCount || 0, bytes = stored?.bytes || 0;
      const metrics: StorageWriteMetrics = { requested: changed.length, written: 0, unchanged: 0, bytesSerialized: 0 };
      const stale = !!stored && conversation.lastRequestAt < stored.lastRequestAt;
      for (let offset = 0; offset < changed.length; offset += 256) {
       const batch = changed.slice(offset, offset + 256);
       const oldRows = await Promise.all(batch.map(id => req<StoredMessage | undefined>(messageStore.get([conversation.scope, conversation.id, id]))));
       for (let i = 0; i < batch.length; i++) {
        const incoming = conversation.nodes[batch[i]], old = oldRows[i];
        let node = incoming;
        if (old) {
          const children = [...new Set([...old.node.children, ...node.children])];
          const accept = !stale && shouldAcceptNode(old.node, node);
          const annotated = (node.annotationsUpdatedAt || 0) >= (old.node.annotationsUpdatedAt || 0) ? node : old.node;
          const annotations = { bookmark: annotated.bookmark, pinned: annotated.pinned, note: annotated.note, label: annotated.label, tags: annotated.tags, annotationsUpdatedAt: annotated.annotationsUpdatedAt };
          const turnId = (!stale && incoming.role === old.node.role && incoming.messageId === old.node.messageId && incoming.turnId && (accept || !old.node.turnId)) ? incoming.turnId : old.node.turnId;
          const protectTopology = incoming.source === 'dom' && old.node.confidence === 'authoritative';
          if (!accept) node = { ...old.node, ...annotations, children: protectTopology ? old.node.children : children, turnId };
          else {
            node = { ...node, ...annotations, children: protectTopology ? old.node.children : children, parentId: protectTopology ? old.node.parentId : node.parentId, relation: protectTopology ? old.node.relation : node.relation, turnId };
          }
          if (node.parentId === old.node.parentId && old.node.missingParent === false) node = { ...node, missingParent: false };
          if (accept && old.node.content !== node.content && old.node.status === 'complete' && node.status !== 'unavailable' && isVisible(old.node)) {
            const revision: Revision = { nodeId: old.node.id, content: old.node.content, contentHash: old.node.contentHash, revision: old.node.revision, updatedAt: old.node.updatedAt };
            revisionStore.put({ scope: conversation.scope, conversationId: conversation.id, ...revision, bytes: sizeOf(revision) });
            node.revision = Math.max(node.revision, old.node.revision + 1);
          }
        }
        if (node.hidden || node.role === 'structural') node = { ...node, content: '', attachments: [], reasoning: undefined };
        if (!old || !sameTopology(old.node, node)) {
          topologyUpdates.set(node.id, topology(node)); affectedTopology.add(node.id);
          if (old?.node.parentId) affectedParents.add(old.node.parentId);
          if (node.parentId) affectedParents.add(node.parentId);
        }
        // Compare the content as well as metadata; a hash collision can never hide
        // a real change. Unchanged rows do not clone, serialize or write again.
        if (old && sameNode(old.node, node)) { metrics.unchanged++; continue; }
        node = { ...node, contentHash: contentHash(node.content) };
        const encoded = encodeStoredNode(node);
        const row: StoredMessage = { scope: conversation.scope, conversationId: conversation.id, id: node.id, node, ...encoded };
        metrics.written++; metrics.bytesSerialized += encoded.bytes;
        bytes += row.bytes - (old?.bytes || 0); nodeCount += old ? 0 : isVisible(node) ? 1 : 0;
        if (old && isVisible(node) !== isVisible(old.node)) nodeCount += isVisible(node) ? 1 : -1;
        messageStore.put(row);
       }
      }
      for (const revision of revisions) if (conversation.nodes[revision.nodeId] && isVisible(conversation.nodes[revision.nodeId])) {
        revisionStore.put({ scope: conversation.scope, conversationId: conversation.id, ...copy(revision), bytes: sizeOf(revision) });
      }
      if (topologyUpdates.size) {
        const children = new Map<string, Set<string>>();
        for (const item of topologyUpdates.values()) if (item.parentId) { if (!children.has(item.parentId)) children.set(item.parentId, new Set()); children.get(item.parentId)!.add(item.id); }
        const readTopology = async (id: string): Promise<Topology | null> => {
          const updated = topologyUpdates.get(id); if (updated) return updated;
          if (cachedTopology.has(id)) return cachedTopology.get(id)!;
          const row = await req<StoredMessage | undefined>(messageStore.get([conversation.scope, conversation.id, id]));
          const item = row ? topology(row.node) : null; cachedTopology.set(id, item); return item;
        };
        // Sparse callers can supply just a new child. Keep its parent's stored
        // children list consistent as well, so later maintenance/deltas have a
        // complete local topology without requiring an additional table/index.
        for (const parentId of affectedParents) {
          const known = topologyUpdates.get(parentId);
          if (known) {
            const expected = [...new Set([...known.children.filter(child => !topologyUpdates.has(child) || topologyUpdates.get(child)!.parentId === parentId), ...(children.get(parentId) || [])])];
            if (expected.length === known.children.length && expected.every((id, index) => id === known.children[index])) continue;
          }
          const oldParent = await req<StoredMessage | undefined>(messageStore.get([conversation.scope, conversation.id, parentId]));
          if (!oldParent) continue;
          const nextChildren = [...new Set([...oldParent.node.children.filter(child => !topologyUpdates.has(child) || topologyUpdates.get(child)!.parentId === parentId), ...(children.get(parentId) || [])])];
          if (nextChildren.length === oldParent.node.children.length && nextChildren.every((id, index) => id === oldParent.node.children[index])) continue;
          const node = { ...oldParent.node, children: nextChildren }, encoded = encodeStoredNode(node);
          messageStore.put({ ...oldParent, node, ...encoded });
          metrics.written++; metrics.bytesSerialized += encoded.bytes; bytes += encoded.bytes - oldParent.bytes;
          topologyUpdates.set(parentId, topology(node)); affectedTopology.add(parentId);
        }
        for (const start of affectedParents) {
          const seen = new Set<string>(); let at: string | null = start;
          while (at && !seen.has(at)) { seen.add(at); const item = await readTopology(at); if (!item) break; if (topologyVisible(item)) { affectedTopology.add(at); break; } at = item.parentId; }
        }
        for (const id of affectedTopology) {
          const node = await readTopology(id); if (!topologyVisible(node)) { visibleLeaves.delete(id); continue; }
          const stack = [...new Set([...node!.children, ...(children.get(id) || [])])].map(child => ({ id: child, parent: id }));
          const seen = new Set<string>([id]); let descendant = false;
          while (stack.length) {
            const next = stack.pop()!; if (seen.has(next.id)) continue; seen.add(next.id);
            const child = await readTopology(next.id); if (!child || child.parentId !== next.parent) continue;
            if (topologyVisible(child)) { descendant = true; break; }
            for (const below of new Set([...child.children, ...(children.get(child.id) || [])])) stack.push({ id: below, parent: child.id });
          }
          if (descendant) visibleLeaves.delete(id); else visibleLeaves.add(id);
        }
      }
      branchCount = visibleLeaves.size;
      const { nodes: _nodes, ...fields } = conversation;
      const metadata: StoredConversation = { ...(stale && stored ? stored : copy(fields)), scope: conversation.scope, id: conversation.id,
        nodeCount: Math.max(0, nodeCount), branchCount: Math.max(0, branchCount), visibleLeafIds: [...visibleLeaves], bytes: Math.max(0, bytes),
        updatedAt: Math.max(stored?.updatedAt || 0, conversation.updatedAt), lastRequestAt: Math.max(stored?.lastRequestAt || 0, conversation.lastRequestAt),
        completeness: stored?.completeness === 'complete' || conversation.completeness === 'complete' ? 'complete' : 'partial' };
      if (stored?.completeness === 'complete' && conversation.completeness === 'partial' && !conversation.activePath.includes(stored.currentNodeId || '')) {
        metadata.currentNodeId = stored.currentNodeId; metadata.activePath = stored.activePath;
      }
      convStore.put(metadata);
      if (metrics.written || !stored || revisions.length) tx.objectStore('event_log').add({ scope: conversation.scope, conversationId: conversation.id, operation: 'save', changed: metrics.written, skipped: metrics.unchanged, at: Date.now() });
      const eventKeys = await req(tx.objectStore('event_log').index('byScope').getAllKeys(IDBKeyRange.only(conversation.scope)));
      for (const key of eventKeys.slice(0, Math.max(0, eventKeys.length - 500))) tx.objectStore('event_log').delete(key);
      await done;
      this.lastWrite = metrics;
      this.publish({ scope: conversation.scope, conversationId: conversation.id, operation: 'save', timestamp: Date.now() });
      return conversation;
    } catch (error) { try { tx.abort(); } catch { /* already completed */ } await done.catch(() => undefined); throw error; }
  }
  private async deleteRows(store: IDBObjectStore, index: string, key: IDBValidKey): Promise<void> {
    const keys = await req(store.index(index).getAllKeys(IDBKeyRange.only(key))); for (const primaryKey of keys) store.delete(primaryKey);
  }
  async deleteConversation(scope: string, id: string): Promise<void> {
    assertScope(scope); assertId(id); const db = await this.dbPromise; const tx = db.transaction([...STORES], 'readwrite'); const done = finished(tx); void done.catch(() => undefined);
    tx.objectStore('conversations').delete([scope, id]); tx.objectStore('tombstones').put({ scope, id, deletedAt: Date.now() });
    await Promise.all(['messages', 'message_revisions'].map(name => this.deleteRows(tx.objectStore(name), 'byConversation', [scope, id])));
    await done; this.publish({ scope, conversationId: id, operation: 'delete', timestamp: Date.now() });
  }
  async clearScope(scope: string): Promise<void> {
    assertScope(scope); const db = await this.dbPromise; const tx = db.transaction([...STORES], 'readwrite'); const done = finished(tx); void done.catch(() => undefined);
    tx.objectStore('tombstones').put({ scope, id: '*', deletedAt: Date.now() });
    await Promise.all(['conversations', 'messages', 'message_revisions', 'event_log'].map(name => this.deleteRows(tx.objectStore(name), 'byScope', scope)));
    await done; this.publish({ scope, operation: 'clear', timestamp: Date.now() });
  }
  async revisions(scope: string, conversationId: string, nodeId: string): Promise<Revision[]> {
    assertScope(scope); const db = await this.dbPromise;
    const rows = await req<any[]>(db.transaction('message_revisions').objectStore('message_revisions').index('byMessage').getAll(IDBKeyRange.only([scope, conversationId, nodeId])));
    return rows.map(({ nodeId, content, contentHash, revision, updatedAt }) => ({ nodeId, content, contentHash, revision, updatedAt })).sort((a, b) => b.updatedAt - a.updatedAt);
  }
  async stats(scope: string): Promise<StorageStats> {
    assertScope(scope); const db = await this.dbPromise; const tx = db.transaction(['conversations', 'message_revisions']);
    const totals: StorageStats = { conversations: 0, messages: 0, branches: 0, bytes: 0, revisions: 0, revisionBytes: 0 };
    const aggregate = (name: string, visit: (value: any) => void) => new Promise<void>((resolve, reject) => {
      const request = tx.objectStore(name).index('byScope').openCursor(IDBKeyRange.only(scope));
      request.onerror = () => reject(request.error);
      request.onsuccess = () => { const cursor = request.result; if (!cursor) { resolve(); return; } visit(cursor.value); cursor.continue(); };
    });
    await Promise.all([
      aggregate('conversations', (c: StoredConversation) => { totals.conversations++; totals.messages += c.nodeCount; totals.branches += c.branchCount; totals.bytes += c.bytes; }),
      aggregate('message_revisions', r => { totals.revisions++; const bytes = r.bytes || sizeOf(r); totals.bytes += bytes; totals.revisionBytes += bytes; })
    ]);
    return totals;
  }
  async exportBackup(scope: string): Promise<Backup> {
    assertScope(scope); const summaries = await this.listConversations(scope); const conversations: Conversation[] = []; const revisions: Backup['revisions'] = [];
    for (const item of summaries) {
      const c = await this.loadConversation(scope, item.id); if (!c) continue;
      // Reparse minimizes fields and strips hidden content, never leaking browser identity.
      const sanitized = parseConversation(c, { scope: 'import', source: 'import' }); if (!sanitized) continue;
      conversations.push(sanitized);
      const db = await this.dbPromise;
      const rows = await req<any[]>(db.transaction('message_revisions').objectStore('message_revisions').index('byConversation').getAll(IDBKeyRange.only([scope, c.id])));
      for (const r of rows) if (isVisible(c.nodes[r.nodeId])) revisions.push({ conversationId: c.id, revision: { nodeId: r.nodeId, content: r.content, contentHash: r.contentHash, revision: r.revision, updatedAt: r.updatedAt } });
    }
    return { format: 'ccn-backup', version: 1, exportedAt: new Date().toISOString(), conversations, revisions };
  }
  async importBackup(data: unknown, scope: string): Promise<{ conversations: number; messages: number }> {
    assertScope(scope);
    if (!data || typeof data !== 'object') throw new Error('Invalid backup: expected a JSON object or array');
    let root = data as any;
    if (root.format === 'ccn-backup-gzip') {
      if (root.version !== 1 || root.encoding !== 'base64' || typeof root.data !== 'string' || root.data.length > 256_000_000 || !Number.isSafeInteger(root.originalBytes) || root.originalBytes < 0 || root.originalBytes > 256_000_000) throw new Error('Invalid or oversized compressed backup');
      const binary = atob(root.data); const packed = Uint8Array.from(binary, c => c.charCodeAt(0));
      if (packed.length < 18) throw new Error('Invalid gzip backup');
      const declaredSize = new DataView(packed.buffer, packed.byteOffset, packed.byteLength).getUint32(packed.length - 4, true);
      if (declaredSize !== root.originalBytes || declaredSize > 256_000_000) throw new Error('Compressed backup length mismatch');
      const unpacked = gunzipSync(packed, { out: new Uint8Array(declaredSize) });
      if (unpacked.length !== root.originalBytes) throw new Error('Compressed backup length mismatch');
      root = JSON.parse(strFromU8(unpacked));
    }
    if (root.format === 'ccn-backup' && root.version !== 1) throw new Error('Unsupported backup version');
    const items: unknown[] = Array.isArray(root) ? root : Array.isArray(root.conversations) ? root.conversations : [root.conversation || root];
    if (items.length > 10_000) throw new Error('Import has too many conversations');
    // Validate all conversations before starting writes. Import never trusts namespace or arbitrary metadata.
    const parsed = items.map(v => parseConversation(v, { scope, source: 'import', observedAt: Date.now(), requestStartedAt: Date.now() }));
    if (parsed.some(v => !v)) throw new Error('Invalid conversation in import');
    let messages = 0;
    for (const conv of parsed as Conversation[]) { conv.temporary = false; const revs: Revision[] = [];
      if (root.format === 'ccn-backup' && Array.isArray(root.revisions)) for (const item of root.revisions) {
        const r = item?.revision; if (item?.conversationId === conv.id && r && typeof r.nodeId === 'string' && isVisible(conv.nodes[r.nodeId]) && typeof r.content === 'string' && typeof r.contentHash === 'string') revs.push({ nodeId: r.nodeId, content: r.content.slice(0, 8_000_000), contentHash: r.contentHash.slice(0, 128), revision: Number.isFinite(r.revision) ? Math.max(1, r.revision) : 1, updatedAt: Number.isFinite(r.updatedAt) ? r.updatedAt : Date.now() });
      }
      await this.saveDelta(conv, Object.keys(conv.nodes), revs); messages += Object.values(conv.nodes).filter(isVisible).length;
    }
    return { conversations: parsed.length, messages };
  }
  /** A portable, backwards-compatible v1 JSON backup in a standard gzip envelope. */
  async exportCompressedBackup(scope: string): Promise<CompressedBackup> {
    assertScope(scope);
    const chunks: Uint8Array[] = []; let bytes = 0, originalBytes = 0;
    const gzip = new Gzip({ level: 6, mtime: 0 }, (chunk) => { chunks.push(chunk); bytes += chunk.byteLength; });
    const push = (value: string, final = false) => {
      const data = strToU8(value); originalBytes += data.byteLength;
      if (originalBytes > 256_000_000) throw new Error('Backup exceeds the 256 MB restore limit; export individual conversations');
      gzip.push(data, final);
    };
    push(`{"format":"ccn-backup","version":1,"exportedAt":${JSON.stringify(new Date().toISOString())},"conversations":[`);
    let count = 0;
    for (const item of await this.listConversations(scope)) {
      const conversation = await this.loadConversation(scope, item.id); if (!conversation) continue;
      const sanitized = parseConversation(conversation, { scope: 'import', source: 'import' }); if (!sanitized) continue;
      push(`${count++ ? ',' : ''}${JSON.stringify(sanitized)}`);
    }
    push('],"revisions":[');
    // Stream revisions into gzip without retaining their bodies in a backup array.
    const db = await this.dbPromise; const tx = db.transaction(['messages', 'message_revisions']); let revisionCount = 0;
    await new Promise<void>((resolve, reject) => {
      const request = tx.objectStore('message_revisions').index('byScope').openCursor(IDBKeyRange.only(scope));
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const cursor = request.result; if (!cursor) { resolve(); return; }
        const revision = cursor.value;
        const nodeRequest = tx.objectStore('messages').get([scope, revision.conversationId, revision.nodeId]);
        nodeRequest.onerror = () => reject(nodeRequest.error);
        nodeRequest.onsuccess = () => {
          try {
            if (isVisible(nodeRequest.result?.node)) {
              const value = { conversationId: revision.conversationId, revision: { nodeId: revision.nodeId, content: revision.content, contentHash: revision.contentHash, revision: revision.revision, updatedAt: revision.updatedAt } };
              push(`${revisionCount++ ? ',' : ''}${JSON.stringify(value)}`);
            }
            cursor.continue();
          } catch (error) { reject(error); }
        };
      };
    });
    push(']}', true);
    const compressed = new Uint8Array(bytes); let offset = 0;
    for (const chunk of chunks) { compressed.set(chunk, offset); offset += chunk.length; }
    let binary = ''; for (let i = 0; i < compressed.length; i += 16_384) binary += String.fromCharCode(...compressed.subarray(i, i + 16_384));
    return { format: 'ccn-backup-gzip', version: 1, encoding: 'base64', data: btoa(binary), bytes, originalBytes };
  }
  /**
   * Non-destructive logical compaction: recalculate safe topology/byte accounting,
   * install hashes on old rows and deduplicate children. No messages, bookmarks,
   * notes or archived revisions are removed. IndexedDB physical vacuum is browser-owned.
   */
  async compact(scope: string): Promise<CompactionResult> {
    assertScope(scope); const before = await this.stats(scope); const items = await this.listConversations(scope);
    let repairedRows = 0;
    for (const item of items) {
      const db = await this.dbPromise; const readTx = db.transaction(['conversations', 'messages']);
      const meta = await req<StoredConversation | undefined>(readTx.objectStore('conversations').get([scope, item.id]));
      if (!meta) continue;
      const nodes: Record<string, MessageNode> = Object.create(null);
      const readFingerprints = new Map<string, string>();
      await visitConversationRows(readTx.objectStore('messages'), scope, item.id, row => {
        const hash = nodeFingerprint(row.node);
        if (row.hash && row.hash !== hash) throw new Error('Cached message integrity check failed; maintenance stopped without changing data');
        nodes[row.id] = row.node; readFingerprints.set(row.id, hash);
      });
      repairGraph(nodes);
      const tx = db.transaction(['conversations', 'messages'], 'readwrite'), done = finished(tx); void done.catch(() => undefined);
      try {
        // A concurrently saved conversation must never be overwritten by maintenance.
        const current = await req<StoredConversation | undefined>(tx.objectStore('conversations').get([scope, item.id]));
        if (!current || current.lastRequestAt !== meta.lastRequestAt || current.updatedAt !== meta.updatedAt || current.bytes !== meta.bytes) { await done; continue; }
        let bytes = 0, count = 0, repaired = 0;
        const messages = tx.objectStore('messages');
        const nodeIds = Object.keys(nodes);
        for (let offset = 0; offset < nodeIds.length; offset += 256) {
          const batch = nodeIds.slice(offset, offset + 256);
          const oldRows = await Promise.all(batch.map(id => req<StoredMessage | undefined>(messages.get([scope, item.id, id]))));
          for (let i = 0; i < batch.length; i++) {
            const node = nodes[batch[i]], old = oldRows[i]; if (!old) continue;
            // LastRequestAt is not a write lock: annotations can change with the
            // same request timestamp. Compare each row before maintenance writes.
            if (nodeFingerprint(old.node) !== readFingerprints.get(node.id)) throw new Error('ccn-maintenance-concurrent-change');
            node.contentHash = contentHash(node.content);
            const encoded = encodeStoredNode(node); bytes += encoded.bytes; count += isVisible(node) ? 1 : 0;
            if (old.hash !== encoded.hash || old.bytes !== encoded.bytes || !sameNode(old.node, node)) { messages.put({ scope, conversationId: item.id, id: node.id, node, ...encoded }); repaired++; }
          }
        }
        const visibleLeafIds = branchLeaves({ ...current, nodes });
        tx.objectStore('conversations').put({ ...current, bytes, nodeCount: count, branchCount: visibleLeafIds.length, visibleLeafIds });
        await done; repairedRows += repaired;
      } catch (error) { try { tx.abort(); } catch {} await done.catch(() => undefined); if (error instanceof Error && error.message === 'ccn-maintenance-concurrent-change') continue; throw error; }
    }
    const after = await this.stats(scope);
    this.publish({ scope, operation: 'save', timestamp: Date.now() });
    return { conversations: after.conversations, messages: after.messages, repairedRows, bytesBefore: before.bytes, bytesAfter: after.bytes };
  }
  async enforceLimits(scope: string, options: { maxStorageMB: number; retentionDays: number; protectedConversationId?: string }): Promise<{ deleted: number; deletedIds: string[]; remainingBytes: number; overBudget: boolean }> {
    assertScope(scope); const items = await this.listConversations(scope); let deleted = 0; const deletedIds: string[] = [];
    const retentionDays = Math.max(0, options.retentionDays), maxBytes = Math.max(1, options.maxStorageMB) * 1024 * 1024;
    const cutoff = retentionDays ? Date.now() - retentionDays * 86_400_000 : -Infinity;
    for (const c of items) if (c.id !== options.protectedConversationId && c.updatedAt < cutoff) { await this.deleteConversation(scope, c.id); deleted++; deletedIds.push(c.id); }
    let stats = await this.stats(scope);
    if (stats.bytes > maxBytes) for (const c of (await this.listConversations(scope)).reverse()) { if (stats.bytes <= maxBytes) break; if (c.id === options.protectedConversationId) continue; await this.deleteConversation(scope, c.id); deleted++; deletedIds.push(c.id); stats = await this.stats(scope); }
    // Cap content-free operational log, so even a busy long-running tab remains bounded.
    const db = await this.dbPromise; const tx = db.transaction('event_log', 'readwrite'); const done = finished(tx); const events = tx.objectStore('event_log');
    const keys = await req(events.index('byScope').getAllKeys(IDBKeyRange.only(scope))); for (const key of keys.slice(0, Math.max(0, keys.length - 500))) events.delete(key); await done;
    return { deleted, deletedIds, remainingBytes: stats.bytes, overBudget: stats.bytes > maxBytes };
  }
  close(): void { void this.dbPromise.then(db => db.close()).catch(() => undefined); this.channel?.close(); this.listeners.clear(); }
}
