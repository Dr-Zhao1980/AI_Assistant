import type { Conversation, ExportOptions, MessageNode } from '../core/types';
// Presentation and export-selection helpers only. No navigation, storage or page API.
const el=<K extends keyof HTMLElementTagNameMap>(tag:K,cls='',text?:string):HTMLElementTagNameMap[K]=>{const e=document.createElement(tag);e.className=cls;if(text!==undefined)e.textContent=text;return e;};
const btn=(text:string,fn:()=>void,cls='')=>{const b=el('button',cls,text);b.type='button';b.addEventListener('click',fn);return b;};
const select=(pairs:string[][],value:string,label:string)=>{const s=el('select');s.setAttribute('aria-label',label);for(const [v,t] of pairs)s.add(new Option(t,v));s.value=value;return s;};
const field=(label:string,control:HTMLElement)=>{const w=el('label','field');w.append(el('span','muted',label),control);return w;};
const visible=(n:MessageNode|undefined):n is MessageNode=>!!n&&!n.hidden&&['user','assistant','tool'].includes(n.role);
export function exportSelection(c:Conversation,o:ExportOptions):MessageNode[]{
 const seen=new Set<string>(),ids:string[]=[];const nodes=c.nodes;
 const walk=(stack:string[])=>{while(stack.length){const id=stack.pop()!;if(seen.has(id)||!nodes[id])continue;seen.add(id);ids.push(id);const children=nodes[id].children||[];for(let j=children.length-1;j>=0;j--)stack.push(children[j]);}};
 if(o.scope==='current')ids.push(...c.activePath);else if(o.scope==='subtree')walk(o.nodeId?[o.nodeId]:[]);else{walk(Object.keys(nodes).filter(id=>!nodes[id].parentId||!nodes[nodes[id].parentId!]).reverse());for(const id of Object.keys(nodes))if(!seen.has(id))walk([id]);}
 const selected=new Set(o.selectedIds||[]);return [...new Set(ids)].map(id=>nodes[id]).filter(visible).filter(n=>(o.scope!=='selected'||selected.has(n.id))&&(o.scope!=='bookmarks'||n.bookmark)&&(!o.roles?.length||o.roles.includes(n.role))&&(o.from===undefined||n.createdAt>=o.from)&&(o.to===undefined||n.createdAt<=o.to));
}
const modalJobs=new WeakMap<HTMLElement,AbortController>();
const focusBefore=new WeakMap<object,HTMLElement|null>();
const toastTimers=new WeakMap<object,ReturnType<typeof setTimeout>>();
// These overrides are deliberately restricted to presentation; the rest of NavigatorUI is unchanged.
export function installFinalPresentation(proto:any){
 proto.dialog=function(title:string,small=false){
  this.closeModal();const prior=this.root.activeElement as HTMLElement|null;focusBefore.set(this,prior);
  const backdrop=el('dialog','modal-backdrop ccn-top-dialog');backdrop.setAttribute('aria-label',title);backdrop.setAttribute('aria-modal','true');
  const m=el('section','modal'+(small?' small':''));const head=el('div','modal-head');const close=btn('×',()=>this.closeModal(),'ccn-modal-close');close.setAttribute('aria-label','关闭');close.title='关闭';close.autofocus=true;head.append(el('h2','',title),close);
  const body=el('div','modal-body'),foot=el('div','modal-foot');m.append(head,body,foot);backdrop.append(m);this.root.append(backdrop);this.modal=backdrop;
  backdrop.addEventListener('cancel',e=>{e.preventDefault();e.stopPropagation();this.closeModal();});
  backdrop.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();this.closeModal();}});
  let outside=false;backdrop.addEventListener('pointerdown',e=>{outside=e.target===backdrop;});backdrop.addEventListener('click',e=>{if(outside&&e.target===backdrop)this.closeModal();outside=false;});
  try{backdrop.showModal();}catch{backdrop.setAttribute('open','');backdrop.classList.add('ccn-modal-fallback');}
  close.focus({preventScroll:true});return {body,foot,head,backdrop};
 };
 proto.closeModal=function(){const m=this.modal as HTMLDialogElement|null;if(!m)return;this.modal=null;modalJobs.get(m)?.abort();modalJobs.delete(m);if(m.open&&typeof m.close==='function')m.close();m.remove();const prior=focusBefore.get(this);focusBefore.delete(this);if(prior?.isConnected)prior.focus({preventScroll:true});};
 proto.toast=function(message:string){this.root.querySelectorAll('.toast').forEach((x:HTMLElement)=>x.remove());this.modal?.querySelector('.toast')?.remove();const prior=toastTimers.get(this);if(prior)clearTimeout(prior);const t=el('div','toast',message);t.setAttribute('role','status');(this.modal||this.root).append(t);toastTimers.set(this,setTimeout(()=>t.remove(),4000));};
 const oldSettings=proto.applySettings;proto.applySettings=function(){oldSettings.call(this);const bubble=this.bubble as HTMLElement;const top=parseFloat(bubble.style.top);bubble.style.top=Math.max(8,Math.min(Math.max(8,innerHeight-46),Number.isFinite(top)?top:8))+'px';};
 const oldDestroy=proto.destroy;proto.destroy=function(){this.closeModal();const t=toastTimers.get(this);if(t)clearTimeout(t);toastTimers.delete(this);return oldDestroy.call(this);};
 proto.showExport=function(initial:Partial<ExportOptions>={}){
  const c:Conversation|null=this.model.conversation;if(!c){this.toast('请先打开或导入一段对话');return;}
  const {body,foot,backdrop}=this.dialog('ChatGPT 对话导出');
  const status=el('div','ccn-export-summary');body.append(status);
  const quick=el('div','ccn-quick');body.append(el('h3','','快捷导出 · 当前分支'),quick);
  const filename=el('input');filename.value=c.title;filename.setAttribute('aria-label','文件标题');
  const scope=select([['current','当前分支'],['all','全部已获取分支'],['subtree','选定节点的子树'],['selected',`选中消息（${this.selected.size}）`],['bookmarks','收藏消息']],initial.scope||'current','导出范围');
  const role=select([['','全部角色'],['user','仅用户提问'],['assistant','仅 AI 回复']],'','消息角色');const page=select([['A4','A4'],['Letter','Letter']],'A4','PDF 纸张');const theme=select([['light','浅色'],['dark','深色（HTML）']],'light','文档主题');
  const density=select([['1','1× 标准'],['2','2× 高清'],['3','3× 超清']],'2','PNG 清晰度');
  const from=el('input');from.type='date';const to=el('input');to.type='date';
  const fields=el('div','fields');fields.append(field('文件标题',filename),field('导出范围',scope),field('消息角色',role),field('PDF 纸张',page),field('HTML 主题',theme),field('PNG 清晰度',density),field('起始日期（可选）',from),field('截止日期（可选）',to));
  body.append(el('h3','','自定义导出'),fields);
  const checks:Record<string,HTMLInputElement>={};const checksArea=el('div','ccn-check-grid');for(const [key,label] of [['timestamps','显示消息时间'],['includeCode','包含代码块'],['includeImages','保留图片引用'],['toc','生成目录'],['frontmatter','增强 Markdown：YAML 属性'],['reasoningCallout','思考摘要使用折叠 Callout'],['packageAssets','增强 Markdown：打包 images/ 资源']]){const l=el('label','check');const input=el('input');input.type='checkbox';input.checked=true;checks[key]=input;l.append(input,document.createTextNode(label));checksArea.append(l);}body.append(checksArea);
  const formats=el('div','export-grid');let format='md';const resourceLabel=el('label','check');const fetchResources=el('input');fetchResources.type='checkbox';resourceLabel.append(fetchResources,document.createTextNode('尝试下载可访问的图片 / Canvas 资源（仅保存实际取得的文件）'));resourceLabel.hidden=true;
  const resourceFormats=['zip','obsidian','notion','html','png','epub','docx'];
  for(const [v,t,d] of [['md','Markdown','原始正文 / 目录'],['txt','纯文本','适合导入其他 AI'],['docx','Word','可编辑 DOCX'],['pdf','PDF','打印 / 另存'],['html','HTML','离线搜索 / 公式'],['json','JSON','可重新导入 CCN'],['zip','ZIP 归档','多格式 + 资源清单'],['svg','SVG','矢量分支图'],['mmd','Mermaid','分支源码'],['tree-md','树形目录','Markdown'],['png','高清长截图','公式 / 代码 / 完整长图'],['tex','LaTeX','XeLaTeX 文档源码'],['csv','CSV 表格','轮次 / 分支 / 思考摘要'],['xlsx','Excel','原生文本单元格'],['epub','EPUB 电子书','离线目录与章节'],['obsidian','Obsidian','属性 / 折叠思考 / 图片'],['notion','Notion','增强 Markdown / 资源']]){const b=btn(t,()=>{format=v;resourceLabel.hidden=!resourceFormats.includes(v);for(const x of formats.children)x.classList.toggle('selected',x===b);preview();},'format'+(v==='md'?' selected':''));b.dataset.format=v;b.replaceChildren(el('b','',t),el('small','',d));formats.append(b);}
  body.append(formats,resourceLabel,el('div','notice','导出当前已获取的数据，可先用全局扫描补齐分支。PDF 打印页内嵌数学字体；Word 使用可编辑 OMML，复杂公式采用透明图片。PNG 在离屏视图生成，主页面保持原位。增强 Markdown 可打包图片及已加载 Canvas 资源；无法获取的资源会列入缺失清单。'));
  const progress=el('progress','progress');progress.max=1;progress.value=0;const detail=el('div','ccn-export-detail');detail.setAttribute('role','status');const warnings=el('ul','muted');body.append(progress,detail,warnings);
  let running=false,controller:AbortController|null=null;let output:Blob|null=null;
  const options=(quickMode=false):ExportOptions=>quickMode?{scope:'current',title:c.title,timestamps:true,includeCode:true,includeImages:true,toc:true,theme:'light'}:{scope:scope.value as ExportOptions['scope'],nodeId:initial.nodeId||this.model.selectedNodeId,selectedIds:[...this.selected],roles:role.value?[role.value as 'user'|'assistant']:undefined,title:filename.value.trim()||c.title,from:from.value?new Date(from.value+'T00:00:00').getTime():undefined,to:to.value?new Date(to.value+'T23:59:59.999').getTime():undefined,pageSize:page.value as 'A4'|'Letter',theme:theme.value as 'light'|'dark',timestamps:checks.timestamps.checked,includeCode:checks.includeCode.checked,includeImages:checks.includeImages.checked,toc:checks.toc.checked,frontmatter:checks.frontmatter.checked,reasoningCallout:checks.reasoningCallout.checked,packageAssets:checks.packageAssets.checked,pngScale:Number(density.value)};
  const preview=()=>{const ns=exportSelection(c,options());const total=Object.values(c.nodes).filter(visible).length;const attachments=ns.flatMap(n=>n.attachments||[]);status.replaceChildren(el('strong','',`${ns.length} 条待导出消息 / ${total} 条已获取消息`),el('small','',`${c.completeness==='complete'?'结构化数据已获取':'部分数据：不代表完整历史'} · ${ns.filter(n=>n.role==='user').length} 条提问 · ${ns.filter(n=>n.role==='assistant').length} 条回复 · ${attachments.length} 个附件（${attachments.filter(a=>!a.available).length} 个不可用）`));};
  const controls:HTMLButtonElement[]=[];const cancel=btn('取消任务',()=>controller?.abort());cancel.disabled=true;
  const copyReady=btn('复制已生成文本',async()=>{if(!output)return;try{await navigator.clipboard.writeText(await output.text());detail.textContent='已复制完整文本';}catch{detail.textContent='剪贴板权限不足，请使用下载文件。';}});copyReady.hidden=true;
  const run=async(f:string,quickMode=false,delivery='download',batch=false)=>{
   if(running)return;const o=options(quickMode);if(!batch&&(!exportSelection(c,o).length||(o.from!==undefined&&o.to!==undefined&&o.from>o.to))){detail.textContent='所选范围无消息或日期无效，请调整筛选。';return;}
   if(this.model.conversation?.id!==c.id||this.model.conversation?.scope!==c.scope){detail.textContent='会话已切换，请重新打开导出。';return;}
   running=true;controller=new AbortController();modalJobs.set(backdrop,controller);const signal=controller.signal;cancel.disabled=false;controls.forEach(x=>x.disabled=true);warnings.replaceChildren();copyReady.hidden=true;output=null;progress.value=0;detail.textContent='正在准备本地导出快照…';
   const started=performance.now();o.signal=signal;o.onProgress=(n,total,stage)=>{progress.max=Math.max(1,total);progress.value=n;detail.textContent=`${stage} · ${n}/${total} · ${((performance.now()-started)/1000).toFixed(1)}s`;};
   try{const result=await this.action(batch?'batch-export':'export',{format:f,options:o,delivery,fetchResources:!quickMode&&resourceFormats.includes(f)&&fetchResources.checked});if(signal.aborted)return;if(!result)throw Error('未生成导出结果，请查看诊断');for(const w of result.warnings||[])warnings.append(el('li','',String(w)));if(delivery==='prepare'){output=result.blob;copyReady.hidden=!output;detail.textContent='文本已生成。请点击「复制已生成文本」（或下载 Markdown）。';}else detail.textContent=f==='pdf'&&!batch?'打印页已打开，请选择另存为 PDF。':`已发起文件下载：${result.filename||'ZIP'}${result.blob?' · '+(result.blob.size/1024).toFixed(1)+' KB':''}`;progress.value=progress.max;}
   catch(e){if(!signal.aborted)detail.textContent=e instanceof Error?e.message:'导出失败，请查看诊断';}finally{if(signal.aborted)detail.textContent='已取消导出任务';running=false;modalJobs.delete(backdrop);cancel.disabled=true;controls.forEach(x=>x.disabled=false);}
  };
  for(const [t,f,d] of [['下载 Markdown','md','download'],['复制 Markdown','md','prepare'],['下载 Word','docx','download'],['打印 PDF','pdf','download']]){const b=btn(t,()=>void run(f,true,d));controls.push(b);quick.append(b);}
  const batch=btn('批量导出本地缓存',()=>void run('zip',false,'download',true));const primary=btn('生成并下载',()=>void run(format),'primary');const copy=btn('生成 Markdown 供复制',()=>void run('md',false,'prepare'));controls.push(batch,primary,copy);foot.append(cancel,batch,copy,copyReady,primary);for(const input of [scope,role,from,to])input.addEventListener('change',preview);preview();
 };
 proto.showDiagnostics=function(data:any){
  const {body,foot}=this.dialog('诊断与运行日志');const headline=el('div','ccn-export-summary');const logs=Array.isArray(data?.events)?data.events:[];headline.append(el('strong','',`CCN ${data?.version||'1.1.1'} · ${data?.platform||'unknown'}`),el('small','',`本页记录 ${logs.length} 条操作 · ${data?.errors?.length||0} 条错误 · ${data?.messages||0} 条消息`));body.append(headline,el('div','notice','日志仅保留本标签页的技术计数、允许的状态码、耗时和操作类型；不记录消息正文、文件名、账号、会话 ID、令牌或 URL。刷新网页后重新开始记录。'));
  const filter=select([['all','所有操作'],['navigation','导航'],['export','导出'],['error','异常 / 取消'],['scan','全局扫描'],['cache','缓存'],['ui','其他操作']],'all','日志筛选');const table=el('div','ccn-log-table');const raw=el('pre','message-content ccn-raw-log',JSON.stringify(data,null,2));const details=el('details');details.append(el('summary','','原始脱敏 JSON（展开）'),raw);body.append(filter,table);const recentErrors=el('details');recentErrors.append(el('summary','','系统错误与桥接状态'));const errorList=el('div','ccn-log-table');for(const e of (Array.isArray(data?.errors)?data.errors:[]).slice().reverse()){const line=el('div','ccn-log-row');line.append(el('small','',String(e.at||'').slice(11,23)),el('span','',String(e.code||'')));errorList.append(line);}if(!errorList.childElementCount)errorList.append(el('p','muted','无错误记录。'));recentErrors.append(errorList);body.append(recentErrors,details);
  const render=()=>{table.replaceChildren();const rows=logs.filter((e:any)=>filter.value==='all'||(filter.value==='error'?['error','cancelled','failed','cached','partial','unavailable'].includes(e.outcome):e.category===filter.value));if(!rows.length)table.append(el('p','muted','没有符合筛选条件的记录。'));for(const e of rows.slice().reverse()){const line=el('div','ccn-log-row');line.append(el('small','',String(e.at||'').slice(11,23)),el('span','',String(e.action||'')),el('span','ccn-log-state',String(e.outcome||'')),el('small','',`${e.durationMs??0} ms`));table.append(line);}};filter.onchange=render;render();
  foot.append(btn('刷新日志',()=>void this.action('diagnostics')),btn('清空本页日志',async()=>{await this.action('clear-diagnostics');await this.action('diagnostics');}),btn('复制 JSON',()=>void this.action('copy',JSON.stringify(data,null,2))),btn('下载文本',()=>void this.action('download-diagnostics-text',data)),btn('下载诊断 JSON',()=>void this.action('download-diagnostics',data),'primary'));
 };
}
