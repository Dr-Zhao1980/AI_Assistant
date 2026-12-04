import { parseConversation } from '../core/index';
import type { Conversation } from '../core/types';
import { SCAN_LIMITS, ScanError, emptyProgress, errorCode, isId, isRecord, throwIfAborted, type ScanApi, type ScanEngineOptions, type ScanProgress, type ScanSummary } from './types';

type ListKind = 'main' | 'archived' | 'projects' | { project: string };
const cursorValue = (v: unknown): string | number | null => typeof v === 'string' && v.length > 0 && v.length <= 4096 ? v : Number.isSafeInteger(v) && Number(v) >= 0 ? Number(v) : null;
const cursorOf = (v: Record<string, unknown>) => cursorValue(v.next_cursor ?? v.cursor);
function listUrl(kind: ListKind, offset: number, cursor: string | number | null) {
  const q = new URLSearchParams();
  if (kind === 'projects') {
    q.set('conversations_per_gizmo', '0');
    if (cursor !== null) q.set('cursor', String(cursor));
    return '/backend-api/gizmos/snorlax/sidebar?' + q;
  }
  q.set('limit', typeof kind === 'object' ? '50' : '100');
  if (typeof kind === 'object') {
    q.set('cursor', String(cursor ?? 0));
    return '/backend-api/gizmos/' + encodeURIComponent(kind.project) + '/conversations?' + q;
  }
  q.set('offset', String(offset));
  q.set('is_archived', String(kind === 'archived'));
  q.set('order', 'updated');
  if (cursor !== null) q.set('cursor', String(cursor));
  return '/backend-api/conversations?' + q;
}
function unwrapConversation(raw: unknown): Record<string, unknown> {
  if (isRecord(raw) && isRecord(raw.mapping)) return raw;
  if (isRecord(raw) && isRecord(raw.conversation) && isRecord(raw.conversation.mapping)) return raw.conversation;
  throw new ScanError('conversation-format');
}

/** Loads the complete server mapping, including hidden and non-current nodes.
 * Most current endpoints return one mapping. Cursor variants are joined without
 * changing parent links or collapsing distinct messages. Presentation may group
 * assistant parts later; their canonical IDs remain available for navigation. */
