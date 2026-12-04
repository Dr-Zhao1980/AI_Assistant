from playwright.sync_api import sync_playwright
import json,pathlib,tempfile,time,sys,shutil
ROOT=pathlib.Path(__file__).resolve().parents[2]; OUT=ROOT/'evidence'/'compat-102'; OUT.mkdir(parents=True,exist_ok=True)
origin='http://localhost:8123'
def localize(s):
 return s.replace('"https://chatgpt.com", "https://chat.openai.com"','"https://chatgpt.com", "https://chat.openai.com", "http://localhost:8123"').replace("'https://chatgpt.com', 'https://chat.openai.com'","'https://chatgpt.com', 'https://chat.openai.com', 'http://localhost:8123'")
script=localize((ROOT/'dist/userscript/ChatGPT-Conversation-Navigator.user.js').read_text()); report={'checks':[],'errors':[],'real_login':False}
def html(id='demo',modern=True,n=14,reverse=False):
 blocks=[]
 for i in range(n):
  role='user' if i%2==0 else 'assistant'; text=('重复提问' if i%4==0 else '提问 '+str(i)) if role=='user' else '回答 '+str(i)
  if modern: blocks.append(f'<div data-turn-key="n{i}" class="message"><div data-chatgpt-search-unit-key="fallback-turn-{i}:0:{role}" data-chatgpt-search-message-ids="m{i}"><div data-content-search-unit-key="fallback-turn-{i}:0:{role}"><div {"data-user-message-bubble=\"true\"" if role=="user" else "data-markdown-text-style=\"assistant-message\""}>{text}</div></div></div></div>')
  else:blocks.append(f'<article class="message"><div data-message-author-role="{role}" data-message-id="m{i}" data-node-id="n{i}">{text}</div></article>')
 if reverse:blocks.reverse()
 body=''.join(blocks); body=body if reverse else f'<div data-chatgpt-conversation-selection-target="{id}" data-thread-find-target="conversation">{body}</div>'
 return f'<!doctype html><html><head><title>网页自动采集测试 - ChatGPT</title><style>body{{margin:0;font:16px system-ui}}#scroller{{height:720px;overflow:auto;{"display:flex;flex-direction:column-reverse;" if reverse else ""}}}.message{{min-height:180px;flex-shrink:0;margin:12px;padding:20px;box-sizing:border-box;background:#eee}}</style></head><body><main><div id="scroller" data-app-action-timeline-scroll role="region">{body}</div></main><form><div contenteditable="true">不应采集的输入框</div></form></body></html>'
def mapping(n=100,id='demo'):
 return {'id':id,'title':'结构化同步测试','current_node':f'n{n-1}','mapping':{f'n{i}':{'id':f'n{i}','parent':f'n{i-1}' if i else None,'children':[f'n{i+1}'] if i<n-1 else [],'message':{'id':f'm{i}','author':{'role':'user' if i%2==0 else 'assistant'},'content':{'parts':[f'提问 {i}' if i%2==0 else f'回答 {i}'],'content_type':'text'},'status':'finished_successfully'}} for i in range(n)}}
