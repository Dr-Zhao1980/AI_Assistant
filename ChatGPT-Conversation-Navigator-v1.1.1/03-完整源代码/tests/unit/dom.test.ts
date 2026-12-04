// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DomCollector } from '../../packages/adapters/dom';
import { mergeConversation, parseConversation } from '../../packages/core';
import type { Conversation } from '../../packages/core';

const collectors: DomCollector[] = [];
const turn = (id: string, body: string) => `<div data-message-author-role="assistant" data-message-id="${id}"><div class="markdown">${body}</div></div>`;
beforeEach(() => { window.history.replaceState({}, '', '/c/dom-conversation'); document.body.innerHTML = `<main>${turn('message-a', 'First')}${turn('message-b', 'Second')}</main>`; Object.defineProperty(document, 'hidden', { configurable: true, value: false }); });
afterEach(() => { for (const c of collectors.splice(0)) c.destroy(); vi.restoreAllMocks(); document.body.replaceChildren(); });
const mutations = async () => { await Promise.resolve(); await Promise.resolve(); };
function collect() { const snapshots: Conversation[] = []; const c = new DomCollector(v => snapshots.push(v), () => 'scope'); collectors.push(c); c.flush(); return { c, snapshots }; }

describe('bounded incremental DOM observations', () => {
  it('retains unchanged mounted identities when only a new tail is dirty', async () => {
    const { c, snapshots } = collect(); document.querySelector('main')!.insertAdjacentHTML('beforeend', turn('message-next', 'Third')); await mutations(); c.flush();
    const latest = snapshots.at(-1)!; expect(Object.keys(latest.nodes)).toEqual(['message-next']); expect(latest.activePath).toEqual(['message-a', 'message-b', 'message-next']);
    const base = parseConversation({ id: 'dom-conversation', current_node: 'b', mapping: { a: { parent: null, message: { id: 'message-a', author: { role: 'user' }, content: { parts: ['First'] } } }, b: { parent: 'a', message: { id: 'message-b', author: { role: 'assistant' }, content: { parts: ['Second'] } } } } }, { scope: 'scope', source: 'network', requestStartedAt: 1 })!;
    const out = mergeConversation(base, latest).conversation; expect(out.activePath).toEqual(['a', 'b', 'message-next']); expect(out.nodes['message-next'].relation).toBe('unknown'); expect(out.nodes['message-next'].parentId).toBeNull();
  });
  it('does not query main on each token when the observed root remains connected', async () => {
    const { c, snapshots } = collect(); const body = document.querySelector('[data-message-id="message-b"] .markdown')!; const lookup = vi.spyOn(document, 'querySelector');
    body.firstChild!.textContent = 'Second streaming token'; await mutations(); c.flush(); expect(lookup.mock.calls.filter(([q]) => q === 'main')).toHaveLength(0); expect(Object.keys(snapshots.at(-1)!.nodes)).toEqual(['message-b']);
  });
  it('reattaches when main is replaced and removes unmounted identities', async () => {
    const { c, snapshots } = collect(); document.querySelector('main')!.outerHTML = `<main>${turn('replacement', 'Replacement')}</main>`; await mutations(); c.flush(); expect(snapshots.at(-1)!.activePath).toEqual(['replacement']);
  });
  it('retains all 600 observed mounted identities', () => {
    document.querySelector('main')!.innerHTML = Array.from({ length: 600 }, (_, i) => turn('m' + i, String(i))).join(''); const { snapshots } = collect(); expect(snapshots[0].activePath).toHaveLength(600); expect(snapshots[0].activePath.at(-1)).toBe('m599'); expect(Object.keys(snapshots[0].nodes)).toHaveLength(600);
  });
});
