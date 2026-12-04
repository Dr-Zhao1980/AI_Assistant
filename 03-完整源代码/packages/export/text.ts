import type { Conversation, MessageNode, ExportOptions } from '../core/types';
import { checkpoint, cleanContent, closeOpenFence, dateLabel, headline, makeManifest, nodeAnchor, ROLE_LABELS } from './shared';
import { markdownToText } from './markdown';
import { safeLink } from './shared';

export async function buildMarkdown(c:Conversation,nodes:MessageNode[],o:ExportOptions):Promise<string>{
  const manifest=makeManifest(c,nodes,o);const output=[`# ${(o.title||c.title).replace(/[\r\n]/g,' ')}`,`\n导出范围：${o.scope}；已获取 ${nodes.length} 条消息；数据状态：${c.completeness==='complete'?'结构化会话数据':'部分已获取'}。\n`];
  for(const w of manifest.warnings)output.push(`> ${w}\n`);
  if(o.scope==='all'||o.scope==='subtree')output.push('本文件按树的深度优先顺序列出消息；共同祖先只出现一次，分支开头用父节点链接指回共享前缀。\n');
  if(o.toc!==false){output.push('## 目录\n');nodes.forEach((n,i)=>output.push(`- [${headline(n,i).replace(/[\[\]]/g,'')}](#${nodeAnchor(n.id)})`));output.push('\n---\n');}
  const selected=new Set(nodes.map(n=>n.id)),active=new Set(c.activePath);
  for(let i=0;i<nodes.length;i++){
    const n=nodes[i];await checkpoint(o,i,nodes.length,'生成 Markdown');
    output.push(`<a id="${nodeAnchor(n.id)}"></a>\n\n## ${headline(n,i).replace(/[\r\n]/g,' ')}\n`);
    if(o.timestamps!==false)output.push(`时间：${dateLabel(n.createdAt)}\n`);
    if((o.scope==='all'||o.scope==='subtree')&&n.parentId&&selected.has(n.parentId))output.push(`父节点：[${n.parentId.replace(/[\[\]]/g,'')}](#${nodeAnchor(n.parentId)})${active.has(n.id)?'；当前分支':''}\n`);
    output.push(n.status==='unavailable'?'[原消息内容不可用]\n':closeOpenFence(cleanContent(n,o))+'\n');
    if(n.status==='streaming'||n.status==='temporary')output.push('> 此消息尚未完成或未获服务端确认，当前导出为快照。\n');
    if(n.note)output.push(`\n> 本地备注：${n.note.replace(/\n/g,'\n> ')}\n`);
    for(const a of n.attachments){const url=safeLink(a.url);output.push(`\n- 附件：${a.name.replace(/[\r\n\[\]]/g,' ')}${url?' ([原始链接](<'+url+'>))':''} — ${a.available?'链接/元数据；未附带原文件':'文件内容不可用'}\n`);}
    output.push('\n---\n');
  }
  await checkpoint(o,nodes.length,nodes.length,'Markdown 已完成',true);return output.join('\n');
}
export async function buildText(c:Conversation,nodes:MessageNode[],o:ExportOptions):Promise<string>{
  const manifest=makeManifest(c,nodes,o);const out=[o.title||c.title,`导出消息 ${nodes.length} 条；${c.completeness==='complete'?'结构化数据':'部分已获取'}`, ...manifest.warnings,''];
  const active=new Set(c.activePath);
  for(let i=0;i<nodes.length;i++){const n=nodes[i];await checkpoint(o,i,nodes.length,'生成 TXT');out.push(`=== ${i+1}. ${ROLE_LABELS[n.role]}${active.has(n.id)?' [当前分支]':''} ===`);if(o.timestamps!==false)out.push(dateLabel(n.createdAt));if(o.scope==='all'||o.scope==='subtree')out.push(`节点：${n.id}；父节点：${n.parentId??'无'}`);out.push(n.status==='unavailable'?'[原消息内容不可用]':markdownToText(cleanContent(n,o)));if(n.note)out.push('本地备注：'+n.note);for(const a of n.attachments)out.push(`[附件：${a.name}；${safeLink(a.url)??'文件内容不可用'}]`);out.push('');}
  await checkpoint(o,nodes.length,nodes.length,'TXT 已完成',true);return out.join('\n');
}
