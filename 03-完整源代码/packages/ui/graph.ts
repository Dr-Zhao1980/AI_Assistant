import type { Conversation, MessageNode } from '../core/types';

export interface FlatTreeRow { id:string;depth:number;hasChildren:boolean;branchCount:number; }
interface GraphIndex { children:Map<string,string[]>;roots:string[]; }
export interface CompactGraphNode { id:string;memberIds:string[];label:string;summary:boolean;x:number;y:number;children:string[]; }
export interface CompactGraph { nodes:CompactGraphNode[];edges:{from:string;to:string}[];hiddenCount:number;width:number;height:number; }
const NS='http://www.w3.org/2000/svg';
const visible=(node:MessageNode|undefined)=>!!node && !node.hidden && node.role!=='structural';
function indexGraph(conv:Conversation):GraphIndex {
  const children=new Map<string,string[]>();const roots:string[]=[];
  for(const node of Object.values(conv.nodes)){children.set(node.id,[]);}
  for(const node of Object.values(conv.nodes)){
    if(node.parentId && node.parentId!==node.id && children.has(node.parentId))children.get(node.parentId)!.push(node.id);
    else roots.push(node.id);
  }
  // Preserve explicit server child ordering when it agrees with actual parent IDs.
  for(const [id,list]of children){const order=new Map((conv.nodes[id].children||[]).map((child,i)=>[child,i]));
    list.sort((a,b)=>(order.get(a)??1e9)-(order.get(b)??1e9)||conv.nodes[a].createdAt-conv.nodes[b].createdAt||a.localeCompare(b));}
  if(!roots.length && Object.keys(conv.nodes).length)roots.push(Object.keys(conv.nodes)[0]);
  return {children,roots};
}
/** Iterative, cycle-safe DFS. Indentation counts forks, not conversation length. */
export function flattenTree(conv:Conversation,collapsed:Set<string>=new Set()):FlatTreeRow[]{
  const {children,roots}=indexGraph(conv);const rows:FlatTreeRow[]=[];const seen=new Set<string>();
  const stack=roots.slice().reverse().map(id=>({id,depth:0}));
  while(stack.length){const {id,depth}=stack.pop()!;if(seen.has(id))continue;seen.add(id);
    const node=conv.nodes[id];if(!node)continue;const next=children.get(id)||[];
    if(visible(node))rows.push({id,depth:Math.min(depth,12),hasChildren:next.length>0,branchCount:next.length>1?next.length:0});
    if(collapsed.has(id))continue;
    for(let i=next.length-1;i>=0;i--)stack.push({id:next[i],depth:depth+(visible(node)&&next.length>1?1:0)});
  }
  return rows;
}
function summaryText(node:MessageNode):string{
  const text=(node.label||node.content||node.attachments.map(a=>a.name).join('、')||'空消息').replace(/\s+/g,' ').trim();
  return text.length>23?text.slice(0,22)+'…':text;
}

/**
 * Long unbranched paths collapse into a single card. A local expansion shows at
 * most 24 more cards; the remaining tail stays compressed. A render budget bounds
 * the worst case of a wide branch fan. All original IDs remain in the model.
 */
