import type { Attachment,Conversation,ExportOptions,MessageNode } from '../core/types';
import { assertNotCancelled,checkpoint,safeFilename,safeRaster,selectNodes } from './shared';
export type ResolvedResource={bytes:Uint8Array;mime:string}|{url:string;mime?:string}|null;
export interface ResourceOptions {
 explicitConsent:true;maxFileBytes?:number;maxTotalBytes?:number;timeoutMs?:number;signal?:AbortSignal;onProgress?:ExportOptions['onProgress'];captureLoaded?:boolean;
 /** The page bridge may resolve an authorized file ID; credentials never enter this module. */
 resolveFile?:(attachment:Attachment,signal?:AbortSignal)=>Promise<ResolvedResource>;
}
export interface ResourceBundle {files:{path:string;bytes:Uint8Array;mime:string}[];records:{nodeId:string;attachmentId:string;name:string;path?:string;status:'saved'|'unavailable';reason?:string}[];warnings:string[];}
const MIME_EXT:Record<string,string>={'image/png':'png','image/jpeg':'jpg','image/gif':'gif','image/webp':'webp','application/pdf':'pdf','text/plain':'txt','text/markdown':'md','text/csv':'csv','application/json':'json','text/html':'html','text/css':'css','application/javascript':'js','text/javascript':'js','application/vnd.openxmlformats-officedocument.wordprocessingml.document':'docx'};
function allowedURL(raw:string):URL|null {try{const u=new URL(raw);return u.protocol==='https:'&&!u.username&&!u.password&&(u.hostname==='chatgpt.com'||u.hostname==='chat.openai.com'||/(^|\.)oaiusercontent\.com$/.test(u.hostname))?u:null;}catch{return null;}}
function decodeRaster(raw:string):{bytes:Uint8Array;mime:string}|null{const data=safeRaster(raw);if(!data)return null;const comma=data.indexOf(',');return {mime:data.slice(5,data.indexOf(';')),bytes:Uint8Array.from(atob(data.slice(comma+1)),x=>x.charCodeAt(0))};}
function bytesKey(bytes:Uint8Array,mime:string):string{let a=2166136261,b=0x9e3779b9;for(let i=0;i<bytes.length;i++){a=Math.imul(a^bytes[i],16777619);b=Math.imul(b^bytes[i],2246822519);}return `${mime}:${bytes.length}:${a>>>0}:${b>>>0}`;}
function exactLoadedRoots(nodes:MessageNode[]):Map<string,Element[]>{
 const result=new Map<string,Element[]>();if(typeof document==='undefined')return result;
 const byId=new Map<string,string>();for(const n of nodes){byId.set(n.id,n.id);byId.set(n.messageId,n.id);}const selectors=['data-message-id','data-chatgpt-search-message-ids','data-chatgpt-search-unit-key','data-content-search-unit-key'];
 for(const el of document.querySelectorAll(selectors.map(s=>`[${s}]`).join(','))){let identities:string[]=[];for(const key of selectors){const value=el.getAttribute(key);if(!value)continue;if(key==='data-message-id')identities.push(value);else if(key.endsWith('unit-key'))identities.push(value.replace(/-(?:user|assistant|tool)$/,''));else identities.push(...value.split(/[^A-Za-z0-9_-]+/).filter(Boolean));}
  identities=[...new Set(identities)];const hits=identities.filter(id=>byId.has(id));if(!hits.length)continue;
  // Multi-message wrappers are used only if every declared identity is selected.
  // A more specific child data-message-id can still match a single chosen message.
  if(identities.some(id=>!byId.has(id)))continue;const nodeId=byId.get(hits[0])!;const list=result.get(nodeId)||[];list.push(el);result.set(nodeId,list);
 }
 for(const [id,roots]of result)result.set(id,roots.filter(el=>!roots.some(other=>other!==el&&other.contains(el))));return result;
}
/** Explicit selection only; no scroll, hidden history traversal or unrelated-page capture. */
export async function collectResources(conversation:Conversation,selection:ExportOptions,options:ResourceOptions):Promise<ResourceBundle>{
 if(options.explicitConsent!==true)throw new Error('附件下载需要明确选择。');
 const o={...selection,signal:options.signal??selection.signal,onProgress:options.onProgress??selection.onProgress},nodes=selectNodes(conversation,o),bundle:ResourceBundle={files:[],records:[],warnings:[]};
 const maxFile=Math.max(1024,Math.min(options.maxFileBytes??20*1024*1024,40*1024*1024)),maxTotal=Math.max(maxFile,Math.min(options.maxTotalBytes??60*1024*1024,160*1024*1024)),seen=new Map<string,string>(),savedAttachment=new Map<string,ResourceBundle['records'][number]>();let total=0;
 function save(nodeId:string,a:Attachment,resource:{bytes:Uint8Array;mime:string},existing?:ResourceBundle['records'][number]):boolean{
  const record=existing||{nodeId,attachmentId:a.id,name:a.name,status:'unavailable' as const};if(!existing)bundle.records.push(record);const mime=resource.mime.toLowerCase().split(';')[0],ext=MIME_EXT[mime];if(!ext){record.reason='文件 MIME 类型不在允许列表。';return false;}if(!resource.bytes.length||resource.bytes.length>maxFile){record.reason='文件为空或超过单文件容量限制。';return false;}
  const key=bytesKey(resource.bytes,mime);let path=seen.get(key);if(!path){if(total+resource.bytes.length>maxTotal){record.reason='超过本次资源总容量限制。';return false;}path=`${mime.startsWith('image/')?'images':'attachments'}/${String(bundle.files.length+1).padStart(4,'0')}-${safeFilename(a.name.replace(/\.[a-z0-9]{1,8}$/i,''),ext)}`;bundle.files.push({path,bytes:resource.bytes,mime});seen.set(key,path);total+=resource.bytes.length;}
  record.path=path;record.status='saved';delete record.reason;savedAttachment.set(nodeId+'\0'+a.id,record);return true;
 }
 async function requestURL(raw:string,signal:AbortSignal):Promise<{bytes:Uint8Array;mime:string}|null>{
  const url=allowedURL(raw);if(!url)return null;const response=await fetch(url.href,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal});if(!response.ok||!response.body)return null;const mime=(response.headers.get('content-type')??'').toLowerCase().split(';')[0];if(!MIME_EXT[mime])return null;
  const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;try{while(true){assertNotCancelled(o);const next=await reader.read();if(next.done)break;size+=next.value.length;if(size>maxFile||total+size>maxTotal)throw new Error('资源容量限制');chunks.push(next.value);}}catch(error){await reader.cancel().catch(()=>{});throw error;}finally{reader.releaseLock();}const bytes=new Uint8Array(size);let pos=0;for(const c of chunks){bytes.set(c,pos);pos+=c.length;}return {bytes,mime};
 }
 async function acquire(nodeId:string,a:Attachment,existing?:ResourceBundle['records'][number]):Promise<boolean>{
  const record=existing||{nodeId,attachmentId:a.id,name:a.name,status:'unavailable' as const};if(!existing)bundle.records.push(record);const inline=a.url?decodeRaster(a.url):null;if(inline)return save(nodeId,a,inline,record);
  const controller=new AbortController(),stop=()=>controller.abort();o.signal?.addEventListener('abort',stop,{once:true});const timer=setTimeout(stop,Math.min(options.timeoutMs??12000,30000));
  try{if(o.signal?.aborted)stop();let resource:{bytes:Uint8Array;mime:string}|null=null;if(a.url){try{resource=await requestURL(a.url,controller.signal);}catch{assertNotCancelled(o);if(controller.signal.aborted)throw new Error('资源下载超时');}}if(!resource&&options.resolveFile){const resolved=await options.resolveFile(a,controller.signal);if(resolved)resource='bytes'in resolved?resolved:await requestURL(resolved.url,controller.signal);}assertNotCancelled(o);if(resource)return save(nodeId,a,resource,record);record.reason='未取得可读取的资源字节；链接、内部文件指针或 Canvas 元数据不等于完整文件。';return false;}
  catch{assertNotCancelled(o);record.reason=controller.signal.aborted?'资源下载超时。':'资源受登录、CORS、容量、类型或有效期限制，未保存文件。';return false;}finally{clearTimeout(timer);o.signal?.removeEventListener('abort',stop);}
 }
 const attachments=nodes.flatMap(n=>n.attachments.map(a=>({nodeId:n.id,a})));for(let i=0;i<attachments.length;i++){await checkpoint(o,i,attachments.length,'下载所选消息资源',true);const{nodeId,a}=attachments[i];await acquire(nodeId,a);}
 if(options.captureLoaded!==false&&o.includeImages!==false){
  const roots=exactLoadedRoots(nodes),seenElements=new Set<Element>();let index=0;
  for(const [nodeId,elements]of roots)for(const root of elements)for(const el of root.querySelectorAll('img,canvas')){
   if(seenElements.has(el))continue;seenElements.add(el);await checkpoint(o,index++,seenElements.size,'保存已加载图片与 Canvas',true);
   const isCanvas=el.tagName.toLowerCase()==='canvas',a:Attachment={id:`dom-${isCanvas?'canvas':'image'}-${index}`,name:(el.getAttribute('alt')||`${isCanvas?'Canvas':'图片'}-${index}`).slice(0,120),kind:isCanvas?'canvas':'image',available:true};
   const fileId=el.getAttribute('data-file-id');if(fileId)a.id=fileId;let resource:{bytes:Uint8Array;mime:string}|null=null;
   try{const image=el as HTMLImageElement,canvas=el as HTMLCanvasElement;let output:HTMLCanvasElement;
    if(isCanvas){if(canvas.width<1||canvas.height<1||canvas.width*canvas.height>40_000_000)throw Error('尺寸限制');output=canvas;}
    else{if(!image.complete||!image.naturalWidth||!image.naturalHeight||image.naturalWidth*image.naturalHeight>40_000_000)throw Error('图像尚未加载或过大');const direct=decodeRaster(image.currentSrc||image.src);if(direct)resource=direct;output=document.createElement('canvas');output.width=image.naturalWidth;output.height=image.naturalHeight;const ctx=output.getContext('2d');if(!ctx)throw Error('Canvas不可用');if(!resource)ctx.drawImage(image,0,0);}
    if(!resource)resource=decodeRaster(output.toDataURL('image/png'));if(!isCanvas)output.width=output.height=0;
   }catch{/* Cross-origin tainted images are retried only through permitted resource URLs or resolver. */}
   if(resource){const key=bytesKey(resource.bytes,resource.mime),duplicate=bundle.records.some(r=>r.nodeId===nodeId&&r.path&&r.path===seen.get(key));if(!duplicate)save(nodeId,a,resource);}
   else if(!isCanvas){a.url=(el as HTMLImageElement).currentSrc||(el as HTMLImageElement).src;await acquire(nodeId,a);}
   else bundle.records.push({nodeId,attachmentId:a.id,name:a.name,status:'unavailable',reason:'Canvas 尚未绘制、超出容量或受跨域保护，无法读取像素。'});
  }
 }
 const missing=bundle.records.filter(r=>r.status==='unavailable').length;if(missing)bundle.warnings.push(`${missing} 个资源未取得文件内容；详见资源清单，未把链接或 Canvas 元数据当作已保存文件。`);
 await checkpoint(o,bundle.records.length,bundle.records.length,'资源收集完成',true);return bundle;
}
/** Read-only snapshot projection for HTML/PDF/DOCX/PNG/JSON; canonical cache is untouched. */
export function embedResourceImages(c:Conversation,bundle?:ResourceBundle):Conversation{
 if(!bundle)return c;const files=new Map(bundle.files.map(f=>[f.path,f])),nodes={...c.nodes};let changed=false;
 for(const record of bundle.records){if(record.status!=='saved'||!record.path||!nodes[record.nodeId])continue;const f=files.get(record.path);if(!f||!/^image\/(?:png|jpeg|gif|webp)$/.test(f.mime))continue;let binary='';for(let i=0;i<f.bytes.length;i+=32768)binary+=String.fromCharCode(...f.bytes.subarray(i,i+32768));const url=`data:${f.mime};base64,${btoa(binary)}`,n=nodes[record.nodeId],attachments=n.attachments.map(a=>({...a})),old=attachments.find(a=>a.id===record.attachmentId);if(old){old.url=url;old.available=true;}else attachments.push({id:record.attachmentId,name:record.name,kind:'image',url,available:true});nodes[record.nodeId]={...n,attachments};changed=true;
 }
 return changed?{...c,nodes}:c;
}
