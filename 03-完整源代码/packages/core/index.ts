import type { Attachment, Conversation, DataSource, MergeResult, MessageNode, ParseContext, Revision, Role } from './types';
export * from './types';

const MAX_NODES = 200_000;
const MAX_TEXT = 8_000_000;
const BANNED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const SOURCES = new Set<DataSource>(['network', 'dom', 'import', 'cache']);
const validId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 512 && !BANNED_KEYS.has(v) && !/[\u0000-\u001f]/u.test(v);
const record = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max = MAX_TEXT): string => typeof v === 'string' ? v.slice(0, max) : '';
const numeric = (v: unknown, fallback: number): number => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback;
const time = (v: unknown, fallback: number): number => { const n = numeric(v, fallback); return n > 0 && n < 100_000_000_000 ? n * 1000 : n; };

/** Stable non-cryptographic UTF-16 hash for change detection, never an identity key. */
export function contentHash(value: string): string {
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (let i = 0; i < value.length; i++) { const c = value.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x85ebca6b); }
  return `${(a >>> 0).toString(16).padStart(8, '0')}${(b >>> 0).toString(16).padStart(8, '0')}:${value.length}`;
}

/** Preserve safe public links, remove credentials and signed-query tokens. */
export function sanitizeUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 8192) return undefined;
  try {
    const u = new URL(value);
    if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password) return undefined;
    for (const k of [...u.searchParams.keys()]) if (/token|secret|auth|signature|credential|^sig$|^key$|^x-amz-|^x-goog-|^sv$|^se$|^sp$/i.test(k)) return undefined;
    return u.href;
  } catch { return undefined; }
}

function attachment(v: unknown, i: number): Attachment | null {
  if (!record(v)) return null;
  const name = text(v.name || v.filename || v.file_name, 1024) || `[附件 ${i + 1}]`;
  const url = sanitizeUrl(v.url || v.download_url || v.image_url);
  return { id: validId(v.id || v.file_id || v.asset_pointer) ? (v.id || v.file_id || v.asset_pointer) : `attachment-${i}`,
    name, kind: text(v.kind || v.mime_type || v.content_type || 'file', 100), url,
    available: !!url && v.available !== false };
}

function isHidden(message: Record<string, any>, normalized = false): boolean {
  const role = normalized ? message.role : message.author?.role;
  if (!['user', 'assistant', 'tool'].includes(role)) return true;
  const m = message.metadata || {};
  if (message.hidden === true || m.is_visually_hidden_from_conversation === true || m.is_hidden === true) return true;
  if (['analysis', 'reasoning', 'justify', 'confidence'].includes(message.channel || m.channel)) return true;
  if (['thoughts', 'reasoning_recap', 'reasoning', 'analysis'].includes(message.content?.content_type || message.contentType)) return true;
  if (role === 'assistant' && typeof message.recipient === 'string' && !['all', 'user'].includes(message.recipient)) return true;
  if (role === 'tool' && !(m.is_user_visible === true || m.visibility === 'public' || normalized && !message.hidden)) return true;
  return false;
}

function parseContent(message: Record<string, any>): { content: string; contentType: string; attachments: Attachment[] } {
  const c = message.content;
  const contentType = typeof c === 'string' ? text(message.contentType || 'text', 80) : text(c?.content_type || 'text', 80);
  const parts: string[] = [];
  const attachments: Attachment[] = [];
  if (typeof c === 'string') parts.push(c);
  else if (record(c)) {
    if (Array.isArray(c.parts)) for (const p of c.parts) {
      if (typeof p === 'string') parts.push(p);
      else if (record(p)) {
        if (typeof p.text === 'string' && !/reasoning|analysis/i.test(p.content_type || '')) parts.push(p.text);
        if (p.asset_pointer || p.content_type === 'image_asset_pointer' || p.image_url) { const a = attachment(p, attachments.length); if (a) attachments.push(a); }
      }
    }
    else if (typeof c.text === 'string') parts.push(c.text);
  }
  const list = message.attachments || message.metadata?.attachments;
  if (Array.isArray(list)) for (const v of list.slice(0, 1000)) { const a = attachment(v, attachments.length); if (a && !attachments.some(x => x.id === a.id)) attachments.push(a); }
  return { content: parts.join('\n').slice(0, MAX_TEXT), contentType, attachments };
}

