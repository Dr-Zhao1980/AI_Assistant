import {readFile,stat,readdir,mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {assertChromiumUtf8} from './extension-encoding.mjs';
const base='dist/edge-extension';const manifest=JSON.parse(await readFile(base+'/manifest.json','utf8'));
const project=JSON.parse(await readFile('package.json','utf8'));
assert.equal(manifest.manifest_version,3);assert.equal(manifest.version,project.version);
assert.deepEqual(manifest.host_permissions,['https://chatgpt.com/*','https://chat.openai.com/*']);
assert.ok(!manifest.permissions.includes('<all_urls>'));assert.ok(!manifest.externally_connectable);
assert.equal(manifest.content_scripts[0].world,'MAIN');assert.equal(manifest.content_scripts[1].world,'ISOLATED');
const files=[manifest.background.service_worker,manifest.action.default_popup,manifest.options_page,manifest.side_panel.default_path,...manifest.content_scripts.flatMap(x=>x.js),...Object.values(manifest.icons)];
for(const file of files)assert.ok((await stat(base+'/'+file)).size>0,file);
for(const size of [16,32,48,128]){const bytes=await readFile(base+`/icons/icon-${size}.png`);assert.equal(bytes.readUInt32BE(16),size);assert.equal(bytes.readUInt32BE(20),size);}
const encoding=[];
for(const file of await readdir(base,{recursive:true}))if(/\.(?:js|json|html|css|svg)$/.test(file)){
 const bytes=await readFile(base+'/'+file);
 encoding.push({file:'edge-extension/'+file,...assertChromiumUtf8(bytes,file),sha256:createHash('sha256').update(bytes).digest('hex')});
 if(file.endsWith('.js'))execFileSync(process.execPath,['--check',base+'/'+file]);
}
const user=await readFile('dist/userscript/ChatGPT-Conversation-Navigator.user.js','utf8');assert.ok(user.startsWith('// ==UserScript=='));assert.ok(!/^\/\/\s*@require\b/m.test(user));assert.ok(/^\/\/\s*@updateURL\s+none$/m.test(user));assert.ok(user.includes('THIRD-PARTY LICENSES'));
const userBytes=await readFile('dist/userscript/ChatGPT-Conversation-Navigator.user.js');
encoding.push({file:'userscript/ChatGPT-Conversation-Navigator.user.js',...assertChromiumUtf8(userBytes,'userscript'),sha256:createHash('sha256').update(userBytes).digest('hex')});
execFileSync(process.execPath,['--check','dist/userscript/ChatGPT-Conversation-Navigator.user.js']);
assert.equal(user.match(/^\/\/\s*@version\s+(\S+)$/m)?.[1],project.version);
for(const html of ['popup.html','options.html','sidepanel.html']){const s=await readFile(base+'/'+html,'utf8');assert.ok(!/<script[^>]+src=["']https?:/i.test(s));for(const m of s.matchAll(/<script[^>]+src="([^"]+)"/g))assert.ok((await stat(base+'/'+m[1])).size>0);}
const report={checkedAt:new Date().toISOString(),projectVersion:project.version,manifestVersion:3,permissions:manifest.permissions,hostPermissions:manifest.host_permissions,scriptSyntax:'passed',chromiumUtf8:'passed',encoding,iconSizes:[16,32,48,128],userScriptStandalone:true,remoteScriptDependencies:false,licenseFilesPresent:true,notes:'Structural/package and Chromium UTF-8 source validation only; not an Edge store or real Edge installation test.'};
await mkdir('evidence',{recursive:true});await writeFile('evidence/distribution-validation.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
