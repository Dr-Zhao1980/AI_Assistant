import { afterEach, describe, expect, it, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import { webcrypto } from 'node:crypto';
import { fetchCompleteConversation, scanAllConversations } from '../../packages/scan/engine';
import { boundedJson, installScanPageBridge, retryDelay, waitForRetry } from '../../packages/scan/page';
import { ScanClient, isScanEvent } from '../../packages/scan/client';
import { SCAN_CHANNEL, SCAN_VERSION, ScanError, type ScanContext, type ScanSummary } from '../../packages/scan/types';
import { installPageObserver } from '../../packages/adapters/page-world';
import { BRIDGE, PageBridge } from '../../packages/adapters/bridge';

const abort = () => new AbortController();
const json = (data: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers } });
const raw = (id: string, text = '中文 · branch preservation') => ({
  conversation_id: id, title: 'Synthetic scan fixture', current_node: 'a2',
  mapping: {
    root: { id: 'root', parent: null, children: ['q'], message: null },
    q: { id: 'q', parent: 'root', children: ['a1', 'thought'], message: { id: 'q', author: { role: 'user' }, content: { content_type: 'text', parts: [text] } } },
    a1: { id: 'a1', parent: 'q', children: [], message: { id: 'a1', author: { role: 'assistant' }, content: { content_type: 'text', parts: ['older hidden branch'] } } },
    thought: { id: 'thought', parent: 'q', children: ['a2'], message: { id: 'thought', author: { role: 'assistant' }, channel: 'analysis', content: { content_type: 'text', parts: ['synthetic thought'] } } },
    a2: { id: 'a2', parent: 'thought', children: [], message: { id: 'a2', author: { role: 'assistant' }, channel: 'final', content: { content_type: 'text', parts: ['final answer'] } } },
  },
});
const signal = () => abort().signal;

