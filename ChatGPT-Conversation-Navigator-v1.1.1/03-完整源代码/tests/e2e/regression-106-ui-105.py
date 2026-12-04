"""UI-only v1.0.5 tests using exact distributed modules in Chromium.
Native APIs and document structure are synthetic; no logged-in ChatGPT page.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os,json,time,sys
ROOT=Path(__file__).resolve().parents[2]; OUT=ROOT/'evidence/final-106/regression-ui';OUT.mkdir(parents=True,exist_ok=True)
source=(ROOT/'dist/edge-extension/content.js').read_text(); source_user=(ROOT/'dist/userscript/ChatGPT-Conversation-Navigator.user.js').read_text();
# Reuse prior direct-test setup, without executing that test file's test runner.
direct=(ROOT/'tests/e2e/regression-106-direct-103.py').read_text(); fragment=direct[direct.index('core=content['):direct.index("html='<style>")]; ns={'content':source,'pagejs':(ROOT/'dist/edge-extension/page.js').read_text()};exec(fragment,ns);setup=ns['setup']
report={'scope':'Actual v1.0.5 distributed code in Chromium synthetic DOM; not signed-in ChatGPT','checks':[],'pageErrors':[]}
html='''<style>body{margin:0;background:#111;color:#eee;font:16px system-ui}#scroller{height:720px;width:900px;overflow:auto}#scroller>div{box-sizing:border-box}.prompt{background:#242424;border-radius:16px;padding:16px;width:520px;margin:auto}.response{max-width:660px;margin:32px auto;line-height:1.6}header{position:fixed;top:0;left:0;width:900px;height:76px;background:linear-gradient(#111 60%,#1110);z-index:3;padding:10px;box-sizing:border-box}</style><header role="banner">ChatGPT</header><main><div id="scroller" role="region" data-app-action-timeline-scroll data-thread-user-message-navigation-content></div></main>'''

def run(b,name,fn,markup=html,theme='dark',reduced='no-preference',size=None):
 p=b.new_page(viewport=size or {'width':1400,'height':900},color_scheme=theme,reduced_motion=reduced); p.on('pageerror',lambda e:report['pageErrors'].append(str(e))); start=time.monotonic()
 try:
  p.set_content(markup);fn(p);report['checks'].append({'name':name,'status':'passed','seconds':round(time.monotonic()-start,3)});print('PASS',name,flush=True)
 except Exception as e:
  report['checks'].append({'name':name,'status':'failed','error':str(e)}); print('FAIL',name,str(e),flush=True)
 finally:p.close()

def setup_native(p):
 p.evaluate(setup);p.evaluate('''()=>{install(10000);const mountOriginal=mount;window.mount=i=>{const row=mountOriginal(i);row.style.height='320px';const target=row.querySelector('[data-chatgpt-search-message-ids]');target.classList.add('prompt');const before=document.createElement('div');before.style.height='24000px';const after=document.createElement('div');after.style.height='24000px';scroller.prepend(before);scroller.append(after);scroller.scrollTop=target.offsetTop;return row};window.mount(9999);window.writes=[];window.frames=[];const old=Element.prototype.animate;Element.prototype.animate=function(f,o){frames.push({frames:f,options:o,id:this.getAttribute('data-chatgpt-search-message-ids'),bg:getComputedStyle(this).backgroundColor});return old.call(this,f,o)};}''')

def obscured(p):
 setup_native(p);r=p.evaluate('engine.navigate(conv,"n-4000")'); assert r['status']=='verified' and r['attempts']==1,r
 d=p.evaluate('''()=>({top:scroller.querySelector('[data-chatgpt-search-message-ids]').getBoundingClientRect().top,header:document.querySelector('header').getBoundingClientRect().bottom,writes,calls,frames,bg:getComputedStyle(scroller.querySelector('.prompt')).backgroundColor})''');assert d['top']>=d['header']+15 and d['top']<=d['header']+17,d;assert len(d['calls'])==1 and len(d['writes'])==1 and d['writes'][0]['behavior']=='instant',d;assert d['frames'][0]['id']=='m-4000' and d['bg']=='rgb(36, 36, 36)' and all('backgroundColor' not in k for k in d['frames'][0]['frames']),d;assert d['frames'][0]['frames'][0]['outline']=='2px solid #91DBC9',d;p.screenshot(path=str(OUT/'dark-safe-top.png'),animations='allow')

def already_aligned(p):
 setup_native(p);p.evaluate('''()=>{const old=mount;window.mount=i=>{const r=old(i);scroller.scrollTop-=92;return r}}''');r=p.evaluate('engine.navigate(conv,"n-5000")');assert r['status']=='verified',r;assert p.evaluate('writes.length')==0,p.evaluate('writes')

def visible_but_low(p):
 setup_native(p);p.evaluate('''()=>{scroller.scrollTop-=340;window.writes=[]}''');r=p.evaluate('engine.navigate(conv,"n-9999")');assert r['status']=='verified',r;d=p.evaluate('''()=>({calls:calls.length,top:scroller.querySelector('.prompt').getBoundingClientRect().top,writes})''');assert d['calls']==0 and len(d['writes'])==1 and 91<=d['top']<=93,d

def light(p):
 setup_native(p);p.evaluate('''()=>{document.documentElement.dataset.theme='light';document.body.style.background='#fff';document.body.style.color='#222';document.querySelector('header').style.background='linear-gradient(#fff 60%,#fff0)'}''');r=p.evaluate('engine.navigate(conv,"n-80")');assert r['status']=='verified';d=p.evaluate('frames[0]');assert d['frames'][0]['outline']=='2px solid #247F73';assert all('backgroundColor' not in f for f in d['frames']);p.screenshot(path=str(OUT/'light-safe-top.png'))

def reduce_motion(p):
 setup_native(p);r=p.evaluate('engine.navigate(conv,"n-80")');assert r['status']=='verified';d=p.evaluate('frames[0]');assert len(d['frames'])==2 and d['frames'][0]==d['frames'][1] and d['options']['duration']==1250,d

def failed(p):
 setup_native(p);p.evaluate('owner.memoizedProps.entries=owner.memoizedProps.entries.filter(e=>e.turnKey!=="key-12")');r=p.evaluate('engine.navigate(conv,"n-12")');assert r['status']=='cached';assert p.evaluate('calls.length===0&&writes.length===0&&frames.length===0')

# Instantiate the shipped NavigatorUI itself with a deterministic no-op action.
ui_setup='''()=>{'''+source.replace('void __ccn102_runtime.startRuntime("extension");})();','''window.makeUI=(platform,width,side,theme)=>{const settings={...__ccn102_types.DEFAULT_SETTINGS,width,side,theme,collapsed:false,hideBubble:false,bubbleOpacity:.9,bubbleY:.4};const mapping={};for(let i=0;i<40;i++)mapping['n'+i]={id:'n'+i,parent:i?'n'+(i-1):null,children:i<39?['n'+(i+1)]:[],message:{id:'m'+i,author:{role:i%2?'assistant':'user'},content:{parts:[i%2?'Answer to question':'Example question '+i]},status:'finished_successfully'}};const c=__ccn102_core.parseConversation({id:'fixture',current_node:'n39',mapping},{scope:'scope',source:'network'});return new vi({conversation:c,settings,status:'已定位并校验目标消息 · 闪烁高亮',scope:'scope',scopeStatus:'当前账号 · 当前工作区',selectedNodeId:'n0',platform},()=>{});};})();''')+'}'
assert 'void __ccn102_runtime.startRuntime("extension");})();' in source

def panel(p,platform='extension',width=620,side='right',theme='dark'):
 p.evaluate(ui_setup);p.evaluate('([a,b,c,d])=>{window.ui=makeUI(a,b,c,d)}',[platform,width,side,theme]); p.wait_for_timeout(50);d=p.evaluate('''()=>{const root=ui.root,panel=root.querySelector('.panel'),r=panel.getBoundingClientRect(),l=root.querySelector('.list').getBoundingClientRect(),foot=root.querySelector('.footer').getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:innerWidth,height:innerHeight,list:l.height,foot:foot.bottom,theme:ui.host.dataset.theme,selected:getComputedStyle(root.querySelector('.item.current')).boxShadow}}''');assert d['x']>=-1 and d['right']<=d['width']+1 and d['y']>=-1 and d['bottom']<=d['height']+1 and d['foot']<=d['bottom'] and d['list']>0,d;assert 'inset' in d['selected'],d
 p.screenshot(path=str(OUT/f"panel-{platform}-{p.viewport_size['width']}x{p.viewport_size['height']}-{theme}-{side}.png"))

with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('CCN_CHROMIUM','/usr/lib/chromium/chromium'),headless=True,args=['--no-sandbox']);report['browser']=b.version
 for name,fn in [('native top under fixed header: one verified visual alignment, one native call, background unchanged',obscured),('already aligned native result: no extra movement',already_aligned),('already-mounted low target: exact visual start without native call',visible_but_low),('light color scheme: restrained teal outline',light),('reduced motion: static highlight',reduce_motion),('unverified target: zero presentation adjustment',failed)]:run(b,name,fn,reduced='reduce' if fn==reduce_motion else 'no-preference')
 for w,h,side,theme,platform in [(1400,900,'right','dark','extension'),(768,560,'left','light','extension'),(375,500,'right','dark','extension'),(310,480,'right','light','native')]:
  run(b,f'panel in viewport {w}x{h}, {platform}, {side}, {theme}',lambda p:panel(p,platform,620,side,theme),markup='<style>body{margin:0;background:#181818}</style><main></main>',size={'width':w,'height':h},theme=theme)
 b.close()
(OUT/'results.json').write_text(json.dumps(report,ensure_ascii=False,indent=2));sys.exit(0 if all(x['status']=='passed' for x in report['checks']) and not report['pageErrors'] else 1)
