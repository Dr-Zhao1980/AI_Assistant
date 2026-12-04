/** XML 1.0 character filter, preserving CJK and supplementary Unicode scalars. */
export function xmlClean(value:unknown):string {
  let out='';for(const ch of String(value??'')){const cp=ch.codePointAt(0)!;if(cp===9||cp===10||cp===13||(cp>=32&&cp<=0xd7ff)||(cp>=0xe000&&cp<=0xfffd)||(cp>=0x10000&&cp<=0x10ffff)){if(cp>=0xfdd0&&cp<=0xfdef||(cp&0xffff)===0xfffe||(cp&0xffff)===0xffff)continue;out+=ch;}}return out;
}
export function xmlEscape(value:unknown):string{return xmlClean(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]!));}
