import type { Conversation, MessageNode, NavigationAdapter, Role } from '../core/types';

export const ADAPTER_VERSION='chatgpt-2026-12-03.5';
const IGNORE='[data-ccn-root],#ccn-root,#ccn-host,#ai-toc-v2_2,nav,aside,form,[contenteditable="true"],[inert],[aria-hidden="true"],[data-app-action-timeline-scroll][role="presentation"]';
export interface MessageElementIdentity { messageIds: string[]; nodeId?: string; turnId?: string; }
export interface NavigationAdapterOptions {
  requestNative?: (node: MessageNode, conversation: Conversation, signal: AbortSignal)=>Promise<boolean>;
  experimental?: boolean | (()=>boolean);
  contextKey?: ()=>string;
  document?: Document;
}
function identityTokens(raw: string | null): string[] {
  if(!raw || raw.length>8192)return [];
  let values:string[]=[];
  if(raw.trim().startsWith('[')) {
    try { const parsed:unknown=JSON.parse(raw);if(Array.isArray(parsed))values=parsed.filter(x=>typeof x==='string'); } catch { /* not JSON */ }
  }
  if(!values.length)values=raw.split(/[\s,]+/);
  return [...new Set(values.map(x=>x.trim()).filter(x=>x.length>0 && x.length<256 && /^[a-zA-Z0-9_.:-]+$/.test(x)))].slice(0,32);
}
// Shared detection for both collectors and navigation; no text-only identity.
export const MESSAGE_SELECTOR='[data-message-author-role="user"],[data-message-author-role="assistant"],[data-chatgpt-search-unit-key$=":user"],[data-chatgpt-search-unit-key$=":assistant"],[data-content-search-unit-key$=":user"],[data-content-search-unit-key$=":assistant"],[data-user-message-bubble="true"],[data-turn="user"],[data-turn="assistant"],.bg-user-message.text-user-message,.self-end.bg-token-bg-tertiary,.markdown.prose,[data-markdown-text-style="assistant-message"],[data-response-body],[data-dil-source-message-id],[data-dil-message-id]';
const looksLikeConversationId=(value:string|null|undefined)=>!!value&&/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(value);
const ROOT='[data-thread-find-target="conversation"],[data-chatgpt-conversation-selection-target],#thread,[data-app-action-timeline-scroll],main,[role="main"]';
const localIds=new WeakMap<HTMLElement,string>();
export function messageRole(element: HTMLElement): Role | null {
  // Select the nearest semantic unit, not a surrounding user/assistant turn.
  for(let el:HTMLElement|null=element;el;el=el.parentElement){
    const explicit=el.getAttribute('data-message-author-role');
    if(explicit==='user'||explicit==='assistant'||explicit==='tool')return explicit;
    for(const attr of ['data-content-search-unit-key','data-chatgpt-search-unit-key']){
      const key=el.getAttribute(attr)||'';if(key.endsWith(':user'))return 'user';if(key.endsWith(':assistant'))return 'assistant';
    }
    if(el.matches('[data-user-message-bubble="true"],.bg-user-message.text-user-message,.self-end.bg-token-bg-tertiary'))return 'user';
    if(el.matches('[data-response-body],[data-dil-source-message-id],[data-dil-message-id],.markdown.prose,[data-markdown-text-style="assistant-message"]'))return 'assistant';
    const turn=el.getAttribute('data-turn');if(turn==='user'||turn==='assistant')return turn;
  }
  return null;
}
const IDENTITY_SELECTOR='[data-message-id],[data-message-uuid],[data-chatgpt-search-message-ids],[data-content-search-message-ids],[data-dil-source-message-id],[data-dil-message-id]';
const identityAttrs=['data-message-id','data-message-uuid','data-chatgpt-search-message-ids','data-content-search-message-ids','data-dil-source-message-id','data-dil-message-id'];
export function getMessageIdentity(element: HTMLElement): MessageElementIdentity {
  const role=messageRole(element);let ids:string[]=[];
  // Never take the first ID from an adjacent answer or a whole paired row.
  for(let el:HTMLElement|null=element;el;el=el.parentElement){
    if(el!==element&&(el.matches('[data-turn-key],[data-turn-id-container],[data-turn-id]')||messageRole(el)!==role))break;
    ids=identityAttrs.flatMap(attr=>identityTokens(el!.getAttribute(attr)));if(ids.length)break;
  }
  if(!ids.length){
    const children=Array.from(element.querySelectorAll<HTMLElement>(IDENTITY_SELECTOR)).filter(e=>messageRole(e)===role);
    const candidate=children[0];if(candidate)ids=identityAttrs.flatMap(attr=>identityTokens(candidate.getAttribute(attr)));
  }
  const node=element.closest<HTMLElement>('[data-node-id]');
  const turn=element.closest<HTMLElement>('[data-turn-key],[data-turn-id-container],[data-turn-id]');
  const turnId=turn?.getAttribute('data-turn-key')||turn?.getAttribute('data-turn-id-container')||turn?.getAttribute('data-turn-id')||undefined;
  // A UUID data-turn-key is the question identity on the modern paired timeline.
  // A server metadata turnId or a fallback-turn ordinal is NOT a message ID.
  const key=turn?.getAttribute('data-turn-key');
  if(role==='user'&&key&&/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(key))ids.push(key);
  let nodeId=node?.getAttribute('data-node-id')||undefined;
  if(!nodeId&&role==='user'&&key&&/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(key))nodeId=key;
  if(!nodeId&&!ids.length&&role){nodeId=localIds.get(element);if(!nodeId){nodeId='local:'+crypto.randomUUID();localIds.set(element,nodeId);}}
  return {messageIds:[...new Set(ids)],nodeId,turnId};
}
function routeOwnerOK(e:Element,doc:Document){const route=doc.defaultView?.location.pathname.match(/\/c\/([^/]+)/)?.[1];const owner=e.closest('[data-chatgpt-conversation-selection-target]')?.getAttribute('data-chatgpt-conversation-selection-target');return !route||!looksLikeConversationId(owner)||route===owner;}
function live(e:Element,doc:Document){return !e.closest(IGNORE)&&routeOwnerOK(e,doc);}
export function conversationRoot(doc:Document=document):Element|null{
  // A hidden presentation timeline can duplicate every ID during a jump.
  const regions=Array.from(doc.querySelectorAll('[data-app-action-timeline-scroll][role="region"]')).filter(e=>live(e,doc));
  const real=regions.find(e=>e.querySelector(MESSAGE_SELECTOR)&&e.getBoundingClientRect().height>0)||regions.find(e=>e.querySelector(MESSAGE_SELECTOR));if(real)return real;
  for(const selector of ROOT.split(',')){const hit=Array.from(doc.querySelectorAll(selector)).find(e=>live(e,doc)&&e.querySelector(MESSAGE_SELECTOR));if(hit)return hit;}
  return doc.body&&live(doc.body,doc)?doc.body:null;
}
export function getMessageElements(doc: Document=document): HTMLElement[] {
  const root=conversationRoot(doc);if(!root)return [];
  const candidates=Array.from(root.querySelectorAll<HTMLElement>(MESSAGE_SELECTOR)).filter(e=>live(e,doc)&&['user','assistant'].includes(messageRole(e)||''));
  const set=new Set(candidates);
  // Never let a legacy whole-turn wrapper hide a modern nested answer.
  return candidates.filter(e=>{for(let a=e.parentElement;a&&a!==root;a=a.parentElement)if(set.has(a)&&messageRole(a)===messageRole(e))return false;return true;});
}
/** Exact identities may also exist inside a combined answer. Use them only for
 * navigation; collection still returns one outer unit, avoiding duplicates. */
