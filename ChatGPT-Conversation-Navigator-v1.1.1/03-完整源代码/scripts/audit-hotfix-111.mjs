import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const base=JSON.parse(await readFile(path.join(root,'scripts/hotfix-baseline-111.json'),'utf8'));
const sha=x=>createHash('sha256').update(x).digest('hex');const checks=[];
for(const f of base.files){const actual=sha(await readFile(path.join(root,f.path)));checks.push({...f,actual,unchanged:actual===f.sha256});}
for(const b of base.blocks){const text=await readFile(path.join(root,b.path),'utf8');const start=b.start?text.indexOf(b.start):0;const end=b.end?text.indexOf(b.end,start+(b.start?.length||0)):text.length;if(start<0||end<start)throw Error('Missing protected block: '+b.name);let value=text.slice(start,end);if(b.normalize)value=value.replace(...b.normalize);const actual=sha(value);checks.push({...b,actual,unchanged:actual===b.sha256});}
const report={version:'1.1.1',baseline:base.baseline,baselineArchiveSha256:base.baselineArchiveSha256,changedNativeDiscovery:true,checks,passed:checks.every(c=>c.unchanged)};
await mkdir(path.join(root,'evidence/v111'),{recursive:true});await writeFile(path.join(root,'evidence/v111/protected-audit.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,checks:checks.length,failed:checks.filter(x=>!x.unchanged)}));if(!report.passed)process.exitCode=1;