export function buildCompactGraph(conv:Conversation,expanded:Set<string>=new Set(),limit=220,focusedId?:string):CompactGraph {
  const {children,roots}=indexGraph(conv);const nodes:CompactGraphNode[]=[];const edges:{from:string;to:string}[]=[];
  const visited=new Set<string>();const nodeById=new Map<string,CompactGraphNode>();let renderCount=0;
  const selectedAncestors=new Set<string>();let a=focusedId;const totalCount=Object.keys(conv.nodes).length;
  for(let i=0;a&&conv.nodes[a]&&!selectedAncestors.has(a)&&i<=totalCount;i++){
    selectedAncestors.add(a);a=conv.nodes[a].parentId||undefined;
  }
  const taskQueue:{id:string;parent:string|null;level:number;allowSingles:number}[]=[];
  for(const id of roots)taskQueue.push({id,parent:null,level:0,allowSingles:0});
  // Focus ancestors first, so locating a node in a 10k-way tree does not require
  // rendering every preceding sibling.
  taskQueue.sort((a,b)=>Number(selectedAncestors.has(b.id))-Number(selectedAncestors.has(a.id)));
  let hiddenCount=0;
  while(taskQueue.length && nodes.length<limit){
    const task=taskQueue.shift()!;if(visited.has(task.id))continue;
    let id=task.id;const members:string[]=[];let current=conv.nodes[id];let remaining=task.allowSingles;
    if(expanded.has(id))remaining=24;
    while(current&&!visited.has(id)){
      visited.add(id);if(visible(current))members.push(id);
      const next=children.get(id)||[];
      if(next.length!==1 || (remaining>0&&visible(current)) || id===focusedId)break;
      id=next[0];current=conv.nodes[id];
    }
    const lastId=id;const next=children.get(lastId)||[];
    let parent=task.parent;let level=task.level;
    if(members.length){
      const representative=members.includes(focusedId||'')?focusedId!:members[0];
      const summary=members.length>1;
      const item:CompactGraphNode={id:representative,memberIds:members,label:summary?`${members.length.toLocaleString()} 条连续消息`:summaryText(conv.nodes[representative]),
        summary,x:level*260,y:renderCount*110,children:[]};
      nodes.push(item);nodeById.set(item.id,item);renderCount++;
      if(parent){edges.push({from:parent,to:item.id});nodeById.get(parent)?.children.push(item.id);}
      parent=item.id;level++;remaining=Math.max(0,remaining-1);
    }
    const descendants=next.filter(child=>!visited.has(child)).map(child=>({id:child,parent,level,allowSingles:remaining}));
    descendants.sort((a,b)=>Number(selectedAncestors.has(b.id))-Number(selectedAncestors.has(a.id)));
    // DFS yields a compact, legible top-down graph. No recursion on 10k chains.
    taskQueue.unshift(...descendants);
  }
  hiddenCount=Object.values(conv.nodes).filter(visible).length-nodes.reduce((sum,n)=>sum+n.memberIds.length,0);
  // Layout vertically by depth and horizontally by leaves, centering parents.
  // Cap breadth on screen; pan/zoom reaches large graphs without DOM explosions.
  const byId=new Map(nodes.map(n=>[n.id,n]));let lane=0;
  const rootsShown=nodes.filter(n=>!edges.some(e=>e.to===n.id));
  const stack=rootsShown.slice().reverse().map(n=>({id:n.id,depth:0,post:false}));
  const done=new Set<string>();
  while(stack.length){const task=stack.pop()!;const n=byId.get(task.id)!;
    if(task.post){const kids=n.children.map(id=>byId.get(id)).filter((x):x is CompactGraphNode=>!!x);
      n.x=kids.length?kids.reduce((s,k)=>s+k.x,0)/kids.length:lane++*254;n.y=task.depth*116;done.add(n.id);continue;}
    if(done.has(task.id))continue;stack.push({...task,post:true});
    for(let i=n.children.length-1;i>=0;i--)stack.push({id:n.children[i],depth:task.depth+1,post:false});
  }
  return {nodes,edges,hiddenCount:Math.max(0,hiddenCount),width:Math.max(254,...nodes.map(n=>n.x+230)),height:Math.max(110,...nodes.map(n=>n.y+92))};
}
function svg<K extends keyof SVGElementTagNameMap>(tag:K,attrs:Record<string,string|number>={},text?:string):SVGElementTagNameMap[K]{
  const el=document.createElementNS(NS,tag);for(const [key,value]of Object.entries(attrs))el.setAttribute(key,String(value));if(text!==undefined)el.textContent=text;return el;
}
function control(label:string,title:string,fn:()=>void):HTMLButtonElement{
  const button=document.createElement('button');button.type='button';button.textContent=label;button.title=title;button.setAttribute('aria-label',title);
  button.style.cssText='font:inherit;min-width:28px;padding:5px 8px;border:1px solid var(--ccn-border,#d3d8df);border-radius:6px;background:var(--ccn-bg,#fff);color:inherit;cursor:pointer';
  button.addEventListener('click',fn);return button;
}
export function mountBranchGraph(container:HTMLElement,conv:Conversation,onSelect:(id:string)=>void):{destroy():void;focus(id:string):void}{
  const host=document.createElement('section');host.className='ccn-branch-graph';host.setAttribute('aria-label','对话分支图');
  host.style.cssText='display:flex;flex-direction:column;min-height:260px;height:100%;color:inherit;background:transparent';
  const toolbar=document.createElement('div');toolbar.style.cssText='display:flex;align-items:center;gap:5px;flex-wrap:wrap;padding:8px;border-bottom:1px solid var(--ccn-border,#d3d8df)';
  const caption=document.createElement('span');caption.style.cssText='font-size:11px;flex:1;min-width:90px;color:var(--ccn-muted,#657181)';
  const canvas=svg('svg',{'aria-label':'可拖动缩放的分支图',role:'img',tabindex:0});
  canvas.style.cssText='display:block;width:100%;height:100%;min-height:240px;flex:1;touch-action:none;cursor:grab;user-select:none;background:var(--ccn-bg,#fff)';
  const view=svg('g');canvas.append(view);const info=document.createElement('div');
  info.style.cssText='font-size:11px;padding:7px 10px;color:var(--ccn-muted,#657181);border-top:1px solid var(--ccn-border,#d3d8df)';
  info.textContent='拖动空白处平移 · 滚轮缩放 · 点击预览 · 双击合并卡片展开';
  let expanded=new Set<string>();let limit=220;let focused:string|undefined;let current=buildCompactGraph(conv,expanded,limit);
  let transform={x:20,y:20,scale:1};let dragging:{x:number;y:number;fromX:number;fromY:number}|null=null;let moved=false;let disposed=false;
  const active=new Set(conv.activePath);const groups=new Map<string,SVGGElement>();
  const dimensions=()=>({width:Math.max(260,canvas.getBoundingClientRect().width||container.clientWidth||340),height:Math.max(240,canvas.getBoundingClientRect().height||container.clientHeight-100||400)});
  function apply(){view.setAttribute('transform',`translate(${transform.x},${transform.y}) scale(${transform.scale})`);}
  function fit(){const d=dimensions();transform.scale=Math.min(1.1,Math.max(.12,Math.min((d.width-35)/current.width,(d.height-35)/current.height)));transform.x=(d.width-current.width*transform.scale)/2;transform.y=18;apply();}
  function zoom(factor:number,cx?:number,cy?:number){const d=dimensions();const x=cx??d.width/2,y=cy??d.height/2;const old=transform.scale;transform.scale=Math.max(.08,Math.min(3,old*factor));transform.x=x-(x-transform.x)*transform.scale/old;transform.y=y-(y-transform.y)*transform.scale/old;apply();}
  function render(reset=false){if(disposed)return;current=buildCompactGraph(conv,expanded,limit,focused);view.replaceChildren();groups.clear();
    const byId=new Map(current.nodes.map(n=>[n.id,n]));
    for(const edge of current.edges){const from=byId.get(edge.from),to=byId.get(edge.to);if(!from||!to)continue;
      const path=svg('path',{d:`M${from.x+110} ${from.y+76} C${from.x+110} ${from.y+98},${to.x+110} ${to.y-22},${to.x+110} ${to.y}`,
        fill:'none',stroke:active.has(to.memberIds[0])?'#169478':'#a3acb9','stroke-width':active.has(to.memberIds[0])?2.2:1.2});view.append(path);
    }
    for(const node of current.nodes){const representative=conv.nodes[node.id];const selected=node.memberIds.includes(focused||'');const isActive=node.memberIds.some(id=>active.has(id));
      const group=svg('g',{transform:`translate(${node.x},${node.y})`,tabindex:0,role:'button','aria-label':node.summary?`${node.label}，双击展开`:node.label,'data-node-id':node.id});
      group.style.cursor='pointer';
      const box=svg('rect',{width:220,height:76,rx:9,fill:'var(--ccn-surface, #f5f7fa)',stroke:selected?'#169478':isActive?'#76bbaa':'var(--ccn-border, #cdd4dd)','stroke-width':selected?2.6:1.2});
      const role=representative.role==='user'?'你':representative.role==='assistant'?'AI':'工具';
      const header=svg('text',{x:12,y:19,'font-size':10,'font-family':'system-ui,sans-serif',fill:isActive?'#16866c':'var(--ccn-muted, #657181)'},`${node.summary?'链段':role}${isActive?' · 当前分支':' · 历史分支'}`);
      const label=svg('text',{x:12,y:40,'font-size':12,'font-family':'system-ui,sans-serif',fill:'var(--ccn-text, #1d2632)'},node.label);
      const subtitle=svg('text',{x:12,y:59,'font-size':10,'font-family':'system-ui,sans-serif',fill:'var(--ccn-muted, #657181)'},node.summary?`从 ${summaryText(conv.nodes[node.memberIds[0]])}`:(representative.label?'本地标签':representative.bookmark?'已收藏':'点击查看消息'));
      group.append(box,header,label,subtitle);
      const choose=()=>{if(moved)return;focused=node.id;onSelect(node.id);render();};
      group.addEventListener('click',choose);group.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();choose();}});
      group.addEventListener('dblclick',event=>{event.stopPropagation();if(node.summary){expanded.add(node.memberIds[0]);focused=node.memberIds[0];render();focusNode(focused);}});
      if(node.summary){const expand=svg('g',{role:'button',tabindex:0,'aria-label':`展开 ${node.label}`,transform:'translate(183,7)'});
        expand.append(svg('rect',{width:28,height:18,rx:4,fill:'var(--ccn-bg,#fff)',stroke:'var(--ccn-border,#cdd4dd)'}),svg('text',{x:14,y:13,'text-anchor':'middle','font-family':'system-ui,sans-serif','font-size':10,fill:'var(--ccn-text,#1d2632)'},'+'));
        const expandNow=(event:Event)=>{event.stopPropagation();expanded.add(node.memberIds[0]);focused=node.memberIds[0];render();focusNode(focused);};
        expand.addEventListener('click',expandNow);expand.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();expandNow(event);}});group.append(expand);}
      view.append(group);groups.set(node.id,group);
    }
    caption.textContent=`${current.nodes.length} 个可视节点${current.hiddenCount?` · 另 ${current.hiddenCount.toLocaleString()} 条未展开`:''}`;
    more.hidden=current.hiddenCount===0 || limit>=1000;
    if(reset)fit();else apply();
  }
  function focusNode(id:string){if(!conv.nodes[id])return;focused=id;render();const entry=current.nodes.find(n=>n.memberIds.includes(id));if(!entry)return;const d=dimensions();
    transform.scale=Math.max(.5,transform.scale);transform.x=d.width/2-(entry.x+110)*transform.scale;transform.y=d.height/2-(entry.y+38)*transform.scale;apply();}
  const more=control('更多','再显示一批分支',()=>{limit=Math.min(1000,limit+180);render(true);});
  toolbar.append(caption,control('−','缩小',()=>zoom(1/1.25)),control('+','放大',()=>zoom(1.25)),control('适应','适应视图',fit),
    control('收起','折叠所有链段',()=>{expanded=new Set();focused=undefined;render(true);}),more);
  const pointerDown=(event:PointerEvent)=>{if(event.button!==0)return;if((event.target as Element)?.closest('[data-node-id]')){moved=false;return;}dragging={x:event.clientX,y:event.clientY,fromX:transform.x,fromY:transform.y};moved=false;canvas.style.cursor='grabbing';canvas.setPointerCapture?.(event.pointerId);};
  const pointerMove=(event:PointerEvent)=>{if(!dragging)return;const dx=event.clientX-dragging.x,dy=event.clientY-dragging.y;if(Math.abs(dx)+Math.abs(dy)>4)moved=true;transform.x=dragging.fromX+dx;transform.y=dragging.fromY+dy;apply();};
  const pointerUp=()=>{dragging=null;canvas.style.cursor='grab';};
  const wheel=(event:WheelEvent)=>{event.preventDefault();const r=canvas.getBoundingClientRect();zoom(Math.exp(-event.deltaY*.0015),event.clientX-r.left,event.clientY-r.top);};
  canvas.addEventListener('pointerdown',pointerDown);canvas.addEventListener('pointermove',pointerMove);canvas.addEventListener('pointerup',pointerUp);canvas.addEventListener('pointercancel',pointerUp);canvas.addEventListener('wheel',wheel,{passive:false});
  canvas.addEventListener('keydown',event=>{if(event.target!==canvas)return;if(event.key==='+'||event.key==='=')zoom(1.2);else if(event.key==='-')zoom(1/1.2);else if(event.key==='0')fit();});
  host.append(toolbar,canvas,info);container.append(host);render(true);
  const resize=typeof ResizeObserver!=='undefined'?new ResizeObserver(()=>{if(!disposed)fit();}):null;resize?.observe(container);
  return {destroy(){disposed=true;resize?.disconnect();host.remove();groups.clear();},focus:focusNode};
}
