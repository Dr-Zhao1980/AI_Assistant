// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import { webcrypto } from 'node:crypto';
import { PageBridge, BRIDGE, isPageEvent, type PageEvent, type CaptureContext } from '../../packages/adapters/bridge';
import { installPageObserver } from '../../packages/adapters/page-world';
import { parseConversation, contentHash } from '../../packages/core';
import { NavigatorRuntime } from '../../packages/ui/runtime';
import type { StorePort } from '../../packages/storage/port';

const native=vi.hoisted(()=>({invoke:vi.fn<(...args:any[])=>Promise<boolean>>(async()=>false),cancel:vi.fn()}));
vi.mock('../../packages/adapters/native-navigation',()=>({invokeNativeNavigation:native.invoke,cancelNativeNavigation:native.cancel,warmNativeHistory:vi.fn(),cancelNativePreparation:vi.fn()}));
const hash=async(value:string)=>Array.from(new Uint8Array(await webcrypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))).map(x=>x.toString(16).padStart(2,'0')).join('');
const raw=(content='first',id='conv',nodeId='n')=>({conversation_id:id,title:'Fixture',current_node:nodeId,mapping:{[nodeId]:{id:nodeId,parent:null,children:[],message:{id:'message-'+nodeId,author:{role:'user'},content:{content_type:'text',parts:[content]}}}}});
const json=(body:unknown)=>new Response(JSON.stringify(body),{headers:{'content-type':'application/json'}});
const eventually=async(check:()=>void)=>vi.waitFor(check,{timeout:1500,interval:5});
const cleanups:(()=>void)[]=[];
afterEach(()=>{for(const cleanup of cleanups.splice(0))cleanup();vi.restoreAllMocks();native.invoke.mockReset();native.invoke.mockResolvedValue(false);native.cancel.mockClear();});

function fixture(path='/c/conv',digest?:typeof webcrypto.subtle.digest){
 const dom=new JSDOM('<!doctype html><html><body><main></main></body></html>',{url:'https://chatgpt.com'+path});
 const w=dom.window as unknown as Window & typeof globalThis;
 Object.defineProperty(w,'crypto',{value:{randomUUID:()=>webcrypto.randomUUID(),subtle:{digest:digest||webcrypto.subtle.digest.bind(webcrypto.subtle)}},configurable:true});
 Object.assign(w,{Headers,Request,Response});
 const messages:any[]=[];
 w.postMessage=((data:unknown)=>{messages.push(data);queueMicrotask(()=>w.dispatchEvent(new w.MessageEvent('message',{data,origin:w.location.origin,source:w})));}) as typeof w.postMessage;
 type RequestRecord={input:RequestInfo|URL;init?:RequestInit;promise:Promise<Response>;resolve:(r:Response)=>void;reject:(e:unknown)=>void};
 const requests:RequestRecord[]=[];
 const originalFetch=vi.fn((input:RequestInfo|URL,init?:RequestInit)=>{
  let resolve!:(r:Response)=>void,reject!:(e:unknown)=>void;const promise=new Promise<Response>((a,b)=>{resolve=a;reject=b;});requests.push({input,init,promise,resolve,reject});return promise;
 });
 w.fetch=originalFetch as typeof fetch;
 class Xhr extends w.EventTarget {
  status=0;responseType='';response:unknown=null;responseText='';headers=new Map<string,string>();
  open=(_method:string,_url:string)=>{};
  send=(_body?:unknown)=>{};
  setRequestHeader(name:string,value:string){this.headers.set(name.toLowerCase(),value);}
  getResponseHeader(name:string){return name.toLowerCase()==='content-type'?'application/json':null;}
  complete(body:unknown,status=200){this.status=status;this.response=body;this.responseText=JSON.stringify(body);this.dispatchEvent(new w.Event('load'));this.dispatchEvent(new w.Event('loadend'));}
 }
 // Prototype methods are wrapped exactly like a real XHR implementation.
 Xhr.prototype.open=function(_method:string,_url:string){};Xhr.prototype.send=function(_body?:unknown){};
 const XhrConstructor=class extends Xhr {constructor(){super();delete (this as any).open;delete (this as any).send;}};
 Object.defineProperty(w,'XMLHttpRequest',{value:XhrConstructor,configurable:true});
 const uninstall=installPageObserver(w);const bridge=new PageBridge(w);const events:PageEvent[]=[];bridge.on(e=>events.push(e));
 cleanups.push(()=>{bridge.destroy();uninstall();dom.window.close();});
 const fetchPage=(url:string,headers?:Record<string,string>)=>w.fetch(url,{headers});
 const last=()=>requests.at(-1)!;
 const identity=async(user='user-a',workspace='workspace-a')=>{
  const request=fetchPage('/api/auth/session');last().resolve(json({user:{id:user},account:{id:workspace},accessToken:'NEVER-FORWARD-THIS'}));await request;
  await eventually(()=>expect(events.some(e=>e.type==='identity'&&e.confirmed&&e.userKey)).toBe(true));
 };
 return {w,bridge,events,messages,requests,originalFetch,fetchPage,last,identity,XhrConstructor,uninstall};
}
const conversations=(events:PageEvent[])=>events.filter((e):e is Extract<PageEvent,{type:'conversation'}>=>e.type==='conversation');

