import { Zlib } from 'fflate';
import type { ExportOptions } from '../core/types';
import { assertNotCancelled, checkpoint } from './shared';
import { generatedHTMLFragment } from './dom';

const crcTable=Uint32Array.from({length:256},(_,i)=>{let n=i;for(let j=0;j<8;j++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
function chunk(type:string,data:Uint8Array):Uint8Array{const out=new Uint8Array(data.length+12),v=new DataView(out.buffer);v.setUint32(0,data.length);for(let i=0;i<4;i++)out[i+4]=type.charCodeAt(i);out.set(data,8);let crc=0xffffffff;for(let i=4;i<out.length-4;i++)crc=crcTable[(crc^out[i])&255]^(crc>>>8);v.setUint32(out.length-4,(crc^0xffffffff)>>>0);return out;}
function dataURL(svg:string):string {const bytes=new TextEncoder().encode(svg);let bin='';for(let i=0;i<bytes.length;i+=32768)bin+=String.fromCharCode(...bytes.subarray(i,i+32768));return 'data:image/svg+xml;base64,'+btoa(bin);}
async function waitImage(img:HTMLImageElement,signal?:AbortSignal):Promise<void>{if(img.complete&&img.naturalWidth)return;await new Promise<void>((resolve,reject)=>{const clean=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);img.onload=null;img.onerror=null;};const abort=()=>{clean();reject(new DOMException('已取消','AbortError'));};const timer=setTimeout(()=>{clean();reject(new Error('图片渲染超时'));},20000);img.onload=()=>{clean();resolve();};img.onerror=()=>{clean();reject(new Error('浏览器无法绘制离线矢量图像'));};signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();});}
export interface RasterResult {blob:Blob;width:number;height:number;cssWidth:number;cssHeight:number;}
/** Rasterize offscreen owned content, without touching the ChatGPT scroll position. */
export async function rasterizeHTML(html:string,css:string,width:number,scale:number,o:ExportOptions,transparent=false,tight=false):Promise<RasterResult>{
 if(typeof document==='undefined')throw new Error('PNG / 公式图片需要浏览器绘图环境。');
 assertNotCancelled(o);width=Math.max(160,Math.min(1600,Math.round(width)));scale=Math.max(1,Math.min(3,scale));
 const host=document.createElement('div');host.style.cssText=`position:fixed;left:-20000px;top:0;width:${width}px;z-index:-2147483648;pointer-events:none;visibility:visible;`;host.setAttribute('aria-hidden','true');
 const root=host.attachShadow({mode:'closed'}),style=document.createElement('style');style.textContent=css;const content=document.createElement('div');content.className='ccn-raster';content.style.cssText=`box-sizing:border-box;width:${width}px;color:#19212c;background:${transparent?'transparent':'white'};`;content.append(generatedHTMLFragment(html));root.append(style,content);document.documentElement.append(host);
 try{
  if(document.fonts?.ready)await Promise.race([document.fonts.ready,new Promise(resolve=>setTimeout(resolve,12000))]);
  for(const img of Array.from(content.querySelectorAll('img'))){img.loading='eager';if(img.src)await waitImage(img,o.signal);}
  await new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())));assertNotCancelled(o);
  if(tight&&content.firstElementChild){width=Math.max(16,Math.min(width,Math.ceil(content.firstElementChild.getBoundingClientRect().width)+4));content.style.width=width+'px';}
  const cssHeight=Math.ceil(Math.max(content.scrollHeight,content.getBoundingClientRect().height)),pw=Math.ceil(width*scale),ph=Math.ceil(cssHeight*scale);
  if(!ph||pw*ph>500_000_000||ph>2_000_000)throw new Error('所选内容过长，超过安全图片体积；请勾选较少消息分次导出，内容未被截断。');
  const serialized=new XMLSerializer().serializeToString(content),svgStyle=new XMLSerializer().serializeToString(style),parts:BlobPart[]=[new Uint8Array([137,80,78,71,13,10,26,10])];const ihdr=new Uint8Array(13),iv=new DataView(ihdr.buffer);iv.setUint32(0,pw);iv.setUint32(4,ph);ihdr[8]=8;ihdr[9]=6;parts.push(chunk('IHDR',ihdr) as BlobPart);
  let error:Error|undefined;const compressor=new Zlib({level:5},(data)=>{try{parts.push(chunk('IDAT',data) as BlobPart);}catch(e){error=e as Error;}});
  const canvas=document.createElement('canvas');canvas.width=pw;const tilePixels=Math.min(4096,Math.max(256,Math.floor(16_000_000/(pw*4))));
  for(let py=0;py<ph;py+=tilePixels){
   await checkpoint(o,py,ph,'绘制高清长图',true);const tileH=Math.min(tilePixels,ph-py);canvas.height=tileH;const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw new Error('Canvas 2D 不可用');
   const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${pw}" height="${tileH}" viewBox="0 ${py/scale} ${width} ${tileH/scale}"><foreignObject x="0" y="0" width="${width}" height="${cssHeight}"><div xmlns="http://www.w3.org/1999/xhtml">${svgStyle}${serialized}</div></foreignObject></svg>`;
   const img=new Image();img.src=dataURL(svg);await waitImage(img,o.signal);ctx.drawImage(img,0,0,pw,tileH);assertNotCancelled(o);
   const data=ctx.getImageData(0,0,pw,tileH).data,rowLength=pw*4,scanlines=new Uint8Array((rowLength+1)*tileH);for(let row=0;row<tileH;row++)scanlines.set(data.subarray(row*rowLength,(row+1)*rowLength),row*(rowLength+1)+1);
   for(let at=0;at<scanlines.length;at+=262144){compressor.push(scanlines.subarray(at,at+262144),false);assertNotCancelled(o);if(error)throw error;}
  }
  compressor.push(new Uint8Array(),true);if(error)throw error;parts.push(chunk('IEND',new Uint8Array()) as BlobPart);canvas.width=canvas.height=0;
  return {blob:new Blob(parts,{type:'image/png'}),width:pw,height:ph,cssWidth:width,cssHeight};
 }finally{host.remove();}
}
