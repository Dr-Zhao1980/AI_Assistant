import { BRIDGE } from '../adapters/bridge';
import { scanAllConversations } from './engine';
import { SCAN_CHANNEL, SCAN_VERSION, SCAN_LIMITS, ScanError, abortError, emptyProgress, errorCode, isCount, isNonce, isRecord, isScanContext, sameContext, throwIfAborted, type ScanContext, type ScanEvent, type ScanProgress, type ScanSummary } from './types';

type ScanTask = {
  requestId: string;
  context: ScanContext;
  controller: AbortController;
  sequence: number;
  ack?: { sequence: number; finish: (ok: boolean) => void };
  reason?: string;
};
const selector = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 256 && !/[\u0000-\u0020\u007f]/.test(v);
const allowedPath = (path: string): boolean => {
  let u: URL;
  try { u = new URL(path, 'https://chatgpt.com'); } catch { return false; }
  if (!path.startsWith('/') || path.startsWith('//') || u.origin !== 'https://chatgpt.com' || u.hash) return false;
  if (u.pathname === '/api/auth/session') return !u.search;
  const keys = [...u.searchParams.keys()];
  if (u.pathname === '/backend-api/conversations') return keys.every(k => ['offset', 'limit', 'is_archived', 'order', 'cursor'].includes(k));
  if (u.pathname === '/backend-api/gizmos/snorlax/sidebar') return keys.every(k => ['conversations_per_gizmo', 'cursor'].includes(k));
  if (/^\/backend-api\/gizmos\/[A-Za-z0-9_-]{1,160}\/conversations$/.test(u.pathname)) return keys.every(k => ['limit', 'cursor'].includes(k));
  return /^\/backend-api\/conversation\/[A-Za-z0-9_-]{1,160}$/.test(u.pathname) && keys.every(k => k === 'cursor');
};

