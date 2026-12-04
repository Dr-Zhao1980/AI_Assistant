"""Actual distributed JS modules in Chromium, synthetic keyed virtualizer.
No login, no private site state, no extension-install claims. A page-owned API
is mocked to expose the observed shapes; spy on every navigation position write.
"""
from pathlib import Path
import json, time, sys
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'evidence/final-106/regression-direct';OUT.mkdir(parents=True,exist_ok=True)
content=(ROOT/'dist/edge-extension/content.js').read_text(); pagejs=(ROOT/'dist/edge-extension/page.js').read_text()
core=content[content.index('const __ccn102_types='):content.index('const __ccn106_ui=')]
native=pagejs[pagejs.index('const __ccn103_native='):pagejs.index('const __ccn102_page=')]
setup='''()=>{'''+core+native+'''
window.ccn={core:__ccn102_core,nav:__ccn102_nav,adapter:__ccn102_adapter,native:__ccn103_native};
window.route={href:'https://chatgpt.com/c/fixture'};window.doc={defaultView:{location:route},querySelectorAll:document.querySelectorAll.bind(document)};
window.writes=[];window.calls=[];window.flashes=[];window.scroller=document.querySelector('#scroller');
const original=scroller.scrollTo.bind(scroller);scroller.scrollTo=(opts)=>{writes.push(opts);original(opts)};
const oldAnimate=Element.prototype.animate;Element.prototype.animate=function(...args){flashes.push(this.getAttribute('data-chatgpt-search-message-ids'));return oldAnimate.apply(this,args)};
window.mount=(i)=>{scroller.replaceChildren();const row=document.createElement('div');row.dataset.turnKey='key-'+i;row.style.cssText='height:250px;padding:25px';row.innerHTML='<div data-chatgpt-search-unit-key="unit:'+((i%2)?'assistant':'user')+'" data-chatgpt-search-message-ids="m-'+i+'">'+((i%2)?'AI':'continue')+'</div>';scroller.append(row);row.__reactFiber$fixture={return:window.owner};return row};
window.build=(n)=>{const mapping={};for(let i=0;i<n;i++)mapping['n-'+i]={id:'n-'+i,parent:i?'n-'+(i-1):null,children:i<n-1?['n-'+(i+1)]:[],message:{id:'m-'+i,author:{role:i%2?'assistant':'user'},content:{parts:[i%2?'AI':'continue']},status:'finished_successfully'}};return ccn.core.parseConversation({id:'fixture',current_node:'n-'+(n-1),mapping},{scope:'scope',source:'network'});};
window.install=(n=10000,kind='keyed')=>{window.conv=build(n);window.rootFiber={stateNode:{}};rootFiber.stateNode.current=rootFiber;window.owner={return:rootFiber};rootFiber.child=owner;
 const entries=Array.from({length:n},(_,i)=>({turnKey:'key-'+i,turn:{messageIds:['m-'+i]}}));
 const api={getRowElement(key){return scroller.querySelector('[data-turn-key="'+key+'"]')},async scrollToKey(key,resolve,opts){calls.push({key,align:opts.align,behavior:opts.behavior,signal:!!opts.signal});if(opts.signal.aborted)return;const i=Number(key.split('-')[1]);const row=mount(i);calls.at(-1).resolved=resolve(row).getAttribute('data-chatgpt-search-message-ids');}};
 owner.memoizedProps={conversationId:'fixture',entries,...(kind==='keyed'?{turnListApi:api}:kind==='legacy'?{ref:{current:{async scrollToMessage(id){calls.push({id});mount(Number(id.split('-')[1]))}}}}:{})};
 scroller.__reactFiber$fixture={return:owner};mount(n-1);
 window.engine=new ccn.nav.NavigationEngine(ccn.adapter.createNavigationAdapter({experimental:true,contextKey:()=>route.href,requestNative:(node,c,signal)=>ccn.native.invokeNativeNavigation(node,c,signal,doc)}),{timeoutMs:4000,nativeTimeoutMs:2500,stableMs:45,verificationMs:350,settleMs:30});
};
}'''
html='<style>body{margin:0}#scroller{height:550px;width:900px;overflow:auto}#scroller>div{box-sizing:border-box}</style><main><div id="scroller" role="region" data-app-action-timeline-scroll data-thread-user-message-navigation-content></div></main>'
report={'browser':'','scope':'actual bundled engine and MAIN adapter; synthetic committed React fibers and keyed virtualizer; no real login','checks':[],'page_errors':[]}
def test(b,name,fn):
 p=b.new_page(viewport={'width':1280,'height':800});p.on('pageerror',lambda e:report['page_errors'].append(str(e)));t=time.time()
 try:
  p.set_content(html);p.evaluate(setup);fn(p);report['checks'].append({'name':name,'status':'passed','seconds':round(time.time()-t,3)});print('PASS',name,flush=True)
 except Exception as e:report['checks'].append({'name':name,'status':'failed','error':str(e)});print('FAIL',name,str(e),flush=True)
 finally:p.close()
