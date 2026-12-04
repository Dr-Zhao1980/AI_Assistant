import { isVisible } from './index';
import type { Conversation, MessageNode, Role } from './types';

/** A non-mutating projection. Structural/omitted records remain in the stored graph. */
export interface VisibleGraph {
  parentById: Map<string, string | null>;
  childrenById: Map<string, string[]>;
  roots: string[];
  leaves: string[];
  /** A stable segment id: shared prefix is `main`, each fork starts at its real child UUID. */
  branchIdByNode: Map<string, string>;
}
export function projectVisibleGraph(conversation: Conversation, selectedIds?: Iterable<string>): VisibleGraph {
  const nodes = conversation.nodes;
  const allowed = new Set(selectedIds ? [...selectedIds].filter(id => isVisible(nodes[id])) : Object.keys(nodes).filter(id => isVisible(nodes[id])));
  const parentById = new Map<string, string | null>();
  const childrenById = new Map<string, string[]>();
  const nearest = new Map<string, string | null>();
  const roots: string[] = [];
  for (const id of allowed) childrenById.set(id, []);
  for (const id of allowed) {
    let at = nodes[id].parentId;
    const path: string[] = [], seen = new Set<string>([id]);
    while (at && nodes[at] && !allowed.has(at) && !nearest.has(at) && !seen.has(at)) {
      seen.add(at); path.push(at); at = nodes[at].parentId;
    }
    const parent = at && !seen.has(at) && nodes[at] ? (allowed.has(at) ? at : nearest.get(at) || null) : null;
    for (const skipped of path) nearest.set(skipped, parent);
    parentById.set(id, parent === id ? null : parent);
  }
  for (const [id, parent] of parentById) {
    if (parent && childrenById.has(parent)) childrenById.get(parent)!.push(id);
    else roots.push(id);
  }
  // Mapping insertion order can differ from the server's declared child order.
  // Creation time, with id as a final tie break, keeps equally-aged branches stable.
  const order = (a: string, b: string) => nodes[a].createdAt - nodes[b].createdAt || a.localeCompare(b);
  roots.sort(order);
  for (const list of childrenById.values()) list.sort(order);
  const leaves = [...allowed].filter(id => !childrenById.get(id)?.length);
  const branchIdByNode = new Map<string, string>();
  const stack = roots.map(id => ({ id, branch: roots.length > 1 ? `branch:${id}` : 'main' })).reverse();
  while (stack.length) {
    const { id, branch } = stack.pop()!;
    if (branchIdByNode.has(id)) continue;
    branchIdByNode.set(id, branch);
    const children = childrenById.get(id) || [];
    for (let i = children.length - 1; i >= 0; i--) stack.push({ id: children[i], branch: children.length > 1 ? `branch:${children[i]}` : branch });
  }
  return { parentById, childrenById, roots, leaves, branchIdByNode };
}

export interface ConversationTurn {
  id: string;
  nodeIds: string[];
  messageIds: string[];
  role: Role;
  content: string;
  reasoning: string;
  createdAt: number;
  updatedAt: number;
  branchId: string;
}
/**
 * Read-only display/export grouping. All canonical node IDs and parent edges survive.
 * Consecutive assistant records join only with a confirmed path and explicit turn
 * evidence, or a public commentary -> final sequence. Regeneration siblings never join.
 */
export function groupConversationTurns(conversation: Conversation, ids: string[] = conversation.activePath): ConversationTurn[] {
  const graph = projectVisibleGraph(conversation);
  const groups: ConversationTurn[] = [];
  let previous: MessageNode | undefined;
  for (const id of ids) {
    const node = conversation.nodes[id];
    if (!isVisible(node)) continue;
    const last = groups.at(-1);
    const sameTurn = !!previous && (
      !!node.replyGroupId && node.replyGroupId === previous.replyGroupId ||
      !!node.turnId && node.turnId === previous.turnId ||
      previous.channel === 'commentary' && (!node.channel || ['final', 'commentary'].includes(node.channel))
    );
    const combine = last && node.role === 'assistant' && previous?.role === 'assistant' && graph.parentById.get(id) === previous.id && sameTurn;
    if (combine) {
      last.nodeIds.push(id); last.messageIds.push(node.messageId); last.content += `${last.content && node.content ? '\n\n' : ''}${node.content}`;
      if (node.reasoning && !last.reasoning.includes(node.reasoning)) last.reasoning += `${last.reasoning ? '\n\n' : ''}${node.reasoning}`;
      last.updatedAt = Math.max(last.updatedAt, node.updatedAt);
    } else groups.push({ id, nodeIds: [id], messageIds: [node.messageId], role: node.role, content: node.content, reasoning: node.reasoning || '', createdAt: node.createdAt, updatedAt: node.updatedAt, branchId: graph.branchIdByNode.get(id) || 'main' });
    previous = node;
  }
  return groups;
}
