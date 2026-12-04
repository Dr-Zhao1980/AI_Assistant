import { contentHash } from '../core';
import type { MessageNode } from '../core/types';

const scalarKeys = ['id', 'messageId', 'parentId', 'role', 'contentType', 'createdAt', 'updatedAt', 'revision', 'source', 'confidence', 'status', 'turnId', 'hidden', 'missingParent', 'bookmark', 'pinned', 'note', 'label', 'annotationsUpdatedAt', 'relation', 'channel', 'replyGroupId'] as const;
function stringsEqual(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  if (a === b) return true;
  if ((a?.length || 0) !== (b?.length || 0)) return false;
  return !a?.some((value, i) => value !== b?.[i]);
}
/** Collision-safe final comparison; hashes are only an acceleration hint. */
export function sameNode(a: MessageNode, b: MessageNode): boolean {
  if (a.content !== b.content || a.reasoning !== b.reasoning) return false;
  for (const key of scalarKeys) if (a[key] !== b[key]) return false;
  if (!stringsEqual(a.children, b.children) || !stringsEqual(a.tags, b.tags) || a.attachments.length !== b.attachments.length) return false;
  return a.attachments.every((x, i) => { const y = b.attachments[i]; return x.id === y.id && x.name === y.name && x.kind === y.kind && x.url === y.url && x.available === y.available; });
}
/** Stable node hash excludes no semantic fields and never serializes a conversation. */
export function nodeFingerprint(node: MessageNode): string {
  const scalars = scalarKeys.map(key => node[key] === undefined ? null : node[key]);
  return contentHash(JSON.stringify([scalars, node.children, node.tags || [], node.attachments, contentHash(node.content), node.reasoning ? contentHash(node.reasoning) : '']));
}
export function encodeStoredNode(node: MessageNode): { hash: string; bytes: number } {
  return { hash: nodeFingerprint(node), bytes: new TextEncoder().encode(JSON.stringify(node)).byteLength };
}
