import { Zip, ZipPassThrough, strToU8 } from 'fflate';
import type { ExportOptions } from '../core/types';
import { assertNotCancelled, checkpoint } from './shared';
export interface ZipEntry { name:string; data:string|Uint8Array|Blob; }
/** Store entries incrementally: no blob workers, eval, remote code or blocking deflate. */
export async function createZip(entries:ZipEntry[],options:ExportOptions):Promise<Blob>{
  const chunks:BlobPart[]=[];let zipError:Error|undefined,ended=false;
  const zip=new Zip((err,data,final)=>{if(err){zipError=err;return;}chunks.push(data as BlobPart);if(final)ended=true;});
  try{
    for(let i=0;i<entries.length;i++){
      assertNotCancelled(options);const entry=entries[i];if(/(^|\/)\.\.($|\/)|^\/|^[a-z]:/i.test(entry.name))throw new Error('不安全的 ZIP 路径');
      const bytes=typeof entry.data==='string'?strToU8(entry.data):entry.data instanceof Blob?new Uint8Array(await entry.data.arrayBuffer()):entry.data;
      const file=new ZipPassThrough(entry.name);zip.add(file);
      for(let pos=0;pos<bytes.length;pos+=65536){assertNotCancelled(options);file.push(bytes.subarray(pos,Math.min(pos+65536,bytes.length)),pos+65536>=bytes.length);if(zipError)throw zipError;if(pos%1048576===0)await checkpoint(options,i,entries.length,'打包 '+entry.name,true);}
      if(!bytes.length)file.push(new Uint8Array(),true);
      await checkpoint(options,i+1,entries.length,'打包文件');
    }
    zip.end();if(zipError)throw zipError;if(!ended)throw new Error('ZIP 未正常完成');return new Blob(chunks,{type:'application/zip'});
  }catch(error){zip.terminate();throw error;}
}
