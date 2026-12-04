import { messageRole } from '../adapters/navigation';
import type { Conversation, MessageNode, NavigationAdapter, NavigationResult } from '../core/types';

export interface NavigationProgress {
  stage: 'requested' | 'seeking' | 'mounted' | 'verifying' | 'verified' | 'fallback';
  strategy: string; attempts: number; detail: string;
}
export interface NavigationTuning {
  timeoutMs?: number; nativeTimeoutMs?: number; /** Ignored legacy option. */ maxSteps?: number; settleMs?: number;
  stableMs?: number; verificationMs?: number;
}
interface Run { controller: AbortController; context: string; started: number; attempts: number; }
type Mounted = ReturnType<NavigationAdapter['mounted']>[number];
const abortError = () => new DOMException('Navigation cancelled', 'AbortError');
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(abortError()); return; }
    const done = () => { signal.removeEventListener('abort', abort); resolve(); };
    const timer = setTimeout(done, ms);
    const abort = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); reject(abortError()); };
    signal.addEventListener('abort', abort, { once: true });
  });
}

/** Race non-cancellable page callbacks without permitting late callbacks to pass verification. */
async function bounded<T>(work: Promise<T>, ms: number, signal: AbortSignal): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  try {
    return await Promise.race([work, new Promise<T>((_, reject) => {
      onAbort = () => reject(abortError());
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
      timer = setTimeout(() => reject(new Error('Navigation strategy timeout')), ms);
    })]);
  } finally {
    if (timer) clearTimeout(timer);
    if (onAbort) signal.removeEventListener('abort', onAbort);
  }
}

export function viewport(container: HTMLElement): { top: number; bottom: number; height: number } {
  const win = container.ownerDocument.defaultView!;
  const doc = container.ownerDocument;
  if (container === doc.scrollingElement || container === doc.documentElement || container === doc.body) {
    return { top: 0, bottom: win.innerHeight, height: win.innerHeight };
  }
  const rect = container.getBoundingClientRect();
  const top = Math.max(0, rect.top);
  const bottom = Math.min(win.innerHeight, rect.bottom);
  return { top, bottom, height: Math.max(0, bottom - top) };
}
function rendered(element: HTMLElement): boolean {
  if (!element.isConnected || element.closest('[inert],[aria-hidden="true"]')) return false;
  const style = element.ownerDocument.defaultView!.getComputedStyle(element);
  if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity || 1) === 0) return false;
  const rect = element.getBoundingClientRect();
  return rect.height > 0 && rect.width > 0;
}

/** Final identity verification never uses text, ordinal, a substring ID or an estimated coordinate. */
export function matchesNode(item: Mounted, node: MessageNode, conversation: Conversation): boolean {
  const explicitRole = messageRole(item.element);
  if (explicitRole && explicitRole !== node.role) return false;
  const identities = new Set([node.id, node.messageId].filter(Boolean));
  if (item.messageId) return identities.has(item.messageId); // Explicit disagreement must never fall through to turnId.
  if (item.nodeId && item.nodeId === node.id) return true;
  // A turn is often a user/assistant pair. It is admissible only if this saved node
  // owns the turn uniquely AND the DOM has an explicit matching role.
  if (!item.turnId || !node.turnId || item.turnId !== node.turnId || explicitRole !== node.role) return false;
  const sameRoleOwners = Object.values(conversation.nodes).filter(n => n &&
    !n.hidden && n.turnId === node.turnId && n.role === node.role);
  return sameRoleOwners.length === 1 && sameRoleOwners[0].id === node.id;
}

