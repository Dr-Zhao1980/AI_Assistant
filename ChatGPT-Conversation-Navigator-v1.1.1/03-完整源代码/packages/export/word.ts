import {
  AlignmentType, BorderStyle, Document, ExternalHyperlink, Footer, Header, HeadingLevel,
  ImageRun, InternalHyperlink, LevelFormat, Packer, PageNumber, Paragraph, ShadingType,
  Table, TableCell, TableOfContents, TableRow, TextRun, WidthType,
  type IRunOptions, type ParagraphChild, type IParagraphOptions, type INumberingOptions,
} from 'docx';
import type { Tokens } from 'marked';
import type { Conversation, MessageNode, ExportOptions } from '../core/types';
import { checkpoint, cleanContent, dateLabel, headline, makeManifest, safeLink, safeRaster } from './shared';
import { createMarkdownParser, mathHTML } from './markdown';
import { mathToOMML,renderMathML } from './math';
import { xmlClean } from './xml';
import { rasterizeHTML } from './raster';
import { KATEX_CSS } from './katex-css';

function availableFont(candidates:string[],fallback:string):string {
 if(typeof document==='undefined')return fallback;
 try{const ctx=document.createElement('canvas').getContext('2d');if(!ctx)return fallback;const sample='mmmmWWW中文汉字测试0123456789';for(const candidate of candidates){let changed=0;for(const base of ['monospace','serif']){ctx.font='64px '+base;const baseline=ctx.measureText(sample).width;ctx.font='64px "'+candidate+'", '+base;if(Math.abs(ctx.measureText(sample).width-baseline)>.01)changed++;}if(changed>=1)return candidate;}}catch{/* Deterministic platform fallback below. */}return fallback;
}
const CJK_FONT=availableFont(typeof navigator!=='undefined'&&/Mac/.test(navigator.platform)?['PingFang SC','Noto Sans CJK SC','Microsoft YaHei','SimSun']:typeof navigator!=='undefined'&&!/Win/.test(navigator.platform)?['Noto Sans CJK SC','Source Han Sans SC','WenQuanYi Micro Hei','Microsoft YaHei','SimSun']:['Microsoft YaHei','Noto Sans CJK SC','SimSun','PingFang SC'],typeof navigator!=='undefined'&&!/Win/.test(navigator.platform)?'Noto Sans CJK SC':'Microsoft YaHei');
const CODE_LATIN_FONT=availableFont(['Consolas','DejaVu Sans Mono','Liberation Mono'],'Consolas');
const BODY_FONT={ascii:'Calibri',hAnsi:'Calibri',eastAsia:CJK_FONT,cs:'Arial',hint:'eastAsia'};
const CODE_FONT={ascii:CODE_LATIN_FONT,hAnsi:CODE_LATIN_FONT,eastAsia:CJK_FONT==='Microsoft YaHei'?'SimSun':CJK_FONT,cs:'Arial',hint:'eastAsia'};
const BODY_LANGUAGE={value:'zh-CN',eastAsia:'zh-CN'};
const noBorder={style:BorderStyle.NONE,size:0,color:'FFFFFF'};
type Block=Paragraph|Table|TableOfContents;
type Token=Tokens.Generic;
function rasterSize(bytes:Uint8Array,type:string):{width:number;height:number}|null{
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let width=0,height=0;
  if(type==='png'&&bytes.length>=24&&view.getUint32(0)===0x89504e47){width=view.getUint32(16);height=view.getUint32(20);}
  else if(type==='gif'&&bytes.length>=10&&String.fromCharCode(...bytes.slice(0,3))==='GIF'){width=view.getUint16(6,true);height=view.getUint16(8,true);}
  else if(type==='jpeg'&&bytes.length>=4&&view.getUint16(0)===0xffd8){let offset=2;while(offset+8<bytes.length){if(bytes[offset]!==0xff){offset++;continue;}const marker=bytes[offset+1];if(marker===0xd8||marker===0xd9){offset+=2;continue;}const length=view.getUint16(offset+2);if(length<2||offset+length+2>bytes.length)break;if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)){height=view.getUint16(offset+5);width=view.getUint16(offset+7);break;}offset+=length+2;}}
  if(width<1||height<1||width>40000||height>40000||width*height>100_000_000)return null;
  const scale=Math.min(1,420/width,560/height);return {width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))};
}
function textOf(tokens:Token[]):string{return tokens.map(t=>Array.isArray(t.tokens)?textOf(t.tokens):String(t.text??'')).join('');}
function inlines(tokens:Token[],style:IRunOptions={},maths:Map<string,ParagraphChild>=new Map()):ParagraphChild[]{
  style={font:BODY_FONT,language:BODY_LANGUAGE,...style};
  return tokens.flatMap((t):ParagraphChild[]=>{
    if(t.type==='ccnInlineMath')return [maths.get('inline:'+String(t.text))??new TextRun({...style,text:'[无法渲染的公式]',color:'A03A2B'})];
    if(t.type==='strong')return inlines(t.tokens??[],{...style,bold:true},maths);
    if(t.type==='em')return inlines(t.tokens??[],{...style,italics:true},maths);
    if(t.type==='del')return inlines(t.tokens??[],{...style,strike:true},maths);
    if(t.type==='codespan')return [new TextRun({...style,text:String(t.text),font:CODE_FONT,size:19,shading:{type:ShadingType.CLEAR,fill:'F1F3F5'}})];
    if(t.type==='br')return [new TextRun({...style,break:1})];
    if(t.type==='link'){const url=safeLink(t.href);return url?[new ExternalHyperlink({link:url,children:[new TextRun({...style,text:textOf(t.tokens??[]),color:'246B62',underline:{}})]})]:inlines(t.tokens??[],style,maths);}
    if(t.type==='image'){const url=safeLink(t.href);return [new TextRun({...style,italics:true,text:`[图片：${t.text||'未命名'}${url?'；'+url:''}；参见附件清单]`})];}
    if(Array.isArray(t.tokens))return inlines(t.tokens,style,maths);
    return [new TextRun({...style,text:String(t.text??t.raw??'')})];
  });
}

