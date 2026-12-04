import { BRIDGE, isPageEvent } from '../adapters/bridge';
import { SCAN_CHANNEL, SCAN_VERSION, emptyProgress, isCount, isNonce, isProgress, isRecord, isScanContext, sameContext, type ScanCallbacks, type ScanCommand, type ScanContext, type ScanEvent, type ScanSummary } from './types';

/** Reuses the strict v1.0.6 bounded conversation validator, without emitting a
 * navigation PageEvent or modifying its channel/listeners. */
export function isScanEvent(value: unknown): value is ScanEvent {
  if (!isRecord(value)) return false;
  if (value.type === 'ready') return value.version === SCAN_VERSION;
  if (!isNonce(value.requestId) || !isScanContext(value.context)) return false;
  if (value.type === 'progress') return isProgress(value.progress);
  if (value.type === 'done') return isProgress(value.summary) && ['complete', 'partial', 'cancelled', 'unavailable'].includes(String((value.summary as unknown as Record<string, unknown>).status)) && /^[a-z0-9-]{1,80}$/.test(String((value.summary as unknown as Record<string, unknown>).code));
  if (value.type !== 'conversation' || !isCount(value.sequence) || value.sequence === 0) return false;
  const c = value.context;
  return isPageEvent({ type: 'conversation', conversation: value.conversation, route: c.route, routeEpoch: c.routeEpoch, startedAt: Date.now(), context: { epoch: c.identityEpoch, userKey: c.userKey, workspaceKey: c.workspaceKey, confirmed: true } });
}

type Run = {
  requestId: string;
  context: ScanContext;
  callbacks: ScanCallbacks;
  sequence: number;
  processing: boolean;
  progress: ReturnType<typeof emptyProgress>;
  timer: ReturnType<typeof setTimeout>;
  finish: (result: ScanSummary) => void;
};

export class ScanClient {
  private readonly token: string;
  private active: Run | null = null;
  private destroyed = false;
  private ready = false;
  constructor(private readonly target: Window = window, private readonly options: { idleTimeoutMs?: number } = {}) {
    this.token = target.crypto.randomUUID();
    target.addEventListener('message', this.bound);
    this.post({ type: 'hello' });
  }
  private post(payload: ScanCommand) {
    if (!this.destroyed) this.target.postMessage({ channel: SCAN_CHANNEL, direction: 'client', version: SCAN_VERSION, token: this.token, payload }, this.target.location.origin);
  }
  private refresh(run: Run) {
    clearTimeout(run.timer);
    run.timer = setTimeout(() => { if (this.active === run) this.cancel('bridge-timeout'); }, this.options.idleTimeoutMs ?? 150_000);
  }
  private bound = (event: MessageEvent) => {
    if (this.destroyed || event.source !== this.target || event.origin !== this.target.location.origin || !isRecord(event.data)) return;
    const m = event.data;
    // Existing page observation only cancels a scan on a proven scope/route
    // boundary. It is never used to fabricate a scan conversation.
    if (m.channel === BRIDGE && m.direction === 'page' && isRecord(m.payload)) {
      const p = m.payload, run = this.active;
      if (run && p.type === 'route' && isCount(p.epoch) && p.epoch !== run.context.routeEpoch) this.cancel('route-changed');
      if (run && p.type === 'identity' && isCount(p.epoch) && (p.epoch !== run.context.identityEpoch || p.confirmed === true && (p.userKey !== run.context.userKey || p.workspaceKey !== run.context.workspaceKey))) this.cancel('identity-changed');
      return;
    }
    if (m.channel !== SCAN_CHANNEL || m.direction !== 'page' || m.version !== SCAN_VERSION || m.token !== this.token || !isScanEvent(m.payload)) return;
    const data = m.payload;
    if (data.type === 'ready') { this.ready = true; return; }
    const run = this.active;
    if (!run || data.requestId !== run.requestId || !sameContext(data.context, run.context)) return;
    this.refresh(run);
    if (this.target.location.href !== run.context.route) { this.cancel('route-changed'); return; }
    if (data.type === 'progress') {
      run.progress = data.progress;
      try { run.callbacks.onProgress?.(data.progress); } catch { /* UI failure cannot invent a stored result. */ }
    } else if (data.type === 'done') run.finish(data.summary);
    else if (data.type === 'conversation') {
      if (data.sequence !== run.sequence + 1 || run.processing) return;
      run.processing = true;
      void Promise.resolve().then(() => {
        if (this.active !== run || run.callbacks.signal?.aborted || this.target.location.href !== run.context.route) return false;
        return Promise.resolve(run.callbacks.onConversation(data.conversation, run.context)).then(() => true);
      }).then(ok => {
        if (this.active !== run) return;
        run.processing = false;
        if (!ok) { this.cancel('consumer-cancelled'); return; }
        run.sequence = data.sequence;
        this.post({ type: 'ack', requestId: run.requestId, sequence: data.sequence, ok: true });
      }).catch(() => {
        if (this.active !== run) return;
        run.processing = false;
        this.post({ type: 'ack', requestId: run.requestId, sequence: data.sequence, ok: false });
        this.cancel('consumer-failed');
      });
    }
  };
  run(context: ScanContext, callbacks: ScanCallbacks): Promise<ScanSummary> {
    if (this.destroyed || !isScanContext(context) || context.route !== this.target.location.href) return Promise.resolve({ ...emptyProgress('error'), status: 'unavailable', code: 'invalid-context' });
    if (this.active) return Promise.resolve({ ...emptyProgress('error'), status: 'unavailable', code: 'scan-busy' });
    if (callbacks.signal?.aborted) return Promise.resolve({ ...emptyProgress('cancelled'), status: 'cancelled', code: 'cancelled' });
    const requestId = this.target.crypto.randomUUID();
    const captured = { ...context };
    return new Promise(resolve => {
      let finished = false;
      const abort = () => this.cancel('cancelled');
      const finish = (result: ScanSummary) => {
        if (finished) return; finished = true;
        const run = this.active;
        if (run?.requestId === requestId) { clearTimeout(run.timer); this.active = null; }
        callbacks.signal?.removeEventListener('abort', abort);
        resolve(result);
      };
      this.active = { requestId, context: captured, callbacks, finish, sequence: 0, processing: false, progress: emptyProgress(), timer: setTimeout(() => this.cancel('bridge-unavailable'), this.ready ? (this.options.idleTimeoutMs ?? 150_000) : 5000) };
      callbacks.signal?.addEventListener('abort', abort, { once: true });
      if (!this.ready) this.post({ type: 'hello' });
      this.post({ type: 'start', requestId, context: captured });
      if (callbacks.signal?.aborted) abort();
    });
  }
  cancel(code = 'cancelled') {
    const run = this.active;
    if (!run) return;
    this.post({ type: 'cancel', requestId: run.requestId });
    const safe = /^[a-z0-9-]{1,80}$/.test(code) ? code : 'cancelled';
    run.finish({ ...run.progress, phase: 'cancelled', status: 'cancelled', code: safe });
  }
  destroy() {
    if (this.destroyed) return;
    this.cancel('disposed');
    this.destroyed = true;
    this.target.removeEventListener('message', this.bound);
  }
}
