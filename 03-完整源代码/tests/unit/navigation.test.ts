// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Conversation, MessageNode, NavigationAdapter } from '../../packages/core/types';
import { NavigationEngine, matchesNode } from '../../packages/navigation';
import { createNavigationAdapter, getMessageIdentity, navigationCapabilities } from '../../packages/adapters/navigation';
import { findNativeNavigation, getCommittedFiber, invokeNativeNavigation, cancelNativeNavigation } from '../../packages/adapters/native-navigation';

function node(id:string,role:MessageNode['role']='user',parentId:string|null=null):MessageNode{return {
  id,messageId:`m-${id}`,parentId,children:[],role,content:'继续',contentType:'text',createdAt:1,updatedAt:1,
  revision:1,contentHash:id,source:'network',confidence:'authoritative',status:'complete',attachments:[]
};}
function conversation(count=10):Conversation{const nodes:Record<string,MessageNode>={};const activePath:string[]=[];
  for(let i=0;i<count;i++){const id=`n-${i}`;nodes[id]=node(id,i%2===0?'user':'assistant',i?`n-${i-1}`:null);if(i)nodes[`n-${i-1}`].children.push(id);activePath.push(id);}
  return {id:'conv',scope:'account',title:'Fixture',nodes,activePath,currentNodeId:activePath.at(-1)!,updatedAt:1,lastRequestAt:1,completeness:'complete',source:'network'};
}
const rect=(top=70,height=80,width=600)=>({top,bottom:top+height,left:0,right:width,height,width,x:0,y:top,toJSON(){return {};}});
function fixture(count=100){
  document.body.innerHTML='<main><div id="scroller"></div></main>';
  const scroller=document.getElementById('scroller')!;
  Object.defineProperties(scroller,{clientHeight:{value:700,configurable:true},scrollHeight:{value:count*200+700,configurable:true}});
  scroller.getBoundingClientRect=()=>rect(0,700);
  let context='conv|account|leaf';let mounts:ReturnType<NavigationAdapter['mounted']>=[];
  const tops=new Map<HTMLElement,number>();scroller.scrollTo=vi.fn((first?:ScrollToOptions|number,second?:number)=>{const top=typeof first==='number'?(second||0):(first?.top||0);const delta=top-scroller.scrollTop;scroller.scrollTop=top;for(const [e,t] of tops)tops.set(e,t-delta);});
  const add=(id:string,top=70,role='user')=>{const element=document.createElement('div');element.setAttribute('data-message-author-role',role);
    element.setAttribute('data-message-id',`m-${id}`);element.textContent='继续';tops.set(element,top);element.getBoundingClientRect=()=>rect(tops.get(element)||0);
    element.scrollIntoView=vi.fn(()=>{top=70;});scroller.append(element);
    mounts.push({messageId:`m-${id}`,element});return element;};
  const adapter:NavigationAdapter={contextKey:()=>context,mounted:()=>mounts,scrollContainer:()=>scroller,
    nativeToc:vi.fn(async()=>false),nativeApi:vi.fn(async()=>false),placeholder:()=>null,experimental:false};
  const engine=new NavigationEngine(adapter,{timeoutMs:1500,nativeTimeoutMs:500,stableMs:20,verificationMs:100,settleMs:10,maxSteps:14});
  return {engine,adapter,scroller,add,context:(v:string)=>{context=v;},clear:()=>{mounts=[];scroller.replaceChildren();}};
}
const engines:NavigationEngine[]=[];
function make(count=100){const f=fixture(count);engines.push(f.engine);return f;}
afterEach(()=>{for(const engine of engines)engine.destroy();engines.length=0;cancelNativeNavigation();vi.restoreAllMocks();document.body.replaceChildren();});

