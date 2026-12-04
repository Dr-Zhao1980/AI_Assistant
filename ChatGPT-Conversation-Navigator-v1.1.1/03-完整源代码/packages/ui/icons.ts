export const logo='<svg width="26" height="26" viewBox="0 0 32 32" fill="none" aria-hidden="true"><rect x="1" y="1" width="30" height="30" rx="9" fill="#226f59"/><path d="M10 8v16m0-12h9a4 4 0 0 1 4 4v2M10 21h7" stroke="#fff" stroke-width="2" stroke-linecap="round"/><circle cx="10" cy="8" r="2.5" fill="#fff"/><circle cx="10" cy="24" r="2.5" fill="#fff"/><circle cx="23" cy="20" r="2.5" fill="#b9e5d3"/><circle cx="19" cy="21" r="1" fill="#fff"/></svg>';
export const icon=(name:string):string=>{
 const p:Record<string,string>={minimize:'<path d="M8 12h8"/><rect x="5" y="3" width="14" height="18" rx="7"/>',panel:'<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M14 4v16"/>',timeline:'<path d="M12 4h8M7 8h13M3 12h17M7 16h13M12 20h8"/>',scan:'<path d="M8 3H4v4m12-4h4v4M4 17v4h4m12-4v4h-4M8 8h8M8 12h8M8 16h5"/>',activity:'<path d="M3 12h4l3-7 4 14 3-7h4"/>',filter:'<path d="M4 5h16M7 12h10M10 19h4"/>',star:'<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9Z"/>',jump:'<path d="M5 12h14m-5-5 5 5-5 5"/>',search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',settings:'<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3" fill="var(--bg)"/><circle cx="15" cy="17" r="3" fill="var(--bg)"/>',hide:'<path d="m9 5 7 7-7 7"/>',close:'<path d="m6 6 12 12M18 6 6 18"/>',up:'<path d="m6 14 6-6 6 6M6 4h12"/>',down:'<path d="m6 10 6 6 6-6M6 20h12"/>',refresh:'<path d="M19 8a8 8 0 1 0 1 7M19 3v5h-5"/>',export:'<path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4"/>',tree:'<path d="M6 3v18m0-12h9v8M6 18h5"/><circle cx="6" cy="3" r="2"/><circle cx="15" cy="19" r="2"/>',more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',history:'<path d="M3 11a9 9 0 1 1 2 7M3 4v7h7M12 6v6l4 2"/>'};
 return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p[name]||p.more}</svg>`;
};
/** Construct our fixed vector shapes without HTML sinks (compatible with Trusted Types enforcement). */
export function installIcon(target:Element,markup:string):void {
 const document=target.ownerDocument;let root:SVGElement|null=null;
 for(const match of markup.matchAll(/<(svg|path|circle|rect)\b([^>]*)>/g)){
  const shape=document.createElementNS('http://www.w3.org/2000/svg',match[1]);
  for(const attr of match[2].matchAll(/([A-Za-z-]+)="([^"]*)"/g))shape.setAttribute(attr[1],attr[2]);
  if(match[1]==='svg')root=shape;else root?.append(shape);
 }
 target.replaceChildren();if(root)target.append(root);
}