export async function fetchCompleteConversation(api: ScanApi, id: string, signal: AbortSignal): Promise<Conversation> {
  if (!isId(id)) throw new ScanError('conversation-id');
  let combined: Record<string, unknown> | null = null;
  let cursor: string | number | null = null;
  let bytes = 0;
  const seen = new Set<string>();
  for (let page = 0; page < SCAN_LIMITS.mappingPages; page++) {
    api.check(); throwIfAborted(signal);
    const path = '/backend-api/conversation/' + encodeURIComponent(id) + (cursor === null ? '' : '?' + new URLSearchParams({ cursor: String(cursor) }));
    const response = await api.get(path, signal);
    api.check(); throwIfAborted(signal);
    const raw = unwrapConversation(response);
    const returnedId = raw.conversation_id ?? raw.id;
    if (returnedId !== undefined && returnedId !== id) throw new ScanError('conversation-id-mismatch');
    // The byte bound also protects mocked/custom transports used by tests.
    bytes += JSON.stringify(raw).length * 2;
    if (bytes > SCAN_LIMITS.conversationBytes) throw new ScanError('conversation-size-limit');
    if (!combined) combined = { ...raw, conversation_id: id, mapping: { ...(raw.mapping as Record<string, unknown>) } };
    else {
      const mapping = combined.mapping as Record<string, unknown>;
      for (const [key, value] of Object.entries(raw.mapping as Record<string, unknown>)) {
        const prior = mapping[key];
        if (isRecord(prior) && isRecord(value)) {
          if (prior.parent != null && value.parent != null && prior.parent !== value.parent) throw new ScanError('mapping-parent-conflict');
          mapping[key] = { ...prior, ...value, children: [...new Set([...(Array.isArray(prior.children) ? prior.children : []), ...(Array.isArray(value.children) ? value.children : [])])] };
        } else mapping[key] = value;
      }
    }
    if (Object.keys(combined.mapping as Record<string, unknown>).length > SCAN_LIMITS.conversationNodes) throw new ScanError('conversation-node-limit');
    const next = cursorOf(raw);
    if (next === null) {
      if (raw.has_more === true || raw.has_more_nodes === true || raw.is_partial === true) throw new ScanError('mapping-incomplete');
      const parsed = parseConversation(combined, { scope: 'pending', source: 'network', conversationId: id, observedAt: Date.now(), requestStartedAt: Date.now() });
      if (!parsed || !Object.keys(parsed.nodes).length) throw new ScanError('conversation-empty');
      // An endpoint can quietly return a cut-off tree without a has_more flag.
      // Dangling parent/child references disprove completeness and must not
      // replace the last complete snapshot or be counted as a successful scan.
      if (Object.values(parsed.nodes).some(node => node.missingParent)) throw new ScanError('mapping-incomplete');
      const knownIds = new Set(Object.keys(parsed.nodes));
      for (const node of Object.values(parsed.nodes)) if (node.messageId) knownIds.add(node.messageId);
      for (const node of Object.values(combined.mapping as Record<string, unknown>)) {
        if (isRecord(node) && Array.isArray(node.children) && node.children.some(child => typeof child === 'string' && !knownIds.has(child))) throw new ScanError('mapping-incomplete');
      }
      parsed.completeness = 'complete';
      return parsed;
    }
    const key = String(next);
    if (seen.has(key) || String(cursor) === key) throw new ScanError('mapping-cursor-loop');
    seen.add(key); cursor = next;
  }
  throw new ScanError('mapping-page-limit');
}

/** Enumerates IDs, then streams one mapping at a time to the caller. No DOM
 * reads, history writes, navigation calls, page scrolling or durable credentials. */
