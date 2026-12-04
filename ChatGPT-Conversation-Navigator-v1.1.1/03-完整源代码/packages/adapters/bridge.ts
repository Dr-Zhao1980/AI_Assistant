import type { Conversation, MessageNode } from '../core/types';
export const BRIDGE = 'CCN_BRIDGE_V1';
export const ADAPTER_VERSION = '2026.12.03.5';

/** Captured when the request starts, never filled in using a later account. */
export interface CaptureContext {
  epoch:number;
  userKey:string;
  workspaceKey:string;
  confirmed:boolean;
}
export type PageEvent =
 | { type:'ready'; version:string }
 | { type:'identity'; userKey:string; workspaceKey:string; observedAt:number; epoch:number; revision:number; pending:boolean; confirmed:boolean }
 | { type:'route'; url:string; epoch:number }
 | { type:'conversation'; conversation:Conversation; route:string; routeEpoch:number; startedAt:number; context:CaptureContext }
 | { type:'status'; code:string }
 | { type:'result'; requestId:string; ok:boolean; detail?:string };
export type PageCommand =
 | { type:'hello'; token:string }
 | { type:'configure'; capture:boolean; experimental:boolean }
 | { type:'resync'; requestId:string; conversationId:string }
 | { type:'navigate'; requestId:string; conversationId:string; node:Pick<MessageNode,'id'|'messageId'|'turnId'> & Partial<Pick<MessageNode,'role'>> }
 | { type:'cancel'; requestId:string };
export function routeConversationId(url=location.href): string|null {
 try { return new URL(url).pathname.match(/(?:^|\/)c\/([a-zA-Z0-9_-]{1,160})(?:\/|$)/)?.[1] || null; } catch { return null; }
}
export function isTemporaryRoute(url=location.href):boolean {
 try { const u=new URL(url); return u.searchParams.get('temporary-chat')==='true' || u.searchParams.get('temporary')==='true'; } catch { return true; }
}
export function isChatOrigin(url:string):boolean { try { return ['https://chatgpt.com','https://chat.openai.com'].includes(new URL(url).origin); } catch { return false; } }
const record=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const short=(v:unknown,max=256):v is string=>typeof v==='string'&&v.length<=max;
const counter=(v:unknown):v is number=>Number.isSafeInteger(v)&&Number(v)>=0;
const fingerprint=(v:unknown)=>v===''||(typeof v==='string'&&/^[a-f0-9]{64}$/.test(v));
const validKey=(v:unknown)=>fingerprint(v)||v==='unconfirmed';
function validContext(v:unknown):v is CaptureContext {
 return record(v)&&counter(v.epoch)&&fingerprint(v.userKey)&&validKey(v.workspaceKey)&&typeof v.confirmed==='boolean'&&
  (!v.confirmed||(v.userKey!==''&&v.workspaceKey!==''&&v.workspaceKey!=='unconfirmed'));
}
/** The page can observe the correlation token: it is not an authentication secret.
 * Bound the data and check its schema before it reaches extension-side storage.
 * This validator does not authorize any privileged operation from the page. */
