import {readFile,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const dir=resolve(root,'node_modules/katex/dist');
let css=await readFile(resolve(dir,'katex.min.css'),'utf8');
css=css.replace(/src:([^;}]+)([;}])/g,(whole,src,end)=>{const m=/url\((?:['"]?)(fonts\/[^)'" ]+\.woff2)(?:['"]?)\)\s*format\(['"]woff2['"]\)/.exec(src);return m?'src:url('+JSON.stringify(m[1])+') format("woff2")'+end:whole;});
const paths=[...new Set([...css.matchAll(/url\("?(fonts\/[^)"']+)"?\)/g)].map(x=>x[1]))];
for(const path of paths){const bytes=await readFile(resolve(dir,path));const mime=path.endsWith('.woff2')?'font/woff2':path.endsWith('.woff')?'font/woff':'font/ttf';css=css.split(path).join('data:'+mime+';base64,'+bytes.toString('base64'));}
await writeFile(resolve(root,'packages/export/katex-css.ts'),'// Generated from the pinned KaTeX distribution by scripts/embed-katex.mjs. KaTeX CSS: MIT. Unmodified mathematical font binaries: OFL-1.1. See licenses/katex-fonts/OFL-1.1.txt.\nexport const KATEX_CSS = '+JSON.stringify(css)+';\n');
console.log('Embedded '+paths.length+' KaTeX font resources.');

const katexLicense=await readFile(resolve(root,'node_modules/katex/LICENSE'),'utf8');
const fontLicense=await readFile(resolve(root,'licenses/katex-fonts/OFL-1.1.txt'),'utf8');
await writeFile(resolve(root,'packages/export/asset-licenses.ts'),'// Notices embedded in self-contained HTML exports.\nexport const KATEX_LICENSE = '+JSON.stringify(katexLicense)+';\nexport const FONT_LICENSE = '+JSON.stringify(fontLicense)+';\n');
