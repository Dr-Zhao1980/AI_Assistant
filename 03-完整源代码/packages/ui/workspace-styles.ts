/** v1.1 design tokens stay inside the existing shadow root. */
export const workspaceStyles = String.raw`
:host {
 --ccn110-bg:rgba(249,252,251,.91);--ccn110-card:rgba(255,255,255,.80);
 --ccn110-fg:#213b37;--ccn110-muted:#6d827c;--ccn110-line:rgba(65,110,95,.14);
 --ccn110-accent:#167b68;--ccn110-soft:rgba(51,153,126,.10);--ccn110-shadow:0 20px 64px rgba(26,58,47,.13),0 2px 8px rgba(26,58,47,.05);
 --bg:var(--ccn110-card);--panel:var(--ccn110-soft);--fg:var(--ccn110-fg);--muted:var(--ccn110-muted);--line:var(--ccn110-line);--accent:var(--ccn110-accent);--accent-bg:var(--ccn110-soft);
 --ccn110-radius:18px;--ccn110-motion:160ms cubic-bezier(.22,.61,.36,1);
 font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI','Microsoft YaHei',sans-serif;
}
:host([data-theme=dark]) {
 --ccn110-bg:rgba(25,34,33,.93);--ccn110-card:rgba(39,51,48,.90);--ccn110-fg:#e0eee8;
 --ccn110-muted:#9eafa8;--ccn110-line:rgba(161,205,185,.16);--ccn110-accent:#98e1c6;
 --ccn110-soft:rgba(109,200,163,.10);--ccn110-shadow:0 20px 64px rgba(0,0,0,.30),0 2px 8px rgba(0,0,0,.12);
}
.panel:not(.native) {top:16px;bottom:16px;border-radius:var(--ccn110-radius);background:var(--ccn110-bg);backdrop-filter:blur(24px) saturate(1.2);box-shadow:var(--ccn110-shadow);border:1px solid var(--line)}
.panel.native {background:var(--ccn110-bg)}
.head {padding:16px 15px 12px;border-bottom:0}.brand strong {font-size:15px;letter-spacing:-.2px}.eyebrow {font-size:8px;letter-spacing:1.7px;margin-top:3px}.version {border:1px solid var(--line);border-radius:5px;padding:1px 4px;font-size:9px;margin-left:7px}
button {transition:background var(--ccn110-motion),border-color var(--ccn110-motion),color var(--ccn110-motion),box-shadow var(--ccn110-motion);border-radius:9px}
button:hover {border-color:color-mix(in srgb,var(--accent) 32%,transparent);background:var(--accent-bg)}
button:focus-visible,[tabindex]:focus-visible {outline:2px solid var(--accent);outline-offset:3px}
.ccn-mode-switch {display:flex;gap:4px;padding:4px;margin:0 14px 12px;border:1px solid var(--line);background:var(--panel);border-radius:12px;flex-shrink:0}
.ccn-mode-switch button {border:0;background:transparent;flex:1;min-width:0;display:flex;align-items:center;justify-content:center;gap:5px;font-size:11px;padding:7px 3px;color:var(--muted)}
.ccn-mode-switch button[aria-pressed=true] {background:var(--ccn110-card);color:var(--accent);box-shadow:0 1px 5px #0001}
.context {padding:0 15px}.title {font-size:14px;font-weight:620;line-height:1.6;margin-bottom:6px}.meta {font-size:10px;line-height:1.6}.meta .dot {width:5px;height:5px}
.ccn-workspace-actions {display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:7px;margin:12px 14px 0;flex-shrink:0}
.ccn-workspace-actions button {display:flex;align-items:center;justify-content:center;gap:6px;padding:9px 6px;font-size:11px;min-width:0}
.ccn-workspace-actions .scan-primary {background:var(--accent-bg);border-color:color-mix(in srgb,var(--accent) 20%,transparent);color:var(--accent);font-weight:600}
.ccn-scan-inline {display:flex;align-items:center;gap:6px;margin:8px 14px 0;flex-shrink:0;font-size:10px;color:var(--muted)}.ccn-scan-inline progress {flex:1;min-width:0;height:5px;accent-color:var(--accent)}.ccn-scan-inline button {font-size:10px;padding:3px 5px}
.search {margin-top:12px}.search input {border:1px solid var(--line);border-radius:10px;background:var(--ccn110-card);padding-top:8px;padding-bottom:8px}.search svg {top:11px}.filters select {border:1px solid var(--line);border-radius:8px;background:transparent}
.tabs {margin:0 12px;padding:0 2px}.tab {border-radius:8px 8px 0 0;font-size:12px;padding:10px 5px}
.item {border-radius:11px;transition:background var(--ccn110-motion),border-color var(--ccn110-motion);left:9px;right:9px}.item.current {box-shadow:inset 2px 0 0 var(--ccn-focus);border-color:color-mix(in srgb,var(--ccn-focus) 18%,transparent);background:var(--accent-bg)}
.item .index {font-size:9px;width:21px}.item .role {border-radius:7px;font-size:9px}.item-star {border-radius:6px}.item-title {font-size:12px}.item-meta {font-size:9px}
.footer {padding:10px 13px}.status {font-size:10px;background:transparent;line-height:1.65;max-height:50px}.graph-toolbar button {font-size:11px}.graph-toolbar {border-bottom:0}.graph-view {border-radius:12px;margin:4px 10px 10px;background:var(--ccn110-card);border:1px solid var(--line)}
.bubble {width:30px;height:46px;padding:4px;border-radius:16px;background:var(--ccn110-bg);backdrop-filter:blur(18px);border:1px solid var(--line);box-shadow:0 4px 18px #0002;opacity:.72;touch-action:none}.bubble svg {width:20px;height:26px}.bubble:hover {box-shadow:0 4px 20px color-mix(in srgb,var(--accent) 18%,transparent)}
.ccn-timeline {pointer-events:none;position:fixed;right:8px;top:clamp(64px,12vh,110px);bottom:clamp(70px,12vh,130px);width:42px;display:grid;grid-template-rows:minmax(0,1fr) auto minmax(0,1fr);align-items:stretch;gap:8px;user-select:none;z-index:2}
.ccn-timeline.left {right:auto;left:8px}.ccn-timeline-controls {pointer-events:auto;display:flex;flex-direction:column;gap:4px;align-items:center}.ccn-timeline-controls:first-child{align-self:end}.ccn-timeline-controls:last-child{align-self:start}.ccn-timeline-controls button {width:29px;height:29px;padding:5px;background:var(--ccn110-bg);backdrop-filter:blur(16px);color:var(--muted);border-radius:10px;box-shadow:0 2px 8px #0000000a}
.ccn-timeline-controls button:hover {color:var(--accent)}.ccn-timeline-range {font-size:8px;line-height:1.35;color:var(--muted);text-align:center;word-break:break-all;font-variant-numeric:tabular-nums;padding:0 2px;pointer-events:none}
.ccn-timeline-rail {pointer-events:auto;flex:0 0 auto;height:7px;min-height:0;position:relative;outline:none;touch-action:none;border-radius:12px;contain:layout style}.ccn-timeline-rail:focus-visible {outline:1px solid var(--accent)}
.ccn-tick {position:absolute;inset-inline:0;top:0;height:7px;border:0;background:transparent;padding:0;border-radius:0;display:flex;align-items:center;justify-content:flex-end;cursor:pointer}
.ccn-tick:hover {border:0;background:transparent}.left .ccn-tick {justify-content:flex-start}
.ccn-tick-line {display:block;width:14px;height:2px;background:var(--muted);opacity:.34;border-radius:3px;transform-origin:right center;transition:transform 100ms ease-out,opacity 100ms ease-out,background-color 120ms ease;pointer-events:none}
.left .ccn-tick-line {transform-origin:left center}.ccn-tick.active .ccn-tick-line {opacity:1;background:var(--accent)}
.ccn-tick-marker {position:absolute;right:-4px;top:50%;width:3px;height:3px;border-radius:50%;background:#ba9658;transform:translateY(-50%);opacity:.85}.left .ccn-tick-marker {left:-4px;right:auto}.ccn-tick-marker.branch {background:var(--accent);border-radius:1px;opacity:.55}
.ccn-timeline-preview {pointer-events:auto;position:fixed;width:min(296px,calc(100vw - 70px));max-height:min(340px,calc(100dvh - 16px));overflow:auto;padding:16px;border-radius:15px;border:1px solid var(--line);background:var(--ccn110-bg);backdrop-filter:blur(24px) saturate(1.25);box-shadow:var(--ccn110-shadow);z-index:5;animation:ccn110-enter 130ms ease-out}
.ccn-timeline-preview .preview-meta {display:flex;align-items:center;gap:8px;font-size:10px;color:var(--muted);margin-bottom:9px}.ccn-timeline-preview p {font-size:12px;line-height:1.8;margin:0;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:7;-webkit-box-orient:vertical;overflow:hidden}.ccn-timeline-preview .preview-actions {display:flex;gap:7px;align-items:center;justify-content:space-between;margin-top:13px}.ccn-timeline-preview button {font-size:11px;display:flex;align-items:center;gap:5px}.preview-tip {font-size:9px;color:var(--muted)}
.ccn-timeline-empty {font-size:9px;color:var(--muted);writing-mode:vertical-rl;align-self:center;letter-spacing:1px}
.ccn-top-dialog::backdrop {background:rgba(16,31,26,.34);backdrop-filter:blur(4px)}
.ccn-top-dialog .modal {background:var(--ccn110-bg);backdrop-filter:blur(28px) saturate(1.2);border-radius:20px;border:1px solid var(--line);box-shadow:var(--ccn110-shadow);animation:ccn110-enter 150ms ease-out}.modal-head {padding:19px 22px}.modal-head h2 {font-size:16px;font-weight:620;letter-spacing:-.2px}.ccn-modal-close {background:transparent;border:0;border-radius:10px}.modal-body {padding:18px 22px}.modal-foot {padding:14px 22px;background:var(--ccn110-card)}
.ccn-export-summary {border-radius:13px;padding:15px;background:var(--accent-bg);margin-bottom:17px}.ccn-export-summary strong {font-size:14px}.ccn-export-summary small {font-size:11px}.ccn-quick button {padding:10px;font-size:12px}.notice {border-radius:11px;font-size:11px;line-height:1.7}
.export-grid {gap:9px;margin-top:16px}.format {border-radius:12px;padding:13px 12px;background:var(--ccn110-card);min-height:74px;position:relative}.format b {font-size:12px;font-weight:600}.format small {font-size:10px;line-height:1.5}.format.selected {border-color:var(--accent);box-shadow:0 0 0 1px color-mix(in srgb,var(--accent) 8%,transparent);background:var(--accent-bg)}
.format.selected:after {content:'✓';position:absolute;top:9px;right:10px;font-size:11px;color:var(--accent)}
.ccn-stat-grid {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:2px 0 14px}.ccn-stat-card {padding:13px 10px;border:1px solid var(--line);border-radius:12px;background:var(--ccn110-card)}.ccn-stat-card strong {display:block;font-size:20px;font-weight:550;line-height:1.5}.ccn-stat-card small {font-size:10px}
.ccn-scan-status {font-size:12px;line-height:1.8;color:var(--muted);white-space:pre-wrap}.ccn-scan-warning {border-left:2px solid #bd9559;padding:8px 12px;font-size:11px;line-height:1.7;background:var(--panel);border-radius:0 8px 8px 0;margin-top:12px}.ccn-scan-progress {height:7px;border:0;border-radius:5px;overflow:hidden;width:100%;accent-color:var(--accent);margin:12px 0}
.ccn-cache-actions {display:flex;gap:7px;flex-wrap:wrap;margin:10px 0}.cache-row {padding:12px;border:1px solid var(--line);border-radius:12px;background:var(--ccn110-card);margin:7px 0}.cache-row .grow {line-height:1.8}.cache-row button {font-size:11px}.history-list {max-height:42dvh}
@keyframes ccn110-enter {from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:translateY(0)}}
@media(max-width:650px) {.panel:not(.native){top:8px;bottom:8px}.ccn-top-dialog .modal{border-radius:15px}.modal-head,.modal-body,.modal-foot{padding:12px}.ccn-stat-grid{gap:6px}.ccn-stat-card strong{font-size:17px}}
@media(max-height:620px) {.head{padding:10px 14px 8px}.ccn-mode-switch{margin-bottom:8px}.ccn-mode-switch button{padding:5px 2px}.context{padding:0 14px}.ccn-workspace-actions{margin-top:8px}.ccn-workspace-actions button{padding:7px 4px}.search{margin-top:8px}.ccn-timeline{top:24px;bottom:24px}}
@media(max-height:400px) {.panel:not(.native){overflow:auto}.ccn-mode-switch{margin:0 10px 6px}.context .meta{display:none}.ccn-workspace-actions{margin:5px 10px}.head{padding:7px 10px}.ccn-workspace-actions button{padding:5px}.ccn-timeline-controls{gap:2px}.ccn-timeline-controls button{width:25px;height:25px;padding:3px}}
@media(prefers-reduced-motion:reduce) {*,*::before,*::after{animation:none!important;transition:none!important}.ccn-tick-line{will-change:auto}}
`;
