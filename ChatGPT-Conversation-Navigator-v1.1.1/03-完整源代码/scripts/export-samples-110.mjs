/** Generate the synthetic v1.1.0 acceptance files. No account or network data. */
import {build} from 'esbuild';
import {mkdir} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
process.chdir(root);await mkdir('evidence/export110',{recursive:true});
await build({entryPoints:['tests/export110/browser-entry.ts'],outfile:'evidence/export110/browser-test.js',bundle:true,format:'iife',platform:'browser',target:'chrome116',charset:'ascii'});
const python=process.env.CCN_PYTHON||process.env.CODEX_PRIMARY_RUNTIME_PYTHON||(process.platform==='win32'?'python':'python3');
for(const script of ['tests/export110/browser.py','tests/export110/resources-browser.py']){
 const result=spawnSync(python,[script],{cwd:root,stdio:'inherit',env:{...process.env,CCN_BROWSER_EXECUTABLE:process.env.CCN_BROWSER_EXECUTABLE||process.env.CCN_CHROMIUM_PATH||process.env.CCN_CHROMIUM||''}});
 if(result.error)throw result.error;if(result.status!==0)process.exit(result.status||1);
}
console.log('Export samples regenerated under evidence/export110. See browser-results.json and resources-results.json.');
