import type { Conversation, ConversationSummary, Revision } from '../core/types';
export interface StorePort {
 ready():Promise<unknown>;
 loadConversation(scope:string,id:string):Promise<Conversation|null>;
 listConversations(scope:string):Promise<ConversationSummary[]>;
 saveDelta(conv:Conversation,ids:string[],revisions?:Revision[]):Promise<unknown>;
 deleteConversation(scope:string,id:string):Promise<unknown>;clearScope(scope:string):Promise<unknown>;
 getSetting<T>(key:string,fallback:T):Promise<T>;setSetting(key:string,value:unknown):Promise<unknown>;
 exportBackup(scope:string):Promise<unknown>;importBackup(data:unknown,scope:string):Promise<unknown>;
 compact(scope:string):Promise<{conversations:number;messages:number;repairedRows:number;bytesBefore:number;bytesAfter:number}>;
 exportCompressedBackup(scope:string):Promise<{format:'ccn-backup-gzip';version:1;encoding:'base64';data:string;bytes:number;originalBytes:number}>;
 stats(scope:string):Promise<{conversations:number;messages:number;branches:number;bytes:number}>;
 enforceLimits(scope:string,limits:{maxStorageMB:number;retentionDays:number;protectedConversationId?:string}):Promise<unknown>;
 revisions(scope:string,conversationId:string,nodeId:string):Promise<Revision[]>;close():void;
}
export class ExtensionStore implements StorePort {
 async rpc(method:string,args:unknown[]=[]):Promise<any>{
  const response=await chrome.runtime.sendMessage({type:'ccn-store',method,args});
  if(!response?.ok)throw new Error(response?.error||'扩展后台未响应，请刷新页面');return response.value;
 }
 ready(){return this.rpc('ready');}
 loadConversation(scope:string,id:string){return this.rpc('loadConversation',[scope,id]);}
 listConversations(scope:string){return this.rpc('listConversations',[scope]);}
 saveDelta(c:Conversation,ids:string[],revisions:Revision[]=[]){const nodes=Object.fromEntries(ids.filter(id=>!!c.nodes[id]).map(id=>[id,c.nodes[id]]));return this.rpc('saveDelta',[{...c,nodes},ids,revisions]);}
 deleteConversation(scope:string,id:string){return this.rpc('deleteConversation',[scope,id]);}
 clearScope(scope:string){return this.rpc('clearScope',[scope]);}
 getSetting<T>(key:string,fallback:T):Promise<T>{return this.rpc('getSetting',[key,fallback]);}
 setSetting(key:string,value:unknown){return this.rpc('setSetting',[key,value]);}
 exportBackup(scope:string){return this.rpc('exportBackup',[scope]);}
 importBackup(data:unknown,scope:string){return this.rpc('importBackup',[data,scope]);}
 compact(scope:string){return this.rpc('compact',[scope]);}
 exportCompressedBackup(scope:string){return this.rpc('exportCompressedBackup',[scope]);}
 stats(scope:string){return this.rpc('stats',[scope]);}
 enforceLimits(scope:string,limits:{maxStorageMB:number;retentionDays:number;protectedConversationId?:string}){return this.rpc('enforceLimits',[scope,limits]);}
 revisions(scope:string,id:string,nodeId:string){return this.rpc('revisions',[scope,id,nodeId]);}
 close(){}
}
