/**
 * Optional MAIN-world adapter for ChatGPT's non-public navigation capability.
 * Capability shape and committed-Fiber discovery informed by ai-chat-outline
 * v2.8.10, ArcherEmiya (MIT), commit d2a794fdf27aa554b9e3ce13aad04dca4a5b0833.
 * This module reads only navigation refs, identities and context keys. It never
 * traverses message text, authentication state or arbitrary React hook values.
 */
import type { MessageNode, Conversation } from '../core/types';

interface Fiber {
  return?:Fiber|null;child?:Fiber|null;sibling?:Fiber|null;alternate?:Fiber|null;
  stateNode?:{current?:Fiber};ref?:{current?:unknown};memoizedProps?:{
    conversationId?:unknown;ref?:{current?:unknown};entries?:unknown;
    conversationSource?:unknown;turnListApi?:unknown;
  };
}
interface NativeApi { scrollToMessage(id:string):unknown; }
interface HistorySource { contextId:string;search(query:{query:string},options:{signal:AbortSignal}):unknown; }
interface TurnListApi {scrollToKey(key:string,resolve:(row:HTMLElement)=>HTMLElement,options:{align:'top';signal:AbortSignal;behavior:'instant'}):unknown;getRowElement(key:string):unknown;}
interface NativeNavigation { api:NativeApi|null;turnList:TurnListApi|null;fiber:Fiber;entries:unknown;source:HistorySource|null; }
interface TargetEntry {messageId:string;key:string|null;}
type Target=Pick<MessageNode,'id'|'messageId'|'turnId'> & Partial<Pick<MessageNode,'role'>>;
let generation=0;let lastDiscovery="no-scan";let lastOutcome='native-not-requested';
export function nativeNavigationOutcome():string{return lastOutcome;}
let active:AbortController|null=null;
const isRecord=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object';
function currentConversationId(doc:Document):string {
  const url=new URL(doc.defaultView!.location.href);
  return /\/c\/([^/?#]+)/.exec(url.pathname)?.[1]||url.searchParams.get('conversation_id')||'';
}
/** Exported for identity/committed-tree regression tests. */
export function getCommittedFiber(fiber:Fiber):Fiber|null {
  let root=fiber;
  for(let i=0;root.return && i<256;i++)root=root.return;
  const current=root.stateNode?.current;if(!current)return null;
  const seen=new Set<Fiber>();const stack=[current];
  for(let i=0;stack.length && i<20000;i++){
    const candidate=stack.pop()!;if(seen.has(candidate))continue;seen.add(candidate);
    if(candidate===fiber||candidate===fiber.alternate)return candidate;
    if(candidate.sibling)stack.push(candidate.sibling);if(candidate.child)stack.push(candidate.child);
  }
  return null;
}
function historySource(fiber:Fiber,conversationId:string):HistorySource|null {
  const seen=new Set<Fiber>();const stack=[fiber];
  for(let i=0;stack.length && i<8000;i++){
    const current=stack.pop()!;if(seen.has(current))continue;seen.add(current);
    const source=current.memoizedProps?.conversationSource;
    if(isRecord(source) && source.contextId===`chatgpt:${conversationId}` && typeof source.search==='function')
      return source as unknown as HistorySource;
    if(current!==fiber && current.sibling)stack.push(current.sibling);if(current.child)stack.push(current.child);
  }
  return null;
}
/** Rebuild the exact ID -> native key association from the CURRENT committed
 * entries, never from ordinal/pixel offsets or a cached previous branch. */
function targetEntry(entries:unknown,ids:Set<string>,role?:string):TargetEntry|null {
  if(!Array.isArray(entries)||entries.length>200000)return null;
  let found:TargetEntry|null=null;
  for(const entry of entries){
    if(!isRecord(entry)||!isRecord(entry.turn))continue;
    const key=typeof entry.turnKey==='string'&&entry.turnKey.length>0&&entry.turnKey.length<=512?entry.turnKey:null;
    const mid=Array.isArray(entry.turn.messageIds)?entry.turn.messageIds.find(x=>typeof x==='string'&&ids.has(x)):null;
    // The modern paired row's stable UUID is its USER message identity. Do not
    // use metadata turn_id, fallback-turn-N, or an ordinal as a message ID.
    const id=typeof mid==='string'?mid:role==='user'&&key&&/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(key)&&ids.has(key)?key:null;
    if(!id)continue;
    if(found)return null;
    found={messageId:id,key};
  }
  return found;
}
function nativeFiber(element:Element):Fiber|null{
  try{const key=Object.getOwnPropertyNames(element).find(k=>k.startsWith('__reactFiber$')||k.startsWith('__reactContainer$'));
    return key?(element as unknown as Record<string,Fiber>)[key]:null;}catch{return null;}
}
function committedTree(seed:Fiber):{nodes:Fiber[];ancestors:Set<Fiber>}|null{
  const ancestry=new Set<Fiber>();let cursor:Fiber|null|undefined=seed;
  for(let i=0;cursor&&i<256;i++,cursor=cursor.return){ancestry.add(cursor);if(cursor.alternate)ancestry.add(cursor.alternate);}
  let root=seed;for(let i=0;root.return&&i<256;i++)root=root.return;
  const current=root.stateNode?.current;if(!current)return null;
  const nodes:Fiber[]=[],seen=new Set<Fiber>(),stack=[current];
  while(stack.length&&nodes.length<100000){const f=stack.pop()!;if(seen.has(f))continue;seen.add(f);nodes.push(f);if(f.sibling)stack.push(f.sibling);if(f.child)stack.push(f.child);}
  if(stack.length)return null;
  return {nodes,ancestors:ancestry};
}
const ignored='[inert],[aria-hidden="true"],[data-ccn-root],[data-app-action-timeline-scroll][role="presentation"]';
const rowKeys='[data-turn-key],[data-turn-id-container],[data-turn-id]';
const identitySelector='[data-chatgpt-search-message-ids],[data-content-search-message-ids],[data-message-id],[data-message-uuid],[data-dil-source-message-id],[data-dil-message-id]';
function attrIds(el:Element):string[]{
  return ['data-chatgpt-search-message-ids','data-content-search-message-ids','data-message-id','data-message-uuid','data-dil-source-message-id','data-dil-message-id'].flatMap(attr=>{
    const raw=el.getAttribute(attr)||'';if(raw.trim().startsWith('['))try{const a=JSON.parse(raw);if(Array.isArray(a))return a.filter(x=>typeof x==='string');}catch{/* not JSON */}
    return raw.split(/[\s,]+/).filter(Boolean);
  });
}
function activeElement(e:Element,id:string):boolean{
  if(e.closest(ignored))return false;const owner=e.closest('[data-chatgpt-conversation-selection-target]')?.getAttribute('data-chatgpt-conversation-selection-target');
  return !owner||owner===id||!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(owner);
}
function getRoots(doc:Document,id:string):HTMLElement[]{
  const roots=Array.from(doc.querySelectorAll<HTMLElement>('[data-app-action-timeline-scroll][role="region"],[data-thread-user-message-navigation-content],[data-thread-find-target="conversation"],[data-chatgpt-conversation-selection-target],main,[role="main"]'));
  return roots.filter(e=>activeElement(e,id)).slice(0,32);
}
function findNativeNavigationLegacy(conversationId:string,doc:Document=document,ids?:Set<string>,role?:string):NativeNavigation|null {
  if(currentConversationId(doc)!==conversationId){lastDiscovery='route-mismatch';return null;}
  const roots=getRoots(doc,conversationId),seeds=new Set<Fiber>(),visibleKeys=new Set<string>(),visibleIds=new Set<string>();
  const add=(e:Element)=>{if(!activeElement(e,conversationId))return;const f=nativeFiber(e);if(f)seeds.add(f);};
  // React can attach the owning Fiber to a wrapper, a row, or the leaf itself.
  // Capture several live rows, not just the first child (which may be hidden).
  for(const root of roots){add(root);
    const children=Array.from(root.querySelectorAll<HTMLElement>(rowKeys+','+identitySelector+', [data-content-search-unit-key], [data-user-message-bubble], [data-response-body]')).filter(e=>activeElement(e,conversationId));
    for(const el of children.slice(0,60)){add(el);for(const id of attrIds(el))visibleIds.add(id);const row=el.closest(rowKeys);const k=row?.getAttribute('data-turn-key')||row?.getAttribute('data-turn-id-container')||row?.getAttribute('data-turn-id');if(k)visibleKeys.add(k);for(let a=el.parentElement,i=0;a&&i<10;i++,a=a.parentElement)add(a);}
  }
  // Fallback for a rollout without the known timeline marker: DOM-owned React
  // root only. We never scan hooks, application stores or credentials.
  if(!seeds.size){for(const e of Array.from(doc.querySelectorAll('body, #root, #__next, [data-reactroot], [data-message-author-role], [data-content-search-unit-key], [data-user-message-bubble]')).slice(0,100))add(e);}
  const groups=new Map<Fiber,{seed:Fiber;ancestors:Set<Fiber>}>();
  for(const seed of seeds){let root=seed;for(let i=0;root.return&&i<256;i++)root=root.return;const current=root.stateNode?.current;if(!current)continue;
    let g=groups.get(current);if(!g){g={seed,ancestors:new Set<Fiber>()};groups.set(current,g);}
    let f:Fiber|null|undefined=seed;for(let i=0;f&&i<256;i++,f=f.return){g.ancestors.add(f);if(f.alternate)g.ancestors.add(f.alternate);}
  }
  const candidates:{nav:NativeNavigation;rank:number}[]=[];
  for(const group of groups.values()){
    const tree=committedTree(group.seed);if(!tree)continue;
    const sources=new Set<HistorySource>();for(const f of tree.nodes){const source=f.memoizedProps?.conversationSource;if(isRecord(source)&&source.contextId===`chatgpt:${conversationId}`&&typeof source.search==='function')sources.add(source as unknown as HistorySource);}
    const sharedSource=sources.size===1?[...sources][0]:null;
    for(const fiber of tree.nodes){
      const props=fiber.memoizedProps;if(!props||!Array.isArray(props.entries)||props.entries.length>200000)continue;
      if(props.conversationId!==undefined&&props.conversationId!==conversationId)continue;
      const list=props.turnListApi;
      const turnList=isRecord(list)&&typeof list.scrollToKey==='function'&&typeof list.getRowElement==='function'?list as unknown as TurnListApi:null;
      const ref=[props.ref?.current,fiber.ref?.current].find(x=>isRecord(x)&&typeof x.scrollToMessage==='function');
      const api=ref?ref as NativeApi:null;if(!turnList&&!api)continue;
      const onVisiblePath=group.ancestors.has(fiber),source=historySource(fiber,conversationId)||sharedSource;
      let overlap=0;let mountedRows=0;
      for(const entry of props.entries){if(!isRecord(entry))continue;const key=entry.turnKey;
        if(typeof key==='string'&&visibleKeys.has(key)){overlap++;if(turnList&&mountedRows<4)try{const row=turnList.getRowElement(key);if(row&&typeof (row as HTMLElement).closest==='function'&&(row as HTMLElement).isConnected&&activeElement(row as HTMLElement,conversationId))mountedRows++;}catch{/* stale row */}}
        else if(isRecord(entry.turn)&&Array.isArray(entry.turn.messageIds)&&entry.turn.messageIds.some(x=>typeof x==='string'&&visibleIds.has(x)))overlap++;
      }
      // A matching route or direct visible ownership is required. A sibling
      // history registration may be outside the component's own subtree.
      if(props.conversationId!==conversationId&&!(onVisiblePath&&(source||overlap)))continue;
      const target=ids?targetEntry(props.entries,ids,role):null;
      const rank=(mountedRows?10000:0)+(onVisiblePath?1000:0)+(overlap?100:0)+(target?20:0)+(turnList?10:0)+(props.conversationId===conversationId?1:0);
      candidates.push({nav:{api,turnList,fiber,entries:props.entries,source},rank});
    }
  }
  const ranked=candidates.sort((a,b)=>b.rank-a.rank);lastDiscovery=`roots-${roots.length}-fibers-${groups.size}-apis-${ranked.length}`;if(!ranked.length)return null;
  const best=ranked[0];
  if(ranked.some(x=>x.rank===best.rank&&(x.nav.turnList||x.nav.api)!==(best.nav.turnList||best.nav.api))){lastDiscovery='ambiguous-active-api';return null;}
  return best.nav;
}
/** Compatibility discovery for older/lazy virtual-list layouts. Read only the
 * navigation facade and named layout fields on live committed React owners.
 * No writes to React state, private data stores, or viewport position. */
function discoverCompatibleNative(conversationId:string,doc:Document,ids?:Set<string>,role?:string):NativeNavigation|null {
 const obj=(v:any):v is Record<string,any>=>v!==null&&(typeof v==='object'||typeof v==='function');
 const read=(v:any,k:string):any=>{try{return obj(v)?v[k]:undefined;}catch{return undefined;}};
 const bad='[inert],[aria-hidden="true"],[data-ccn-root],[data-app-action-timeline-scroll][role="presentation"]';
 const uuid=(s:any)=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
 const live=(e:Element)=>{const owner=e.closest('[data-chatgpt-conversation-selection-target]')?.getAttribute('data-chatgpt-conversation-selection-target');return !e.closest(bad)&&(!uuid(owner)||owner===conversationId);};
 const roots=Array.from(doc.querySelectorAll<HTMLElement>('[data-app-action-timeline-scroll][role="region"],[data-thread-user-message-navigation-content],[data-thread-find-target="conversation"],[data-chatgpt-conversation-selection-target],#thread,main,[role="main"]')).filter(live).slice(0,16);
 const visibleKeys=new Set<string>(),visibleIds=new Set<string>();const anchors=new Set<Element>();
 const rowSelector='[data-turn-key],[data-turn-id-container],[data-turn-id]';
 const identity='[data-chatgpt-search-message-ids],[data-content-search-message-ids],[data-message-id],[data-message-uuid],[data-dil-source-message-id],[data-dil-message-id]';
 for(const root of roots){anchors.add(root);const rows=Array.from(root.querySelectorAll<HTMLElement>(rowSelector+','+identity+', [data-user-message-bubble], [data-content-search-unit-key], [data-response-body]')).filter(live);for(const e of [...rows.slice(0,32),...rows.slice(-16)]){anchors.add(e);const row=e.closest(rowSelector);const key=row?.getAttribute('data-turn-key')||row?.getAttribute('data-turn-id-container')||row?.getAttribute('data-turn-id');if(key)visibleKeys.add(key);for(const name of ['data-chatgpt-search-message-ids','data-content-search-message-ids','data-message-id','data-message-uuid','data-dil-source-message-id','data-dil-message-id']){const raw=e.getAttribute(name)||'';if(raw.length>8192)continue;let values:string[]=[];try{const j=JSON.parse(raw);if(Array.isArray(j))values=j.filter(x=>typeof x==='string');}catch{}for(const id of values.length?values:raw.split(/[\s,]+/))if(id)visibleIds.add(id);}}}
 if(!visibleKeys.size&&!visibleIds.size)return null;
 // Locate committed owners, including the __reactContainer$ FiberRoot shape.
 const committedRoots=new Map<any,Set<any>>();
 for(const e of anchors){for(let a:Element|null=e,depth=0;a&&depth<16;a=a.parentElement,depth++){
  if(!live(a))continue;let names:string[]=[];try{names=Object.getOwnPropertyNames(a);}catch{};
  for(const name of names){if(!name.startsWith('__reactFiber$')&&!name.startsWith('__reactContainer$'))continue;let seed=read(a,name);if(!obj(seed))continue;if(obj(read(seed,'current')))seed=read(seed,'current');
   let top=seed;const path=new Set<any>();for(let i=0;obj(top)&&i<256&&!path.has(top);i++){path.add(top);const parent=read(top,'return');if(!obj(parent))break;top=parent;}
   const current=read(read(top,'stateNode'),'current')||read(top,'current');if(!obj(current))continue;let set=committedRoots.get(current);if(!set){set=new Set();committedRoots.set(current,set);}for(const f of path){set.add(f);const alt=read(f,'alternate');if(obj(alt))set.add(alt);}
  }
 }}
 type Candidate={api:any;fiber:Fiber;entries:any[];source:HistorySource|null;score:number};
 const candidates:Candidate[]=[];
 const fields=['turnListApi','api','scrollAdapter','virtualizer','layout','virtualLayout','current','value','state','ref','conversationSource'];
 const wrappers=(start:any):any[]=>{const queue:[any,number][]=[[start,0]],seen=new Set<any>(),result:any[]=[];for(let i=0;i<queue.length&&result.length<96;i++){const [v,d]=queue[i];if(!obj(v)||Array.isArray(v)||seen.has(v)||v instanceof Map||v instanceof Set||read(v,'nodeType'))continue;seen.add(v);result.push(v);if(d<3)for(const k of fields){const next=read(v,k);if(obj(next))queue.push([next,d+1]);}}return result;};
 const overlaps=(entries:any[])=>entries.some(e=>visibleKeys.has(read(e,'turnKey'))||Array.isArray(read(read(e,'turn'),'messageIds'))&&read(read(e,'turn'),'messageIds').some((x:any)=>visibleIds.has(x)));
 const exact=(entries:any[])=>!ids||entries.some(e=>Array.isArray(read(read(e,'turn'),'messageIds'))&&read(read(e,'turn'),'messageIds').some((x:any)=>ids.has(x))||role==='user'&&uuid(read(e,'turnKey'))&&ids.has(read(e,'turnKey')));
 for(const [root,ancestry] of committedRoots){
  // Walk only the committed tree. Keep the live ancestor path even for large
  // conversations; a very large unrelated subtree cannot starve that path.
  const found:any[]=[];const stack=[root],seen=new Set<any>();const started=performance.now();
  while(stack.length&&seen.size<40000&&performance.now()-started<45){const f=stack.pop();if(!obj(f)||seen.has(f))continue;seen.add(f);found.push(f);const child=read(f,'child'),sibling=read(f,'sibling');if(obj(sibling))stack.push(sibling);if(obj(child))stack.push(child);}
  // Confirm alternate owners by the actual committed parent/child chain, even
  // if a long unrelated sibling caused the bounded tree walk to stop.
  const committed=(f:any)=>{let x=f;const chain=new Set<any>();for(let i=0;i<256&&obj(x)&&!chain.has(x);i++){if(x===root)return true;chain.add(x);const p=read(x,'return');if(!obj(p))return false;let ch=read(p,'child'),n=0;while(obj(ch)&&ch!==x&&n++<2048)ch=read(ch,'sibling');if(ch!==x)return false;x=p;}return false;};
  const owners=[...ancestry].filter(f=>seen.has(f)||committed(f));
  const scan=[...new Set([...owners,...found.filter(f=>{const p=read(f,"memoizedProps");return obj(p)&&fields.some(k=>obj(read(p,k)))||Array.isArray(read(p,"entries"));})])];
  const sources=new Set<HistorySource>();const layouts:any[]=[];const sharedEntries=new Set<any[]>();const records:{fiber:any;facades:any[];onPath:boolean;route:boolean}[]=[];
  const scanStarted=performance.now();
  for(const f of scan){if(!ancestry.has(f)&&performance.now()-scanStarted>55)break;const props=read(f,'memoizedProps');if(!obj(props))continue;const declared=read(props,'conversationId');if(declared!==undefined&&declared!==conversationId)continue;const onPath=ancestry.has(f);const facades=wrappers(props);if(onPath)facades.push(...wrappers(read(f,"ref")));
   // Only named navigation/layout facades on the mounted owner path; never
   // recursively traverse arbitrary hook values or application stores.
   if(onPath){let hook=read(f,'memoizedState');facades.push(...wrappers(hook));const hs=new Set<any>();for(let i=0;obj(hook)&&i<24&&!hs.has(hook);i++){hs.add(hook);const value=read(hook,'memoizedState');if(obj(value))facades.push(...wrappers(value));hook=read(hook,'next');}}
   for(const v of facades){const es=read(v,"entries");if(Array.isArray(es)&&es.length<=200000&&overlaps(es))sharedEntries.add(es);if(read(v,'contextId')===`chatgpt:${conversationId}`&&typeof read(v,'search')==='function')sources.add(v as HistorySource);const map=read(v,'turnIndexByKey');if(map instanceof Map&&map.size<=200000&&[...visibleKeys].some(k=>map.has(k)))layouts.push(v);}
   if(facades.some(v=>typeof read(v,'scrollToKey')==='function'))records.push({fiber:f,facades,onPath,route:declared===conversationId});
  }
  const source=sources.size===1?[...sources][0]:null;
  for(const {fiber,facades,onPath,route} of records){if(!onPath&&!route)continue;for(const api of facades){if(typeof read(api,'scrollToKey')!=='function')continue;
    const explicit=[...new Set(facades.map(v=>read(v,'entries')).filter((x):x is any[]=>Array.isArray(x)&&x.length<=200000&&overlaps(x)))];if(!explicit.length&&onPath&&sharedEntries.size===1)explicit.push([...sharedEntries][0]);
    let entries=explicit.find(exact)||explicit[0];let evidence=entries?2:0;
    if(!entries){const own=facades.filter(v=>layouts.includes(v));const maps=[...new Set(own.length?own:layouts)];if(maps.length!==1||!onPath)continue;const map=read(maps[0],'turnIndexByKey') as Map<string,unknown>;
      // The UUID user key must be actually present in the native layout map.
      // Do not invent an assistant key or use positions as identity evidence.
      const keys=[...visibleKeys,...(role==='user'&&ids?[...ids].filter(uuid):[])].filter(k=>map.has(k));entries=[...new Set(keys)].map(key=>({turnKey:key,turn:{messageIds:[]}}));evidence=1;
    }
    if(!entries.length||!overlaps(entries)||(!exact(entries)&&!source))continue;
    const list:TurnListApi={scrollToKey:(key,resolve,options)=>api.scrollToKey(key,resolve,options),getRowElement:(key)=>{if(typeof read(api,'getRowElement')==='function')return api.getRowElement(key);const rows=roots.flatMap(r=>Array.from(r.querySelectorAll<HTMLElement>('[data-turn-key]'))).filter(r=>live(r)&&r.getAttribute('data-turn-key')===key);const unique=[...new Set(rows)];return unique.length===1?unique[0]:null;}};
    // Keep original facade identity for deduplication; dispatch is still the
    // existing one-shot scrollToKey call and downstream identity verification.
    candidates.push({api,fiber,entries,source,score:(onPath?100:0)+(route?10:0)+evidence+(exact(entries)?5:0),list} as Candidate&{list:TurnListApi});
  }}
 }
 const bestByApi=new Map<any,Candidate&{list:TurnListApi}>();for(const c of candidates as (Candidate&{list:TurnListApi})[]){const old=bestByApi.get(c.api);if(!old||c.score>old.score)bestByApi.set(c.api,c);}
 const ranked=[...bestByApi.values()].sort((a,b)=>b.score-a.score);if(!ranked.length||ranked.length>1&&ranked[0].score===ranked[1].score)return null;
 const best=ranked[0];return {api:null,turnList:best.list,fiber:best.fiber,entries:best.entries,source:best.source};
}

// Throttle unsuccessful capability scans during bounded startup/history waits.
const nativeMisses=new WeakMap<Document,{key:string;at:number}>();
export function findNativeNavigation(conversationId:string,doc:Document=document,ids?:Set<string>,role?:string):NativeNavigation|null {
 const key=conversationId+'|'+(role||'')+'|'+(ids?[...ids].join(','):'');
 const miss=nativeMisses.get(doc);if(miss?.key===key&&performance.now()-miss.at<220)return null;
 let legacy:NativeNavigation|null=null;try{legacy=findNativeNavigationLegacy(conversationId,doc,ids,role);}catch{lastDiscovery="no-scan";}if(legacy){nativeMisses.delete(doc);return legacy;}
 if(lastDiscovery==='route-mismatch'||lastDiscovery==='ambiguous-active-api')return null;
 const compatible=discoverCompatibleNative(conversationId,doc,ids,role);if(compatible){nativeMisses.delete(doc);return compatible;}
 nativeMisses.set(doc,{key,at:performance.now()});return null;
}
/** When there is no usable page API, a positively identified, measured native
 * shell is still a direct anchor, not a speculative scroll. Zero-sized shells
 * and row ordinals are never used. At most one instantaneous position write. */
function jumpExactShell(doc:Document,ids:Set<string>,conversationId:string):boolean{
  const regions=Array.from(doc.querySelectorAll<HTMLElement>('[data-app-action-timeline-scroll][role="region"]')).filter(e=>!e.closest('[inert],[aria-hidden="true"]')&&e.getBoundingClientRect().height>0);
  const hits:{row:HTMLElement;region:HTMLElement}[]=[];
  for(const region of regions){for(const row of Array.from(region.querySelectorAll<HTMLElement>('[data-turn-key],[data-turn-id-container],[data-message-id]'))){
    const owner=row.closest('[data-chatgpt-conversation-selection-target]')?.getAttribute('data-chatgpt-conversation-selection-target');
    if(owner&&owner!==conversationId||row.closest('[inert],[aria-hidden="true"]'))continue;
    const id=row.getAttribute('data-turn-key')||row.getAttribute('data-turn-id-container')||row.getAttribute('data-message-id');
    if(id&&ids.has(id)&&row.getBoundingClientRect().height>0)hits.push({row,region});
  }}
  if(hits.length!==1)return false;
  const {row,region}=hits[0],delta=row.getBoundingClientRect().top-region.getBoundingClientRect().top-Math.min(72,region.clientHeight*.13);
  if(typeof region.scrollTo==='function')region.scrollTo({top:region.scrollTop+delta,behavior:'instant'});else region.scrollTop+=delta;
  return true;
}
function delay(ms:number,signal:AbortSignal):Promise<void>{
  return new Promise((resolve,reject)=>{
    if(signal.aborted){reject(new DOMException('Cancelled','AbortError'));return;}
    const timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve();},ms);
    const stop=()=>{clearTimeout(timer);signal.removeEventListener('abort',stop);reject(new DOMException('Cancelled','AbortError'));};
    signal.addEventListener('abort',stop,{once:true});
  });
}
function cancellable<T>(promise:Promise<T>,signal:AbortSignal):Promise<T>{
  return new Promise((resolve,reject)=>{
    const stop=()=>reject(new DOMException('Cancelled','AbortError'));
    if(signal.aborted){stop();return;}
    signal.addEventListener('abort',stop,{once:true});
    promise.then(resolve,reject).finally(()=>signal.removeEventListener('abort',stop));
  });
}
export function cancelNativeNavigation():void{generation++;active?.abort();active=null;}
let historyJob:{route:string;controller:AbortController;promise:Promise<void>}|null=null;
let warmedRoute='';let warmTimer:ReturnType<typeof setTimeout>|null=null;
export function cancelNativePreparation():void{if(warmTimer)clearTimeout(warmTimer);warmTimer=null;historyJob?.controller.abort();historyJob=null;warmedRoute='';}
function prepareHistory(nav:NativeNavigation,doc:Document):Promise<void>{
  const route=doc.defaultView!.location.href;if(historyJob?.route===route)return historyJob.promise;
  if(!nav.source)return Promise.resolve();
  historyJob?.controller.abort();const controller=new AbortController();const source=nav.source;
  const timer=setTimeout(()=>controller.abort(),16000);const watch=setInterval(()=>{if(doc.defaultView!.location.href!==route)controller.abort();},100);
  const job={route,controller,promise:Promise.resolve()};historyJob=job;
  job.promise=cancellable(Promise.resolve().then(()=>{if(controller.signal.aborted)throw new DOMException('Cancelled','AbortError');return source.search({query:''},{signal:controller.signal});}),controller.signal).then(()=>{}).finally(()=>{clearTimeout(timer);clearInterval(watch);if(historyJob===job)historyJob=null;});
  return job.promise;
}
/** Warm the native page's own index once per conversation, without moving the
 * viewport or requesting other conversations. A click shares an in-flight job. */
