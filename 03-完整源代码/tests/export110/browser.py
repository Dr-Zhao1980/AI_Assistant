from pathlib import Path
import os,shutil
import asyncio, base64, json, zipfile, io, struct
from playwright.async_api import async_playwright
ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'evidence/export110'; OUT.mkdir(exist_ok=True)
async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(executable_path=os.getenv('CCN_BROWSER_EXECUTABLE') or ('/tmp/chromium' if Path('/tmp/chromium').exists() else shutil.which('chromium') or shutil.which('google-chrome')),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
  page=await browser.new_page(viewport={'width':1280,'height':900},device_scale_factor=1)
  errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  await page.set_content('<!doctype html><meta charset="UTF-8"><h1>CCN export acceptance</h1>')
  await page.add_script_tag(path=str(OUT/'browser-test.js'))
  results=[]
  for fmt in ['html','md','txt','json','docx','png','tex','csv','xlsx','epub','obsidian','notion','svg','mmd','tree-md','zip']:
   try:
    r=await page.evaluate('''async fmt=>{const c=window.__export110.fixture110();const r=await window.__export110.exportConversation(c,fmt,{scope:'all',pngScale:2});let bin='';const b=new Uint8Array(await r.blob.arrayBuffer());for(let i=0;i<b.length;i+=32768)bin+=String.fromCharCode(...b.subarray(i,i+32768));return {data:btoa(bin),filename:r.filename,warnings:r.warnings};}''',fmt)
    path=OUT/('sample.'+('tree.md' if fmt=='tree-md' else fmt+'.zip' if fmt in ['obsidian','notion'] else fmt));path.write_bytes(base64.b64decode(r['data']));results.append({'format':fmt,'status':'passed','bytes':path.stat().st_size,'warnings':r['warnings']});print(fmt,path.stat().st_size,flush=True)
   except Exception as e: results.append({'format':fmt,'status':'failed','error':str(e)});print('FAIL',fmt,str(e)[:1000],flush=True)
  try:
   r=await page.evaluate('''async()=>{const c=window.__export110.fixture110();c.nodes.a1.content='复杂公式图片兼容：\\n\\n$$\\\\phantom{x}+y$$';const r=await window.__export110.exportConversation(c,'docx',{scope:'selected',selectedIds:['a1']});const b=new Uint8Array(await r.blob.arrayBuffer());return btoa(String.fromCharCode(...b));}''')
   (OUT/'formula-fallback.docx').write_bytes(base64.b64decode(r));results.append({'scenario':'docx-transparent-formula-fallback','status':'passed'})
  except Exception as e:results.append({'scenario':'docx-transparent-formula-fallback','status':'failed','error':str(e)});print('FAIL fallback',str(e),flush=True)
  # Test the exact Trusted Types restriction used by modern production pages.
  await page.set_content('<meta http-equiv="Content-Security-Policy" content="require-trusted-types-for \'script\'; trusted-types \'none\'">')
  await page.evaluate((OUT/'browser-test.js').read_text())
  for fmt in ['png','docx','epub']:
   try:
    size=await page.evaluate('''async fmt=>{const c=window.__export110.fixture110();if(fmt==='docx')c.nodes.a1.content='$$\\\\phantom{x}+y$$';const r=await window.__export110.exportConversation(c,fmt,{scope:'selected',selectedIds:['a1']});return r.blob.size;}''',fmt)
    results.append({'scenario':'strict-trusted-types-'+fmt,'status':'passed','bytes':size})
   except Exception as e:results.append({'scenario':'strict-trusted-types-'+fmt,'status':'failed','error':str(e)});print('FAIL CSP',fmt,str(e),flush=True)
  # Long PNG exceeds a single safe canvas tile; verify streaming output bounds.
  try:
   data=await page.evaluate('''async()=>{const c=window.__export110.fixture110();c.nodes.a1.content='完整长图起点\\n\\n'+('中文长图正文 **完整保留** $a^2+b^2=c^2$。\\n\\n'.repeat(150))+'完整长图终点';const r=await window.__export110.exportConversation(c,'png',{scope:'selected',selectedIds:['a1'],pngScale:2});const b=new Uint8Array(await r.blob.arrayBuffer());let s='';for(let i=0;i<b.length;i+=32768)s+=String.fromCharCode(...b.subarray(i,i+32768));return btoa(s);}''')
   raw=base64.b64decode(data);(OUT/'long-sample.png').write_bytes(raw);w,h=struct.unpack('>II',raw[16:24]);results.append({'scenario':'streamed-long-png','status':'passed' if h>4096 else 'failed','width':w,'height':h})
  except Exception as e:results.append({'scenario':'streamed-long-png','status':'failed','error':str(e)})
  await page.close()
  page=await browser.new_page(viewport={'width':1280,'height':900})
  page.on('pageerror',lambda e:errors.append(str(e)))
  await page.set_content('<meta charset="UTF-8">')
  await page.evaluate((OUT/'browser-test.js').read_text())
  html=await page.evaluate("()=>window.__export110.buildPrintHTML(window.__export110.fixture110(),{scope:'all'})")
  (OUT/'print.html').write_text(html)
  await page.set_content(html,wait_until='load');await page.evaluate('document.fonts.ready');await page.pdf(path=str(OUT/'sample.pdf'),format='A4',print_background=True)
  await page.screenshot(path=str(OUT/'print-preview.png'),full_page=True)
  math=await page.locator('.katex').count();fallback=await page.locator('.math-fallback').count();results.append({'scenario':'PDF-rendered','status':'passed' if math>=6 and fallback==0 else 'failed','katex':math,'fallback':fallback,'bytes':(OUT/'sample.pdf').stat().st_size})
  (OUT/'browser-results.json').write_text(json.dumps({'browser':await browser.version() if callable(browser.version) else browser.version,'results':results,'pageErrors':errors},ensure_ascii=False,indent=2))
  await browser.close()
asyncio.run(main())
