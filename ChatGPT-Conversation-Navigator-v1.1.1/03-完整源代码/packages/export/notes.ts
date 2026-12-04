import type { Conversation,MessageNode,ExportOptions } from '../core/types';
import { checkpoint,cleanContent,closeOpenFence,headline,dateLabel,nodeAnchor,safeRaster,safeLink,safeFilename } from './shared';
import { createZip,type ZipEntry } from './zip';
import type { ResourceBundle } from './resources';
export interface NotesResult{content:string;blob?:Blob;warnings:string[];}
export async function buildNotes(c:Conversation,nodes:MessageNode[],o:ExportOptions&{resources?:ResourceBundle},kind:'obsidian'|'notion'):Promise<NotesResult>{
 const entries:ZipEntry[]=[],images=new Map<string,string>(),warnings:string[]=[],out:string[]=[];
 const addImage=(data:string):string=>{let name=images.get(data);if(name)return name;const match=/^data:image\/(png|jpeg|gif|webp);base64,(.+)$/.exec(data)!;name=`images/image-${String(images.size+1).padStart(4,'0')}.${match[1]==='jpeg'?'jpg':match[1]}`;images.set(data,name);entries.push({name,data:Uint8Array.from(atob(match[2]),x=>x.charCodeAt(0))});return name;};
 if(o.frontmatter!==false)out.push('---\ntitle: '+JSON.stringify(o.title||c.title)+'\nsource: "ChatGPT"\nconversation_id: '+JSON.stringify(c.id)+'\nexported_at: '+JSON.stringify(new Date().toISOString())+'\nformat: '+kind+'\nmessage_count: '+nodes.length+'\ncompleteness: '+c.completeness+'\ntags: [chatgpt, conversation]\n---\n');
 out.push('# '+(o.title||c.title).replace(/[\r\n]/g,' ')+'\n');
 const resources=new Map<string,string>();if(o.packageAssets!==false&&o.resources){for(const file of o.resources.files){const isImage=file.mime.startsWith('image/'),basename=file.path.split('/').at(-1)!;const name=(isImage?'images/':'attachments/')+safeFilename(basename,'').replace(/\.$/,'');entries.push({name,data:file.bytes});for(const record of o.resources.records)if(record.path===file.path)resources.set(record.nodeId+'\0'+record.attachmentId,name);}warnings.push(...o.resources.warnings);}
 for(let i=0;i<nodes.length;i++){await checkpoint(o,i,nodes.length,'生成 '+kind+' 笔记');const n=nodes[i];out.push(`<a id="${nodeAnchor(n.id)}"></a>\n\n## ${headline(n,i)}\n`);if(o.timestamps!==false)out.push(dateLabel(n.createdAt)+'\n');
  if(n.reasoning){if(o.reasoningCallout!==false){out.push(kind==='obsidian'?'> [!info]- 思考过程 / Reasoning\n> '+n.reasoning.replace(/\n/g,'\n> ')+'\n':'<details>\n<summary>思考过程 / Reasoning</summary>\n\n'+n.reasoning+'\n\n</details>\n');}else out.push('### 思考过程\n\n'+n.reasoning+'\n');}
  let content=closeOpenFence(cleanContent(n,o));
  // Rewrite only actual Markdown image tokens; fenced/inline code is left untouched.
  if(o.packageAssets!==false){let fence:{char:string;length:number}|null=null;content=content.split('\n').map(line=>{const fm=/^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);if(fm){if(!fence)fence={char:fm[1][0],length:fm[1].length};else if(fm[1][0]===fence.char&&fm[1].length>=fence.length&&!fm[2].trim())fence=null;return line;}if(fence)return line;return line.replace(/(`+)([\s\S]*?)\1|!\[([^\]]*)\]\((data:image\/(?:png|jpeg|gif|webp);base64,[a-zA-Z0-9+/=]+)\)/g,(all,code,_body,alt,url)=>code?all:`![${alt}](${addImage(url)})`);}).join('\n');}
  out.push(content+'\n');
  for(const a of n.attachments){const data=o.includeImages!==false?safeRaster(a.url):null;const path=resources.get(n.id+'\0'+a.id)||(data&&o.packageAssets!==false?addImage(data):undefined);if(path)out.push((path.startsWith('images/')?'!':'')+'['+a.name.replace(/[\[\]\r\n]/g,' ')+']('+path+')\n');else {const link=safeLink(a.url);out.push('- 附件：'+a.name.replace(/[\r\n]/g,' ')+(link?' — [原链接](<'+link+'>)':' — 内容未获取')+'\n');if(!data)warnings.push('附件内容未获取：'+a.name);}}
  out.push('\n---\n');
 }
 const content=out.join('\n');if(o.packageAssets===false)return {content,warnings};
 entries.unshift({name:safeFilename(o.title||c.title,'md'),data:content});entries.push({name:'manifest.json',data:JSON.stringify({format:'ccn-'+kind,version:'1.1.0',selectedCount:nodes.length,assets:entries.filter(e=>e.name.startsWith('images/')||e.name.startsWith('attachments/')).map(e=>e.name),warnings},null,2)});entries.push({name:'README.txt',data:'将 Markdown 与 images/、attachments/ 目录一起解压后导入。Obsidian 支持折叠 Callout；Notion 导入器可能把 HTML details 转为普通段落。图片仅在实际取得文件内容后列入 images/；Canvas 若只有链接或元数据，不会伪造截图。'});
 return {content,blob:await createZip(entries,o),warnings};
}
