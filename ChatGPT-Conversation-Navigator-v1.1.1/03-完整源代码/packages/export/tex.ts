import type { Tokens } from 'marked';
import type { Conversation,MessageNode,ExportOptions } from '../core/types';
import { createMarkdownParser } from './markdown';
import { checkpoint,cleanContent,dateLabel,headline,safeLink } from './shared';
import { xmlClean } from './xml';
export function texEscape(value:unknown):string{return xmlClean(value).replace(/[\\{}$&#%_^~]/g,c=>({'\\':'\\textbackslash{}','{':'\\{','}':'\\}','$':'\\$','&':'\\&','#':'\\#','%':'\\%','_':'\\_','^':'\\textasciicircum{}','~':'\\textasciitilde{}'}[c]!));}
function safeMath(tex:string):string{return tex.replace(/\\(?:input|include|includeonly|write\d*|openout|openin|read\d*|catcode|csname|newread|newwrite|immediate|usepackage|documentclass|href|url|htmlClass|htmlId|htmlStyle|htmlData)\b(?:\s*\{[^}]*\})?/gi,'\\text{[blocked command]}');}
export async function buildTeX(c:Conversation,nodes:MessageNode[],o:ExportOptions):Promise<string>{
 const parser=createMarkdownParser(o);type T=Tokens.Generic;
 const inline=(ts:T[]):string=>ts.map(t=>{if(t.type==='ccnInlineMath')return '\\('+safeMath(String(t.text))+'\\)';if(t.type==='strong')return '\\textbf{'+inline(t.tokens??[])+'}';if(t.type==='em')return '\\emph{'+inline(t.tokens??[])+'}';if(t.type==='codespan')return '\\texttt{'+texEscape(t.text)+'}';if(t.type==='link'){const url=safeLink(t.href);return inline(t.tokens??[])+(url?' (\\url{'+url.replace(/[{}\\%]/g,ch=>'%'+ch.charCodeAt(0).toString(16))+'})':'');}if(t.type==='image')return '[图片：'+texEscape(t.text)+']';if(t.type==='br')return '\\\\';return t.tokens?inline(t.tokens):texEscape(t.text??t.raw??'');}).join('');
 const blocks=(ts:T[]):string=>ts.map(t=>{
  if(t.type==='space')return '\n';if(t.type==='ccnBlockMath')return '\\[\n'+safeMath(String(t.text))+'\n\\]\n';if(t.type==='heading')return '\\'+(['subsection','subsubsection','paragraph','subparagraph'][Math.min(3,Math.max(0,Number(t.depth)-1))])+'{'+inline(t.tokens??[])+'}\n';
  if(t.type==='code'){if(o.includeCode===false)return '[代码块未导出]\n';const text=String(t.text).replace(/\\end\{lstlisting\}/g,'\\end{lstlisting}\n\\texttt{\\textbackslash{}end\\{lstlisting\\}}\n\\begin{lstlisting}');return '\\begin{lstlisting}\n'+text+'\n\\end{lstlisting}\n';}
  if(t.type==='list')return '\\begin{'+(t.ordered?'enumerate':'itemize')+'}\n'+t.items.map((v:T)=>'\\item '+blocks(v.tokens??[])).join('\n')+'\n\\end{'+(t.ordered?'enumerate':'itemize')+'}\n';
  if(t.type==='blockquote')return '\\begin{quote}\n'+blocks(t.tokens??[])+'\n\\end{quote}\n';
  if(t.type==='table'){const count=t.header.length;return '\\begin{longtable}{'+Array(count).fill('p{'+(0.92/count).toFixed(3)+'\\linewidth}').join('|')+'}\n'+t.header.map((x:T)=>inline(x.tokens??[])).join(' & ')+' \\\\ \\hline\n'+t.rows.map((r:T[])=>r.map(x=>inline(x.tokens??[])).join(' & ')+' \\\\').join('\n')+'\n\\end{longtable}\n';}
  if(t.type==='hr')return '\\par\\noindent\\rule{\\linewidth}{0.3pt}\n';return (t.tokens?inline(t.tokens):texEscape(t.text??''))+'\n\n';
 }).join('');
 const out=[String.raw`% Compile with XeLaTeX (UTF-8): xelatex conversation.tex
\documentclass[UTF8,fontset=fandol,11pt]{ctexart}
\usepackage[a4paper,margin=22mm]{geometry}
\usepackage{amsmath,amssymb,mathtools}
\usepackage{listings,xcolor,graphicx,longtable,hyperref}
\hypersetup{unicode=true,colorlinks=true,linkcolor=teal,urlcolor=teal}
\lstset{basicstyle=\small\ttfamily,breaklines=true,columns=fullflexible,keepspaces=true,showstringspaces=false,frame=single,rulecolor=\color{gray},tabsize=4}
\setlength{\emergencystretch}{3em}
\title{`+texEscape(o.title||c.title)+String.raw`}
\author{ChatGPT Conversation Navigator}
\date{\today}
\begin{document}
\maketitle
`];if(o.toc!==false)out.push('\\tableofcontents\n\\newpage\n');
 for(let i=0;i<nodes.length;i++){await checkpoint(o,i,nodes.length,'生成 XeLaTeX 源码');const n=nodes[i];out.push('\\section{'+texEscape(headline(n,i))+'}\n');if(o.timestamps!==false)out.push('\\noindent\\textit{'+texEscape(dateLabel(n.createdAt))+'}\\par\n');if(n.reasoning)out.push('\\begin{quote}\\textbf{思考过程}\\par\n'+blocks(parser.lexer(n.reasoning) as T[])+'\\end{quote}\n');out.push(blocks(parser.lexer(cleanContent(n,o)) as T[]));}
 out.push('\\end{document}\n');return out.join('\n');
}
