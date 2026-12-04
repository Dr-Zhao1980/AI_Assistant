import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { makeExportFixture } from './fixtures/export-fixture';
import { exportConversation, buildPrintHTML } from '../packages/export';
import type { ExportFormat } from '../packages/export';
const output=resolve('evidence/export-samples');await mkdir(output,{recursive:true});const c=makeExportFixture();const records=[];
for(const format of ['md','txt','html','json','docx','svg','mmd','tree-md','zip'] as ExportFormat[]){const r=await exportConversation(c,format,{scope:'all',title:'CCN-导出示例',toc:true,timestamps:true});const name=r.filename.replace('CCN-导出示例','CCN-export-sample');await writeFile(resolve(output,name),new Uint8Array(await r.blob.arrayBuffer()));records.push({format,name,size:r.blob.size,warnings:r.warnings});}
await writeFile(resolve(output,'CCN-print-sample.html'),await buildPrintHTML(c,{scope:'all',title:'CCN 导出示例：定位误差与分支记录',toc:true,timestamps:true}));
await writeFile(resolve(output,'samples-manifest.json'),JSON.stringify({synthetic:true,conversationId:c.id,nodeCount:Object.values(c.nodes).filter(n=>!n.hidden).length,records},null,2));
console.log(JSON.stringify(records.map(r=>({format:r.format,file:r.name,bytes:r.size})),null,2));