def go(p,i):return p.evaluate('(i)=>engine.navigate(conv,"n-"+i)',i)
def check_jump(p,i):
 res=go(p,i);assert res['status']=='verified' and res['attempts']<=1,res
 assert p.evaluate('flashes.at(-1)')=='m-'+str(i),p.evaluate('flashes')
 return res
def huge(p):
 p.evaluate('install(10000)');assert p.evaluate('ccn.adapter.getMessageElements().length')==1
 for i in [0,5000,9998,5,7777]:check_jump(p,i)
 calls=p.evaluate('calls');assert [c['key'] for c in calls]==['key-0','key-5000','key-9998','key-5','key-7777'],calls
 assert all(c['resolved']=='m-'+c['key'].split('-')[1] and c['behavior']=='instant' and c['signal'] for c in calls),calls
 assert p.evaluate('writes.length')==0,p.evaluate('writes')
 p.screenshot(path=str(OUT/'keyed-10000.png'))
def missing(p):
 p.evaluate('install(10000);owner.memoizedProps.entries=owner.memoizedProps.entries.filter(e=>e.turnKey!=="key-12")');r=go(p,12);assert r['status']=='cached',r;assert p.evaluate('calls.length===0 && writes.length===0 && flashes.length===0')
def wrong(p):
 p.evaluate('install(100);owner.memoizedProps.turnListApi.scrollToKey=async(key)=>{calls.push({key});mount(8)};void 0');r=go(p,20);assert r['status']=='cached',r;assert p.evaluate('calls.length===1&&writes.length===0&&flashes.length===0')
def history(p):
 p.evaluate('''install(100);const saved=owner.memoizedProps.entries;owner.memoizedProps.entries=saved.slice(-10);owner.child={memoizedProps:{conversationSource:{contextId:'chatgpt:fixture',async search(q,o){calls.push({search:q.query});owner.memoizedProps.entries=saved}}}}''');check_jump(p,4);assert p.evaluate('calls.map(c=>c.search??c.key)')==['','key-4'];assert p.evaluate('writes.length')==0

def hidden(p):
 p.evaluate('''install(100);const clone=document.createElement('div');clone.setAttribute('data-app-action-timeline-scroll','');clone.setAttribute('role','presentation');clone.innerHTML='<div data-chatgpt-search-unit-key="unit:user" data-chatgpt-search-message-ids="m-20">continue</div>';document.querySelector('main').prepend(clone);const other={return:rootFiber,memoizedProps:{conversationId:'fixture',entries:owner.memoizedProps.entries,turnListApi:{getRowElement(){return null},scrollToKey(){calls.push({hidden:true})}}}};owner.sibling=other;clone.__reactFiber$fixture={return:other};''');check_jump(p,20);assert p.evaluate('calls.length===1&&calls[0].key==="key-20"')
