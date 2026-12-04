from pathlib import Path
import os,shutil
import asyncio,base64,json,zipfile
from playwright.async_api import async_playwright
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'evidence/export110'
async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(executable_path=os.getenv('CCN_BROWSER_EXECUTABLE') or ('/tmp/chromium' if Path('/tmp/chromium').exists() else shutil.which('chromium') or shutil.which('google-chrome')),headless=True,args=['--no-sandbox','--disable-dev-shm-usage']);page=await browser.new_page()
  await page.set_content('<meta http-equiv="Content-Security-Policy" content="require-trusted-types-for \'script\'; trusted-types \'none\'">')
  await page.evaluate((OUT/'browser-test.js').read_text())
  result=await page.evaluate('''async()=>{
   const wrap=(id,color)=>{const el=document.createElement('article');el.setAttribute('data-message-id',id);const cv=document.createElement('canvas');cv.width=48;cv.height=32;const ctx=cv.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,48,32);el.append(cv);document.body.append(el);return el;};
   const selected=wrap('a1','#1b957a'),unrelated=wrap('a2','#d33');
   const imageCanvas=document.createElement('canvas');imageCanvas.width=24;imageCanvas.height=24;imageCanvas.getContext('2d').fillRect(2,2,20,20);const img=document.createElement('img');img.alt='已加载图片';img.src=imageCanvas.toDataURL();selected.append(img);await img.decode();
   const ambiguous=document.createElement('section');ambiguous.setAttribute('data-chatgpt-search-message-ids','["a1","a2"]');const other=document.createElement('canvas');other.width=100;other.height=10;ambiguous.append(other);document.body.append(ambiguous);
   const c=window.__export110.fixture110(),before=JSON.stringify(c);const options={scope:'selected',selectedIds:['a1']};const resources=await window.__export110.collectResources(c,options,{explicitConsent:true});
   const r=await window.__export110.exportConversation(c,'obsidian',{...options,resources,packageAssets:true});const bytes=new Uint8Array(await r.blob.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));
   return {zip:btoa(binary),files:resources.files.map(f=>({path:f.path,bytes:f.bytes.length,mime:f.mime})),records:resources.records,unmodified:before===JSON.stringify(c),scrollY:window.scrollY};
  }''')
  (OUT/'images-canvas-obsidian.zip').write_bytes(base64.b64decode(result.pop('zip')))
  assert result['unmodified'] and len(result['files'])==2 and all(r['nodeId']=='a1' for r in result['records']) and result['scrollY']==0
  with zipfile.ZipFile(OUT/'images-canvas-obsidian.zip') as z:
   md=z.read(next(n for n in z.namelist() if n.endswith('.md'))).decode();assert len([n for n in z.namelist() if n.startswith('images/')])==2
   assert 'images/' in md
  result['status']='passed';(OUT/'resources-results.json').write_text(json.dumps(result,ensure_ascii=False,indent=2));print(json.dumps(result,ensure_ascii=False));await browser.close()
asyncio.run(main())
