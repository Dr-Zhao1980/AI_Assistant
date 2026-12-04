/**
 * Builds our generated export markup using explicit DOM APIs. This avoids
 * innerHTML / DOMParser TrustedHTML sinks on ChatGPT's Trusted Types pages.
 * Input must be produced by CCN renderers, which escape message HTML and URLs.
 */
export function generatedHTMLFragment(html:string,doc:Document=document):DocumentFragment{
 const root=doc.createDocumentFragment(),stack:(DocumentFragment|Element)[]=[root],voids=new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
 const decode=(value:string)=>value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp|copy|reg|ndash|mdash|hellip);/gi,(all,e:string)=>{if(e[0]==='#'){const n=e[1].toLowerCase()==='x'?parseInt(e.slice(2),16):parseInt(e.slice(1),10);return n>0&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff)?String.fromCodePoint(n):'\uFFFD';}return ({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:'\u00a0',copy:'©',reg:'®',ndash:'–',mdash:'—',hellip:'…'} as Record<string,string>)[e.toLowerCase()]||all;});
 const token=/<!--[\s\S]*?-->|<![^>]*>|<\/?[a-zA-Z][^>]*>|[^<]+|</g;let m:RegExpExecArray|null;
 while((m=token.exec(html))){const value=m[0],parent=stack.at(-1)!;if(value.startsWith('<!'))continue;
  if(value.startsWith('</')){const name=/^<\/([\w:-]+)/.exec(value)?.[1].toLowerCase();for(let i=stack.length-1;i>0;i--)if((stack[i] as Element).localName.toLowerCase()===name){stack.length=i;break;}continue;}
  if(value.startsWith('<')&&value.length>1){const match=/^<([\w:-]+)/.exec(value);if(!match)continue;const name=match[1].toLowerCase();
   if(name==='script'){const end=html.toLowerCase().indexOf('</script>',token.lastIndex);token.lastIndex=end<0?html.length:end+9;continue;}
   if(['iframe','object','embed','base'].includes(name))continue;
   const parentNS=(parent as Element).namespaceURI,ns=name==='svg'?'http://www.w3.org/2000/svg':name==='math'?'http://www.w3.org/1998/Math/MathML':parentNS&&parentNS!=='http://www.w3.org/1999/xhtml'&&(parent as Element).localName.toLowerCase()!=='foreignobject'?parentNS:'http://www.w3.org/1999/xhtml';const el=doc.createElementNS(ns,ns==='http://www.w3.org/2000/svg'?match[1]:name);
   const attr=/([^\s=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;attr.lastIndex=match[0].length;let a:RegExpExecArray|null;while((a=attr.exec(value))){const key=a[1].toLowerCase();if(/^on/.test(key)||key==='srcdoc'||key==='xmlns'||key==='xmlns:xlink')continue;const val=decode(a[2]??a[3]??a[4]??'');if((key==='href'||key==='src'||key==='xlink:href')&&/^\s*javascript:/i.test(val))continue;try{el.setAttribute(ns==='http://www.w3.org/2000/svg'?a[1]:key,val);}catch{ /* ignore impossible attribute names */ }}
   parent.appendChild(el);if(name==='style'){const end=html.toLowerCase().indexOf('</style>',token.lastIndex);el.textContent=html.slice(token.lastIndex,end<0?html.length:end);token.lastIndex=end<0?html.length:end+8;continue;}
   if(!voids.has(name)&&!value.endsWith('/>'))stack.push(el);
  }else parent.appendChild(doc.createTextNode(decode(value)));
 }
 return root;
}
