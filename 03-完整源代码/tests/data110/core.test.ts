import { describe, expect, it } from 'vitest';
import { branchLeaves, contentHash, mergeConversation, parseConversation } from '../../packages/core';
import { groupConversationTurns, projectVisibleGraph } from '../../packages/core/views';
import type { Conversation } from '../../packages/core/types';

const epoch = 1_800_000_000_000;
function record(role: string, content: string, parent: string | null | undefined, id?: string, channel?: string): any {
  return { ...(parent !== undefined ? { parent } : {}), message: { id, author: { role }, content: { content_type: 'text', parts: [content] }, create_time: epoch / 1000, update_time: epoch / 1000, ...(channel ? { channel } : {}) } };
}
function parse(mapping: any, head: string, request = epoch): Conversation {
  return parseConversation({ id: 'c', current_node: head, mapping }, { scope: 'account-a', source: 'network', observedAt: request, requestStartedAt: request })!;
}

describe('v1.1.0 authoritative topology and read-only turn projection', () => {
  it('does not attach an explicit root using a stale children hint', () => {
    const u = record('user', 'prompt', null), a = record('assistant', 'answer', 'u'), other = record('user', 'separate root', null);
    a.children = ['other']; const c = parse({ u, a, other }, 'a');
    expect(c.nodes.other.parentId).toBeNull(); expect(c.nodes.a.children).toEqual([]);
  });
  it('repairs a missing parent from one unambiguous child declaration', () => {
    const u = { ...record('user', 'prompt', null), children: ['a'] }, a = record('assistant', 'answer', undefined);
    const c = parse({ u, a }, 'a'); expect(c.nodes.a.parentId).toBe('u'); expect(c.activePath).toEqual(['u', 'a']);
    const both = parse({ u, x: { ...record('user', 'other', null), children: ['a'] }, a }, 'a');
    expect(both.nodes.a.parentId).toBeNull();
  });
  it('resolves only unique message-UUID parent and child aliases', () => {
    const c = parse({ rootKey: { ...record('user', 'prompt', null, 'message-root'), children: ['message-answer'] }, answerKey: record('assistant', 'answer', 'message-root', 'message-answer') }, 'answerKey');
    expect(c.nodes.answerKey.parentId).toBe('rootKey'); expect(c.activePath).toEqual(['rootKey', 'answerKey']);
    const ambiguous = parse({ a: record('user', 'a', null, 'same'), b: record('user', 'b', null, 'same'), c: record('assistant', 'c', 'same', 'final') }, 'c');
    expect(ambiguous.nodes.c.parentId).toBe('same'); expect(ambiguous.nodes.c.missingParent).toBe(true); expect(ambiguous.completeness).toBe('partial');
  });
  it('does not let DOM wrong edges or truncated text overwrite a complete tree', () => {
    const c = parse({ u: record('user', 'question', null, 'u'), a: record('assistant', 'full answer', 'u', 'a'), u2: record('user', 'next', 'a', 'u2'), a2: record('assistant', 'next answer', 'u2', 'a2') }, 'a2');
    const d = parseConversation({ ...c, currentNodeId: 'a', activePath: ['a'], completeness: 'partial', nodes: { a: { ...c.nodes.a, parentId: 'u2', children: ['u'], content: 'f', turnId: 'native-key', relation: 'confirmed' } } }, { scope: c.scope, source: 'dom', observedAt: epoch + 1, requestStartedAt: epoch + 1 })!;
    const result = mergeConversation(c, d).conversation;
    expect(result.nodes.a.parentId).toBe('u'); expect(result.nodes.a.children).toEqual(['u2']); expect(result.nodes.a.content).toBe('full answer'); expect(result.nodes.a.turnId).toBe('native-key'); expect(result.activePath).toEqual(['u', 'a', 'u2', 'a2']); expect(branchLeaves(result)).toEqual(['a2']);
  });
  it('keeps canonical IDs and resolves a legitimate new authoritative root', () => {
    const c = parse({ u: record('user', 'u', null, 'u'), a: record('assistant', 'a', 'u', 'a') }, 'a');
    const changed = parse({ u: record('user', 'u', null, 'u'), a: record('assistant', 'a', null, 'a') }, 'a', epoch + 10);
    const result = mergeConversation(c, changed).conversation;
    expect(result.nodes.a.parentId).toBeNull(); expect(result.nodes.u.children).toEqual([]); expect(Object.keys(result.nodes)).toEqual(['u', 'a']);
  });
  it('projects a long linear chain through hidden structural records as one branch', () => {
    const mapping: any = {}; let parent: string | null = null;
    for (let i = 0; i < 100; i++) { const id = `n${i}`; mapping[id] = record(i % 3 === 1 ? 'system' : i % 3 === 0 ? 'user' : 'assistant', i % 3 === 1 ? 'do not export' : `visible ${i}`, parent, id); parent = id; }
    const c = parse(mapping, 'n99'); const graph = projectVisibleGraph(c);
    expect(graph.leaves).toEqual(['n99']); expect(graph.parentById.get('n2')).toBe('n0'); expect(JSON.stringify(c)).not.toContain('do not export');
  });
  it('retains real forks and selected ancestors without duplicating shared prefixes', () => {
    const c = parse({ u: record('user', 'u', null), h: record('system', 'hidden', 'u'), a: record('assistant', 'first', 'h'), b: record('assistant', 'regenerated', 'h'), next: record('user', 'continued', 'a') }, 'next');
    const graph = projectVisibleGraph(c); expect(graph.childrenById.get('u')?.sort()).toEqual(['a', 'b']); expect(graph.leaves.sort()).toEqual(['b', 'next']); expect(graph.branchIdByNode.get('next')).toBe('branch:a');
    const selection = projectVisibleGraph(c, ['u', 'next']); expect(selection.parentById.get('next')).toBe('u'); expect(selection.leaves).toEqual(['next']);
  });
  it('groups public commentary and final segments without merging regeneration siblings', () => {
    const c = parse({ u: record('user', 'q', null), comment: record('assistant', 'progress', 'u', 'm-comment', 'commentary'), final: record('assistant', 'result', 'comment', 'm-final', 'final'), regenerated: record('assistant', 'other answer', 'u', 'm-other', 'final') }, 'final');
    const before = JSON.stringify(c), groups = groupConversationTurns(c);
    expect(groups).toHaveLength(2); expect(groups[1].nodeIds).toEqual(['comment', 'final']); expect(groups[1].content).toBe('progress\n\nresult');
    expect(groupConversationTurns(c, ['u', 'final', 'regenerated'])).toHaveLength(3); expect(JSON.stringify(c)).toBe(before);
  });
  it('groups explicitly identical native turns but not unmarked assistant records', () => {
    const c = parse({ u: record('user', 'q', null), first: record('assistant', 'part1', 'u'), second: record('assistant', 'part2', 'first') }, 'second');
    expect(groupConversationTurns(c)).toHaveLength(3); c.nodes.first.turnId = c.nodes.second.turnId = 'native-turn'; expect(groupConversationTurns(c)).toHaveLength(2);
  });
  it('keeps public reasoning recaps while excluding private analysis and hidden recaps', () => {
    const publicRecap = record('assistant', '公开摘要：先定义边界', 'u'); publicRecap.message.content.content_type = 'reasoning_recap';
    const secret = record('assistant', 'PRIVATE_CHAIN_DO_NOT_KEEP', 'recap', undefined, 'analysis');
    const privateRecap = record('assistant', 'PRIVATE_RECAP_DO_NOT_KEEP', 'secret'); privateRecap.message.content.content_type = 'reasoning_recap'; privateRecap.message.metadata = { is_hidden: true };
    const c = parse({ u: record('user', 'q', null), recap: publicRecap, secret, privateRecap, a: record('assistant', '最终答案', 'privateRecap') }, 'a');
    expect(c.nodes.a.reasoning).toBe('公开摘要：先定义边界'); expect(c.activePath).toEqual(['u', 'a']); expect(JSON.stringify(c)).not.toContain('PRIVATE_');
    const restored = parseConversation(c, { scope: 'restored', source: 'import' })!; expect(restored.nodes.a.reasoning).toBe(c.nodes.a.reasoning);
  });
  it('preserves meaningful reasoning-only and equal-length attachment updates', () => {
    const c = parse({ u: record('user', 'q', null), a: record('assistant', 'answer', 'u') }, 'a');
    c.nodes.a.attachments = [{ id: 'x', name: 'before.png', kind: 'image/png', available: false }];
    const next = structuredClone(c); next.lastRequestAt++; next.nodes.a.reasoning = '公开摘要'; next.nodes.a.attachments[0].name = 'after.png';
    const result = mergeConversation(c, next); expect(result.changedNodeIds).toContain('a'); expect(result.conversation.nodes.a.reasoning).toBe('公开摘要'); expect(result.conversation.nodes.a.attachments[0].name).toBe('after.png');
  });
  it('keeps the core direct-navigation identifiers unchanged on projection', () => {
    const c = parse({ u: record('user', 'q', null, 'uuid-user'), a: record('assistant', 'a', 'u', 'uuid-answer') }, 'a'); c.nodes.u.turnId = 'uuid-native-turn'; const snapshot = structuredClone(c);
    projectVisibleGraph(c); groupConversationTurns(c); expect(c).toEqual(snapshot); expect(c.nodes.u.contentHash).toBe(contentHash('q'));
  });
});