export async function buildDocx(c:Conversation,nodes:MessageNode[],o:ExportOptions):Promise<Blob>{
  c={...c,title:xmlClean(c.title)};o={...o,title:o.title?xmlClean(o.title):undefined};nodes=nodes.map(n=>({...n,content:xmlClean(n.content),reasoning:n.reasoning?xmlClean(n.reasoning):undefined,label:n.label?xmlClean(n.label):undefined,note:n.note?xmlClean(n.note):undefined,attachments:n.attachments.map(a=>({...a,name:xmlClean(a.name)}))}));
  const manifest=makeManifest(c,nodes,o);const body:Block[]=[];const parser=createMarkdownParser(o);let listCounter=0;
  const maths=new Map<string,ParagraphChild>();const formulas=new Map<string,{tex:string;display:boolean}>();
  function findMath(value:unknown):void{if(!value||typeof value!=='object')return;if(Array.isArray(value)){value.forEach(findMath);return;}const t=value as Token;if(t.type==='ccnInlineMath'||t.type==='ccnBlockMath'){const display=t.type==='ccnBlockMath',tex=String(t.text);formulas.set((display?'block:':'inline:')+tex,{tex,display});}for(const [k,v] of Object.entries(value))if(k!=='links'&&v&&typeof v==='object')findMath(v);}
  for(const n of nodes){findMath(parser.lexer(cleanContent(n,o)));if(n.reasoning)findMath(parser.lexer(n.reasoning));}
  let fi=0;for(const [key,f] of formulas){await checkpoint(o,fi++,formulas.size,'转换 Word 原生数学公式',true);const omml=mathToOMML(f.tex,f.display,CJK_FONT);if(omml){maths.set(key,omml);continue;}
    if(!renderMathML(f.tex,f.display)){maths.set(key,new TextRun({text:'[公式无法排版，原始 LaTeX：'+xmlClean(f.tex)+']',font:CODE_FONT,color:'9B3D31',size:19}));continue;}
    const raster=await rasterizeHTML('<span class="formula">'+mathHTML(f.tex,f.display)+'</span>',KATEX_CSS+'\n.ccn-raster{font:20px "Cambria Math","Microsoft YaHei",serif}.formula{display:inline-block;padding:2px}.katex-display{margin:0!important;display:inline-block}',420,3,o,true,true);
    maths.set(key,new ImageRun({data:new Uint8Array(await raster.blob.arrayBuffer()),type:'png',transformation:{width:raster.cssWidth,height:raster.cssHeight},altText:{title:'LaTeX 公式（兼容图片）',description:f.tex,name:'Formula'}}));
  }
  const inline=(tokens:Token[],style:IRunOptions={})=>inlines(tokens,style,maths);
  const lists:INumberingOptions['config'][number][]=[];
  const paragraph=(children:ParagraphChild[],options:IParagraphOptions={})=>new Paragraph({children,spacing:{after:130,line:300},...options});
  function blocks(tokens:Token[],depth=0,extras:IParagraphOptions={}):Block[]{
    const result:Block[]=[];
    for(const t of tokens){
      if(t.type==='space')continue;
      if(t.type==='heading'){const level=[HeadingLevel.HEADING_2,HeadingLevel.HEADING_3,HeadingLevel.HEADING_4,HeadingLevel.HEADING_5,HeadingLevel.HEADING_6][Math.min(4,Math.max(0,Number(t.depth)-1))];result.push(paragraph(inline(t.tokens??[]),{...extras,heading:level,keepNext:true,spacing:{before:200,after:100}}));continue;}
      if(t.type==='ccnBlockMath'){result.push(paragraph([maths.get('block:'+String(t.text))??new TextRun('[无法渲染的公式]')],{...extras,alignment:AlignmentType.CENTER,spacing:{before:120,after:180}}));continue;}
      if(t.type==='code'){
        if(o.includeCode===false){result.push(paragraph([new TextRun('[代码块未导出]')],extras));continue;}
        result.push(paragraph([new TextRun({text:(t.lang==='mermaid'?'Mermaid 源码':String(t.lang||'CODE')),size:17,color:'596574'})],{...extras,keepNext:true,spacing:{before:140,after:70}}));
        const lines=String(t.text).split('\n');for(let j=0;j<lines.length;j++)result.push(paragraph([new TextRun({text:lines[j]||' ',font:CODE_FONT,size:18})],{...extras,shading:{type:ShadingType.CLEAR,fill:'F3F5F7'},indent:{left:160,right:160},spacing:{line:240,after:j===lines.length-1?150:0},keepNext:false,keepLines:false}));continue;
      }
      if(t.type==='table'){
        const count=Math.max(1,t.header.length),width=9500;
        const cell=(x:Token,header:boolean)=>new TableCell({width:{size:Math.floor(width/count),type:WidthType.DXA},margins:{top:90,bottom:90,left:110,right:110},...(header?{shading:{fill:'EDF1F4',type:ShadingType.CLEAR}}:{}),children:[paragraph(inline(x.tokens??[],{bold:header,size:20}),{spacing:{line:280,after:0},keepNext:header})]});
        const rows=[new TableRow({tableHeader:true,cantSplit:true,children:t.header.map((x:Token)=>cell(x,true))}),...t.rows.map((r:Token[])=>new TableRow({cantSplit:false,children:r.map(x=>cell(x,false))}))];
        result.push(new Table({width:{size:width,type:WidthType.DXA},columnWidths:Array(count).fill(Math.floor(width/count)),rows,borders:{top:{style:BorderStyle.SINGLE,size:4,color:'D5DAE0'},bottom:{style:BorderStyle.SINGLE,size:4,color:'D5DAE0'},left:{style:BorderStyle.SINGLE,size:4,color:'D5DAE0'},right:{style:BorderStyle.SINGLE,size:4,color:'D5DAE0'},insideHorizontal:{style:BorderStyle.SINGLE,size:4,color:'D5DAE0'},insideVertical:{style:BorderStyle.SINGLE,size:4,color:'D5DAE0'}}}));result.push(paragraph([]));continue;
      }
      if(t.type==='list'){
        const reference=`ccn-list-${listCounter++}`;const level=Math.min(depth,8);
        if(t.ordered)lists.push({reference,levels:Array.from({length:9},(_,i)=>({level:i,format:LevelFormat.DECIMAL,text:`%${i+1}.`,start:Math.max(1,Number(t.start)||1),alignment:AlignmentType.START,style:{paragraph:{indent:{left:360*(i+1),hanging:240}}}}))});
        for(const item of t.items as Token[]){let first=true;const children:Token[]=item.tokens??[];for(const sub of children){const base:IParagraphOptions=t.ordered?{numbering:{reference,level}}:{bullet:{level}};if(sub.type==='list'){result.push(...blocks([sub],depth+1));continue;}const paraOpts=first?{...extras,...base}:{...extras,indent:{left:360*(level+1)}};result.push(...blocks([sub],depth,paraOpts));first=false;}}
        continue;
      }
      if(t.type==='blockquote'){result.push(...blocks(t.tokens??[],depth,{...extras,indent:{left:360,right:160},border:{left:{style:BorderStyle.SINGLE,size:12,color:'D9DFE4',space:8}}}));continue;}
      if(t.type==='hr'){result.push(paragraph([],{border:{bottom:{style:BorderStyle.SINGLE,size:4,color:'D9DFE4'}},spacing:{before:150,after:150}}));continue;}
      if(t.type==='html'){result.push(paragraph([new TextRun({text:String(t.text),font:CODE_FONT})],extras));continue;}
      result.push(paragraph(Array.isArray(t.tokens)?inline(t.tokens):[new TextRun(String(t.text??''))],extras));
    }
    return result;
  }
  body.push(paragraph([new TextRun({text:o.title||c.title,size:40,bold:true,color:'19212C'})],{heading:HeadingLevel.TITLE,spacing:{after:220}}));
  body.push(paragraph([new TextRun({text:`${nodes.length} 条消息 · ${c.completeness==='complete'?'结构化记录':'部分已获取'} · ${manifest.exportedAt.slice(0,10)}`,size:19,color:'596574'})]));
  for(const warning of manifest.warnings)body.push(paragraph([new TextRun({text:warning,size:19,color:'72571C'})]));
  body.push(paragraph([new TextRun({text:'公式优先保存为 Word 原生可编辑 OMML；无法转换的复杂结构使用高清透明图片，并在图片替代文字中保留公式源码。',size:18,color:'596574'})]));
  if(o.toc!==false){body.push(new TableOfContents('消息目录',{hyperlink:true,headingStyleRange:'1-3'}));body.push(paragraph([new TextRun({text:'若目录未显示页码，在 Word 中右键目录并选择“更新域”。',size:18,color:'596574'})]));}
  const active=new Set(c.activePath);
  for(let i=0;i<nodes.length;i++){
    await checkpoint(o,i,nodes.length,'生成 Word 文档');const n=nodes[i];
    body.push(paragraph([new TextRun({text:headline(n,i),bold:true})],{heading:HeadingLevel.HEADING_1,keepNext:true,spacing:{before:320,after:100}}));
    const meta=[o.timestamps!==false?dateLabel(n.createdAt):'',active.has(n.id)?'当前分支':'历史分支',o.scope==='all'||o.scope==='subtree'?`节点 ${n.id}；父节点 ${n.parentId??'无'}`:''].filter(Boolean).join(' · ');
    body.push(paragraph([new TextRun({text:xmlClean(meta),size:17,color:'596574'})],{keepNext:true,spacing:{after:160}}));
    if(n.reasoning){body.push(paragraph([new TextRun({text:'思考过程 / Reasoning',bold:true,color:'596574'})],{keepNext:true}));body.push(...blocks(parser.lexer(n.reasoning) as Token[]));}
    body.push(...blocks(parser.lexer(n.status==='unavailable'?'[原消息内容不可用]':cleanContent(n,o)) as Token[]));
    if(n.note)body.push(paragraph([new TextRun({text:'本地备注：'+n.note,size:19,italics:true,color:'596574'})]));
    for(const a of n.attachments){const data=o.includeImages!==false?safeRaster(a.url):null;const link=safeLink(a.url);let embedded=false;if(data){
      const match=/^data:image\/(png|jpeg|gif|webp);base64,([\s\S]+)$/.exec(data)!;
      // Word cannot display WebP consistently. Keep an explicit placeholder.
      if(match[1]!=='webp') {const binary=Uint8Array.from(atob(match[2]),x=>x.charCodeAt(0)),size=rasterSize(binary,match[1]);if(size){body.push(paragraph([new ImageRun({data:binary,type:match[1]==='jpeg'?'jpg':match[1] as 'png'|'gif',transformation:size})]));embedded=true;}else body.push(paragraph([new TextRun('[图片尺寸不可验证，未嵌入 Word；请检查原资源]')]));}
      else body.push(paragraph([new TextRun('[WebP 图片请查看 HTML/ZIP 附件]')]));
    }body.push(paragraph([new TextRun({text:`附件：${a.name}${link?'；'+link:'；'+(embedded?'图片已嵌入':data?'图片未嵌入 Word':'文件内容不可用')}`,size:18,color:'596574'})]));}
  }
  await checkpoint(o,nodes.length,nodes.length,'打包 Office Open XML',true);
  const doc=new Document({creator:'ChatGPT Conversation Navigator',title:o.title||c.title,description:'Local conversation export',features:{updateFields:true},
    styles:{default:{document:{run:{font:BODY_FONT,language:BODY_LANGUAGE,size:22,color:'19212C'},paragraph:{spacing:{line:300,after:130}}},heading1:{run:{font:BODY_FONT,size:29,bold:true,color:'19212C'},paragraph:{keepNext:true}},heading2:{run:{font:BODY_FONT,size:25,bold:true,color:'19212C'},paragraph:{keepNext:true}},heading3:{run:{font:BODY_FONT,size:23,bold:true,color:'19212C'},paragraph:{keepNext:true}},heading4:{run:{font:BODY_FONT,size:22,bold:true,italics:false,color:'19212C'},paragraph:{keepNext:true}},heading5:{run:{font:BODY_FONT,size:22,bold:true,italics:false,color:'19212C'},paragraph:{keepNext:true}},heading6:{run:{font:BODY_FONT,size:22,bold:true,italics:false,color:'19212C'},paragraph:{keepNext:true}},title:{run:{font:BODY_FONT,size:40,bold:true,color:'19212C'}}}},numbering:{config:lists},
    sections:[{properties:{page:{size:o.pageSize==='Letter'?{width:12240,height:15840}:{width:11906,height:16838},margin:{top:1000,bottom:1000,left:1100,right:1100,header:450,footer:450}}},headers:{default:new Header({children:[paragraph([new TextRun({text:(o.title||c.title).slice(0,60),size:17,color:'788391'})],{spacing:{after:0},border:{bottom:{style:BorderStyle.SINGLE,size:4,color:'D9DFE4'}}})]})},footers:{default:new Footer({children:[paragraph([new TextRun({text:'CCN · ',size:17,color:'788391'}),new TextRun({children:[PageNumber.CURRENT],size:17,color:'788391'})],{alignment:AlignmentType.CENTER,spacing:{after:0}})]})},children:body}]
  });
  const blob=await Packer.toBlob(doc);await checkpoint(o,nodes.length,nodes.length,'Word 已完成',true);return blob;
}
