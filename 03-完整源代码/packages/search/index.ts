import type { Conversation, MessageNode, Role } from '../core/types';
import { isVisible } from '../core';

export interface SearchOptions {
  scope?: 'current' | 'conversation' | 'all'; conversationId?: string; activeIds?: Iterable<string>;
  role?: Role; bookmarked?: boolean; limit?: number; fuzzy?: boolean;
}
export interface SearchResult { conversationId: string; convId: string; nodeId: string; snippet: string; score: number; title: string; role: Role; }
type Document = { key: string; conversationId: string; title: string; nodeId: string; role: Role; bookmarked: boolean; body: string; original: string; tokens: Set<string>; stamp: string; };
const normalize = (value: string) => value.normalize('NFKC').toLocaleLowerCase();
function terms(value: string): string[] { return value.match(/[\p{L}\p{N}_]+/gu) || []; }
function tokensFor(value: string): Set<string> {
  const tokens = new Set<string>();
  for (const term of terms(value)) {
    const chars = [...term];
    for (let i = 0; i < chars.length; i++) {
      tokens.add(chars[i]);
      if (i + 1 < chars.length) tokens.add(chars[i] + chars[i + 1]);
      if (i + 2 < chars.length) tokens.add(chars[i] + chars[i + 1] + chars[i + 2]);
    }
  }
  return tokens;
}
function queryTokens(value: string): string[] {
  const out = new Set<string>();
  for (const term of terms(value)) { const chars = [...term], width = Math.min(3, chars.length); for (let i = 0; i <= chars.length - width; i++) out.add(chars.slice(i, i + width).join('')); }
  return [...out];
}
const keyOf = (conversationId: string, nodeId: string) => JSON.stringify([conversationId, nodeId]);

/** Inverted Unicode character-gram index; incremental inserts and updates are O(changed text). */
export class SearchIndex {
  private documents = new Map<string, Document>();
  private postings = new Map<string, Set<string>>();
  private byConversation = new Map<string, Set<string>>();
  private generation = 0;
  private conversationGenerations = new Map<string, number>();
  async updateConversationAsync(conversation: Conversation, changedIds?: string[], signal?: AbortSignal): Promise<void> {
    const ids = changedIds || Object.keys(conversation.nodes), generation = this.generation, conversationGeneration = this.conversationGenerations.get(conversation.id) || 0;
    for (let start = 0; start < ids.length; start += 128) {
      if (signal?.aborted || generation !== this.generation || conversationGeneration !== (this.conversationGenerations.get(conversation.id) || 0)) throw new DOMException('Search indexing cancelled', 'AbortError');
      this.updateConversation(conversation, ids.slice(start, start + 128));
      if (start + 128 < ids.length) await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
  }
  updateConversation(conversation: Conversation, changedIds?: string[]): void {
    const ids = changedIds || Object.keys(conversation.nodes);
    for (const id of ids) {
      const node = conversation.nodes[id], key = keyOf(conversation.id, id);
      if (!isVisible(node)) { this.removeDocument(key); continue; }
      const stamp = `${node.contentHash}|${node.note || ''}|${node.tags?.join('\u0001') || ''}|${node.label || ''}|${node.bookmark}|${node.attachments.map(a => a.name).join('\u0001')}`;
      const old = this.documents.get(key); if (old?.stamp === stamp) { old.title = conversation.title; continue; }
      this.removeDocument(key);
      const original = [node.content, node.note || '', node.label || '', ...(node.tags || []), ...node.attachments.map(a => a.name)].filter(Boolean).join('\n');
      const body = normalize(original), tokens = tokensFor(body);
      const doc: Document = { key, conversationId: conversation.id, title: conversation.title, nodeId: id, role: node.role, bookmarked: !!node.bookmark, body, original, tokens, stamp };
      this.documents.set(key, doc);
      if (!this.byConversation.has(conversation.id)) this.byConversation.set(conversation.id, new Set());
      this.byConversation.get(conversation.id)!.add(key);
      for (const token of tokens) { if (!this.postings.has(token)) this.postings.set(token, new Set()); this.postings.get(token)!.add(key); }
    }
  }
  private removeDocument(key: string): void {
    const old = this.documents.get(key); if (!old) return;
    for (const token of old.tokens) { const posting = this.postings.get(token); posting?.delete(key); if (!posting?.size) this.postings.delete(token); }
    this.byConversation.get(old.conversationId)?.delete(key); this.documents.delete(key);
  }
  removeConversation(conversationId: string): void { this.conversationGenerations.set(conversationId, (this.conversationGenerations.get(conversationId) || 0) + 1); for (const key of this.byConversation.get(conversationId) || []) this.removeDocument(key); this.byConversation.delete(conversationId); }
  clear(): void { this.generation++; this.documents.clear(); this.postings.clear(); this.byConversation.clear(); this.conversationGenerations.clear(); }
  get size(): number { return this.documents.size; }
  search(query: string, options: SearchOptions = {}): SearchResult[] {
    const q = normalize(query.trim()).slice(0, 1000); if (!q) return [];
    const exactPhrase = q.length > 1 && q.startsWith('"') && q.endsWith('"'); const phrase = exactPhrase ? q.slice(1, -1) : q;
    const words = exactPhrase ? [phrase] : terms(phrase); const grams = queryTokens(phrase);
    if (!words.length) return [];
    const active = options.activeIds ? new Set(options.activeIds) : null;
    const allowed = (d: Document): boolean => (!options.conversationId || options.scope === 'all' || d.conversationId === options.conversationId)
      && (options.scope !== 'current' || !active || active.has(d.nodeId)) && (!options.role || d.role === options.role) && (!options.bookmarked || d.bookmarked);
    let keys: Set<string>;
    if (options.fuzzy && !exactPhrase) {
      keys = new Set(); for (const gram of grams) for (const key of this.postings.get(gram) || []) keys.add(key);
    } else {
      const lists = grams.map(t => this.postings.get(t) || new Set<string>()).sort((a, b) => a.size - b.size);
      keys = new Set(lists[0] || []);
      for (const list of lists.slice(1)) for (const key of keys) if (!list.has(key)) keys.delete(key);
    }
    const results: SearchResult[] = [];
    for (const key of keys) {
      const d = this.documents.get(key)!; if (!allowed(d)) continue;
      const exact = words.every(word => d.body.includes(word));
      const matches = grams.filter(t => d.tokens.has(t)).length, ratio = matches / Math.max(1, grams.length);
      if (!exact && (!options.fuzzy || exactPhrase || ratio < 0.45)) continue;
      const at = Math.max(0, d.body.indexOf(words.find(w => d.body.includes(w)) || phrase));
      const start = Math.max(0, at - 50), end = Math.min(d.original.length, at + 180);
      results.push({ conversationId: d.conversationId, convId: d.conversationId, nodeId: d.nodeId, title: d.title, role: d.role,
        snippet: `${start ? '…' : ''}${d.original.slice(start, end).replace(/\s+/g, ' ')}${end < d.original.length ? '…' : ''}`,
        score: (exact ? 100 : ratio * 60) + (d.body.includes(phrase) ? 20 : 0) + (d.bookmarked ? 5 : 0) - Math.min(10, d.body.length / 100_000) });
    }
    return results.sort((a, b) => b.score - a.score || a.conversationId.localeCompare(b.conversationId) || a.nodeId.localeCompare(b.nodeId)).slice(0, Math.max(1, Math.min(1000, options.limit || 100)));
  }
}
