from pathlib import Path
import json,re,sys,time
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[2]
base=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else None
import os
chromium=os.environ.get('CCN_CHROMIUM_PATH','/usr/bin/chromium')
out=root/'evidence/v112/navigation';out.mkdir(parents=True,exist_ok=True)
# Test-only instrumentation: expose existing compiled functions/classes from the IIFE;
# neither the code path nor the delivery files are edited by the harness.
def instruments(edge,user=False):
 s=edge.read_text(); name='user' if user else 'edge'
 if user:
  stop=re.search(r'try\{let \w+=typeof unsafeWindow<"u"&&unsafeWindow\?unsafeWindow:window;',s).start()
  s=s[:stop]+'window.ccnTest={UI:Hs,Nav:ro,adapter:Oh,invoke:ih,warm:_warm_};})();' # warm replaced below
  # infer warm function name from its diagnostic and preceding declaration
  before=s[:s.find('native-history-source-missing')]; warm=re.findall(r'function ([\w$]+)\([^)]*\)\{',before)[-1]
  # nested arrow functions are not declarations; test call native history below
  return s.replace('warm:_warm_','warm:'+warm)
 stop=s.index('bv("extension");})();');return s[:stop]+'window.ccnTest={UI:is,Nav:ua,adapter:xu};})();'
def page_instrument(p):
 s=p.read_text();stop=s.rfind('ot();nt();Ht();})();');assert stop>0
 before=s[:s.find('native-history-source-missing')]; warm=re.findall(r'function ([\w$]+)\([^)]*\)\{',before)[-1]
 return s[:stop]+'window.ccnNative={invoke:Ut,warm:'+warm+'};})();'
