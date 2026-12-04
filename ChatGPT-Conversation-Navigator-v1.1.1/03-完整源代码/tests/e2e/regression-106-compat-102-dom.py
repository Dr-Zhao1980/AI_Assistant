"""Network-free Chromium tests of the actual v1.0.2 bundled DOM and navigation modules.
Does not simulate login or browser-extension installation. No remote navigation."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import json,time,sys
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'evidence/final-106/regression-compat';OUT.mkdir(parents=True,exist_ok=True)
s=(ROOT/'dist/edge-extension/content.js').read_text();modules=s[s.index('const __ccn102_types='):s.index('const __ccn106_ui=')]
script='''()=>{'''+modules+'''
window.ccn={types:__ccn102_types,core:__ccn102_core,adapter:__ccn102_adapter,dom:__ccn102_dom,nav:__ccn102_nav};
window.snapshots=[];window.conv=null;window.collector=new ccn.dom.DomCollector(c=>{snapshots.push(c);conv=ccn.core.mergeConversation(conv,c).conversation},()=> 'scope');collector.flush();
window.engine=new ccn.nav.NavigationEngine(ccn.adapter.createNavigationAdapter(),{stableMs:30,settleMs:30,verificationMs:500,timeoutMs:4000});
}'''
def fixture(modern=True,reverse=False,n=20):
    msgs=[]
    for i in range(n):
        role='user' if i%2==0 else 'assistant'; text='重复问题' if role=='user' else f'回答 {i}'
        if modern:body=f'<div data-turn-key="n{i}"><div data-chatgpt-search-unit-key="fallback-turn-{i}:0:{role}" data-chatgpt-search-message-ids="m{i}"><div data-content-search-unit-key="fallback-turn-{i}:0:{role}"><div {"data-user-message-bubble=true" if role=="user" else "data-markdown-text-style=assistant-message"}>{text}</div></div></div></div>'
        else:body=f'<div data-message-author-role="{role}" data-message-id="m{i}" data-node-id="n{i}">{text}</div>'
        msgs.append(f'<article class="message">{body}</article>')
    if reverse: msgs.reverse()
    return '<style>body{margin:0}#scroller{height:560px;overflow:auto;'+('display:flex;flex-direction:column-reverse;' if reverse else '')+'}.message{box-sizing:border-box;flex-shrink:0;min-height:200px;padding:20px;background:#eee;margin:5px}</style><nav><div data-message-author-role="user" data-message-id="not-chat">outside</div></nav><main><div id="scroller" data-app-action-timeline-scroll role="region">'+''.join(msgs)+'</div></main><form><div data-user-message-bubble="true">not chat</div></form>'
report={'browser':'','checks':[],'page_errors':[],'real_login':False,'scope':'in-memory DOM and actual bundled modules only'}
def test(browser,name,fn,modern=True,reverse=False,n=20):
    page=browser.new_page(viewport={'width':1200,'height':800});page.on('pageerror',lambda e:report['page_errors'].append(str(e)));t=time.time()
    try:
        page.set_content(fixture(modern,reverse,n));page.evaluate(script);fn(page);report['checks'].append({'name':name,'status':'passed','seconds':round(time.time()-t,3)});print('PASS',name,flush=True)
    except Exception as e:report['checks'].append({'name':name,'status':'failed','error':str(e)});print('FAIL',name,str(e),flush=True)
    finally:page.close()
def basic(p,modern=True,n=20):
    prefix='m' if modern else 'n';path=p.evaluate('conv.activePath');assert path==[prefix+str(i) for i in range(n)],path
    assert p.evaluate('Object.keys(conv.nodes).length')==n
    assert p.evaluate('conv.completeness')=='partial'
    assert p.evaluate('ccn.adapter.findConversationScroller().id')=='scroller'
    for i in [16,2,12]:
        result=p.evaluate('(id)=>engine.navigate(conv,id)',prefix+str(i));assert result['status']=='verified',result
        rect=p.evaluate('''([i,modern])=>{const e=document.querySelector(modern?'[data-chatgpt-search-message-ids="m'+i+'"]':'[data-node-id="n'+i+'"]');return e.getBoundingClientRect().top}''',[i,modern]);assert -8<=rect<548,rect
    p.evaluate('''()=>{const node=document.createElement('article');node.className='message';node.innerHTML='<div data-content-search-unit-key="fallback-turn-20:0:user" data-chatgpt-search-message-ids="m20"><div data-user-message-bubble="true">新增问题</div></div>';document.querySelector('#scroller').append(node)}''')
    p.wait_for_function('conv.activePath.length===21',timeout=3000);assert p.evaluate('conv.nodes.m20.content')=='新增问题'
    assert p.evaluate('Object.keys(snapshots.at(-1).nodes).length')==1

def windows(p):
    p.evaluate('''()=>{document.querySelector('[data-chatgpt-search-message-ids="m0"]').closest('article').remove();document.querySelector('[data-chatgpt-search-message-ids="m1"]').closest('article').remove();collector.flush()}''');assert p.evaluate('conv.activePath.length')==20
    assert p.evaluate('conv.nodes.m0.content')=='重复问题'
    p.evaluate('''()=>{document.querySelector('[data-chatgpt-search-message-ids="m4"] [data-user-message-bubble]').textContent='编辑后问题';collector.flush()}''');assert p.evaluate('conv.nodes.m4.content')=='编辑后问题';assert p.evaluate('Object.keys(snapshots.at(-1).nodes)')==['m4']

def full(p):
    v=p.evaluate('''()=>{const mapping={};for(let i=0;i<100;i++){mapping['n'+i]={id:'n'+i,parent:i?'n'+(i-1):null,children:i<99?['n'+(i+1)]:[],message:{id:'m'+i,author:{role:i%2?'assistant':'user'},content:{parts:['message '+i]},status:'finished_successfully'}}}const incoming=ccn.core.parseConversation({id:conv.id,current_node:'n99',mapping},{scope:'scope',source:'network',requestStartedAt:Date.now()});conv=ccn.core.mergeConversation(conv,incoming).conversation;return {length:conv.activePath.length,complete:conv.completeness,head:conv.currentNodeId,unique:new Set(conv.activePath).size}}''');assert v=={'length':100,'complete':'complete','head':'n99','unique':100},v

def large(p):
    assert p.evaluate('conv.activePath.length')==1000;assert p.evaluate('Object.keys(conv.nodes).length')==1000
    r=p.evaluate("engine.navigate(conv,'m998')");assert r['status']=='verified',r

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/usr/lib/chromium/chromium',headless=True,args=['--no-sandbox']);report['browser']=b.version
    test(b,'modern nested search units: auto extraction, duplicate text, 3 jumps and incremental mutation',basic)
    test(b,'modern column-reverse: visual order and 3 jumps',basic,reverse=True)
    test(b,'legacy role and ID markup: 3 jumps and incremental mutation',lambda p:basic(p,False),modern=False)
    test(b,'unmounted windows retained and dirty content updated',windows)
    test(b,'partial DOM upgraded to 100-message structured graph',full)
    test(b,'1000 mounted messages: full extraction and tail identity navigation',large,n=1000)
    b.close()
(OUT/'dom-results.json').write_text(json.dumps(report,ensure_ascii=False,indent=2));print(json.dumps(report,ensure_ascii=False,indent=2));sys.exit(0 if all(c['status']=='passed' for c in report['checks']) and not report['page_errors'] else 1)