describe('verified navigation and races',()=>{
  it('duplicate text cannot confuse stable identities',async()=>{const f=make();const conv=conversation(100);
    const wrong=f.add('n-2');const right=f.add('n-50',-900);
    const result=await f.engine.navigate(conv,'n-50');
    expect(result.status).toBe('verified');expect(f.scroller.scrollTo).toHaveBeenCalledOnce();expect(right.scrollIntoView).not.toHaveBeenCalled();expect(wrong.scrollIntoView).not.toHaveBeenCalled();});
  it('rejects role disagreement even when a wrapper id matches',()=>{const conv=conversation();const e=document.createElement('div');e.setAttribute('data-message-author-role','assistant');
    expect(matchesNode({messageId:'m-n-0',element:e},conv.nodes['n-0'],conv)).toBe(false);});
  it('rejects ambiguous turn identity across same-role versions',()=>{const conv=conversation();const target=conv.nodes['n-0'];target.turnId='turn';conv.nodes['n-2'].turnId='turn';
    const e=document.createElement('div');e.setAttribute('data-message-author-role','user');expect(matchesNode({turnId:'turn',element:e},target,conv)).toBe(false);});
  it('does not report native dispatch with no target as successful',async()=>{const f=make();f.adapter.experimental=true;f.adapter.nativeApi=vi.fn(async()=>true);
    const result=await f.engine.navigate(conversation(),'n-0');expect(result.status).toBe('cached');});
  it('does not report transient visibility followed by virtualization drift as success',async()=>{const f=make();f.adapter.experimental=true;
    const e=f.add('n-0',-900);let reads=0;e.getBoundingClientRect=()=>rect(reads++===0?70:-900);e.scrollIntoView=vi.fn();
    f.adapter.nativeApi=vi.fn(async()=>true);expect((await f.engine.navigate(conversation(),'n-0')).status).toBe('cached');});
  it('refuses cached off-branch jump without moving the live page',async()=>{const f=make();const conv=conversation();conv.nodes.old=node('old');
    expect((await f.engine.navigate(conv,'old')).status).toBe('cached');expect(f.adapter.nativeToc).not.toHaveBeenCalled();});
  it('new click cancels a slow earlier request',async()=>{const f=make();const conv=conversation();f.adapter.experimental=true;f.adapter.nativeApi=()=>new Promise(()=>{});
    const first=f.engine.navigate(conv,'n-0');await new Promise(r=>setTimeout(r,5));f.add('n-4');const second=f.engine.navigate(conv,'n-4');
    expect((await first).status).toBe('cancelled');expect((await second).status).toBe('verified');});
  it('scope or route changes cancel pending work',async()=>{const f=make();f.adapter.experimental=true;f.adapter.nativeApi=()=>new Promise(()=>{});
    const request=f.engine.navigate(conversation(),'n-0');setTimeout(()=>f.context('other-account|other-conv'),5);
    expect((await request).status).toBe('cancelled');});
  it('manual wheel relinquishes scroll ownership',async()=>{const f=make();f.adapter.experimental=true;f.adapter.nativeApi=()=>new Promise(()=>{});const request=f.engine.navigate(conversation(),'n-0');
    window.dispatchEvent(new Event('wheel'));expect((await request).status).toBe('cancelled');});
  it('hidden zero-height DOM does not verify a hit',async()=>{const f=make();const e=f.add('n-0');e.getBoundingClientRect=()=>rect(70,0);
    f.adapter.experimental=true;f.adapter.nativeApi=vi.fn(async()=>true);expect((await f.engine.navigate(conversation(),'n-0')).status).toBe('cached');});
  it('never uses a speculative placeholder or coordinate probe',async()=>{const f=make();const holder=document.createElement('div');f.scroller.append(holder);f.adapter.placeholder=()=>holder;f.adapter.experimental=true;f.adapter.nativeApi=vi.fn(async()=>false);
    const result=await f.engine.navigate(conversation(),'n-4');expect(result.status).toBe('cached');expect(f.scroller.scrollTo).not.toHaveBeenCalled();expect(f.adapter.nativeApi).toHaveBeenCalledOnce();});
  it('uses one native key dispatch for a previously unmounted target',async()=>{const f=make();f.adapter.experimental=true;f.adapter.nativeApi=vi.fn(async()=>{f.add('n-4');return true;});
    const result=await f.engine.navigate(conversation(),'n-4');expect(result.status).toBe('verified');expect(f.scroller.scrollTo).not.toHaveBeenCalled();expect(f.adapter.nativeApi).toHaveBeenCalledOnce();});
  it('uses the last active message for boundary navigation, with no second scroll',async()=>{const f=make();const conv=conversation();const e=f.add('n-9',70,'assistant');
    const result=await f.engine.boundary(conv,'bottom');expect(result.status).toBe('verified');expect(e.scrollIntoView).not.toHaveBeenCalled();expect(f.scroller.scrollTo).not.toHaveBeenCalled();});

});

