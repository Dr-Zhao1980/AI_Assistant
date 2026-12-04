"""Exact distribution tests: top-layer dialogs, export delivery, cancellation and private logs.
All fixtures are synthetic. No authenticated site access. Requires Python Playwright and Chromium.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json,sys,time,os,zipfile,io
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'evidence/final-106';OUT.mkdir(parents=True,exist_ok=True);(OUT/'samples').mkdir(exist_ok=True)
source=(ROOT/'dist/edge-extension/content.js').read_text();user=(ROOT/'dist/userscript/ChatGPT-Conversation-Navigator.user.js').read_text()
marker='void __ccn102_runtime.startRuntime("extension");})();'
# Runtime without automatic network/storage activity: actual UI/action/export code.
setup='''if(!crypto.randomUUID)Object.defineProperty(crypto,'randomUUID',{value:()=> 'fixture-random'});
window.makeFinal=(platform='extension',theme='dark',side='right',width=620,n=12)=>{const store={close(){},listConversations:async()=>[{id:'fixture'}],loadConversation:async()=>window.fixture};const r=new __ccn102_runtime.NavigatorRuntime('userscript',store);const mapping={};for(let i=0;i<n;i++)mapping['n'+i]={id:'n'+i,parent:i?'n'+(i-1):null,children:i<n-1?['n'+(i+1)]:[],message:{id:'m'+i,author:{role:i%2?'assistant':'user'},content:{parts:[i%2?'Synthetic answer '+i+'\\n\\n| A | B |\\n|---|---|\\n| 1 | 2 |':'测试提问 '+i+'\\n\\n'+(i===0?'```python\\nprint(1)\\n```':'')+'\\n$ x^2 $']},status:'finished_successfully'}};window.fixture=__ccn102_core.parseConversation({id:'fixture',current_node:'n'+(n-1),title:'Synthetic Export Test',mapping},{scope:'test-scope',source:'network'});fixture.nodes.n0.attachments=[{id:'fixture-attachment',name:'missing.pdf',kind:'file',available:false}];r.current=fixture;r.scope='test-scope';r.settings={...__ccn102_types.DEFAULT_SETTINGS,persistence:false,width,side,theme,collapsed:false};r.status='ready';r.flush=async()=>{};r.platform=platform;window.r=r;window.ui=new UI_CLASS(r.model(),(name,data)=>r.action(name,data));r.ui=window.ui;};})();'''
script=source.replace(marker,setup.replace('UI_CLASS','vi'));assert marker in source
umarker='var c9=__ccn102_runtime.startRuntime("userscript");})();'
# Keep only userscript initialization before the page observer, avoiding live capture in the test.
ui_init='try{__ccn102_page.installPageObserver(typeof unsafeWindow!=="undefined"&&unsafeWindow?unsafeWindow:window)}catch{}var c9=__ccn102_runtime.startRuntime("userscript");'
assert ui_init in user
uscript=user[:user.index(ui_init)]+setup.replace('UI_CLASS','Wi')
markup='''<style>body{margin:0;background:#111;color:#eee;font-family:system-ui}#host-side{position:fixed;left:0;top:0;bottom:0;width:290px;z-index:2147483647;background:#151515;transform:translateZ(0)}main{margin-left:290px;height:3000px}header{position:fixed;top:0;right:0;background:#222;z-index:2147483646;width:calc(100% - 290px);height:60px}</style><nav id="host-side">Native ChatGPT sidebar</nav><header>ChatGPT</header><main>Conversation</main>'''
report={'scope':'Exact v1.0.6 shipped JS, Chromium synthetic document, mock local store; no real account login','checks':[],'pageErrors':[]}
def test(b,name,fn,viewport=(1504,750),theme='dark',platform='extension',use_user=False,n=12):
 p=b.new_page(viewport={'width':viewport[0],'height':viewport[1]},color_scheme=theme,accept_downloads=True);p.on('pageerror',lambda e:report['pageErrors'].append(str(e)));started=time.monotonic()
 try:
  p.set_content(markup);p.evaluate('()=>{'+(uscript if use_user else script)+'}');p.evaluate('([p,t,n])=>makeFinal(p,t,"right",620,n)',[platform,theme,n]);fn(p);report['checks'].append({'name':name,'status':'passed','seconds':round(time.monotonic()-started,3)});print('PASS',name,flush=True)
 except Exception as e:report['checks'].append({'name':name,'status':'failed','error':str(e)});print('FAIL',name,str(e),flush=True)
 finally:p.close()
def bounds(p):
 d=p.evaluate('''()=>{const el=ui.root.querySelector('.modal'),r=el.getBoundingClientRect(),d=ui.root.querySelector('dialog'),f=ui.root.querySelector('.modal-foot'),b=ui.root.querySelector('.modal-body');const x=r.left+Math.min(20,r.width/2),y=r.top+Math.min(20,r.height/2);return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,w:innerWidth,h:innerHeight,topLayer:d.matches(':modal'),hit:document.elementFromPoint(x,y)?.id,bodyWidth:b.clientWidth,bodyScrollWidth:b.scrollWidth,foot:f.getBoundingClientRect().bottom,footerWidth:f.clientWidth,footerScrollWidth:f.scrollWidth}}''');assert d['topLayer'] and d['hit'] in ('ccn-root','ccn-native-root') and d['x']>=0 and d['y']>=0 and d['right']<=d['w']+1 and d['bottom']<=d['h']+1 and d['foot']<=d['bottom']+1 and d['bodyScrollWidth']<=d['bodyWidth']+1 and d['footerScrollWidth']<=d['footerWidth']+1,d
 return d
def modal(p):
 p.evaluate('window.scrollTo(0,500);ui.showMessage(fixture.nodes.n0)');before=p.evaluate('scrollY');d=bounds(p);p.screenshot(path=str(OUT/f'modal-{p.viewport_size["width"]}x{p.viewport_size["height"]}.png'));p.get_by_role('button',name='关闭',exact=True).click();assert p.evaluate('!ui.root.querySelector("dialog") && scrollY==='+str(before));
def settings(p):
 p.evaluate('ui.showSettings()');bounds(p);p.keyboard.press('Escape');assert p.evaluate('!ui.modal');p.evaluate('ui.showComparison(fixture.nodes.n0,[fixture.nodes.n1])');bounds(p);p.evaluate('ui.closeModal();ui.showBranch(Object.values(fixture.nodes))');bounds(p)
def export_page(p):
 p.evaluate('ui.showExport()');bounds(p);assert '12 条待导出消息' in p.locator('.ccn-export-summary').inner_text();p.screenshot(path=str(OUT/'export-dialog.png'));p.get_by_role('dialog').get_by_label('消息角色',exact=True).select_option('user');assert '6 条待导出消息' in p.locator('.ccn-export-summary').inner_text();p.get_by_role('dialog').get_by_label('消息角色',exact=True).select_option('');p.get_by_role('button',name='生成 Markdown 供复制').click();p.get_by_role('button',name='复制已生成文本').wait_for();p.evaluate('Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async s=>window.copied=s}})');p.get_by_role('button',name='复制已生成文本').click();p.wait_for_function('typeof window.copied==="string"');assert '测试提问' in p.evaluate('copied') and 'Synthetic answer 11' in p.evaluate('copied')
def downloaded(p):
 p.evaluate('ui.showExport()');
 for f in ['md','txt','html','json','docx','zip','svg','mmd','tree-md']:
  p.locator(f'[data-format="{f}"]').click()
  with p.expect_download(timeout=30000) as dl:p.get_by_role('button',name='生成并下载').click()
  d=dl.value;file=OUT/'samples'/d.suggested_filename;d.save_as(file);data=file.read_bytes();assert len(data)>100,(f,len(data));
  if f=='md':assert '测试提问' in data.decode() and 'missing.pdf' in data.decode()
  if f=='json':j=json.loads(data);assert j['format']=='ccn-conversation' and j['manifest']['selectedCount']==12
  if f=='docx':
   with zipfile.ZipFile(io.BytesIO(data)) as z:assert 'word/document.xml' in z.namelist() and '测试提问' in z.read('word/document.xml').decode()
  if f=='zip':
   with zipfile.ZipFile(io.BytesIO(data)) as z:assert 'manifest.json' in z.namelist() and json.loads(z.read('manifest.json'))['selectedCount']==12 and 'conversation.json' in z.namelist()
  p.get_by_role('button',name='生成并下载').wait_for();p.wait_for_function('!ui.root.querySelector(".modal-foot .primary").disabled');
def print_view(p):
 p.evaluate('''()=>{window.open=()=>({opener:null,location:{replace:u=>window.printURL=u},close:()=>{window.printClosed=true}});ui.showExport()}''');p.get_by_role('button',name='打印 PDF',exact=True).click();p.wait_for_function('!!window.printURL');s=p.evaluate('fetch(printURL).then(r=>r.text())');assert 'Synthetic answer 11' in s and '测试提问' in s and '<html' in s;(OUT/'samples/print-preview.html').write_text(s)
def cancel(p):
 p.evaluate('''()=>{window.created=0;const old=URL.createObjectURL;URL.createObjectURL=(x)=>{created++;return old.call(URL,x)};ui.showExport()}''');p.locator('[data-format="zip"]').click();p.get_by_role('button',name='生成并下载').click();p.get_by_role('button',name='取消任务').click();p.wait_for_function('ui.root.querySelector(".ccn-export-detail").textContent.includes("取消")');assert p.evaluate('created')==0

def logs(p):
 p.evaluate('''async()=>{await r.action('export',{format:'md',options:{scope:'current'},delivery:'prepare',secret:'DO_NOT_LOG_123'});r.errors.push({at:new Date().toISOString(),code:'token=DO_NOT_LOG_123'});r.lastNavigation={status:'verified',strategy:'native-direct',attempts:1,durationMs:100,nativeOutcome:'native-key-dispatched',nodeId:'DO_NOT_LOG_123'};await r.action('diagnostics')}''');bounds(p);d=p.evaluate('r.diagnostics()');assert d['schema']=='ccn-diagnostics-v2' and d['lastNavigation']['strategy']=='native-direct' and d['events'][-1]['category']=='export' and 'DO_NOT_LOG_123' not in json.dumps(d);p.get_by_label('日志筛选').select_option('export');p.screenshot(path=str(OUT/'diagnostics.png'))
 with p.expect_download() as dl:p.get_by_role('button',name='下载诊断 JSON').click()
 f=OUT/'samples/diagnostics.json';dl.value.save_as(f);assert 'DO_NOT_LOG_123' not in f.read_text();p.get_by_role('button',name='清空本页日志').click();p.wait_for_function('r.diagnostics().events.length===0 && r.diagnostics().errors.length===0');
def batch(p):
 p.evaluate('ui.showExport()');
 with p.expect_download(timeout=30000) as dl:p.get_by_role('button',name='批量导出本地缓存').click()
 d=dl.value;f=OUT/'samples/batch.zip';d.save_as(f)
 with zipfile.ZipFile(f) as z:assert 'batch-manifest.json' in z.namelist() and len(json.loads(z.read('batch-manifest.json'))['conversations'])==1
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('CCN_CHROMIUM','/usr/lib/chromium/chromium'),headless=True,args=['--no-sandbox']);report['browser']=b.version
 for wh,theme,platform in [((1504,750),'dark','extension'),((768,500),'light','extension'),((375,500),'dark','extension'),((310,480),'light','native'),((320,300),'dark','extension')]:test(b,f'top-layer modal bounds {wh} {theme} {platform}',modal,wh,theme,platform)
 test(b,'all primary dialogs and Escape',settings,(375,500));test(b,'export preview filter and clipboard delivery',export_page);test(b,'nine actual file downloads and ZIP/DOCX/JSON integrity',downloaded);test(b,'print preview HTML actual generator',print_view);test(b,'cancel large export before download',cancel,n=1000);test(b,'diagnostics privacy, JSON download, filter and clear',logs);test(b,'batch local cache ZIP',batch);test(b,'standalone userscript dialog and export UI',export_page,(768,500),use_user=True);b.close()
(OUT/'results.json').write_text(json.dumps(report,ensure_ascii=False,indent=2));sys.exit(0 if all(c['status']=='passed' for c in report['checks']) and not report['pageErrors'] else 1)
