import { afterEach, describe, expect, it, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import { webcrypto } from 'node:crypto';
import { allowedDownloadURL, installResourcePageBridge, normalizeFileId, ResourceClient, validResourceContext, type ResourceContext } from '../../packages/scan/resources';
import { installPageObserver } from '../../packages/adapters/page-world';
import { BRIDGE, PageBridge } from '../../packages/adapters/bridge';

const cleanups: (() => void)[] = [];
afterEach(() => { for (const fn of cleanups.splice(0)) fn(); });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const imageBytes = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
const signedURL = 'https://sdmntprfixture.oaiusercontent.com/generated.png?sig=PRIVATE_SIGNED_URL';
async function fixture(options: { responder?: (url: URL, init?: RequestInit) => Response | Promise<Response>; observer?: boolean; lateBridge?: boolean } = {}) {
  const dom = new JSDOM('<!doctype html><main></main>', { url: 'https://chatgpt.com/c/current' });
  const w = dom.window as unknown as Window & typeof globalThis;
  Object.defineProperty(w, 'crypto', { value: webcrypto, configurable: true }); Object.assign(w, { Headers, Request, Response });
  const messages: unknown[] = [], requests: { url: string; init?: RequestInit; headers: Headers }[] = [];
  w.postMessage = ((data: unknown) => { messages.push(data); queueMicrotask(() => w.dispatchEvent(new w.MessageEvent('message', { data, origin: w.location.origin, source: w }))); }) as typeof w.postMessage;
  w.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(String(input), w.location.href); requests.push({ url: u.href, init, headers: new Headers(init?.headers) });
    if (options.responder) return options.responder(u, init);
    if (u.pathname === '/api/auth/session') return json({ user: { id: 'user' }, account: { id: 'workspace' }, accessToken: 'SUPER_PRIVATE_TOKEN' });
    if (u.pathname.startsWith('/backend-api/files/download/')) return json({ status: 'success', download_url: signedURL });
    return new Response(imageBytes, { headers: { 'content-type': 'image/png' } });
  }) as typeof fetch;
  let uninstall = options.lateBridge ? () => {} : installResourcePageBridge(w);
  const uninstallObserver = options.observer ? installPageObserver(w) : () => {}, old = options.observer ? new PageBridge(w) : null;
  const client = new ResourceClient(w);
  if (options.lateBridge) { await Promise.resolve(); uninstall = installResourcePageBridge(w); }
  const hash = async (s: string) => Buffer.from(await webcrypto.subtle.digest('SHA-256', new TextEncoder().encode(s))).toString('hex');
  const userKey = await hash('user'), workspaceKey = await hash('workspace');
  const context: ResourceContext = { userKey, workspaceKey, route: w.location.href, routeEpoch: 0, identityEpoch: 0, conversationId: 'current', scope: 'account:' + userKey + ':' + workspaceKey };
  cleanups.push(() => { client.destroy(); old?.destroy(); uninstallObserver(); uninstall(); dom.window.close(); });
  return { w, client, context, messages, requests };
}

