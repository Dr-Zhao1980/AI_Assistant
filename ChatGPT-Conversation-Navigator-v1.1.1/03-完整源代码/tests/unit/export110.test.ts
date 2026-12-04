import {describe,it,expect,vi} from 'vitest';
import {JSDOM} from 'jsdom';
import {unzipSync,strFromU8} from 'fflate';
import {fixture110} from '../export110/fixture';
import {exportConversation,buildPrintHTML,markdownToHTML} from '../../packages/export';
import {mathToOMML} from '../../packages/export/math';
import {xmlClean} from '../../packages/export/xml';
import {generatedHTMLFragment} from '../../packages/export/dom';
import {collectResources,embedResourceImages} from '../../packages/export/resources';
const o={scope:'all' as const};
async function unzip(blob:Blob){return unzipSync(new Uint8Array(await blob.arrayBuffer()));}
describe('v1.1.0 export fidelity',()=>{
 it('renders every supported math delimiter, leaving code literals intact',()=>{const html=markdownToHTML(String.raw`Inline $x^2$ and \(y^2\).

$$\frac{a}{b}$$

\[\sqrt{x}\]

`+'`$literal$`',o);const doc=new JSDOM(html).window.document;expect(doc.querySelectorAll('.katex')).toHaveLength(4);expect(doc.querySelectorAll('.math-fallback')).toHaveLength(0);});

 it('does not let Setext headings consume multiline matrix equations',()=>{const source=String.raw`令
\[
\vec W
=
\begin{pmatrix}\rho\\[2pt]\rho u\\[4pt]\rho E\end{pmatrix}
\]
继续
\[
\vec{\partial}_{t,\;3\times3}\vec W = \vec0,\quad\gamma_{\mathrm L}=\frac1{\sqrt{1-u^2/c^2}}.
\]`;
 const html=markdownToHTML(source,o),d=new JSDOM(html).window.document;expect(d.querySelectorAll('.katex')).toHaveLength(2);expect(d.querySelectorAll('.math-fallback,h2')).toHaveLength(0);expect(d.querySelectorAll('mtable')).toHaveLength(1);
 });
 it('uses real projected leaves instead of classifying every visible message as a branch',async()=>{const html=await(await exportConversation(fixture110(),'html',o)).blob.text();const doc=new JSDOM(html).window.document;expect(doc.querySelectorAll('#branch option')).toHaveLength(3);expect(doc.querySelectorAll('.message')).toHaveLength(6);expect(doc.querySelectorAll('.syntax-keyword').length).toBeGreaterThan(0);});
 it('makes print view entirely offline with fonts and formulas',async()=>{const html=await buildPrintHTML(fixture110(),o);expect(html).toContain('data:font/woff2;base64,');expect(html).toContain('document.fonts.ready');expect(html).toContain('katex-display');expect(html).not.toMatch(/<script\s+src=/);});
 it('converts fractions, roots, matrices, scripts and integrals to OMML',async()=>{const files=await unzip((await exportConversation(fixture110(),'docx',o)).blob),xml=strFromU8(files['word/document.xml']);for(const tag of ['<m:oMath','<m:f>','<m:rad>','<m:m>','<m:sSup>'])expect(xml).toContain(tag);expect(xml).toMatch(/w:eastAsia="(?:Microsoft YaHei|Noto Sans CJK SC|PingFang SC)"/);expect(xml).toContain('w:lang');expect(xml).toContain('<m:bar>');expect(xml).toContain('Consolas');expect(xml).toContain('Cambria Math');expect(xml).toContain('中文不会乱码');expect(new JSDOM(xml,{contentType:'application/xml'}).window.document.querySelector('parsererror')).toBeNull();});
 it('rejects unsupported structural conversion so the caller chooses a PNG fallback',()=>{expect(mathToOMML(String.raw`\phantom{x}+y`)).toBeNull();expect(mathToOMML(String.raw`\notacommand`)).toBeNull();});
 it('filters XML controls and invalid scalars while preserving Chinese and emoji',async()=>{const c=fixture110();c.nodes.u1.content='中文\u0000\u000b\uffff\ud800符号😀';const files=await unzip((await exportConversation(c,'docx',{scope:'selected',selectedIds:['u1']})).blob),xml=strFromU8(files['word/document.xml']);expect(xml).toContain('中文符号😀');expect(xmlClean('a\u001fb\uFDD0😀')).toBe('ab😀');});
 it('generates XeLaTeX source with escaped prose and preserved math/code',async()=>{const tex=await(await exportConversation(fixture110(),'tex',o)).blob.text();expect(tex).toContain('ctexart');expect(tex).toContain('amsmath,amssymb');expect(tex).toContain('\\begin{lstlisting}');expect(tex).toContain('\\frac{1}{n}');expect(tex).toContain('\\end{document}');});
 it('writes UTF8 BOM CSV and neutralizes spreadsheet formulas',async()=>{const c=fixture110();c.nodes.u1.content='=1+1,"中文"\n第二行';const r=await exportConversation(c,'csv',o),bytes=new Uint8Array(await r.blob.arrayBuffer()),csv=await r.blob.text();expect(Array.from(bytes.slice(0,3))).toEqual([239,187,191]);expect(csv).toContain('"\'=1+1,""中文""\n第二行"');expect(csv).toContain('思考过程');expect(csv).toContain('branch:u2-edit');});
 it('generates valid XLSX with every long Unicode cell retained in continuation rows',async()=>{const c=fixture110();c.nodes.u1.content='中'.repeat(31999)+'😀尾'.repeat(1000);const f=await unzip((await exportConversation(c,'xlsx',{scope:'selected',selectedIds:['u1']})).blob),xml=strFromU8(f['xl/worksheets/sheet1.xml']);const d=new JSDOM(xml,{contentType:'application/xml'}).window.document;const body=Array.from(d.querySelectorAll('c[r^="F"] t')).slice(1).map(el=>el.textContent).join('');expect(body).toBe(c.nodes.u1.content);expect(xml).toContain('t="inlineStr"');expect(f['[Content_Types].xml']).toBeDefined();});
 it('packages enhanced Markdown with YAML, folded reasoning and actual image bytes',async()=>{const c=fixture110();c.nodes.a1.attachments=[{id:'sample',name:'sample.png',kind:'image',available:true,url:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j5n8AAAAASUVORK5CYII='}];const r=await exportConversation(c,'obsidian',o),f=await unzip(r.blob),md=strFromU8(f[Object.keys(f).find(x=>x.endsWith('.md'))!]);expect(r.filename).toMatch(/\.zip$/);expect(md).toContain('---\ntitle:');expect(md).toContain('> [!info]-');expect(Object.keys(f).filter(x=>x.startsWith('images/'))).toHaveLength(1);});
 it('exports a single Markdown when image packaging is disabled',async()=>{const r=await exportConversation(fixture110(),'notion',{...o,packageAssets:false,frontmatter:false});expect(r.filename).toMatch(/\.md$/);const md=await r.blob.text();expect(md).not.toContain('---\ntitle:');expect(md).toContain('<details>');});

 it('reports invalid formulas without pretending a source-code screenshot is a rendered formula',async()=>{const c=fixture110();c.nodes.u1.content=String.raw`$\notacommand$`;const r=await exportConversation(c,'docx',{scope:'selected',selectedIds:['u1']}),f=await unzip(r.blob);expect(r.warnings.some(w=>w.includes('无效'))).toBe(true);expect(strFromU8(f['word/document.xml'])).toContain('公式无法排版');expect(Object.keys(f).filter(p=>p.startsWith('word/media/'))).toHaveLength(0);});
 it('uses a file resolver without storing credentials and embeds bytes only into an export snapshot',async()=>{const c=fixture110(),bytes=Uint8Array.from([137,80,78,71]);c.nodes.u1.attachments=[{id:'file-example',name:'resolved.png',kind:'image',available:false}];const resolve=vi.fn(async()=>({bytes,mime:'image/png'}));const bundle=await collectResources(c,{scope:'selected',selectedIds:['u1']},{explicitConsent:true,resolveFile:resolve,captureLoaded:false});expect(resolve).toHaveBeenCalledTimes(1);expect(bundle.records[0].status).toBe('saved');expect(bundle.files[0].path).toMatch(/^images\//);const snapshot=embedResourceImages(c,bundle);expect(c.nodes.u1.attachments[0].url).toBeUndefined();expect(snapshot.nodes.u1.attachments[0].url).toMatch(/^data:image\/png/);expect(JSON.stringify(bundle.records)).not.toContain('https://');});

 it('tries the file resolver after a stale direct URL or CORS failure, while preserving cancellation',async()=>{const c=fixture110();c.nodes.u1.attachments=[{id:'file-example',name:'image.png',kind:'image',available:true,url:'https://files.oaiusercontent.com/expired'}];const resolve=vi.fn(async()=>({bytes:new Uint8Array([137,80,78,71]),mime:'image/png'}));vi.stubGlobal('fetch',vi.fn(async()=>{throw new TypeError('CORS failure')}));try{const b=await collectResources(c,{scope:'selected',selectedIds:['u1']},{explicitConsent:true,resolveFile:resolve,captureLoaded:false});expect(b.records[0].status).toBe('saved');expect(resolve).toHaveBeenCalledTimes(1);const ctrl=new AbortController();ctrl.abort();await expect(collectResources(c,{scope:'all',signal:ctrl.signal},{explicitConsent:true,resolveFile:resolve})).rejects.toMatchObject({name:'AbortError'});expect(resolve).toHaveBeenCalledTimes(1);}finally{vi.unstubAllGlobals();}});

 it('preserves case-sensitive SVG math geometry without a TrustedHTML sink',()=>{const d=new JSDOM('').window.document,f=generatedHTMLFragment('<svg viewBox="0 0 100 20" preserveAspectRatio="xMinYMin slice"><path d="M0 0L100 20"/></svg>',d),svg=f.querySelector('svg')!;expect(svg.getAttribute('viewBox')).toBe('0 0 100 20');expect(svg.getAttribute('preserveAspectRatio')).toBe('xMinYMin slice');expect(svg.namespaceURI).toBe('http://www.w3.org/2000/svg');});
 it('writes EPUB3 mimetype first and valid XHTML, manifest and navigation',async()=>{const win=new JSDOM('').window;vi.stubGlobal('document',win.document);vi.stubGlobal('DOMParser',win.DOMParser);vi.stubGlobal('XMLSerializer',win.XMLSerializer);try{const r=await exportConversation(fixture110(),'epub',o),bytes=new Uint8Array(await r.blob.arrayBuffer()),f=unzipSync(bytes);expect(strFromU8(f.mimetype)).toBe('application/epub+zip');expect(new DataView(bytes.buffer).getUint16(8,true)).toBe(0);expect(strFromU8(bytes.slice(30,38))).toBe('mimetype');for(const [name,data]of Object.entries(f))if(/\.(opf|xhtml|ncx|xml)$/.test(name))expect(new JSDOM(strFromU8(data),{contentType:'application/xml'}).window.document.querySelector('parsererror')).toBeNull();expect(strFromU8(f['OEBPS/package.opf'])).toContain('properties="nav"');expect(Object.keys(f).filter(x=>x.includes('chapter-'))).toHaveLength(6);}finally{vi.unstubAllGlobals();}});
});
