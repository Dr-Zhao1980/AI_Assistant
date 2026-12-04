import { parseConversation, mergeConversation, getAllPathIds, getPath, branchLeaves, contentHash, LRUCache } from '../core';
import { DEFAULT_SETTINGS, type Conversation, type MessageNode, type Revision, type Settings } from '../core/types';
import { ConversationStore } from '../storage';
import { ExtensionStore, type StorePort } from '../storage/port';
import { SearchIndex } from '../search';
import { NavigationEngine } from '../navigation';
import { createNavigationAdapter, navigationCapabilities, getMessageElements, getMessageIdentity } from '../adapters/navigation';
import { PageBridge, routeConversationId, isTemporaryRoute, ADAPTER_VERSION, type PageEvent } from '../adapters/bridge';
import { DomCollector } from '../adapters/dom';
import { NavigatorUI, type UIModel } from './index';
import { exportConversation, exportBatch, downloadExport, openPrintView, collectResources, selectNodes } from '../export';
import { readImportFile } from '../core/import';
import { logAction, diagnosticSnapshot, clearDiagnosticEvents } from './final-diagnostics';
import { exportSelection } from './final-presentation';
import { ScanClient, ResourceClient, normalizeFileId, type ResourceContext, type ScanProgress, type ScanSummary } from '../scan';