function normalizeNode(id: string, raw: Record<string, any>, ctx: ParseContext, normalized: boolean): MessageNode {
  const now = ctx.observedAt ?? Date.now();
  const message = normalized ? raw : record(raw.message) ? raw.message : {};
  const hidden = isHidden(message, normalized);
  const role = hidden ? 'structural' : (normalized ? message.role : message.author?.role) as Role;
  const parsed = hidden ? { content: '', contentType: 'structural', attachments: [] } : parseContent(message);
  const parent = normalized ? raw.parentId : raw.parent;
  const messageId = normalized ? raw.messageId : message.id;
  const source: DataSource = ctx.source === 'dom' ? 'dom' : normalized && SOURCES.has(raw.source) ? raw.source : ctx.source;
  const result: MessageNode = {
    id, messageId: validId(messageId) ? messageId : id, parentId: validId(parent) && parent !== id ? parent : null, children: [],
    role, ...parsed, createdAt: time(normalized ? raw.createdAt : message.create_time, now),
    updatedAt: time(normalized ? raw.updatedAt : message.update_time, now), revision: Math.max(1, Math.floor(numeric(raw.revision, 1))),
    contentHash: contentHash(parsed.content), source,
    confidence: ctx.source === 'dom' ? 'observed' : ['network', 'import'].includes(ctx.source) ? 'authoritative' : raw.confidence === 'authoritative' ? 'authoritative' : 'unknown',
    status: hidden ? 'unavailable' : (message.status === 'in_progress' || message.status === 'streaming') ? 'streaming' : message.status === 'temporary' ? 'temporary' : message.status === 'unavailable' ? 'unavailable' : 'complete',
    hidden, relation: validId(parent) || parent === null && ctx.source !== 'dom' ? 'confirmed' : 'unknown'
  };
  const channel = text(normalized ? raw.channel : message.channel || message.metadata?.channel, 80);
  if (!hidden && channel) result.channel = channel;
  const group = normalized ? raw.replyGroupId : message.metadata?.reply_group_id || message.metadata?.request_id;
  if (!hidden && validId(group)) result.replyGroupId = group;
  if (normalized && !hidden && typeof raw.reasoning === 'string') result.reasoning = text(raw.reasoning, 2_000_000);
  const turn = raw.turnId || message.metadata?.turn_id;
  if (validId(turn)) result.turnId = turn;
  if (normalized) {
    if (typeof raw.bookmark === 'boolean') result.bookmark = raw.bookmark;
    if (typeof raw.pinned === 'boolean') result.pinned = raw.pinned;
    if (typeof raw.note === 'string') result.note = text(raw.note, 200_000);
    if (typeof raw.label === 'string') result.label = text(raw.label, 1000);
    if (Array.isArray(raw.tags)) result.tags = raw.tags.filter((t: unknown) => typeof t === 'string').slice(0, 100).map((t: string) => t.slice(0, 100));
    if (typeof raw.annotationsUpdatedAt === 'number' && Number.isFinite(raw.annotationsUpdatedAt)) result.annotationsUpdatedAt = Math.max(0, raw.annotationsUpdatedAt);
    if (raw.relation === 'unknown') result.relation = 'unknown';
  }
  return result;
}

/** Keep only the public reasoning recap supplied for display, never raw analysis. */
function attachPublicReasoning(nodes: Record<string, MessageNode>, mapping: Record<string, any>): void {
  const publicRecaps = new Map<string, string>();
  for (const id of Object.keys(nodes)) {
    const message = mapping[id]?.message;
    if (!record(message) || message.author?.role !== 'assistant' || message.content?.content_type !== 'reasoning_recap') continue;
    if (message.hidden === true || message.metadata?.is_visually_hidden_from_conversation === true || message.metadata?.is_hidden === true || message.recipient && !['all', 'user'].includes(message.recipient)) continue;
    const recap = parseContent(message).content.trim();
    if (recap) publicRecaps.set(id, recap.slice(0, 2_000_000));
  }
  if (!publicRecaps.size) return;
  const roots = Object.values(nodes).filter(n => !n.parentId || !nodes[n.parentId]);
  const stack: { id: string; pending: readonly string[] }[] = roots.map(n => ({ id: n.id, pending: [] }));
  const seen = new Set<string>();
  while (stack.length) {
    const item = stack.pop()!; if (seen.has(item.id)) continue; seen.add(item.id);
    const node = nodes[item.id]; if (!node) continue;
    let pending = item.pending;
    if (node.role === 'user') pending = [];
    const recap = publicRecaps.get(item.id);
    if (recap && !pending.includes(recap)) pending = [...pending.slice(-63), recap];
    if (node.role === 'assistant' && !node.hidden && pending.length) {
      node.reasoning = pending.join('\n\n').slice(0, 2_000_000);
      if (node.channel !== 'commentary') pending = [];
    }
    for (let i = node.children.length - 1; i >= 0; i--) stack.push({ id: node.children[i], pending });
  }
}

/** Repair the functional parent graph in linear time, severing one edge per cycle. */
export function repairGraph(nodes: Record<string, MessageNode>): void {
  const done = new Set<string>();
  for (const start of Object.keys(nodes)) {
    if (done.has(start)) continue;
    const visiting = new Set<string>(); const path: string[] = []; let at: string | null = start;
    while (at && nodes[at] && !done.has(at)) {
      if (visiting.has(at)) {
        const last = path[path.length - 1]; nodes[last].parentId = null; nodes[last].relation = 'unknown'; break;
      }
      visiting.add(at); path.push(at); at = nodes[at].parentId;
    }
    for (const id of path) done.add(id);
  }
  const order = new Map(Object.values(nodes).map(node => [node.id, node.children]));
  for (const node of Object.values(nodes)) { node.children = []; node.missingParent = !!node.parentId && !nodes[node.parentId]; }
  for (const node of Object.values(nodes)) if (node.parentId && nodes[node.parentId]) nodes[node.parentId].children.push(node.id);
  // Preserve valid server sibling order. Parent edges still override stale hints.
  for (const node of Object.values(nodes)) {
    const pending = new Set(node.children), children: string[] = [];
    for (const id of order.get(node.id) || []) if (pending.delete(id)) children.push(id);
    node.children = [...children, ...pending];
  }
}

