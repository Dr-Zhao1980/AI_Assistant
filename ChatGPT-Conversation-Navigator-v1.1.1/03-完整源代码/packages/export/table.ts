import type { Conversation,MessageNode,ExportOptions } from '../core/types';
import { projectVisibleGraph } from '../core/views';
import { checkpoint,cleanContent,dateLabel } from './shared';
import { createZip } from './zip';
import { xmlEscape,xmlClean } from './xml';
export const TABLE_HEADERS=['序号','分支 ID','角色','时间','思考过程','正文'];
export function messageRows(c:Conversation,nodes:MessageNode[],o:ExportOptions):string[][]{
 const branches=projectVisibleGraph(c).branchIdByNode;
 return nodes.map((n,i)=>[String(i+1),branches.get(n.id)||'main',n.role,dateLabel(n.createdAt),n.reasoning||'',cleanContent(n,o)]);
}
export async function buildCSV(c:Conversation,nodes:MessageNode[],o:ExportOptions):Promise<string>{
 const rows=[TABLE_HEADERS,...messageRows(c,nodes,o)],parts:string[]=[];
 for(let i=0;i<rows.length;i++){await checkpoint(o,i,rows.length,'生成 UTF-8 表格');parts.push(rows[i].map(s=>'"'+(/^[\s\u0000-\u001f]*[=+@-]/.test(s)?"'"+s:s).replace(/"/g,'""')+'"').join(','));}
 return '\uFEFF'+parts.join('\r\n')+'\r\n';
}
function splitCell(s:string):string[]{const parts:string[]=[];let text='';for(const cp of xmlClean(s)){if(text.length+cp.length>32000){parts.push(text);text='';}text+=cp;}parts.push(text);return parts;}
export async function buildXLSX(c:Conversation,nodes:MessageNode[],o:ExportOptions):Promise<Blob>{
 const rows=[TABLE_HEADERS.concat('分段'),...messageRows(c,nodes,o).flatMap(row=>{const segments=row.map(splitCell),count=Math.max(1,...segments.map(s=>s.length));return Array.from({length:count},(_,i)=>[...row.map((s,j)=>j<4?s:segments[j][i]||''),`${i+1}/${count}`]);})];
 if(rows.length>1048576)throw new Error('超过 XLSX 单表行数上限，请缩小导出范围。');
 const sheet:string[]=[];for(let i=0;i<rows.length;i++){await checkpoint(o,i,rows.length,'生成 Excel 工作表');sheet.push(`<row r="${i+1}">${rows[i].map((s,j)=>`<c r="${String.fromCharCode(65+j)}${i+1}" t="inlineStr" s="${i===0?1:0}"><is><t xml:space="preserve">${xmlEscape(s)}</t></is></c>`).join('')}</row>`);}
 const xml=(s:string)=>'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+s;
 return createZip([
 {name:'[Content_Types].xml',data:xml('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>')},
 {name:'_rels/.rels',data:xml('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>')},
 {name:'xl/workbook.xml',data:xml('<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets><sheet name="Messages" sheetId="1" r:id="rId1"/></sheets></workbook>')},
 {name:'xl/_rels/workbook.xml.rels',data:xml('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>')},
 {name:'xl/styles.xml',data:xml('<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Microsoft YaHei"/></font><font><b/><sz val="11"/><name val="Microsoft YaHei"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>')},
 {name:'xl/worksheets/sheet1.xml',data:xml(`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:G${rows.length}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="8" customWidth="1"/><col min="2" max="4" width="25" customWidth="1"/><col min="5" max="6" width="80" customWidth="1"/><col min="7" max="7" width="10" customWidth="1"/></cols><sheetData>${sheet.join('')}</sheetData><autoFilter ref="A1:G${rows.length}"/></worksheet>`)},
 ],o);
}
