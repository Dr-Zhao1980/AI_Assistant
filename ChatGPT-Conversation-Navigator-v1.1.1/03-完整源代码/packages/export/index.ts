import type { Conversation, ExportOptions } from '../core/types';
import { DEFAULT_EXPORT_OPTIONS, type ExportFormat, type ExportResult, assertNotCancelled, checkpoint, makeManifest, safeFilename, safeRaster, sanitizeConversation, selectNodes } from './shared';
import { buildMarkdown, buildText } from './text';
import { buildHTML } from './html';
import { buildDocx } from './word';
import { buildPNG } from './png';
import { buildTeX } from './tex';
import { buildCSV,buildXLSX } from './table';
import { buildEPUB } from './epub';
import { buildNotes } from './notes';
import { formulaWarnings } from './math-report';
import { buildMermaid, buildSVG, buildTreeMarkdown } from './tree';
import { createZip, type ZipEntry } from './zip';
export { selectNodes, DEFAULT_EXPORT_OPTIONS, safeFilename } from './shared';
export type { ExportFormat, ExportResult, ExportManifest } from './shared';
export { buildPrintHTML, openPrintView } from './html';
export { markdownToHTML, markdownToText } from './markdown';
export { collectResources } from './resources';
export type { ResourceBundle, ResourceOptions } from './resources';
import {embedResourceImages,type ResourceBundle} from './resources';

export type ExtendedExportOptions=ExportOptions&{resources?:ResourceBundle};
const MIME:Record<ExportFormat,string>={md:'text/markdown;charset=utf-8',txt:'text/plain;charset=utf-8',html:'text/html;charset=utf-8',json:'application/json;charset=utf-8',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',svg:'image/svg+xml;charset=utf-8',mmd:'text/plain;charset=utf-8','tree-md':'text/markdown;charset=utf-8',zip:'application/zip',png:'image/png',tex:'application/x-tex;charset=utf-8',csv:'text/csv;charset=utf-8',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',epub:'application/epub+zip',obsidian:'application/zip',notion:'application/zip'};