export function warmNativeHistory(conversation:Conversation,doc:Document=document,onStatus?:(code:string)=>void):void{
  if(conversation.completeness!=='complete'||conversation.temporary||currentConversationId(doc)!==conversation.id)return;
  const route=doc.defaultView!.location.href;if(warmedRoute===route)return;warmedRoute=route;
  const first=conversation.activePath.map(id=>conversation.nodes[id]).find(n=>n?.role==='user');if(!first)return;
  const ids=new Set([first.id,first.messageId].filter(Boolean));
  const tryWarm=(attempt:number)=>{if(doc.defaultView!.location.href!==route||warmedRoute!==route)return;
    const nav=findNativeNavigation(conversation.id,doc,ids,first.role);
    if(nav&&targetEntry(nav.entries,ids,first.role)){onStatus?.('native-history-ready');return;}
    if(nav?.source){void prepareHistory(nav,doc).then(()=>{if(doc.defaultView!.location.href===route)onStatus?.('native-history-prepared');},()=>onStatus?.('native-history-prepare-failed'));return;}
    if(attempt<2)warmTimer=setTimeout(()=>tryWarm(attempt+1),1000);else onStatus?.('native-history-source-missing');
  };warmTimer=setTimeout(()=>{warmTimer=null;tryWarm(0);},350);
}
export function nativeNavigationCapabilities(conversationId:string,doc:Document=document):{available:boolean;historySearch:boolean;entryCount:number}{
  const nav=findNativeNavigation(conversationId,doc);
  return {available:!!nav,historySearch:!!nav?.source,entryCount:Array.isArray(nav?.entries)?nav.entries.length:0};
}
/**
 * Boolean means an invocation was issued, NOT success. The isolated-world engine
 * must verify stable target identity and viewport position. False means no scroll
 * invocation occurred. No speculative coordinate fallback is ever permitted.
 * True on an API error prevents a competing late page-owned animation.
 */
