import type { Conversation, MessageNode, Settings } from '../core/types';
import { projectVisibleGraph, groupConversationTurns } from '../core/views';
import { workspaceStyles } from './workspace-styles';
import { installIcon, icon } from './icons';

type Mode = 'minimized' | 'expanded' | 'timeline';
const element = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag); e.className = cls; if (text !== undefined) e.textContent = text; return e;
};
const button = (label: string, run: () => void, cls = '', glyph?: string): HTMLButtonElement => {
  const b = element('button', cls); b.type = 'button'; b.setAttribute('aria-label', label); b.title = label;
  if (glyph) { const shape = element('span'); installIcon(shape, icon(glyph)); b.append(shape); }
  if (!cls.includes('icon-only')) b.append(document.createTextNode(label));
  b.addEventListener('click', run); return b;
};
const compactText = (s: string, max = 260) => s.slice(0, Math.max(2048, max * 8)).replace(/```[\s\S]*?```/g, ' [代码块] ').replace(/[#>*`]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const visible = (n: MessageNode | undefined): n is MessageNode => !!n && !n.hidden && n.role !== 'structural';
const modes: [Mode, string, string][] = [['minimized', '极简', 'minimize'], ['expanded', '完整', 'panel'], ['timeline', '时间轴', 'timeline']];

/** Only presentation and dispatch: no viewport navigation, native API, mapping, or cache mutation. */
class WorkspacePresentation {
  private nativeRailMuted = new Set<HTMLElement>();
  private nativeRailStyle:HTMLStyleElement|null=null;
  private nativeRailTimer:ReturnType<typeof setInterval>|null=null;
  private timelinePath:string[]|null=null; private timelineNodes:Conversation['nodes']|null=null;
  private entryIndices=new Map<string,number>(); private timelineRoles=''; private treeStamp='';
  private clearNativeRail(){
    if(this.nativeRailTimer)clearInterval(this.nativeRailTimer);this.nativeRailTimer=null;
    for(const e of this.nativeRailMuted)e.removeAttribute('data-ccn-muted-native-rail');this.nativeRailMuted.clear();
    this.nativeRailStyle?.remove();this.nativeRailStyle=null;this.ui.host.dataset.ccnNativeRailCount='0';
  }
  private syncNativeRail(){
    if(this.ui.native||this.currentMode!=='timeline'){this.clearNativeRail();return;}if(!this.ui.host.isConnected||document.hidden)return;
    // Only a confirmed, narrow edge rail may be suppressed. Do not hide the
    // conversation container, composer or any other extension's UI. Keep DOM
    // and layout intact so the original native navigation can still be called.
    const next=new Set<HTMLElement>();
    const roots=document.querySelectorAll<HTMLElement>('[data-thread-user-message-navigation-content],button[aria-label^="Prompt "],button[aria-label^="提示 "]');
    for(const e of roots){
      if(e.closest('[data-ccn-root],main form,[data-message-author-role],[data-turn-key]'))continue;
      let chosen:HTMLElement|null=null;
      for(let x:HTMLElement|null=e;x&&x!==document.body&&x!==document.documentElement;x=x.parentElement){
        const r=x.getBoundingClientRect();
        if(r.width<1||r.height<1||r.width>124||r.left<0||r.right>innerWidth+2||!(this.ui.model.settings.side==='left'?r.left<=90:r.right>=innerWidth-90))break;
        if(x.matches('main,[role=main],[data-app-action-timeline-scroll],form')||x.querySelector('[data-message-author-role],[data-turn-key],#prompt-textarea,[data-response-body]'))break;
        // Root marker or prompt buttons identify the site-owned rail.
        if(x===e||x.matches('[data-thread-user-message-navigation-content]'))chosen=x;
      }
      if(chosen)next.add(chosen);
    }
    for(const e of this.nativeRailMuted)if(!next.has(e))e.removeAttribute('data-ccn-muted-native-rail');
    for(const e of next)if(!e.hasAttribute('data-ccn-muted-native-rail'))e.setAttribute('data-ccn-muted-native-rail','true');
    this.nativeRailMuted=next;
    if(!this.nativeRailStyle){const style=document.createElement('style');style.id='ccn-native-rail-style-v113';style.textContent='[data-ccn-muted-native-rail="true"]{opacity:0!important;pointer-events:none!important}';document.head.append(style);this.nativeRailStyle=style;}
    this.ui.host.dataset.ccnNativeRailCount=String(next.size);
  }
  private timeline = element('aside', 'ccn-timeline');
  private rail = element('div', 'ccn-timeline-rail');
  private range = element('div', 'ccn-timeline-range');
  private preview = element('section', 'ccn-timeline-preview');
  private switcher = element('div', 'ccn-mode-switch');
  private entries: MessageNode[] = [];
  private branchNodes = new Set<string>();
  private rendered = new Map<number, { button: HTMLButtonElement; line: HTMLElement }>();
  private affected = new Set<number>();
  private start = 0; private capacity = 80; private pitch = 7; private railTop = 0;
  private hovered = -1; private frame = 0; private layoutFrame = 0; private layoutKey = ""; private pointerPosition: number | null = null;
  private hideTimer: ReturnType<typeof setTimeout> | null = null;
  private selection = ''; private shape = ''; private appliedTheme = ''; private resolvedTheme = 'dark'; private currentMode: Mode = 'expanded'; private activeIndex = -1;
  private resize: ResizeObserver; private themeObserver: MutationObserver;
  private media = matchMedia('(prefers-color-scheme: dark)');
  private key = (event: KeyboardEvent) => {
    if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey || event.repeat) return;
    const target: Record<string, Mode> = { Digit1: 'minimized', Digit2: 'expanded', Digit3: 'timeline', KeyT: 'timeline' };
    if (target[event.code]) { event.preventDefault(); this.setMode(target[event.code]); }
  };
  private themeChanged = () => this.theme();
  constructor(private ui: any) {
    const style = element('style'); style.textContent = workspaceStyles; ui.root.append(style);
    this.switcher.setAttribute('role', 'group'); this.switcher.setAttribute('aria-label', '侧边栏显示模式');
    for (const [id, label, glyph] of modes) {
      const b = button(label, () => this.setMode(id), '', glyph); b.dataset.mode = id;
      b.title = `${label}模式 · Alt+Shift+${id === 'minimized' ? 1 : id === 'expanded' ? 2 : 3}`; this.switcher.append(b);
    }
    const head = ui.panel.querySelector('.head'); head?.after(this.switcher);
    const actions = element('div', 'ccn-workspace-actions');
    actions.append(button('加载全部对话', () => void ui.action('show-scan'), 'scan-primary', 'scan'), button('导出中心', () => ui.showExport(), '', 'export'));
    ui.panel.querySelector('.context')?.after(actions);
    const inline = element('div', 'ccn-scan-inline'); inline.hidden = true;
    const inlineProgress = element('progress'); inlineProgress.max = 1; inlineProgress.value = 0;
    inline.append(element('span', 'ccn-scan-inline-label'), inlineProgress, button('取消扫描', () => void ui.action('cancel-scan'), ''));
    actions.after(inline);
    const logs = button('诊断日志', () => void ui.action('diagnostics'), 'icon icon-only', 'activity');
    ui.panel.querySelector('.head-actions')?.prepend(logs);
    this.timeline.setAttribute('aria-label', '对话时间轴');
    const controls = element('div', 'ccn-timeline-controls');
    controls.append(button('展开完整面板', () => this.setMode('expanded'), 'icon-only', 'panel'), button('收起为胶囊', () => this.setMode('minimized'), 'icon-only', 'minimize'));
    this.rail.tabIndex = 0; this.rail.setAttribute('role', 'listbox'); this.rail.setAttribute('aria-label', '消息时间轴，方向键选择，回车直接跳转');
    this.rail.addEventListener('pointerenter', () => { this.railTop = this.rail.getBoundingClientRect().top; this.cancelHide(); });
    this.rail.addEventListener('pointermove', e => this.point(e.clientY));
    this.rail.addEventListener('pointerleave', () => { this.pointerPosition = null; this.scheduleFrame(); this.laterHide(); });
    this.rail.addEventListener('wheel', e => {
      e.preventDefault(); e.stopPropagation();
      if (this.entries.length <= this.capacity) return;
      const next = Math.max(0, Math.min(this.entries.length - this.capacity, this.start + Math.sign(e.deltaY) * Math.max(1, Math.floor(this.capacity / 5))));
      if (next === this.start) return;
      this.start = next; this.pointerPosition = null; this.hovered = -1;
      this.draw(); this.preview.hidden = true;
    }, { passive: false });
    this.rail.addEventListener('keydown', e => {
      let at = this.hovered >= 0 ? this.hovered : Math.max(this.start, this.entries.findIndex(n => n.id === this.selection));
      if (e.key === 'ArrowDown') at++;
      else if (e.key === 'ArrowUp') at--;
      else if (e.key === 'Home') at = 0;
      else if (e.key === 'End') at = this.entries.length - 1;
      else if (e.key === 'PageDown') at += this.capacity;
      else if (e.key === 'PageUp') at -= this.capacity;
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.jump(at); return; }
      else if (e.key === 'Escape') { this.preview.hidden = true; return; }
      else return;
      e.preventDefault(); at = Math.max(0, Math.min(this.entries.length - 1, at)); this.ensure(at); this.hover(at); this.pointerPosition = at; this.scheduleFrame();
    });
    const filter = button('切换提问 / 全部轮次', () => void ui.action('settings', { timelineRoles: ui.model.settings.timelineRoles === 'all' ? 'questions' : 'all' }), 'icon-only', 'filter');
    const bottom = element('div', 'ccn-timeline-controls'); bottom.append(filter, this.range);
    this.timeline.append(controls, this.rail, bottom); this.preview.hidden = true;
    this.preview.addEventListener('pointerenter', () => this.cancelHide());
    this.preview.addEventListener('pointerleave', () => this.laterHide());
    ui.root.append(this.timeline, this.preview);
    this.resize = new ResizeObserver(() => this.queueLayout()); this.resize.observe(this.timeline);
    this.themeObserver = new MutationObserver(this.themeChanged);
    this.themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
    this.media.addEventListener('change', this.themeChanged); document.addEventListener('keydown', this.key);
    window.addEventListener('resize', this.themeChanged);
  }
  private setMode(mode: Mode) { void this.ui.action('settings', { displayMode: mode, collapsed: mode !== 'expanded', hideBubble: false }); }
  apply() {
    const settings: Settings = this.ui.model.settings;
    const mode = settings.displayMode || (settings.collapsed ? 'minimized' : 'expanded');
    const modeChanged = this.currentMode !== mode; this.currentMode = mode; this.ui.host.dataset.displayMode = mode;
    this.ui.panel.hidden = mode !== 'expanded';
    this.ui.bubble.hidden = mode !== 'minimized' || settings.hideBubble;
    this.timeline.hidden = mode !== 'timeline'; this.timeline.classList.toggle('left', settings.side === 'left');
    if (mode !== 'timeline') { this.clearNativeRail(); this.preview.hidden = true; this.cancelHide(); this.pointerPosition = null; this.hovered = -1; }
    else if (modeChanged) { this.layoutKey = ''; this.queueLayout(); }
    if(mode==='timeline'&&!this.ui.native&&!this.nativeRailTimer){this.syncNativeRail();this.nativeRailTimer=setInterval(()=>this.syncNativeRail(),1200);}
    for (const b of this.switcher.querySelectorAll<HTMLButtonElement>('button')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
    if (this.appliedTheme !== settings.theme) { this.appliedTheme = settings.theme; this.theme(); }
    else this.ui.host.dataset.theme = this.resolvedTheme;
  }
  theme() {
    const setting = this.ui.model.settings.theme;
    if (setting !== 'auto') { this.resolvedTheme = setting; this.ui.host.dataset.theme = setting; return; }
    const html = document.documentElement; const explicit = html.getAttribute('data-theme');
    const scheme = getComputedStyle(html).colorScheme;
    const dark = explicit === 'dark' || html.classList.contains('dark') || (!html.classList.contains('light') && explicit !== 'light' && (scheme === 'dark' || (scheme !== 'light' && this.media.matches)));
    this.resolvedTheme = dark ? 'dark' : 'light'; this.ui.host.dataset.theme = this.resolvedTheme;
  }
  update() {
    // Expanded/minimized views do not need a second tree projection or hidden ticks.
    if (this.currentMode !== 'timeline') return;
    const c: Conversation | null = this.ui.model.conversation;
    const roleMode=this.ui.model.settings.timelineRoles||'questions';
    const treeKey=c?`${c.scope}|${c.id}|${c.lastRequestAt}|${c.activePath.length}|${c.activePath.at(-1)}`:'empty';
    const pathChanged=this.timelinePath!==c?.activePath||this.timelineNodes!==c?.nodes||this.timelineRoles!==roleMode;
    const changed=pathChanged||treeKey!==this.treeStamp||(roleMode==='all'&&this.shape!==String(c?.updatedAt));
    const key=String(c?.updatedAt);
    if(pathChanged){this.timelinePath=c?.activePath||null;this.timelineNodes=c?.nodes||null;this.timelineRoles=roleMode;}
    const treeChanged=treeKey!==this.treeStamp||pathChanged;this.treeStamp=treeKey;
    if (changed) {
      this.shape = key; this.preview.hidden = true; this.hovered = -1; this.pointerPosition = null;
      this.entries = c ? this.ui.model.settings.timelineRoles === 'all'
        ? groupConversationTurns(c).map(t => ({...c.nodes[t.id],content:t.content}))
        : c.activePath.map(id => c.nodes[id]).filter(visible).filter(n => n.role === 'user') : [];
      this.entryIndices=new Map(this.entries.map((n,i)=>[n.id,i]));
      if(treeChanged){this.branchNodes.clear();if (c) for (const [id, children] of projectVisibleGraph(c).childrenById) if (children.length > 1) this.branchNodes.add(id);}
      this.start = Math.max(0, Math.min(this.start, this.entries.length - this.capacity)); this.layoutKey = ""; this.layout();
    }
    const selected = this.ui.model.selectedNodeId || '';
    if (changed || selected !== this.selection || this.currentMode === 'timeline' && !this.rendered.size) {
      this.selection = selected; let at = (this.entryIndices.get(selected)??-1);
      if (at < 0 && c && selected) {
        const position = c.activePath.indexOf(selected); const indices = this.entryIndices;
        for (let p = position; p >= 0; p--) { const index = indices.get(c.activePath[p]); if (index !== undefined) { at = index; break; } }
      }
      this.activeIndex = at; if (at >= 0) this.ensure(at); this.markActive(at);
    }
    // Bookmark-only model updates deliberately don't rebuild the timeline index.
    for (const [at, row] of this.rendered) { const n = c?.nodes[this.entries[at]?.id]; if (n) {this.marker(row.button, n);if(roleMode==='questions')this.entries[at]=n;} }
  }
  private queueLayout() {
    if (!this.layoutFrame) this.layoutFrame = requestAnimationFrame(() => { this.layoutFrame = 0; this.layout(); });
  }
  private layout() {
    if (this.timeline.hidden) return;
    // Fixed pitch, centered group. A short conversation is never distributed
    // across the whole viewport. Long conversations keep a virtual window.
    const total = this.timeline.clientHeight;
    const controls = Array.from(this.timeline.querySelectorAll<HTMLElement>('.ccn-timeline-controls'));
    const available = Math.max(7, total - 2 * Math.max(0, ...controls.map(e=>e.offsetHeight)) - 24);
    this.pitch = 7;
    this.capacity = Math.max(1, Math.min(150, Math.floor(available / this.pitch)));
    this.start = Math.max(0, Math.min(this.start, this.entries.length - this.capacity));
    const count = Math.min(this.capacity, this.entries.length);
    const height = Math.max(this.pitch, count * this.pitch);
    const key = `${height}|${this.start}|${count}|${this.shape}`;
    if (this.layoutKey !== key) { this.layoutKey = key; this.rail.style.height = height + 'px'; this.draw(); }
    this.railTop = this.rail.getBoundingClientRect().top;
  }
  private marker(b: HTMLElement, n: MessageNode) {
    const kind = n.bookmark ? 'star' : this.branchNodes.has(n.id) ? 'branch' : '';
    if (b.dataset.marker === kind) return;
    b.dataset.marker = kind; b.querySelector('.ccn-tick-marker')?.remove();
    if (kind) b.append(element('span', 'ccn-tick-marker' + (kind === 'branch' ? ' branch' : '')));
  }
  private draw() {
    this.rail.replaceChildren(); this.rendered.clear(); this.affected.clear();
    const end = Math.min(this.entries.length, this.start + this.capacity);
    for (let i = this.start; i < end; i++) {
      const n = this.ui.model.settings.timelineRoles==='all'?this.entries[i]:(this.ui.model.conversation?.nodes[this.entries[i].id]||this.entries[i]); const b = button(`第 ${i + 1} 条 · ${compactText(n.content, 70) || '附件消息'}`, () => this.jump(i), 'ccn-tick icon-only');
      b.tabIndex = -1; b.id = `ccn-tick-${i}`; b.dataset.nodeId = n.id; b.dataset.index = String(i);
      b.setAttribute('role', 'option'); b.setAttribute('aria-posinset', String(i + 1)); b.setAttribute('aria-setsize', String(this.entries.length));
      b.style.top = (i - this.start) * this.pitch + 'px'; b.style.height = this.pitch + 'px';
      const line = element('span', 'ccn-tick-line'); b.append(line); this.marker(b, n);
      b.addEventListener('focus', () => this.hover(i)); this.rail.append(b); this.rendered.set(i, { button: b, line });
    }
    if (!this.entries.length) this.rail.append(element('span', 'ccn-timeline-empty', '暂无已获取消息'));
    this.range.textContent = this.entries.length ? `${this.start + 1}–${end}\n${this.entries.length}` : '0';
    this.range.title = `${this.entries.length} 条；滚轮仅切换刻度范围，方向键逐条选择，回车调用原生跳转。`;
    this.markActive(this.activeIndex);
    this.railTop = this.rail.getBoundingClientRect().top;
    this.scheduleFrame();
  }
  private ensure(index: number) {
    if (index < this.start || index >= this.start + this.capacity) {
      this.start = Math.max(0, Math.min(this.entries.length - this.capacity, index - Math.floor(this.capacity / 2))); this.draw();
    }
  }
  private markActive(index: number) {
    for (const [i, { button: b, line }] of this.rendered) {
      b.classList.toggle('active', i === index); b.setAttribute('aria-selected', String(i === index));
      if (!this.affected.has(i)) { line.style.transform = i === index ? 'scale(1.8,1.25)' : 'scale(1,1)'; line.style.opacity = i === index ? '1' : '.34'; }
    }
  }
  private point(clientY: number) {
    if (!this.entries.length) return;
    const position = this.start + (clientY - this.railTop) / this.pitch - .5;
    this.pointerPosition = position; this.scheduleFrame();
  }
  private scheduleFrame() { if (!this.frame) this.frame = requestAnimationFrame(() => { this.frame = 0; this.animate(); }); }
  private animate() {
    const next = new Set<number>(); const center = this.pointerPosition;
    if (center !== null) for (let i = Math.floor(center) - 3; i <= Math.ceil(center) + 3; i++) if (this.rendered.has(i)) next.add(i);
    for (const at of new Set([...this.affected, ...next])) {
      const row = this.rendered.get(at); if (!row) continue;
      const active = row.button.classList.contains('active');
      const distance = center === null ? 10 : Math.abs(at - center);
      const strength = distance >= 3.5 ? 0 : (1 + Math.cos(distance / 3.5 * Math.PI)) / 2;
      const x = Math.max(active ? 1.8 : 1, 1 + 2.05 * strength); const y = Math.max(active ? 1.25 : 1, 1 + .7 * strength);
      row.line.style.transform = `scale(${x.toFixed(3)},${y.toFixed(3)})`;
      row.line.style.opacity = String(active ? 1 : .34 + .55 * strength);
    }
    this.affected = next;
    if (center !== null && this.entries.length) {
      const at = Math.max(this.start, Math.min(this.entries.length - 1, this.start + this.capacity - 1, Math.round(center)));
      if (at !== this.hovered || this.preview.hidden) this.hover(at);
    }
  }
  private hover(index: number) {
    const entry = this.entries[index]; const live: MessageNode | undefined = entry ? this.ui.model.conversation?.nodes[entry.id] : undefined; if (!live) return; const n={...live,content:this.ui.model.settings.timelineRoles==='all'?entry.content:live.content};
    this.hovered = index; this.cancelHide(); this.rail.setAttribute('aria-activedescendant', `ccn-tick-${index}`);
    this.preview.replaceChildren(); const meta = element('div', 'preview-meta');
    meta.append(element('span', '', `${String(index + 1).padStart(2, '0')} / ${this.entries.length}`), element('span', '', n.role === 'user' ? '用户提问' : n.role === 'assistant' ? 'AI 回复' : '工具'));
    if (this.branchNodes.has(n.id)) meta.append(element('span', 'badge', '分支点'));
    const content = element('p', '', compactText(n.content) || n.attachments.map(a => a.name).join('、') || '未获取正文');
    const actions = element('div', 'preview-actions');
    const star = button(n.bookmark ? '已收藏' : '收藏', () => {
      const live = this.ui.model.conversation?.nodes[n.id]; if (!live) return;
      void Promise.resolve(this.ui.action('annotate', { nodeId: n.id, patch: { bookmark: !live.bookmark } })).then(() => this.hover(index));
    }, '', 'star');
    actions.append(star, button('直接定位', () => this.jump(index), 'primary', 'jump'));
    this.preview.append(meta, content, actions);
    this.preview.hidden = false;
    const side = this.ui.model.settings.side;
    this.preview.style.left = side === 'left' ? '60px' : 'auto'; this.preview.style.right = side === 'right' ? '60px' : 'auto';
    const y = this.railTop + (index - this.start) * this.pitch;
    this.preview.style.top = Math.max(8, Math.min(innerHeight - Math.min(340,innerHeight-16) - 8, y - 50)) + 'px';
  }
  private jump(index: number) {
    const n = this.entries[index]; if (!n) return;
    this.pointerPosition = null; this.preview.hidden = true; this.scheduleFrame(); void this.ui.action('navigate', { nodeId: n.id });
  }
  private cancelHide() { if (this.hideTimer) clearTimeout(this.hideTimer); this.hideTimer = null; }
  private laterHide() { this.cancelHide(); this.hideTimer = setTimeout(() => { this.preview.hidden = true; this.hideTimer = null; }, 160); }
  destroy() { this.clearNativeRail(); this.cancelHide(); cancelAnimationFrame(this.frame); cancelAnimationFrame(this.layoutFrame); this.resize.disconnect(); this.themeObserver.disconnect(); this.media.removeEventListener('change', this.themeChanged); document.removeEventListener('keydown', this.key); window.removeEventListener('resize', this.themeChanged); this.preview.remove(); this.timeline.remove(); }
}

const presentations = new WeakMap<object, WorkspacePresentation>();
const uiState = (ui: any) => { let state = presentations.get(ui); if (!state) { state = new WorkspacePresentation(ui); presentations.set(ui, state); } return state; };

export function installWorkspacePresentation(proto: any) {
  const apply = proto.applySettings;
  proto.applySettings = function() { apply.call(this); uiState(this).apply(); };
  const update = proto.update;
  proto.update = function(model: any) { update.call(this, model); uiState(this).update(); };
  proto.toggle = function() { const mode = this.model.settings.displayMode || (this.model.settings.collapsed ? 'minimized' : 'expanded'); void this.action('settings', { displayMode: mode === 'expanded' ? 'minimized' : 'expanded', collapsed: mode === 'expanded', hideBubble: false }); };
  const destroy = proto.destroy;
  proto.destroy = function() { presentations.get(this)?.destroy(); presentations.delete(this); destroy.call(this); };
  const settings = proto.showSettings;
  proto.showSettings = function() {
    settings.call(this); const body = this.modal?.querySelector('.modal-body'); if (!body) return;
    const extras = element('div'); extras.append(element('h3', '', '工作区与时间轴'));
    const choice = element('label', 'field', '时间轴刻度'); const select = element('select');
    select.setAttribute('aria-label', '时间轴刻度范围'); select.add(new Option('按用户提问', 'questions')); select.add(new Option('全部消息轮次', 'all')); select.value = this.model.settings.timelineRoles || 'questions';
    select.addEventListener('change', () => void this.action('settings', { timelineRoles: select.value })); choice.append(select);
    extras.append(choice, element('p', 'muted', 'Alt+Shift+1 极简 · 2 完整 · 3 时间轴。刻度支持方向键和回车；滚轮仅切换时间轴自身的消息范围。'), button('查看缓存体积 / 压缩备份', () => void this.action('cache'), '', 'history'));
    body.prepend(extras);
  };
  proto.showScan = function(state?: any) { showScan(this, state); };
  proto.updateScan = function(state: any) { updateScan(this, state); };
  proto.showCache = function(rows: any[], stats: any) { showCache(this, rows, stats); };
}

function showScan(ui: any, state: any = {}) {
  const { body, foot } = ui.dialog('加载全部对话 · 全局扫描');
  body.dataset.scanView = 'true'; body.append(element('div', 'notice', '手动读取当前账号、当前工作区可访问的对话列表和完整消息树，包含接口返回的历史分支。逐个会话写入本地，已获取的正文和收藏会保留。'));
  const grid = element('div', 'ccn-stat-grid');
  for (const [id, label] of [['found', '已发现会话'], ['completed', '已读取会话'], ['nodes', '已获取节点']]) { const card = element('div', 'ccn-stat-card'); const value = element('strong', '', '0'); value.dataset.scanMetric = id; card.append(value, element('small', '', label)); grid.append(card); }
  const progress = element('progress', 'ccn-scan-progress'); progress.dataset.scanProgress = 'true'; progress.max = 1; progress.value = 0;
  const status = element('div', 'ccn-scan-status'); status.dataset.scanStatus = 'true'; status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const warning = element('div', 'ccn-scan-warning'); warning.dataset.scanWarning = 'true'; warning.hidden = true;
  body.append(grid, progress, status, warning);
  const start = button('开始全局扫描', () => void ui.action('scan-all'), 'primary', 'scan'); start.dataset.scanStart = 'true';
  const cancel = button('取消扫描', () => void ui.action('cancel-scan')); cancel.dataset.scanCancel = 'true';
  foot.append(button('查看本地历史', () => void ui.action('cache'), '', 'history'), cancel, start);
  updateScan(ui, state);
}
function updateScan(ui: any, state: any = {}) {
  const inline = ui.root.querySelector('.ccn-scan-inline') as HTMLElement | null;
  if (inline) {
    inline.hidden = !state.running;
    inline.querySelector('.ccn-scan-inline-label')!.textContent = `扫描 ${state.completed || 0} / ${state.found || '…'}`;
    const p = inline.querySelector('progress')!; p.max = Math.max(1, state.found || 1); p.value = state.completed || 0;
  }
  const modal = ui.modal as HTMLElement | null; const body = modal?.querySelector<HTMLElement>('[data-scan-view]'); if (!body) return;
  for (const key of ['found', 'completed', 'nodes']) { const label = body.querySelector<HTMLElement>(`[data-scan-metric="${key}"]`); if (label) label.textContent = Number(state[key] || 0).toLocaleString(); }
  const progress = body.querySelector<HTMLProgressElement>('[data-scan-progress]')!; progress.max = Math.max(1, state.found || 1); progress.value = state.completed || 0;
  const status = body.querySelector<HTMLElement>('[data-scan-status]')!; status.textContent = state.detail || '准备就绪。点击开始后可随时取消，已完成的会话会保留。';
  const warning = body.querySelector<HTMLElement>('[data-scan-warning]')!; warning.hidden = !state.warning; warning.textContent = state.warning || '';
  const start = modal!.querySelector<HTMLButtonElement>('[data-scan-start]')!; const cancel = modal!.querySelector<HTMLButtonElement>('[data-scan-cancel]')!;
  start.disabled = !!state.running; cancel.disabled = !state.running;
  const scanButton = ui.root.querySelector('.scan-primary') as HTMLButtonElement | null;
  if (scanButton) scanButton.title = state.running ? `全局扫描进行中：${state.completed || 0}/${state.found || '?'}` : '加载全部对话';
}
function showCache(ui: any, rows: any[], stats: any) {
  const { body, foot } = ui.dialog('本地缓存与历史'); const grid = element('div', 'ccn-stat-grid');
  for (const [value, label] of [[stats.conversations, '会话'], [stats.messages, '消息节点'], [(stats.bytes / 1048576).toFixed(2) + ' MB', '记录估算体积']]) { const card = element('div', 'ccn-stat-card'); card.append(element('strong', '', String(value)), element('small', '', String(label))); grid.append(card); }
  body.append(grid, element('p', 'muted', '缓存沿用旧版数据库。缓存整理仅重算索引和体积；完整 JSON 或压缩 JSON 备份均包含收藏、备注及已有修订。'));
  const actions = element('div', 'ccn-cache-actions');
  const compress = button('整理缓存索引', async () => { compress.disabled = true; try { await ui.action('compact-cache'); await ui.action('cache'); } finally { compress.disabled = false; } }, '', 'refresh');
  actions.append(compress, button('导出压缩备份', () => void ui.action('compressed-backup'), '', 'export'), button('导出完整备份', () => void ui.action('backup'))); body.append(actions);
  const search = element('input'); search.placeholder = '筛选本地会话…'; search.setAttribute('aria-label', '筛选本地会话'); body.append(search);
  const list = element('div', 'history-list'); body.append(list);
  const draw = () => {
    list.replaceChildren(); const filtered = rows.filter(r => (r.title || '').toLocaleLowerCase().includes(search.value.toLocaleLowerCase()));
    for (const row of filtered.slice(0, 250)) {
      const item = element('div', 'cache-row'); const info = element('div', 'grow');
      info.append(element('div', '', row.title || '未命名对话'), element('small', '', `${row.nodeCount || 0} 节点 · ${row.branchCount || 0} 条路径${row.bytes !== undefined ? ' · ' + (row.bytes / 1024).toFixed(1) + ' KB' : ''}`));
      item.append(info, button('打开缓存', () => { ui.closeModal(); void ui.action('open-cache', row.id); }), button('清理', async () => {
        if (!confirm('将删除这一会话的本地缓存、备注和收藏。请确认已有所需备份。')) return;
        await ui.action('delete-cache', row.id); await ui.action('cache');
      }, 'danger')); list.append(item);
    }
    if (filtered.length > 250) list.append(element('p', 'muted', `显示前 250 / ${filtered.length} 个会话，请输入标题筛选。`));
    if (!filtered.length) list.append(element('p', 'muted', '当前没有匹配的缓存会话。'));
  };
  search.addEventListener('input', draw); draw();
  foot.append(button('导入备份', () => void ui.action('import')), button('全局扫描', () => void ui.action('show-scan'), '', 'scan'), button('批量导出', () => void ui.action('batch-export')), button('清空当前资料区', async () => {
    if (!confirm('将清除当前资料区的全部本地缓存、备注和收藏。请先备份。')) return;
    await ui.action('clear-cache'); ui.closeModal();
  }, 'danger'));
}