edge=instruments(root/'dist/edge-extension/content.js'); pagecode=page_instrument(root/'dist/edge-extension/page.js')
user=instruments(root/'dist/userscript/ChatGPT-Conversation-Navigator.user.js',True)
# baseline names are same because only function/class body replacements were done
oldpage=page_instrument(base/'01-Edge浏览器扩展/page.js') if base else None
html='''<!DOCTYPE html><html class="dark"><head><style>html{color-scheme:dark}body{margin:0;background:#121414;color:#f0f3f1;font:16px system-ui}header{height:50px;padding:15px;box-sizing:border-box;background:#1a201e}main{width:75%;margin:auto}#scroller{height:550px;width:900px;max-width:100%;overflow:auto}#scroller>div{box-sizing:border-box}</style></head><body><header>CCN regression fixture (synthetic)</header><main><div id="scroller" role="region" data-app-action-timeline-scroll data-thread-user-message-navigation-content></div></main></body></html>'''
setup=r'''()=>{window.calls=[];window.writes=[];window.flashes=[];window.route={href:'https://chatgpt.com/c/fixture'};window.doc={defaultView:{location:route},querySelectorAll:document.querySelectorAll.bind(document)};
window.scroller=document.querySelector('#scroller');let original=scroller.scrollTo.bind(scroller);scroller.scrollTo=(o)=>{writes.push(o);original(o)};
let old=Element.prototype.animate;Element.prototype.animate=function(...args){flashes.push(this.getAttribute('data-chatgpt-search-message-ids')||this.getAttribute('data-message-id')||this.getAttribute('data-user-message-bubble'));return old.apply(this,args)};
window.uuid=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
window.convOf=n=>{const nodes={},activePath=[];for(let i=0;i<n;i++){const id=uuid(i);activePath.push(id);nodes[id]={id,messageId:id,parentId:i?uuid(i-1):null,children:i<n-1?[uuid(i+1)]:[],role:i%2?'assistant':'user',content:i%2?'AI reply with mathematical notation.':'Repeated prompt '+(i%3),contentType:'text',source:'network',status:'complete',confidence:'authoritative',createdAt:i,updatedAt:i,revision:1,contentHash:'hash-'+i,attachments:[]};}return {id:'fixture',scope:'synthetic',title:'Synthetic conversation',nodes,activePath,currentNodeId:activePath.at(-1),completeness:'complete',source:'network',updatedAt:n,lastRequestAt:n};};
window.mount=i=>{scroller.replaceChildren();const row=document.createElement('div');row.dataset.turnKey=uuid(i);row.style.cssText='height:250px;padding:72px 25px 25px';let m=document.createElement('div');m.setAttribute('data-chatgpt-search-unit-key','unit:'+(i%2?'assistant':'user'));m.setAttribute('data-chatgpt-search-message-ids',uuid(i));m.textContent=i%2?'AI reply':'Repeated prompt '+(i%3);row.append(m);scroller.append(row);row.__reactFiber$fixture={return:owner};return row;};
window.install=(n,kind='legacy')=>{window.conv=convOf(n);window.rootFiber={stateNode:{}};rootFiber.stateNode.current=rootFiber;window.owner={return:rootFiber};rootFiber.child=owner;const entries=conv.activePath.map(id=>({turnKey:id,turn:{messageIds:[id]}}));window.api={getRowElement(key){return scroller.querySelector('[data-turn-key="'+key+'"]')},async scrollToKey(key,resolve,opts){calls.push({key,behavior:opts.behavior,align:opts.align});if(opts.signal.aborted)return;const row=mount(Number(key.slice(-12)));calls.at(-1).resolved=resolve(row).getAttribute('data-chatgpt-search-message-ids')}};
owner.memoizedProps={conversationId:'fixture',entries,turnListApi:api};scroller.__reactFiber$fixture={return:owner};mount(n-1);
if(kind==='no-row-api')delete api.getRowElement;
if(kind==='nested-api'){delete owner.memoizedProps.turnListApi;owner.memoizedProps.virtualizer={current:{api}};delete api.getRowElement;}
if(kind==='layout-hook'){delete owner.memoizedProps.entries;delete owner.memoizedProps.turnListApi;delete api.getRowElement;owner.memoizedState={memoizedState:{current:{scrollAdapter:api,virtualLayout:{turnIndexByKey:new Map(conv.activePath.map((k,i)=>[k,i]))}}},next:null};}
if(kind==='separate-entries'){delete owner.memoizedProps.entries;delete owner.memoizedProps.turnListApi;delete api.getRowElement;owner.memoizedProps.ref={current:{api}};owner.child={return:owner,memoizedProps:{conversationId:'fixture',entries}};}
if(kind==='wrong-route'){owner.memoizedProps.conversationId='other';delete api.getRowElement;}
if(kind==='ambiguous'){delete api.getRowElement;owner.memoizedProps.virtualizer={api:{...api,scrollToKey(){calls.push({wrong:true})}}};}
if(kind==='no-api'){delete owner.memoizedProps.turnListApi;}
const native=window.ccnNative||window.ccnTest;
window.engine=new ccnTest.Nav(ccnTest.adapter({experimental:true,contextKey:()=>route.href,requestNative:(node,c,signal)=>native.invoke(node,c,signal,doc)}),{timeoutMs:6500,nativeTimeoutMs:5000,stableMs:45,verificationMs:450,settleMs:30});};
window.go=i=>engine.navigate(conv,uuid(i));
window.settings={theme:'dark',side:'right',width:352,collapsed:false,hideBubble:false,bubbleY:.38,bubbleOpacity:.88,bubbleAutoHide:false,persistence:true,capture:true,cacheMode:'full',retentionDays:180,maxStorageMB:256,experimentalNavigation:true,directJumpRevision:2,allowResync:true,scopeLabel:'',outline:'questions',panelMode:'overlay',displayMode:'expanded',timelineRoles:'questions'};
window.makeUI=(n,mode='timeline')=>{window.ui?.destroy();window.uiCalls=[];window.conv=convOf(n);window.model={conversation:conv,settings:{...settings,displayMode:mode,collapsed:mode!=='expanded'},status:'Ready',scope:'synthetic',scopeStatus:'Synthetic',selectedNodeId:'',platform:'userscript'};window.ui=new ccnTest.UI(model,async(name,data)=>{uiCalls.push({name,data});if(name==='settings'){model={...model,settings:{...model.settings,...data}};ui.update(model);}if(name==='navigate'){window.jumpResult=await engine.navigate(conv,data.nodeId);model={...model,selectedNodeId:data.nodeId};ui.update(model);return jumpResult;}});};
window.tickInfo=()=>{let rail=ui.root.querySelector('.ccn-timeline-rail');let rect=rail.getBoundingClientRect();let ts=[...rail.querySelectorAll('.ccn-tick')];return{top:rect.top,height:rect.height,center:rect.top+rect.height/2,count:ts.length,pitch:ts.length>1?ts[1].getBoundingClientRect().top-ts[0].getBoundingClientRect().top:0,viewport:innerHeight,range:ui.root.querySelector('.ccn-timeline-range').textContent};};
}'''
report={'scope':'Instrumented copies of the actual v1.1.2 release bundles; synthetic page and committed React facades in Chromium; no live account','checks':[],'pageErrors':[]}
def check(b,name,fn,kind='edge',baseline=False,viewport=(1280,800)):
 p=b.new_page(viewport={'width':viewport[0],'height':viewport[1]});p.on('pageerror',lambda e:report['pageErrors'].append(str(e)));start=time.perf_counter()
 try:
  p.set_content(html);p.add_script_tag(content=edge if kind=='edge' else user)
  if kind=='edge':p.add_script_tag(content=oldpage if baseline else pagecode)
  p.evaluate(setup);evidence=fn(p);report['checks'].append({'name':name,'status':'passed','ms':round((time.perf_counter()-start)*1000),'evidence':evidence});print('PASS',name,flush=True)
 except Exception as e:report['checks'].append({'name':name,'status':'failed','error':str(e)});print('FAIL',name,str(e)[:600],flush=True)
 finally:p.close()