describe('MAIN response observation and immutable request identities',()=>{
 it('preserves the original fetch promise/body and keeps a pre-identity full snapshot unknown',async()=>{
  const f=fixture();const pagePromise=f.fetchPage('/backend-api/conversation/conv');const initial=f.last();expect(pagePromise).toBe(initial.promise);
  await f.identity();const response=json(raw('initial complete snapshot'));initial.resolve(response);expect(await pagePromise).toBe(response);
  await eventually(()=>expect(conversations(f.events)).toHaveLength(1));
  const captured=conversations(f.events)[0];expect(captured.context.confirmed).toBe(false);expect(captured.context.userKey).toBe('');expect(captured.conversation.completeness).toBe('complete');
  expect(response.bodyUsed).toBe(false);expect(await response.json()).toEqual(raw('initial complete snapshot'));
  expect(JSON.stringify(f.messages)).not.toContain('NEVER-FORWARD-THIS');
 });
 it('binds a full snapshot to verified identity without extra authentication requests',async()=>{
  const f=fixture();await f.identity();const promise=f.fetchPage('/backend-api/conversation/conv',{'chatgpt-account-id':'workspace-a'});f.last().resolve(json(raw()));await promise;
  await eventually(()=>expect(conversations(f.events)).toHaveLength(1));
  expect(conversations(f.events)[0].context).toEqual({epoch:0,userKey:await hash('user-a'),workspaceKey:await hash('workspace-a'),confirmed:true});
  expect(f.requests).toHaveLength(2);expect(f.requests.filter(r=>String(r.input).includes('/api/auth/session'))).toHaveLength(1);
 });
 it('invalidates old workspace responses synchronously before a slow new digest finishes',async()=>{
  let release!:(v:ArrayBuffer)=>void;const gate=new Promise<ArrayBuffer>(r=>release=r);
  const digest:typeof webcrypto.subtle.digest=((algorithm:any,data:any)=>new TextDecoder().decode(data)==='workspace-b'?gate:webcrypto.subtle.digest(algorithm,data)) as typeof webcrypto.subtle.digest;
  const f=fixture('/c/conv',digest);await f.identity();
  const oldPromise=f.fetchPage('/backend-api/conversation/conv',{'chatgpt-account-id':'workspace-a'});const old=f.last();
  const newPromise=f.fetchPage('/backend-api/conversation/conv',{'chatgpt-account-id':'workspace-b'});const latest=f.last();
  old.resolve(json(raw('OLD ACCOUNT DATA')));latest.resolve(json(raw('new workspace')));await Promise.all([oldPromise,newPromise]);
  await eventually(()=>expect(f.events.some(e=>e.type==='identity'&&e.pending&&e.epoch===1)).toBe(true));
  expect(conversations(f.events)).toHaveLength(0);release(await webcrypto.subtle.digest('SHA-256',new TextEncoder().encode('workspace-b')));
  await eventually(()=>expect(conversations(f.events)).toHaveLength(1));expect(conversations(f.events)[0].conversation.nodes.n.content).toBe('new workspace');expect(conversations(f.events)[0].context.workspaceKey).toBe(await hash('workspace-b'));
 });
 it('rejects A→B→A stale completions even though the final URL is identical',async()=>{
  const f=fixture();await f.identity();const promise=f.fetchPage('/backend-api/conversation/conv');const old=f.last();
  f.w.history.pushState({},'','/c/other');f.w.history.pushState({},'','/c/conv');old.resolve(json(raw('stale')));await promise;
  const fresh=f.fetchPage('/backend-api/conversation/conv');f.last().resolve(json(raw('fresh')));await fresh;
  await eventually(()=>expect(conversations(f.events)).toHaveLength(1));expect(conversations(f.events)[0].conversation.nodes.n.content).toBe('fresh');expect(conversations(f.events)[0].routeEpoch).toBe(2);
 });
 it('does not let an old auth response overwrite a later account or workspace',async()=>{
  const f=fixture();const first=f.fetchPage('/api/auth/session'),a=f.last();const second=f.fetchPage('/api/auth/session'),b=f.last();
  b.resolve(json({user:{id:'user-b'},account:{id:'workspace-b'}}));await second;
  await eventually(()=>expect(f.events.some(e=>e.type==='identity'&&e.confirmed)).toBe(true));
  a.resolve(json({user:{id:'user-a'},account:{id:'workspace-a'}}));await first;
  const current=f.fetchPage('/backend-api/conversation/conv');f.last().resolve(json(raw()));await current;
  await eventually(()=>expect(conversations(f.events)).toHaveLength(1));expect(conversations(f.events)[0].context.userKey).toBe(await hash('user-b'));expect(conversations(f.events)[0].context.workspaceKey).toBe(await hash('workspace-b'));
 });
 it('drops a late old-user response on an observed user change in the same workspace',async()=>{
  const f=fixture();await f.identity();const oldPromise=f.fetchPage('/backend-api/conversation/conv'),old=f.last();
  const auth=f.fetchPage('/api/auth/session');f.last().resolve(json({user:{id:'user-b'},account:{id:'workspace-a'}}));await auth;
  await eventually(()=>expect(f.events.some(e=>e.type==='identity'&&e.epoch===1&&!e.pending&&e.confirmed)).toBe(true));
  old.resolve(json(raw('user-a private')));await oldPromise;const fresh=f.fetchPage('/backend-api/conversation/conv');f.last().resolve(json(raw('user-b')));await fresh;
  await eventually(()=>expect(conversations(f.events)).toHaveLength(1));expect(conversations(f.events)[0].conversation.nodes.n.content).toBe('user-b');expect(conversations(f.events)[0].context.userKey).toBe(await hash('user-b'));
 });
 it('keeps a new-user/session workspace conflict unknown until a later page selector confirms it',async()=>{
  const f=fixture();await f.identity();
  const session=f.fetchPage('/api/auth/session'),auth=f.last();
  const during=f.fetchPage('/backend-api/conversation/conv',{'chatgpt-account-id':'workspace-b'}),ambiguous=f.last();
  auth.resolve(json({user:{id:'user-b'},account:{id:'workspace-a'}}));await session;
  await eventually(()=>expect(f.events.some(e=>e.type==='identity'&&e.epoch===2&&!e.pending&&e.workspaceKey==='unconfirmed'&&!e.confirmed)).toBe(true));
  ambiguous.resolve(json(raw('ambiguous prior workspace')));await during;
  const noSelector=f.fetchPage('/backend-api/conversation/conv');f.last().resolve(json(raw('memory only')));await noSelector;
  await eventually(()=>expect(conversations(f.events)).toHaveLength(1));expect(conversations(f.events)[0].context.confirmed).toBe(false);expect(conversations(f.events)[0].context.workspaceKey).toBe('unconfirmed');
  const proven=f.fetchPage('/backend-api/conversation/conv',{'chatgpt-account-id':'workspace-b'});f.last().resolve(json(raw('new user and proven workspace')));await proven;
  await eventually(()=>expect(conversations(f.events)).toHaveLength(2));const result=conversations(f.events)[1];expect(result.context.confirmed).toBe(true);expect(result.context.userKey).toBe(await hash('user-b'));expect(result.context.workspaceKey).toBe(await hash('workspace-b'));expect(result.conversation.nodes.n.content).toBe('new user and proven workspace');
 });
 it('keeps requests begun during an auth check unknown even after that check succeeds',async()=>{
  const f=fixture();await f.identity();const session=f.fetchPage('/api/auth/session'),auth=f.last();
  const data=f.fetchPage('/backend-api/conversation/conv'),snapshot=f.last();auth.resolve(json({user:{id:'user-a'},account:{id:'workspace-a'}}));await session;
  snapshot.resolve(json(raw()));await data;await eventually(()=>expect(conversations(f.events)).toHaveLength(1));expect(conversations(f.events)[0].context.confirmed).toBe(false);
 });
 it('does not treat an absent workspace as a personal account',async()=>{
  const f=fixture();const auth=f.fetchPage('/api/auth/session');f.last().resolve(json({user:{id:'user-a'}}));await auth;
  const data=f.fetchPage('/backend-api/conversation/conv');f.last().resolve(json(raw()));await data;
  await eventually(()=>expect(conversations(f.events)).toHaveLength(1));expect(conversations(f.events)[0].context.confirmed).toBe(false);expect(conversations(f.events)[0].context.workspaceKey).toBe('unconfirmed');
 });
 it('captures XHR workspace selection at send and preserves its normal completion',async()=>{
  const f=fixture();await f.identity();const xhr=new f.XhrConstructor();xhr.open('GET','/backend-api/conversation/conv');xhr.setRequestHeader('chatgpt-account-id','workspace-b');xhr.send();
  const listener=vi.fn();xhr.addEventListener('load',listener);xhr.complete(raw('xhr'));
  await eventually(()=>expect(conversations(f.events)).toHaveLength(1));expect(listener).toHaveBeenCalledOnce();expect(conversations(f.events)[0].context.workspaceKey).toBe(await hash('workspace-b'));
 });
 it('drops requests across capture-off/on and never replays them on hello',async()=>{
  const f=fixture();await f.identity();const data=f.fetchPage('/backend-api/conversation/conv'),old=f.last();
  f.bridge.post({type:'configure',capture:false,experimental:false});await Promise.resolve();f.bridge.post({type:'configure',capture:true,experimental:false});await Promise.resolve();
  old.resolve(json(raw('must not replay')));await data;f.bridge.hello();await new Promise(r=>setTimeout(r,15));expect(conversations(f.events)).toHaveLength(0);
 });
 it('allows exactly one proven new-chat route adoption but rejects another conversation ID',async()=>{
  const f=fixture('/');const data=f.fetchPage('/backend-api/conversation'),request=f.last();f.w.history.pushState({},'','/c/new-chat');request.resolve(json(raw('new','new-chat')));await data;
  await eventually(()=>expect(conversations(f.events)).toHaveLength(1));expect(conversations(f.events)[0].route).toBe('https://chatgpt.com/c/new-chat');
 });
 it('an oversized response is ignored without consuming the page body',async()=>{
  const f=fixture();const data=f.fetchPage('/backend-api/conversation/conv');const response=new Response('{}',{headers:{'content-type':'application/json','content-length':String(33*1024*1024)}});f.last().resolve(response);await data;
  await eventually(()=>expect(f.events.some(e=>e.type==='status'&&e.code==='response-too-large')).toBe(true));expect(response.bodyUsed).toBe(false);expect(conversations(f.events)).toHaveLength(0);
 });
});

