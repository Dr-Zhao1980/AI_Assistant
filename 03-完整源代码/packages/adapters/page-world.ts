import { parseConversation, mergeConversation } from '../core/index';
import type { Conversation, MessageNode } from '../core/types';
import { BRIDGE, ADAPTER_VERSION, routeConversationId, isTemporaryRoute, type CaptureContext, type PageEvent } from './bridge';
import { invokeNativeNavigation, cancelNativeNavigation, nativeNavigationOutcome, warmNativeHistory, cancelNativePreparation } from './native-navigation';

type Binding={at:number;route:string;routeEpoch:number;captureEpoch:number;identityEpoch:number;context:Promise<CaptureContext>;newChat:boolean};
type ReadTask={controller:AbortController;binding:Binding;session:boolean};
const ID=/^[A-Za-z0-9_-]{1,160}$/;
const validString=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length>0&&v.length<=max&&!/[\u0000-\u001f]/.test(v);
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);

/** Observes only same-origin traffic already requested by the page, plus an
 * explicit current-conversation resync. Raw identity fields remain in MAIN;
 * an explicit same-origin resync may use the current signed-in session token for one GET only. No credential is persisted, logged, or bridged.
 * The return value is useful for tests/reversible teardown; normal installation
 * lives for the current document, with capture-off cancelling its own readers. */