export async function scanAllConversations(api: ScanApi, options: ScanEngineOptions): Promise<ScanSummary> {
  const { signal } = options;
  const progress: ScanProgress = emptyProgress('listing');
  const ids = new Set<string>();
  const projects = new Set<string>();
  const temporary = new Set<string>();
  const max = Math.min(SCAN_LIMITS.conversations, Math.max(1, options.maxConversations ?? SCAN_LIMITS.conversations));
  let listFailures = 0;
  const emit = () => options.onProgress?.({ ...progress, warnings: [...progress.warnings] });
  const warn = (code: string) => { if (!progress.warnings.includes(code) && progress.warnings.length < 40) progress.warnings.push(code); };
  const check = () => { throwIfAborted(signal); api.check(); };
  const addItem = (item: unknown) => {
    if (!isRecord(item) || !isId(item.id)) return;
    if (item.is_temporary_chat === true) { if (!temporary.has(item.id)) { temporary.add(item.id); progress.skipped++; } return; }
    if (ids.size < max) ids.add(item.id); else if (!ids.has(item.id)) warn('conversation-limit');
    progress.discovered = ids.size;
  };
  async function list(kind: ListKind) {
    let offset = 0, cursor: string | number | null = null;
    const seenCursors = new Set<string>();
    const signatures = new Set<string>();
    const cursorOnly = typeof kind === 'object' || kind === 'projects';
    for (let i = 0; i < SCAN_LIMITS.listPages; i++) {
      check();
      const data = await api.get(listUrl(kind, offset, cursor), signal);
      check();
      if (!isRecord(data) || !Array.isArray(data.items) || data.items.length > 10_000) throw new ScanError('list-format');
      progress.pages++;
      if (data.has_missing_conversations === true) warn('server-reports-missing-conversations');
      const listIds: string[] = [];
      for (const item of data.items) {
        if (kind === 'projects') {
          if (!isRecord(item)) continue;
          const nested = isRecord(item.gizmo) && isRecord(item.gizmo.gizmo) ? item.gizmo.gizmo : isRecord(item.gizmo) ? item.gizmo : item;
          if (isId(nested.id)) { projects.add(nested.id); listIds.push(nested.id); }
          if (isRecord(item.conversations) && Array.isArray(item.conversations.items)) item.conversations.items.forEach(addItem);
        } else {
          addItem(item);
          if (isRecord(item) && isId(item.id)) listIds.push(item.id);
        }
      }
      emit();
      if (!data.items.length) return;
      const signature = listIds.join('|');
      if (signature && signatures.has(signature)) throw new ScanError('list-repeated-page');
      if (signature) signatures.add(signature);
      const next = cursorOf(data);
      if (next !== null) {
        const key = String(next);
        if (seenCursors.has(key) || cursor !== null && String(cursor) === key) throw new ScanError('list-cursor-loop');
        seenCursors.add(key); cursor = next;
      } else {
        if (cursorOnly || data.has_more === false || data.total != null && offset + data.items.length >= Number(data.total)) return;
        // Offset-based APIs may omit total. A short terminal page is safe;
        // a full page requires the following page to establish completion.
        if (data.total == null && data.has_more !== true && data.items.length < 100) return;
        offset += data.items.length;
        cursor = null;
      }
      if (ids.size >= max && kind !== 'projects') { warn('conversation-limit'); return; }
    }
    throw new ScanError('list-page-limit');
  }
  async function safeList(kind: ListKind) {
    try { await list(kind); }
    catch (error) {
      check();
      const code = errorCode(error);
      if (['session-unavailable', 'identity-changed', 'workspace-changed', 'route-changed', 'unauthorized'].includes(code)) throw error;
      listFailures++;
      const prefix = kind === 'main' ? 'history' : kind === 'archived' ? 'archive' : kind === 'projects' ? 'projects' : 'project-history';
      warn(prefix + '-' + code);
      emit();
    }
  }
  try {
    emit();
    await safeList('main');
    if (options.includeArchived !== false) await safeList('archived');
    if (options.includeProjects !== false) {
      progress.phase = 'projects'; emit();
      await safeList('projects');
      for (const project of projects) { check(); await safeList({ project }); }
    }
    progress.phase = 'fetching'; emit();
    for (const id of ids) {
      check();
      let conversation: Conversation;
      try { conversation = await fetchCompleteConversation(api, id, signal); }
      catch (error) {
        check();
        const code = errorCode(error);
        if (['session-unavailable', 'identity-changed', 'workspace-changed', 'route-changed', 'unauthorized'].includes(code)) throw error;
        progress.failed++; progress.completed++; warn(code); emit(); continue;
      }
      check();
      // A failed storage callback must stop the scan, never be labelled downloaded.
      try { await options.onConversation(conversation); }
      catch { throw new ScanError('consumer-failed'); }
      check();
      progress.succeeded++; progress.completed++;
      progress.bytes += Object.values(conversation.nodes).reduce((size, node) => size + node.content.length * 2, 0);
      emit();
    }
    progress.phase = 'complete'; emit();
    const unavailable = !ids.size && listFailures > 0;
    return { ...progress, warnings: [...progress.warnings], status: unavailable ? 'unavailable' : progress.failed || listFailures || progress.warnings.length ? 'partial' : 'complete', code: unavailable ? 'structured-api-unavailable' : 'finished' };
  } catch (error) {
    const code = errorCode(error);
    const cancelled = signal.aborted || ['cancelled', 'route-changed', 'identity-changed', 'workspace-changed'].includes(code);
    progress.phase = cancelled ? 'cancelled' : 'error'; emit();
    return { ...progress, warnings: [...progress.warnings], status: cancelled ? 'cancelled' : progress.succeeded ? 'partial' : 'unavailable', code };
  }
}
