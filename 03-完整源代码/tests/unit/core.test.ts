import { describe, expect, it } from 'vitest';
import { branchLeaves, contentHash, diffText, getPath, LRUCache, mergeConversation, parseConversation, parseConversationDelta, sanitizeUrl, subtreeIds } from '../../packages/core';
import type { Conversation } from '../../packages/core';

const epoch = 1_800_000_000_000;
function raw(ids: string[], head = ids.at(-1), overrides: Record<string, any> = {}) {
  const mapping: Record<string, any> = {};
  ids.forEach((id, i) => mapping[id] = { id, parent: i ? ids[i - 1] : null, children: i + 1 < ids.length ? [ids[i + 1]] : [], message: { id: `message-${id}`, author: { role: i % 2 ? 'assistant' : 'user' }, content: { content_type: 'text', parts: ['继续'] }, create_time: epoch / 1000, update_time: epoch / 1000, ...(overrides[id] || {}) } });
  return { conversation_id: 'conversation', title: '测试对话', current_node: head, mapping };
}
function parse(value: unknown, request = epoch): Conversation { return parseConversation(value, { scope: 'account-a:workspace-1', source: 'network', observedAt: request, requestStartedAt: request })!; }

describe('conversation parser and graph', () => {
  it('extracts canonical current path and preserves distinct repeated messages', () => {
    const c = parse(raw(['a', 'b', 'c', 'd'])); expect(c.activePath).toEqual(['a', 'b', 'c', 'd']); expect(Object.keys(c.nodes)).toHaveLength(4); expect(c.nodes.b.parentId).toBe('a');
  });
  it('never stores hidden instructions or private reasoning', () => {
    const c = parse(raw(['root', 'u', 'reason', 'a'], 'a', { root: { author: { role: 'system' }, content: { parts: ['secret system'] } }, reason: { author: { role: 'assistant' }, channel: 'analysis', content: { parts: ['private thinking'] } }, u: { author: { role: 'user' } }, a: { author: { role: 'assistant' } } }));
    expect(JSON.stringify(c)).not.toContain('secret system'); expect(JSON.stringify(c)).not.toContain('private thinking'); expect(c.activePath).toEqual(['u', 'a']); expect(c.nodes.reason.parentId).toBe('u');
  });
  it('requires explicit public visibility for raw tool responses', () => {
    const c = parse(raw(['u', 'tool', 'public'], 'public', { tool: { author: { role: 'tool' }, content: { parts: ['not public'] } }, public: { author: { role: 'tool' }, metadata: { is_user_visible: true }, content: { parts: ['visible result'] } } }));
    expect(c.nodes.tool.content).toBe(''); expect(c.nodes.public.content).toBe('visible result');
  });
  it('repairs cycles and marks unknown relation without recursion', () => {
    const r = raw(['a', 'b', 'c']); r.mapping.a.parent = 'c'; const c = parse(r); expect(getPath(c).length).toBeLessThanOrEqual(3); expect(Object.values(c.nodes).some(n => n.relation === 'unknown')).toBe(true);
  });
  it('marks missing parents and later fills them', () => {
    const r = raw(['b']); r.mapping.b.parent = 'a'; const c = parse(r); expect(c.nodes.b.missingParent).toBe(true);
    const added = parse(raw(['a', 'b']), epoch + 1); const merged = mergeConversation(c, added).conversation; expect(merged.nodes.b.missingParent).toBe(false); expect(getPath(merged)).toEqual(['a', 'b']);
  });
  it('preserves an old long tail when editing an early message', () => {
    const original = parse(raw(['a', 'b', 'c', 'd', 'e', 'f'])); const edited = parse(raw(['a', 'b', 'c2', 'd2']), epoch + 1);
    const merged = mergeConversation(original, edited).conversation; expect(Object.keys(merged.nodes)).toHaveLength(8); expect(merged.nodes.b.children.sort()).toEqual(['c', 'c2']); expect(merged.activePath).toEqual(['a', 'b', 'c2', 'd2']); expect(branchLeaves(merged).sort()).toEqual(['d2', 'f']);
  });
  it('retains regeneration siblings and supports continuing an old branch', () => {
    let c = parse(raw(['u', 'a'])); for (let i = 2; i <= 4; i++) c = mergeConversation(c, parse(raw(['u', `a${i}`]), epoch + i)).conversation;
    c = mergeConversation(c, parse(raw(['u', 'a', 'u2', 'next']), epoch + 10)).conversation;
    expect(c.nodes.u.children).toHaveLength(4); expect(c.activePath.at(-1)).toBe('next'); expect(branchLeaves(c)).toHaveLength(4);
  });
  it('does not let delayed responses change the head or newer content', () => {
    let c = parse(raw(['u', 'a2']), epoch + 20); c.nodes.u.content = 'new user'; c.nodes.u.contentHash = contentHash(c.nodes.u.content);
    const out = mergeConversation(c, parse(raw(['u', 'a']), epoch + 1)).conversation; expect(out.currentNodeId).toBe('a2'); expect(out.nodes.a).toBeDefined(); expect(out.nodes.u.content).toBe('new user');
  });
  it('rejects merges across account, workspace, or conversation boundaries', () => {
    const a = parse(raw(['u'])), b = parse(raw(['u'])); b.scope = 'account-b'; expect(() => mergeConversation(a, b)).toThrow(/boundaries/); b.scope = a.scope; b.id = 'other'; expect(() => mergeConversation(a, b)).toThrow(/boundaries/);
  });
  it('never replaces authoritative history with a partial DOM viewport', () => {
    const c = parse(raw(['u', 'a', 'u2', 'a2'])); const partial = parseConversation({ ...c, nodes: { a: { ...c.nodes.a, content: '继' } }, activePath: ['a'], currentNodeId: 'a', completeness: 'partial' }, { scope: c.scope, source: 'dom', observedAt: epoch + 10, requestStartedAt: epoch + 10 })!;
    const merged = mergeConversation(c, partial).conversation; expect(merged.activePath).toEqual(['u', 'a', 'u2', 'a2']); expect(merged.nodes.a.content).toBe('继续');
  });
  it('matches DOM message IDs to canonical node IDs without text matching', () => {
    const c = parse(raw(['u', 'a'])); const incoming = parseConversation({ ...c, nodes: { 'message-a': { ...c.nodes.a, id: 'message-a', parentId: null, source: 'dom', relation: 'unknown', content: 'partial' } }, activePath: ['message-a'], currentNodeId: 'message-a', completeness: 'partial' }, { scope: c.scope, source: 'dom', observedAt: epoch + 20 })!;
    const merged = mergeConversation(c, incoming).conversation; expect(Object.keys(merged.nodes)).toEqual(['u', 'a']); expect(merged.nodes.a.parentId).toBe('u'); expect(merged.nodes.a.content).toBe('继续');
  });
  it('appends an observed live tail without inventing a confirmed parent', () => {
    const c = parse(raw(['u', 'a'])); const d = { ...c.nodes.a, id: 'new', messageId: 'new-message', parentId: null, children: [], source: 'dom' as const, confidence: 'observed' as const, relation: 'unknown' as const, content: 'new turn' };
    const incoming = parseConversation({ ...c, nodes: { a: c.nodes.a, new: d }, currentNodeId: 'new', activePath: ['a', 'new'], completeness: 'partial' }, { scope: c.scope, source: 'dom', observedAt: epoch + 1, requestStartedAt: epoch + 1 })!;
    const out = mergeConversation(c, incoming).conversation; expect(out.activePath).toEqual(['u', 'a', 'new']); expect(out.nodes.new.parentId).toBeNull(); expect(out.nodes.new.relation).toBe('unknown');
  });
  it('reconciles a temporary node using its stable message identity', () => {
    const c = parse(raw(['u', 'temp:a'])); c.nodes['temp:a'].status = 'temporary'; c.nodes['temp:a'].messageId = 'stable'; c.nodes['temp:a'].note = 'keep note';
    const next = parse(raw(['u', 'official']), epoch + 1); next.nodes.official.messageId = 'stable'; const out = mergeConversation(c, next).conversation;
    expect(out.nodes['temp:a'].hidden).toBe(true); expect(out.nodes.official.note).toBe('keep note'); expect(out.activePath).toEqual(['u', 'official']);
  });
  it('does not save a revision for every streamed chunk but captures completed version', () => {
    const c = parse(raw(['u', 'a'])); c.nodes.a.status = 'streaming'; const next = parse(raw(['u', 'a'], 'a', { a: { content: { parts: ['继续回答'] }, update_time: (epoch + 20) / 1000 } }), epoch + 20);
    let result = mergeConversation(c, next); expect(result.revisions).toHaveLength(0); const changed = parse(raw(['u', 'a'], 'a', { a: { content: { parts: ['完成版本修改'] }, update_time: (epoch + 30) / 1000 } }), epoch + 30);
    result = mergeConversation(result.conversation, changed); expect(result.revisions[0].content).toBe('继续回答'); expect(result.conversation.nodes.a.revision).toBe(3);
  });
  it('retains explicit cross-conversation evidence and never guesses links', () => {
    const r = { ...raw(['u']), forked_from_conversation_id: 'previous', forked_from_node_id: 'n' }; const c = parse(r); expect(c.links?.[0].conversationId).toBe('previous'); expect(parse(raw(['u'])).links).toEqual([]);
  });
  it('accepts export wrappers while overriding untrusted namespace', () => { const c = parse(raw(['u'])); c.scope = 'forged-account'; const restored = parseConversation({ format: 'ccn-conversation', conversation: c }, { scope: 'chosen-account', source: 'import' })!; expect(restored.scope).toBe('chosen-account'); });
  it('strips dangerous URLs and credential-bearing attachment URLs', () => { expect(sanitizeUrl('javascript:alert(1)')).toBeUndefined(); expect(sanitizeUrl('https://example.com/file?token=secret')).toBeUndefined(); expect(sanitizeUrl('https://u:p@example.com/')).toBeUndefined(); expect(sanitizeUrl('https://example.com/read?q=topic')).toBe('https://example.com/read?q=topic'); });
  it('ignores prototype pollution keys', () => { const r = JSON.parse('{"id":"test","current_node":"__proto__","mapping":{"__proto__":{"message":{"author":{"role":"user"},"content":{"parts":["bad"]}}}}}'); const c = parse(r); expect(Object.keys(c.nodes)).toHaveLength(0); expect(({} as any).bad).toBeUndefined(); });
  it('validates sparse persistence delta while retaining full path metadata', () => { const c = parse(raw(['a', 'b', 'c'])); const delta = parseConversationDelta({ ...c, nodes: { b: c.nodes.b } }, { scope: c.scope, source: 'cache' })!; expect(delta.currentNodeId).toBe('c'); expect(delta.activePath).toEqual(['a', 'b', 'c']); expect(Object.keys(delta.nodes)).toEqual(['b']); });
  it('handles a 10000-node chain iteratively', () => { const c = parse(raw(Array.from({ length: 10_000 }, (_, i) => `n${i}`))); expect(c.activePath).toHaveLength(10_000); expect(branchLeaves(c)).toEqual(['n9999']); expect(subtreeIds(c, 'n9500')).toHaveLength(500); });
  it('extends an existing 160-node conversation to 10000 nodes without losing old branches', () => {
    const initial = parse(raw(Array.from({ length: 160 }, (_, i) => `n${i}`))); initial.nodes.n20.note = 'preserve annotation';
    const history = parse(raw(['n0', 'old-branch']), epoch + 1); let c = mergeConversation(initial, history).conversation;
    const full = parse(raw(Array.from({ length: 10_000 }, (_, i) => `n${i}`)), epoch + 2); c = mergeConversation(c, full).conversation;
    expect(Object.keys(c.nodes)).toHaveLength(10_001); expect(c.activePath).toHaveLength(10_000); expect(c.nodes.n20.note).toBe('preserve annotation'); expect(branchLeaves(c).sort()).toEqual(['n9999', 'old-branch']);
  });
  it('rejects a new node edge that would close a cycle through an existing orphan', () => {
    const initial = raw(['b']); initial.mapping.b.parent = 'a'; const c = parse(initial);
    const next = raw(['a']); next.mapping.a.parent = 'b'; const out = mergeConversation(c, parse(next, epoch + 1)).conversation;
    expect(out.nodes.a.parentId).toBeNull(); expect(out.nodes.a.relation).toBe('unknown'); expect(out.nodes.b.parentId).toBe('a'); expect(getPath(out, 'b')).toEqual(['a', 'b']);
  });
  it('adds a reverse-ordered chain and closes waiting references without recursion', () => {
    const initial = parse(raw(['base'])), data = raw(Array.from({ length: 1000 }, (_, i) => `r${i}`)); data.mapping.r0.parent = 'base';
    data.mapping = Object.fromEntries(Object.entries(data.mapping).reverse()); const c = mergeConversation(initial, parse(data, epoch + 1)).conversation;
    expect(getPath(c, 'r999')).toHaveLength(1001); expect(c.currentNodeId).toBe('r999'); expect(c.activePath).toHaveLength(1001); expect(c.nodes.r0.parentId).toBe('base'); expect(Object.values(c.nodes).every(n => !n.missingParent)).toBe(true);
  });
  it('uses unchanged mounted message identities to attach a sparse DOM live-tail observation', () => {
    const c = parse(raw(['u', 'a'])); const fresh = { ...c.nodes.a, id: 'message-next', messageId: 'message-next', parentId: null, children: [], source: 'dom' as const, confidence: 'observed' as const, relation: 'unknown' as const };
    const incoming: Conversation = { ...c, nodes: { 'message-next': fresh }, currentNodeId: 'message-next', activePath: ['message-u', 'message-a', 'message-next'], source: 'dom', completeness: 'partial', lastRequestAt: epoch + 1 };
    const out = mergeConversation(c, incoming).conversation; expect(out.activePath).toEqual(['u', 'a', 'message-next']); expect(out.nodes['message-next'].parentId).toBeNull(); expect(Object.keys(out.nodes)).toHaveLength(3);
  });
  it('creates a bounded line diff and an LRU cache', () => { expect(diffText('a\nb', 'a\nc').filter(p => p.type !== 'equal').map(p => p.type).sort()).toEqual(['delete', 'insert']); expect(diffText('a\n'.repeat(1000), 'b\n'.repeat(1000)).length).toBeLessThan(5); const cache = new LRUCache<string, number>(2); cache.set('a', 1); cache.set('b', 2); cache.get('a'); cache.set('c', 3); expect(cache.get('b')).toBeUndefined(); expect(cache.size).toBe(2); });
});