def jump(p,n,kind,targets):
 p.evaluate('([n,k])=>install(n,k)',[n,kind]);rs=[]
 for i in targets:
  r=p.evaluate('i=>go(i)',i);assert r['status']=='verified' and r['attempts']<=1,r;rs.append(r['durationMs'])
 assert p.evaluate('calls.map(c=>c.key)')==p.evaluate('xs=>xs.map(uuid)',targets),p.evaluate('calls');assert p.evaluate('writes.length')==0,p.evaluate('writes');assert p.evaluate('flashes')==p.evaluate('xs=>xs.map(uuid)',targets),p.evaluate('flashes')
 return {'durationMs':rs,'dispatches':len(targets),'probeWrites':0}
def fail(p,kind):
 p.evaluate('k=>install(100,k)',kind);r=p.evaluate('go(12)');assert r['status'] in ['cached','failed'],r;assert p.evaluate('calls.length===0&&writes.length===0&&flashes.length===0'),p.evaluate('calls');return r['status']
def timeline(p,n,shot=None):
 p.evaluate('n=>makeUI(n)',n);p.wait_for_timeout(180);v=p.evaluate('tickInfo()');assert v['count']>0 and v['count']<=150,v;assert abs(v['pitch']-7)<.1 or v['count']==1,v;assert abs(v['center']-v['viewport']/2)<75,v
 if n<=20:assert v['height']==(n+1)//2*7,v
 if shot:p.screenshot(path=str(out/shot))
 return v
def timeline_growth(p):
 a=timeline(p,10,'timeline-5.png');p.evaluate('()=>{model={...model,conversation:convOf(20)};ui.update(model)}');p.wait_for_timeout(180);b=p.evaluate('tickInfo()');assert b['height']==70 and abs(b['center']-a['center'])<3,(a,b);return {'before':a,'after':b}
def timeline_click(p):
 p.evaluate('install(100,"nested-api");makeUI(100)');p.wait_for_timeout(200);p.locator('[data-ccn-root] .ccn-tick').nth(4).click();p.wait_for_function('window.jumpResult?.status==="verified"');assert p.evaluate('calls.length===1&&calls[0].key===uuid(8)&&writes.length===0');return p.evaluate('jumpResult')
def expanded_click(p):
 p.evaluate('install(100,"nested-api");makeUI(100,"expanded")');p.locator('[data-ccn-root] .item').nth(4).click();p.wait_for_function('window.jumpResult?.status==="verified"');assert p.evaluate('calls.length===1&&calls[0].key===uuid(8)&&writes.length===0');return p.evaluate('jumpResult')
def perf(p):
 v=timeline(p,10000,'timeline-long.png');assert v['count']<150,v
 p.evaluate('''()=>{window.hiddenMutations=0;const inner=ui.root.querySelector('.list-inner');window.mo=new MutationObserver(rs=>hiddenMutations+=rs.length);mo.observe(inner,{childList:true,subtree:true});for(let i=0;i<20;i++)ui.update({...model,status:'Status '+i});}''');p.wait_for_timeout(100);assert p.evaluate('hiddenMutations')==0
 r=p.locator('[data-ccn-root] .ccn-timeline-rail').bounding_box();p.mouse.move(r['x']+r['width']/2,r['y']+r['height']/2);p.wait_for_timeout(160);assert p.locator('[data-ccn-root] .ccn-timeline-preview').is_visible();assert p.evaluate('writes.length')==0
 p.mouse.wheel(0,400);p.wait_for_timeout(130);v2=p.evaluate('tickInfo()');assert v2['range']!=v['range'];return {'initial':v,'afterWheel':v2,'hiddenDirectoryMutations':0}
def history(p):
 p.evaluate('''()=>{install(100,'nested-api');const saved=owner.memoizedProps.entries;owner.memoizedProps.entries=saved.slice(-8);owner.child={return:owner,memoizedProps:{conversationSource:{contextId:'chatgpt:fixture',async search(q){calls.push({search:q.query});await new Promise(r=>setTimeout(r,200));owner.memoizedProps.entries=saved}}}};ccnNative.warm(conv,doc);}''');p.wait_for_timeout(380);r=p.evaluate('go(4)');assert r['status']=='verified',r;assert p.evaluate('calls.map(c=>c.search??c.key)')==['',p.evaluate('uuid(4)')];assert p.evaluate('writes.length')==0;return r

