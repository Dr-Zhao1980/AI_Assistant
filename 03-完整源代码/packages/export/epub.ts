import type { Conversation,MessageNode,ExportOptions } from '../core/types';
import { markdownToHTML } from './markdown';
import { KATEX_CSS } from './katex-css';
import { BASE_CSS } from './html';
import { HIGHLIGHT_CSS } from './highlight';
import { checkpoint,cleanContent,headline,dateLabel,safeRaster } from './shared';
import { xmlEscape,xmlClean } from './xml';
import { createZip,type ZipEntry } from './zip';
import { generatedHTMLFragment } from './dom';
export async function buildEPUB(c:Conversation,nodes:MessageNode[],o:ExportOptions):Promise<Blob>{
 const entries:ZipEntry[]=[{name:'mimetype',data:'application/epub+zip'},{name:'META-INF/container.xml',data:'<?xml version="1.0" encoding="UTF-8"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'}],manifest:string[]=[],spine:string[]=[],nav:string[]=[],ncx:string[]=[],images=new Map<string,string>();
 let font=0;const css=KATEX_CSS.replace(/data:font\/woff2;base64,([A-Za-z0-9+/=]+)/g,(_,data:string)=>{const path=`fonts/katex-${++font}.woff2`;entries.push({name:'OEBPS/'+path,data:Uint8Array.from(atob(data),x=>x.charCodeAt(0))});manifest.push(`<item id="font-${font}" href="${path}" media-type="font/woff2"/>`);return path;});
 function localImages(html:string):string{return html.replace(/src="(data:image\/(png|jpeg|gif|webp);base64,[a-zA-Z0-9+/=]+)"/g,(_whole,data:string,type:string)=>{let path=images.get(data);if(!path){path=`images/image-${images.size+1}.${type==='jpeg'?'jpg':type}`;images.set(data,path);entries.push({name:'OEBPS/'+path,data:Uint8Array.from(atob(data.slice(data.indexOf(',')+1)),x=>x.charCodeAt(0))});manifest.push(`<item id="image-${images.size}" href="${path}" media-type="image/${type}"/>`);}return `src="${path}"`;});}
 for(let i=0;i<nodes.length;i++){
  await checkpoint(o,i,nodes.length,'生成 EPUB 章节');const n=nodes[i],path=`chapter-${i+1}.xhtml`,title=headline(n,i);let body=`<article class="message"><h1>${xmlEscape(title)}</h1>${o.timestamps!==false?'<p class="meta">'+xmlEscape(dateLabel(n.createdAt))+'</p>':''}<div class="content">${markdownToHTML(cleanContent(n,o),o)}${n.reasoning?'<section><h2>思考过程</h2>'+markdownToHTML(n.reasoning,o)+'</section>':''}`;
  for(const a of n.attachments){const data=o.includeImages!==false?safeRaster(a.url):null;if(data)body+=`<p><img src="${data}" alt="${xmlEscape(a.name)}"/></p>`;else body+=`<p>附件：${xmlEscape(a.name)}（文件内容未嵌入）</p>`;}
  body+='</div></article>';const doc=generatedHTMLFragment(xmlClean(body));const xhtml=localImages(Array.from(doc.children).map(el=>new XMLSerializer().serializeToString(el)).join(''));
  entries.push({name:'OEBPS/'+path,data:`<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="zh-CN" xml:lang="zh-CN"><head><title>${xmlEscape(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head><body>${xhtml}</body></html>`});
  manifest.push(`<item id="chapter-${i+1}" href="${path}" media-type="application/xhtml+xml"${xhtml.includes('<math')?' properties="mathml"':''}/>`);spine.push(`<itemref idref="chapter-${i+1}"/>`);nav.push(`<li><a href="${path}">${xmlEscape(title)}</a></li>`);ncx.push(`<navPoint id="nav-${i+1}" playOrder="${i+1}"><navLabel><text>${xmlEscape(title)}</text></navLabel><content src="${path}"/></navPoint>`);
 }
 const title=xmlEscape(o.title||c.title),uid='urn:ccn:'+xmlEscape(c.id),modified=new Date().toISOString().replace(/\.\d+Z$/,'Z');
 entries.push({name:'OEBPS/style.css',data:css+'\n'+BASE_CSS+'\n'+HIGHLIGHT_CSS+'\nbody{padding:1em;background:#fff;color:#19212c}.message{border:0}.content img{max-width:100%}.katex-display{overflow-x:auto}.content{overflow-wrap:anywhere}'});
 entries.push({name:'OEBPS/nav.xhtml',data:`<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="zh-CN"><head><title>${title}</title></head><body><h1>${title}</h1><nav epub:type="toc" id="toc"><h2>目录</h2><ol>${nav.join('')}</ol></nav></body></html>`});
 entries.push({name:'OEBPS/toc.ncx',data:`<?xml version="1.0" encoding="UTF-8"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${uid}"/></head><docTitle><text>${title}</text></docTitle><navMap>${ncx.join('')}</navMap></ncx>`});
 entries.push({name:'OEBPS/package.opf',data:`<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="book-id">${uid}</dc:identifier><dc:title>${title}</dc:title><dc:language>zh-CN</dc:language><dc:creator>ChatGPT Conversation Navigator</dc:creator><meta property="dcterms:modified">${modified}</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="css" href="style.css" media-type="text/css"/>${manifest.join('')}</manifest><spine toc="ncx">${spine.join('')}</spine></package>`});
 const blob=await createZip(entries,o);return new Blob([blob],{type:'application/epub+zip'});
}
