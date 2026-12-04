import type { Conversation, MessageNode } from '../core/types';
import { contentHash } from '../core/index';
import { routeConversationId, isTemporaryRoute } from './bridge';
import { conversationRoot, getMessageElements, getMessageIdentity, messageRole, MESSAGE_SELECTOR as MESSAGE } from './navigation';
const excluded='button,svg,script,style,textarea,[aria-hidden="true"],.sr-only,[data-ccn-root]';
function text(el:Node):string{return el.textContent||'';}
function md(node:Node):string{
 if(node.nodeType===Node.TEXT_NODE)return text(node).replace(/\u00a0/g,' ');
 if(!(node instanceof Element)||node.matches(excluded))return '';
 const tag=node.tagName.toLowerCase();const child=()=>Array.from(node.childNodes).map(md).join('');
 if(tag==='pre'){const code=node.querySelector('code');const body=text(code||node).replace(/\n$/,'');const lang=(code?.className.match(/language-([\w+-]+)/)||[])[1]||'';const fence='`'.repeat(Math.max(3,1+Math.max(0,...(body.match(/`+/g)||[]).map(x=>x.length))));return `\n\n${fence}${lang}\n${body}\n${fence}\n\n`;}
 if(node.classList.contains('katex')){const source=node.querySelector('annotation[encoding="application/x-tex"]');return source?'$'+text(source)+'$':text(node);}
 if(tag==='code')return '`'+text(node).replace(/`/g,'\\`')+'`';
 if(/^h[1-6]$/.test(tag))return '\n\n'+'#'.repeat(Number(tag[1]))+' '+child().trim()+'\n\n';
 if(tag==='strong'||tag==='b')return '**'+child()+'**';
 if(tag==='em'||tag==='i')return '*'+child()+'*';
 if(tag==='br')return '\n';
 if(tag==='a'){const href=node.getAttribute('href')||'';return /^(https?:\/\/|mailto:)/i.test(href)?`[${child()}](${href.replace(/\)/g,'%29')})`:child();}
 if(tag==='img'){const alt=node.getAttribute('alt')||'图片';return `[图片：${alt}；资源未缓存]`;}
 if(tag==='li')return '\n- '+child().trim();
 if(tag==='blockquote')return '\n\n'+child().trim().split('\n').map(x=>'> '+x).join('\n')+'\n\n';
 if(tag==='table'){const rows=Array.from(node.querySelectorAll('tr')).map(r=>Array.from(r.querySelectorAll('th,td')).map(x=>md(x).replace(/\n/g,' ').replace(/\|/g,'\\|').trim()));if(!rows.length)return '';return '\n\n'+rows.map((r,i)=>'| '+r.join(' | ')+' |'+(i===0?'\n| '+r.map(()=>'---').join(' | ')+' |':'')).join('\n')+'\n\n';}
 if(['p','div','section','ul','ol'].includes(tag))return '\n'+child()+'\n';
 return child();
}
export function domToMarkdown(el:Element):string{return md(el).replace(/\n{3,}/g,'\n\n').trim();}
export class DomCollector {
 private observer:MutationObserver;private timer:ReturnType<typeof setTimeout>|null=null;private enabled=true;
 private markdownCache=new WeakMap<HTMLElement,{body:Element;content:string;hash:string;identity:string}>();
 private liveUntil=0;private liveRoute='';private liveBaseline=new Set<string>();private liveQuestion='';private liveQuestionTurn='';
 private livePoll:ReturnType<typeof setTimeout>|null=null;private liveActivity=0;private detachedAllowed=false;private liveNetwork=false;private liveEnded=false;private liveStopSeen=false;private livePaused=false;
 private onSubmit=(event:Event)=>{
  const target=event.target instanceof Element?event.target:null;if(!target||target.closest('[data-ccn-root]'))return;
  const composer=document.querySelector('#prompt-textarea,[data-testid=prompt-textarea],form [contenteditable=true][role=textbox]');
  if(!composer)return;
  if(event.type==='keydown'){const key=event as KeyboardEvent;if(key.key!=='Enter'||key.shiftKey||key.altKey||key.ctrlKey||key.metaKey||key.isComposing||!composer.contains(target)&&target!==composer)return;if(!((composer as HTMLTextAreaElement).value||composer.textContent||'').trim())return;}
  else if(event.type==='click'){const button=target.closest('button');if(!button||button.matches('[disabled],[aria-disabled=true],[data-testid=stop-button]'))return;const recognized=button.matches('[data-testid=send-button],#composer-submit-button')||(/^(send(?: message| prompt)?|发送(?:消息|提示)?)$/i.test(button.getAttribute('aria-label')||'')&&button.closest('form')===composer.closest('form')&&!!composer.closest('form'));if(!recognized||/stop|停止/i.test(button.getAttribute('aria-label')||''))return;}
  else if(event.type==='submit'){if(!target.contains(composer))return;}
  else return;
  this.beginLive(true);this.onLiveSignal();
 };
 private last=new Map<string,string>();private lastPath:string[]=[];private route='';private lastScroll=0;private lastTop:string|null=null;
 private onVisibility=()=>{if(!document.hidden)this.scan();};private onScroll=()=>this.schedule();
 constructor(private deliver:(conv:Conversation)=>void,private scope:()=>string,private knownIds:()=>Iterable<string>=()=>[],private onLiveSignal:()=>void=()=>{}){
  this.observer=new MutationObserver(records=>{
   if(!this.enabled||document.hidden)return;
   let changed=false;for(const r of records){const e=r.target instanceof Element?r.target:r.target.parentElement;if(e?.closest('[data-ccn-root]'))continue;
    if(e?.closest(MESSAGE)||Array.from(r.addedNodes).some(n=>n instanceof Element&&(n.matches(MESSAGE)||n.querySelector(MESSAGE)))||Array.from(r.removedNodes).some(n=>n instanceof Element&&(n.matches(MESSAGE)||n.querySelector(MESSAGE)))||r.type==='attributes'&&e?.querySelector(MESSAGE)){
     changed=true;for(let a=e;a;a=a.parentElement)this.markDirty(a);if(r.type==='attributes'&&e&&!e.closest(MESSAGE))for(const a of e.querySelectorAll<HTMLElement>(MESSAGE))this.markDirty(a);
    }
   }if(changed)this.schedule();
  });
  this.observer.observe(document.documentElement,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['data-response-body','data-markdown-text-style','data-dil-source-message-id','data-dil-message-id','data-is-streaming','data-message-id','data-message-author-role','data-chatgpt-search-unit-key','data-content-search-unit-key','data-chatgpt-search-message-ids','data-turn-key','data-user-message-bubble','data-content-search-message-ids','data-node-id','data-message-uuid','data-turn-id','data-turn-id-container','data-turn','data-parent-message-id','aria-hidden','inert']});
  document.addEventListener('visibilitychange',this.onVisibility);document.addEventListener('scroll',this.onScroll,{capture:true,passive:true});for(const type of ['keydown','click','submit'])document.addEventListener(type,this.onSubmit,true);this.scan();
 }
 private markDirty(element:Element){this.markdownCache.delete(element as HTMLElement);}
 beginLive(detached=false){if(!this.enabled&&!this.livePaused)return;const route=routeConversationId()||'local-new-chat',now=Date.now();if(this.liveRoute===route&&now<this.liveUntil&&(detached?!this.liveQuestion&&!this.liveEnded&&now-this.liveActivity<1500:!this.liveEnded)){this.detachedAllowed = true;this.liveNetwork ||= !detached;this.liveUntil=now+1800000;this.pollLive();this.scan();return;}this.liveRoute=route;this.liveUntil=now+1800000;this.liveActivity=now;this.detachedAllowed=true;this.liveStopSeen=false;this.liveNetwork=!detached;this.liveEnded=false;this.liveBaseline=new Set([...this.last.keys(),...this.knownIds()]);for(const el of detached&&this.enabled?getMessageElements():[]){const i=getMessageIdentity(el);if(i.nodeId)this.liveBaseline.add(i.nodeId);for(const id of i.messageIds)this.liveBaseline.add(id);}this.liveQuestion='';this.liveQuestionTurn='';this.pollLive();this.scan();}
 finishLive(){this.liveNetwork=false;this.liveEnded=true;this.liveStopSeen=false;if(this.liveUntil)this.liveUntil=Math.min(this.liveUntil,Date.now()+8000);this.scan();}
 cancelLive(){this.liveNetwork=false;this.liveEnded=false;this.liveStopSeen=false;this.liveUntil=0;this.liveActivity=0;this.detachedAllowed=false;this.liveQuestion='';this.liveQuestionTurn='';this.liveBaseline.clear();if(this.livePoll)clearTimeout(this.livePoll);this.livePoll=null;}
 private pollLive(){if(this.livePoll||!this.enabled)return;this.livePoll=setTimeout(()=>{this.livePoll=null;if(!this.enabled||Date.now()>this.liveUntil||this.liveRoute!==(routeConversationId()||'local-new-chat'))return;if(!document.hidden){this.scan();const stop=!!document.querySelector('[data-testid=stop-button],button[aria-label="Stop generating"],button[aria-label="停止生成"]');if(stop)this.liveStopSeen=true;else if(this.liveStopSeen){this.finishLive();this.onLiveSignal();}}this.pollLive();},1000);}
 setEnabled(value:boolean,preserveLive=false){this.enabled=value;this.livePaused=!value&&preserveLive;if(value){if(this.liveUntil>Date.now())this.pollLive();this.scan();}else {if(this.timer)clearTimeout(this.timer);this.timer=null;if(this.livePoll)clearTimeout(this.livePoll);this.livePoll=null;if(!preserveLive)this.cancelLive();}}
 scan(){this.schedule();}
 reset(){this.last.clear();this.lastPath=[];this.markdownCache=new WeakMap();this.lastTop=null;this.lastScroll=0;this.route='';if(this.liveRoute!==(routeConversationId()||'local-new-chat')){this.liveUntil=0;this.liveQuestion='';this.liveQuestionTurn='';this.liveBaseline.clear();}this.scan();}
 private schedule(){if(!this.enabled||this.timer)return;this.timer=setTimeout(()=>{this.timer=null;this.flush();},350);}
 flush(){
  if(!this.enabled||document.hidden)return;
  const id=routeConversationId()||'local-new-chat';if(this.route!==id){this.route=id;this.last.clear();this.lastPath=[];this.markdownCache=new WeakMap();this.lastTop=null;this.lastScroll=0;}
  const nodes:Record<string,MessageNode>=Object.create(null),now=Date.now();
  const elements=getMessageElements();
  // Visual order also works for column-reverse timelines. Equal/zero coordinates retain DOM order.
  const positions=elements.map((element,index)=>({element,index,top:element.getBoundingClientRect().top}));positions.sort((a,b)=>a.top-b.top||a.index-b.index);
  const activePath:string[]=[];const seen=new Set<string>();const hasMountedUser=elements.some(e=>messageRole(e)==='user');let liveWindowStart:string|undefined,liveWindowAnchor:string|undefined;const live=this.liveRoute===id&&now<this.liveUntil;
  for(const {element:el} of positions){const role=messageRole(el);if(role!=='user'&&role!=='assistant')continue;
   const identity=getMessageIdentity(el);const stable=identity.messageIds[0]||'';const nodeId=identity.nodeId||stable;if(!nodeId||seen.has(nodeId))continue;
   const bubble=el.querySelector('[data-user-message-bubble="true"]');
   const body=role==='user'?(bubble||el.querySelector('.whitespace-pre-wrap')||el):el;
   const identityKey=[nodeId,stable,role,identity.turnId||''].join('|');let cached=this.markdownCache.get(el);if(!cached||cached.body!==body||cached.identity!==identityKey){const content=domToMarkdown(body);cached={body,content,hash:contentHash(content),identity:identityKey};this.markdownCache.set(el,cached);}
   const {content,hash}=cached;if(!content)continue;seen.add(nodeId);activePath.push(nodeId);
   const streaming=role==='assistant'&&(!!el.closest('[data-is-streaming="true"]')||!!el.querySelector('[data-is-streaming="true"]'));
   if(live&&role==='user'&&stable&&!this.liveQuestion&&!this.liveBaseline.has(nodeId)&&!this.liveBaseline.has(stable)){this.liveQuestion=nodeId;this.liveQuestionTurn=identity.turnId||'';}
   if(live&&this.detachedAllowed&&nodeId===this.liveQuestion)liveWindowStart=nodeId;
   if(live&&!liveWindowStart&&this.detachedAllowed&&role==='assistant'&&stable&&this.liveQuestion&&((this.liveQuestionTurn&&identity.turnId===this.liveQuestionTurn)||el.getAttribute('data-parent-message-id')===this.liveQuestion||((this.liveNetwork||this.liveEnded)&&!hasMountedUser))&&!this.liveBaseline.has(nodeId)&&!this.liveBaseline.has(stable)){liveWindowStart=nodeId;liveWindowAnchor=this.liveQuestion;}
   const liveStreaming=streaming||(role==='assistant'&&live&&!this.liveEnded&&!!liveWindowStart&&!this.liveBaseline.has(nodeId)&&(this.liveNetwork||!!document.querySelector('[data-testid=stop-button],button[aria-label="Stop generating"]')));
   const sig=hash+'|'+liveStreaming+'|'+stable+'|'+role+'|'+(identity.turnId||'')+'|'+(el.getAttribute('data-parent-message-id')||'');
   if(this.last.get(nodeId)===sig)continue;this.last.set(nodeId,sig);
   nodes[nodeId]={id:nodeId,messageId:stable,parentId:el.getAttribute('data-parent-message-id')||null,children:[],role,content,contentType:'text',createdAt:now,updatedAt:now,revision:1,contentHash:hash,source:'dom',confidence:'observed',status:!stable&&!identity.turnId?'temporary':liveStreaming?'streaming':'complete',attachments:[],turnId:identity.turnId,relation:'unknown'};
  }
  const changed=activePath.join('\u0001')!==this.lastPath.join('\u0001');if(!activePath.length||(!changed&&!Object.keys(nodes).length))return;
  // The core merges the ordered observed windows, not an invented parent-child tree.
  this.lastPath=activePath;
  const root=conversationRoot();const scroller=root?.closest('[data-app-action-timeline-scroll]') as HTMLElement|null;
  const scroll=(scroller||document.scrollingElement)?.scrollTop||0;
  const observedDirection=scroll<this.lastScroll?'before':scroll>this.lastScroll?'after':undefined;this.lastScroll=scroll;
  this.deliver({id,scope:this.scope(),title:document.title.replace(/\s*[-–|]\s*ChatGPT\s*$/,'')||'新对话',nodes,currentNodeId:activePath.at(-1)||null,activePath,updatedAt:now,lastRequestAt:now,completeness:'partial',source:'dom',temporary:isTemporaryRoute()||id==='local-new-chat',observedDirection,liveWindowStart,liveWindowAnchor});
 }
 destroy(){this.enabled=false;this.liveUntil=0;if(this.livePoll)clearTimeout(this.livePoll);for(const type of ['keydown','click','submit'])document.removeEventListener(type,this.onSubmit,true);if(this.timer)clearTimeout(this.timer);this.observer.disconnect();document.removeEventListener('visibilitychange',this.onVisibility);document.removeEventListener('scroll',this.onScroll,true);this.last.clear();}
}
