// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NavigatorRuntime } from '../../packages/ui/runtime';
import { NavigatorUI } from '../../packages/ui';
import { DEFAULT_SETTINGS, parseConversation } from '../../packages/core';
import type { StorePort } from '../../packages/storage/port';

const runtimes: NavigatorRuntime[] = []; const interfaces: NavigatorUI[] = [];
function deferred<T>() { let resolve!: (v: T) => void; const promise = new Promise<T>(r => resolve = r); return { promise, resolve }; }
function mockStore(): StorePort { return { ready: vi.fn(async () => undefined), loadConversation: vi.fn(async () => null), listConversations: vi.fn(async () => []), saveDelta: vi.fn(async () => undefined), deleteConversation: vi.fn(async () => undefined), clearScope: vi.fn(async () => undefined), getSetting: vi.fn(async (_k, fallback) => fallback), setSetting: vi.fn(async () => undefined), exportBackup: vi.fn(async () => ({})), compact:vi.fn(async () => ({conversations:0,messages:0,repairedRows:0,bytesBefore:0,bytesAfter:0})),exportCompressedBackup:vi.fn(async () => ({format:'ccn-backup-gzip' as const,version:1 as const,encoding:'base64' as const,data:'',bytes:0,originalBytes:0})), importBackup: vi.fn(async () => ({})), stats: vi.fn(async () => ({ conversations: 0, messages: 0, branches: 0, bytes: 0 })), enforceLimits: vi.fn(async () => undefined), revisions: vi.fn(async () => []), close: vi.fn() }; }
function conversation(id = 'live', scope = 'account') { return parseConversation({ id, title: id, current_node: 'u', mapping: { u: { parent: null, message: { id: 'message-u', author: { role: 'user' }, content: { parts: [id + ' private body'] } } } } }, { scope, source: 'network' })!; }
function runtime(store = mockStore()) { const r = new NavigatorRuntime('userscript', store); runtimes.push(r); const a = r as any; a.scope = 'account'; a.settings = { ...DEFAULT_SETTINGS }; return { r, a, store }; }
beforeEach(() => { window.history.replaceState({}, '', '/c/live'); document.body.innerHTML = '<main></main>'; vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} }); vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} })); });
afterEach(async () => { runtimes.forEach(r => r.destroy()); runtimes.length = 0; interfaces.forEach(u => u.destroy()); interfaces.length = 0; await Promise.resolve(); vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

describe('runtime persistence and scope races', () => {
  it('rechecks duplicate installation after awaiting storage', async () => {
    const store = mockStore(), ready = deferred<void>(); vi.mocked(store.ready).mockReturnValue(ready.promise);
    const { r, a } = runtime(store); const start = r.start(); const marker = document.createElement('div'); marker.dataset.ccnRoot = 'true'; document.body.append(marker); ready.resolve(); await start;
    expect(a.disposed).toBe(true); expect(a.ui).toBeNull(); expect(store.close).toHaveBeenCalled(); expect(document.querySelectorAll('[data-ccn-root]')).toHaveLength(1);
  });
  it('does not execute queued writes after persistence is disabled', async () => {
    const { r, a, store } = runtime(), gate = deferred<void>(), c = conversation(); a.current = c; a.writeChain = gate.promise; a.schedule(c, ['u']); const flushing = a.flush();
    await r.action('settings', { persistence: false }); gate.resolve(); await flushing; expect(store.saveDelta).not.toHaveBeenCalled();
  });
  it('outline-only future writes omit full bodies and revision payloads', async () => {
    const { a, store } = runtime(), c = conversation(); c.nodes.u.content = '长正文'.repeat(300); a.settings.cacheMode = 'outline'; a.schedule(c, ['u'], [{ nodeId: 'u', content: '旧完整正文', contentHash: 'h', revision: 1, updatedAt: Date.now() }]); await a.flush();
    const [saved, ids, revisions] = vi.mocked(store.saveDelta).mock.calls[0]; expect(saved.nodes.u.content.length).toBe(240); expect(saved.nodes.u.status).toBe('unavailable'); expect(ids).toEqual(['u']); expect(revisions).toEqual([]); expect(c.nodes.u.content.length).toBeGreaterThan(240);
  });
  it('enforces limits after ordinary writes at most once per minute and protects the current snapshot', async () => {
    const { a, store } = runtime(), c = conversation(); a.schedule(c, ['u']); await a.flush(); a.schedule(c, ['u']); await a.flush();
    expect(store.enforceLimits).toHaveBeenCalledTimes(1); expect(store.enforceLimits).toHaveBeenCalledWith('account', expect.objectContaining({ protectedConversationId: 'live' }));
    a.lastLimitCheck.set('account', Date.now() - 61000); a.schedule(c, ['u']); await a.flush(); expect(store.enforceLimits).toHaveBeenCalledTimes(2);
  });
  it('pauses further scope writes if the protected current snapshot exceeds the budget', async () => {
    const { a, store } = runtime(), c = conversation(); vi.mocked(store.enforceLimits).mockResolvedValue({ overBudget: true, deletedIds: [] }); a.schedule(c, ['u']); await a.flush(); a.schedule(c, ['u']); await a.flush();
    expect(store.saveDelta).toHaveBeenCalledTimes(1); expect(a.status).toContain('后续写入暂停');
  });
  it('blocks native-sidepanel persistence in a globally incognito extension context', async () => {
    vi.stubGlobal('chrome', { extension: { inIncognitoContext: true } }); const store = mockStore(), r = new NavigatorRuntime('native', store); runtimes.push(r); const a = r as any; a.scope = 'account'; a.settings = { ...DEFAULT_SETTINGS }; a.nativeIncognito = false;
    a.schedule(conversation(), ['u']); await a.flush(); expect(store.saveDelta).not.toHaveBeenCalled();
  });
  it('does not show a cache result from a scope that changed during the read', async () => {
    const { r, a, store } = runtime(), loaded = deferred<any>(); vi.mocked(store.loadConversation).mockReturnValue(loaded.promise); const opening = r.action('open-cache', 'cached'); a.scope = 'other-account'; a.routeVersion++; loaded.resolve(conversation('cached')); await opening; expect(a.current).toBeNull(); expect(a.index.size).toBe(0);
  });
  it('does not insert an old-scope cached document after asynchronous search loading', async () => {
    const { r, a, store } = runtime(), loaded = deferred<any>(); vi.mocked(store.listConversations).mockResolvedValue([{ id: 'cached', scope: 'account', title: 'cached', updatedAt: 1, nodeCount: 1, branchCount: 1, completeness: 'complete' }]); vi.mocked(store.loadConversation).mockReturnValue(loaded.promise);
    const searching = r.action('search', { scope: 'all', query: 'private' }); await new Promise(r => setTimeout(r, 0)); a.scope = 'other-account'; a.index.clear(); loaded.resolve(conversation('cached')); expect(await searching).toEqual([]); expect(a.index.size).toBe(0);
  });
  it('keeps local historical preview open when live page data arrives', async () => {
    const { a } = runtime(); a.settings.persistence = false; const historic = conversation('historical'); a.current = historic; a.localViewId = historic.id; await a.ingest(conversation('live')); expect(a.current.id).toBe('historical'); expect(a.lru.get('account|live')?.id).toBe('live');
  });
  it('honors cache-deletion broadcasts and drops queued stale work', () => {
    const { a } = runtime(), c = conversation(); a.current = c; a.lru.set('account|live', c); a.index.updateConversation(c); a.schedule(c, ['u']); a.cacheChanged('account', 'live', 'delete'); expect(a.current).toBeNull(); expect(a.index.size).toBe(0); expect(a.pending.size).toBe(0); expect(a.lru.get('account|live')).toBeUndefined();
  });
});

describe('UI isolation of cached and searched messages', () => {
  function ui() { const model = { conversation: conversation(), settings: { ...DEFAULT_SETTINGS }, status: '', scope: 'account', scopeStatus: 'account', selectedNodeId: 'u', platform: 'userscript' as const }; const action = vi.fn(async () => undefined); const u = new NavigatorUI(model, action); interfaces.push(u); return { u, a: u as any, model, action }; }
  it('clears old search snippets, dialogs and selections on account change', () => {
    const { u, a, model } = ui(); a.queryInput.value = 'private'; a.rows = [{ id: 'old', snippet: 'OLD_SECRET_SNIPPET' }]; u.selected.add('old'); a.renderRows(); u.showMessage(model.conversation.nodes.u);
    u.update({ ...model, scope: 'other', conversation: conversation('new', 'other') }); expect(a.queryInput.value).toBe(''); expect(u.selected.size).toBe(0); expect(u.root.querySelector('.modal')).toBeNull(); expect(u.root.textContent).not.toContain('OLD_SECRET_SNIPPET');
  });
  it('does not attach current-conversation annotations to foreign results with the same node ID', () => {
    const { u, a, action } = ui(); a.queryInput.value = 'foreign'; a.rows = [{ id: 'u', conversationId: 'foreign', snippet: 'Foreign body' }]; a.renderRows();
    expect(u.root.querySelector('.selection')?.hasAttribute('disabled')).toBe(true); expect(u.root.querySelector('.item-star')).toBeNull(); expect(u.root.querySelector('.item.current')).toBeNull(); (u.root.querySelector('.item') as HTMLElement).click(); expect(action).toHaveBeenCalledWith('navigate', expect.objectContaining({ conversationId: 'foreign', nodeId: 'u' }));
  });
});