export function getAllPathIds(conversation: Conversation, leafId = conversation.currentNodeId): string[] {
  const path: string[] = []; const seen = new Set<string>(); let at = leafId;
  while (at && conversation.nodes[at] && !seen.has(at)) { seen.add(at); path.push(at); at = conversation.nodes[at].parentId; }
  return path.reverse();
}
export function isVisible(node: MessageNode | undefined): node is MessageNode { return !!node && !node.hidden && node.role !== 'structural'; }
export function getPath(conversation: Conversation, leafId = conversation.currentNodeId): string[] { return getAllPathIds(conversation, leafId).filter(id => isVisible(conversation.nodes[id])); }
export function subtreeIds(conversation: Conversation, rootId: string): string[] {
  if (!conversation.nodes[rootId]) return [];
  const out: string[] = []; const seen = new Set<string>(); const stack = [rootId];
  while (stack.length) { const id = stack.pop()!; if (seen.has(id) || !conversation.nodes[id]) continue; seen.add(id); out.push(id); const children = conversation.nodes[id].children; for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]); }
  return out;
}
export function branchLeaves(conversation: Conversation): string[] {
  const hasVisibleDescendant = new Set<string>();
  // Every visible node marks its parent chain once: O(nodes + edges), even in a long linear chat.
  for (const node of Object.values(conversation.nodes)) if (isVisible(node)) {
    let at = node.parentId;
    while (at && conversation.nodes[at] && !hasVisibleDescendant.has(at)) { hasVisibleDescendant.add(at); at = conversation.nodes[at].parentId; }
  }
  return Object.values(conversation.nodes).filter(n => isVisible(n) && !hasVisibleDescendant.has(n.id)).map(n => n.id);
}

export function parseConversation(raw: unknown, ctx: ParseContext): Conversation | null {
  if (!validId(ctx.scope)) throw new Error('A non-empty account/workspace scope is required');
  let candidate: any = raw;
  if (Array.isArray(candidate)) candidate = candidate.find(v => record(v) && (v.id === ctx.conversationId || v.conversation_id === ctx.conversationId)) || (candidate.length === 1 ? candidate[0] : null);
  if (!record(candidate)) return null;
  for (let i = 0; i < 3 && !candidate.mapping && !candidate.nodes; i++) { candidate = candidate.conversation || candidate.data || candidate.result; if (!record(candidate)) return null; }
  const normalized = record(candidate.nodes);
  const mapping = normalized ? candidate.nodes : candidate.mapping;
  if (!record(mapping)) return null;
  const id = candidate.conversation_id || candidate.id || ctx.conversationId;
  if (!validId(id) || ctx.conversationId && id !== ctx.conversationId) return null;
  const keys = Object.keys(mapping);
  if (keys.length > MAX_NODES) throw new Error('Conversation exceeds the 200,000 node import limit');
  const nodes: Record<string, MessageNode> = Object.create(null);
  let totalChars = 0;
  for (const key of keys) if (validId(key) && record(mapping[key])) {
    const n = normalizeNode(key, mapping[key], ctx, normalized); totalChars += n.content.length;
    if (totalChars > 256_000_000) throw new Error('Conversation exceeds the 256 MB text import limit');
    nodes[key] = n;
  }
  // Some payloads address edges by message UUID rather than mapping key. Resolve
  // only unique aliases, never text or ordinal matches; preserve canonical keys.
  const aliases = new Map<string, string | null>();
  for (const node of Object.values(nodes)) if (node.messageId) aliases.set(node.messageId, aliases.has(node.messageId) && aliases.get(node.messageId) !== node.id ? null : node.id);
  for (const node of Object.values(nodes)) if (node.parentId && !nodes[node.parentId]) {
    const parent = aliases.get(node.parentId); if (parent && parent !== node.id) node.parentId = parent;
  }
  // The explicit parent field wins; children repair a missing parent only when unambiguous.
  const candidates = new Map<string, string | null>();
  for (const key of Object.keys(nodes)) {
    const children = mapping[key].children;
    if (!Array.isArray(children)) continue;
    for (const reference of children) { const child = validId(reference) && nodes[reference] ? reference : aliases.get(reference); if (validId(child) && nodes[child] && !nodes[child].parentId && child !== key && !(normalized ? Object.prototype.hasOwnProperty.call(mapping[child], 'parentId') : Object.prototype.hasOwnProperty.call(mapping[child], 'parent'))) {
      candidates.set(child, candidates.has(child) && candidates.get(child) !== key ? null : key);
    } }
  }
  for (const [child, parent] of candidates) if (parent) { nodes[child].parentId = parent; nodes[child].relation = 'confirmed'; }
  for (const id of Object.keys(nodes)) if (Array.isArray(mapping[id].children)) nodes[id].children = mapping[id].children.map((child: unknown) => validId(child) && nodes[child] ? child : typeof child === 'string' ? aliases.get(child) : null).filter((child: unknown): child is string => validId(child) && !!nodes[child] && nodes[child].parentId === id);
  repairGraph(nodes);
  if (!normalized) attachPublicReasoning(nodes, mapping);
  const now = ctx.observedAt ?? Date.now();
  const head = normalized ? candidate.currentNodeId : candidate.current_node;
  const conv: Conversation = { id, scope: ctx.scope, title: text(candidate.title, 2048) || '未命名对话', nodes,
    currentNodeId: validId(head) && nodes[head] ? head : null, activePath: [],
    updatedAt: normalized ? numeric(candidate.updatedAt, now) : time(candidate.update_time, now), lastRequestAt: ctx.requestStartedAt ?? numeric(candidate.lastRequestAt, now),
    completeness: candidate.completeness === 'partial' || ctx.source === 'dom' || !head ? 'partial' : 'complete', source: ctx.source,
    temporary: candidate.temporary === true || candidate.is_temporary === true };
  conv.activePath = getPath(conv);
  if (Object.values(nodes).some(n => n.missingParent) || !conv.currentNodeId) conv.completeness = 'partial';
  if ((ctx.source === 'dom'||conv.completeness==='partial') && normalized && Array.isArray(candidate.activePath)) {
    conv.activePath = [...new Set<string>(candidate.activePath.filter((v: unknown) => validId(v) && isVisible(nodes[v])))];
  }
  if (normalized) {
    if (validId(candidate.readNodeId) && nodes[candidate.readNodeId]) conv.readNodeId = candidate.readNodeId;
    if (Array.isArray(candidate.recentNodeIds)) conv.recentNodeIds = candidate.recentNodeIds.filter((v: unknown) => validId(v) && nodes[v]).slice(0, 100);
  }
  const linkData = candidate.links || (candidate.forked_from_conversation_id ? [{ conversationId: candidate.forked_from_conversation_id, nodeId: candidate.forked_from_node_id, evidence: 'explicit forked_from_conversation_id' }] : []);
  if (Array.isArray(linkData)) conv.links = linkData.filter((v: unknown) => record(v) && validId(v.conversationId) && v.conversationId !== id).slice(0, 100).map((v: any) => ({ conversationId: v.conversationId, ...(validId(v.nodeId) ? { nodeId: v.nodeId } : {}), kind: 'cross-conversation' as const, evidence: text(v.evidence, 256) || 'explicit imported link' }));
  if (!normalized) for (const key of Object.keys(nodes)) {
    const linked = mapping[key]?.message?.metadata?.branching_from_conversation_id;
    if (validId(linked) && linked !== id && !conv.links?.some(l => l.conversationId === linked && l.nodeId === key)) {
      (conv.links ||= []).push({ conversationId: linked, nodeId: key, kind: 'cross-conversation', evidence: 'message.metadata.branching_from_conversation_id' });
      if (conv.links.length >= 100) break;
    }
  }
  return conv;
}

