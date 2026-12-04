import {readFile,readdir,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {resolve,basename} from 'node:path';
import {createHash} from 'node:crypto';
const root=process.cwd(),lock=JSON.parse(await readFile('package-lock.json','utf8')),components=[];
await mkdir('licenses',{recursive:true});
for(const [path,meta] of Object.entries(lock.packages)){
 if(!path||meta.dev)continue;
 const pkg=JSON.parse(await readFile(resolve(path,'package.json'),'utf8'));
 const directory='licenses/'+pkg.name.replace(/^@/,'').replaceAll('/','__')+'-'+pkg.version;await mkdir(directory,{recursive:true});
 const matches=(await readdir(path)).filter(n=>/^(LICENSE|LICENCE|COPYING|NOTICE)([.-].*)?$/i.test(n));const files=[];
 for(const name of matches){const target=directory+'/'+name;await copyFile(resolve(path,name),target);const bytes=await readFile(target);files.push({path:target,sha256:createHash('sha256').update(bytes).digest('hex')});}
 if(!files.length)throw Error('No actual license file found for '+pkg.name+' '+pkg.version);
 const repository=typeof pkg.repository==='string'?pkg.repository:pkg.repository?.url;
 components.push({name:pkg.name,version:pkg.version,declaredLicense:pkg.license??meta.license,resolved:meta.resolved,integrity:meta.integrity,repository,installationPath:path,licenseFiles:files,note:pkg.name.startsWith('@types/')||pkg.name==='undici-types'?'Type declarations; no browser JavaScript emitted.':pkg.name==='commander'?'KaTeX CLI dependency; browser bundle does not invoke CLI.':pkg.name==='dompurify'?'Declared runtime dependency; current export renderer uses explicit token rendering and escapes raw HTML.':'Runtime dependency; tree-shaken where unused.'});
}
const data={format:'ccn-runtime-license-inventory',version:1,verifiedDate:'2026-12-03',source:'Actual package-lock.json production dependency entries and installed package license files; not a complete legal or vulnerability audit.',components,fontComponent:{name:'KaTeX fonts',version:'bundled with '+components.find(x=>x.name==='katex')?.version,license:'OFL-1.1',path:'licenses/katex-fonts/OFL-1.1.txt',provenance:'licenses/katex-fonts/FONT_PROVENANCE.json'}};
await writeFile('LICENSES.json',JSON.stringify(data,null,2)+'\n');
const rows=components.map(x=>`| ${x.name} | ${x.version} | ${x.declaredLicense} | [${x.licenseFiles[0].path}](${x.licenseFiles[0].path}) |`).join('\n');
const text=`# Third-party notices\n\n本项目代码采用 MIT 许可；各第三方组件与字体保留各自的许可和版权。核对日期：2026-12-03。\n\n## 运行依赖及传递依赖\n\n以下清单来自实际锁定文件的生产依赖及安装目录中的许可证。类型声明和命令行依赖可能被构建器移除，但仍完整保留其许可副本；没有把它们全部声称为浏览器中实际执行的代码。\n\n| 组件 | 锁定版本 | 上游声明许可 | 完整许可 |\n| --- | --- | --- | --- |\n${rows}\n\nDOMPurify 上游提供 MPL-2.0 OR Apache-2.0 双重选择。本发行采用 Apache-2.0 许可路径，完整 Apache 许可位于该组件的 LICENSE，另保留 LICENSE-MPL 以完整记录上游文件。\n\n## 数学字体\n\nKaTeX JavaScript/CSS 采用 MIT。其 KaTeX_* 数学字体的二进制 name 表明确写明 **SIL Open Font License 1.1**，不能仅以 npm 包的 MIT 字段代替字体许可。\n\n- [完整 OFL-1.1 及字体版权](licenses/katex-fonts/OFL-1.1.txt)\n- [20 个 WOFF2 文件的 SHA-256、对应 TTF 名称表与版权证据](licenses/katex-fonts/FONT_PROVENANCE.json)\n\n字体版权：Copyright (c) 2009-2010 Design Science, Inc.；Copyright (c) 2014-2018 Khan Academy。字体二进制原样嵌入 data URL；只改写 CSS 中的资源地址与字体格式回退列表。保留 Reserved Font Names，不修改字体轮廓或名称。单文件 HTML 导出中也附带 KaTeX 和字体许可全文。Word 使用系统字体名称引用，不把 Noto 字体二进制打入扩展。\n\n## 上游设计参考\n\n- [ai-chat-outline](https://github.com/W-ArcherEmiya/ai-chat-outline)：v2.8.10 userscript 头声明 MIT。导航行为的分析和兼容性设计参考见 docs/ORIGINAL_SCRIPT_ANALYSIS.md 与 docs/NAVIGATION_ALGORITHM.md；CCN 使用独立名称、命名空间与更新路径。\n- 其他研究项目仅作为算法、架构与已知问题的参考。本发行不复制没有明确开源许可的竞争项目代码。阅读过某项目并不表示复制、合并或运行过它的全部测试。\n\n## 可核对清单\n\n[LICENSES.json](LICENSES.json) 提供包名、版本、npm 解析地址、锁定完整性值、实际许可证文件 SHA-256。开发与测试工具（TypeScript、esbuild、Vitest、Playwright、jsdom、fake-indexeddb 等）由 npm 按锁定文件安装；node_modules 与测试浏览器二进制不随成品压缩包交付。它们各自的许可仍适用于其工具分发。\n`;
await writeFile('THIRD_PARTY_NOTICES.md',text);
console.log('Copied actual licenses for '+components.length+' production dependency entries and recorded KaTeX font license.');
