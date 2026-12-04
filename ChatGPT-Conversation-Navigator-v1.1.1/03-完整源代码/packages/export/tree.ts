import type { Conversation, MessageNode, ExportOptions } from '../core/types';
import { checkpoint, escapeHTML, ROLE_LABELS, safeFilename } from './shared';

export function selectedParents(c:Conversation,nodes:MessageNode[]):Map<string,string|null>{
  const selected=new Set(nodes.map(n=>n.id)),memo=new Map<string,string|null>(),out=new Map<string,string|null>();
  for(const n of nodes){let id=n.parentId;const trail:string[]=[],seen=new Set<string>();while(id&&!selected.has(id)&&!memo.has(id)&&!seen.has(id)){seen.add(id);trail.push(id);id=c.nodes[id]?.parentId??null;}const parent=id&&selected.has(id)?id:id&&memo.has(id)?memo.get(id)!:null;for(const x of trail)memo.set(x,parent);out.set(n.id,parent===n.id?null:parent);}
  return out;
}
export async function buildMermaid(c:Conversation,nodes:MessageNode[],o:ExportOptions):Promise<string>{
  const indices=new Map(nodes.map((n,i)=>[n.id,`n${i}`])),parents=selectedParents(c,nodes),lines=['flowchart TD'];
  const clean=(s:string)=>s.replace(/["<>\[\]{}|\\`\u0000-\u001f]/g,' ').slice(0,64);
  for(let i=0;i<nodes.length;i++){await checkpoint(o,i,nodes.length,'生成 Mermaid');const n=nodes[i];lines.push(`  n${i}["${clean(ROLE_LABELS[n.role]+': '+(n.label||n.content.replace(/\s+/g,' ')))}"]`);const p=parents.get(n.id);if(p&&indices.has(p))lines.push(`  ${indices.get(p)} --> n${i}`);}
  await checkpoint(o,nodes.length,nodes.length,'Mermaid 已完成',true);return lines.join('\n')+'\n';
}
export async function buildTreeMarkdown(c:Conversation,nodes:MessageNode[],o:ExportOptions):Promise<string>{
  const parents=selectedParents(c,nodes),depth=new Map<string,number>(),lines=[`# ${(o.title||c.title).replace(/[\r\n]/g,' ')} — 分支目录`,'','节点仅列出一次，括号中保留父节点 ID。超过 12 层缩进时保留序号与父关系。',''];
  for(let i=0;i<nodes.length;i++){await checkpoint(o,i,nodes.length,'生成分支目录');const n=nodes[i],p=parents.get(n.id)??null,d=p?(depth.get(p)??0)+1:0;depth.set(n.id,d);const summary=(n.label||n.content).replace(/[\r\n\[\]<>]/g,' ').slice(0,96);lines.push(`${'  '.repeat(Math.min(d,12))}- **${i+1}. ${ROLE_LABELS[n.role]}** ${summary} （节点 \`${n.id.replace(/`/g,'')}\`；父 \`${(p??'无').replace(/`/g,'')}\`）`);}
  await checkpoint(o,nodes.length,nodes.length,'分支目录已完成',true);return lines.join('\n')+'\n';
}
export async function buildSVG(c:Conversation,nodes:MessageNode[],o:ExportOptions):Promise<string>{
  const parents=selectedParents(c,nodes),lanes=new Map<string,number>(),positions=new Map<string,{x:number,y:number}>(),firstChild=new Set<string>();let maxLane=0;const active=new Set(c.activePath);
  for(let i=0;i<nodes.length;i++){const n=nodes[i],p=parents.get(n.id);let lane=0;if(p){lane=lanes.get(p)??0;if(firstChild.has(p))lane=++maxLane;else firstChild.add(p);}else if(i)lane=++maxLane;lanes.set(n.id,lane);positions.set(n.id,{x:32+lane*270,y:110+i*68});}
  const width=Math.max(540,64+(maxLane+1)*270),height=Math.max(220,145+nodes.length*68),elements:string[]=[];
  const xml=(value:string)=>escapeHTML(value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,''));
  for(let i=0;i<nodes.length;i++){await checkpoint(o,i,nodes.length,'绘制 SVG 分支图');const n=nodes[i],point=positions.get(n.id)!,p=parents.get(n.id),from=p?positions.get(p):null;
    if(from)elements.push(`<path d="M ${from.x+12} ${from.y+42} V ${point.y-12} H ${point.x+12} V ${point.y}" fill="none" stroke="#9ba8b6" stroke-width="1.4"/>`);
    elements.push(`<g><title>${xml(n.id+'\n'+n.content)}</title><rect x="${point.x}" y="${point.y}" width="245" height="46" rx="6" fill="${active.has(n.id)?'#eaf4ef':'#f4f6f8'}" stroke="${active.has(n.id)?'#2c7964':'#cbd3db'}"/><text x="${point.x+12}" y="${point.y+18}" font-size="10" fill="#596574">${xml(`${i+1}. ${ROLE_LABELS[n.role]}${active.has(n.id)?' · 当前分支':''}`)}</text><text x="${point.x+12}" y="${point.y+35}" font-size="11.5" fill="#19212c">${xml((n.label||n.content).replace(/\s+/g,' ').slice(0,28)||'[无文本内容]')}</text></g>`);
  }
  await checkpoint(o,nodes.length,nodes.length,'SVG 已完成',true);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title"><title id="title">${xml(o.title||c.title)} — 分支图</title><desc>共 ${nodes.length} 个可见消息节点。由 CCN 本地数据模型生成，连线表示父子关系。</desc><rect width="100%" height="100%" fill="#ffffff"/><g font-family="system-ui, Noto Sans CJK SC, Microsoft YaHei, sans-serif"><text x="32" y="38" font-size="23" font-weight="600" fill="#19212c">${xml(o.title||c.title)}</text><text x="32" y="66" font-size="12" fill="#596574">${nodes.length} 条消息 · 共同祖先只显示一次 · 绿色为当前路径</text>${elements.join('')}</g></svg>`;
}