/** Validate a trusted-runtime sparse persistence delta without dropping its full path metadata. */
export function parseConversationDelta(raw: unknown, ctx: ParseContext): Conversation | null {
  const conv = parseConversation(raw, ctx); if (!conv || !record(raw)) return conv;
  const candidate = record(raw.conversation) ? raw.conversation : raw;
  if (validId(candidate.currentNodeId)) conv.currentNodeId = candidate.currentNodeId;
  if (Array.isArray(candidate.activePath)) conv.activePath = [...new Set<string>(candidate.activePath.filter(validId))].slice(0, MAX_NODES);
  if (candidate.completeness === 'complete' || candidate.completeness === 'partial') conv.completeness = candidate.completeness;
  if (record(candidate.nodes)) for (const [id,node] of Object.entries(conv.nodes)) { const rawNode = candidate.nodes[id]; if (record(rawNode) && rawNode.source === 'dom' && rawNode.confidence === 'observed') node.confidence = 'observed'; }
  if (Array.isArray(candidate.livePendingIds)) conv.livePendingIds = [...new Set<string>(candidate.livePendingIds.filter(validId))].slice(0, MAX_NODES);
  if (typeof candidate.livePendingAt === 'number' && Number.isFinite(candidate.livePendingAt)) conv.livePendingAt = candidate.livePendingAt;
  if (validId(candidate.readNodeId)) conv.readNodeId = candidate.readNodeId;
  if (Array.isArray(candidate.recentNodeIds)) conv.recentNodeIds = candidate.recentNodeIds.filter(validId).slice(0, 100);
  return conv;
}

const identityIndexes = new WeakMap<Record<string, MessageNode>, Map<string, string>>();
const orphanIndexes = new WeakMap<Record<string, MessageNode>, Map<string, Set<string>>>();
function orphanIndex(nodes: Record<string, MessageNode>): Map<string, Set<string>> {
  let index = orphanIndexes.get(nodes);
  if (!index) { index = new Map(); for (const n of Object.values(nodes)) if (n.parentId && !nodes[n.parentId]) { if (!index.has(n.parentId)) index.set(n.parentId, new Set()); index.get(n.parentId)!.add(n.id); } orphanIndexes.set(nodes, index); }
  return index;
}
function messageIndex(nodes: Record<string, MessageNode>): Map<string, string> {
  let index = identityIndexes.get(nodes);
  if (!index) { index = new Map(); for (const n of Object.values(nodes)) if (n.messageId) index.set(n.messageId, n.id); identityIndexes.set(nodes, index); }
  return index;
}
function cycleWouldForm(nodes: Record<string, MessageNode>, id: string, parent: string | null): boolean {
  const seen = new Set<string>(); let at = parent;
  while (at && !seen.has(at)) { if (at === id) return true; if (!nodes[at]) break; seen.add(at); at = nodes[at].parentId; }
  return false;
}
function cloneNode(n: MessageNode): MessageNode { return { ...n, children: [...n.children], attachments: n.attachments.map(a => ({ ...a })), ...(n.tags ? { tags: [...n.tags] } : {}) }; }
export function shouldAcceptNode(old: MessageNode, next: MessageNode): boolean {
  if (next.status === 'unavailable' && next.role !== 'structural' && old.status === 'complete' && next.content.length < old.content.length) return false;
  if (next.source === 'dom' && old.confidence === 'authoritative' && old.status === 'complete') return false;
  if (next.updatedAt < old.updatedAt && next.confidence !== 'authoritative') return false;
  if (old.confidence === 'authoritative' && next.confidence !== 'authoritative' && next.content.length < old.content.length) return false;
  if (next.updatedAt < old.updatedAt && old.confidence === next.confidence) return false;
  return true;
}