def rapid(p):
 p.evaluate('''()=>{install(100,'nested-api');const original=api.scrollToKey;api.scrollToKey=async(key,resolve,options)=>{if(key===uuid(12)){calls.push({key});await new Promise(r=>setTimeout(r,160));if(!options.signal.aborted)mount(12);return;}return original.call(api,key,resolve,options);};}''');rs=p.evaluate('''async()=>{const a=go(12);await new Promise(r=>setTimeout(r,30));const b=go(20);const result=await Promise.all([a,b]);await new Promise(r=>setTimeout(r,190));return result;}''');assert [r['status'] for r in rs]==['cancelled','verified'],rs;assert p.evaluate('flashes')==[p.evaluate('uuid(20)')];assert p.evaluate('writes.length')==0;return [r['status'] for r in rs]

def wrong_mount(p):
 p.evaluate('''()=>{install(100,'nested-api');api.scrollToKey=async key=>{calls.push({key});mount(8);};}''');r=p.evaluate('go(12)');assert r['status']=='cached',r;assert p.evaluate('calls.length===1&&writes.length===0&&flashes.length===0');return r

def missing_layout_key(p):
 p.evaluate('''()=>{install(100,'layout-hook');owner.memoizedState.memoizedState.current.virtualLayout.turnIndexByKey.delete(uuid(12));}''');r=p.evaluate('go(12)');assert r['status']=='cached',r;assert p.evaluate('calls.length===0&&writes.length===0&&flashes.length===0');return r

def theme_mode(p):
 p.evaluate('''()=>{makeUI(10);model={...model,settings:{...model.settings,theme:'auto'}};ui.update(model);document.documentElement.className='dark';}''');p.wait_for_timeout(100);p.evaluate('ui.update({...model,status:"test"})');assert p.evaluate('ui.host.dataset.theme')=='dark';p.evaluate('document.documentElement.className="light"');p.wait_for_timeout(100);p.evaluate('ui.update({...model,status:"test 2"})');assert p.evaluate('ui.host.dataset.theme')=='light';return {'darkAndLight':True}

with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=chromium,headless=True,args=['--no-sandbox']);report['browser']=b.version
 if oldpage:
  check(b,'baseline reproduced: API missing getRowElement',lambda p:fail(p,'no-row-api'),baseline=True)
  check(b,'baseline reproduced: nested native facade',lambda p:fail(p,'nested-api'),baseline=True)
 check(b,'existing native list: 10k messages, far jumps',lambda p:jump(p,10000,'legacy',[0,5000,9998,4]))
 check(b,'older list with no getRowElement',lambda p:jump(p,100,'no-row-api',[0,20,90]))
 check(b,'nested facade, exact assistant and user IDs',lambda p:jump(p,100,'nested-api',[12,13,90]))
 check(b,'layout in owner hook with actual UUID keys',lambda p:jump(p,100,'layout-hook',[0,30,92]))
 check(b,'committed sibling entries / owner facade',lambda p:jump(p,100,'separate-entries',[12,20]))
 check(b,'wrong conversation rejected',lambda p:fail(p,'wrong-route'))
 check(b,'ambiguous facade rejected',lambda p:fail(p,'ambiguous'))
 check(b,'no API no movement',lambda p:fail(p,'no-api'))
 check(b,'old conversation history prewarm shared with click',history)
 check(b,'rapid clicks cancel stale native request',rapid)
 check(b,'wrong mount cannot falsely verify',wrong_mount)
 check(b,'missing native layout UUID never guessed',missing_layout_key)
 check(b,'theme synchronization across status changes',theme_mode)
 check(b,'userscript native compatibility',lambda p:jump(p,100,'nested-api',[0,51,92]),kind='user')
 check(b,'5 ticks centered, 10 ticks fixed spacing',timeline_growth)
 check(b,'53 question ticks compact',lambda p:timeline(p,106,'timeline-53.png'))
 check(b,'10k conversation virtualized, hidden directory not redrawn',perf)
 check(b,'directory click dispatches existing verified engine',expanded_click)
 check(b,'timeline click dispatches existing verified engine',timeline_click,kind='user')
 check(b,'short viewport compact rail',lambda p:timeline(p,10,'timeline-small.png'),viewport=(390,360))
 b.close()
(out/'results.json').write_text(json.dumps(report,indent=2,ensure_ascii=False));print('SUMMARY',sum(x['status']=='passed' for x in report['checks']),len(report['checks']),'pageErrors',len(report['pageErrors']),flush=True)
sys.exit(0 if all(x['status']=='passed' for x in report['checks']) and not report['pageErrors'] else 1)