describe('full mapping and account history enumeration', () => {
  it('loads main, archived and project cursor pages once per conversation with hidden branches', async () => {
    const requests: string[] = [], found: any[] = [];
    const summary = await scanAllConversations({ check() {}, async get(path) {
      requests.push(path); const u = new URL(path, 'https://chatgpt.com');
      if (u.pathname === '/backend-api/conversations') return u.searchParams.get('is_archived') === 'true' ? { items: [{ id: 'c2' }, { id: 'archived' }], total: 2 } : Number(u.searchParams.get('offset')) === 0 ? { items: [{ id: 'c1' }, { id: 'c2' }], total: 3 } : { items: [{ id: 'c3' }], total: 3 };
      if (u.pathname === '/backend-api/gizmos/snorlax/sidebar') return { items: [{ gizmo: { gizmo: { id: 'g-p-test' } } }], cursor: null };
      if (u.pathname.includes('/gizmos/')) return u.searchParams.get('cursor') === '0' ? { items: [{ id: 'c1' }, { id: 'project1' }], cursor: 'opaque-cursor' } : { items: [{ id: 'project2' }, { id: 'temporary', is_temporary_chat: true }], cursor: null };
      return raw(u.pathname.split('/').at(-1)!);
    } }, { signal: signal(), onConversation: c => { found.push(c); } });
    expect(summary.status).toBe('complete'); expect(summary.succeeded).toBe(6); expect(summary.skipped).toBe(1);
    expect(new Set(found.map(c => c.id)).size).toBe(6);
    expect(requests.filter(p => p.startsWith('/backend-api/conversation/'))).toHaveLength(6);
    expect(found.every(c => Object.keys(c.nodes).length === 5 && c.nodes.a1 && c.nodes.thought && c.completeness === 'complete')).toBe(true);
  });
  it('does not stop an unknown-total offset listing at a full page', async () => {
    const calls: string[] = [];
    const result = await scanAllConversations({ check() {}, async get(path) { calls.push(path); const u = new URL(path, 'https://chatgpt.com'); if (u.pathname.endsWith('/conversations')) return { items: Number(u.searchParams.get('offset')) === 0 ? Array.from({ length: 100 }, (_, i) => ({ id: 'c' + i })) : [] }; return raw(u.pathname.split('/').at(-1)!); } }, { signal: signal(), includeArchived: false, includeProjects: false, onConversation() {} });
    expect(result.status).toBe('complete'); expect(result.succeeded).toBe(100); expect(calls.some(p => p.includes('offset=100'))).toBe(true);
  });
  it('unions paginated mappings without turning assistant parts into alternate branches', async () => {
    const full = raw('c');
    const api = { check() {}, async get(path: string) { return path.includes('?') ? { ...full, mapping: { thought: full.mapping.thought, a2: full.mapping.a2 }, cursor: null } : { ...full, mapping: { root: full.mapping.root, q: full.mapping.q, a1: full.mapping.a1 }, cursor: 'part2' }; } };
    const c = await fetchCompleteConversation(api, 'c', signal());
    expect(Object.keys(c.nodes)).toHaveLength(5); expect(c.nodes.a2.parentId).toBe('thought'); expect(c.nodes.a1.parentId).toBe('q');
  });
  it('stops repeated cursors and still saves already discovered conversations with a partial summary', async () => {
    let pages = 0;
    const result = await scanAllConversations({ check() {}, async get(path) { if (path.startsWith('/backend-api/conversations?')) return { items: [{ id: 'c' + ++pages }], cursor: 'same-cursor' }; return raw(path.split('/').at(-1)!); } }, { signal: signal(), includeArchived: false, includeProjects: false, onConversation() {} });
    expect(pages).toBe(2); expect(result.status).toBe('partial'); expect(result.succeeded).toBe(2); expect(result.warnings).toContain('history-list-cursor-loop');
  });
  it('isolates an individual 404 and continues subsequent mappings', async () => {
    const saved: string[] = [];
    const result = await scanAllConversations({ check() {}, async get(path) { if (path.includes('/conversations?')) return { items: ['c1', 'deleted', 'c3'].map(id => ({ id })), total: 3 }; const id = path.split('/').at(-1)!; if (id === 'deleted') throw new ScanError('http-404', 404); return raw(id); } }, { signal: signal(), includeArchived: false, includeProjects: false, onConversation: c => { saved.push(c.id); } });
    expect(saved).toEqual(['c1', 'c3']); expect(result.status).toBe('partial'); expect(result.failed).toBe(1); expect(result.completed).toBe(3);
  });
  it('never marks inaccessible list endpoints as a complete global scan', async () => {
    const result = await scanAllConversations({ check() {}, async get() { throw new ScanError('http-404', 404); } }, { signal: signal(), onConversation() { throw Error('must not run'); } });
    expect(result.status).toBe('unavailable'); expect(result.code).toBe('structured-api-unavailable'); expect(result.warnings).toHaveLength(3);
  });
  it('cancels between persisted mappings and does not fetch later items', async () => {
    const controller = abort(), requests: string[] = [];
    const result = await scanAllConversations({ check() {}, async get(path) { requests.push(path); return path.includes('/conversations?') ? { items: ['c1', 'c2', 'c3'].map(id => ({ id })), total: 3 } : raw(path.split('/').at(-1)!); } }, { signal: controller.signal, includeArchived: false, includeProjects: false, onConversation() { controller.abort(); } });
    expect(result.status).toBe('cancelled'); expect(requests.filter(x => x.startsWith('/backend-api/conversation/'))).toHaveLength(1);
  });
  it('applies callback backpressure and stops on storage failure', async () => {
    let fetched = 0, release!: () => void;
    const gate = new Promise<void>(r => { release = r; });
    const promise = scanAllConversations({ check() {}, async get(path) { if (path.includes('/conversations?')) return { items: [{ id: 'a' }, { id: 'b' }], total: 2 }; fetched++; return raw(path.split('/').at(-1)!); } }, { signal: signal(), includeArchived: false, includeProjects: false, async onConversation() { await gate; throw Error('quota'); } });
    await vi.waitFor(() => expect(fetched).toBe(1)); release();
    const result = await promise; expect(result.code).toBe('consumer-failed'); expect(result.succeeded).toBe(0); expect(fetched).toBe(1);
  });
  it('marks a configured conversation cap as partial', async () => {
    const r = await scanAllConversations({ check() {}, async get(path) { return path.includes('/conversations?') ? { items: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], total: 3 } : raw(path.split('/').at(-1)!); } }, { signal: signal(), includeArchived: false, includeProjects: false, maxConversations: 2, onConversation() {} });
    expect(r.status).toBe('partial'); expect(r.succeeded).toBe(2); expect(r.warnings).toContain('conversation-limit');
  });
  it.each(['id', 'incomplete', 'parent', 'loop', 'missing-parent', 'missing-child'])('rejects corrupt mapping pages: %s', async kind => {
    let n = 0;
    const api = { check() {}, async get() {
      n++; const data: any = raw('c');
      if (kind === 'id') data.conversation_id = 'different';
      if (kind === 'incomplete') data.has_more = true;
      if (kind === 'parent') { data.cursor = n === 1 ? 'next' : null; if (n > 1) data.mapping.a2.parent = 'q'; }
      if (kind === 'loop') data.cursor = 'repeated';
      if (kind === 'missing-parent') data.mapping.q.parent = 'missing-parent';
      if (kind === 'missing-child') data.mapping.a2.children = ['missing-child'];
      return data;
    } };
    await expect(fetchCompleteConversation(api, 'c', signal())).rejects.toBeInstanceOf(ScanError); expect(n).toBeLessThan(4);
  });
  it('rejects authentication failure without attempting unrelated endpoints', async () => {
    let calls = 0; const r = await scanAllConversations({ check() {}, async get() { calls++; throw new ScanError('unauthorized', 401); } }, { signal: signal(), onConversation() {} });
    expect(calls).toBe(1); expect(r.status).toBe('unavailable'); expect(r.code).toBe('unauthorized');
  });
});

