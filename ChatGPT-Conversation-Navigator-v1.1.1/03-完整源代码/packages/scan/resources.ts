import { BRIDGE } from '../adapters/bridge';
import { boundedJson, retryDelay, waitForRetry } from './page';
import { SCAN_VERSION, ScanError, isCount, isId, isNonce, isRecord, isScanContext, sameContext, throwIfAborted, type ScanContext } from './types';

const CHANNEL = 'CCN_RESOURCE_V110';
const MAX_BYTES = 30 * 1024 * 1024;
const MIME = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf', 'text/plain', 'text/markdown', 'text/csv', 'application/json', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']);
export interface ResourceContext extends ScanContext { conversationId: string; scope: string; }
export interface ResolvedFile { bytes: Uint8Array; mime: string; }
const selector = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 256 && !/[\u0000-\u0020\u007f]/.test(v);
export function normalizeFileId(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 16_384) return null;
  let id = value.trim();
  if (/^(?:sediment|file-service):\/\//.test(id)) id = id.replace(/^(?:sediment|file-service):\/\//, '').split(/[?#]/)[0];
  else if (id.startsWith('https://')) {
    try { const u = new URL(id); if (!['chatgpt.com', 'chat.openai.com'].includes(u.hostname)) return null; id = decodeURIComponent(u.pathname.match(/^\/backend-api\/files\/download\/([^/]+)$/)?.[1] || ''); }
    catch { return null; }
  }
  return /^file[-_][A-Za-z0-9_-]{1,180}$/.test(id) ? id : null;
}
export function validResourceContext(value: unknown): value is ResourceContext {
  if (!isScanContext(value) || !isRecord(value) || !isId(value.conversationId) || typeof value.scope !== 'string' || value.scope.length > 250) return false;
  const suffix = ':' + value.userKey + ':' + value.workspaceKey;
  return value.scope === 'account' + suffix || value.scope.startsWith('manual:') && value.scope.endsWith(suffix);
}
function sameResourceContext(a: ResourceContext, b: ResourceContext) { return sameContext(a, b) && a.scope === b.scope && a.conversationId === b.conversationId; }
export function allowedDownloadURL(value: unknown): URL | null {
  if (typeof value !== 'string' || value.length > 16_384) return null;
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.username || u.password || u.port && u.port !== '443') return null;
    const host = u.hostname;
    const cdn = /(^|\.)oaiusercontent\.com$/.test(host) || /^oaisd[a-z0-9-]+\.blob\.core\.windows\.net$/.test(host) || /^oaisd[a-z0-9.-]+\.s3(?:\.[a-z0-9-]+)?\.amazonaws\.com$/.test(host);
    const same = ['chatgpt.com', 'chat.openai.com'].includes(host) && /^\/backend-api\/files\/download\//.test(u.pathname);
    return cdn || same ? u : null;
  } catch { return null; }
}
async function boundedBytes(response: Response, signal: AbortSignal): Promise<ResolvedFile> {
  throwIfAborted(signal);
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > MAX_BYTES) throw new ScanError('resource-unavailable');
  let mime = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!MIME.has(mime) && mime !== '' && mime !== 'application/octet-stream') throw new ScanError('resource-type');
  const reader = response.body.getReader(), chunks: Uint8Array[] = [];
  let length = 0;
  const abort = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', abort, { once: true });
  try {
    for (;;) {
      throwIfAborted(signal); const part = await reader.read(); if (part.done) break;
      length += part.value.byteLength; if (length > MAX_BYTES) throw new ScanError('resource-size'); chunks.push(part.value);
    }
    throwIfAborted(signal); if (!length) throw new ScanError('resource-empty');
    const bytes = new Uint8Array(length); let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    if (!MIME.has(mime)) {
      const starts = (values: number[]) => values.every((value, index) => bytes[index] === value);
      mime = starts([137, 80, 78, 71, 13, 10, 26, 10]) ? 'image/png' : starts([255, 216, 255]) ? 'image/jpeg' :
        starts([71, 73, 70, 56]) ? 'image/gif' : starts([82, 73, 70, 70]) && bytes[8] === 87 && bytes[9] === 69 && bytes[10] === 66 && bytes[11] === 80 ? 'image/webp' :
        starts([37, 80, 68, 70, 45]) ? 'application/pdf' : '';
      if (!mime) throw new ScanError('resource-type');
    }
    return { bytes, mime };
  } finally { signal.removeEventListener('abort', abort); void reader.cancel().catch(() => {}); reader.releaseLock(); }
}