describe('command cancellation and bridge trust boundary',()=>{
 it('resync is current-route only and captures the route before awaiting the response',async()=>{
  const f=fixture();await f.identity();const request=f.bridge.request({type:'resync',conversationId:'conv'});
  // v1.0.6 already confirms the currently authorized session before its
  // fixed same-origin conversation GET. Model both requests explicitly.
  await eventually(()=>expect(f.requests).toHaveLength(2));const session=f.last();
  expect(String(session.input)).toBe('https://chatgpt.com/api/auth/session');expect(session.init).toMatchObject({credentials:'same-origin',redirect:'error'});
  session.resolve(json({user:{id:'user-a'},account:{id:'workspace-a'},accessToken:'RESYNC-MAIN-ONLY-TOKEN'}));
  await eventually(()=>expect(f.requests).toHaveLength(3));const resync=f.last();
  expect(String(resync.input)).toBe('https://chatgpt.com/backend-api/conversation/conv');
  expect(resync.init).toMatchObject({credentials:'same-origin',redirect:'error',headers:{Accept:'application/json','chatgpt-account-id':'workspace-a',Authorization:'Bearer RESYNC-MAIN-ONLY-TOKEN'}});
  expect(resync.init?.signal).toBe(session.init?.signal);expect(JSON.stringify(f.messages)).not.toContain('RESYNC-MAIN-ONLY-TOKEN');
  f.w.history.pushState({},'','/c/other');expect(resync.init?.signal?.aborted).toBe(true);resync.resolve(json(raw('stale resync')));expect(await request).toBe(false);expect(conversations(f.events)).toHaveLength(0);
  expect(f.requests).toHaveLength(3);expect(JSON.stringify(f.messages)).not.toContain('RESYNC-MAIN-ONLY-TOKEN');
 });
 it('resync refuses another conversation and a route change during session confirmation',async()=>{
  const f=fixture();await f.identity();expect(await f.bridge.request({type:'resync',conversationId:'other'})).toBe(false);expect(f.requests).toHaveLength(1);
  const request=f.bridge.request({type:'resync',conversationId:'conv'});await eventually(()=>expect(f.requests).toHaveLength(2));const session=f.last();
  expect(String(session.input)).toBe('https://chatgpt.com/api/auth/session');f.w.history.pushState({},'','/c/other');expect(session.init?.signal?.aborted).toBe(true);
  session.resolve(json({user:{id:'user-a'},account:{id:'workspace-a'},accessToken:'RESYNC-MAIN-ONLY-TOKEN'}));expect(await request).toBe(false);
  expect(f.requests).toHaveLength(2);expect(conversations(f.events)).toHaveLength(0);expect(JSON.stringify(f.messages)).not.toContain('RESYNC-MAIN-ONLY-TOKEN');
 });
 it('an external abort cancels native MAIN work and late result cannot revive it',async()=>{
  const f=fixture();f.bridge.post({type:'configure',capture:true,experimental:true});await Promise.resolve();let signal:AbortSignal|undefined;
  native.invoke.mockImplementation((_n:any,_c:any,s:any)=>{signal=s;return new Promise<boolean>(r=>s.addEventListener('abort',()=>r(false),{once:true}));});
  const controller=new AbortController();const promise=f.bridge.request({type:'navigate',conversationId:'conv',node:{id:'n',messageId:'message-n'}},controller.signal);
  await eventually(()=>expect(native.invoke).toHaveBeenCalledOnce());controller.abort();expect(await promise).toBe(false);await eventually(()=>expect(signal?.aborted).toBe(true));
 });
 it('bridge timeout and destroy both send cancel, remove listeners, and resolve once',async()=>{
  const dom=new JSDOM('',{url:'https://chatgpt.com/c/conv'});const w=dom.window as unknown as Window;const messages:any[]=[];w.postMessage=((d:unknown)=>{messages.push(d);}) as typeof w.postMessage;
  const bridge=new PageBridge(w,{requestTimeoutMs:15});const spy=vi.fn();bridge.on(spy);
  const timed=bridge.request({type:'resync',conversationId:'conv'});expect(await timed).toBe(false);expect(messages.at(-1).payload.type).toBe('cancel');
  const destroyed=bridge.request({type:'resync',conversationId:'conv'});bridge.destroy();expect(await destroyed).toBe(false);expect(messages.at(-1).payload.type).toBe('cancel');
  const command=messages.find(x=>x.payload.type==='resync');w.dispatchEvent(new dom.window.MessageEvent('message',{source:w,origin:w.location.origin,data:{channel:BRIDGE,direction:'page',token:command.token,payload:{type:'result',requestId:command.payload.requestId,ok:true}}}));
  expect(spy).not.toHaveBeenCalled();expect(await bridge.request({type:'resync',conversationId:'conv'})).toBe(false);dom.window.close();
 });
 it('rejects malformed page payloads and cannot execute arbitrary URLs or node objects',async()=>{
  const f=fixture();await eventually(()=>expect(f.events.some(e=>e.type==='ready')).toBe(true));const hello=f.messages.find(m=>m.payload.type==='hello');const before=f.events.length;
  f.w.postMessage({channel:BRIDGE,direction:'page',token:hello.token,payload:{type:'identity',userKey:'raw-user',workspaceKey:'raw-workspace',observedAt:1}},f.w.location.origin);
  f.w.postMessage({channel:BRIDGE,direction:'client',token:hello.token,payload:{type:'resync',requestId:'bad',conversationId:'https://evil.example/'}},f.w.location.origin);
  await Promise.resolve();expect(f.events).toHaveLength(before);expect(f.requests).toHaveLength(0);
  expect(isPageEvent({type:'conversation',conversation:{nodes:{}},route:f.w.location.href,routeEpoch:0,startedAt:1,context:{epoch:0,userKey:'',workspaceKey:'unconfirmed',confirmed:true}})).toBe(false);
 });
});

