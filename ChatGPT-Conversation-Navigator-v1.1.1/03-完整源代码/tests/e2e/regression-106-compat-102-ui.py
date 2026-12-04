"""Actual bundled runtime and UI on an in-memory DOM with isolated store/bridge stubs.
This verifies the DOM-only fallback without any network or extension permission bypass."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import json,time,sys
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'evidence/final-106/regression-compat';OUT.mkdir(parents=True,exist_ok=True)
report={'checks':[],'page_errors':[],'scope':'actual runtime/UI; mock store and page bridge; no URL navigation'}
forbidden='void __ccn102_runtime.startRuntime("extension");})();'
base=(ROOT/'dist/edge-extension/content.js').read_text()
assert base.count(forbidden)==1
harness='''
if(!crypto.randomUUID)Object.defineProperty(crypto,'randomUUID',{value:()=>Array.from(crypto.getRandomValues(new Uint32Array(4)),x=>x.toString(16)).join('-')});
__ccn102_bridge.PageBridge=class {on(){return ()=>{}} post(){} hello(){} async request(){return false} destroy(){}};
const mockStore={ready:async()=>{},getSetting:async(k,fallback)=>({...fallback,persistence:false}),setSetting:async()=>{},close(){}};
window.testRuntime=new __ccn102_runtime.NavigatorRuntime('userscript',mockStore);window.testStart=testRuntime.start();})();'''
script=base.replace(forbidden,harness)
def fixture(assistant=False):
 rows=[]
 for i in range(20):
  role='assistant' if assistant or i%2 else 'user';text=f'消息 {i} 独特文本';rows.append(f'<article style="height:180px;padding:20px"><div data-content-search-unit-key="fallback-turn-{i}:0:{role}" data-chatgpt-search-message-ids="m{i}">{text}</div></article>')
 return '<style>body{margin:0}#scroll{height:650px;width:800px;overflow:auto}</style><main><div id="scroll" data-app-action-timeline-scroll role="region">'+''.join(rows)+'</div></main>'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/usr/lib/chromium/chromium',headless=True,args=['--no-sandbox']);report['browser']=b.version
 for assistant in (False,True):
  page=b.new_page(viewport={'width':1400,'height':900});page.on('pageerror',lambda e:report['page_errors'].append(str(e)));t=time.time();name='assistant-only mounted fallback' if assistant else 'mixed DOM: auto outline, actual click, role filter and search'
  try:
   page.set_content(fixture(assistant));page.evaluate(script);page.evaluate('testStart');page.locator('#ccn-root .item').first.wait_for();assert '20 条' in page.locator('#ccn-root .footer').inner_text();assert '分支待确认' in page.locator('#ccn-root .footer').inner_text();target='m10';item=page.locator('#ccn-root .item[data-node-id="'+target+'"]');item.click();page.wait_for_function("document.querySelector('#ccn-root').shadowRoot.querySelector('.status').textContent.includes('已定位并校验')",timeout=4000);assert -8<=page.locator('[data-chatgpt-search-message-ids="m10"]').evaluate('(e)=>e.getBoundingClientRect().top')<638
   page.locator('#ccn-root select[aria-label="消息角色"]').select_option('assistant');page.wait_for_function("document.querySelector('#ccn-root').shadowRoot.querySelectorAll('.item').length>0");page.locator('#ccn-root input[aria-label="搜索对话"]').fill('消息 11 独特文本');page.wait_for_function("Array.from(document.querySelector('#ccn-root').shadowRoot.querySelectorAll('.item')).some(e=>e.dataset.nodeId==='m11')");page.locator('#ccn-root .item[data-node-id="m11"]').click();page.wait_for_function("document.querySelector('#ccn-root').shadowRoot.querySelector('.status').textContent.includes('已定位并校验')",timeout=4000)
   page.screenshot(path=str(OUT/f'ui-{assistant}.png'));report['checks'].append({'name':name,'status':'passed','seconds':round(time.time()-t,3)});print('PASS',name,flush=True)
  except Exception as e:report['checks'].append({'name':name,'status':'failed','error':str(e)});print('FAIL',name,str(e),flush=True)
  finally:page.close()
 b.close()
(OUT/'ui-results.json').write_text(json.dumps(report,ensure_ascii=False,indent=2));print(json.dumps(report,ensure_ascii=False,indent=2));sys.exit(0 if all(c['status']=='passed' for c in report['checks']) and not report['page_errors'] else 1)