describe('DOM adapter',()=>{
  it('parses tokenized IDs exactly and does not conflate turn keys with message ids',()=>{
    // The identity-bearing semantic unit must have the same role as its bubble.
    // Since v1.0.4 an untyped paired wrapper is intentionally not a user-ID source.
    document.body.innerHTML='<main><section data-turn-key="turn"><div data-chatgpt-search-unit-key="unit:user" data-chatgpt-search-message-ids="[&quot;abc&quot;,&quot;abcdef&quot;]"><div class="bg-user-message text-user-message">继续</div></div></section></main>';
    const element=document.querySelector<HTMLElement>('.bg-user-message')!;
    expect(getMessageIdentity(element)).toEqual({messageIds:['abc','abcdef'],nodeId:undefined,turnId:'turn'});
    expect([...new Set(createNavigationAdapter().mounted().map(x=>x.messageId))]).toEqual(['abc','abcdef']);
  });
  it('does not treat blank virtual shells as mounted messages',()=>{
    document.body.innerHTML='<main><div data-turn-key="some-turn"></div></main>';
    expect(createNavigationAdapter().mounted()).toEqual([]);expect(navigationCapabilities().messagePlaceholders).toBe(true);
  });
  it('partial native prompt lists cannot create guessed ordinal bindings',async()=>{
    document.body.innerHTML='<main></main><button aria-label="Prompt 1" title="继续"></button>';
    const button=document.querySelector('button')!;const click=vi.spyOn(button,'click');
    expect(await createNavigationAdapter().nativeToc(conversation().nodes['n-0'],conversation(),new AbortController().signal)).toBe(false);
    expect(click).not.toHaveBeenCalled();
  });
});

function nativeFixture(){
  history.replaceState({},'', '/c/conv');document.body.innerHTML='<main><div data-thread-user-message-navigation-content></div></main>';
  const currentRoot:any={stateNode:{}};const oldRoot:any={stateNode:currentRoot.stateNode};currentRoot.stateNode.current=currentRoot;
  const owner:any={return:currentRoot};const oldOwner:any={return:oldRoot};owner.alternate=oldOwner;oldOwner.alternate=owner;currentRoot.child=owner;oldRoot.child=oldOwner;
  const scroll=vi.fn(async()=>{});const search=vi.fn(async(q:{query:string})=>{expect(q).toEqual({query:''});owner.memoizedProps.entries.push({turn:{messageIds:['m-n-4']}});});
  owner.memoizedProps={conversationId:'conv',ref:{current:{scrollToMessage:scroll}},entries:[{turn:{messageIds:['m-n-0']}}]};
  owner.child={memoizedProps:{conversationSource:{contextId:'chatgpt:conv',search}}};oldOwner.memoizedProps={...owner.memoizedProps,entries:[{turn:{messageIds:['m-n-4']}}]};
  const root:any=document.querySelector('[data-thread-user-message-navigation-content]');root.__reactFiber$fixture={return:oldOwner};
  return {owner,oldOwner,scroll,search};
}
describe('MAIN-world optional native adapter',()=>{
  it('resolves committed owner; never trusts alternate stale entries',async()=>{const f=nativeFixture();expect(getCommittedFiber(f.oldOwner)).toBe(f.owner);
    expect(await invokeNativeNavigation(node('n-4'),{id:'conv'})).toBe(true);expect(f.search).toHaveBeenCalledOnce();expect(f.scroll).toHaveBeenCalledWith('m-n-4');});
  it('issues one exact legacy message-ID dispatch when no keyed list/history source exists',async()=>{const f=nativeFixture();f.owner.child=null;
    // v1.0.4–1.0.6 permit the legacy message-ID ref to resolve an exact UUID.
    // This boolean means issued, not verified: NavigationEngine still verifies DOM identity.
    expect(await invokeNativeNavigation(node('n-4'),{id:'conv'})).toBe(true);expect(f.scroll).toHaveBeenCalledExactlyOnceWith('m-n-4');});
  it('fails closed for a keyed list with an absent target and no history source',async()=>{const f=nativeFixture();f.owner.child=null;delete f.owner.memoizedProps.ref;
    const keyed=vi.fn(async()=>{});f.owner.memoizedProps.turnListApi={getRowElement:()=>null,scrollToKey:keyed};
    expect(await invokeNativeNavigation(node('n-4'),{id:'conv'})).toBe(false);expect(keyed).not.toHaveBeenCalled();expect(f.scroll).not.toHaveBeenCalled();});
  it('rejects refs for a different conversation',()=>{const f=nativeFixture();f.owner.memoizedProps.conversationId='elsewhere';expect(findNativeNavigation('conv')).toBe(null);});
  it('route changes during history loading prevent scroll invocation',async()=>{const f=nativeFixture();f.owner.child.memoizedProps.conversationSource.search=async()=>{history.pushState({},'','/c/other');};
    expect(await invokeNativeNavigation(node('n-4'),{id:'conv'})).toBe(false);expect(f.scroll).not.toHaveBeenCalled();});
  it('aborted native search never invokes target navigation',async()=>{const f=nativeFixture();f.owner.child.memoizedProps.conversationSource.search=()=>new Promise(()=>{});
    const abort=new AbortController();const pending=invokeNativeNavigation(node('n-4'),{id:'conv'},abort.signal);setTimeout(()=>abort.abort(),5);
    expect(await pending).toBe(false);expect(f.scroll).not.toHaveBeenCalled();});
});