export function installPageObserver(target:Window=window):()=>void {
 const w=target as Window & typeof globalThis & {__CCN_PAGE_OBSERVER_V1__?:boolean};
 if(w.__CCN_PAGE_OBSERVER_V1__)return ()=>{};
 w.__CCN_PAGE_OBSERVER_V1__=true;
 let token='',capture=true,experimental=false,disposed=false;
 let rawUser='',rawWorkspace='',userKey='',workspaceKey='';
 let userDigest=Promise.resolve(''),workspaceDigest=Promise.resolve('');
 let authValidated=false,authPending=false,authSerial=0,latestAuth=0,workspaceVersion=0,authWorkspaceVersion=0;
 let identityEpoch=0,identityRevision=0,identityTime=0,routeEpoch=0,captureEpoch=0;
 let authTimer:ReturnType<typeof setTimeout>|undefined;
 let lastIdentity:Extract<PageEvent,{type:'identity'}>|null=null;
 let lastConversation:Extract<PageEvent,{type:'conversation'}>|null=null;
 const pending=new Map<string,{controller:AbortController;type:'navigate'|'resync';timer:ReturnType<typeof setTimeout>}>();
 const readers=new Set<ReadTask>();
 const MAX_BYTES=32*1024*1024;
 const emit=(payload:PageEvent)=>{if(token&&!disposed)w.postMessage({channel:BRIDGE,direction:'page',token,payload},w.location.origin);};
 const fingerprint=async(s:string)=>{
  try{const b=await w.crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));return Array.from(new Uint8Array(b)).map(x=>x.toString(16).padStart(2,'0')).join('');}
  catch{return '';}// Missing secure crypto means unknown identity and memory-only capture.
 };
 function cancelOperations(type?:'navigate'|'resync'){
  for(const [id,p] of pending){if(type&&p.type!==type)continue;p.controller.abort();clearTimeout(p.timer);pending.delete(id);}
  if(!type||type==='navigate')cancelNativeNavigation();if(!type)cancelNativePreparation();
 }
 function cancelReaders(all=false){for(const task of readers)if(all||!task.session)task.controller.abort();}
 function identityBoundary(){
  identityEpoch++;lastConversation=null;cancelOperations();cancelReaders();
 }
 function publishIdentity(at=Date.now()){
  const revision=++identityRevision,epoch=identityEpoch;identityTime=at;
  // Synchronous invalidation precedes hashing: a slow digest can never leave the
  // previous account writable while a new workspace is already being requested.
  lastIdentity={type:'identity',userKey,workspaceKey:workspaceKey||'unconfirmed',observedAt:at,epoch,revision,pending:true,confirmed:false};
  emit(lastIdentity);
  const u=userDigest,a=workspaceDigest,confirmed=authValidated&&!authPending&&!!rawUser&&!!rawWorkspace;
  void Promise.all([u,a]).then(([user,workspace])=>{
   if(disposed||revision!==identityRevision||epoch!==identityEpoch)return;
   userKey=user;workspaceKey=workspace;
   lastIdentity={type:'identity',userKey:user,workspaceKey:workspace||'unconfirmed',observedAt:at,epoch,revision,pending:authPending,confirmed:confirmed&&!!user&&!!workspace};
   emit(lastIdentity);
  });
 }
 function observeWorkspace(value:string|undefined,at:number){
  if(!value||value===rawWorkspace)return;
  if(rawWorkspace)identityBoundary();
  rawWorkspace=value;workspaceVersion++;workspaceKey='';workspaceDigest=fingerprint(value);publishIdentity(at);
 }
 function beginAuth(at:number):number {
  const ticket=++authSerial;latestAuth=ticket;authWorkspaceVersion=workspaceVersion;authPending=true;
  // A routine refresh of the same authenticated session is not a navigation boundary.
  if(authTimer)clearTimeout(authTimer);
  authTimer=setTimeout(()=>finishAuth(ticket,null,at),15000);publishIdentity(at);return ticket;
 }
 function finishAuth(ticket:number,raw:unknown,at:number){
  if(ticket!==latestAuth||!authPending||disposed||!capture)return;
  if(authTimer)clearTimeout(authTimer);authTimer=undefined;authPending=false;
  const user=record(raw)&&record(raw.user)&&validString(raw.user.id,256)?raw.user.id:'';
  const account=record(raw)&&record(raw.account)&&validString(raw.account.id,256)?raw.account.id:undefined;
  if(!user){
   if(rawUser||authValidated)identityBoundary();
   rawUser='';userKey='';userDigest=Promise.resolve('');authValidated=false;
   rawWorkspace='';workspaceVersion++;workspaceKey='';workspaceDigest=Promise.resolve('');
   // A failed or signed-out session cannot lend its workspace to the next user.
   publishIdentity(at);return;
  }
  const userChanged=!!rawUser&&rawUser!==user;
  const workspaceConflict=userChanged&&workspaceVersion!==authWorkspaceVersion&&!!account&&!!rawWorkspace&&account!==rawWorkspace;
  if(userChanged){
   identityBoundary();rawWorkspace='';workspaceVersion++;workspaceKey='';workspaceDigest=Promise.resolve('');
  }
  if(rawUser!==user){rawUser=user;userKey='';userDigest=fingerprint(user);}
  authValidated=true;
  // A response that started before a newer workspace header cannot roll it back.
  // On a user switch, a conflicting session account cannot prove which workspace
  // belongs to the new user. Keep it unknown until a later page request supplies
  // its selector; neither side of the conflict is silently chosen or persisted.
  if(!workspaceConflict&&account&&account!==rawWorkspace&&(!rawWorkspace||workspaceVersion===authWorkspaceVersion)){
   if(rawWorkspace)identityBoundary();rawWorkspace=account;workspaceVersion++;workspaceKey='';workspaceDigest=fingerprint(account);
  }
  publishIdentity(at);
 }
 function contextSnapshot():Promise<CaptureContext>{
  const epoch=identityEpoch,confirmed=authValidated&&!authPending&&!!rawUser&&!!rawWorkspace;
  // These promises and the boolean belong to the request start, not its response.
  const u=userDigest,a=workspaceDigest;
  return Promise.all([u,a]).then(([user,workspace])=>({epoch,userKey:user,workspaceKey:workspace||'unconfirmed',confirmed:confirmed&&!!user&&!!workspace}));
 }
 function bind():Binding {
  const route=w.location.href;
  return {at:Date.now(),route,routeEpoch,captureEpoch,identityEpoch,context:contextSnapshot(),newChat:!routeConversationId(route)&&/^\/(?:g\/[^/]+\/?)?$/.test(w.location.pathname)};
 }
 function routeCompatible(binding:Binding):boolean {
  if(binding.routeEpoch===routeEpoch&&binding.route===w.location.href)return true;
  // Creating a new chat legitimately changes / -> /c/id once. Its first envelope
  // must prove that ID before publish() adopts the new route. A->B->A never fits.
  return binding.newChat&&routeEpoch===binding.routeEpoch+1&&!!routeConversationId(w.location.href)&&isTemporaryRoute(binding.route)===isTemporaryRoute(w.location.href);
 }
 function current(binding:Binding,session=false):boolean {
  return !disposed&&capture&&binding.captureEpoch===captureEpoch&&(session||(binding.identityEpoch===identityEpoch&&routeCompatible(binding)));
 }
 function urlOf(input:RequestInfo|URL):URL|null {
  try{const value=typeof input==='string'?input:input instanceof w.URL?input.href:(input as Request).url;
   const u=new URL(value,w.location.href);return u.origin===w.location.origin?u:null;
  }catch{return null;}
 }
 function relevant(url:URL|null):boolean {return !!url&&(/^\/backend-api\/(?:f\/)?conversation(?:\/[A-Za-z0-9_-]+)?\/?$/.test(url.pathname)||url.pathname==='/api/auth/session');}
 async function publish(raw:unknown,url:URL,binding:Binding,partial=false):Promise<boolean>{
  if(!current(binding))return false;
  const id=url.pathname.match(/\/backend-api\/(?:f\/)?conversation\/([A-Za-z0-9_-]+)\/?$/)?.[1];
  const conv=parseConversation(raw,{scope:'pending',source:'network',conversationId:id,observedAt:Date.now(),requestStartedAt:binding.at});
  if(!conv||!ID.test(conv.id))return false;
  const routeId=routeConversationId(w.location.href);
  if(routeId&&conv.id!==routeId)return false;
  if(binding.routeEpoch!==routeEpoch){
   if(!binding.newChat||conv.id!==routeId)return false;
   binding.route=w.location.href;binding.routeEpoch=routeEpoch;binding.newChat=false;
  }
  const context=await binding.context;if(!current(binding))return false;
  if(partial){conv.completeness='partial';const mapping=record(raw)&&record(raw.mapping)?raw.mapping:{};for(const node of Object.values(conv.nodes)){if(!node.parentId)node.relation='unknown';const item=mapping[node.id];const message=record(item)&&record(item.message)?item.message:null;if(node.role==='assistant'&&!node.hidden&&node.status==='complete'&&message&&message.status!=='finished_successfully')node.status='streaming';}}conv.temporary=isTemporaryRoute(binding.route);
  const event:Extract<PageEvent,{type:'conversation'}>={type:'conversation',conversation:conv,route:binding.route,routeEpoch:binding.routeEpoch,startedAt:binding.at,context};
  // Only one replay payload; its original identity context remains immutable.
  const previous=lastConversation;
  if(previous&&previous.conversation.id===conv.id&&previous.route===event.route&&previous.routeEpoch===event.routeEpoch&&previous.context.epoch===context.epoch&&previous.context.confirmed===context.confirmed&&previous.context.userKey===context.userKey&&previous.context.workspaceKey===context.workspaceKey){
   // Keep a full graph for replay even when the last observed SSE fragment was
   // partial. Separate request provenance still governs persistence downstream.
   try{event.conversation=mergeConversation(previous.conversation,conv).conversation;}catch{/* separate snapshot */}
  }
  lastConversation=event;emit({...event,conversation:conv});
  if(experimental&&capture&&!partial&&conv.completeness==='complete')warmNativeHistory(event.conversation,w.document,code=>emit({type:'status',code}));return true;
 }
 async function readBounded(response:Response,max:number,signal:AbortSignal):Promise<string>{
  const reader=response.body?.getReader();if(!reader)return '';
  let size=0;const chunks:string[]=[];const decoder=new TextDecoder();
  const stop=()=>{void reader.cancel().catch(()=>{});};signal.addEventListener('abort',stop,{once:true});
  try{
   while(!signal.aborted){const r=await reader.read();if(r.done)break;size+=r.value.byteLength;if(size>max)throw new Error('response-limit');chunks.push(decoder.decode(r.value,{stream:true}));}
   if(signal.aborted)throw new DOMException('Cancelled','AbortError');chunks.push(decoder.decode());return chunks.join('');
  }finally{signal.removeEventListener('abort',stop);void reader.cancel().catch(()=>{});reader.releaseLock();}
 }
 async function observeStream(response:Response,url:URL,binding:Binding,signal:AbortSignal){
  const reader=response.body?.getReader();if(!reader)return;
  const decoder=new TextDecoder();let carry='',lastEmit=0,lastId='',size=0,last:Record<string,unknown>|null=null;
  const stop=()=>{void reader.cancel().catch(()=>{});};signal.addEventListener('abort',stop,{once:true});
  async function flush(){
   if(!last||!record(last.message)||!validString(last.message.id,256)||!validString(last.conversation_id,160))return;
   const message=last.message;const parent=record(message.metadata)&&typeof message.metadata.parent_id==='string'?message.metadata.parent_id:null;
   const raw={conversation_id:last.conversation_id,current_node:message.id,mapping:{[String(message.id)]:{id:message.id,parent,children:[],message}}};
   await publish(raw,url,binding,true);
  }
  async function line(text:string){
   if(!text.startsWith('data:'))return;const data=text.slice(5).trim();if(!data||data==='[DONE]')return;
   try{const obj:unknown=JSON.parse(data);if(record(obj)&&record(obj.message)&&validString(obj.message.id,256)&&validString(obj.conversation_id,160)){
    last=obj;if(Date.now()-lastEmit>600||lastId!==obj.message.id){await flush();lastEmit=Date.now();lastId=obj.message.id;}
   }}catch{/* Unknown patch dialects fall back to DOM; no guessed parentage. */}
  }
  try{
   while(!signal.aborted&&current(binding)){
    const r=await reader.read();if(r.done)break;size+=r.value.byteLength;if(size>MAX_BYTES)throw new Error('stream-limit');
    carry+=decoder.decode(r.value,{stream:true});if(carry.length>2*1024*1024)throw new Error('stream-line-limit');
    const lines=carry.split('\n');carry=lines.pop()||'';for(const text of lines)await line(text);
   }
   if(!signal.aborted&&current(binding)){carry+=decoder.decode();if(carry)await line(carry);await flush();}
  }finally{signal.removeEventListener('abort',stop);void reader.cancel().catch(()=>{});reader.releaseLock();}
 }
 async function observeResponse(response:Response,url:URL,binding:Binding,ticket?:number){
  const session=url.pathname==='/api/auth/session';
  if(!response.ok||!current(binding,session)){if(ticket)finishAuth(ticket,null,binding.at);return;}
  const ct=response.headers.get('content-type')||'',len=Number(response.headers.get('content-length')||0);
  if(len>MAX_BYTES){emit({type:'status',code:'response-too-large'});if(ticket)finishAuth(ticket,null,binding.at);return;}
  if(!/application\/json/i.test(ct)&&(!/text\/event-stream/i.test(ct)||session)){if(ticket)finishAuth(ticket,null,binding.at);return;}
  const task:ReadTask={controller:new AbortController(),binding,session};readers.add(task);
  const timer=/text\/event-stream/i.test(ct)?null:setTimeout(()=>task.controller.abort(),session?15000:30000);
  try{
   const clone=response.clone();
   if(/application\/json/i.test(ct)){
    const text=await readBounded(clone,MAX_BYTES,task.controller.signal);if(!current(binding,session))return;
    const raw:unknown=JSON.parse(text);
    if(session){if(ticket)finishAuth(ticket,raw,binding.at);}else await publish(raw,url,binding);
   }else await observeStream(clone,url,binding,task.controller.signal);
  }catch{if(!task.controller.signal.aborted&&current(binding,session))emit({type:'status',code:session?'identity-unavailable':'response-format'});}
  finally{if(timer)clearTimeout(timer);readers.delete(task);if(ticket)finishAuth(ticket,null,binding.at);}
 }
 const originalFetch=w.fetch;
 const wrappedFetch:typeof fetch=function(input,init){
  const url=urlOf(input);let ticket:number|undefined;
  if(capture&&url?.pathname.startsWith('/backend-api/')){
   try{const headers=new w.Headers(init?.headers??(input instanceof w.Request?input.headers:undefined));
    const value=headers.get('chatgpt-account-id');if(validString(value,256))observeWorkspace(value,Date.now());
   }catch{/* Only the non-secret workspace selector is inspected. */}
  }
  if(capture&&url?.pathname==='/api/auth/session')ticket=beginAuth(Date.now());
  const binding=bind();
  const method=String(init?.method||(input instanceof w.Request?input.method:'GET')).toUpperCase();
  const live=!!url&&capture&&method==='POST'&&/^\/backend-api\/(?:f\/)?conversation\/?$/.test(url.pathname);
  if(live)emit({type:'status',code:'live-turn-start'});
  const endLive=()=>{if(live&&current(binding))emit({type:'status',code:'live-turn-end'});};
  let promise:Promise<Response>;
  try{promise=originalFetch.call(w,input,init);}catch(error){if(ticket)finishAuth(ticket,null,binding.at);endLive();throw error;}
  if(capture&&relevant(url))void promise.then(response=>observeResponse(response,url!,binding,ticket)).catch(()=>{if(ticket)finishAuth(ticket,null,binding.at);}).finally(endLive);
  return promise;// Return the page's original promise and Response, untouched.
 };
 w.fetch=wrappedFetch;
 const xhrProto=w.XMLHttpRequest.prototype,originalOpen=xhrProto.open,originalSend=xhrProto.send,originalSetHeader=xhrProto.setRequestHeader;
 type XhrInfo={url:URL;workspace?:string;binding?:Binding;ticket?:number};
 const xhrInfo=new WeakMap<XMLHttpRequest,XhrInfo>();
 const wrappedOpen=function(this:XMLHttpRequest,method:string,url:string|URL,...rest:unknown[]){
  const u=urlOf(String(url));if(u)xhrInfo.set(this,{url:u});else xhrInfo.delete(this);
  return (originalOpen as (...args:unknown[])=>void).call(this,method,url,...rest);
 } as typeof xhrProto.open;
 const wrappedSetHeader=function(this:XMLHttpRequest,name:string,value:string){
  const result=originalSetHeader.call(this,name,value);const info=xhrInfo.get(this);
  if(info&&String(name).toLowerCase()==='chatgpt-account-id'&&validString(value,256))info.workspace=value;
  return result;
 };
 const wrappedSend=function(this:XMLHttpRequest,body?:Document|XMLHttpRequestBodyInit|null){
  const info=xhrInfo.get(this);
  if(info&&capture&&relevant(info.url)){
   if(info.url.pathname.startsWith('/backend-api/'))observeWorkspace(info.workspace,Date.now());
   if(info.url.pathname==='/api/auth/session')info.ticket=beginAuth(Date.now());info.binding=bind();
   const onLoad=()=>{
    if(xhrInfo.get(this)!==info||!info.binding||!current(info.binding,!!info.ticket))return;
    try{
     if(this.status<200||this.status>=300)return;
     const ct=this.getResponseHeader('content-type')||'';if(!/application\/json/i.test(ct))return;
     const text=this.responseType===''||this.responseType==='text'?this.responseText:null;
     if(text!==null&&text.length>MAX_BYTES)throw new Error('response-limit');
     const raw=this.responseType==='json'?this.response:text!==null?JSON.parse(text):null;
     if(info.ticket)finishAuth(info.ticket,raw,info.binding.at);else if(raw)void publish(raw,info.url,info.binding);
    }catch{/* Page XHR completion is never changed by observation. */}
   };
   const onEnd=()=>{this.removeEventListener('load',onLoad);if(info.ticket&&info.binding)finishAuth(info.ticket,null,info.binding.at);};
   this.addEventListener('load',onLoad,{once:true});this.addEventListener('loadend',onEnd,{once:true});
  }
  try{return originalSend.call(this,body);}catch(error){if(info?.ticket&&info.binding)finishAuth(info.ticket,null,info.binding.at);throw error;}
 };
 xhrProto.open=wrappedOpen;xhrProto.setRequestHeader=wrappedSetHeader;xhrProto.send=wrappedSend;
 const routeChanged=()=>{
  routeEpoch++;lastConversation=null;cancelOperations();
  for(const task of readers)if(!task.session&&!routeCompatible(task.binding))task.controller.abort();
  emit({type:'route',url:w.location.href,epoch:routeEpoch});
 };
 const originalHistory={pushState:w.history.pushState,replaceState:w.history.replaceState};
 const historyWrappers={} as Pick<History,'pushState'|'replaceState'>;
 for(const key of ['pushState','replaceState'] as const){
  const original=originalHistory[key];const wrapped=function(this:History,...args:Parameters<History[typeof key]>){const before=w.location.href;const value=original.apply(this,args);if(w.location.href!==before)routeChanged();return value;};
  historyWrappers[key]=wrapped;w.history[key]=wrapped;
 }
 w.addEventListener('popstate',routeChanged);
 const onMessage=(event:MessageEvent)=>{
  if(disposed||event.source!==w||event.origin!==w.location.origin)return;
  const m=event.data;if(!record(m)||m.channel!==BRIDGE||m.direction!=='client'||!record(m.payload))return;const p=m.payload;
  if(p.type==='hello'&&validString(p.token,100)){
   if(token&&token!==p.token)cancelOperations();token=p.token;
   emit({type:'ready',version:ADAPTER_VERSION});if(lastIdentity)emit(lastIdentity);
   if(lastConversation&&lastConversation.routeEpoch===routeEpoch&&lastConversation.context.epoch===identityEpoch)emit(lastConversation);return;
  }
  if(m.token!==token||!token)return;
  if(p.type==='configure'){
   if(typeof p.capture!=='boolean'||typeof p.experimental!=='boolean')return;
   const enabled=p.capture;
   if(capture!==enabled){captureEpoch++;lastConversation=null;cancelOperations();cancelReaders(true);
    if(authTimer)clearTimeout(authTimer);authTimer=undefined;authPending=false;
    if(!enabled){authValidated=false;}else publishIdentity();
   }
   capture=enabled;experimental=p.experimental;if(!experimental){cancelOperations('navigate');cancelNativePreparation();}else if(capture&&lastConversation)warmNativeHistory(lastConversation.conversation,w.document,code=>emit({type:'status',code}));return;
  }
  if(p.type==='cancel'){
   if(typeof p.requestId!=='string'||p.requestId.length>100)return;
   if(p.requestId===''){cancelOperations();return;}
   if(p.requestId==='navigation'){cancelOperations('navigate');return;}
   const task=pending.get(p.requestId);if(task){task.controller.abort();clearTimeout(task.timer);pending.delete(p.requestId);}return;
  }
  if((p.type!=='resync'&&p.type!=='navigate')||!validString(p.requestId,100)||typeof p.conversationId!=='string'||!ID.test(p.conversationId))return;
  if(pending.has(p.requestId))return;
  const id=routeConversationId(w.location.href);
  if(!id||id!==p.conversationId||!capture){emit({type:'result',requestId:p.requestId,ok:false,detail:'route-or-capture'});return;}
  if(p.type==='navigate'&&(!experimental||!record(p.node)||!validString(p.node.id,256)||typeof p.node.messageId!=='string'||p.node.messageId.length>256||(p.node.role!==undefined&&!['user','assistant','tool'].includes(String(p.node.role)))||(p.node.turnId!==undefined&&(typeof p.node.turnId!=='string'||p.node.turnId.length>256)))){
   emit({type:'result',requestId:p.requestId,ok:false,detail:'navigation-unavailable'});return;
  }
  cancelOperations(p.type);
  if(pending.size>=2){emit({type:'result',requestId:p.requestId,ok:false,detail:'busy'});return;}
  const requestId=p.requestId,controller=new AbortController();let binding=bind();
  const timer=setTimeout(()=>controller.abort(),p.type==='navigate'?23500:11000);
  pending.set(requestId,{controller,type:p.type,timer});
  const task=async()=>{
   if(p.type==='resync'){
    // Use the current authorized session only, in MAIN. Credentials never cross
    // the page bridge or enter storage. No alternate account, origin, or route.
    const initialRoute=w.location.href,initialEpoch=routeEpoch;
    const url=new URL('/backend-api/conversation/'+encodeURIComponent(id),w.location.origin);
    const headers:Record<string,string>={Accept:'application/json'};
    let sessionVerified=false;
    try{
     const sessionResponse=await originalFetch.call(w,new URL('/api/auth/session',w.location.origin).href,{credentials:'same-origin',redirect:'error',signal:controller.signal});
     if(sessionResponse.ok&&w.location.href===initialRoute&&routeEpoch===initialEpoch&&!controller.signal.aborted){
      const session:unknown=JSON.parse(await readBounded(sessionResponse,512*1024,controller.signal));
      if(record(session)&&record(session.user)&&validString(session.user.id,256)){
       const ticket=beginAuth(Date.now());finishAuth(ticket,session,Date.now());sessionVerified=true;
       if(typeof session.accessToken==='string'&&session.accessToken.length<16384&&session.accessToken.length>0)headers.Authorization='Bearer '+session.accessToken;
      }
     }
    }catch{/* Keep DOM-only mode when session confirmation fails. */}
    if(controller.signal.aborted||w.location.href!==initialRoute||routeEpoch!==initialEpoch||!capture)return false;
    if(!sessionVerified){emit({type:'status',code:'auto-session-unavailable'});return false;}
    binding=bind();if(rawWorkspace)headers['chatgpt-account-id']=rawWorkspace;
    const response=await originalFetch.call(w,url.href,{credentials:'same-origin',redirect:'error',headers,signal:controller.signal});
    delete headers.Authorization;
    if(!response.ok||!current(binding)||controller.signal.aborted)return false;
    const text=await readBounded(response,MAX_BYTES,controller.signal);
    if(!current(binding)||controller.signal.aborted)return false;
    return await publish(JSON.parse(text),url,binding);
   }
   const input=p.node as Record<string,unknown>;
   const node={id:input.id,messageId:input.messageId,turnId:input.turnId,role:input.role} as MessageNode;
   return await invokeNativeNavigation(node,{id} as Conversation,controller.signal,w.document);
  };
  void task().then(ok=>{if(!disposed)emit({type:'result',requestId,ok:!!ok&&!controller.signal.aborted&&current(binding),...(p.type==='navigate'?{detail:nativeNavigationOutcome()}: {})});})
   .catch(()=>{if(!disposed)emit({type:'result',requestId,ok:false,detail:'unavailable'});})
   .finally(()=>{clearTimeout(timer);if(pending.get(requestId)?.controller===controller)pending.delete(requestId);});
 };
 w.addEventListener('message',onMessage);
 return ()=>{
  if(disposed)return;disposed=true;capture=false;captureEpoch++;cancelOperations();cancelReaders(true);if(authTimer)clearTimeout(authTimer);
  w.removeEventListener('message',onMessage);w.removeEventListener('popstate',routeChanged);
  if(w.fetch===wrappedFetch)w.fetch=originalFetch;
  if(xhrProto.open===wrappedOpen)xhrProto.open=originalOpen;if(xhrProto.send===wrappedSend)xhrProto.send=originalSend;if(xhrProto.setRequestHeader===wrappedSetHeader)xhrProto.setRequestHeader=originalSetHeader;
  for(const key of ['pushState','replaceState'] as const)if(w.history[key]===historyWrappers[key])w.history[key]=originalHistory[key];
  lastConversation=null;lastIdentity=null;delete w.__CCN_PAGE_OBSERVER_V1__;
 };
}