/** A bounded fixed-endpoint resource reader; no URLs or credentials cross its
 * bridge. Install before the legacy page observer, just like the scan bridge. */
export function installResourcePageBridge(target: Window = window): () => void {
  const w = target as Window & typeof globalThis & { __CCN_RESOURCE_V110__?: boolean };
  if (w.__CCN_RESOURCE_V110__ || !['https://chatgpt.com', 'https://chat.openai.com'].includes(w.location.origin)) return () => {};
  w.__CCN_RESOURCE_V110__ = true;
  const originalFetch = w.fetch;
  let token = '', workspaceHint = '', disposed = false, routeEpoch: number | null = null, identityEpoch: number | null = null;
  type Task = { requestId: string; context: ResourceContext; controller: AbortController; };
  const tasks = new Map<string, Task>();
  const abortAll = () => { for (const task of tasks.values()) task.controller.abort(); };
  const hash = async (s: string) => Array.from(new Uint8Array(await w.crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))).map(b => b.toString(16).padStart(2, '0')).join('');
  const post = (payload: unknown, transfer: Transferable[] = []) => { if (token && !disposed) w.postMessage({ channel: CHANNEL, direction: 'page', version: SCAN_VERSION, token, payload }, w.location.origin, transfer); };
  const wrappedFetch: typeof fetch = function(input, init) {
    try {
      const u = new URL(typeof input === 'string' ? input : input instanceof w.URL ? input.href : (input as Request).url, w.location.href);
      if (u.origin === w.location.origin && u.pathname.startsWith('/backend-api/')) {
        const selected = new w.Headers(init?.headers ?? (input instanceof w.Request ? input.headers : undefined)).get('chatgpt-account-id');
        if (selector(selected)) { if (workspaceHint && selected !== workspaceHint) abortAll(); workspaceHint = selected; }
      }
    } catch { /* Preserve normal page fetch, including malformed inputs. */ }
    return originalFetch.call(w, input, init);
  };
  w.fetch = wrappedFetch;
  async function resolve(task: Task, fileId: string) {
    let accessToken = '', rawWorkspace = '';
    const signal = task.controller.signal;
    const check = () => {
      throwIfAborted(signal);
      if (disposed || !tasks.has(task.requestId) || w.location.href !== task.context.route || routeEpoch !== null && routeEpoch !== task.context.routeEpoch || identityEpoch !== null && identityEpoch !== task.context.identityEpoch || rawWorkspace && workspaceHint && rawWorkspace !== workspaceHint) throw new ScanError('resource-context-changed');
    };
    const interval = setInterval(() => { try { check(); } catch { task.controller.abort(); } }, 100);
    const timer = setTimeout(() => task.controller.abort(), 45_000);
    try {
      check();
      const sessionResponse = await originalFetch.call(w, new URL('/api/auth/session', w.location.origin).href, { method: 'GET', credentials: 'same-origin', redirect: 'error', cache: 'no-store', signal });
      if (!sessionResponse.ok) throw new ScanError('resource-session');
      const session = await boundedJson(sessionResponse, signal, 512 * 1024); check();
      if (!isRecord(session) || !isRecord(session.user) || !selector(session.user.id)) throw new ScanError('resource-session');
      rawWorkspace = workspaceHint || (isRecord(session.account) && selector(session.account.id) ? session.account.id : '');
      if (!rawWorkspace) throw new ScanError('resource-workspace');
      const [user, workspace] = await Promise.all([hash(session.user.id), hash(rawWorkspace)]); check();
      if (user !== task.context.userKey || workspace !== task.context.workspaceKey) throw new ScanError('resource-context-changed');
      accessToken = typeof session.accessToken === 'string' && session.accessToken.length <= 16_384 ? session.accessToken : '';
      const metaURL = new URL('/backend-api/files/download/' + encodeURIComponent(fileId), w.location.origin);
      metaURL.searchParams.set('post_id', ''); metaURL.searchParams.set('inline', 'false');
      let metadata: unknown;
      for (let attempt = 0; attempt < 3; attempt++) {
        check(); const headers: Record<string, string> = { Accept: 'application/json', 'chatgpt-account-id': rawWorkspace };
        if (accessToken) headers.Authorization = 'Bearer ' + accessToken;
        let response: Response;
        try { response = await originalFetch.call(w, metaURL.href, { method: 'GET', credentials: 'same-origin', redirect: 'error', cache: 'no-store', signal, headers }); }
        finally { delete headers.Authorization; }
        check();
        if (response.status === 429 && attempt < 2) { const ms = retryDelay(response.headers.get('retry-after'), attempt); void response.body?.cancel().catch(() => {}); await waitForRetry(ms, signal); continue; }
        if (!response.ok) throw new ScanError('resource-metadata');
        metadata = await boundedJson(response, signal, 1024 * 1024); break;
      }
      check();
      if (!isRecord(metadata) || metadata.status === 'error') throw new ScanError('resource-metadata');
      const url = allowedDownloadURL(metadata.download_url); if (!url) throw new ScanError('resource-download-host');
      // This request intentionally has no inherited Authorization, Cookie,
      // account selector, credentials, or referrer, even on a same-origin URL.
      accessToken = '';
      const response = await originalFetch.call(w, url.href, { method: 'GET', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal });
      const result = await boundedBytes(response, signal); check();
      const bytes = result.bytes.buffer as ArrayBuffer;
      post({ type: 'result', requestId: task.requestId, context: task.context, ok: true, mime: result.mime, bytes }, [bytes]);
    } catch { post({ type: 'result', requestId: task.requestId, context: task.context, ok: false }); }
    finally { accessToken = ''; rawWorkspace = ''; clearInterval(interval); clearTimeout(timer); tasks.delete(task.requestId); }
  }
  const bound = (event: MessageEvent) => {
    if (disposed || event.source !== w || event.origin !== w.location.origin || !isRecord(event.data)) return;
    const m = event.data;
    if (m.channel === BRIDGE && m.direction === 'page' && isRecord(m.payload)) {
      const p = m.payload;
      if (p.type === 'route' && isCount(p.epoch)) { routeEpoch = p.epoch; for (const task of tasks.values()) if (p.epoch !== task.context.routeEpoch) task.controller.abort(); }
      if (p.type === 'identity' && isCount(p.epoch)) { identityEpoch = p.epoch; for (const task of tasks.values()) if (p.epoch !== task.context.identityEpoch || p.confirmed === true && (p.userKey !== task.context.userKey || p.workspaceKey !== task.context.workspaceKey)) task.controller.abort(); }
      return;
    }
    if (m.channel !== CHANNEL || m.direction !== 'client' || m.version !== SCAN_VERSION || !isNonce(m.token) || !isRecord(m.payload)) return;
    const p = m.payload;
    if (p.type === 'hello') { if (token && token !== m.token) abortAll(); token = m.token; post({ type: 'ready' }); return; }
    if (m.token !== token || !token || !isNonce(p.requestId)) return;
    if (p.type === 'cancel') { tasks.get(p.requestId)?.controller.abort(); return; }
    const fileId = normalizeFileId(p.fileId);
    if (p.type !== 'resolve' || !fileId || !validResourceContext(p.context) || p.context.route !== w.location.href || tasks.has(p.requestId)) return;
    if (tasks.size >= 4) { post({ type: 'result', requestId: p.requestId, context: p.context, ok: false }); return; }
    const task = { requestId: p.requestId, context: { ...p.context }, controller: new AbortController() }; tasks.set(p.requestId, task); void resolve(task, fileId);
  };
  const popstate = () => abortAll();
  w.addEventListener('message', bound); w.addEventListener('popstate', popstate);
  return () => { if (disposed) return; abortAll(); disposed = true; token = ''; workspaceHint = ''; w.removeEventListener('message', bound); w.removeEventListener('popstate', popstate); if (w.fetch === wrappedFetch) w.fetch = originalFetch; delete w.__CCN_RESOURCE_V110__; };
}