export async function exportConversation(conversation:Conversation,format:ExportFormat,options:ExtendedExportOptions=DEFAULT_EXPORT_OPTIONS):Promise<ExportResult>{
  const o={...DEFAULT_EXPORT_OPTIONS,...options};conversation=embedResourceImages(conversation,o.resources);assertNotCancelled(o);const nodes=selectNodes(conversation,o),manifest=makeManifest(conversation,nodes,o);let content:string|Blob;
  if(!Object.prototype.hasOwnProperty.call(MIME,format))throw new Error('不支持的导出格式');
  if(!nodes.length)throw new Error('所选范围没有可导出的消息，请调整分支、时间或角色筛选。');
  const json=()=>JSON.stringify({format:'ccn-conversation',version:1,exportedAt:manifest.exportedAt,selection:{scope:o.scope,nodeId:o.nodeId,selectedIds:o.selectedIds,roles:o.roles,from:o.from,to:o.to},conversation:sanitizeConversation(conversation,nodes,o),manifest},null,2);
  switch(format){
    case 'md':content=await buildMarkdown(conversation,nodes,o);break;
    case 'txt':content=await buildText(conversation,nodes,o);break;
    case 'html':content=await buildHTML(conversation,nodes,o);break;
    case 'docx':content=await buildDocx(conversation,nodes,o);break;
    case 'json':content=json();break;
    case 'png':content=await buildPNG(conversation,nodes,o);break;
    case 'tex':content=await buildTeX(conversation,nodes,o);break;
    case 'csv':content=await buildCSV(conversation,nodes,o);manifest.warnings.push('CSV 以 UTF-8 BOM 编码；以 =、+、-、@ 开头的单元格添加前置单引号，防止电子表格自动执行公式。');break;
    case 'xlsx':content=await buildXLSX(conversation,nodes,o);if(nodes.some(n=>n.content.length>32000||(n.reasoning?.length||0)>32000))manifest.warnings.push('超过 Excel 单元格容量的正文分为连续行，分段列记录顺序；内容未截断。');break;
    case 'epub':content=await buildEPUB(conversation,nodes,o);break;
    case 'obsidian':case 'notion':{const note=await buildNotes(conversation,nodes,o,format);content=note.blob??note.content;manifest.warnings.push(...note.warnings);break;}
    case 'svg':content=await buildSVG(conversation,nodes,o);if(nodes.length>2000)manifest.warnings.push('SVG 含全部选定节点，画布较大，建议用矢量编辑器缩放查看。');break;
    case 'mmd':content=await buildMermaid(conversation,nodes,o);break;
    case 'tree-md':content=await buildTreeMarkdown(conversation,nodes,o);break;
    case 'zip':{
      const entries:ZipEntry[]=[];
      for(const inner of ['md','txt','html','docx','svg','mmd','tree-md'] as const){await checkpoint(o,entries.length,10,'生成压缩包中的 '+inner,true);const result=await exportConversation(conversation,inner,o);entries.push({name:result.filename,data:result.blob});manifest.warnings.push(...result.warnings);}
      entries.push({name:'conversation.json',data:json()});
      const seen=new Map<string,string>();let imageIndex=0;
      for(const n of nodes)for(const a of n.attachments){const data=o.includeImages!==false?safeRaster(a.url):null;if(!data)continue;let name=seen.get(data);if(!name){const match=/^data:image\/(png|jpeg|webp|gif);base64,([\s\S]+)$/.exec(data)!;const bytes=Uint8Array.from(atob(match[2]),ch=>ch.charCodeAt(0));name=`resources/${String(++imageIndex).padStart(3,'0')}-${safeFilename(a.name||'image',match[1]==='jpeg'?'jpg':match[1])}`;seen.set(data,name);entries.push({name,data:bytes});}}
      if(o.resources){for(const resource of o.resources.files)entries.push({name:resource.path,data:resource.bytes});manifest.warnings.push(...o.resources.warnings);entries.push({name:'resources/resource-map.json',data:JSON.stringify(o.resources.records,null,2)});}
      entries.push({name:'manifest.json',data:JSON.stringify(manifest,null,2)});
      entries.push({name:'README.txt',data:'CCN 本地会话导出\n\nHTML 为可离线搜索、切换分支和打印的阅读文件。Word 是真实 Office Open XML。\nPDF：打开 HTML，点击“打印 / 保存为 PDF”，在浏览器打印对话框选择保存。\nJSON 可重新导入 CCN。manifest.json 记录获取状态与缺失资源。\nresources 包含已嵌入或用户明确请求下载且成功获取的附件；仅有链接不代表文件已保存。\n不包含插件本地数据库中的其他会话或登录凭据。'});
      content=await createZip(entries,o);break;
    }
  }
  if(['html','docx','png','epub'].includes(format))manifest.warnings.push(...await formulaWarnings(nodes,o,format==='docx'));
  manifest.warnings=[...new Set(manifest.warnings)];
  assertNotCancelled(o);const noteFormat=format==='obsidian'||format==='notion',mime=noteFormat&&o.packageAssets===false?'text/markdown;charset=utf-8':MIME[format],blob=content instanceof Blob?content:new Blob([content],{type:mime});
  await checkpoint(o,nodes.length,nodes.length,'导出完成',true);
  return {blob,filename:safeFilename(o.title||conversation.title,format==='tree-md'?'tree.md':noteFormat?(o.packageAssets===false?'md':'zip'):format),warnings:manifest.warnings,mime};
}

/** Batch uses one conversation per folder; content never crosses the supplied list. */
export async function exportBatch(conversations:Conversation[],options:ExtendedExportOptions=DEFAULT_EXPORT_OPTIONS):Promise<ExportResult>{
  if(!conversations.length)throw new Error('没有选中缓存会话。');
  const o={...DEFAULT_EXPORT_OPTIONS,...options},entries:ZipEntry[]=[],warnings:string[]=[],summaries:unknown[]=[];
  for(let i=0;i<conversations.length;i++){
    const conversation=conversations[i];await checkpoint(o,i,conversations.length,'批量导出会话',true);
    const prefix=`${String(i+1).padStart(3,'0')}-${safeFilename(conversation.title,'').replace(/\.$/,'')}`;
    for(const format of ['md','html','json'] as const){const result=await exportConversation(conversation,format,{...o,title:conversation.title});entries.push({name:`${prefix}/${format==='json'?'conversation.json':result.filename}`,data:result.blob});if(format==='json')warnings.push(...result.warnings.map(w=>`${conversation.title}：${w}`));}
    summaries.push({id:conversation.id,title:conversation.title,selectedCount:selectNodes(conversation,o).length,completeness:conversation.completeness});
  }
  entries.push({name:'batch-manifest.json',data:JSON.stringify({format:'ccn-batch-export',version:1,exportedAt:new Date().toISOString(),conversations:summaries,warnings},null,2)});
  const blob=await createZip(entries,o);return {blob,filename:safeFilename('CCN-批量会话-'+new Date().toISOString().slice(0,10),'zip'),warnings,mime:MIME.zip};
}
export function downloadExport(result:ExportResult):void {
  const url=URL.createObjectURL(result.blob),a=document.createElement('a');a.href=url;a.download=result.filename;a.rel='noopener';a.style.display='none';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60_000);
}
