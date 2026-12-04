/** Deterministic offline build against the verified v1.1.0 release. Changes only
 * capability discovery and timeline/UI, preserving bundled dependencies. Normal
 * full source build: npm ci && npm run build. */
const fs=require('fs'),path=require('path'),crypto=require('crypto');
let ts;try{ts=require('typescript')}catch{ts=require(process.env.CCN_TYPESCRIPT||'/opt/nvm/versions/node/v22.16.0/lib/node_modules/typescript')}
const root=path.resolve(__dirname,'..'),base=path.resolve(process.argv[2]),out=path.resolve(process.argv[3]||path.join(root,'dist'));
const read=p=>fs.readFileSync(p,'utf8'),source=p=>read(path.join(root,p));
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
function transpile(s){let r=ts.transpileModule(s,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None},reportDiagnostics:true});if(r.diagnostics?.some(d=>d.category===ts.DiagnosticCategory.Error))throw Error(ts.formatDiagnostics(r.diagnostics,{getCurrentDirectory:()=>root,getCanonicalFileName:x=>x,getNewLine:()=> '\n'}));return r.outputText;}
function unique(s,re,label){const a=[...s.matchAll(re)];if(a.length!==1)throw Error('Expected one '+label+', got '+a.length);return a[0];}
function once(s,a,b){if(s.split(a).length!==2)throw Error('Anchor mismatch: '+a.slice(0,100));return s.replace(a,()=>b);}
function ascii(s){return s.replace(/[\uFDD0-\uFDEF\uFFFE\uFFFF]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));}
function ast(s){return ts.createSourceFile('bundle.js',s,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);}
function findNodes(s,test){const tree=ast(s),hits=[];function visit(n){if(test(n))hits.push(n);ts.forEachChild(n,visit);}visit(tree);return hits;}
function patchNative(s){
 const hit=findNodes(s,n=>ts.isFunctionDeclaration(n)&&!!n.name&&n.getText().includes('ambiguous-active-api')&&n.getText().includes('route-mismatch'));
 if(hit.length!==1)throw Error('native discovery function mismatch: '+hit.length);
 const f=hit[0],original=f.getText(),name=f.name.text;
 const diagnostic=unique(original,/([\w$]+)="route-mismatch"/g,'lastDiscovery')[1];
 const fragment=source('packages/adapters/native-navigation.ts').split('/** Compatibility discovery')[1].split('/** When there is no usable page API')[0];
 const compiled=transpile('/** Compatibility discovery'+fragment.replace('export function findNativeNavigation','function findNativeNavigation'))
  .replace(/\bfindNativeNavigationLegacy\b/g,name+'Legacy111').replace(/\bfindNativeNavigation\b/g,name).replace(/\blastDiscovery\b/g,diagnostic);
 const renamed=original.replace('function '+name+'(', 'function '+name+'Legacy111(');
 return s.slice(0,f.getStart())+renamed+'\n'+compiled+'\n'+s.slice(f.getEnd());
}
function patchUI(s){
 const hit=findNodes(s,n=>ts.isClassExpression(n)&&n.getText().includes('this.branchNodes.clear()')&&n.getText().includes('ccn-timeline-rail'));
 if(hit.length!==1)throw Error('workspace class mismatch: '+hit.length);
 const cls=hit[0],original=cls.getText(),prior=s.slice(Math.max(0,cls.getStart()-2400),cls.getStart());
 const views=unique(original,/\?([\w$]+)\([\w$]+\)\.map\(\w+=>\(\{\.\.\./g,'groupConversationTurns')[1];
 const graph=unique(original,/of ([\w$]+)\([\w$]+\)\.childrenById/g,'projectVisibleGraph')[1];
 const icons=unique(prior,/([\w$]+)\(\w+,([\w$]+)\(\w+\)\),\w+\.append\(\w+\)/g,'icon helpers');
 const css=source('packages/ui/workspace-styles.ts').split('String.raw`')[1].split('`;')[0];
 const fragment=source('packages/ui/workspace-presentation.ts').split('type Mode =')[1].split('const presentations =')[0];
 const code=transpile('type Mode ='+fragment);
 const closure=`(()=>{const workspaceStyles=${JSON.stringify(css)};const projectVisibleGraph=${graph},groupConversationTurns=${views},installIcon=${icons[1]},icon=${icons[2]};\n${code}\nreturn WorkspacePresentation;})()`;
 s=s.slice(0,cls.getStart())+closure+s.slice(cls.getEnd());
 s=once(s,'rebuild(){for(', 'rebuild(){if(this.panel.hidden)return;for(');
 s=once(s,'renderRows(){if(this.graphMode', 'renderRows(){if(this.panel.hidden)return;if(this.graphMode');
 return s;
}
function version(s){return s.replaceAll('"1.1.0"','"1.1.1"').replace('// @version      1.1.0','// @version      1.1.1');}
const edge=path.join(base,'01-Edge浏览器扩展'),user=path.join(base,'02-油猴脚本','ChatGPT-Conversation-Navigator.user.js');
fs.mkdirSync(out,{recursive:true});fs.cpSync(edge,path.join(out,'edge-extension'),{recursive:true});fs.mkdirSync(path.join(out,'userscript'),{recursive:true});
for(const filename of ['page.js','content.js','sidepanel.js','background.js','popup.js','options.js']){const original=read(path.join(edge,filename));let s=original;if(filename==='page.js')s=patchNative(s);if(filename==='content.js'||filename==='sidepanel.js')s=patchUI(s);fs.writeFileSync(path.join(out,'edge-extension',filename),ascii(version(s)));}
let s=read(user);s=patchNative(s);s=patchUI(s);fs.writeFileSync(path.join(out,'userscript','ChatGPT-Conversation-Navigator.user.js'),ascii(version(s)));
fs.copyFileSync(path.join(root,'apps/edge-extension/manifest.json'),path.join(out,'edge-extension/manifest.json'));
console.log('Offline patched both variants against baseline bytes.');