const pause=()=>new Promise<void>(r=>setTimeout(r,0));
const safeSettings=(raw:unknown):Settings=>{
 const s={...DEFAULT_SETTINGS};if(!raw||typeof raw!=='object')return s;const r=raw as Record<string,unknown>;
 for(const k of ['collapsed','hideBubble','bubbleAutoHide','persistence','capture','experimentalNavigation','allowResync'] as const)if(typeof r[k]==='boolean')s[k]=r[k] as boolean;
 for(const [k,min,max] of [['width',280,620],['bubbleY',.05,.8],['bubbleOpacity',.2,1],['retentionDays',1,3650],['maxStorageMB',8,4096]] as const)if(typeof r[k]==='number'&&Number.isFinite(r[k]))s[k]=Math.max(min,Math.min(max,r[k] as number));
 for(const [k,choices]of [['theme',['auto','light','dark']],['side',['left','right']],['cacheMode',['full','outline']],['outline',['questions','answers','detail']],['panelMode',['overlay','docked','native']],['displayMode',['minimized','expanded','timeline']],['timelineRoles',['questions','all']]] as const)if(choices.includes(r[k] as never))(s as any)[k]=r[k];
 if(!['minimized','expanded','timeline'].includes(String(r.displayMode)))s.displayMode=s.collapsed?'minimized':'expanded';
 s.collapsed=s.displayMode!=='expanded';
 if(typeof r.scopeLabel==='string')s.scopeLabel=r.scopeLabel.trim().slice(0,80);
 // Migrate the old optional navigation default once; a later opt-out is preserved.
 if(r.directJumpRevision!==2)s.experimentalNavigation=true;s.directJumpRevision=2;return s;
};
type PendingWrite={conv:Conversation;ids:Set<string>;revisions:Revision[]};
export class NavigatorRuntime {
 private owner:HTMLElement|null=null;private ownHostObserver:MutationObserver|null=null;private ownerHeartbeat:ReturnType<typeof setInterval>|null=null;
 private readPath:string[]|null=null;private readNodes:Conversation['nodes']|null=null;private readIds=new Map<string,string>();
 private liveExpectedTail:string|undefined;private liveRetry=0;private liveRetryArmed=false;
 private claimOwner():boolean{
  const id='ccn-runtime-owner-v113',probe='ccn-runtime-probe-v113';
  const current=document.getElementById(id);
  if(current){current.removeAttribute('data-ccn-ack');current.dispatchEvent(new Event(probe));if(current.getAttribute('data-ccn-ack')==='alive')return false;current.remove();}
  // Only reclaim roots created by CCN, never arbitrary website / extension nodes.
  for(const root of document.querySelectorAll('[data-ccn-root][data-ccn-owner]'))if(root.id==='ccn-root')root.remove();
  document.getElementById('ccn-native-rail-style-v113')?.remove();for(const e of document.querySelectorAll('[data-ccn-muted-native-rail]'))e.removeAttribute('data-ccn-muted-native-rail');
  const lease=document.createElement('meta');lease.id=id;lease.dataset.owner=this.platform;
  const respond=()=>{if(!this.disposed&&lease.isConnected){if(this.platform==='extension'&&!globalThis.chrome?.runtime?.id){this.destroy();return;}lease.setAttribute('data-ccn-ack','alive');}};
  lease.addEventListener(probe,respond);document.documentElement.append(lease);this.owner=lease;
  this.unsubscribe.push(()=>{lease.removeEventListener(probe,respond);if(lease.isConnected)lease.remove();});
  return true;
 }
 private monitorOwner(){
  if(!this.owner||!this.ui)return;const root=this.ui.host,lease=this.owner;
  const maintain=()=>{if(this.disposed)return;if(!lease.isConnected||document.getElementById(lease.id)!==lease||this.platform==='extension'&&!globalThis.chrome?.runtime?.id){this.destroy();return;}if(document.body&&!root.isConnected)document.body.append(root);for(const other of document.querySelectorAll('#ccn-root[data-ccn-root][data-ccn-owner]'))if(other!==root)other.remove();};
  this.ownHostObserver=new MutationObserver(maintain);this.ownHostObserver.observe(document.documentElement,{childList:true});if(document.body)this.ownHostObserver.observe(document.body,{childList:true});
  this.ownerHeartbeat=setInterval(maintain,2000);maintain();
 }
 private beginExpectedTurn(){if(!this.liveRetryArmed){this.liveExpectedTail=this.current?.activePath.at(-1);this.liveRetry=0;this.liveRetryArmed=true;}}
 private store:StorePort;private settings:Settings={...DEFAULT_SETTINGS};private current:Conversation|null=null;
 private lru=new LRUCache<string,Conversation>(4);private index=new SearchIndex();private scope='ephemeral:'+crypto.randomUUID();private scopeStatus='当前标签页暂存';private identity='';private identityTime=0;
 private pageIdentityEpoch=0;private pageIdentityRevision=-1;private pageIdentityPending=false;private pageRouteEpoch=0;
 private unattributed=new Map<string,Conversation>();private deferredNetwork=new Map<string,Extract<PageEvent,{type:'conversation'}>>();
 private bridge:PageBridge|null=null;private dom:DomCollector|null=null;private nav:NavigationEngine|null=null;private ui:NavigatorUI|null=null;
 private status='正在初始化…';private routeVersion=0;private requestedRoute='';private selectedNodeId='';private pending=new Map<string,PendingWrite>();private saveTimer:ReturnType<typeof setTimeout>|null=null;private writeChain=Promise.resolve();
 private capturePausedUntil=0;private errors:{at:string;code:string}[]=[];private lastNavigation:unknown=null;private bridgeReady=false;private disposed=false;
 private remoteTabId:number|undefined;private unsubscribe:(()=>void)[]=[];private restoreSelection='';private readTimer:ReturnType<typeof setTimeout>|null=null;private lastScopeFetch=0;private inputImport:HTMLInputElement|null=null;
 private indexController=new AbortController();private indexJobs=new Set<Promise<void>>();private localViewId:string|null=null;private nativeAttachVersion=0;private nativeIncognito=false;private liveIndexTask=Promise.resolve();private writeGeneration=0;
 private navigationSerial=0;private navigationStatusUntil=0;private lastNativeOutcome="";
 private autoSyncTimer:ReturnType<typeof setTimeout>|null=null;private autoSyncRoute='';private autoSyncAt=0;private lastCompleteNetworkRoute='';private nativePreparation='not-observed';
 private liveSyncTimer:ReturnType<typeof setTimeout>|null=null;private liveSyncBusy=false;private liveSyncLast=0;private liveSyncController:AbortController|null=null;private liveSyncKey='';private liveSyncWanted=false;private liveGeneration=false;private liveGenerationAt=0;
 private lastLimitCheck=new Map<string,number>();private overBudgetScopes=new Set<string>();
 private scanner:ScanClient|null=null;private resourceClient:ResourceClient|null=null;private scanController:AbortController|null=null;
 private scanState:{running:boolean;found:number;completed:number;nodes:number;detail:string;warning?:string}={running:false,found:0,completed:0,nodes:0,detail:''};
 constructor(private platform:'extension'|'userscript'|'native',store?:StorePort){this.store=store||(platform==='userscript'?new ConversationStore('ccn-userscript-v1'):new ExtensionStore());}
 async start(){
  if(this.platform!=='native'&&!this.claimOwner()){this.store.close();this.disposed=true;return;}
  try{await this.store.ready();const raw=await this.store.getSetting('ccn:settings',DEFAULT_SETTINGS);this.settings=safeSettings(raw);if(raw?.directJumpRevision!==2)await this.store.setSetting('ccn:settings',this.settings).catch(()=>this.error('settings-migration'));}catch{this.settings.persistence=false;this.error('database-open');}
  if(this.disposed)return;
  // Two installation variants may both wait for storage. Recheck the ownership marker after that await.
  if(this.platform!=='native'&&(!this.owner?.isConnected||document.getElementById(this.owner.id)!==this.owner)){this.destroy();return;}
  if(this.platform!=='native'){
   if(this.settings.scopeLabel)this.scopeStatus='等待账号确认；可在设置重新选择本地资料区';
   this.bridge=new PageBridge();this.unsubscribe.push(this.bridge.on(event=>void this.pageEvent(event)));
   this.scanner=new ScanClient();
   this.resourceClient=new ResourceClient();
   this.nav=new NavigationEngine(createNavigationAdapter({experimental:()=>this.settings.experimentalNavigation,contextKey:()=>`${this.scope}|${this.routeVersion}|${routeConversationId()}`,requestNative:(node,c,signal)=>this.bridge!.request({type:'navigate',conversationId:c.id,node:{id:node.id,messageId:node.messageId,turnId:node.turnId,role:node.role}},signal)}));
  }
  this.ui=new NavigatorUI(this.model(),(name,data)=>this.action(name,data));this.monitorOwner();
  if(this.platform==='native'){await this.attachNative();chrome.tabs.onActivated.addListener(this.tabChanged);chrome.tabs.onUpdated.addListener(this.tabUpdated);this.unsubscribe.push(()=>chrome.tabs.onActivated.removeListener(this.tabChanged),()=>chrome.tabs.onUpdated.removeListener(this.tabUpdated));}
  else{
   this.dom=new DomCollector(c=>void this.ingest(c),()=>this.scope,()=>{const c=this.current;return c?Object.values(c.nodes).flatMap(n=>n.messageId&&n.messageId!==n.id?[n.id,n.messageId]:[n.id]):[];},()=>{this.beginExpectedTurn();this.queueLiveSync();});this.dom.setEnabled(this.settings.capture);this.requestedRoute=routeConversationId()||'local-new-chat';await this.restore(this.requestedRoute);if(this.disposed)return;this.dom.flush();this.queueAutoSync();
   const checkRoute=()=>{if(document.hidden||!this.settings.capture)return;const id=routeConversationId()||'local-new-chat';if(id!==this.requestedRoute&&!this.localViewId){this.requestedRoute=id;this.resetLiveSync();this.lastCompleteNetworkRoute='';this.autoSyncRoute='';this.nativePreparation='not-observed';this.routeVersion++;this.navigationStatusUntil=0;this.nav?.cancel('网页会话已切换');this.current=null;this.selectedNodeId='';this.dom?.reset();this.render();void this.restore(id);this.queueAutoSync();}};const routeTimer=setInterval(checkRoute,850);this.unsubscribe.push(()=>clearInterval(routeTimer));
   this.bridge!.post({type:'configure',capture:this.settings.capture,experimental:this.settings.experimentalNavigation});this.bridge!.hello();
   // Retry handshake only during startup; no polling or unlimited endpoint requests.
   const t1=setTimeout(()=>{if(!this.bridgeReady)this.bridge?.hello();},700);const t2=setTimeout(()=>{if(!this.bridgeReady){this.bridge?.hello();this.status='页面桥接未就绪，使用已挂载消息；刷新页面可重试';this.render();}},2200);this.unsubscribe.push(()=>{clearTimeout(t1);clearTimeout(t2);});
   const visibility=()=>{if(document.hidden){this.dom?.flush();void this.flush();}};const pagehide=()=>{this.dom?.flush();void this.flush();};document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',pagehide);this.unsubscribe.push(()=>{document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',pagehide);});
   const scroll=()=>{if(this.readTimer||document.hidden)return;this.readTimer=setTimeout(()=>{this.readTimer=null;this.trackRead();},350);};document.addEventListener('scroll',scroll,{capture:true,passive:true});this.unsubscribe.push(()=>document.removeEventListener('scroll',scroll,true));
   if(this.store instanceof ConversationStore)this.unsubscribe.push(this.store.onChange(e=>this.cacheChanged(e.scope,e.conversationId,e.operation)));
   if(document.querySelector('#ai-toc-v2_2'))this.status='检测到旧版 AI 目录；建议关闭旧脚本，以免两个导航面板重叠';
  }
  if(this.platform!=='userscript'){chrome.runtime.onMessage.addListener(this.extensionMessage);this.unsubscribe.push(()=>chrome.runtime.onMessage.removeListener(this.extensionMessage));}
  this.applyDock();this.render();
 }
 private model():UIModel{return {conversation:this.current,settings:this.settings,status:this.status,scope:this.scope,scopeStatus:this.scopeStatus,selectedNodeId:this.selectedNodeId,platform:this.platform};}
 private render(){if(this.disposed)return;this.ui?.update(this.model());if(this.platform==='extension'){try{void chrome.runtime.sendMessage({type:'ccn-state-changed'}).catch(()=>{});}catch{/* an unloaded extension cannot publish */}}}
 private error(code:string){this.errors.push({at:new Date().toISOString(),code});if(this.errors.length>60)this.errors.shift();}
 private indexConversation(c:Conversation,ids?:string[]):Promise<void>{
  if(this.disposed||c.scope!==this.scope)return Promise.resolve();const signal=this.indexController.signal;
  const task=(async()=>{try{if((ids?.length??Object.keys(c.nodes).length)<=128)this.index.updateConversation(c,ids);else await this.index.updateConversationAsync(c,ids,signal);}catch(e){if(!(e instanceof DOMException&&e.name==='AbortError'))this.error('search-index');}})();
  this.indexJobs.add(task);void task.finally(()=>this.indexJobs.delete(task));return task;
 }
 private cacheChanged(scope:string,id:string|undefined,operation:'save'|'delete'|'clear'){
  if(scope!==this.scope)return;this.lastScopeFetch=0;
  if(operation==='clear'||operation==='delete'){
   for(const [key,p]of this.pending)if(p.conv.scope===scope&&(!id||p.conv.id===id))this.pending.delete(key);
   if(operation==='clear'){this.lru.clear();this.index.clear();}else if(id){this.lru.delete(scope+'|'+id);this.index.removeConversation(id);}
   if(!id||this.current?.id===id){this.current=null;this.selectedNodeId='';this.localViewId=null;this.status='此资料区的本地缓存已在另一页面清理';this.render();}return;
  }
  if(!id||id===this.current?.id)void this.reloadFromStore();else if(id){this.lru.delete(scope+'|'+id);this.index.removeConversation(id);}
 }
 private async pageEvent(event:PageEvent){
  if(this.disposed||(!this.settings.capture&&event.type!=='ready'))return;
  const rememberUnknown=(conv:Conversation|null)=>{
   if(!conv||!conv.scope.startsWith('ephemeral:'))return;
   const key=conv.scope+'|'+conv.id;this.unattributed.delete(key);this.unattributed.set(key,conv);
   while(this.unattributed.size>4)this.unattributed.delete(this.unattributed.keys().next().value!);
  };
  if(event.type==='ready'){this.bridgeReady=true;this.bridge?.post({type:'configure',capture:this.settings.capture,experimental:this.settings.experimentalNavigation});this.dom?.scan();this.queueAutoSync();return;}
  if(event.type==='status'){if(event.code==='live-turn-start'){this.beginExpectedTurn();this.liveGeneration=true;this.liveGenerationAt=Date.now();this.dom?.beginLive();return;}if(event.code==='live-turn-end'){this.liveGeneration=false;this.dom?.finishLive();this.queueLiveSync();return;}if(event.code.startsWith('native-history-'))this.nativePreparation=event.code;else this.error(event.code);return;}
  if(event.type==='result'){if(event.detail&&Date.now()<this.navigationStatusUntil)this.lastNativeOutcome=event.detail;return;}
  if(event.type==='route'){
   const previousEpoch=this.pageRouteEpoch;
   if(event.epoch<previousEpoch||event.url!==location.href)return;this.pageRouteEpoch=event.epoch;this.deferredNetwork.clear();
   const id=routeConversationId(event.url)||'local-new-chat';if(event.epoch===previousEpoch&&id===this.requestedRoute)return;
   // A→B→A may finish before either postMessage callback runs. A new entry epoch
   // must still invalidate the old DOM navigation even when the URL/id matches.
   rememberUnknown(this.current);this.requestedRoute=id;this.resetLiveSync();this.lastCompleteNetworkRoute='';this.autoSyncRoute='';this.nativePreparation='not-observed';this.routeVersion++;this.navigationStatusUntil=0;this.nav?.cancel('网页会话已切换');this.current=null;this.selectedNodeId='';this.ui?.selected.clear();this.dom?.reset();this.status='正在恢复当前对话索引…';this.render();await this.restore(id);this.dom?.scan();this.queueAutoSync();return;
  }
  if(event.type==='identity'){
   if(event.epoch<this.pageIdentityEpoch||event.revision<this.pageIdentityRevision)return;
   const changed=event.epoch!==this.pageIdentityEpoch;this.pageIdentityEpoch=event.epoch;this.pageIdentityRevision=event.revision;
   this.pageIdentityPending=event.pending;this.identityTime=Math.max(this.identityTime,event.observedAt);
   if(event.pending){
    // DOM carries no request identity. Pause it while identity is being checked;
    // structured responses are held with their original request context below.
    this.capturePausedUntil=Number.POSITIVE_INFINITY;if(!this.scope.startsWith('ephemeral:'))this.dom?.setEnabled(false,true);
   }
   if(changed){
    rememberUnknown(this.current);this.identity='';this.deferredNetwork.clear();this.lastCompleteNetworkRoute='';this.autoSyncRoute='';
    await this.changeScope('ephemeral:'+crypto.randomUUID(),'账号变化后暂存');this.dom?.reset();
    if(event.revision!==this.pageIdentityRevision)return;
   }
   if(event.pending){if(this.scope.startsWith('ephemeral:'))this.dom?.setEnabled(this.settings.capture);return;}
   const key=event.confirmed?event.userKey+':'+event.workspaceKey:'';
   this.identity=key;this.capturePausedUntil=0;
   if(!key&&this.scope.startsWith('account:')){
    rememberUnknown(this.current);await this.changeScope('ephemeral:'+crypto.randomUUID(),'身份未确认 · 当前标签页暂存');
    if(event.revision!==this.pageIdentityRevision)return;
   }
   // Recognizing an account does not reattribute an earlier unknown snapshot.
   // A confirmed request-context below activates its account namespace. Until
   // then, the complete first snapshot and DOM remain visible in memory only.
   if(this.scope.startsWith('ephemeral:')){
    this.scopeStatus=key?'账号已确认 · 旧快照仅暂存':'身份未确认 · 当前标签页暂存';
    if(changed)this.status='账号或工作区已改变；旧资料区已隔离';
   }
   this.dom?.setEnabled(this.settings.capture);this.dom?.scan();this.render();this.queueAutoSync();if(this.liveSyncWanted)this.queueLiveSync();
   const deferred=[...this.deferredNetwork.values()];this.deferredNetwork.clear();
   for(const snapshot of deferred)await this.pageEvent(snapshot);
   return;
  }
  if(event.type==='conversation'){
   const id=routeConversationId();if(id&&event.conversation.id!==id)return;
   if(event.route!==location.href||event.routeEpoch<this.pageRouteEpoch||event.context.epoch!==this.pageIdentityEpoch){this.error('stale-context-response');return;}
   this.pageRouteEpoch=event.routeEpoch;
   if(this.pageIdentityPending){
    const key=event.context.epoch+'|'+event.context.userKey+'|'+event.context.workspaceKey+'|'+event.context.confirmed+'|'+event.conversation.id;
    const previous=this.deferredNetwork.get(key);
    if(previous)try{event={...event,conversation:mergeConversation(previous.conversation,event.conversation).conversation};}catch{/* replacement still retains its captured context */}
    this.deferredNetwork.set(key,event);while(this.deferredNetwork.size>4)this.deferredNetwork.delete(this.deferredNetwork.keys().next().value!);return;
   }
   const epoch=this.pageIdentityEpoch,revision=this.pageIdentityRevision;
   if(event.context.confirmed){
    const key=event.context.userKey+':'+event.context.workspaceKey;
    if(key!==this.identity){this.error('unconfirmed-context-response');return;}
    const scope=this.settings.scopeLabel?'manual:'+contentHash(this.settings.scopeLabel)+':'+key:'account:'+key;
    if(this.scope!==scope){
     rememberUnknown(this.current);await this.changeScope(scope,this.settings.scopeLabel?'本地资料区：'+this.settings.scopeLabel:'当前账号 · 当前工作区');
     if(epoch!==this.pageIdentityEpoch||revision!==this.pageIdentityRevision||event.route!==location.href)return;this.dom?.reset();
    }
   }else if(!this.scope.startsWith('ephemeral:')&&!(this.settings.scopeLabel&&this.scope==='manual:'+contentHash(this.settings.scopeLabel))){
    const unknown=parseConversation(event.conversation,{scope:'ephemeral:unattributed:'+epoch,source:'network',requestStartedAt:event.startedAt,observedAt:event.conversation.updatedAt});
    rememberUnknown(unknown);this.error('unattributed-response-memory-only');return;
   }
   const conv=parseConversation(event.conversation,{scope:this.scope,source:'network',requestStartedAt:event.startedAt,observedAt:event.conversation.updatedAt});if(!conv)return;
   conv.temporary=event.conversation.temporary||isTemporaryRoute();if(conv.completeness==='complete')this.lastCompleteNetworkRoute=location.href;await this.ingest(conv);return;
  }
 }
 private queueAutoSync(){
  if(!this.settings.capture||!this.settings.allowResync||this.platform==='native'||this.disposed)return;
  const id=routeConversationId();if(!id||isTemporaryRoute()||this.lastCompleteNetworkRoute===location.href&&this.current?.id===id&&this.current.completeness==='complete')return;
  if(this.autoSyncRoute===id&&Date.now()-this.autoSyncAt<60000)return;
  if(this.autoSyncTimer)clearTimeout(this.autoSyncTimer);
  this.autoSyncTimer=setTimeout(async()=>{this.autoSyncTimer=null;if(this.disposed||!this.settings.capture||!this.settings.allowResync||routeConversationId()!==id||this.lastCompleteNetworkRoute===location.href&&this.current?.id===id&&this.current.completeness==='complete')return;
   if(!this.bridgeReady)return;this.autoSyncRoute=id;this.autoSyncAt=Date.now();
   const ok=await this.bridge?.request({type:'resync',conversationId:id});if(!ok&&routeConversationId()===id&&this.settings.capture){this.error('auto-resync-unavailable');this.dom?.scan();if(this.current?.completeness!=='complete'){this.status='已挂载消息可直接定位；完整会话暂不可用，滚动会继续补充';this.render();}}
  },1200);
 }
 private resetLiveSync(){this.liveExpectedTail=undefined;this.liveRetry=0;this.liveRetryArmed=false;this.dom?.cancelLive();if(this.liveSyncTimer)clearTimeout(this.liveSyncTimer);this.liveSyncTimer=null;this.liveSyncController?.abort();this.liveSyncController=null;this.liveSyncBusy=false;this.liveSyncWanted=false;this.liveGeneration=false;this.liveGenerationAt=0;this.liveSyncLast=0;this.liveSyncKey='';}
 private queueLiveSync(delay=1800){
  if(this.disposed||this.platform==='native'||!this.settings.capture||!this.settings.allowResync||!this.bridgeReady||isTemporaryRoute()||this.localViewId||this.scanState.running)return;
  const id=routeConversationId();if(!id)return;const key=this.scope+'|'+this.routeVersion+'|'+location.href;
  if(this.liveSyncKey!==key){this.liveSyncKey=key;this.liveSyncLast=0;}
  if(this.liveGeneration&&Date.now()-this.liveGenerationAt<1800000){this.liveSyncWanted=true;return;}
  if(this.liveSyncBusy){this.liveSyncWanted=true;return;}
  if(this.liveSyncTimer)clearTimeout(this.liveSyncTimer);
  this.liveSyncTimer=setTimeout(async()=>{this.liveSyncTimer=null;
   if(this.disposed||!this.settings.capture||!this.settings.allowResync||this.scanState.running||this.localViewId||this.liveSyncKey!==key||key!==this.scope+'|'+this.routeVersion+'|'+location.href)return;
   if(this.liveGeneration&&Date.now()-this.liveGenerationAt<1800000){this.liveSyncWanted=true;return;}
   if(this.pageIdentityPending){this.liveSyncWanted=true;return;}
   if(this.liveSyncBusy){this.liveSyncWanted=true;return;}
   this.liveSyncBusy=true;this.liveSyncWanted=false;this.liveSyncLast=Date.now();const controller=new AbortController();this.liveSyncController=controller;
   let ok=false;try{ok=!!await this.bridge?.request({type:'resync',conversationId:id},controller.signal);}catch{}finally{
    if(this.liveSyncController!==controller)return;this.liveSyncController=null;this.liveSyncBusy=false;
    if(!ok&&!controller.signal.aborted)this.error('live-resync-unavailable');this.dom?.scan();
    if(this.liveSyncWanted){this.liveSyncWanted=false;this.queueLiveSync();}else if(this.liveRetryArmed){const unresolved=!ok||!!this.current?.livePendingIds?.length||this.current?.activePath.at(-1)===this.liveExpectedTail;if(unresolved&&this.liveRetry<3){this.liveRetry++;this.queueLiveSync(6000*2**(this.liveRetry-1));}else {this.liveRetryArmed=false;this.liveRetry=0;}}
   }
  },Math.max(delay,6000-(Date.now()-this.liveSyncLast)));
 }
 private async restore(id:string){const version=this.routeVersion,scope=this.scope;let cached=this.lru.get(scope+'|'+id)||null;
  if(!cached&&!scope.startsWith('ephemeral:'))try{cached=await this.store.loadConversation(scope,id);}catch{this.error('cache-restore');}
  if(version!==this.routeVersion||scope!==this.scope||id!==this.requestedRoute)return;
  this.localViewId=null;
  if(cached){this.current=this.current?.id===id?mergeConversation(cached,this.current).conversation:cached;this.liveIndexTask=this.indexConversation(this.current);this.restoreSelection=cached.readNodeId||'';this.selectedNodeId=this.restoreSelection;this.status='已恢复本地目录；等待网页确认当前路径';}
  else this.status=this.scope.startsWith('ephemeral:')?'仅在当前标签页暂存；等待账号识别，或在设置指定本地资料区':'等待网页会话数据；可导入官方 JSON 或 CCN 备份';this.render();
 }
 private async changeScope(scope:string,label:string){this.resetLiveSync();void this.flush();this.routeVersion++;this.navigationStatusUntil=0;this.nav?.cancel('资料区已改变');this.indexController.abort();this.indexController=new AbortController();this.scope=scope;this.scopeStatus=label;this.current=null;this.localViewId=null;this.lru.clear();this.index.clear();this.selectedNodeId='';this.lastScopeFetch=0;this.ui?.selected.clear();this.requestedRoute=routeConversationId()||'local-new-chat';this.render();await this.restore(this.requestedRoute);}
 private async ingest(incoming:Conversation){
  if(this.disposed||!this.settings.capture||incoming.scope!==this.scope||(Date.now()<this.capturePausedUntil&&!this.scope.startsWith('ephemeral:')))return;
  const liveId=routeConversationId()||'local-new-chat';if(incoming.id!==liveId)return;
  const same=this.current?.id===incoming.id?this.current:this.lru.get(this.scope+'|'+incoming.id)||null;const previousHead=same?.currentNodeId;const oldLength=same?.activePath.length||0;const oldTail=same?.activePath.at(-1);const finished=!!same&&Object.values(incoming.nodes).some(n=>same.nodes[n.id]?.status==='streaming'&&n.status==='complete');const result=mergeConversation(same,incoming);
  const grew=result.conversation.activePath.length>oldLength||result.conversation.activePath.at(-1)!==oldTail;
  if(same&&incoming.source==='dom'&&(grew||finished||incoming.liveWindowStart&&result.changedNodeIds.length>0&&result.conversation.livePendingIds?.length))this.queueLiveSync();
  if(same&&!grew&&!result.changedNodeIds.length&&same.completeness===result.conversation.completeness&&same.title===result.conversation.title&&same.currentNodeId===result.conversation.currentNodeId&&(incoming.source==='dom'||incoming.completeness==='partial'))return;
  this.lru.set(this.scope+'|'+incoming.id,result.conversation);this.liveIndexTask=this.indexConversation(result.conversation,result.changedNodeIds);this.schedule(result.conversation,result.changedNodeIds,result.revisions);
  if(this.localViewId&&this.localViewId!==incoming.id)return;
  this.current=result.conversation;this.requestedRoute=incoming.id;
  if(incoming.source==='network'&&previousHead&&previousHead!==this.current.currentNodeId&&!getAllPathIds(this.current).includes(previousHead))this.nav?.cancel('网页已切换分支');
  if(Date.now()>=this.navigationStatusUntil)this.status=this.current.temporary?'临时聊天：仅保留当前标签页内存':this.scope.startsWith('ephemeral:')?'已建立目录；账号未确认，当前仅暂存':this.settings.persistence?'已同步本地索引 · '+(this.current.livePendingIds?.length?'新消息已显示 · 分支待确认':this.current.completeness==='complete'?'结构化会话':'已挂载消息'):'持久化缓存已暂停';this.render();
 }
 private isPrivateContext(){return this.platform!=='userscript'&&(!!globalThis.chrome?.extension?.inIncognitoContext||this.platform==='native'&&this.nativeIncognito);}
 private schedule(conv:Conversation,ids:string[],revisions:Revision[]=[]){
  if(!this.settings.persistence||this.overBudgetScopes.has(conv.scope)||conv.temporary||conv.scope.startsWith('ephemeral:')||this.isPrivateContext())return;
  const key=conv.scope+'|'+conv.id;const p=this.pending.get(key)||{conv,ids:new Set<string>(),revisions:[]};p.conv=conv;for(const id of ids)p.ids.add(id);p.revisions.push(...revisions);this.pending.set(key,p);
  if(!this.saveTimer)this.saveTimer=setTimeout(()=>{this.saveTimer=null;void this.flush();},800);
 }
 private async flush(){
  if(this.saveTimer)clearTimeout(this.saveTimer);this.saveTimer=null;if(!this.pending.size)return this.writeChain;const writes=[...this.pending.values()],generation=this.writeGeneration;this.pending.clear();
  this.writeChain=this.writeChain.then(async()=>{for(const p of writes){try{
   if(generation!==this.writeGeneration||!this.settings.persistence||this.overBudgetScopes.has(p.conv.scope)||this.isPrivateContext())continue;
   let c=p.conv;if(this.settings.cacheMode==='outline'){const nodes:Record<string,MessageNode>={};for(const id of p.ids){const n=c.nodes[id];if(!n)continue;const content=n.content.slice(0,240);nodes[id]={...n,content,contentHash:contentHash(content),status:'unavailable'};}c={...c,nodes};}
   await this.store.saveDelta(c,[...p.ids],this.settings.cacheMode==='outline'?[]:p.revisions);
   if(Date.now()-(this.lastLimitCheck.get(c.scope)||0)>60000){
    this.lastLimitCheck.set(c.scope,Date.now());const result=await this.store.enforceLimits(c.scope,{maxStorageMB:this.settings.maxStorageMB,retentionDays:this.settings.retentionDays,protectedConversationId:c.id}) as {overBudget?:boolean;deletedIds?:string[]}|undefined;
    if(result?.overBudget){this.overBudgetScopes.add(c.scope);if(c.scope===this.scope){this.status='当前会话已超过缓存预算，本次记录已保留，后续写入暂停；请导出或提高缓存上限';this.render();}}
    if(c.scope===this.scope)for(const id of result?.deletedIds||[]){this.lru.delete(c.scope+'|'+id);this.index.removeConversation(id);}
   }
  }catch{this.status='本地写入失败，当前目录仍在内存中；请导出备份或查看诊断';this.error('cache-write');this.render();}}});
  return this.writeChain;
 }
 private async reloadFromStore(){const id=this.current?.id,scope=this.scope,version=this.routeVersion;if(!id)return;try{const stored=await this.store.loadConversation(scope,id);if(stored&&scope===this.scope&&version===this.routeVersion&&id===this.current?.id){this.current=mergeConversation(this.current,stored).conversation;this.liveIndexTask=this.indexConversation(this.current);this.ui?.invalidate();this.render();}}catch{this.error('cross-tab-refresh');}}
 private trackRead(){if(!this.current||this.platform==='native')return;if(this.readPath!==this.current.activePath||this.readNodes!==this.current.nodes){this.readPath=this.current.activePath;this.readNodes=this.current.nodes;this.readIds.clear();for(const id of this.current.activePath){const n=this.current.nodes[id];if(n){this.readIds.set(id,id);if(n.messageId)this.readIds.set(n.messageId,id);}}}const ids=this.readIds;
  const candidates=getMessageElements().filter(e=>{const r=e.getBoundingClientRect();return r.bottom>80&&r.top<window.innerHeight-100;}).sort((a,b)=>Math.abs(a.getBoundingClientRect().top-100)-Math.abs(b.getBoundingClientRect().top-100));
  for(const e of candidates){const identity=getMessageIdentity(e);const id=identity.messageIds.map(x=>ids.get(x)).find(Boolean)||(identity.nodeId?ids.get(identity.nodeId):undefined);if(id&&id!==this.selectedNodeId){this.selectedNodeId=id;this.current.readNodeId=id;this.current.recentNodeIds=[id,...(this.current.recentNodeIds||[]).filter(x=>x!==id)].slice(0,30);this.schedule(this.current,[]);this.ui?.update(this.model());return;}}
 }
 private diagnostics(){return diagnosticSnapshot(this,{version:'1.1.3',adapterVersion:ADAPTER_VERSION,platform:this.platform,browser:navigator.userAgent,bridgeReady:this.bridgeReady,dataSource:this.current?.source||'none',completeness:this.current?.completeness||'none',messages:Object.values(this.current?.nodes||{}).filter(n=>!n.hidden).length,paths:this.current?branchLeaves(this.current).length:0,persistence:this.settings.persistence,accountIsolated:!this.scope.startsWith('ephemeral:'),temporary:!!this.current?.temporary,capabilities:this.platform==='native'?{nativePanel:true}:navigationCapabilities(),nativeHistoryPreparation:this.nativePreparation,activePathCount:this.current?.activePath.length||0,activeQuestionCount:this.current?.activePath.filter(id=>this.current?.nodes[id]?.role==='user').length||0,directJumpEnabled:this.settings.experimentalNavigation,liveUpdate:{ownerRoots:document.querySelectorAll('#ccn-root[data-ccn-root]').length,ownerLease:!!this.owner?.isConnected,nativeRailsMuted:Number(this.ui?.host.dataset.ccnNativeRailCount||0),pendingNodes:this.current?.livePendingIds?.length||0,generating:this.liveGeneration,retryCount:this.liveRetry,syncBusy:this.liveSyncBusy},lastNavigation:this.lastNavigation,errors:this.errors});}
 async action(name:string,data?:any):Promise<any>{
  const started=performance.now();try{const result=await this.doAction(name,data);try{logAction(this,name,result,data,started);}catch{}return result;}catch(e){try{logAction(this,name,null,data,started,true);}catch{}this.error('action-'+name);const message=e instanceof Error?e.message:'操作失败';this.ui?.toast(message);if(['export','import','batch-export'].includes(name))throw e;return null;}
 }
 private async doAction(name:string,data?:any):Promise<any>{
  const c=this.current;
  if(this.platform==='native'&&['show-scan','scan-all','cancel-scan'].includes(name)){
   if(this.remoteTabId===undefined){this.ui?.toast('请先选择 ChatGPT 标签页');return;}
   return chrome.tabs.sendMessage(this.remoteTabId,{type:'ccn-scan-ui',action:name});
  }
  if(name==='show-scan'){(this.ui as any)?.showScan(this.scanState);return;}
  if(name==='scan-all')return this.scanAll();
  if(name==='cancel-scan'){this.scanController?.abort();this.scanner?.cancel();return;}
  if(name==='compact-cache'){const scope=this.scope;await this.flush();const result=await this.store.compact(scope);if(scope===this.scope)this.ui?.toast('已重新核对缓存索引与体积，已有正文和收藏已保留');return result;}
  if(name==='compressed-backup'){const scope=this.scope;await this.flush();const backup=await this.store.exportCompressedBackup(scope);if(scope!==this.scope)throw new Error('资料区已改变，备份已取消');this.downloadJSON(backup,'CCN-backup-'+new Date().toISOString().slice(0,10)+'.compressed.json');return;}
  if(this.platform==='native'&&['navigate','navigate-detail','switch-branch','boundary','resume-reading','resync','cancel-navigation'].includes(name)){if(this.remoteTabId===undefined){this.ui?.toast('请切换到一个 ChatGPT 标签页');return;}const response=await chrome.tabs.sendMessage(this.remoteTabId,{type:'ccn-ui',action:name,data});if(response?.model)this.acceptNative(response.model);return response;}
  if(name==='settings'){
   if(data?.displayMode!==undefined)data={...data,collapsed:data.displayMode!=='expanded'};
   else if(data?.collapsed!==undefined)data={...data,displayMode:data.collapsed?'minimized':'expanded'};
   if(data?.capture===false||data?.persistence===false||data?.scopeLabel!==undefined)this.scanController?.abort();
   const old=this.settings;this.settings=safeSettings({...old,...data});
   if(data.capture===false)this.resetLiveSync();if(data.capture===false||data.persistence===false){this.writeGeneration++;this.pending.clear();if(this.saveTimer)clearTimeout(this.saveTimer);this.saveTimer=null;}
   await this.store.setSetting('ccn:settings',this.settings).catch(()=>this.error('settings-write'));
   if(data.scopeLabel!==undefined&&(old.scopeLabel!==this.settings.scopeLabel||this.scope.startsWith('ephemeral:'))){const id=this.identity?':'+this.identity:'';await this.changeScope(this.settings.scopeLabel?'manual:'+contentHash(this.settings.scopeLabel)+id:this.identity?'account:'+this.identity:'ephemeral:'+crypto.randomUUID(),this.settings.scopeLabel?'本地资料区：'+this.settings.scopeLabel:this.identity?'当前账号 · 当前工作区':'当前标签页暂存');this.dom?.reset();}
   if(data.capture===false||data.persistence===false)this.status=data.capture===false?'采集已停止':'持久化缓存已暂停';if(data.capture===false)this.nav?.cancel();this.dom?.setEnabled(this.settings.capture);if(this.settings.capture&&this.settings.allowResync)this.queueAutoSync();this.bridge?.post({type:'configure',capture:this.settings.capture,experimental:this.settings.experimentalNavigation});
   if(this.settings.panelMode==='native'&&old.panelMode!=='native'&&this.platform==='extension'){const result=await chrome.runtime.sendMessage({type:'ccn-open-sidepanel'});if(result?.ok)this.settings.collapsed=true;else{this.settings.panelMode='overlay';this.ui?.toast('当前浏览器无法打开原生侧栏，已使用网页面板');}}
   if(data.retentionDays!==undefined||data.maxStorageMB!==undefined){this.overBudgetScopes.delete(this.scope);this.lastLimitCheck.delete(this.scope);const result=await this.store.enforceLimits(this.scope,{...this.settings,protectedConversationId:this.current?.id}) as {overBudget?:boolean}|undefined;if(result?.overBudget){this.overBudgetScopes.add(this.scope);this.status='当前会话超过缓存预算，后续写入暂停；请导出或提高上限';}}
   if(this.platform==='native'&&this.remoteTabId!==undefined)void chrome.tabs.sendMessage(this.remoteTabId,{type:'ccn-ui',action:'settings',data}).catch(()=>{});this.applyDock();this.ui?.invalidate();this.render();return;
  }
  if(name==='search'){
   const scope=this.scope;await Promise.all([...this.indexJobs]);if(scope!==this.scope||this.disposed)return [];
   if(data.scope==='all'&&Date.now()-this.lastScopeFetch>15000){const list=await this.store.listConversations(scope);for(let i=0;i<list.length;i++){if(scope!==this.scope||this.disposed)return [];const cached=await this.store.loadConversation(scope,list[i].id);if(scope!==this.scope||this.disposed)return [];if(cached)await this.indexConversation(cached);if(i%5===0)await pause();}if(scope!==this.scope)return [];this.lastScopeFetch=Date.now();}
   return this.index.search(data.query,{scope:data.scope,conversationId:this.current?.id,activeIds:this.current?.activePath,role:data.role||undefined,bookmarked:data.bookmarked,limit:300,fuzzy:!String(data.query).startsWith('"')});
  }
  if(name==='navigate'||name==='navigate-detail'){
   this.nav?.cancel('新目标已取代前一次跳转');this.bridge?.post({type:'cancel',requestId:'navigation'});const serial=++this.navigationSerial;
   if(data.conversationId&&data.conversationId!==c?.id){await this.doAction('open-cache',data.conversationId);const n=this.current?.nodes[data.nodeId];if(n)this.ui?.showCached(n,'目标属于其他缓存会话。请先在 ChatGPT 打开该会话再定位。');return;}
   if(!c||!c.nodes[data.nodeId])return;const node=c.nodes[data.nodeId];this.selectedNodeId=node.id;
   if((routeConversationId()||'local-new-chat')!==c.id){this.ui?.showCached(node,'当前网页不是该会话，未执行原网页跳转。');return;}
   const version=this.routeVersion,scope=this.scope;this.navigationStatusUntil=Date.now()+30000;this.lastNativeOutcome='';
   const currentRequest=()=>serial===this.navigationSerial&&version===this.routeVersion&&scope===this.scope&&!this.disposed;
   const result=await this.nav!.navigate(c,node.id,p=>{if(currentRequest()){this.status=p.detail;this.ui?.update(this.model());}});
   if(!currentRequest())return result;if(result.status==='cancelled'){this.navigationStatusUntil=0;this.status=result.detail;this.render();return result;}
   this.navigationStatusUntil=Date.now()+5000;this.lastNavigation={status:result.status,strategy:result.strategy,attempts:result.attempts,durationMs:result.durationMs,nativeOutcome:this.lastNativeOutcome};if(result.status==='cached'||result.status==='failed'){
    const code=this.lastNativeOutcome;const reason=code.startsWith('native-api-unavailable')?'未发现当前网页的原生定位接口':code.startsWith('native-target-not-in-entries')?'目标还不在网页原生历史索引':code==='native-dispatch-incomplete'?'原生定位调用未完成':code==='route-or-capture'?'页面会话或采集状态已改变':code==='navigation-unavailable'?'原生跳转未启用或消息身份无效':code.includes('dispatched')?'原生请求已发出但目标未挂载/不可见':!code?'页面未返回可验证的导航结果':'页面未确认目标';
    result.detail=reason+'；未执行滚动搜索。右侧 ⋯ 可查看缓存，设置 → 诊断可导出失败原因。';
   }
   this.status=result.detail;this.render();
   if(result.status==='verified'){
    const live=this.current;if(live?.id===c.id&&live.nodes[node.id]){live.readNodeId=node.id;live.recentNodeIds=[node.id,...(live.recentNodeIds||[]).filter(id=>id!==node.id)].slice(0,30);this.schedule(live,[]);}
    // Detail rows locate the exact parent message, not a second scroll operation.
   }else if(result.status==='cached'||result.status==='failed')this.ui?.toast(result.detail);
   return result;
  }
  if(name==='resume-reading'){const id=this.restoreSelection||c?.readNodeId;if(id&&c?.nodes[id])return this.doAction('navigate',{nodeId:id});this.ui?.toast('当前会话还没有保存的阅读位置');return;}
  if(name==='boundary'){const id=data==='first'?c?.activePath[0]:c?.activePath.at(-1);if(id)return this.doAction('navigate',{nodeId:id});return;}
  if(name==='cancel-navigation'){this.navigationSerial++;this.navigationStatusUntil=0;this.status='跳转已取消';this.render();this.nav?.cancel();this.bridge?.post({type:'cancel',requestId:'navigation'});return;}
  if(name==='resync'){
   if(this.localViewId){this.localViewId=null;this.routeVersion++;this.requestedRoute=routeConversationId()||'local-new-chat';this.current=null;await this.restore(this.requestedRoute);}
   this.dom?.reset();this.dom?.flush();if(!this.settings.allowResync){this.status='已刷新已挂载消息；完整重新同步可在设置中启用';this.render();return;}
   const id=routeConversationId();if(id){this.status='正在请求当前已授权会话…';this.render();const ok=await this.bridge?.request({type:'resync',conversationId:id});if(!ok){this.status='完整同步不可用；已显示网页识别到的消息，滚动可继续收集';this.render();}}return;
  }
  if(name==='annotate'&&c){const n=c.nodes[data.nodeId];if(!n)return;const patch=data.patch||{};const allowed:Partial<MessageNode>={};for(const key of ['bookmark','pinned'] as const)if(typeof patch[key]==='boolean')allowed[key]=patch[key];for(const key of ['note','label'] as const)if(typeof patch[key]==='string')allowed[key]=patch[key].slice(0,key==='note'?50000:200);if(Array.isArray(patch.tags))allowed.tags=patch.tags.filter((x:unknown)=>typeof x==='string').map((x:string)=>x.slice(0,80)).slice(0,20);c.nodes[n.id]={...n,...allowed,annotationsUpdatedAt:Date.now()};this.index.updateConversation(c,[n.id]);this.schedule(c,[n.id]);this.ui?.invalidate();this.render();return;}
  if(name==='copy'){await navigator.clipboard.writeText(String(data));this.ui?.toast('已复制');return;}
  if(name==='copy-pair'&&c){const at=c.activePath.indexOf(data);if(at<0)return this.doAction('copy',c.nodes[data]?.content||'');let lo=at;while(lo>0&&c.nodes[c.activePath[lo]]?.role!=='user')lo--;let hi=lo+1;while(hi<c.activePath.length&&c.nodes[c.activePath[hi]]?.role!=='user')hi++;return this.doAction('copy',c.activePath.slice(lo,hi).map(id=>`${c.nodes[id].role}:\n${c.nodes[id].content}`).join('\n\n'));}
  if(name==='copy-selected'&&c)return this.doAction('copy',(data as string[]).map(id=>c.nodes[id]).filter(Boolean).map(n=>n.role+':\n'+n.content).join('\n\n'));
  if(name==='preview-branch'&&c){this.ui?.showBranch(getPath(c,data).map(id=>c.nodes[id]));return;}
  if(name==='compare'&&c){const n=c.nodes[data];if(!n)return;const siblings=Object.values(c.nodes).filter(x=>x.id!==n.id&&x.parentId===n.parentId&&x.role===n.role&&!x.hidden);const revisions=await this.store.revisions(this.scope,c.id,n.id).catch(()=>[]);for(const r of revisions)siblings.push({...n,id:`本地修订-${r.revision}`,content:r.content,label:`本地修订 ${r.revision}`});this.ui?.showComparison(n,siblings);return;}
  if(name==='switch-branch'&&c){return this.switchBranch(c,String(data));}
  if(name==='show-export'){this.ui?.showExport();return;}
  if(name==='export'){
   if(!c)throw new Error('当前没有可导出的对话。');const scope=this.scope,id=c.id,version=this.routeVersion;const options={...data.options};const originalSignal=options.signal;
   const check=()=>{if(originalSignal?.aborted||scope!==this.scope||version!==this.routeVersion||id!==this.current?.id)throw new DOMException('导出已取消或会话已切换','AbortError');};check();
   const snapshot=structuredClone(c);if(!exportSelection(snapshot,options).length)throw new Error('所选范围没有可导出的消息。');
   const report=options.onProgress;options.onProgress=(n:number,total:number,stage:string)=>{check();report?.(n,total,stage);};
   if(data.format==='pdf'){const result=await openPrintView(snapshot,options);check();if(!result.opened)throw new Error('打印窗口被阻止，请允许此站点弹出窗口后重试。');return result;}
   const identity=this.identity,parts=identity.split(':');
   const resourceContext:ResourceContext|null=!this.pageIdentityPending&&parts.length===2&&parts.every(x=>/^[a-f0-9]{64}$/.test(x))?{userKey:parts[0],workspaceKey:parts[1],identityEpoch:this.pageIdentityEpoch,routeEpoch:this.pageRouteEpoch,route:location.href,scope,conversationId:snapshot.id}:null;
   const resources=['zip','obsidian','notion','html','png','epub','docx'].includes(data.format)&&data.fetchResources===true?await collectResources(snapshot,options,{explicitConsent:true,signal:options.signal,onProgress:options.onProgress,resolveFile:async(attachment,signal)=>{
    check();const fileId=normalizeFileId(attachment.id)||normalizeFileId(attachment.url);
    if(!fileId||!this.resourceClient||!resourceContext||identity!==this.identity||this.pageIdentityPending)return null;
    const resource=await this.resourceClient.resolveFile(fileId,resourceContext,signal);check();return resource;
   }}):undefined;check();
   const result=await exportConversation(snapshot,data.format,{...options,resources});check();if(data.delivery!=='prepare')downloadExport(result);return result;
  }
  if(name==='cache'){const scope=this.scope;await this.flush();const [rows,stats]=await Promise.all([this.store.listConversations(scope),this.store.stats(scope)]);if(scope===this.scope)this.ui?.showCache(rows,stats);return;}
  if(name==='open-cache'){const scope=this.scope,id=String(data),version=++this.routeVersion;this.localViewId=id;this.nav?.cancel('正在打开本地缓存');const cached=await this.store.loadConversation(scope,id);if(scope!==this.scope||version!==this.routeVersion)return;if(cached){this.current=cached;this.liveIndexTask=this.indexConversation(cached);this.selectedNodeId=cached.readNodeId||'';this.status='正在浏览本地缓存 · 刷新索引可返回网页会话';this.ui?.invalidate();this.render();}else{this.localViewId=null;this.ui?.toast('此会话缓存不存在或已清理');}return;}
  if(name==='delete-cache'){const scope=this.scope,id=String(data);await this.flush();await this.store.deleteConversation(scope,id);if(scope!==this.scope)return;this.lru.delete(scope+'|'+id);this.index.removeConversation(id);this.lastScopeFetch=0;if(this.current?.id===id){this.current=null;this.localViewId=null;this.status='已清理该会话本地缓存';this.render();}return;}
  if(name==='clear-cache'){const scope=this.scope;this.writeGeneration++;this.pending.clear();await this.writeChain;await this.store.clearScope(scope);if(scope!==this.scope)return;this.current=null;this.localViewId=null;this.lru.clear();this.index.clear();this.lastScopeFetch=0;this.status='当前资料区已清空';this.render();return;}
  if(name==='backup'){const scope=this.scope;await this.flush();const backup=await this.store.exportBackup(scope);if(scope!==this.scope)throw new Error('资料区已改变，已取消备份');this.downloadJSON(backup,'CCN-backup-'+new Date().toISOString().slice(0,10)+'.json');return;}
  if(name==='batch-export'){const scope=this.scope;const opts=data?.options||{};const check=()=>{if(scope!==this.scope||opts.signal?.aborted)throw new DOMException('资料区已改变或任务已取消','AbortError');};await this.flush();check();const list=await this.store.listConversations(scope);const convs:Conversation[]=[];for(const item of list){check();const cached=await this.store.loadConversation(scope,item.id);check();if(cached&&exportSelection(cached,{scope:'all'}).length)convs.push(cached);opts.onProgress?.(convs.length,list.length,'读取本地缓存');await pause();}if(!convs.length)throw new Error('当前资料区没有可导出的缓存会话');const result=await exportBatch(convs,{scope:'all',signal:opts.signal,onProgress:(n,total,stage)=>{check();opts.onProgress?.(n,total,stage);}});check();downloadExport(result);this.ui?.toast('批量归档已生成');return result;}
  if(name==='import'){return this.pickImport();}
  if(name==='diagnostics'){this.ui?.showDiagnostics(this.diagnostics());return;}
  if(name==='clear-diagnostics'){clearDiagnosticEvents(this);this.errors=[];return;}
  if(name==='download-diagnostics'){this.downloadJSON(this.diagnostics(),'CCN-diagnostics-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json');return;}
  if(name==='download-diagnostics-text'){const report=this.diagnostics();downloadExport({blob:new Blob(['CCN diagnostic report\n'+JSON.stringify(report,null,2)],{type:'text/plain;charset=utf-8'}),filename:'CCN-diagnostics-'+new Date().toISOString().replace(/[:.]/g,'-')+'.txt',mime:'text/plain',warnings:[]});return;}
 }
 /** Manual bulk ingestion is separate from live navigation and its page observer. */
 private async scanAll():Promise<ScanSummary|undefined>{
  if(this.scanController){(this.ui as any)?.showScan(this.scanState);return;}
  const parts=this.identity.split(':');
  if(!this.scanner||this.pageIdentityPending||parts.length!==2||!parts.every(x=>/^[a-f0-9]{64}$/.test(x))){
   this.scanState={running:false,found:0,completed:0,nodes:0,detail:'尚未确认当前登录账号和工作区，请先打开一段 ChatGPT 对话，待结构化同步完成后重试。',warning:'已保留当前挂载消息及原有缓存；尚未执行全局扫描。'};(this.ui as any)?.showScan(this.scanState);return;
  }
  if(!this.settings.persistence||!this.settings.capture||this.isPrivateContext()||isTemporaryRoute()){
   this.scanState={running:false,found:0,completed:0,nodes:0,detail:'请在普通窗口开启采集和本地缓存后扫描。',warning:'临时聊天和暂停记录状态不会批量写入历史缓存。'};(this.ui as any)?.showScan(this.scanState);return;
  }
  if(this.scope.startsWith('ephemeral:')){
   const target=this.settings.scopeLabel?'manual:'+contentHash(this.settings.scopeLabel)+':'+this.identity:'account:'+this.identity;
   await this.changeScope(target,this.settings.scopeLabel?'本地资料区：'+this.settings.scopeLabel:'当前账号 · 当前工作区');
  }
  const controller=this.scanController=new AbortController(),scope=this.scope,identity=this.identity,version=this.routeVersion;
  const context={userKey:parts[0],workspaceKey:parts[1],identityEpoch:this.pageIdentityEpoch,routeEpoch:this.pageRouteEpoch,route:location.href,includeArchived:true,includeProjects:true};
  this.scanState={running:true,found:0,completed:0,nodes:0,detail:'正在确认会话并读取历史列表…'};(this.ui as any)?.showScan(this.scanState);
  const check=()=>{if(controller.signal.aborted||this.disposed||scope!==this.scope||identity!==this.identity||version!==this.routeVersion||location.href!==context.route||!this.settings.persistence||!this.settings.capture)throw new DOMException('扫描已取消或资料区已改变','AbortError');};
  let capturedNodes=0;let storageWarning='';
  const update=(progress:ScanProgress)=>{
   if(this.scanController!==controller)return;
   const stage:Record<string,string>={session:'确认账号与工作区',listing:'读取对话列表',projects:'读取项目会话',fetching:'读取完整节点树',backoff:'等待服务端限流恢复',complete:'扫描结束',cancelled:'扫描取消',error:'扫描中断'};
   this.scanState={...this.scanState,running:true,found:progress.discovered,completed:progress.completed,nodes:capturedNodes,detail:`${stage[progress.phase]||'扫描进行中'} · ${progress.completed}/${progress.discovered||'?'} 个会话\n成功 ${progress.succeeded} · 失败 ${progress.failed}${progress.retryInMs?' · '+Math.ceil(progress.retryInMs/1000)+' 秒后重试':''}`,warning:storageWarning};
   (this.ui as any)?.updateScan(this.scanState);
  };
  try{
   await this.flush();check();
   const summary=await this.scanner.run(context,{signal:controller.signal,onProgress:update,onConversation:async incoming=>{
    check();const cached=await this.store.loadConversation(scope,incoming.id);check();
    const normalized=parseConversation(incoming,{scope,source:'network',observedAt:incoming.updatedAt,requestStartedAt:incoming.lastRequestAt});if(!normalized)throw new Error('scan-invalid-conversation');
    const liveAtRead=this.current?.id===incoming.id&&this.current.scope===scope?this.current:null;
    const base=liveAtRead?mergeConversation(cached,liveAtRead).conversation:cached;
    const result=mergeConversation(base,normalized);check();
    let persist=result.conversation;
    if(this.settings.cacheMode==='outline'){
     const nodes:Record<string,MessageNode>={};for(const id of result.changedNodeIds){const n=persist.nodes[id];const text=n.content.slice(0,240);nodes[id]={...n,content:text,reasoning:undefined,contentHash:contentHash(text),status:'unavailable'};}persist={...persist,nodes};
     storageWarning='当前为仅目录缓存模式：正文在写入前裁为摘要。需要完整导出时请先在设置启用正文缓存。';
    }
    await this.store.saveDelta(persist,result.changedNodeIds,this.settings.cacheMode==='outline'?[]:result.revisions);check();
    capturedNodes+=Object.keys(normalized.nodes).length;
    this.lru.delete(scope+'|'+normalized.id);this.index.removeConversation(normalized.id);this.lastScopeFetch=0;
    if(this.current?.id===normalized.id&&!this.localViewId){
     // Merge preserves the currently observed active path; no native request,
     // native prewarm, route action or cancellation is dispatched by the scan.
     const live=this.current,merged=mergeConversation(live,normalized);
     if(live.currentNodeId&&merged.conversation.nodes[live.currentNodeId]&&live.activePath.every(id=>!!merged.conversation.nodes[id])){
      merged.conversation.currentNodeId=live.currentNodeId;merged.conversation.activePath=live.completeness==='complete'?live.activePath:getPath(merged.conversation,live.currentNodeId);
      merged.conversation.readNodeId=live.readNodeId;merged.conversation.recentNodeIds=live.recentNodeIds;
     }
     this.current=merged.conversation;this.liveIndexTask=this.indexConversation(this.current,merged.changedNodeIds);this.ui?.invalidate();this.render();
    }
    const totals=await this.store.stats(scope);check();
    if(totals.bytes>this.settings.maxStorageMB*1048576){storageWarning='已达到当前缓存体积上限，扫描停止；已完成的数据保留。可提高上限后继续。';controller.abort();throw new DOMException('缓存达到上限','AbortError');}
   }});
   const failed=summary.failed>0||summary.warnings.length>0||summary.status==='partial';
   this.scanState={running:false,found:summary.discovered,completed:summary.completed,nodes:capturedNodes,detail:summary.status==='complete'?`扫描完成：成功读取 ${summary.succeeded} 个会话，共 ${capturedNodes} 个节点。`:summary.status==='cancelled'?`扫描已取消；已完成 ${summary.succeeded} 个会话的缓存保留。`:`扫描${summary.succeeded?'部分完成':'暂不可用'}：成功 ${summary.succeeded}，失败 ${summary.failed}。`,warning:storageWarning||((failed||summary.status==='unavailable')?'部分列表或会话接口未返回完整结果；已保留先前的完整分支树。可重试或导入官方 conversations.json。':'')};
   if(summary.status==='unavailable'&&scope===this.scope){this.dom?.scan();this.scanState.warning='结构化接口暂不可用。仅补充当前已挂载消息，未移动网页、未声称已扫描全部历史；原有完整分支缓存保持。';}
   (this.ui as any)?.updateScan(this.scanState);return summary;
  }catch(error){
   this.scanState={...this.scanState,running:false,nodes:capturedNodes,detail:controller.signal.aborted?'扫描已取消；已完成的缓存保留。':'扫描中断；已完成的缓存保留，可重试。',warning:storageWarning};(this.ui as any)?.updateScan(this.scanState);this.error('scan-interrupted');
  }finally{if(this.scanController===controller)this.scanController=null;}
 }
 private async switchBranch(c:Conversation,id:string){
  const target=c.nodes[id];if(!target)return;if(c.activePath.includes(id))return this.doAction('navigate',{nodeId:id});
  // Native previous/next controls must carry explicit accessible direction + sibling count.
  const chain=getPath(c,id);let forkTarget=chain.find(n=>!c.activePath.includes(n));if(!forkTarget){this.ui?.showCached(target,'无法确认分叉位置。');return;}
  const desired=c.nodes[forkTarget];const siblings=desired.parentId?c.nodes[desired.parentId]?.children.filter(s=>c.nodes[s]?.role===desired.role):[];
  const activeSibling=siblings?.find(s=>c.activePath.includes(s));if(!activeSibling||!siblings?.length){this.ui?.showCached(target,'缺少已确认的原生版本关系。');return;}
  const active=c.nodes[activeSibling];const jump=await this.doAction('navigate',{nodeId:activeSibling});if(jump?.status!=='verified'||routeConversationId()!==c.id)return;
  const e=getMessageElements().find(x=>getMessageIdentity(x).messageIds.some(v=>v===active.id||v===active.messageId));const region=e?.closest('article,[data-testid^="conversation-turn-"]');
  const buttons=Array.from(region?.querySelectorAll<HTMLButtonElement>('button[aria-label]')||[]);const previous=buttons.find(b=>/^(Previous (response|message|version)|上一个(回答|回复|版本)|上一(个)?版本)$/i.test(b.getAttribute('aria-label')||''));const next=buttons.find(b=>/^(Next (response|message|version)|下一个(回答|回复|版本)|下一(个)?版本)$/i.test(b.getAttribute('aria-label')||''));
  const desiredIndex=siblings.indexOf(forkTarget),activeIndex=siblings.indexOf(activeSibling);const step=desiredIndex>activeIndex?next:previous;
  if(!step||step.disabled||Math.abs(desiredIndex-activeIndex)!==1){this.ui?.showCached(target,'未识别到可验证的一步原生版本切换控件。请用 ChatGPT 原生版本箭头切换后再定位。');return;}
  const beforeVersion=this.routeVersion;step.click();this.status='已点击原生版本控件，正在等待实际路径确认…';this.render();
  const deadline=Date.now()+5000;while(Date.now()<deadline&&this.routeVersion===beforeVersion){if(this.current?.activePath.includes(forkTarget)){this.status='网页分支已确认';this.render();return this.doAction('navigate',{nodeId:id});}await new Promise(r=>setTimeout(r,150));}
  this.ui?.showCached(target,'原生版本请求未得到路径确认，未宣称切换成功。');
 }
 private pickImport(){this.inputImport?.remove();const input=document.createElement('input');input.type='file';input.accept='.json,.zip';input.style.display='none';this.inputImport=input;this.ui?.root.append(input);
  input.onchange=async()=>{try{const f=input.files?.[0];if(!f)return;const initialScope=this.scope;const data=await readImportFile(f);
   if(initialScope!==this.scope)throw new Error('资料区已改变，已取消导入，请在目标资料区重新选择文件');
   if(this.scope.startsWith('ephemeral:')){await this.doAction('settings',{scopeLabel:'导入资料区'});}
   if(this.isPrivateContext())throw new Error('隐私窗口默认不导入持久化缓存');
   const scope=this.scope;const result=await this.store.importBackup(data,scope);if(scope!==this.scope)return;this.lastScopeFetch=0;const list=await this.store.listConversations(scope);if(scope!==this.scope)return;if(list[0])await this.doAction('open-cache',list[0].id);this.ui?.toast(`已导入 ${result && typeof result==='object'&&'conversations' in result?result.conversations:''} 个会话`);
  }catch(e){this.error('import-validation');this.ui?.toast(e instanceof Error?e.message:'导入失败');}finally{input.remove();}};input.click();
 }
 private downloadJSON(data:unknown,filename:string){downloadExport({blob:new Blob([JSON.stringify(data,null,2)],{type:'application/json;charset=utf-8'}),filename,mime:'application/json',warnings:[]});}
 private applyDock(){if(this.platform==='native')return;const dock=this.settings.panelMode==='docked'&&!this.settings.collapsed&&window.innerWidth>1000;const root=document.documentElement;root.style.setProperty('--ccn-dock-width',dock?this.settings.width+24+'px':'0px');let style=document.getElementById('ccn-dock-style');if(!style){style=document.createElement('style');style.id='ccn-dock-style';document.head.append(style);}style.textContent=dock?`main { margin-${this.settings.side}:var(--ccn-dock-width) !important; }`:'';}
 private extensionMessage=(message:any,_sender:chrome.runtime.MessageSender,send:(value:any)=>void):boolean|undefined=>{
  if(message?.type==='ccn-scan-ui'&&this.platform==='extension'&&['show-scan','scan-all','cancel-scan'].includes(message.action)){void this.action(message.action).then(()=>send({ok:true}));return true;}
  if(message?.type==='ccn-state'&&this.platform==='extension'){send({model:this.model()});return;}
  if(message?.type==='ccn-ui'&&this.platform==='extension'){
   if(message.action==='toggle'){this.ui?.toggle();send({ok:true});return;}
   if(message.action==='show-export'){this.ui?.showExport();send({ok:true});return;}
   const actions=['navigate','navigate-detail','switch-branch','boundary','resume-reading','resync','cancel-navigation','settings','annotate'];if(!actions.includes(message.action))return;
   void this.action(message.action,message.data).then(()=>send({model:this.model(),ok:true}));return true;
  }
  if(message?.type==='ccn-state-changed'&&this.platform==='native'){void this.attachNative();return;}
  if(message?.type==='ccn-cache-changed'&&message.scope===this.scope){this.cacheChanged(message.scope,message.id,message.operation||'save');return;}
 };
 private tabChanged=()=>{this.localViewId=null;void this.attachNative();};private tabUpdated=(_id:number,change:chrome.tabs.OnUpdatedInfo)=>{if(change.status==='complete')void this.attachNative();};
 private async attachNative(){const version=++this.nativeAttachVersion;const [tab]=await chrome.tabs.query({active:true,currentWindow:true});if(version!==this.nativeAttachVersion||this.disposed)return;const changedTab=this.remoteTabId!==tab?.id;this.remoteTabId=tab?.id;this.nativeIncognito=!!tab?.incognito;
  if(changedTab){this.current=null;this.localViewId=null;this.indexController.abort();this.indexController=new AbortController();this.index.clear();this.scope='ephemeral:'+crypto.randomUUID();this.scopeStatus='正在确认当前标签页资料区';this.render();}
  if(!tab?.id||!tab.url||!/^https:\/\/(chatgpt\.com|chat\.openai\.com)(\/|$)/.test(tab.url)){this.current=null;this.indexController.abort();this.indexController=new AbortController();this.index.clear();this.scope='ephemeral:'+crypto.randomUUID();this.scopeStatus='未选择 ChatGPT 标签页';this.status='请在当前窗口打开 ChatGPT 标签页';this.render();return;}
  try{const result=await chrome.tabs.sendMessage(tab.id,{type:'ccn-state'});if(version===this.nativeAttachVersion&&result?.model&&this.remoteTabId===tab.id&&!this.disposed){if(this.localViewId&&this.scope===result.model.scope)return;this.acceptNative(result.model);}}
  catch{if(version!==this.nativeAttachVersion||this.disposed)return;this.current=null;this.index.clear();this.status='网页导航尚未就绪，请刷新 ChatGPT 页面';this.render();}}
 private acceptNative(model:UIModel){if(model.scope!==this.scope){this.indexController.abort();this.indexController=new AbortController();this.index.clear();this.lastScopeFetch=0;this.localViewId=null;}this.scope=model.scope;this.scopeStatus=model.scopeStatus;this.settings=safeSettings(model.settings);this.current=model.conversation;this.status=model.status;this.selectedNodeId=model.selectedNodeId||'';if(this.current)this.liveIndexTask=this.indexConversation(this.current);this.render();}
 destroy(){if(this.disposed)return;this.disposed=true;this.ownHostObserver?.disconnect();if(this.ownerHeartbeat)clearInterval(this.ownerHeartbeat);this.resetLiveSync();this.scanController?.abort();this.scanner?.destroy();this.resourceClient?.destroy();if(this.autoSyncTimer)clearTimeout(this.autoSyncTimer);this.indexController.abort();const finalWrite=this.flush();this.nav?.destroy();this.dom?.destroy();this.bridge?.destroy();this.ui?.destroy();for(const fn of this.unsubscribe)try{fn();}catch{/* invalidated extension context */}void finalWrite.finally(()=>this.store.close());if(this.saveTimer)clearTimeout(this.saveTimer);if(this.readTimer)clearTimeout(this.readTimer);this.inputImport?.remove();document.getElementById('ccn-dock-style')?.remove();}
}
export async function startRuntime(platform:'extension'|'userscript'|'native'){
 if(document.readyState==='loading')await new Promise<void>(r=>document.addEventListener('DOMContentLoaded',()=>r(),{once:true}));
 const runtime=new NavigatorRuntime(platform);await runtime.start();return runtime;
}