const cleanups: (() => void)[] = [];
afterEach(() => { for (const fn of cleanups.splice(0)) fn(); vi.restoreAllMocks(); });
async function fixture(responder?: (url: URL, init?: RequestInit) => Response | Promise<Response>, oldObserver = false) {
  const dom = new JSDOM('<!doctype html><html><body><main></main></body></html>', { url: 'https://chatgpt.com/c/current' });
  const w = dom.window as unknown as Window & typeof globalThis;
  Object.defineProperty(w, 'crypto', { value: webcrypto, configurable: true }); Object.assign(w, { Headers, Request, Response });
  const messages: any[] = [], requests: { url: string; headers: Headers; signal?: AbortSignal | null }[] = [];
  w.postMessage = ((data: unknown) => { messages.push(data); queueMicrotask(() => w.dispatchEvent(new w.MessageEvent('message', { data, origin: w.location.origin, source: w }))); }) as typeof w.postMessage;
  const native = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), w.location.href); requests.push({ url: url.href, headers: new Headers(init?.headers), signal: init?.signal });
    if (responder) return responder(url, init);
    if (url.pathname === '/api/auth/session') return json({ user: { id: 'user-a' }, account: { id: 'workspace-a' }, accessToken: 'VERY_SECRET_ACCESS_TOKEN' });
    if (url.pathname === '/backend-api/conversations') return json(url.searchParams.get('is_archived') === 'true' ? { items: [], total: 0 } : { items: [{ id: 'current' }, { id: 'other' }], total: 2 });
    if (url.pathname.includes('/gizmos/')) return json({ items: [], cursor: null });
    return json(raw(url.pathname.split('/').at(-1)!));
  });
  w.fetch = native as typeof fetch;
  const uninstallScan = installScanPageBridge(w);
  const uninstallOld = oldObserver ? installPageObserver(w) : () => {};
  const old = oldObserver ? new PageBridge(w) : null;
  const client = new ScanClient(w, { idleTimeoutMs: 3000 });
  const digest = async (v: string) => Buffer.from(await webcrypto.subtle.digest('SHA-256', new TextEncoder().encode(v))).toString('hex');
  const context: ScanContext = { userKey: await digest('user-a'), workspaceKey: await digest('workspace-a'), identityEpoch: 0, routeEpoch: 0, route: w.location.href };
  cleanups.push(() => { client.destroy(); old?.destroy(); uninstallOld(); uninstallScan(); dom.window.close(); });
  return { w, native, client, context, messages, requests, old };
}

