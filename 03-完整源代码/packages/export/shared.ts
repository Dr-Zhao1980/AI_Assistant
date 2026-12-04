import type { Conversation, MessageNode, ExportOptions } from '../core/types';

export type ExportFormat = 'md' | 'txt' | 'html' | 'json' | 'docx' | 'svg' | 'mmd' | 'tree-md' | 'zip' | 'png' | 'tex' | 'csv' | 'xlsx' | 'epub' | 'obsidian' | 'notion';
export interface ExportResult { blob: Blob; filename: string; warnings: string[]; mime: string; }
export interface ExportManifest {
  format: 'ccn-export-manifest'; version: 1; conversationId: string; title: string;
  exportedAt: string; completeness: Conversation['completeness']; selectedCount: number;
  sourceCount: number; scope: ExportOptions['scope']; warnings: string[];
  resources: { nodeId: string; id: string; name: string; kind: string; status: 'embedded' | 'link-only' | 'unavailable'; url?: string }[];
}
export const DEFAULT_EXPORT_OPTIONS: ExportOptions = { scope:'current', timestamps:true, includeCode:true, includeImages:true, toc:true, pageSize:'A4', theme:'light' };
export const ROLE_LABELS: Record<string,string> = { user:'用户', assistant:'AI 回复', tool:'公开工具结果', structural:'结构节点' };
export function escapeHTML(value: unknown): string { return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!)); }
export function safeFilename(value: string, extension: string): string {
  const base = value.normalize('NFC').replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g,'_').replace(/[. ]+$/,'').trim().slice(0,120) || 'ChatGPT-Conversation';
  return `${/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(base) ? '_'+base : base}.${extension}`;
}
export function safeLink(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 8192 || /[\u0000-\u0020\u007f]/.test(value)) return null;
  if (/^#[a-z\d_.:-]+$/i.test(value)) return value;
  try { const u = new URL(value); if (![...u.searchParams.keys()].every(k=>!/token|secret|auth|signature|credential|^sig$|^key$|^x-amz-|^x-goog-|^sv$|^se$|^sp$/i.test(k))) return null; return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password ? u.href : null; } catch { return null; }
}
export function safeRaster(value: unknown): string | null {
  if(typeof value!=='string'||value.length>16*1024*1024)return null;
  const m=/^(data:image\/(?:png|jpeg|webp|gif);base64,)([a-zA-Z\d+/=\r\n]+)$/.exec(value);if(!m)return null;
  const data=m[2].replace(/[\r\n]/g,'');if(!/^[a-zA-Z\d+/]+={0,2}$/.test(data)||data.length%4===1||(data.includes('=')&&data.length%4!==0))return null;
  return m[1]+data;
}
export function assertNotCancelled(options: ExportOptions): void { if (options.signal?.aborted) throw new DOMException('导出已取消', 'AbortError'); }
export async function checkpoint(options: ExportOptions, completed: number, total: number, stage: string, force=false): Promise<void> {
  assertNotCancelled(options); options.onProgress?.(completed,total,stage);
  if (force || completed % 32 === 0) { await new Promise<void>(resolve => setTimeout(resolve,0)); assertNotCancelled(options); }
}
export function nodeOrder(conversation: Conversation): string[] {
  const nodes=conversation.nodes, seen=new Set<string>(), ordered:string[]=[];
  const roots=Object.keys(nodes).filter(id=>!nodes[id].parentId || !nodes[nodes[id].parentId!]);
  const stack=roots.slice().reverse();
  function visitStack() { while(stack.length) { const id=stack.pop()!; if(seen.has(id)||!nodes[id])continue; seen.add(id); ordered.push(id); const children=nodes[id].children.filter(x=>nodes[x]); for(let i=children.length-1;i>=0;i--)stack.push(children[i]); } }
  visitStack(); for(const id of Object.keys(nodes)) { if(!seen.has(id)){stack.push(id);visitStack();} }
  return ordered;
}
export function visibleNode(node: MessageNode | undefined): node is MessageNode { return !!node && !node.hidden && ['user','assistant','tool'].includes(node.role); }
export function selectNodes(conversation: Conversation, options: ExportOptions = DEFAULT_EXPORT_OPTIONS): MessageNode[] {
  const nodes=conversation.nodes; let ids:string[];
  if(options.scope==='current') ids=conversation.activePath;
  else if(options.scope==='selected') { const allowed=new Set(options.selectedIds??[]); ids=nodeOrder(conversation).filter(id=>allowed.has(id)); }
  else if(options.scope==='subtree') { const set=new Set<string>(), stack=options.nodeId?[options.nodeId]:[]; while(stack.length) { const id=stack.pop()!; if(set.has(id)||!nodes[id])continue; set.add(id); stack.push(...nodes[id].children); } ids=nodeOrder(conversation).filter(id=>set.has(id)); }
  else ids=nodeOrder(conversation);
  const seen=new Set<string>();
  return ids.filter(id=>!seen.has(id)&&!!seen.add(id)).map(id=>nodes[id]).filter(visibleNode).filter(n=>
    (options.scope!=='bookmarks'||n.bookmark) && (!options.roles?.length||options.roles.includes(n.role)) &&
    (options.from===undefined||n.createdAt>=options.from) && (options.to===undefined||n.createdAt<=options.to));
}
export function dateLabel(timestamp:number):string { return timestamp>0 && Number.isFinite(timestamp) ? new Date(timestamp).toISOString().replace('T',' ').replace('.000Z',' UTC') : '时间未知'; }
export function headline(node:MessageNode, index:number):string { return `${String(index+1).padStart(2,'0')}  ${ROLE_LABELS[node.role]??node.role}${node.label ? ' · '+node.label : ''}`; }
export function nodeAnchor(id:string):string { return 'msg-'+Array.from(new TextEncoder().encode(id)).map(b=>b.toString(16).padStart(2,'0')).join(''); }
export function cleanContent(node:MessageNode,options:ExportOptions):string {
  let text=String(node.content??'');
  if(options.includeCode===false) {
    const out:string[]=[];let fence:{char:string;length:number}|null=null;
    for(const line of text.split('\n')) { const m=/^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if(!fence&&m){fence={char:m[1][0],length:m[1].length};out.push('[代码块未导出]');continue;}
      if(fence){if(m&&m[1][0]===fence.char&&m[1].length>=fence.length&&!m[2].trim())fence=null;continue;}
      out.push(line);
    }
    text=out.join('\n');
  }
  return text;
}
export function closeOpenFence(text:string):string {
  let open:{char:string;count:number}|null=null;
  for(const line of text.split('\n')) { const match=/^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line); if(!match)continue; if(!open)open={char:match[1][0],count:match[1].length}; else if(match[1][0]===open.char&&match[1].length>=open.count&&!match[2].trim())open=null; }
  return open ? text+'\n'+open.char.repeat(open.count)+'\n\n> 原消息的代码围栏尚未闭合，导出时已补齐。' : text;
}
export function makeManifest(conversation:Conversation,nodes:MessageNode[],options:ExportOptions):ExportManifest {
  const warnings:string[]=[];
  if(conversation.completeness!=='complete')warnings.push('当前会话仅部分已获取；本导出不代表完整历史记录。');
  if(nodes.some(n=>n.status==='streaming'||n.status==='temporary'))warnings.push('包含生成中或尚未确认的消息，导出记录为当前时刻快照。');
  if(nodes.some(n=>n.status==='unavailable'))warnings.push('包含不可用消息，正文已明确标记。');
  if(options.includeCode===false)warnings.push('按导出设置省略代码块。');
  if(options.includeImages===false)warnings.push('按导出设置不嵌入图片。');
  const resources:ExportManifest['resources']=[];
  for(const n of nodes)for(const a of n.attachments??[]) { const inline=options.includeImages!==false&&safeRaster(a.url);const link=safeLink(a.url); resources.push({nodeId:n.id,id:a.id,name:a.name,kind:a.kind,status:inline?'embedded':link&&a.available?'link-only':'unavailable',...(link?{url:link}:{})}); }
  const missing=resources.filter(x=>x.status==='unavailable').length,links=resources.filter(x=>x.status==='link-only').length;
  if(missing)warnings.push(`${missing} 个附件没有可导出的文件内容，名称与状态已保留。`);
  if(links)warnings.push(`${links} 个附件仅保留链接；链接可能需要登录、可能过期，未声明已离线保存。`);
  return {format:'ccn-export-manifest',version:1,conversationId:conversation.id,title:options.title||conversation.title,exportedAt:new Date().toISOString(),completeness:conversation.completeness,selectedCount:nodes.length,sourceCount:Object.values(conversation.nodes).filter(visibleNode).length,scope:options.scope,warnings,resources};
}
export function sanitizeConversation(conversation:Conversation,nodes:MessageNode[],options:ExportOptions):Conversation {
  const allowed=new Set(nodes.map(n=>n.id)), result:Record<string,MessageNode>=Object.create(null);
  for(const node of nodes) result[node.id]={
    id:node.id,messageId:node.messageId,parentId:allowed.has(node.parentId??'')?node.parentId:null,children:node.children.filter(id=>allowed.has(id)),role:node.role,
    content:cleanContent(node,options),contentType:node.contentType,createdAt:node.createdAt,updatedAt:node.updatedAt,revision:node.revision,contentHash:node.contentHash,
    source:node.source,confidence:node.confidence,status:node.status,
    attachments:node.attachments.map(a=>({id:a.id,name:a.name,kind:a.kind,available:a.available,...(safeLink(a.url)?{url:safeLink(a.url)!}:options.includeImages!==false&&safeRaster(a.url)?{url:a.url}:{})})),
    ...(node.annotationsUpdatedAt?{annotationsUpdatedAt:node.annotationsUpdatedAt}:{}),...(node.turnId?{turnId:node.turnId}:{}),...(node.reasoning?{reasoning:node.reasoning}:{}),...(node.channel?{channel:node.channel}:{}),...(node.replyGroupId?{replyGroupId:node.replyGroupId}:{}),...(node.bookmark?{bookmark:true}:{}),...(node.pinned?{pinned:true}:{}),...(node.note?{note:node.note}:{}),...(node.tags?{tags:node.tags.slice()}:{}),...(node.label?{label:node.label}:{})
  };
  // Reconnect through structural parents without serializing hidden content.
  for(const node of nodes) { let p=node.parentId;const visited=new Set<string>();while(p&&!allowed.has(p)&&!visited.has(p)){visited.add(p);p=conversation.nodes[p]?.parentId??null;}result[node.id].parentId=p&&allowed.has(p)?p:null; }
  for(const n of Object.values(result))n.children=[];
  for(const n of Object.values(result))if(n.parentId&&result[n.parentId])result[n.parentId].children.push(n.id);
  return {id:conversation.id,scope:'import',title:options.title||conversation.title,nodes:result,currentNodeId:allowed.has(conversation.currentNodeId??'')?conversation.currentNodeId:nodes.at(-1)?.id??null,activePath:conversation.activePath.filter(id=>allowed.has(id)),updatedAt:conversation.updatedAt,lastRequestAt:0,completeness:options.scope==='all'&&nodes.length===Object.values(conversation.nodes).filter(visibleNode).length?conversation.completeness:'partial',source:'import',...(conversation.temporary?{temporary:true}:{})};
}