export async function boundedJson(response: Response, signal: AbortSignal, limit = SCAN_LIMITS.responseBytes): Promise<unknown> {
  throwIfAborted(signal);
  if (Number(response.headers.get('content-length')) > limit) throw new ScanError('response-size-limit');
  if (!/application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') || '')) throw new ScanError('response-content-type');
  const reader = response.body?.getReader();
  if (!reader) throw new ScanError('response-empty');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const chunks: string[] = [];
  let bytes = 0;
  const abort = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', abort, { once: true });
  try {
    for (;;) {
      throwIfAborted(signal);
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) throw new ScanError('response-size-limit');
      chunks.push(decoder.decode(value, { stream: true }));
    }
    throwIfAborted(signal);
    chunks.push(decoder.decode());
    return JSON.parse(chunks.join(''));
  } finally { signal.removeEventListener('abort', abort); void reader.cancel().catch(() => {}); reader.releaseLock(); }
}
export function retryDelay(header: string | null, attempt: number, now = Date.now()): number {
  const seconds = header?.trim() ? Number(header) : NaN;
  const date = header ? Date.parse(header) : NaN;
  const server = Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : Number.isFinite(date) ? Math.max(0, date - now) : NaN;
  return Math.min(60_000, Math.max(250, Number.isFinite(server) ? server : 1500 * 2 ** attempt));
}
export function waitForRetry(ms: number, signal: AbortSignal): Promise<void> {
  throwIfAborted(signal);
  return new Promise((resolve, reject) => {
    const stop = () => { clearTimeout(timer); signal.removeEventListener('abort', stop); reject(abortError()); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
    signal.addEventListener('abort', stop, { once: true });
    if (signal.aborted) stop();
  });
}

/** Install BEFORE installPageObserver(). Its captured native fetch is used only
 * for explicit scans, so scan traffic cannot replace the observer's last live
 * conversation, warm history, change the route, or enter native navigation.
 * The small wrapper only remembers the non-secret workspace selector on page
 * requests. It returns the original fetch Promise and Response untouched. */
export function installScanPageBridge(target: Window = window): () => void {
  const w = target as Window & typeof globalThis & { __CCN_SCAN_V110__?: boolean };
  if (w.__CCN_SCAN_V110__) return () => {};
  if (!['https://chatgpt.com', 'https://chat.openai.com'].includes(w.location.origin)) return () => {};
  w.__CCN_SCAN_V110__ = true;
  const nativeFetch = w.fetch;
  let disposed = false, token = '', workspaceHint = '';
  let active: ScanTask | null = null;
  let routeEventEpoch: number | null = null, identityEventEpoch: number | null = null;
  const post = (payload: ScanEvent) => { if (!disposed && token) w.postMessage({ channel: SCAN_CHANNEL, direction: 'page', version: SCAN_VERSION, token, payload }, w.location.origin); };
  const stop = (reason: string) => { if (active) { active.reason = reason; active.controller.abort(); active.ack?.finish(false); } };
  const hash = async (value: string) => Array.from(new Uint8Array(await w.crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))).map(b => b.toString(16).padStart(2, '0')).join('');
  const urlOf = (input: RequestInfo | URL) => {
    try { return new URL(typeof input === 'string' ? input : input instanceof w.URL ? input.href : (input as Request).url, w.location.href); }
    catch { return null; }
  };
  const wrappedFetch: typeof fetch = function (input, init) {
    const url = urlOf(input);
    if (url?.origin === w.location.origin && url.pathname.startsWith('/backend-api/')) {
      try {
        const headers = new w.Headers(init?.headers ?? (input instanceof w.Request ? input.headers : undefined));
        const workspace = headers.get('chatgpt-account-id');
        if (selector(workspace)) {
          if (workspaceHint && workspaceHint !== workspace) stop('workspace-changed');
          workspaceHint = workspace;
        }
      } catch { /* A malformed page request retains its original fetch behavior. */ }
    }
    const promise = nativeFetch.call(w, input, init);
    // A page-initiated session refresh can disprove the active scan account.
    // No token is copied here; only a bounded clone's user/workspace is hashed.
    if (active && url?.origin === w.location.origin && url.pathname === '/api/auth/session') {
      const task = active;
      void promise.then(async response => {
        if (active !== task || task.controller.signal.aborted || !response.ok) return;
        const data = await boundedJson(response.clone(), task.controller.signal, 512 * 1024);
        if (!isRecord(data) || !isRecord(data.user) || !selector(data.user.id) || await hash(data.user.id) !== task.context.userKey) stop('identity-changed');
      }).catch(() => {});
    }
    return promise;
  };
  w.fetch = wrappedFetch;

  async function run(task: ScanTask): Promise<void> {
    let progress = emptyProgress();
    let accessToken = '', rawUser = '', rawWorkspace = '', sessionAt = 0;
    const signal = task.controller.signal;
    const emitProgress = (next: ScanProgress) => { progress = next; post({ type: 'progress', requestId: task.requestId, context: task.context, progress: next }); };
    const check = () => {
      if (disposed || active !== task) throw new ScanError('cancelled');
      if (signal.aborted) throw new ScanError(task.reason || 'cancelled');
      if (w.location.href !== task.context.route || routeEventEpoch !== null && routeEventEpoch !== task.context.routeEpoch) throw new ScanError('route-changed');
      if (identityEventEpoch !== null && identityEventEpoch !== task.context.identityEpoch) throw new ScanError('identity-changed');
      if (rawWorkspace && workspaceHint && rawWorkspace !== workspaceHint) throw new ScanError('workspace-changed');
    };
    async function request(path: string, session = false): Promise<unknown> {
      if (!allowedPath(path)) throw new ScanError('endpoint-rejected');
      for (let attempt = 0; attempt < 4; attempt++) {
        check();
        const controller = new AbortController();
        const cancel = () => controller.abort();
        signal.addEventListener('abort', cancel, { once: true });
        const timer = setTimeout(cancel, SCAN_LIMITS.requestTimeoutMs);
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (!session) {
          if (accessToken) headers.Authorization = 'Bearer ' + accessToken;
          if (rawWorkspace) headers['chatgpt-account-id'] = rawWorkspace;
        }
        let response: Response;
        try {
          response = await nativeFetch.call(w, new URL(path, w.location.origin).href, { method: 'GET', credentials: 'same-origin', redirect: 'error', headers, signal: controller.signal, cache: 'no-store' });
          check();
          if (response.status === 401 || response.status === 403) throw new ScanError('unauthorized', response.status);
          if ((response.status === 429 || response.status === 503) && attempt < 3) {
            const delay = retryDelay(response.headers.get('retry-after'), attempt);
            void response.body?.cancel().catch(() => {});
            clearTimeout(timer); signal.removeEventListener('abort', cancel);
            delete headers.Authorization;
            emitProgress({ ...progress, phase: 'backoff', retryInMs: delay });
            await waitForRetry(delay, signal); check(); continue;
          }
          if (!response.ok) throw new ScanError(response.status === 429 ? 'rate-limit' : 'http-' + response.status, response.status);
          const data = await boundedJson(response, controller.signal, session ? 512 * 1024 : SCAN_LIMITS.responseBytes);
          check(); return data;
        } catch (error) {
          check();
          if (controller.signal.aborted) throw new ScanError('request-timeout');
          throw error;
        } finally { delete headers.Authorization; clearTimeout(timer); signal.removeEventListener('abort', cancel); }
      }
      throw new ScanError('rate-limit');
    }
    async function verifySession() {
      const raw = await request('/api/auth/session', true);
      check();
      if (!isRecord(raw) || !isRecord(raw.user) || !selector(raw.user.id)) throw new ScanError('session-unavailable');
      const user = raw.user.id;
      const sessionWorkspace = isRecord(raw.account) && selector(raw.account.id) ? raw.account.id : '';
      // A real page request's explicit workspace overrides the session default.
      const workspace = workspaceHint || sessionWorkspace;
      if (!workspace) throw new ScanError('workspace-unconfirmed');
      const [userKey, workspaceKey] = await Promise.all([hash(user), hash(workspace)]);
      check();
      if (userKey !== task.context.userKey) throw new ScanError('identity-changed');
      if (workspaceKey !== task.context.workspaceKey) throw new ScanError('workspace-changed');
      rawUser = user; rawWorkspace = workspace;
      accessToken = typeof raw.accessToken === 'string' && raw.accessToken.length > 0 && raw.accessToken.length <= 16384 ? raw.accessToken : '';
      sessionAt = Date.now();
    }
    const interval = setInterval(() => { try { check(); } catch (error) { stop(errorCode(error)); } }, 200);
    let summary: ScanSummary;
    try {
      emitProgress(progress);
      await verifySession();
      summary = await scanAllConversations({
        check,
        get: async path => { check(); if (Date.now() - sessionAt > 30_000) await verifySession(); return request(path); },
      }, {
        signal, includeArchived: task.context.includeArchived, includeProjects: task.context.includeProjects,
        onProgress: emitProgress,
        onConversation: async conversation => {
          check();
          const sequence = ++task.sequence;
          const ack = new Promise<void>((resolve, reject) => {
            const done = (ok: boolean) => { clearTimeout(timer); signal.removeEventListener('abort', cancel); task.ack = undefined; ok ? resolve() : reject(new ScanError('consumer-failed')); };
            const cancel = () => done(false);
            const timer = setTimeout(() => done(false), SCAN_LIMITS.ackTimeoutMs);
            task.ack = { sequence, finish: done };
            signal.addEventListener('abort', cancel, { once: true });
          });
          post({ type: 'conversation', requestId: task.requestId, context: task.context, sequence, conversation });
          await ack; check();
        },
      });
      if (task.reason) summary = { ...summary, status: 'cancelled', phase: 'cancelled', code: task.reason };
    } catch (error) {
      const code = task.reason || errorCode(error);
      const cancelled = signal.aborted || ['route-changed', 'workspace-changed', 'identity-changed', 'cancelled'].includes(code);
      summary = { ...progress, phase: cancelled ? 'cancelled' : 'error', status: cancelled ? 'cancelled' : 'unavailable', code };
    } finally {
      clearInterval(interval);
      accessToken = ''; rawUser = ''; rawWorkspace = '';
      task.ack?.finish(false);
    }
    if (active === task) { post({ type: 'done', requestId: task.requestId, context: task.context, summary }); active = null; }
  }

  const bound = (event: MessageEvent) => {
    if (disposed || event.source !== w || event.origin !== w.location.origin || !isRecord(event.data)) return;
    const m = event.data;
    if (m.channel === BRIDGE && m.direction === 'page' && isRecord(m.payload)) {
      const p = m.payload;
      if (p.type === 'route' && isCount(p.epoch)) { routeEventEpoch = p.epoch; if (active && p.epoch !== active.context.routeEpoch) stop('route-changed'); }
      if (p.type === 'identity' && isCount(p.epoch)) {
        identityEventEpoch = p.epoch;
        if (active && (p.epoch !== active.context.identityEpoch || p.confirmed === true && (p.userKey !== active.context.userKey || p.workspaceKey !== active.context.workspaceKey))) stop('identity-changed');
      }
      return;
    }
    if (m.channel !== SCAN_CHANNEL || m.direction !== 'client' || m.version !== SCAN_VERSION || !isNonce(m.token) || !isRecord(m.payload)) return;
    const p = m.payload;
    if (p.type === 'hello') { if (token && token !== m.token) stop('client-replaced'); token = m.token; post({ type: 'ready', version: SCAN_VERSION }); return; }
    if (!token || m.token !== token || !isNonce(p.requestId)) return;
    if (p.type === 'cancel') { if (active?.requestId === p.requestId) stop('cancelled'); return; }
    if (p.type === 'ack') { if (active?.requestId === p.requestId && isCount(p.sequence) && active.ack?.sequence === p.sequence && typeof p.ok === 'boolean') active.ack.finish(p.ok); return; }
    if (p.type !== 'start' || !isScanContext(p.context) || p.context.route !== w.location.href) return;
    if (active) {
      if (active.requestId !== p.requestId) post({ type: 'done', requestId: p.requestId, context: p.context, summary: { ...emptyProgress('error'), status: 'unavailable', code: 'scan-busy' } });
      return;
    }
    active = { requestId: p.requestId, context: { ...p.context }, controller: new AbortController(), sequence: 0 };
    void run(active);
  };
  w.addEventListener('message', bound);
  const popstate = () => stop('route-changed');
  w.addEventListener('popstate', popstate);
  return () => {
    if (disposed) return;
    stop('disposed'); disposed = true;
    w.removeEventListener('message', bound); w.removeEventListener('popstate', popstate);
    if (w.fetch === wrappedFetch) w.fetch = nativeFetch;
    workspaceHint = ''; token = ''; delete w.__CCN_SCAN_V110__;
  };
}