/** Mutates the existing node map incrementally; returns a fresh conversation envelope. */
export function mergeConversation(existing: Conversation | null, incoming: Conversation): MergeResult {
  if (!existing) return { conversation: incoming, changedNodeIds: Object.keys(incoming.nodes), revisions: [] };
  if (existing.scope !== incoming.scope || existing.id !== incoming.id) throw new Error('Cannot merge conversations across account/workspace or conversation boundaries');
  const nodes = existing.nodes; const index = messageIndex(nodes); const orphans = orphanIndex(nodes); const changed = new Set<string>(); const revisions: Revision[] = [];
  const remap = new Map<string, string>();
  for (const n of Object.values(incoming.nodes)) {
    const existingId = n.messageId && index.get(n.messageId);
    if (existingId && existingId !== n.id && nodes[existingId] && nodes[existingId].status !== 'temporary' && !existingId.startsWith('temp:')) remap.set(n.id, existingId);
  }
  const needsPathRemap=remap.size>0||incoming.source==='dom';
  const mappedPath=needsPathRemap?incoming.activePath.map(id=>remap.get(id)||(nodes[id]?id:index.get(id))||id):incoming.activePath;
  const mappedHead=needsPathRemap&&incoming.currentNodeId?(remap.get(incoming.currentNodeId)||(nodes[incoming.currentNodeId]?incoming.currentNodeId:index.get(incoming.currentNodeId))||incoming.currentNodeId):incoming.currentNodeId;
  if (remap.size) {
    const remapped: Record<string, MessageNode> = Object.create(null);
    for (const n of Object.values(incoming.nodes)) { const id = remap.get(n.id) || n.id; remapped[id] = { ...n, id, parentId: n.parentId ? remap.get(n.parentId) || n.parentId : null, children: n.children.map(c => remap.get(c) || c) }; }
    incoming = { ...incoming, nodes: remapped, currentNodeId: mappedHead, activePath: mappedPath };
  }
  else if(mappedHead!==incoming.currentNodeId||mappedPath!==incoming.activePath)incoming={...incoming,currentNodeId:mappedHead,activePath:mappedPath};
  if (incoming.liveWindowStart || incoming.liveWindowAnchor) { const resolve = (id: string | undefined) => id ? remap.get(id) || (nodes[id] ? id : index.get(id)) || id : undefined; incoming = { ...incoming, liveWindowStart: resolve(incoming.liveWindowStart), liveWindowAnchor: resolve(incoming.liveWindowAnchor) }; }
  const stale = incoming.lastRequestAt < existing.lastRequestAt && !(incoming.source==='network'&&existing.source==='dom');
  let pathDirty = false;
  for (const sourceNode of Object.values(incoming.nodes)) {
    let next = sourceNode;
    const alias = sourceNode.messageId && index.get(sourceNode.messageId);
    if (!nodes[sourceNode.id] && alias && alias !== sourceNode.id && nodes[alias] && (nodes[alias].status === 'temporary' || alias.startsWith('temp:'))) {
      const temp = nodes[alias];
      next = { ...sourceNode, bookmark: temp.bookmark, pinned: temp.pinned, note: temp.note, tags: temp.tags, label: temp.label, annotationsUpdatedAt: temp.annotationsUpdatedAt };
      for (const childId of temp.children) if (nodes[childId]?.parentId === alias) {
        nodes[childId] = { ...nodes[childId], parentId: next.id, missingParent: true }; changed.add(childId);
        if (!orphans.has(next.id)) orphans.set(next.id, new Set()); orphans.get(next.id)!.add(childId);
      }
      nodes[alias] = { ...temp, messageId: '', content: '', contentHash: contentHash(''), attachments: [], hidden: true, role: 'structural', status: 'unavailable', children: [], parentId: null };
      changed.add(alias); pathDirty = true;
      if (temp.parentId && nodes[temp.parentId]) { const p = nodes[temp.parentId]; nodes[temp.parentId] = { ...p, children: p.children.filter(id => id !== alias) }; changed.add(p.id); }
    }
    const old = nodes[next.id];
    if (old) {
      const canUse = !stale && shouldAcceptNode(old, next);
      const contentChanged = canUse && (old.contentHash !== next.contentHash || old.content !== next.content);
      // Viewport observations may add exact turn metadata, but never rewrite an
      // authoritative parent edge or attach arbitrary children to a full tree.
      const topologyAllowed = incoming.source !== 'dom' || existing.completeness !== 'complete' && old.confidence !== 'authoritative';
      const parent = topologyAllowed && (!stale || !old.parentId) && next.relation === 'confirmed' ? next.parentId : old.parentId;
      const safeParent = parent !== old.parentId && cycleWouldForm(nodes, next.id, parent) ? old.parentId : parent;
      const newChildren = topologyAllowed ? [...new Set([...old.children, ...next.children])] : old.children;
      const relationChanged = safeParent !== old.parentId;
      const observedTurnChanged=!!next.turnId&&!old.turnId&&next.role===old.role&&(next.messageId===old.messageId||next.id===old.id);
      const metadataChanged = observedTurnChanged || canUse && (old.status !== next.status || old.confidence !== next.confidence || old.role !== next.role || old.source !== next.source || JSON.stringify(old.attachments) !== JSON.stringify(next.attachments) || old.turnId !== next.turnId || old.channel !== next.channel || old.reasoning !== next.reasoning || old.replyGroupId !== next.replyGroupId);
      const annotationsChanged = (next.annotationsUpdatedAt || 0) > (old.annotationsUpdatedAt || 0);
      if (!contentChanged && !relationChanged && !metadataChanged && !annotationsChanged && newChildren.length === old.children.length) continue;
      if (contentChanged && old.status === 'complete' && old.content) revisions.push({ nodeId: old.id, content: old.content, contentHash: old.contentHash, revision: old.revision, updatedAt: old.updatedAt });
      const annotated = (next.annotationsUpdatedAt || 0) > (old.annotationsUpdatedAt || 0) ? next : old;
      const annotations = { bookmark: annotated.bookmark, pinned: annotated.pinned, note: annotated.note, tags: annotated.tags, label: annotated.label, annotationsUpdatedAt: annotated.annotationsUpdatedAt };
      nodes[next.id] = { ...(canUse ? cloneNode(next) : old), ...annotations, turnId:next.turnId&&(canUse||observedTurnChanged)?next.turnId:old.turnId, parentId: safeParent, children: newChildren,
        revision: contentChanged ? old.revision + 1 : old.revision, missingParent: !!safeParent && !nodes[safeParent] };
      changed.add(next.id); if (relationChanged) pathDirty = true;
      if (relationChanged && old.parentId && nodes[old.parentId]) { const p = nodes[old.parentId]; nodes[p.id] = { ...p, children: p.children.filter(id => id !== old.id) }; changed.add(p.id); }
    } else {
      const add = cloneNode(next); add.children = [];
      // A new ID can close a cycle only when an existing node already refers to it.
      // Normal forward extension therefore needs no ancestor walk per inserted node.
      if ((add.parentId === add.id || orphans.has(add.id)) && cycleWouldForm(nodes, next.id, add.parentId)) { add.parentId = null; add.relation = 'unknown'; }
      nodes[add.id] = add; changed.add(add.id);
    }
    const saved = nodes[next.id];
    if (saved.messageId) index.set(saved.messageId, saved.id);
    if (saved.parentId && nodes[saved.parentId] && !nodes[saved.parentId].children.includes(saved.id)) {
      const p = nodes[saved.parentId]; nodes[p.id] = { ...p, children: [...p.children, saved.id] }; changed.add(p.id); saved.missingParent = false;
    }
    if (saved.parentId && !nodes[saved.parentId]) { if (!orphans.has(saved.parentId)) orphans.set(saved.parentId, new Set()); orphans.get(saved.parentId)!.add(saved.id); saved.missingParent = true; }
    const waiting = orphans.get(saved.id);
    if (waiting) {
      for (const child of waiting) if (nodes[child]?.parentId === saved.id) { if (!saved.children.includes(child)) saved.children.push(child); nodes[child].missingParent = false; changed.add(child); changed.add(saved.id); pathDirty = true; }
      orphans.delete(saved.id);
    }
  }
  // Backfill only incoming children, avoiding a whole-tree scan on every streamed chunk.
  for (const n of Object.values(incoming.nodes)) if (nodes[n.id]) for (const child of n.children) if (nodes[child]?.parentId === n.id && !nodes[n.id].children.includes(child)) {
    nodes[n.id].children.push(child); nodes[child].missingParent = false; changed.add(n.id); changed.add(child);
  }
  const authoritativeHead = !stale && incoming.currentNodeId && (incoming.completeness === 'complete' || existing.completeness !== 'complete');
  const sameBranchExtension = !stale && incoming.currentNodeId && incoming.source === 'dom' && incoming.activePath.includes(existing.currentNodeId || '') && incoming.activePath.indexOf(existing.currentNodeId || '')<incoming.activePath.length-1;
  const newHead = authoritativeHead || sameBranchExtension ? incoming.currentNodeId : existing.currentNodeId;
  const conversation: Conversation = { ...existing, nodes, currentNodeId: newHead,
    title: !stale && incoming.title !== '未命名对话' ? incoming.title : existing.title,
    updatedAt: Math.max(existing.updatedAt, incoming.updatedAt), lastRequestAt: incoming.source==='dom'&&existing.source!=='dom'?existing.lastRequestAt:Math.max(existing.lastRequestAt, incoming.lastRequestAt),
    completeness: existing.completeness === 'complete' || incoming.completeness === 'complete' ? 'complete' : 'partial',
    source: !stale && incoming.source !== 'dom' ? incoming.source : existing.source,
    links: [...(existing.links || [])] };
  for (const link of incoming.links || []) if (!conversation.links!.some(l => l.conversationId === link.conversationId && l.nodeId === link.nodeId)) conversation.links!.push(link);
  if (sameBranchExtension && !authoritativeHead) {
    const marker = incoming.activePath.indexOf(existing.currentNodeId || '');
    conversation.activePath = [...new Set([...existing.activePath, ...incoming.activePath.slice(marker + 1)])];
  } else conversation.activePath = pathDirty || newHead !== existing.currentNodeId || authoritativeHead && incoming.source !== 'dom' ? getPath(conversation) : existing.activePath;
  if(incoming.source==='dom'&&existing.completeness==='complete'&&!sameBranchExtension){
    conversation.activePath=existing.activePath.filter(id=>isVisible(nodes[id]));conversation.currentNodeId=existing.currentNodeId;
  }
  if(incoming.source==='dom'&&existing.completeness!=='complete'){
    // Keep previously observed windows. Insert unseen IDs beside the nearest known
    // anchor, retaining old branch nodes without fabricating graph relationships.
    const path=existing.activePath.filter(id=>nodes[id]&&!nodes[id].hidden);const known=new Set(path);
    const window=incoming.activePath.filter(id=>nodes[id]&&!nodes[id].hidden);
    const shared=window.some(id=>known.has(id));
    if(!shared){const add=window.filter(id=>!known.has(id));if(incoming.observedDirection==='before')path.unshift(...add);else path.push(...add);}
    else {let group:string[]=[];let previous:string|null=null;for(const id of window){if(known.has(id)){if(group.length){const at=previous?path.indexOf(previous)+1:path.indexOf(id);path.splice(Math.max(0,at),0,...group);group=[];}previous=id;}else{group.push(id);known.add(id);}}if(group.length)path.splice(previous?path.indexOf(previous)+1:path.length,0,...group);}
    conversation.activePath=path;conversation.currentNodeId=path.at(-1)||null;
  }
  reconcileLivePath(existing, incoming, conversation, stale);
  if(conversation.activePath.length===existing.activePath.length&&conversation.activePath.every((id,i)=>id===existing.activePath[i]))conversation.activePath=existing.activePath;
  return { conversation, changedNodeIds: [...changed], revisions };
}

