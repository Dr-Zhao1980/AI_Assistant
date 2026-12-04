import type { Conversation,MessageNode,ExportOptions } from '../core/types';
import { buildHTML } from './html';
import { rasterizeHTML } from './raster';
import { generatedHTMLFragment } from './dom';
export async function buildPNG(c:Conversation,nodes:MessageNode[],o:ExportOptions):Promise<Blob>{
 const html=await buildHTML(c,nodes,{...o,toc:false,theme:'light'},true);const doc=generatedHTMLFragment(html);const paper=doc.querySelector('.paper')!;paper.querySelectorAll('.toolbar,.no-print,#empty').forEach(el=>el.remove());
 const css=(doc.querySelector('style')?.textContent||'')+'\n.ccn-raster{font:15px/1.72 "Microsoft YaHei","Noto Sans CJK SC",Arial,sans-serif}.paper{border:0;border-radius:0;padding:40px;width:100%;max-width:none}';
 return (await rasterizeHTML(paper.outerHTML,css,960,(o as ExportOptions&{pngScale?:number}).pngScale??2,o)).blob;
}
