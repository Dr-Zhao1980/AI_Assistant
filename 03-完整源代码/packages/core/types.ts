export type DataSource = 'network' | 'dom' | 'import' | 'cache';
export type Role = 'user' | 'assistant' | 'tool' | 'structural';
export interface Attachment { id: string; name: string; kind: string; url?: string; available: boolean; }
export interface MessageNode {
  id: string; messageId: string; parentId: string | null; children: string[];
  role: Role; content: string; contentType: string; createdAt: number; updatedAt: number;
  revision: number; contentHash: string; source: DataSource; confidence: 'authoritative' | 'observed' | 'unknown';
  status: 'complete' | 'streaming' | 'temporary' | 'unavailable';
  attachments: Attachment[]; turnId?: string; hidden?: boolean; missingParent?: boolean;
  bookmark?: boolean; pinned?: boolean; note?: string; tags?: string[]; label?: string;
  annotationsUpdatedAt?: number;
  relation?: 'confirmed' | 'unknown';
  /** Public display metadata only; private analysis records are never retained. */
  channel?: string; reasoning?: string; replyGroupId?: string;
}
export interface Conversation {
  id: string; scope: string; title: string; nodes: Record<string, MessageNode>;
  currentNodeId: string | null; activePath: string[]; updatedAt: number; lastRequestAt: number;
  completeness: 'complete' | 'partial'; source: DataSource; temporary?: boolean;
  readNodeId?: string; recentNodeIds?: string[]; observedDirection?: 'before'|'after';
  /** Local, provisional display order; not a confirmed server branch edge. */
  liveWindowStart?: string; liveWindowAnchor?: string; livePendingIds?: string[]; livePendingAt?: number;
  links?: { conversationId: string; nodeId?: string; kind: 'cross-conversation'; evidence: string }[];
}
export interface Revision { nodeId: string; content: string; contentHash: string; revision: number; updatedAt: number; }
export interface MergeResult { conversation: Conversation; changedNodeIds: string[]; revisions: Revision[]; }
export interface ParseContext { scope: string; source: DataSource; conversationId?: string; observedAt?: number; requestStartedAt?: number; }
export interface ConversationSummary { id: string; scope: string; title: string; updatedAt: number; nodeCount: number; branchCount: number; bytes?: number; completeness: 'complete' | 'partial'; }
export interface Settings {
  theme: 'auto' | 'light' | 'dark'; side: 'left' | 'right'; width: number; collapsed: boolean;
  hideBubble: boolean; bubbleY: number; bubbleOpacity: number; bubbleAutoHide: boolean;
  persistence: boolean; capture: boolean; cacheMode: 'full' | 'outline'; retentionDays: number; maxStorageMB: number;
  experimentalNavigation: boolean; directJumpRevision?:number; allowResync: boolean; scopeLabel: string;
  outline: 'questions' | 'answers' | 'detail'; panelMode: 'overlay' | 'docked' | 'native';
  displayMode?: 'minimized' | 'expanded' | 'timeline';
  timelineRoles?: 'questions' | 'all';
}
export const DEFAULT_SETTINGS: Settings = {
  theme:'auto', side:'right', width:352, collapsed:false, hideBubble:false, bubbleY:0.38, bubbleOpacity:0.88,
  bubbleAutoHide:false, persistence:true, capture:true, cacheMode:'full', retentionDays:180, maxStorageMB:256,
  experimentalNavigation:true, directJumpRevision:2, allowResync:true, scopeLabel:'', outline:'questions', panelMode:'overlay',
  displayMode:'expanded', timelineRoles:'questions'
};
export interface ExportOptions {
  scope: 'current' | 'all' | 'subtree' | 'selected' | 'bookmarks'; nodeId?: string; selectedIds?: string[];
  roles?: Role[]; from?: number; to?: number; title?: string; timestamps?: boolean; includeCode?: boolean;
  includeImages?: boolean; toc?: boolean;
  frontmatter?: boolean; reasoningCallout?: boolean; packageAssets?: boolean; pngScale?: number; pageSize?: 'A4' | 'Letter'; theme?: 'light' | 'dark';
  signal?: AbortSignal; onProgress?: (completed: number, total: number, stage: string) => void;
}
export interface NavigationResult {
  status: 'verified' | 'cancelled' | 'cached' | 'failed'; strategy: string; nodeId: string;
  detail: string; attempts: number; durationMs: number;
}
export interface NavigationAdapter {
  contextKey(): string;
  mounted(): { nodeId?: string; messageId?: string; turnId?: string; element: HTMLElement }[];
  scrollContainer(target?:HTMLElement): HTMLElement;
  nativeToc(node: MessageNode, conversation: Conversation, signal: AbortSignal): Promise<boolean>;
  nativeApi(node: MessageNode, conversation: Conversation, signal: AbortSignal): Promise<boolean>;
  placeholder(node: MessageNode, conversation: Conversation): HTMLElement | null;
  experimental: boolean;
}