export async function invokeNativeNavigation(node:Target,
  conversation:{id:string},externalSignal?:AbortSignal,doc:Document=document):Promise<boolean>{
  if(!conversation.id || typeof node.id!=='string' || node.id.length>256 || (node.messageId||'').length>256)return false;
  active?.abort();const controller=new AbortController();active=controller;const token=++generation;
  const route=doc.defaultView!.location.href;const started=Date.now();lastOutcome='native-started';
  let invoked=false;
  const abort=()=>controller.abort();externalSignal?.addEventListener('abort',abort,{once:true});
  if(externalSignal?.aborted)controller.abort();
  const isCurrent=()=>token===generation && !controller.signal.aborted &&
    doc.defaultView!.location.href===route && currentConversationId(doc)===conversation.id;
  const watch=setInterval(()=>{if(!isCurrent()||Date.now()-started>22000)controller.abort();},80);
  const ids=new Set([node.messageId,node.id].filter(Boolean));
  try {
    if(!isCurrent())return false;
    let nav=findNativeNavigation(conversation.id,doc,ids,node.role);
    // Brief bounded wait covers roots that appear just after the click.
    const startupDeadline=Date.now()+1800;
    while(!nav && isCurrent() && Date.now()<startupDeadline){await delay(80,controller.signal);nav=findNativeNavigation(conversation.id,doc,ids,node.role);}
    if(!isCurrent())return false;
    if(!nav){invoked=jumpExactShell(doc,ids,conversation.id);lastOutcome=invoked?'native-exact-shell':'native-api-unavailable-'+lastDiscovery;return invoked;}
    let target=targetEntry(nav.entries,ids,node.role);
    if(!target&&nav.source){
      lastOutcome='native-history-loading';
      // Wait for the same zero-position-write warmup, including a source on a
      // sibling registration. Resolve committed entries AGAIN after it settles.
      await cancellable(prepareHistory(nav,doc),controller.signal);
      const deadline=Date.now()+3000;
      while(isCurrent()&&Date.now()<deadline){nav=findNativeNavigation(conversation.id,doc,ids,node.role);target=nav?targetEntry(nav.entries,ids,node.role):null;if(nav&&target)break;await delay(80,controller.signal);}
    }
    if(!isCurrent())return false;
    if(!nav||!target){
      // An exact native message-ID ref may accept an ID not yet in its own
      // list; let the page resolve it once. Do not manufacture a virtual key.
      if(nav?.api&&!nav.turnList&&node.messageId){target={messageId:node.messageId,key:null};}
      else{invoked=jumpExactShell(doc,ids,conversation.id);lastOutcome=invoked?'native-exact-shell':`native-target-not-in-entries-${Array.isArray(nav?.entries)?nav.entries.length:0}-${nav?.source?'history':'no-history'}`;return invoked;}
    }
    // New layout exposes the keyed virtual list API. Let it materialize exactly
    // one row. An old ref may be used ONLY when no keyed list is available.
    if(nav.turnList&&!target.key){lastOutcome='native-key-missing';return false;}
    if(!nav.turnList&&!nav.api)return false;
    invoked=true;lastOutcome=nav.turnList?'native-key-dispatched':'native-message-dispatched';
    await cancellable(Promise.resolve().then(()=>{
      if(!isCurrent())throw new DOMException('Cancelled','AbortError');
      if(nav!.turnList){
        const id=target!.messageId,key=target!.key!;
        return nav!.turnList.scrollToKey(key,row=>{
          // This callback resolves a child by a complete token, not by content.
          if(!isCurrent()||!row?.querySelectorAll)return row;
          const candidates=[...Array.from(row.querySelectorAll<HTMLElement>(identitySelector)),row];
          const match=candidates.find(e=>attrIds(e).includes(id)&&!e.closest(ignored));
          return match||(node.role==='user'&&row.getAttribute('data-turn-key')===id?row.querySelector<HTMLElement>('[data-user-message-bubble="true"],[data-content-search-unit-key$=":user"],[data-message-author-role="user"]'):null)||row;
        },{align:'top',signal:controller.signal,behavior:'instant'});
      }
      return nav!.api!.scrollToMessage(target!.messageId);
    }),controller.signal);
    return true;
  } catch {if(token===generation)lastOutcome=invoked?'native-dispatch-incomplete':'native-request-cancelled-or-failed';return invoked;}
  finally {
    clearInterval(watch);externalSignal?.removeEventListener('abort',abort);
    if(!invoked){if(active===controller)active=null;controller.abort();}
    // Keep the single dispatched request cancellable until the next command or
    // route change. Aborting immediately on promise settlement can cancel late mounting.
  }
}
