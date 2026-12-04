// Usage: node scripts/ui-hotfix-105.cjs <unpacked-v1.0.4-root> <unpacked-v1.0.5-root>
// Does not bundle or alter the page-world navigation/data/storage modules.
const fs=require('fs'),path=require('path');let ts;try{ts=require('typescript')}catch{if(!process.env.CCN_TYPESCRIPT)throw Error('Install TypeScript or set CCN_TYPESCRIPT to its module path');ts=require(process.env.CCN_TYPESCRIPT)}
const base=process.argv[2],root=process.argv[3],src=path.join(root,'03-完整源代码'),oldsrc=path.join(base,'03-完整源代码');
function read(p){return fs.readFileSync(p,'utf8')}
function method(dir){const s=read(path.join(dir,'packages/navigation/index.ts'));const js=ts.transpileModule(s,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;return js.slice(js.indexOf('    flash(element) {'),js.indexOf('    isVisible(element) {'));}
function css(dir){return read(path.join(dir,'packages/ui/styles.ts')).split('String.raw`')[1].split('`;')[0]}
function once(s,old,next){if(!old||s.split(old).length!==2)throw Error('Expected exactly one match: '+old.slice(0,100));return s.replace(old,()=>next)}
for(const f of ['01-Edge浏览器扩展/content.js','01-Edge浏览器扩展/sidepanel.js','02-油猴脚本/ChatGPT-Conversation-Navigator.user.js']){
 const old=read(path.join(base,f));let s=once(old,method(oldsrc),method(src));s=once(s,css(oldsrc),css(src));s=s.replaceAll('1.0.4','1.0.5');fs.writeFileSync(path.join(root,f),s);
 // Revert every approved edit; must recover exactly the previous bundle.
 if(once(once(s,method(src),method(oldsrc)),css(src),css(oldsrc)).replaceAll('1.0.5','1.0.4')!==old)throw Error('Unexpected bundle change: '+f);
 console.log('Scoped UI/flash/version patch, reversible byte-for-byte:',f);
}
for(const f of ['manifest.json','options.html'])fs.copyFileSync(path.join(src,'apps/edge-extension',f),path.join(root,'01-Edge浏览器扩展',f));