export class ResourceClient {
  private readonly token: string;
  private disposed = false;
  private pending = new Map<string, { context: ResourceContext; finish: (value: ResolvedFile | null) => void }>();
  constructor(private readonly target: Window = window) { this.token = target.crypto.randomUUID(); target.addEventListener('message', this.bound); this.post({ type: 'hello' }); }
  private post(payload: unknown) { if (!this.disposed) this.target.postMessage({ channel: CHANNEL, direction: 'client', version: SCAN_VERSION, token: this.token, payload }, this.target.location.origin); }
  private bound = (event: MessageEvent) => {
    if (this.disposed || event.source !== this.target || event.origin !== this.target.location.origin || !isRecord(event.data)) return;
    const m = event.data;
    if (m.channel === BRIDGE && m.direction === 'page' && isRecord(m.payload)) {
      const p = m.payload;
      for (const [id, task] of this.pending) if (p.type === 'route' && isCount(p.epoch) && p.epoch !== task.context.routeEpoch || p.type === 'identity' && isCount(p.epoch) && (p.epoch !== task.context.identityEpoch || p.confirmed === true && (p.userKey !== task.context.userKey || p.workspaceKey !== task.context.workspaceKey))) { this.post({ type: 'cancel', requestId: id }); task.finish(null); }
      return;
    }
    if (m.channel !== CHANNEL || m.direction !== 'page' || m.version !== SCAN_VERSION || m.token !== this.token || !isRecord(m.payload)) return;
    const p = m.payload;
    if (p.type !== 'result' || !isNonce(p.requestId) || !validResourceContext(p.context) || typeof p.ok !== 'boolean') return;
    const task = this.pending.get(p.requestId); if (!task || !sameResourceContext(task.context, p.context) || this.target.location.href !== task.context.route) return;
    if (!p.ok) { task.finish(null); return; }
    if (typeof p.mime !== 'string' || !MIME.has(p.mime) || !(p.bytes instanceof ArrayBuffer) || !p.bytes.byteLength || p.bytes.byteLength > MAX_BYTES) return;
    task.finish({ bytes: new Uint8Array(p.bytes), mime: p.mime });
  };
  resolveFile(value: string, context: ResourceContext, signal?: AbortSignal): Promise<ResolvedFile | null> {
    const fileId = normalizeFileId(value);
    if (this.disposed || !fileId || !validResourceContext(context) || this.target.location.href !== context.route || signal?.aborted || this.pending.size >= 4) return Promise.resolve(null);
    const requestId = this.target.crypto.randomUUID();
    return new Promise(resolve => {
      let settled = false;
      const finish = (value: ResolvedFile | null) => { if (settled) return; settled = true; clearTimeout(timer); signal?.removeEventListener('abort', cancel); this.pending.delete(requestId); resolve(value); };
      const cancel = () => { this.post({ type: 'cancel', requestId }); finish(null); };
      const timer = setTimeout(cancel, 50_000);
      this.pending.set(requestId, { context: { ...context }, finish }); signal?.addEventListener('abort', cancel, { once: true });
      // MAIN and ISOLATED scripts can be scheduled independently. Repeat the
      // same-token handshake so an initial hello sent before MAIN installed
      // does not leave the first export waiting for an unavailable bridge.
      this.post({ type: 'hello' }); this.post({ type: 'resolve', requestId, fileId, context }); if (signal?.aborted) cancel();
    });
  }
  destroy() { if (this.disposed) return; for (const [id, task] of this.pending) { this.post({ type: 'cancel', requestId: id }); task.finish(null); } this.disposed = true; this.target.removeEventListener('message', this.bound); }
}
