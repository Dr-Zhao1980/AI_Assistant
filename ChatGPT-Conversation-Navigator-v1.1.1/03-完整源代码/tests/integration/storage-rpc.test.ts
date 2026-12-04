import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseConversation } from '../../packages/core';
import { ExtensionStore } from '../../packages/storage/port';
import { gzipSync, gunzipSync, strToU8, strFromU8 } from 'fflate';

const methods = vi.hoisted(() => ({ ready: vi.fn(async () => undefined), saveDelta: vi.fn(async () => undefined), loadConversation: vi.fn(async () => null), importBackup: vi.fn(async () => ({})), setSetting: vi.fn(async () => undefined), deleteConversation: vi.fn(async () => undefined), clearScope: vi.fn(async () => undefined), enforceLimits: vi.fn(async () => ({ deletedIds: [] })), compact: vi.fn(async (_scope: string) => ({ conversations: 2, messages: 30, repairedRows: 4, bytesBefore: 4500, bytesAfter: 4490 })), exportCompressedBackup: vi.fn(async (_scope: string) => { const raw = strToU8(JSON.stringify({ format: 'ccn-backup', version: 1, conversations: [], revisions: [] })); const packed = gzipSync(raw, { mtime: 0 }); return { format: 'ccn-backup-gzip', version: 1, encoding: 'base64', data: btoa(String.fromCharCode(...packed)), bytes: packed.byteLength, originalBytes: raw.byteLength }; }) }));
vi.mock('../../packages/storage/index', () => ({ ConversationStore: class { constructor() { Object.assign(this, methods); } } }));
let listener: (message: any, sender: any, send: (v: any) => void) => unknown;
let sender: any;
let chromeMock: any;
beforeEach(async () => {
  vi.resetModules(); Object.values(methods).forEach(fn => fn.mockClear()); sender = { id: 'test-extension', url: 'https://chatgpt.com/c/c', tab: { id: 1, incognito: false } };
  chromeMock = { extension: { inIncognitoContext: false }, runtime: { id: 'test-extension', getURL: (path: string) => 'chrome-extension://test-extension/' + path, onMessage: { addListener: (fn: typeof listener) => listener = fn }, sendMessage: vi.fn((message: any) => message.type === 'ccn-store' ? new Promise(resolve => listener(message, sender, resolve)) : Promise.resolve()) }, tabs: { query: vi.fn(async () => [{ id: 1 }, { id: 2 }]), sendMessage: vi.fn(async () => undefined), onUpdated: { addListener: vi.fn() } }, commands: { onCommand: { addListener: vi.fn() } } };
  vi.stubGlobal('chrome', chromeMock); await import('../../apps/edge-extension/background');
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
function conversation() { return parseConversation({ id: 'c', current_node: 'a', mapping: { u: { parent: null, message: { id: 'mu', author: { role: 'user' }, content: { parts: ['Private user'] } } }, a: { parent: 'u', message: { id: 'ma', author: { role: 'assistant' }, content: { parts: ['Private answer'] } } } } }, { scope: 'account', source: 'network' })!; }

describe('extension storage RPC boundary', () => {
  it('transports only changed node bodies but retains the full validated active path', async () => {
    const store = new ExtensionStore(), c = conversation(); c.nodes.a.note = 'annotation'; await store.saveDelta(c, ['a']);
    const [saved, ids, revisions] = methods.saveDelta.mock.calls[0] as any; expect(Object.keys(saved.nodes)).toEqual(['a']); expect(saved.activePath).toEqual(['u', 'a']); expect(saved.currentNodeId).toBe('a'); expect(ids).toEqual(['a']); expect(revisions).toEqual([]);
    await Promise.resolve(); expect(chromeMock.tabs.sendMessage).toHaveBeenCalledWith(2, { type: 'ccn-cache-changed', scope: 'account', id: 'c', operation: 'save' }); expect(JSON.stringify(chromeMock.tabs.sendMessage.mock.calls)).not.toContain('Private'); expect(chromeMock.tabs.sendMessage).not.toHaveBeenCalledWith(1, expect.anything());
  });
  it('rejects writes from a private content tab and a private native extension page', async () => {
    const store = new ExtensionStore(); sender.tab.incognito = true; await expect(store.saveDelta(conversation(), ['a'])).rejects.toThrow('隐私窗口');
    sender = { id: 'test-extension', url: 'chrome-extension://test-extension/sidepanel.html' }; chromeMock.extension.inIncognitoContext = true;
    await expect(store.saveDelta(conversation(), ['a'])).rejects.toThrow('隐私窗口'); await expect(store.importBackup({ conversations: [] }, 'account')).rejects.toThrow('隐私窗口'); await expect(store.setSetting('ccn:settings', {})).rejects.toThrow('隐私窗口');
    expect(methods.saveDelta).not.toHaveBeenCalled(); expect(methods.importBackup).not.toHaveBeenCalled(); expect(methods.setSetting).not.toHaveBeenCalled(); await expect(store.loadConversation('account', 'c')).resolves.toBeNull();
  });
  it('routes compaction with its validated scope and notifies other tabs without cached bodies', async () => {
    const result = await new ExtensionStore().compact('account');
    expect(methods.compact).toHaveBeenCalledExactlyOnceWith('account');
    expect(result).toEqual({ conversations: 2, messages: 30, repairedRows: 4, bytesBefore: 4500, bytesAfter: 4490 });
    await Promise.resolve();
    expect(chromeMock.tabs.sendMessage).toHaveBeenCalledWith(2, { type: 'ccn-cache-changed', scope: 'account', id: undefined, operation: 'save' });
    expect(chromeMock.tabs.sendMessage).not.toHaveBeenCalledWith(1, expect.anything());
    expect(JSON.stringify(chromeMock.tabs.sendMessage.mock.calls)).not.toContain('Private');
  });
  it('routes compressed backups from content and native pages as JSON-serializable values', async () => {
    const store = new ExtensionStore(); const contentResult = await store.exportCompressedBackup('account');
    sender = { id: 'test-extension', url: 'chrome-extension://test-extension/sidepanel.html' };
    const nativeResult = await store.exportCompressedBackup('native-account');
    expect(methods.exportCompressedBackup.mock.calls).toEqual([['account'], ['native-account']]);
    for (const result of [contentResult, nativeResult]) {
      expect(JSON.parse(JSON.stringify(result))).toEqual(result);
      expect(result.format).toBe('ccn-backup-gzip'); expect(result.encoding).toBe('base64'); expect(typeof result.data).toBe('string');
      const packed = Uint8Array.from(atob(result.data), value => value.charCodeAt(0)); expect(packed.byteLength).toBe(result.bytes);
      const restored = gunzipSync(packed); expect(restored.byteLength).toBe(result.originalBytes); expect(JSON.parse(strFromU8(restored)).format).toBe('ccn-backup');
    }
    expect(chromeMock.tabs.sendMessage).not.toHaveBeenCalled();
  });
  it('rejects compaction in private content tabs and private native pages before calling the store', async () => {
    const store = new ExtensionStore(); sender.tab.incognito = true; await expect(store.compact('account')).rejects.toThrow('隐私窗口');
    sender = { id: 'test-extension', url: 'chrome-extension://test-extension/sidepanel.html' }; chromeMock.extension.inIncognitoContext = true;
    await expect(store.compact('account')).rejects.toThrow('隐私窗口'); expect(methods.compact).not.toHaveBeenCalled(); expect(chromeMock.tabs.sendMessage).not.toHaveBeenCalled();
  });
  it('rejects invalid scopes for both new methods at the RPC boundary', async () => {
    const store = new ExtensionStore();
    for (const method of ['compact', 'exportCompressedBackup']) for (const scope of [undefined, null, 42, {}, [], '', 'x'.repeat(251)]) {
      await expect(store.rpc(method, [scope])).rejects.toThrow('invalid-scope');
    }
    expect(methods.compact).not.toHaveBeenCalled(); expect(methods.exportCompressedBackup).not.toHaveBeenCalled();
  });
  it('does not accept a forged sender or an unknown storage method', async () => {
    const reply = vi.fn(); listener({ type: 'ccn-store', method: 'ready', args: [] }, { id: 'other', url: sender.url, tab: sender.tab }, reply); expect(reply).not.toHaveBeenCalled();
    await expect(new ExtensionStore().rpc('constructor')).rejects.toThrow('invalid-operation');
  });
});