/** Reconcile live viewport observations with the last confirmed tree. A DOM
 * observation is not permission to rewrite the server's parent/child graph.
 * The provisional path remains usable for directory/search/navigation/export.
 */
export function reconcileLivePath(existing: Conversation, incoming: Conversation, merged: Conversation, stale: boolean): void {
  const visible = (id: string) => isVisible(merged.nodes[id]);
  const old = existing.activePath.filter(visible);
  const oldSet = new Set(old);
  const tail = old.at(-1);
  const window = incoming.activePath.filter(visible);
  const pending = new Set((existing.livePendingIds || []).filter(visible));
  if (stale) { merged.activePath = old; merged.currentNodeId = existing.currentNodeId; return; }
  if (incoming.source === 'dom' && existing.completeness === 'complete') {
    // The server head may be a hidden structural record, never in the DOM.
    const anchor = tail ? window.lastIndexOf(tail) : -1;
    // An explicit composer submission can produce a disjoint virtual window.
    // Only its newly observed, stable user identity authorizes that suffix.
    const start = incoming.liveWindowStart ? window.indexOf(incoming.liveWindowStart) : window.findIndex(id=>{const parent=incoming.nodes[id]?.parentId;return !oldSet.has(id)&&merged.nodes[id]?.role==='user'&&!!parent&&(parent===existing.currentNodeId||parent===tail);});
    const detachedUser = start >= 0 && !oldSet.has(window[start]) && merged.nodes[window[start]]?.role === 'user';
    const detachedReply = start >= 0 && !!incoming.liveWindowAnchor && !!tail && (tail === incoming.liveWindowAnchor || (pending.has(tail) && oldSet.has(incoming.liveWindowAnchor) && old.slice(old.indexOf(incoming.liveWindowAnchor)+1).every(id=>pending.has(id)&&merged.nodes[id]?.role==='assistant'))) && merged.nodes[window[start]]?.role === 'assistant';
    const candidates = anchor >= 0 ? window.slice(anchor + 1) : detachedUser || detachedReply ? window.slice(start) : [];
    const suffix: string[] = [];
    for (const id of candidates) {
      if (oldSet.has(id)) break;
      const node = merged.nodes[id];
      // Do not append a known alternative authoritative branch just because it
      // was mounted. The next structured snapshot confirms branch changes.
      if (node.confidence === 'authoritative' && !pending.has(id) && node.relation !== 'unknown') {
        const path = getAllPathIds(merged, id);
        if (!path.includes(existing.currentNodeId || '') && (!tail || !path.includes(tail))) break;
      }
      suffix.push(id);
    }
    merged.activePath = [...old, ...suffix];
    merged.currentNodeId = suffix.at(-1) || existing.currentNodeId;
    if (suffix.length) { for (const id of suffix) pending.add(id); merged.livePendingAt = incoming.updatedAt; }
    merged.livePendingIds = [...pending];
    return;
  }
  if (incoming.source === 'network' && incoming.completeness === 'partial' && existing.completeness === 'complete' && incoming.currentNodeId) {
    // An SSE delta may have only a single message plus a parent reference.
    // Recover the confirmed chain from the merged map, not the sparse delta.
    const chain = getAllPathIds(merged, incoming.currentNodeId);
    const anchor = tail ? chain.lastIndexOf(tail) : -1;
    const fromHead = existing.currentNodeId ? chain.lastIndexOf(existing.currentNodeId) : -1;
    const at = Math.max(anchor, fromHead);
    if (at >= 0) {
      const suffix = chain.slice(at + 1).filter(id => visible(id) && !oldSet.has(id));
      merged.activePath = [...old, ...suffix];
      merged.currentNodeId = incoming.currentNodeId;
      for (const id of suffix) pending.add(id);
      if (suffix.length) merged.livePendingAt = incoming.updatedAt;
      merged.livePendingIds = [...pending];
    } else { merged.activePath = old; merged.currentNodeId = existing.currentNodeId; }
    return;
  }
  if (incoming.completeness === 'complete' && incoming.livePendingIds?.length && incoming.updatedAt >= existing.updatedAt) {
    // Local persisted envelopes include an observed suffix that may not yet have
    // parent edges. Restore its display path without interpreting it as topology.
    const observed = incoming.activePath.filter(visible);
    const pendingSet = new Set(incoming.livePendingIds);
    const first = observed.findIndex(id => pendingSet.has(id));
    if (first > 0 && observed.slice(0, first).every((id,i) => old[i] === id) && observed.slice(first).every(id => pendingSet.has(id))) {
      merged.activePath = observed; merged.currentNodeId = incoming.currentNodeId; merged.livePendingIds = observed.slice(first); merged.livePendingAt = incoming.livePendingAt; return;
    }
  }
  if (incoming.completeness === 'complete' && pending.size) {
    // A GET just after generation may be a shorter same-branch snapshot.
    // Keep only the verified live suffix that is absent from that snapshot.
    // A genuinely different authoritative path always wins.
    const confirmed = merged.activePath;
    const prefix = confirmed.length <= old.length && confirmed.every((id,i) => old[i] === id);
    const suffix = prefix ? old.slice(confirmed.length) : [];
    const preserve = suffix.length > 0 && suffix.every(id => pending.has(id) && (!incoming.nodes[id] || incoming.nodes[id].source === 'dom'));
    if (preserve) { merged.activePath = [...confirmed, ...suffix]; merged.currentNodeId = existing.currentNodeId; merged.livePendingIds = suffix; }
    else { merged.livePendingIds = []; merged.livePendingAt = undefined; }
  }
}

