"""Regression with a user-supplied CCN backup topology. IDs and ALL body text
are replaced in memory. No user data, original IDs, or screenshots are written.
Usage: python tests/e2e/backup-104.py /path/to/CCN-backup.json
The browser fixture has the documented Oct/Nov 2026 paired DOM and a synthetic
committed React/native history index. This is NOT a real ChatGPT login test.
"""
from pathlib import Path
import sys,json,uuid,collections,time,os
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'evidence/final-106/regression-backup';OUT.mkdir(parents=True,exist_ok=True)
raw=json.loads(Path(sys.argv[1]).read_text(encoding='utf-8'))['conversations'][0]
old=raw['nodes']; mapping={key:str(uuid.UUID(int=(i+1)|0x40008000000000000000)) for i,key in enumerate(old)}
# Ensure the generated identifiers are valid UUID-shaped and disjoint from originals.
turn_ids={k:str(uuid.uuid5(uuid.NAMESPACE_URL,'fixture-turn-'+str(i))) for i,k in enumerate(sorted({n['turnId'] for n in old.values() if n.get('turnId')}))}
nodes={}
for key,n in old.items():
    node_id=mapping[key]; role=n['role']; nodes[node_id]={'id':node_id,'messageId':node_id,'parentId':mapping.get(n.get('parentId')),'children':[mapping[k] for k in n['children'] if k in mapping], 'role':role,'content':'Repeated prompt' if role=='user' else 'Visible response' if role=='assistant' else '', 'contentType':'text' if not n['hidden'] else 'structural','hidden':n['hidden'],'attachments':[],'createdAt':1,'updatedAt':2,'revision':1,'source':'network','confidence':'authoritative','status':'unavailable' if n['hidden'] else 'complete','relation':'confirmed'}
    if n.get('turnId'):nodes[node_id]['turnId']=turn_ids[n['turnId']]