export function isPageEvent(value:unknown):value is PageEvent {
 if(!record(value))return false;
 switch(value.type){
  case 'ready': return short(value.version,80);
  case 'status': return typeof value.code==='string'&&/^[a-z0-9-]{1,80}$/.test(value.code);
  case 'result': return short(value.requestId,100)&&typeof value.ok==='boolean'&&(value.detail===undefined||short(value.detail,160));
  case 'route': return short(value.url,4096)&&isChatOrigin(value.url)&&counter(value.epoch);
  case 'identity': return validContext(value)&&counter(value.revision)&&typeof value.pending==='boolean'&&typeof value.observedAt==='number'&&Number.isFinite(value.observedAt);
  case 'conversation': {
   if(!validContext(value.context)||!short(value.route,4096)||!isChatOrigin(value.route)||!counter(value.routeEpoch)||typeof value.startedAt!=='number'||!Number.isFinite(value.startedAt))return false;
   const c=value.conversation;if(!record(c)||!short(c.id,160)||!short(c.title,10000)||!record(c.nodes)||!Array.isArray(c.activePath)||c.activePath.length>100000)return false;
   if(c.source!=='network'||!['complete','partial'].includes(String(c.completeness))||typeof c.updatedAt!=='number'||!Number.isFinite(c.updatedAt))return false;
   if(c.currentNodeId!==null&&!short(c.currentNodeId,256))return false;
   let bytes=0,count=0;
   for(const [key,node] of Object.entries(c.nodes)){
    if(++count>100000||!short(key)||!record(node)||node.id!==key||!short(node.messageId)||!short(node.content,32*1024*1024)||!Array.isArray(node.children)||node.children.length>100000)return false;
    if(!['user','assistant','tool','structural'].includes(String(node.role))||!Array.isArray(node.attachments)||node.attachments.length>10000)return false;
    if(node.parentId!==null&&!short(node.parentId))return false;
    bytes+=node.content.length*2+key.length*2;if(bytes>64*1024*1024)return false;
    if(node.children.some((id:unknown)=>!short(id)))return false;
   }
   return c.activePath.every((id:unknown)=>short(id));
  }
  default:return false;
 }
}
export class PageBridge {
 private token:string;
 private listeners=new Set<(event:PageEvent)=>void>();
 private pending=new Map<string,{finish:(v:boolean)=>void;timer:ReturnType<typeof setTimeout>}>();
 private destroyed=false;
 private bound=(event:MessageEvent)=>{
  if(this.destroyed||event.source!==this.target||event.origin!==this.target.location.origin)return;
  const d=event.data;
  if(!record(d)||d.channel!==BRIDGE||d.direction!=='page'||d.token!==this.token||!isPageEvent(d.payload))return;
  const payload=d.payload;
  if(payload.type==='result'){
   const p=this.pending.get(payload.requestId);
   // A late completion cannot resolve another operation or produce UI updates.
   if(!p)return;
   p.finish(payload.ok);
  }
  for(const fn of this.listeners){try{fn(payload);}catch{/* one consumer cannot break another */}}
 };
 constructor(private target:Window=window,private options:{requestTimeoutMs?:number}={}){
  this.token=this.target.crypto.randomUUID();this.target.addEventListener('message',this.bound);this.hello();
 }
 on(fn:(event:PageEvent)=>void){if(!this.destroyed)this.listeners.add(fn);return()=>this.listeners.delete(fn);}
 post(payload:PageCommand){if(!this.destroyed)this.target.postMessage({channel:BRIDGE,direction:'client',token:this.token,payload},this.target.location.origin);}
 hello(){this.post({type:'hello',token:this.token});}
 request(payload:Omit<Extract<PageCommand,{type:'resync'}>,'requestId'>|Omit<Extract<PageCommand,{type:'navigate'}>,'requestId'>,signal?:AbortSignal):Promise<boolean>{
  if(this.destroyed||signal?.aborted||this.pending.size>=8)return Promise.resolve(false);
  const requestId=this.target.crypto.randomUUID();
  return new Promise(resolve=>{
   let settled=false;
   const finish=(ok:boolean)=>{
    if(settled)return;settled=true;
    const p=this.pending.get(requestId);if(p)clearTimeout(p.timer);
    this.pending.delete(requestId);signal?.removeEventListener('abort',abort);resolve(ok);
   };
   const abort=()=>{this.post({type:'cancel',requestId});finish(false);};
   // MAIN native navigation has a 12 s deadline; allow it to return its dispatch
   // status before this outer timeout. Every premature exit also cancels MAIN.
   const timeout=this.options.requestTimeoutMs??(payload.type==='navigate'?25000:12000);
   this.pending.set(requestId,{finish,timer:setTimeout(abort,timeout)});
   signal?.addEventListener('abort',abort,{once:true});
   if(signal?.aborted)abort();else this.post({...payload,requestId} as PageCommand);
  });
 }
 destroy(){
  if(this.destroyed)return;
  for(const [requestId,p] of [...this.pending]){this.post({type:'cancel',requestId});p.finish(false);}
  this.target.removeEventListener('message',this.bound);this.listeners.clear();this.destroyed=true;
 }
}