describe('separate MAIN scan protocol and scope boundary', () => {
  it('does not run network requests until a manual run is made; private credentials never cross the bridge', async () => {
    const f = await fixture(); expect(f.requests).toHaveLength(0);
    const saved: string[] = []; const result = await f.client.run(f.context, { onConversation: c => { saved.push(c.id); } });
    expect(result.status).toBe('complete'); expect(saved).toEqual(['current', 'other']);
    const serialized = JSON.stringify(f.messages); expect(serialized).not.toContain('VERY_SECRET_ACCESS_TOKEN'); expect(serialized).not.toContain('workspace-a'); expect(serialized).not.toContain('user-a');
    expect(f.requests.filter(r => r.url.includes('/backend-api/')).every(r => r.headers.get('authorization') === 'Bearer VERY_SECRET_ACCESS_TOKEN')).toBe(true);
    expect(f.requests.every(r => r.url.startsWith('https://chatgpt.com/'))).toBe(true);
  });
  it('scan traffic bypasses the v1.0.6 observer including the currently open conversation', async () => {
    const f = await fixture(undefined, true);
    f.old!.post({ type: 'configure', capture: true, experimental: true });
    const result = await f.client.run(f.context, { onConversation() {} });
    expect(result.succeeded).toBe(2);
    expect(f.messages.filter(m => m.channel === BRIDGE && m.direction === 'page' && m.payload.type === 'conversation')).toHaveLength(0);
    expect(f.messages.filter(m => m.channel === BRIDGE && m.payload.type === 'navigate')).toHaveLength(0);
  });
  it('waits for each content-side persistence acknowledgement before the next mapping', async () => {
    const f = await fixture(); let release!: () => void, seen = 0;
    const gate = new Promise<void>(r => { release = r; });
    const task = f.client.run(f.context, { async onConversation() { seen++; if (seen === 1) await gate; } });
    await vi.waitFor(() => expect(seen).toBe(1)); expect(f.requests.filter(r => r.url.includes('/conversation/'))).toHaveLength(1);
    release(); expect((await task).succeeded).toBe(2);
  });
  it('cancels pending responses on an account boundary and never delivers the late mapping', async () => {
    let release!: () => void;
    const gate = new Promise<void>(r => { release = r; });
    const f = await fixture(async url => {
      if (url.pathname === '/api/auth/session') return json({ user: { id: 'user-a' }, account: { id: 'workspace-a' } });
      if (url.pathname === '/backend-api/conversations') return json({ items: [{ id: 'current' }], total: 1 });
      if (url.pathname.includes('/gizmos/')) return json({ items: [] });
      await gate; return json(raw('current'));
    });
    const saved = vi.fn(); const task = f.client.run(f.context, { onConversation: saved });
    await vi.waitFor(() => expect(f.requests.some(r => r.url.includes('/conversation/'))).toBe(true));
    f.w.postMessage({ channel: BRIDGE, direction: 'page', payload: { type: 'identity', epoch: 1, confirmed: false } }, f.w.location.origin);
    const result = await task; release(); await new Promise(r => setTimeout(r, 10));
    expect(result.status).toBe('cancelled'); expect(result.code).toBe('identity-changed'); expect(saved).not.toHaveBeenCalled(); expect(f.requests.at(-1)!.signal!.aborted).toBe(true);
  });
  it('rejects A→B→A route epochs even when the final URL is unchanged', async () => {
    let release!: () => void; const gate = new Promise<void>(r => { release = r; });
    const f = await fixture(async url => { if (url.pathname === '/api/auth/session') { await gate; return json({ user: { id: 'user-a' }, account: { id: 'workspace-a' } }); } return json({ items: [], total: 0 }); });
    const saved = vi.fn(); const task = f.client.run(f.context, { onConversation: saved });
    await vi.waitFor(() => expect(f.requests).toHaveLength(1));
    f.w.postMessage({ channel: BRIDGE, direction: 'page', payload: { type: 'route', epoch: 2, url: f.context.route } }, f.w.location.origin);
    const result = await task; release(); expect(result.code).toBe('route-changed'); expect(saved).not.toHaveBeenCalled();
  });
  it('does not infer a personal workspace when the session has no account selector', async () => {
    const f = await fixture(() => json({ user: { id: 'user-a' }, accessToken: 'SECRET' }));
    const result = await f.client.run(f.context, { onConversation() {} });
    expect(result.status).toBe('unavailable'); expect(result.code).toBe('workspace-unconfirmed'); expect(f.requests).toHaveLength(1);
  });
  it('accepts a page-observed workspace selector only when its hash matches the expected scope', async () => {
    const f = await fixture(url => url.pathname === '/api/auth/session' ? json({ user: { id: 'user-a' }, accessToken: 'SECRET' }) : json({ items: [], total: 0 }));
    await f.w.fetch('/backend-api/conversations', { headers: { 'chatgpt-account-id': 'workspace-a' } });
    const result = await f.client.run(f.context, { onConversation() {} }); expect(result.status).toBe('complete');
    expect(f.requests.some(r => r.headers.get('chatgpt-account-id') === 'workspace-a')).toBe(true);
  });
  it('cancels a throttled scan during Retry-After without performing the retry', async () => {
    const f = await fixture(url => url.pathname === '/api/auth/session' ? json({ user: { id: 'user-a' }, account: { id: 'workspace-a' } }) : json({}, 429, { 'retry-after': '30' }));
    const controller = abort(); const phases: string[] = [];
    const task = f.client.run(f.context, { signal: controller.signal, onProgress(p) { phases.push(p.phase); if (p.phase === 'backoff') controller.abort(); }, onConversation() {} });
    const result = await task; expect(result.status).toBe('cancelled'); expect(phases).toContain('backoff'); expect(f.requests).toHaveLength(2);
  });
  it('retries an HTTP 429 then resumes the same bounded list request', async () => {
    let requests = 0;
    const f = await fixture(url => { if (url.pathname === '/api/auth/session') return json({ user: { id: 'user-a' }, account: { id: 'workspace-a' } }); if (++requests === 1) return json({}, 429, { 'retry-after': '0' }); return json({ items: [], total: 0 }); });
    const result = await f.client.run({ ...f.context, includeArchived: false, includeProjects: false }, { onConversation() {} });
    expect(result.status).toBe('complete'); expect(requests).toBe(2);
  });
  it('ignores forged correlation/version/context and invalid event envelopes', async () => {
    const f = await fixture();
    f.w.postMessage({ channel: SCAN_CHANNEL, direction: 'client', version: SCAN_VERSION + 1, token: 'forged-token-123456', payload: { type: 'start', requestId: 'forged-request-123456', context: f.context } }, f.w.location.origin);
    await new Promise(r => setTimeout(r, 5)); expect(f.requests).toHaveLength(0);
    expect(isScanEvent({ type: 'conversation', requestId: 'valid-request-123456', sequence: 1, context: f.context, conversation: { id: 'c', nodes: { invalid: {} } } })).toBe(false);
    expect(isScanEvent({ type: 'progress', requestId: 'valid-request-123456', context: f.context, progress: { phase: 'listing', discovered: Infinity } })).toBe(false);
  });
});

describe('bounded and cancellable transport utilities', () => {
  it('rejects a too-large declared response and invalid UTF-8', async () => {
    await expect(boundedJson(json({}, 200, { 'content-length': '99999' }), signal(), 100)).rejects.toThrow('response-size-limit');
    await expect(boundedJson(new Response(new Uint8Array([0xff, 0xfe]), { headers: { 'content-type': 'application/json' } }), signal())).rejects.toThrow();
    await expect(boundedJson(new Response('{}', { headers: { 'content-type': 'text/html' } }), signal())).rejects.toThrow('response-content-type');
  });
  it('bounds Retry-After and supports HTTP dates', () => {
    expect(retryDelay('1000000', 0)).toBe(60_000); expect(retryDelay('0', 0)).toBe(250); expect(retryDelay(null, 2)).toBe(6000);
    expect(retryDelay('Thu, 01 Jan 1970 00:00:03 GMT', 0, 0)).toBe(3000);
  });
  it('cancels retry timers promptly', async () => {
    const controller = abort(); const p = waitForRetry(60_000, controller.signal); controller.abort(); await expect(p).rejects.toMatchObject({ name: 'AbortError' });
  });
});