def legacy(p):
 p.evaluate("install(100,'legacy')");check_jump(p,12);assert p.evaluate('calls')==[{'id':'m-12'}];assert p.evaluate('writes.length')==0

def ambiguous(p):
 p.evaluate('install(100);owner.memoizedProps.entries.push({turnKey:"other",turn:{messageIds:["m-12"]}})');r=go(p,12);assert r['status']=='cached';assert p.evaluate('calls.length===0&&writes.length===0')
def rapid(p):
 p.evaluate('''install(100);const api=owner.memoizedProps.turnListApi;const original=api.scrollToKey;api.scrollToKey=async(key,resolve,opts)=>{if(key==='key-12'){calls.push({key});await new Promise(r=>setTimeout(r,180));if(!opts.signal.aborted)mount(12);return;}return original.call(api,key,resolve,opts)};void 0''');results=p.evaluate('''async()=>{const a=engine.navigate(conv,'n-12');await new Promise(r=>setTimeout(r,30));const b=engine.navigate(conv,'n-20');const r=await Promise.all([a,b]);await new Promise(r=>setTimeout(r,220));return r}''');assert [r['status'] for r in results]==['cancelled','verified'],results;assert p.evaluate('flashes')==['m-20'];assert p.evaluate('scroller.textContent')=='continue';assert p.evaluate('scroller.querySelector("[data-turn-key]").dataset.turnKey')=='key-20'
def mounted(p):
 p.evaluate('''install(100);scroller.replaceChildren();for(let i=0;i<100;i++){const row=document.createElement('div');row.style.height='200px';row.innerHTML='<div data-chatgpt-search-unit-key="unit:'+(i%2?'assistant':'user')+'" data-chatgpt-search-message-ids="m-'+i+'">continue</div>';scroller.append(row)}''');check_jump(p,88);assert p.evaluate('calls.length===0&&writes.length===1&&writes[0].behavior==="instant"'),p.evaluate('writes');check_jump(p,88);assert p.evaluate('writes.length===1')
def shell(p):
 p.evaluate('''install(100,'none');scroller.replaceChildren();const pad=document.createElement('div');pad.style.height='1600px';scroller.append(pad);const row=document.createElement('div');row.style.height='500px';row.dataset.turnKey='m-12';scroller.append(row);const end=document.createElement('div');end.style.height='1000px';scroller.append(end);scroller.addEventListener('scroll',()=>{if(scroller.scrollTop>1000&&!row.firstChild)row.innerHTML='<div data-chatgpt-search-unit-key="unit:user" data-chatgpt-search-message-ids="m-12">continue</div>'});''');check_jump(p,12);assert p.evaluate('writes.length===1&&calls.length===0&&writes[0].behavior==="instant"'),p.evaluate('writes')
def wrongroute(p):
 p.evaluate('install(100);owner.memoizedProps.conversationId="other"');r=go(p,12);assert r['status']=='cached';assert p.evaluate('calls.length===0&&writes.length===0')
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/usr/lib/chromium/chromium',headless=True,args=['--no-sandbox']);report['browser']=b.version
 for name,fn in [('10000 virtual messages, exact native keys, five far jumps, no engine writes',huge),('missing native key: zero movement',missing),('wrong native mount: no retry or false success',wrong),('native history index hydration, one key dispatch',history),('hidden presentation timeline ignored',hidden),('legacy native message ID, one dispatch',legacy),('duplicate native identity rejected',ambiguous),('superseded native request cancelled',rapid),('mounted message: one instant write and no reposition when visible',mounted),('measured exact native shell: one write',shell),('other-conversation owner rejected',wrongroute)]:test(b,name,fn)
 b.close()
(OUT/'results.json').write_text(json.dumps(report,ensure_ascii=False,indent=2));print(json.dumps(report,ensure_ascii=False,indent=2));sys.exit(0 if all(x['status']=='passed' for x in report['checks']) and not report['page_errors'] else 1)
