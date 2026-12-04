import katex from 'katex';
import { ImportedXmlComponent, type ParagraphChild } from 'docx';
import { xmlEscape } from './xml';
interface MathElement {localName:string;children:MathElement[];textContent:string;getAttribute(name:string):string|null;}
function parseMathML(xml:string):MathElement|null {
 const decode=(text:string)=>text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,(_s,e:string)=>e[0]==='#'?String.fromCodePoint(e[1].toLowerCase()==='x'?parseInt(e.slice(2),16):parseInt(e.slice(1),10)):({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '}[e.toLowerCase()]||''));
 type Mutable=MathElement&{parts:(Mutable|string)[]};const make=(name:string,attrs:Record<string,string>={}):Mutable=>({localName:name,children:[],parts:[],get textContent(){return this.parts.map(x=>typeof x==='string'?x:x.textContent).join('');},getAttribute(n){return attrs[n]??null;}});
 const root=make('root'),stack=[root];let count=0;for(const t of xml.match(/<!--[\s\S]*?-->|<[^>]+>|[^<]+/g)||[]){if(++count>100000)return null;if(t.startsWith('<!--')||t.startsWith('<?'))continue;if(t.startsWith('</')){if(stack.length>1)stack.pop();continue;}if(t.startsWith('<')){const match=/^<([\w:-]+)/.exec(t);if(!match)continue;const attrs:Record<string,string>={};for(const m of t.matchAll(/([\w:-]+)="([^"]*)"/g))attrs[m[1]]=decode(m[2]);const el=make(match[1].replace(/^.*:/,''),attrs);stack.at(-1)!.children.push(el);stack.at(-1)!.parts.push(el);if(!t.endsWith('/>'))stack.push(el);}else stack.at(-1)!.parts.push(decode(t));}
 const find=(el:MathElement):MathElement|null=>el.localName==='math'?el:el.children.map(find).find(Boolean)||null;return find(root);
}
/** Validates and renders a formula before any OMML/image fallback decision. */
export function renderMathML(tex:string,display=false):string|null {if(tex.length>100_000)return null;try{return katex.renderToString(tex,{displayMode:display,throwOnError:true,trust:false,strict:'ignore',output:'mathml',maxExpand:500,maxSize:20});}catch{return null;}}
/** KaTeX's parsed MathML is converted structurally, rather than storing TeX in a text run. */
export function mathToOMML(tex:string,display=false,cjkFont='SimSun'):ParagraphChild|null {
 const html=renderMathML(tex,display);if(!html)return null;
 const math=parseMathML(html);if(!math)return null;
 const run=(s:string,normal=false,variant='')=>{const script=variant.includes('double-struck')?'double-struck':variant.includes('fraktur')?'fraktur':variant.includes('script')?'script':variant.includes('sans-serif')?'sans-serif':variant==='monospace'?'monospace':'';const style=variant.includes('bold')?(variant.includes('italic')?'bi':'b'):variant==='normal'?'p':variant==='italic'?'i':'';const props=normal||variant==='normal'?'<m:nor/>':(script?'<m:scr m:val="'+script+'"/>':'')+(style?'<m:sty m:val="'+style+'"/>':'');return `<m:r>${props?'<m:rPr>'+props+'</m:rPr>':''}<w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math" w:eastAsia="${xmlEscape(cjkFont)}" w:hint="eastAsia"/></w:rPr><m:t xml:space="preserve">${xmlEscape(s)}</m:t></m:r>`;};
 let unsupported=false;const convert=(el:MathElement,depth=0):string=>{
  if(depth>120){unsupported=true;return '';}
  const cs=Array.from(el.children),at=(i:number)=>cs[i]?convert(cs[i],depth+1):'',all=()=>cs.map(x=>convert(x,depth+1)).join('');
  switch(el.localName){
   case 'math':case 'mrow':case 'mstyle':case 'semantics':return cs.filter(x=>x.localName!=='annotation'&&x.localName!=='annotation-xml').map(x=>convert(x,depth+1)).join('');
   case 'mi':case 'mn':case 'mo':return run(el.textContent||'',false,el.getAttribute('mathvariant')||'');case 'mtext':case 'ms':return run(el.textContent||'',true);case 'mspace':return run(' ');case 'annotation':return '';
   case 'mfrac':return `<m:f><m:fPr>${el.getAttribute('linethickness')==='0px'?'<m:type m:val="noBar"/>':''}</m:fPr><m:num>${at(0)}</m:num><m:den>${at(1)}</m:den></m:f>`;
   case 'msqrt':return `<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e>${all()}</m:e></m:rad>`;
   case 'mroot':return `<m:rad><m:deg>${at(1)}</m:deg><m:e>${at(0)}</m:e></m:rad>`;
   case 'msup':return `<m:sSup><m:e>${at(0)}</m:e><m:sup>${at(1)}</m:sup></m:sSup>`;
   case 'msub':return `<m:sSub><m:e>${at(0)}</m:e><m:sub>${at(1)}</m:sub></m:sSub>`;
   case 'msubsup':return `<m:sSubSup><m:e>${at(0)}</m:e><m:sub>${at(1)}</m:sub><m:sup>${at(2)}</m:sup></m:sSubSup>`;
   case 'munder':return `<m:limLow><m:e>${at(0)}</m:e><m:lim>${at(1)}</m:lim></m:limLow>`;
   case 'mover':{
    const rawAccent=cs[1]?.textContent||'';if(el.getAttribute('accent')==='true'&&['ˉ','¯','‾'].includes(rawAccent))return `<m:bar><m:barPr><m:pos m:val="top"/></m:barPr><m:e>${at(0)}</m:e></m:bar>`;
    const accent=({'^':'\u0302','~':'\u0303','˙':'\u0307','¨':'\u0308','ˇ':'\u030c','˘':'\u0306','´':'\u0301','`':'\u0300'} as Record<string,string>)[rawAccent]||rawAccent;if(el.getAttribute('accent')==='true'&&Array.from(accent).length===1)return `<m:acc><m:accPr><m:chr m:val="${xmlEscape(accent)}"/></m:accPr><m:e>${at(0)}</m:e></m:acc>`;
    return `<m:limUpp><m:e>${at(0)}</m:e><m:lim>${at(1)}</m:lim></m:limUpp>`;
   }
   case 'munderover':return `<m:limUpp><m:e><m:limLow><m:e>${at(0)}</m:e><m:lim>${at(1)}</m:lim></m:limLow></m:e><m:lim>${at(2)}</m:lim></m:limUpp>`;
   case 'mtable':return `<m:m><m:mPr><m:baseJc m:val="center"/></m:mPr>${cs.map(row=>`<m:mr>${Array.from(row.children).map(cell=>`<m:e>${convert(cell,depth+1)}</m:e>`).join('')}</m:mr>`).join('')}</m:m>`;
   case 'mtd':case 'mtr':return all();
   case 'mfenced':return `<m:d><m:dPr><m:begChr m:val="${xmlEscape(el.getAttribute('open')??'(')}"/><m:endChr m:val="${xmlEscape(el.getAttribute('close')??')')}"/></m:dPr><m:e>${all()}</m:e></m:d>`;
   case 'menclose':if(el.getAttribute('notation')==='box')return `<m:borderBox><m:e>${all()}</m:e></m:borderBox>`;unsupported=true;return '';
   default:unsupported=true;return '';
  }
 };
 const body=convert(math);if(unsupported||!body)return null;
 return ImportedXmlComponent.fromXmlString(`<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${body}</m:oMath>`) as unknown as ParagraphChild;
}
