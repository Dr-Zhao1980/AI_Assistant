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
 private last=new Map<string,string>();private lastPath:string[]=[];private route='';private lastScroll=0;private lastTop:string|null=null;
 private onVisibility=()=>{if(!document.hidden)this.scan();};private onScroll=()=>this.schedule();
 constructor(private deliver:(conv:Conversation)=>void,private scope:()=>string){
  this.observer=new MutationObserver(records=>{
   if(!this.enabled||document.hidden)return;
   for(const r of records){const e=r.target instanceof Element?r.target:r.target.parentElement;if(e?.closest('[data-ccn-root]'))continue;
    if(e?.closest(MESSAGE)||Array.from(r.addedNodes).some(n=>n instanceof Element&&(n.matches(MESSAGE)||n.querySelector(MESSAGE)))||Array.from(r.removedNodes).some(n=>n instanceof Element&&(n.matches(MESSAGE)||n.querySelector(MESSAGE)))){this.schedule();break;}
   }
  });
  this.observer.observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['data-response-body','data-dil-source-message-id','data-dil-message-id','data-is-streaming','data-message-id','data-message-author-role','data-chatgpt-search-unit-key','data-content-search-unit-key','data-chatgpt-search-message-ids','data-turn-key','data-user-message-bubble']});
  document.addEventListener('visibilitychange',this.onVisibility);document.addEventListener('scroll',this.onScroll,{capture:true,passive:true});this.scan();
 }
 setEnabled(value:boolean){this.enabled=value;if(value)this.scan();else if(this.timer){clearTimeout(this.timer);this.timer=null;}}
 scan(){this.schedule();}
 reset(){this.last.clear();this.lastPath=[];this.lastTop=null;this.lastScroll=0;this.route='';this.scan();}
 private schedule(){if(!this.enabled||this.timer)return;this.timer=setTimeout(()=>{this.timer=null;this.flush();},350);}
 flush(){
  if(!this.enabled||document.hidden)return;
  const id=routeConversationId()||'local-new-chat';if(this.route!==id){this.route=id;this.last.clear();this.lastPath=[];this.lastTop=null;this.lastScroll=0;}
  const nodes:Record<string,MessageNode>=Object.create(null),now=Date.now();
  const elements=getMessageElements();
  // Visual order also works for column-reverse timelines. Equal/zero coordinates retain DOM order.
  const positions=elements.map((element,index)=>({element,index,top:element.getBoundingClientRect().top}));positions.sort((a,b)=>a.top-b.top||a.index-b.index);
  const activePath:string[]=[];const seen=new Set<string>();
  for(const {element:el} of positions){const role=messageRole(el);if(role!=='user'&&role!=='assistant')continue;
   const identity=getMessageIdentity(el);const stable=identity.messageIds[0]||'';const nodeId=identity.nodeId||stable;if(!nodeId||seen.has(nodeId))continue;
   const bubble=el.querySelector('[data-user-message-bubble="true"]');
   const body=role==='user'?(bubble||el.querySelector('.whitespace-pre-wrap')||el):el;
   const content=domToMarkdown(body);if(!content)continue;seen.add(nodeId);activePath.push(nodeId);
   const hash=contentHash(content);const streaming=!!el.closest('[data-is-streaming="true"]');const sig=hash+'|'+streaming+'|'+stable+'|'+role+'|'+(identity.turnId||'');
   if(this.last.get(nodeId)===sig)continue;this.last.set(nodeId,sig);
   nodes[nodeId]={id:nodeId,messageId:stable,parentId:el.getAttribute('data-parent-message-id')||null,children:[],role,content,contentType:'text',createdAt:now,updatedAt:now,revision:1,contentHash:hash,source:'dom',confidence:'observed',status:!stable&&!identity.turnId?'temporary':streaming?'streaming':'complete',attachments:[],turnId:identity.turnId,relation:'unknown'};
  }
  const changed=activePath.join('\u0001')!==this.lastPath.join('\u0001');if(!activePath.length||(!changed&&!Object.keys(nodes).length))return;
  // The core merges the ordered observed windows, not an invented parent-child tree.
  this.lastPath=activePath;
  const root=conversationRoot();const scroller=root?.closest('[data-app-action-timeline-scroll]') as HTMLElement|null;
  const scroll=(scroller||document.scrollingElement)?.scrollTop||0;
  const observedDirection=scroll<this.lastScroll?'before':scroll>this.lastScroll?'after':undefined;this.lastScroll=scroll;
  this.deliver({id,scope:this.scope(),title:document.title.replace(/\s*[-–|]\s*ChatGPT\s*$/,'')||'新对话',nodes,currentNodeId:activePath.at(-1)||null,activePath,updatedAt:now,lastRequestAt:now,completeness:'partial',source:'dom',temporary:isTemporaryRoute()||id==='local-new-chat',observedDirection});
 }
 destroy(){if(this.timer)clearTimeout(this.timer);this.observer.disconnect();document.removeEventListener('visibilitychange',this.onVisibility);document.removeEventListener('scroll',this.onScroll,true);this.last.clear();}
}