path=[mapping[k] for k in raw['activePath']]; fixture={'id':'fixture','scope':'scope','title':'Anonymized topology','nodes':nodes,'currentNodeId':mapping[raw['currentNodeId']],'activePath':path,'updatedAt':2,'lastRequestAt':2,'completeness':'complete','source':'network'}
# Match screenshot position in the supplied original path, without copying content.
targets=[mapping[k] for k in raw['activePath'] if old[k]['role']=='user' and not old[k].get('turnId')]; target=path[78] if len(path)>78 and nodes[path[78]]['role']=='user' and not nodes[path[78]].get('turnId') else targets[len(targets)//2]
report={'scope':'anonymized user-backup topology, real distributed JS, synthetic native virtualizer; not a real site test','nodes':len(nodes),'activePathCount':len(path),'activeRoles':dict(collections.Counter(nodes[k]['role'] for k in path)),'activeUsersWithoutTurnId':len(targets),'checks':[],'pageErrors':[]}
content=(ROOT/'dist/edge-extension/content.js').read_text();pagejs=(ROOT/'dist/edge-extension/page.js').read_text(); core=content[content.index('const __ccn102_types='):content.index('const __ccn106_ui=')]; native=pagejs[pagejs.index('const __ccn103_native='):pagejs.index('const __ccn102_page=')]
setup='''(fixture)=>{'''+core+native+'''
window.ccn={core:__ccn102_core,nav:__ccn102_nav,adapter:__ccn102_adapter,native:__ccn103_native};window.conv=ccn.core.parseConversation(fixture,{scope:'scope',source:'network',requestStartedAt:2,observedAt:2});
window.route={href:'https://chatgpt.com/c/fixture'};window.doc={defaultView:{location:route},querySelectorAll:document.querySelectorAll.bind(document)};
window.scroller=document.querySelector('#scroller');window.calls=[];window.writes=[];window.flashes=[];window.prep=[];
const orig=scroller.scrollTo.bind(scroller);scroller.scrollTo=o=>{writes.push(o);orig(o)};
const anim=Element.prototype.animate;Element.prototype.animate=function(...args){flashes.push({role:ccn.adapter.messageRole(this),ids:ccn.adapter.getMessageIdentity(this).messageIds});return anim.apply(this,args)};
window.groups=[];for(const id of conv.activePath){const n=conv.nodes[id];if(n.role==='user'||!groups.length)groups.push({key:n.id,ids:[id]});else groups.at(-1).ids.push(id)};
window.entries=groups.map(g=>({turnKey:g.key,turn:{messageIds:g.ids.slice(1)}})); // real UUID user key; deliberately no user ID in array
window.rootFiber={stateNode:{}};rootFiber.stateNode.current=rootFiber;window.owner={return:rootFiber};rootFiber.child=owner;window.sourceFiber={return:rootFiber};owner.sibling=sourceFiber;
window.mount=(group)=>{scroller.replaceChildren();const row=document.createElement('div');row.dataset.turnKey=group.key;row.style.cssText='height:430px;padding:20px';
 const q=document.createElement('div');q.setAttribute('data-content-search-unit-key','fallback-turn-0:0:user');const bubble=document.createElement('div');bubble.setAttribute('data-user-message-bubble','true');bubble.textContent='Repeated prompt';q.append(bubble);row.append(q);
 const a=document.createElement('div');a.setAttribute('data-content-search-unit-key','fallback-turn-0:1:assistant');a.setAttribute('data-chatgpt-search-message-ids',group.ids.at(-1)+' '+group.ids.at(-1));a.style.height='230px';const body=document.createElement('div');body.dataset.responseBody='';for(const id of group.ids.slice(1)){const part=document.createElement('div');part.dataset.dilSourceMessageId=id;part.textContent='Visible response';part.style.height='30px';body.append(part)}a.append(body);row.append(a);scroller.append(row);
 // No Fiber on root or first row; only on a deep leaf. Registration is a sibling.
 body.__reactFiber$fixture={return:owner};return row};
window.api={getRowElement(key){return Array.from(scroller.querySelectorAll('[data-turn-key]')).find(e=>e.dataset.turnKey===key)},async scrollToKey(key,resolve,opts){calls.push({key,behavior:opts.behavior});if(opts.signal.aborted)return;const group=groups.find(g=>g.key===key);const row=mount(group);calls.at(-1).resolvedRole=ccn.adapter.messageRole(resolve(row))}};
owner.memoizedProps={conversationId:'fixture',entries:entries.slice(-4),turnListApi:api};sourceFiber.memoizedProps={conversationSource:{contextId:'chatgpt:fixture',async search(q,o){prep.push(q.query);await new Promise(r=>setTimeout(r,240));if(!o.signal.aborted)owner.memoizedProps.entries=entries;}}};
mount(groups.at(-1));
window.engine=new ccn.nav.NavigationEngine(ccn.adapter.createNavigationAdapter({experimental:true,contextKey:()=>route.href,requestNative:(node,c,signal)=>ccn.native.invokeNativeNavigation(node,c,signal,doc)}),{timeoutMs:6500,nativeTimeoutMs:5000,verificationMs:800,stableMs:35,settleMs:25});
}'''
html='<style>body{margin:0}#scroller{width:950px;height:550px;overflow:auto}#scroller *{box-sizing:border-box}</style><main><div id="scroller" role="region" data-app-action-timeline-scroll><div data-thread-user-message-navigation-content></div></div></main>'
def test(b,name,fn):
    p=b.new_page(viewport={'width':1280,'height':800});p.on('pageerror',lambda e:report['pageErrors'].append(str(e).splitlines()[0]));t=time.time()
    try:p.set_content(html);p.evaluate(setup,fixture);fn(p);report['checks'].append({'name':name,'status':'passed','seconds':round(time.time()-t,3)});print('PASS',name,flush=True)
    except Exception as e:report['checks'].append({'name':name,'status':'failed','error':str(e)[:500]});print('FAIL',name,str(e)[:500],flush=True)
    finally:p.close()
def jump(p):
    # Wait until preparation has started, then click while that job is in flight.
    p.evaluate('ccn.native.warmNativeHistory(conv,doc);void 0');p.wait_for_function('prep.length===1');r=p.evaluate('(id)=>engine.navigate(conv,id)',target);assert r['status']=='verified',r
    assert p.evaluate('(id)=>calls.length===1&&calls[0].key===id&&calls[0].resolvedRole==="user"&&prep.length===1&&writes.length===0&&flashes.at(-1).ids.includes(id)',target), 'direct native key, shared warmup, no page write'
def answer(p):
    p.evaluate('owner.memoizedProps.entries=entries');node=path[path.index(target)+1];assert nodes[node]['role']=='assistant';r=p.evaluate('(id)=>engine.navigate(conv,id)',node);assert r['status']=='verified',r;assert p.evaluate('(id)=>calls.length===1&&calls[0].resolvedRole==="assistant"&&flashes.at(-1).ids.includes(id)&&writes.length===0',node)
def merge(p):
    result=p.evaluate('''()=>{const count=conv.activePath.length;const originalHead=conv.currentNodeId;const q=conv.nodes[groups[2].key];const d={...q,turnId:'native-key-observed',source:'dom',confidence:'observed',updatedAt:3};const delta={...conv,source:'dom',completeness:'partial',nodes:{[q.id]:d},currentNodeId:q.id,activePath:[q.id],lastRequestAt:3};const m=ccn.core.mergeConversation(conv,delta).conversation;return {count,before:count,after:m.activePath.length,head:m.currentNodeId===originalHead,turn:m.nodes[q.id].turnId,role:m.nodes[q.id].role,source:m.nodes[q.id].source}}''');assert result['after']==len(path) and result['head'] and result['turn']=='native-key-observed' and result['source']=='network',result
def roles(p):
    r=p.evaluate('''()=>{const row=scroller.querySelector('[data-turn-key]');row.setAttribute('data-message-author-role','user');const assistant=row.querySelector('[data-content-search-unit-key$=":assistant"]');const body=assistant.querySelector('[data-response-body]');return {outer:ccn.adapter.messageRole(row),answer:ccn.adapter.messageRole(assistant),body:ccn.adapter.messageRole(body),roles:ccn.adapter.getMessageElements().map(e=>ccn.adapter.messageRole(e))}}''');assert r['answer']=='assistant' and r['body']=='assistant' and 'assistant' in r['roles'],r
def wrong_identity(p):
    r=p.evaluate('''()=>{const n=conv.nodes[groups.at(-1).key];const el=scroller.querySelector('[data-user-message-bubble]');const expected={...n,turnId:'same-turn'};const fake={messageId:'wrong-id',turnId:'same-turn',nodeId:expected.id,element:el};return ccn.nav.matchesNode(fake,expected,conv)}''');assert r is False
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.environ.get('CCN_CHROMIUM','/usr/lib/chromium/chromium'),headless=True,args=['--no-sandbox']);report['browser']=b.version
    for name,fn in [('actual backup topology: missing turnId, partial native history, sibling source and deep Fiber, shared preload, exact UUID jump',jump),('combined assistant: exact inner DIL identity',answer),('complete graph survives partial DOM window and receives observed turn metadata',merge),('nested assistant not mislabeled by legacy user wrapper',roles),('explicit conflicting message ID never passes verification',wrong_identity)]:test(b,name,fn)
    b.close()
(OUT/'results.json').write_text(json.dumps(report,ensure_ascii=False,indent=2));sys.exit(0 if all(x['status']=='passed' for x in report['checks']) and not report['pageErrors'] else 1)