export class NavigationEngine {
  private run: Run | null = null;
  private readonly options: Required<NavigationTuning>;
  private disposed = false;
  private readonly release = (event: Event) => {
    if (!this.run) return;
    const path = event.composedPath?.() || [];
    if (path.some(p => p instanceof Element &&
      (p.matches('[data-ccn-root],#ccn-root,#ccn-host') || p.getAttribute('data-ccn-ui') === 'true'))) return;
    if (event.type === 'keydown') {
      const key = (event as KeyboardEvent).key;
      if (!['ArrowUp','ArrowDown','PageUp','PageDown','Home','End',' ','Escape'].includes(key)) return;
      const target = event.target as Element | null;
      if (target?.closest('input,textarea,[contenteditable="true"]') && key !== 'Escape') return;
    }
    this.cancel('用户手动操作已取消跳转');
  };
  constructor(private readonly adapter: NavigationAdapter, tuning: NavigationTuning = {}) {
    this.options = { timeoutMs:28500, nativeTimeoutMs:24000, maxSteps:0, settleMs:100,
      stableMs:120, verificationMs:4000, ...tuning };
    if (typeof window !== 'undefined') {
      for (const name of ['wheel','touchmove','pointerdown','keydown'])
        window.addEventListener(name,this.release,{ passive:true });
    }
  }
  cancel(reason = '跳转已取消'): void {
    if (this.run && !this.run.controller.signal.aborted) this.run.controller.abort(reason);
  }
  destroy(): void {
    this.disposed = true; this.cancel('导航引擎已停止');
    if (typeof window !== 'undefined') for (const name of ['wheel','touchmove','pointerdown','keydown'])
      window.removeEventListener(name,this.release);
  }
  private assertCurrent(run: Run): void {
    if (this.disposed || this.run !== run || run.controller.signal.aborted || this.adapter.contextKey() !== run.context) {
      run.controller.abort('对话、账号或分支已改变'); throw abortError();
    }
    if (Date.now()-run.started > this.options.timeoutMs) throw new Error('Navigation budget exceeded');
  }
  private find(node: MessageNode, conversation: Conversation): HTMLElement | null {
    const elements=[...new Set(this.adapter.mounted().filter(item=>matchesNode(item,node,conversation)&&rendered(item.element)).map(item=>item.element))];
    const score=(el:HTMLElement)=>node.role==='user'?(el.matches('[data-user-message-bubble="true"],.bg-user-message.text-user-message')?40:el.matches('[data-content-search-unit-key$=":user"],[data-chatgpt-search-unit-key$=":user"]')?30:el.matches('[data-message-author-role="user"]')?20:0):(el.matches('[data-dil-source-message-id],[data-dil-message-id]')?40:el.matches('[data-content-search-unit-key$=":assistant"],[data-chatgpt-search-unit-key$=":assistant"]')?30:el.matches('[data-message-author-role="assistant"]')?20:0);
    elements.sort((a,b)=>score(b)-score(a));return elements[0]||null;
  }
  private alignOnce(element: HTMLElement): void {
    // One exact geometry write, never a coordinate probe, never smooth scrolling.
    const container = this.adapter.scrollContainer(element);
    const view = viewport(container), rect = element.getBoundingClientRect();
    const delta = rect.top - view.top - Math.min(72, view.height * .13);
    if (Math.abs(delta) <= 2) return;
    if (typeof container.scrollTo === 'function') container.scrollTo({top:container.scrollTop+delta,behavior:'instant'});
    else container.scrollTop += delta;
  }
  private flash(element: HTMLElement): void {
    // Presentation only: the caller has already verified this exact message.
    // Never search, remount, dispatch a native API, retry, or change branch state.
    try {
      const doc=element.ownerDocument, win=doc.defaultView!;
      const container=this.adapter.scrollContainer(element);
      const view=viewport(container), rect=element.getBoundingClientRect();
      if(element.isConnected && container.contains(element) && view.height>0){
        const style=win.getComputedStyle(container);
        // Keep the verified message below the real sticky/fixed header, including
        // the header fade. A direct DOM jump's existing 72px inset is preserved.
        let top=view.top+Math.min(72,view.height*.13);
        const padding=style.scrollPaddingTop;
        if(padding.endsWith('px'))top=Math.max(top,view.top+Math.min(180,parseFloat(padding)||0)+8);
        for(const header of doc.querySelectorAll<HTMLElement>('header,[role="banner"],#page-header,[data-testid="conversation-header"],[data-testid="chat-header"],[data-testid="thread-header"]')){
          if(header.closest('[data-ccn-root],[inert],[aria-hidden="true"]'))continue;
          const h=header.getBoundingClientRect(), hs=win.getComputedStyle(header);
          if(!['fixed','sticky','absolute'].includes(hs.position)||hs.visibility==='hidden'||hs.display==='none'||h.height<=0)continue;
          if(h.left>=rect.right||h.right<=rect.left||h.top>view.top+36||h.bottom<=view.top||h.bottom>view.top+180)continue;
          top=Math.max(top,h.bottom+16);
        }
        top=Math.min(top,view.top+view.height*.4);
        const extent=Math.max(0,container.scrollHeight-container.clientHeight);
        const current=container.scrollTop, reverse=style.flexDirection==='column-reverse'||current<0;
        const desired=Math.min(reverse?0:extent,Math.max(reverse?-extent:0,current+rect.top-top));
        // At most one synchronous, exact presentation adjustment, and only if
        // the verified element is not already at the safe reading start.
        if(extent>2 && Math.abs(desired-current)>4){
          if(typeof container.scrollTo==='function')container.scrollTo({top:desired,behavior:'instant'});
          else container.scrollTop=desired;
        }
      }
    } catch { /* Visual alignment must never affect the navigation result. */ }
    try {
      const doc=element.ownerDocument,win=doc.defaultView;
      const root=doc.documentElement;
      const theme=root.getAttribute('data-theme')||root.getAttribute('data-color-scheme');
      const dark=theme==='dark'||root.classList.contains('dark')||(!theme&&!root.classList.contains('light')&&!!win?.matchMedia('(prefers-color-scheme: dark)').matches);
      const reduced=!!win?.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const accent=dark?'#91DBC9':'#247F73';
      const halo=dark?'rgba(145,219,201,.20)':'rgba(36,127,115,.15)';
      const frame={outline:`2px solid ${accent}`,outlineOffset:'2px',boxShadow:`0 0 0 5px ${halo}`};
      const fade={outline:'2px solid transparent',outlineOffset:'2px',boxShadow:'0 0 0 5px transparent'};
      // Leave the page's own background, borders, dimensions and focus intact.
      const frames=reduced?[frame,frame]:[
        {...frame,offset:0},{...fade,offset:.28},{...frame,offset:.49},
        {...frame,offset:.70},{...fade,offset:1}
      ];
      const animation=element.animate(frames,{duration:reduced?1250:1550,easing:'ease-in-out'});
      animation.id='ccn-jump-highlight';
    } catch { /* Highlight must not affect result. */ }
  }
  private isVisible(element:HTMLElement):boolean {
    const rect=element.getBoundingClientRect(),view=viewport(this.adapter.scrollContainer(element));
    return rect.top<view.bottom-12&&rect.bottom>view.top+12;
  }
  private async verify(run: Run, node: MessageNode, conversation: Conversation,
    strategy: string, progress?: (p: NavigationProgress)=>void): Promise<boolean> {
    const deadline=Math.min(run.started+this.options.timeoutMs,Date.now()+this.options.verificationMs);
    let stableSince=-1;let last:HTMLElement|null=null;
    while(Date.now()<=deadline){
      this.assertCurrent(run);
      const element=this.find(node,conversation);
      if(element&&this.isVisible(element)){
        if(last!==element||stableSince<0){last=element;stableSince=Date.now();progress?.({stage:'mounted',strategy,attempts:run.attempts,detail:'目标已挂载，正在校验身份与位置'});}
        if(Date.now()-stableSince>=this.options.stableMs){this.assertCurrent(run);this.flash(element);progress?.({stage:'verified',strategy,attempts:run.attempts,detail:'身份与可见位置已校验'});return true;}
      }else{stableSince=-1;last=null;}
      await sleep(Math.max(15,Math.min(60,this.options.settleMs)),run.controller.signal);
    }
    return false;
  }
  async navigate(conversation: Conversation, nodeId: string,
    progress?: (p: NavigationProgress)=>void): Promise<NavigationResult> {
    this.cancel('新目标已取代前一次跳转');
    const run: Run = { controller:new AbortController(), context:this.adapter.contextKey(), started:Date.now(), attempts:0 };
    this.run = run;
    let strategy = 'identity';
    const result = (status: NavigationResult['status'], detail: string): NavigationResult =>
      ({status,strategy,nodeId,detail,attempts:run.attempts,durationMs:Date.now()-run.started});
    const node = conversation.nodes[nodeId];
    // The core never pretends cached historic branches are current webpage branches.
    if (!node || node.hidden || node.role === 'structural') { this.run=null; return result('failed','该节点没有可显示的消息'); }
    if (!conversation.activePath.includes(nodeId)) {
      this.run=null; return result('cached','该消息属于历史分支。请预览缓存或通过 ChatGPT 原生版本按钮切换后重试。');
    }
    const branchAtStart = conversation.currentNodeId;
    const watch = setInterval(() => {
      if (this.adapter.contextKey() !== run.context || conversation.currentNodeId !== branchAtStart)
        run.controller.abort('对话、账号或分支已改变');
    },Math.min(100,this.options.settleMs));
    try {
      this.assertCurrent(run);
      progress?.({stage:'requested',strategy,attempts:0,detail:'正在按消息 ID 直接跳转'});
      const exact=this.find(node,conversation);
      if(exact){
        if(!this.isVisible(exact)||exact.getBoundingClientRect().top<viewport(this.adapter.scrollContainer(exact)).top-8){strategy='direct-dom';run.attempts++;this.alignOnce(exact);}
        if(await this.verify(run,node,conversation,strategy,progress))return result('verified','已定位并校验目标消息 · 闪烁高亮');
        // Never fight the page virtualizer with another coordinate write.
      }else if(this.adapter.experimental){
        strategy='native-direct';run.attempts++;
        progress?.({stage:'seeking',strategy,attempts:run.attempts,detail:'原生轮次键直接跳转；不扫描滚动区'});
        // Exactly one MAIN-world request. Its return may be a timeout or a late
        // native layout. In either case no competing DOM/TOC/coordinate fallback.
        try{await bounded(this.adapter.nativeApi(node,conversation,run.controller.signal),this.options.nativeTimeoutMs,run.controller.signal);}catch{this.assertCurrent(run);}
        this.assertCurrent(run);
        if(await this.verify(run,node,conversation,strategy,progress))return result('verified','原生直接跳转已定位并校验目标消息 · 闪烁高亮');
      }else{
        strategy='native-disabled';
      }
      progress?.({stage:'fallback',strategy:'cache-preview',attempts:run.attempts,detail:'原网页未确认目标；已停止跳转，不进行滚动搜索'});
      strategy='cache-preview';return result('cached','原网页未确认目标；已停止跳转，不进行滚动搜索。可点消息右侧 ⋯ 查看缓存。');
    } catch(error) {
      if(run.controller.signal.aborted || this.run!==run || this.adapter.contextKey()!==run.context || (error as Error)?.name==='AbortError')
        return result('cancelled',String(run.controller.signal.reason || '跳转已取消'));
      strategy='cache-preview';return result('cached','跳转达到时间上限或页面接口变化，已保留缓存预览。');
    } finally {
      clearInterval(watch);
      if(this.run===run)this.run=null;
      if(!run.controller.signal.aborted)run.controller.abort('跳转任务结束');
    }
  }
  async boundary(conversation: Conversation, direction: 'top'|'bottom', progress?: (p:NavigationProgress)=>void): Promise<NavigationResult> {
    const ids=conversation.activePath.filter(id=>{const n=conversation.nodes[id];return n && !n.hidden && n.role!=='structural';});
    const id=direction==='top'?ids[0]:ids[ids.length-1];
    if(!id)return {status:'failed',strategy:'boundary',nodeId:'',detail:'当前分支为空',attempts:0,durationMs:0};
    return this.navigate(conversation,id,progress);
  }
}
