import type {MessageNode,ExportOptions} from '../core/types';
import {createMarkdownParser} from './markdown';
import {renderMathML,mathToOMML} from './math';
import {checkpoint} from './shared';
export async function formulaWarnings(nodes:MessageNode[],o:ExportOptions,word=false):Promise<string[]>{
 const parser=createMarkdownParser(o),formulas=new Map<string,{tex:string;display:boolean}>();
 const walk=(v:unknown):void=>{if(!v||typeof v!=='object')return;if(Array.isArray(v)){v.forEach(walk);return;}const t=v as {type?:string;text?:string};if(t.type==='ccnInlineMath'||t.type==='ccnBlockMath'){const display=t.type==='ccnBlockMath',tex=String(t.text??'');formulas.set((display?'block:':'inline:')+tex,{tex,display});}for(const [key,x]of Object.entries(v))if(key!=='links'&&x&&typeof x==='object')walk(x);};
 for(let i=0;i<nodes.length;i++){await checkpoint(o,i,nodes.length,'检查公式兼容性');walk(parser.lexer(nodes[i].content));if(nodes[i].reasoning)walk(parser.lexer(nodes[i].reasoning!));}
 let invalid=0,raster=0,index=0;for(const f of formulas.values()){if(index++%32===0)await checkpoint(o,index,formulas.size,'检查数学排版');if(!renderMathML(f.tex,f.display))invalid++;else if(word&&!mathToOMML(f.tex,f.display))raster++;}
 const warnings:string[]=[];if(invalid)warnings.push(`${invalid} 个不同公式含无效或当前 KaTeX 不支持的语法，已明确标记并保留原式；未把原代码截图当作成功渲染。`);if(raster)warnings.push(`${raster} 个不同复杂公式采用高清透明图片兼容显示；其他支持的公式为原生可编辑 OMML。`);return warnings;
}
