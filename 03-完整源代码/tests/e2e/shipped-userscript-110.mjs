/** Runs the exact distributable .user.js, with synthetic same-origin HTTP. */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { launchChromium } from './browser-runtime.mjs';
import { makeFixture, addBranch, mockHTML } from '../fixtures/mock-chat.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const out=path.join(root,'evidence/v110/shipped-userscript');await mkdir(out,{recursive:true});
const source=await readFile(path.join(root,'dist/userscript/ChatGPT-Conversation-Navigator.user.js'),'utf8');
const browser=await launchChromium();
const context=await browser.newContext({viewport:{width:1440,height:900},locale:'zh-CN',acceptDownloads:true});
const report={browser:browser.version(),scope:'Exact standalone userscript bundle in Chromium; synthetic ChatGPT responses, no Tampermonkey manager or logged-in website.',bundleSha256:createHash('sha256').update(source).digest('hex'),checks:[],pageErrors:[]};
const fixture=addBranch(makeFixture(80));
await context.route('https://chatgpt.com/**',route=>{const url=new URL(route.request().url());
 if(url.pathname==='/api/auth/session')return route.fulfill({json:{user:{id:'distribution-test-user'},account:{id:'synthetic-workspace'},accessToken:'SYNTHETIC-TEST-TOKEN'}});
 if(url.pathname.startsWith('/backend-api/accounts/'))return route.fulfill({json:{accounts:{}}});
 if(url.pathname.startsWith('/backend-api/conversation/'))return route.fulfill({json:fixture});
 return route.fulfill({contentType:'text/html',body:mockHTML()});
});
await context.addInitScript({content:'if(location.hostname==="chatgpt.com"){'+source+'\n}'});
const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>report.pageErrors.push(e.message));
const check=async(name,fn)=>{const at=Date.now();try{const detail=await fn();report.checks.push({name,status:'passed',ms:Date.now()-at,detail});console.log('PASS',name)}catch(e){report.checks.push({name,status:'failed',error:String(e)});throw e}};
try{
 await check('Standalone built file initializes once and captures complete hidden branches',async()=>{
  await page.goto('https://chatgpt.com/c/demo');await page.waitForFunction(()=>document.querySelector('[data-ccn-root]')?.shadowRoot?.querySelector('.meta')?.textContent?.includes('结构化'));
  assert.equal(await page.locator('[data-ccn-root]').count(),1);assert.match(await page.locator('[data-ccn-root] .footer').innerText(),/2 条路径/);return{branchPaths:2};
 });
 await check('Built three-mode switch persists through real browser reload',async()=>{
  await page.getByRole('button',{name:'时间轴',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[data-ccn-root]')?.getAttribute('data-display-mode')==='timeline');
  await page.reload();await page.waitForFunction(()=>document.querySelector('[data-ccn-root]')?.getAttribute('data-display-mode')==='timeline');
  await page.getByRole('button',{name:'收起为胶囊',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[data-ccn-root]')?.getAttribute('data-display-mode')==='minimized');
  await page.keyboard.press('Alt+Shift+Digit2');await page.waitForFunction(()=>document.querySelector('[data-ccn-root]')?.getAttribute('data-display-mode')==='expanded');return{modes:3,persistent:true};
 });
 await check('Built export center uses native top-layer dialog and exposes 17 formats',async()=>{
  await page.waitForFunction(()=>document.querySelector('[data-ccn-root]')?.shadowRoot?.querySelector('.meta')?.textContent?.includes('结构化'));
  await page.getByRole('button',{name:'导出中心',exact:true}).click();assert.equal(await page.locator('[data-ccn-root] dialog').evaluate(e=>e.matches(':modal')),true);
  assert.equal(await page.locator('[data-ccn-root] [data-format]').count(),17);await page.screenshot({path:path.join(out,'export-center.png')});return{topLayer:true,formats:17};
 });
 await check('Built CSV exporter produces an actual UTF-8 BOM download with Chinese text',async()=>{
  await page.locator('[data-format="csv"]').click();const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'生成并下载',exact:true}).click()]);
  const file=path.join(out,'built-export.csv');await download.saveAs(file);const bytes=await readFile(file);assert.equal(bytes.subarray(0,3).toString('hex'),'efbbbf');assert.match(bytes.toString('utf8'),/序号/);assert.match(bytes.toString('utf8'),/分支/);await page.getByRole('button',{name:'关闭',exact:true}).click();return{bytes:bytes.length};
 });
 await check('Built cache and compressed backup preserve bookmarks and both branch endpoints',async()=>{
  await page.locator('[data-ccn-root] .item').first().getByRole('button',{name:'收藏消息',exact:true}).click();
  await page.getByRole('button',{name:'缓存与历史',exact:true}).click();const waiting=page.waitForEvent('download');await page.getByRole('button',{name:'导出完整备份',exact:true}).click();const download=await waiting;await download.saveAs(path.join(out,'built-cache.json'));
  const backup=JSON.parse(await readFile(path.join(out,'built-cache.json'),'utf8'));assert.equal(backup.conversations.length,1);const c=backup.conversations[0];assert.ok(c.nodes.n79&&c.nodes['edited-answer']);assert.ok(Object.values(c.nodes).some(n=>n.bookmark));
  const waiting2=page.waitForEvent('download');await page.getByRole('button',{name:'导出压缩备份',exact:true}).click();const compressedDownload=await waiting2;await compressedDownload.saveAs(path.join(out,'built-cache.compressed.json'));const compressed=JSON.parse(await readFile(path.join(out,'built-cache.compressed.json'),'utf8'));assert.equal(compressed.format,'ccn-backup-gzip');await page.getByRole('button',{name:'关闭',exact:true}).click();return{nodes:Object.keys(c.nodes).length,bookmark:true,compression:compressed.format};
 });
 await check('Repeated injection keeps a single runtime and DOM owner',async()=>{
  await page.evaluate(source);await page.waitForTimeout(250);assert.equal(await page.locator('[data-ccn-root]').count(),1);return{rootCount:1};
 });
 assert.deepEqual(report.pageErrors,[]);report.passed=true;
}catch(e){report.passed=false;report.failure=String(e);console.error(e)}finally{
 report.finishedAt=new Date().toISOString();await writeFile(path.join(out,'results.json'),JSON.stringify(report,null,2));await context.close();await browser.close();
}
if(!report.passed)process.exitCode=1;