function getNavigationElements(doc:Document):HTMLElement[]{
  const root=conversationRoot(doc);if(!root)return [];
  return [...new Set([...getMessageElements(doc),...Array.from(root.querySelectorAll<HTMLElement>(IDENTITY_SELECTOR+',[data-user-message-bubble="true"],[data-content-search-unit-key],[data-chatgpt-search-unit-key]')).filter(e=>live(e,doc)&&!!messageRole(e))])];
}
function isScrollable(element: HTMLElement,win:Window): boolean {
  if(element.scrollHeight<=element.clientHeight+3 || element.clientHeight<120)return false;
  return /auto|scroll|overlay/.test(win.getComputedStyle(element).overflowY);
}
export function findConversationScroller(doc:Document=document,target?:HTMLElement): HTMLElement {
  const win=doc.defaultView!;
  const main=conversationRoot(doc) as HTMLElement|null;
  if(target){for(let a=target.parentElement;a&&a!==doc.body;a=a.parentElement){if(isScrollable(a,win)&&!a.closest(IGNORE))return a;}}
  if(main?.matches('[data-app-action-timeline-scroll][role="region"]')&&isScrollable(main,win))return main;
  // Sample content, not nested code panes, from each end of the mounted window.
  const elements=getMessageElements(doc);
  const samples=[elements[0],elements[ Math.floor(elements.length/2)],elements[ elements.length-1]].filter(Boolean);
  const counts=new Map<HTMLElement,{count:number;depth:number}>();
  for(const sample of samples){let node=sample.parentElement;let depth=0;while(node && node!==doc.body){
    if(isScrollable(node,win) && !node.closest('[data-ccn-root],nav,aside')){
      const old=counts.get(node)||{count:0,depth};old.count++;old.depth=Math.min(old.depth,depth);counts.set(node,old);
    }node=node.parentElement;depth++;
  }}
  const ranked=[...counts].sort((a,b)=>b[1].count-a[1].count || a[1].depth-b[1].depth);
  if(ranked.length)return ranked[0][0];
  // Only inspect bounded conversation regions when no message has mounted.
  if(main){let parent:HTMLElement|null=main;while(parent&&parent!==doc.body){if(isScrollable(parent,win))return parent;parent=parent.parentElement;}
    const possible=Array.from(main.querySelectorAll<HTMLElement>('[class*="overflow-y"],[data-autoscroll-container],section')).slice(0,100);
    const fallback=possible.find(e=>isScrollable(e,win)&&e.clientHeight>=Math.min(320,win.innerHeight*.35));if(fallback)return fallback;
  }
  return (doc.scrollingElement||doc.documentElement) as HTMLElement;
}
const normalize=(text:string)=>text.replace(/\s+/g,' ').trim();
function promptText(button:HTMLElement):string {
  return normalize(button.getAttribute('title')||button.querySelector('[title]')?.getAttribute('title')||button.textContent||'');
}
function getTocButtons(doc:Document):{button:HTMLElement;index:number;text:string}[]{
  return [...doc.querySelectorAll<HTMLElement>('button[aria-label^="Prompt "],button[aria-label^="提示 "]')]
    .filter(button=>!button.closest('[data-ccn-root],#ccn-root,#ccn-host,[inert],[aria-hidden="true"]'))
    .map(button=>{const match=/^(?:Prompt|提示)\s+(\d+)$/i.exec(button.getAttribute('aria-label')||'');
      return {button,index:match?Number(match[1])-1:-1,text:promptText(button)};}).filter(x=>x.index>=0);
}
export function navigationCapabilities(doc:Document=document):Record<string,boolean|number|string>{
  const elements=getMessageElements(doc);
  return {adapterVersion:ADAPTER_VERSION, mountedMessages:elements.length,
    stableIdentities:elements.filter(e=>getMessageIdentity(e).messageIds.length>0).length,
    nativeTocButtons:getTocButtons(doc).length,
    nativeNavigationRoot:!!doc.querySelector('[data-thread-user-message-navigation-content]'),
    messagePlaceholders:!!doc.querySelector('[data-turn-key],[data-turn-id-container]')};
}
export function createNavigationAdapter(options:NavigationAdapterOptions={}):NavigationAdapter {
  const doc=options.document||document;
  const adapter:NavigationAdapter={
    contextKey:options.contextKey||(()=>doc.defaultView!.location.pathname+doc.defaultView!.location.search),
    get experimental(){return typeof options.experimental==='function'?options.experimental():!!options.experimental;},
    mounted(){
      const result:ReturnType<NavigationAdapter['mounted']>=[];
      for(const element of getNavigationElements(doc)){
        if(!element.isConnected)continue;
        const identity=getMessageIdentity(element);
        if(identity.messageIds.length){for(const messageId of identity.messageIds)
          result.push({messageId,nodeId:identity.nodeId,turnId:identity.turnId,element});}
        else if(identity.nodeId||identity.turnId)result.push({nodeId:identity.nodeId,turnId:identity.turnId,element});
      }
      return result;
    },
    scrollContainer:(target)=>findConversationScroller(doc,target),
    async nativeToc(node,conversation,signal){
      if(signal.aborted || node.role!=='user')return false;
      const expected=options.contextKey?.();
      const questions=conversation.activePath.filter(id=>conversation.nodes[id]?.role==='user'&&!conversation.nodes[id].hidden);
      const questionIndex=questions.indexOf(node.id);if(questionIndex<0)return false;
      const buttons=getTocButtons(doc);
      const entry=buttons.find(x=>x.index===questionIndex);if(!entry)return false;
      const identities=new Set([node.id,node.messageId].filter(Boolean));
      const direct=getMessageIdentity(entry.button).messageIds.some(id=>identities.has(id));
      const text=normalize(node.content);
      // Positional binding needs the complete same-count native list AND corroborating
      // text. If a grey rollout has only a partial prompt strip, do not invent indexes.
      const full=conversation.completeness==='complete' && buttons.length===questions.length &&
        buttons.every((x,i)=>x.index===i);
      let corroborated=entry.text===text && !!text;
      if(!corroborated && full){
        const root=entry.button.closest('.no-scrollbar')?.parentElement;
        const labels=root?[...root.querySelectorAll<HTMLElement>('button[data-fill] [title],ul button [title],[role="menu"] [title]')].map(e=>normalize(e.getAttribute('title')||'')):[];
        corroborated=labels.length===questions.length && labels[questionIndex]===text;
      }
      if(!direct && !(full&&corroborated))return false;
      if(signal.aborted || (expected!==undefined && options.contextKey?.()!==expected))return false;
      entry.button.click();return true; // issued only; engine validates real target ID.
    },
    async nativeApi(node,conversation,signal){
      return adapter.experimental && !signal.aborted && options.requestNative
        ? options.requestNative(node,conversation,signal):false;
    },
    placeholder(node,conversation){
      if(!conversation.activePath.includes(node.id))return null;
      const root=conversationRoot(doc);if(!root)return null;
      const candidates=[...root.querySelectorAll<HTMLElement>('[data-turn-key],[data-turn-id-container],[data-turn-id],[data-message-id],[data-chatgpt-search-message-ids]')]
        .filter(e=>!e.closest(IGNORE));
      const ids=new Set([node.id,node.messageId].filter(Boolean));
      const exact=candidates.find(element=>{
        const identity=getMessageIdentity(element);
        if(identity.messageIds.some(id=>ids.has(id)))return true;
        const turn=element.getAttribute('data-turn-key')||element.getAttribute('data-turn-id-container')||element.getAttribute('data-turn-id');
        return !!turn && !!node.turnId && turn===node.turnId;
      });
      return exact||null; // Anonymous slot positions are deliberately not identities.
    }
  };
  return adapter;
}