export interface DiffPart { type: 'equal' | 'insert' | 'delete'; text: string; }
/** Line diff with a strict matrix cap; huge replacements remain bounded. */
export function diffText(before: string, after: string): DiffPart[] {
  if (before === after) return [{ type: 'equal', text: before }];
  const a = before.split('\n'), b = after.split('\n'); let pre = 0, end = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  while (end < a.length - pre && end < b.length - pre && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const x = a.slice(pre, a.length - end), y = b.slice(pre, b.length - end); const out: DiffPart[] = [];
  const push = (type: DiffPart['type'], lines: string[]) => { if (!lines.length) return; const value = lines.join('\n'); if (out.at(-1)?.type === type) out[out.length - 1].text += '\n' + value; else out.push({ type, text: value }); };
  push('equal', a.slice(0, pre));
  if (x.length * y.length > 400_000) { push('delete', x); push('insert', y); }
  else {
    const width = y.length + 1; const dp = new Uint32Array((x.length + 1) * width);
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) dp[i * width + j] = x[i] === y[j] ? 1 + dp[(i + 1) * width + j + 1] : Math.max(dp[(i + 1) * width + j], dp[i * width + j + 1]);
    let i = 0, j = 0;
    while (i < x.length || j < y.length) { if (i < x.length && j < y.length && x[i] === y[j]) { push('equal', [x[i++]]); j++; } else if (j < y.length && (i === x.length || dp[i * width + j + 1] >= dp[(i + 1) * width + j])) push('insert', [y[j++]]); else push('delete', [x[i++]]); }
  }
  push('equal', end ? a.slice(a.length - end) : []); return out;
}

/** Bounded LRU for runtime conversations; persisted history is separate. */
export class LRUCache<K, V> {
  private values = new Map<K, V>();
  constructor(readonly capacity = 4) { if (capacity < 1) throw new Error('LRU capacity must be positive'); }
  get(key: K): V | undefined { const value = this.values.get(key); if (value !== undefined) { this.values.delete(key); this.values.set(key, value); } return value; }
  set(key: K, value: V): void { this.values.delete(key); this.values.set(key, value); while (this.values.size > this.capacity) this.values.delete(this.values.keys().next().value!); }
  delete(key: K): void { this.values.delete(key); } clear(): void { this.values.clear(); } get size(): number { return this.values.size; }
}