describe('fixed same-origin resource resolver', () => {
  it('accepts file-service and sediment pointers, rejecting traversal/arbitrary URLs', () => {
    expect(normalizeFileId('sediment://file_abc123')).toBe('file_abc123'); expect(normalizeFileId('file-service://file-ABC123')).toBe('file-ABC123');
    expect(normalizeFileId('https://chatgpt.com/backend-api/files/download/file-abc?inline=false')).toBe('file-abc');
    for (const bad of ['../../api/auth/session', 'https://evil.example/file-abc', 'sediment://../file_abc', 'file-abc/other', 'other-file']) expect(normalizeFileId(bad)).toBeNull();
    expect(allowedDownloadURL('http://127.0.0.1/secrets')).toBeNull(); expect(allowedDownloadURL('https://evil.example/image.png')).toBeNull();
    expect(allowedDownloadURL('https://oaisdmntprtest.blob.core.windows.net/object?sig=x')).not.toBeNull();
  });
  it('only returns bounded bytes/MIME and never bridges raw credentials or signed URLs', async () => {
    const f = await fixture({ observer: true }); const result = await f.client.resolveFile('file-service://file-test', f.context);
    expect(result?.mime).toBe('image/png'); expect([...result!.bytes]).toEqual([...imageBytes]); expect(f.requests).toHaveLength(3);
    expect(f.requests[1].url).toBe('https://chatgpt.com/backend-api/files/download/file-test?post_id=&inline=false');
    expect(f.requests[1].headers.get('authorization')).toBe('Bearer SUPER_PRIVATE_TOKEN'); expect(f.requests[1].headers.get('chatgpt-account-id')).toBe('workspace');
    expect(f.requests[2].headers.get('authorization')).toBeNull(); expect(f.requests[2].headers.get('chatgpt-account-id')).toBeNull();
    expect(f.requests[2].init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', method: 'GET' });
    const wire = JSON.stringify(f.messages); expect(wire).not.toContain('SUPER_PRIVATE_TOKEN'); expect(wire).not.toContain('PRIVATE_SIGNED_URL'); expect(wire).not.toContain('"workspace"');
    expect((f.messages as any[]).filter(m => m.channel === BRIDGE && m.direction === 'page' && m.payload.type === 'conversation')).toHaveLength(0);
  });
  it('does not permit a different account scope to borrow the current credentials', async () => {
    const f = await fixture(); const other = { ...f.context, scope: 'account:' + '0'.repeat(64) + ':' + f.context.workspaceKey };
    expect(validResourceContext(other)).toBe(false); expect(await f.client.resolveFile('file-test', other)).toBeNull(); expect(f.requests).toHaveLength(0);
    const mismatched = { ...f.context, userKey: '1'.repeat(64), scope: 'account:' + '1'.repeat(64) + ':' + f.context.workspaceKey };
    expect(await f.client.resolveFile('file-test', mismatched)).toBeNull(); expect(f.requests).toHaveLength(1);
  });
  it('repeats the handshake when ISOLATED starts before the MAIN bridge', async () => {
    const f = await fixture({ lateBridge: true }); const result = await f.client.resolveFile('file-test', f.context);
    expect(result?.mime).toBe('image/png'); expect(f.requests).toHaveLength(3);
  });
  it('rejects metadata pointing to a non-OpenAI host without requesting that URL', async () => {
    const f = await fixture({ responder: u => u.pathname === '/api/auth/session' ? json({ user: { id: 'user' }, account: { id: 'workspace' } }) : json({ status: 'success', download_url: 'https://evil.example/image.png' }) });
    expect(await f.client.resolveFile('file_test', f.context)).toBeNull(); expect(f.requests).toHaveLength(2);
  });
  it('rejects login failures and unconfirmed workspace instead of assuming personal scope', async () => {
    const f = await fixture({ responder: () => json({ user: { id: 'user' } }) }); expect(await f.client.resolveFile('file_test', f.context)).toBeNull(); expect(f.requests).toHaveLength(1);
  });
  it('treats CORS/download failure as unavailable without leaking the signed URL', async () => {
    const f = await fixture({ responder: u => { if (u.pathname === '/api/auth/session') return json({ user: { id: 'user' }, account: { id: 'workspace' } }); if (u.hostname === 'chatgpt.com') return json({ download_url: signedURL }); throw new TypeError('Failed to fetch: ' + signedURL); } });
    expect(await f.client.resolveFile('file_test', f.context)).toBeNull(); expect(JSON.stringify(f.messages)).not.toContain('PRIVATE_SIGNED_URL');
  });
  it('cancels an in-flight download and ignores a late response', async () => {
    let release!: () => void; const gate = new Promise<void>(r => { release = r; });
    const f = await fixture({ responder: async u => { if (u.pathname === '/api/auth/session') return json({ user: { id: 'user' }, account: { id: 'workspace' } }); if (u.hostname === 'chatgpt.com') return json({ download_url: signedURL }); await gate; return new Response(imageBytes, { headers: { 'content-type': 'image/png' } }); } });
    const controller = new AbortController(); const task = f.client.resolveFile('file_test', f.context, controller.signal);
    await vi.waitFor(() => expect(f.requests).toHaveLength(3)); controller.abort(); expect(await task).toBeNull(); release(); await new Promise(r => setTimeout(r, 10));
    expect(f.requests[2].init?.signal?.aborted).toBe(true); expect((f.messages as any[]).filter(m => m.payload?.ok === true)).toHaveLength(0);
  });
  it('invalidates a pending request immediately on account or route epochs', async () => {
    let release!: () => void; const gate = new Promise<void>(r => { release = r; });
    const f = await fixture({ responder: async () => { await gate; return json({ user: { id: 'user' }, account: { id: 'workspace' } }); } });
    const task = f.client.resolveFile('file_test', f.context); await vi.waitFor(() => expect(f.requests).toHaveLength(1));
    f.w.postMessage({ channel: BRIDGE, direction: 'page', payload: { type: 'identity', epoch: 1, confirmed: false } }, f.w.location.origin);
    expect(await task).toBeNull(); release(); await new Promise(r => setTimeout(r, 10)); expect(f.requests).toHaveLength(1);
  });
  it.each(['text/html', 'image/svg+xml', 'application/javascript'])('rejects active resource MIME %s', async mime => {
    const f = await fixture({ responder: u => u.pathname === '/api/auth/session' ? json({ user: { id: 'user' }, account: { id: 'workspace' } }) : u.hostname === 'chatgpt.com' ? json({ download_url: signedURL }) : new Response('<script>test</script>', { headers: { 'content-type': mime } }) });
    expect(await f.client.resolveFile('file_test', f.context)).toBeNull();
  });
  it('rejects oversized response headers before allocating the body', async () => {
    const f = await fixture({ responder: u => u.pathname === '/api/auth/session' ? json({ user: { id: 'user' }, account: { id: 'workspace' } }) : u.hostname === 'chatgpt.com' ? json({ download_url: signedURL }) : new Response(imageBytes, { headers: { 'content-type': 'image/png', 'content-length': String(31 * 1024 * 1024) } }) });
    expect(await f.client.resolveFile('file_test', f.context)).toBeNull();
  });
  it('recognizes raster signatures when the signed CDN uses application/octet-stream', async () => {
    const f = await fixture({ responder: u => u.pathname === '/api/auth/session' ? json({ user: { id: 'user' }, account: { id: 'workspace' } }) : u.hostname === 'chatgpt.com' ? json({ download_url: signedURL }) : new Response(imageBytes, { headers: { 'content-type': 'application/octet-stream' } }) });
    const result = await f.client.resolveFile('file_test', f.context); expect(result?.mime).toBe('image/png'); expect([...result!.bytes]).toEqual([...imageBytes]);
  });
});
