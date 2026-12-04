import { Marked, type Tokens } from 'marked';
import katex from 'katex';
import type { ExportOptions } from '../core/types';
import { escapeHTML, safeLink, safeRaster } from './shared';
import { highlightCode } from './highlight';

export function mathHTML(tex:string, display:boolean):string {
  if(tex.length>100_000)return `<code class="math-fallback">${escapeHTML(tex)}</code>`;
  try { return katex.renderToString(tex,{displayMode:display,throwOnError:true,trust:false,strict:'ignore',output:'htmlAndMathml',maxExpand:500,maxSize:20}); }
  catch { return `<code class="math-fallback">[公式无法排版，原始 LaTeX] ${escapeHTML(tex)}</code>`; }
}
function findDelimiter(src:string,delimiter:string,from=0):number {let at=src.indexOf(delimiter,from);while(at>=0){let slashes=0;for(let i=at-1;i>=0&&src[i]==='\\';i--)slashes++;if(slashes%2===0)return at;at=src.indexOf(delimiter,at+delimiter.length);}return -1;}
export function createMarkdownParser(options:ExportOptions):Marked {
  const parser=new Marked({gfm:true,breaks:true,async:false});
  parser.use({
    tokenizer:{
      // Marked's Setext heading rule runs before extension startBlock hooks and
      // otherwise consumes an entire TeX block up to a standalone '=' row.
      lheading(src:string){const candidate=this.rules.block.lheading.exec(src);if(candidate&&(findDelimiter(candidate[0],'\\[')>=0||findDelimiter(candidate[0],'$$')>=0))return undefined;return false;}
    },
    renderer:{
      html({text}:Tokens.HTML|Tokens.Tag){ return escapeHTML(text); },
      link({href,title,tokens}:Tokens.Link){const link=safeLink(href);const body=this.parser.parseInline(tokens);return link?`<a href="${escapeHTML(link)}" rel="noreferrer noopener"${title?` title="${escapeHTML(title)}"`:''}>${body}</a>`:body;},
      image({href,text}:Tokens.Image){
        const data=options.includeImages!==false?safeRaster(href):null;
        if(data)return `<img src="${data}" alt="${escapeHTML(text)}" loading="lazy">`;
        const link=safeLink(href);return `<span class="media-placeholder">[图片：${escapeHTML(text||'未命名')}${link?` · <a href="${escapeHTML(link)}" rel="noreferrer noopener">原始链接</a>`:''} · ${options.includeImages===false?'已按设置省略':'未嵌入离线文件'}]</span>`;
      },
      code({text,lang}:Tokens.Code){if(options.includeCode===false)return '<p class="notice">[代码块未导出]</p>';const language=(lang??'').split(/\s/)[0].replace(/[^a-zA-Z0-9_+-]/g,'').slice(0,30);return `<div class="code-label">${language==='mermaid'?'Mermaid 源码（可编辑）':escapeHTML(language||'code')}</div><pre><code class="language-${language}">${highlightCode(text,language)}</code></pre>`;},
    },
    extensions:[
      {name:'ccnBlockMath',level:'block',start(src:string){const a=findDelimiter(src,'$$'),b=findDelimiter(src,'\\[');return a<0?b:b<0?a:Math.min(a,b);},tokenizer(src:string){const open=src.startsWith('$$')?'$$':src.startsWith('\\[')?'\\[':null;if(!open)return;const close=open==='$$'?'$$':'\\]',end=findDelimiter(src,close,open.length);if(end<0)return;return {type:'ccnBlockMath',raw:src.slice(0,end+close.length),text:src.slice(open.length,end).trim()};},renderer(token){return `<div class="math-block">${mathHTML(String(token.text),true)}</div>`;}},
      {name:'ccnInlineMath',level:'inline',start(src:string){const a=findDelimiter(src,'$'),b=findDelimiter(src,'\\(');return a<0?b:b<0?a:Math.min(a,b);},tokenizer(src:string){
        const open=src.startsWith('\\(')?'\\(':src.startsWith('$')&&!src.startsWith('$$')?'$':null;if(!open)return;
        if(open==='$' && /\s/.test(src[1]??''))return;const close=open==='$'?'$':'\\)';const end=findDelimiter(src,close,open.length);
        if(end<0||end>20_000||src.slice(open.length,end).includes('\n')||(open==='$'&&/\s/.test(src[end-1]??'')))return;
        return {type:'ccnInlineMath',raw:src.slice(0,end+close.length),text:src.slice(open.length,end)};
      },renderer(token){return mathHTML(String(token.text),false);}}
    ]
  });
  return parser;
}
export function markdownToHTML(content:string,options:ExportOptions):string { return createMarkdownParser(options).parse(content) as string; }

export function markdownToText(content:string):string {
  // This lexical conversion deliberately preserves code and LaTeX source.
  const parser=new Marked({gfm:true});
  function inline(tokens:Tokens.Generic[]):string {return tokens.map(t=>{
    if(t.type==='link')return `${inline(t.tokens??[])}${safeLink(t.href)?' ('+safeLink(t.href)+')':''}`;
    if(t.type==='image')return `[图片：${t.text||'未命名'}${safeLink(t.href)?'；'+safeLink(t.href):''}]`;
    if(t.type==='html')return String(t.text??'');
    if(t.type==='br')return '\n';
    if(Array.isArray(t.tokens))return inline(t.tokens);
    return String(t.text??t.raw??'');
  }).join('');}
  function blocks(tokens:Tokens.Generic[]):string{return tokens.map(t=>{
    if(t.type==='code')return `[代码${t.lang?' '+t.lang:''}]\n${t.text}\n[/代码]\n`;
    if(t.type==='table')return [...[t.header.map((x:Tokens.Generic)=>inline(x.tokens??[])).join('\t')],...t.rows.map((r:Tokens.Generic[])=>r.map(x=>inline(x.tokens??[])).join('\t'))].join('\n')+'\n';
    if(t.type==='list')return t.items.map((x:Tokens.Generic,i:number)=>`${t.ordered?i+Number(t.start||1)+'.':'-'} ${blocks(x.tokens??[]).trim()}`).join('\n')+'\n';
    if(t.type==='hr')return '────────────────────────\n';
    if(t.type==='blockquote')return blocks(t.tokens??[])+'\n';
    if(Array.isArray(t.tokens))return inline(t.tokens)+'\n';
    return String(t.text??'')+(t.type==='space'?'\n':'\n');
  }).join('\n');}
  return blocks(parser.lexer(content) as Tokens.Generic[]).trim();
}
