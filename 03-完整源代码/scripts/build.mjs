import {build} from 'esbuild';
import {mkdir,readFile,writeFile,copyFile,cp,rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');process.chdir(root);
const {version}=JSON.parse(await readFile('package.json','utf8'));
// Chromium rejects Unicode noncharacters in source files; keep string escapes.
// The final byte validator also covers regex literals and retained comments.
execFileSync(process.execPath,['scripts/embed-katex.mjs'],{stdio:'inherit'});
execFileSync(process.execPath,['scripts/collect-licenses.mjs'],{stdio:'inherit'});
const out='dist/edge-extension';await mkdir(out,{recursive:true});await mkdir('dist/userscript',{recursive:true});
const common={bundle:true,format:'iife',target:['chrome116'],platform:'browser',minify:true,legalComments:'eof',charset:'ascii',logLevel:'warning'};
await Promise.all(['page','content','background','popup','sidepanel','options'].map(name=>build({...common,entryPoints:[`apps/edge-extension/${name}.ts`],outfile:`${out}/${name}.js`,...(name==='background'?{format:'esm'}:{})})));
for(const file of ['manifest.json','popup.html','options.html','sidepanel.html','pages.css'])await copyFile('apps/edge-extension/'+file,out+'/'+file);
await cp('assets/icons',out+'/icons',{recursive:true});
await cp('licenses',out+'/licenses',{recursive:true});
for(const file of ['LICENSE','THIRD_PARTY_NOTICES.md','LICENSES.json'])await copyFile(file,out+'/'+file);
const icon=await readFile('assets/icons/icon-48.png');
const header=`// ==UserScript==\n// @name         ChatGPT Conversation Navigator\n// @namespace    https://ccn.local/conversation-navigator\n// @version      ${version}\n// @description  超长对话导航、分支历史、本地缓存、搜索与多格式导出。\n// @author       CCN contributors\n// @license      MIT\n// @match        https://chatgpt.com/*\n// @match        https://chat.openai.com/*\n// @run-at       document-start\n// @noframes\n// @grant        unsafeWindow\n// @grant        GM_registerMenuCommand\n// @sandbox      JavaScript\n// @icon         data:image/png;base64,${icon.toString('base64')}\n// @updateURL    none\n// @downloadURL  none\n// ==/UserScript==`;
const inventory=JSON.parse(await readFile('LICENSES.json','utf8'));
const licensePaths=['LICENSE',...inventory.components.flatMap(c=>c.licenseFiles.map(x=>x.path)),'licenses/katex-fonts/OFL-1.1.txt'];
const licenseText=(await Promise.all([...new Set(licensePaths)].map(async p=>'\n===== '+p+' =====\n'+await readFile(p,'utf8')))).join('\n').replaceAll('*/','* /');
await build({...common,entryPoints:['apps/userscript/main.ts'],outfile:'dist/userscript/ChatGPT-Conversation-Navigator.user.js',banner:{js:header},footer:{js:'/*\nTHIRD-PARTY LICENSES\n'+licenseText+'\n*/'}});
const files=await import('node:fs/promises');const outputs={};for(const name of ['page','content','background','popup','sidepanel','options'])outputs[name+'.js']=(await files.stat(out+'/'+name+'.js')).size;outputs.userscript=(await files.stat('dist/userscript/ChatGPT-Conversation-Navigator.user.js')).size;
console.log('Built both distributions:',JSON.stringify(outputs));

// A successful build must also pass Chromium-compatible source validation.
execFileSync(process.execPath,['scripts/verify-dist.mjs'],{stdio:'inherit'});