describe('runtime memory-only first snapshot and account promotion',()=>{
 beforeEach(()=>{history.replaceState({},'','/c/conv');});
 function runtime(){
  const store={loadConversation:vi.fn(async()=>null),saveDelta:vi.fn(async()=>({})),close:vi.fn()} as unknown as StorePort;
  const r=new NavigatorRuntime('userscript',store) as any;r.render=vi.fn();r.dom={reset:vi.fn(),setEnabled:vi.fn(),scan:vi.fn(),destroy:vi.fn()};
  cleanups.push(()=>{if(r.saveTimer)clearTimeout(r.saveTimer);});return {r,store};
 }
 const context=(user='a',workspace='b',epoch=0):CaptureContext=>({epoch,userKey:user.repeat(64),workspaceKey:workspace.repeat(64),confirmed:true});
 const identity=(ctx:CaptureContext,revision=1,pending=false):Extract<PageEvent,{type:'identity'}>=>({type:'identity',...ctx,revision,pending,observedAt:100});
 const event=(ctx:CaptureContext,text:string,nodeId='n'):Extract<PageEvent,{type:'conversation'}>=>({type:'conversation',conversation:parseConversation(raw(text,'conv',nodeId),{scope:'pending',source:'network',requestStartedAt:100,observedAt:101})!,route:location.href,routeEpoch:0,startedAt:100,context:ctx});
 it('holds an early full snapshot through auth pending, then shows it without persistence',async()=>{
  const {r,store}=runtime();const ctx=context();await r.pageEvent(identity({...ctx,confirmed:false},1,true));
  await r.pageEvent(event({epoch:0,userKey:'',workspaceKey:'unconfirmed',confirmed:false},'complete first page'));
  expect(r.current).toBeNull();await r.pageEvent(identity(ctx,1,false));
  expect(r.current.nodes.n.content).toBe('complete first page');expect(r.current.completeness).toBe('complete');expect(r.scope.startsWith('ephemeral:')).toBe(true);expect(store.saveDelta).not.toHaveBeenCalled();
 });
 it('promotes only a newly bound snapshot and retains old unknown rows in separate memory',async()=>{
  const {r,store}=runtime();const ctx=context();await r.pageEvent(identity(ctx));
  await r.pageEvent(event({epoch:0,userKey:'',workspaceKey:'unconfirmed',confirmed:false},'unknown','unknown'));
  await r.pageEvent(event(ctx,'verified account','bound'));await r.flush();
  expect(r.scope).toBe('account:'+ctx.userKey+':'+ctx.workspaceKey);expect(r.current.nodes.bound.content).toBe('verified account');expect(r.current.nodes.unknown).toBeUndefined();
  expect(r.unattributed.size).toBe(1);expect([...r.unattributed.values()][0].nodes.unknown.content).toBe('unknown');expect(store.saveDelta).toHaveBeenCalledOnce();
 });
 it('switches immediately to an isolated temporary scope and rejects old-account completions',async()=>{
  const {r}=runtime();const a=context();await r.pageEvent(identity(a));await r.pageEvent(event(a,'account A'));
  const b=context('c','d',1);await r.pageEvent(identity({...b,confirmed:false},2,true));expect(r.scope.startsWith('ephemeral:')).toBe(true);expect(r.current).toBeNull();
  await r.pageEvent(event(a,'LATE ACCOUNT A'));await r.pageEvent(identity(b,2,false));await r.pageEvent(event(b,'account B'));
  expect(r.current.nodes.n.content).toBe('account B');expect(r.scope).toContain(b.userKey);expect(r.scope).not.toContain(a.userKey);
 });
 it('cancels DOM navigation on same-tick A→B→A even when only the final route matches',async()=>{
  const {r}=runtime();const ctx=context();await r.pageEvent(identity(ctx));await r.pageEvent(event(ctx,'account A'));
  const version=r.routeVersion,cancel=vi.fn();r.nav={cancel};const currentUrl=location.href;
  history.pushState({},'','/c/other');const otherUrl=location.href;history.pushState({},'',currentUrl);
  await r.pageEvent({type:'route',url:otherUrl,epoch:1});await r.pageEvent({type:'route',url:currentUrl,epoch:2});
  expect(cancel).toHaveBeenCalledWith('网页会话已切换');expect(r.routeVersion).toBe(version+1);expect(r.pageRouteEpoch).toBe(2);
 });
 it('explicit local-profile fallback may archive unknown data but never changes old account namespaces',async()=>{
  const {r}=runtime();r.settings.scopeLabel='用户明确选择的本地资料区';r.scope='manual:'+contentHash(r.settings.scopeLabel);
  await r.pageEvent(event({epoch:0,userKey:'',workspaceKey:'unconfirmed',confirmed:false},'explicit profile'));expect(r.current.scope).toBe(r.scope);expect(r.pending.size).toBe(1);
 });
});
