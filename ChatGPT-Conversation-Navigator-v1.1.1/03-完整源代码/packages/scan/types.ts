import type { Conversation } from '../core/types';

/** A separate protocol: scan responses never enter the navigation bridge. */
export const SCAN_CHANNEL = 'CCN_SCAN_V110';
export const SCAN_VERSION = 1;
export const SCAN_LIMITS = Object.freeze({
  responseBytes: 32 * 1024 * 1024,
  conversationBytes: 64 * 1024 * 1024,
  conversationNodes: 100_000,
  conversations: 100_000,
  listPages: 2_000,
  mappingPages: 1_000,
  requestTimeoutMs: 45_000,
  ackTimeoutMs: 120_000,
});

export interface ScanContext {
  userKey: string;
  workspaceKey: string;
  identityEpoch: number;
  routeEpoch: number;
  route: string;
  includeArchived?: boolean;
  includeProjects?: boolean;
}
export type ScanPhase = 'session' | 'listing' | 'projects' | 'fetching' | 'backoff' | 'complete' | 'cancelled' | 'error';
export interface ScanProgress {
  phase: ScanPhase;
  discovered: number;
  completed: number;
  succeeded: number;
  failed: number;
  skipped: number;
  pages: number;
  bytes: number;
  retryInMs: number;
  warnings: string[];
}
export interface ScanSummary extends ScanProgress {
  status: 'complete' | 'partial' | 'cancelled' | 'unavailable';
  code: string;
}
export interface ScanCallbacks {
  signal?: AbortSignal;
  onProgress?: (progress: ScanProgress) => void;
  /** Awaiting this callback applies backpressure before the next network read. */
  onConversation: (conversation: Conversation, context: ScanContext) => Promise<void> | void;
}
export interface ScanApi {
  get(path: string, signal: AbortSignal): Promise<unknown>;
  check(): void;
}
export interface ScanEngineOptions {
  signal: AbortSignal;
  includeArchived?: boolean;
  includeProjects?: boolean;
  onProgress?: (progress: ScanProgress) => void;
  onConversation: (conversation: Conversation) => Promise<void> | void;
  /** Only used by deterministic tests; the bridge never accepts these inputs. */
  maxConversations?: number;
}
export type ScanEvent =
  | { type: 'ready'; version: number }
  | { type: 'progress'; requestId: string; context: ScanContext; progress: ScanProgress }
  | { type: 'conversation'; requestId: string; context: ScanContext; sequence: number; conversation: Conversation }
  | { type: 'done'; requestId: string; context: ScanContext; summary: ScanSummary };
export type ScanCommand =
  | { type: 'hello' }
  | { type: 'start'; requestId: string; context: ScanContext }
  | { type: 'cancel'; requestId: string }
  | { type: 'ack'; requestId: string; sequence: number; ok: boolean };

export const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
export const isId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,160}$/.test(v);
export const isNonce = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{16,100}$/.test(v);
export const isCount = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0;
const digest = (v: unknown) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
export function isScanContext(v: unknown): v is ScanContext {
  if (!isRecord(v) || !digest(v.userKey) || !digest(v.workspaceKey) || !isCount(v.identityEpoch) || !isCount(v.routeEpoch) || typeof v.route !== 'string' || v.route.length > 4096) return false;
  try {
    const u = new URL(v.route);
    if (!['https://chatgpt.com', 'https://chat.openai.com'].includes(u.origin)) return false;
  } catch { return false; }
  return (v.includeArchived === undefined || typeof v.includeArchived === 'boolean') && (v.includeProjects === undefined || typeof v.includeProjects === 'boolean');
}
export function sameContext(a: ScanContext, b: ScanContext): boolean {
  return a.userKey === b.userKey && a.workspaceKey === b.workspaceKey && a.identityEpoch === b.identityEpoch && a.routeEpoch === b.routeEpoch && a.route === b.route;
}
export function isProgress(v: unknown): v is ScanProgress {
  return isRecord(v) && ['session', 'listing', 'projects', 'fetching', 'backoff', 'complete', 'cancelled', 'error'].includes(String(v.phase)) &&
    ['discovered', 'completed', 'succeeded', 'failed', 'skipped', 'pages', 'bytes', 'retryInMs'].every(k => isCount(v[k])) &&
    Array.isArray(v.warnings) && v.warnings.length <= 40 && v.warnings.every(x => typeof x === 'string' && /^[a-z0-9-]{1,80}$/.test(x));
}
export function emptyProgress(phase: ScanPhase = 'session'): ScanProgress {
  return { phase, discovered: 0, completed: 0, succeeded: 0, failed: 0, skipped: 0, pages: 0, bytes: 0, retryInMs: 0, warnings: [] };
}
export class ScanError extends Error {
  constructor(readonly code: string, readonly status = 0) { super(code); this.name = 'ScanError'; }
}
export function abortError(): DOMException { return new DOMException('扫描已取消', 'AbortError'); }
export function throwIfAborted(signal: AbortSignal) { if (signal.aborted) throw abortError(); }
export function errorCode(error: unknown): string {
  return error instanceof ScanError ? error.code : error instanceof Error && error.name === 'AbortError' ? 'cancelled' : 'scan-unavailable';
}