def run(ctx,platform,mode,reverse=False,modern=True):
 state={'auth':False,'calls':0}
 def route(r):
  u=r.request.url
  if '/api/auth/session' in u:return r.fulfill(json={'user':{'id':'synthetic-user'},'account':{'id':'synthetic-workspace'},'accessToken':'synthetic-token'})
  if '/backend-api/conversation/' in u:
   state['calls']+=1;state['auth']=r.request.headers.get('authorization')=='Bearer synthetic-token'
   return r.fulfill(json=mapping()) if mode=='full' else r.fulfill(status=503,body='unavailable')
  return r.fulfill(content_type='text/html',body=html(reverse=reverse,modern=modern))
 ctx.route(origin+'/**',route)
 if platform=='userscript':ctx.add_init_script(script=script)
 p=ctx.new_page();p.set_default_timeout(7000);p.on('pageerror',lambda e:report['errors'].append(str(e)));p.goto(origin+'/c/demo');p.locator('#ccn-root').wait_for(state='attached')
 get=lambda q:p.locator('#ccn-root '+q)
 p.wait_for_function("document.querySelector('#ccn-root')?.shadowRoot?.querySelectorAll('.item').length>=4")
 if mode=='full':
  p.wait_for_function("document.querySelector('#ccn-root')?.shadowRoot?.querySelector('.meta')?.textContent.includes('结构化目录已获取')");assert '100 条' in get('.footer').inner_text(),get('.footer').inner_text();assert state['calls']>=1 and state['auth']
 else:
  assert '14 条' in get('.footer').inner_text(),get('.footer').inner_text();row=get('.item').first;target=row.get_attribute('data-node-id');row.click();p.wait_for_function("document.querySelector('#ccn-root')?.shadowRoot?.querySelector('.status')?.textContent.includes('校验')",timeout=7000)
  assert p.evaluate("id=>{const e=[...document.querySelectorAll('[data-chatgpt-search-message-ids],[data-node-id]')].find(x=>[x.getAttribute('data-chatgpt-search-message-ids'),x.getAttribute('data-node-id')].includes(id));const r=e?.getBoundingClientRect();return r&&r.top>=-10&&r.top<720}",target),target
  p.evaluate("""()=>{const e=document.createElement('div');e.className='message';e.innerHTML='<div data-content-search-unit-key="fallback-turn-14:0:user" data-chatgpt-search-message-ids="m100"><div data-user-message-bubble="true">新发送的问题</div></div>';(document.querySelector('[data-thread-find-target="conversation"]')||document.querySelector('#scroller')).append(e);} """)
  p.wait_for_function("document.querySelector('#ccn-root')?.shadowRoot?.querySelector('.footer')?.textContent.includes('15 条')")
  p.get_by_role('textbox',name='搜索对话').fill('新发送的问题');p.wait_for_function("document.querySelector('#ccn-root')?.shadowRoot?.querySelectorAll('.item').length===1");assert '新发送的问题' in get('.item').inner_text()
 p.screenshot(path=str(OUT/f'{platform}-{mode}-{reverse}-{modern}.png'));p.close()
def check(name,fn):
 t=time.time()
 try:fn();report['checks'].append({'name':name,'status':'passed','seconds':round(time.time()-t,2)});print('PASS',name,flush=True)
 except Exception as e:report['checks'].append({'name':name,'status':'failed','error':str(e)});print('FAIL',name,str(e),flush=True)
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/lib/chromium/chromium',headless=True,args=['--no-sandbox']);report['browser']=b.version
 for mode,rev,modern in [('partial',False,True),('partial',True,True),('full',False,True),('partial',False,False)]:
  ctx=b.new_context(viewport={'width':1400,'height':900});check(f'userscript {mode} reverse={rev} modern={modern}',lambda:run(ctx,'userscript',mode,rev,modern));ctx.close()
 b.close()
 with tempfile.TemporaryDirectory() as profile:
  ext=str(pathlib.Path(profile)/'extension');shutil.copytree(ROOT/'dist/edge-extension',ext)
  mf=pathlib.Path(ext)/'manifest.json';m=json.loads(mf.read_text());m['host_permissions'].append('http://localhost/*');
  for cs in m['content_scripts']:cs['matches'].append('http://localhost/*')
  mf.write_text(json.dumps(m))
  for js in pathlib.Path(ext).glob('*.js'):js.write_text(localize(js.read_text()))
  ctx=p.chromium.launch_persistent_context(str(pathlib.Path(profile)/'browser'),executable_path='/usr/lib/chromium/chromium',headless=True,ignore_default_args=['--disable-extensions'],args=['--no-sandbox','--disable-extensions-except='+ext,'--load-extension='+ext],viewport={'width':1400,'height':900});check('unpacked Chromium extension modern DOM',lambda:run(ctx,'extension','partial'));ctx.close()
(OUT/'results.json').write_text(json.dumps(report,ensure_ascii=False,indent=2));print(json.dumps(report,ensure_ascii=False,indent=2));sys.exit(0 if len(report['checks'])==5 and all(c['status']=='passed' for c in report['checks']) and not report['errors'] else 1)
