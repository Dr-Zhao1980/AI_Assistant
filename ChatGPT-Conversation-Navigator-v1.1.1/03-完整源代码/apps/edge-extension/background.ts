import { ConversationStore } from '../../packages/storage/index';
import { parseConversationDelta } from '../../packages/core/index';
import { isChatOrigin } from '../../packages/adapters/bridge';
const store=new ConversationStore('ccn-extension-v1');
const allowed=new Set(['ready','loadConversation','listConversations','saveDelta','deleteConversation','clearScope','getSetting','setSetting','exportBackup','importBackup','stats','enforceLimits','revisions','compact','exportCompressedBackup']);
async function notifyCache(scope:string,id:string|undefined,operation:'save'|'delete'|'clear',sourceTabId?:number){
 const event={type:'ccn-cache-changed',scope,id,operation};
 void chrome.runtime.sendMessage(event).catch(()=>{});
 const tabs=await chrome.tabs.query({url:['https://chatgpt.com/*','https://chat.openai.com/*']}).catch(()=>[]);
 await Promise.allSettled(tabs.filter(tab=>tab.id!==undefined&&tab.id!==sourceTabId).map(tab=>chrome.tabs.sendMessage(tab.id!,event)));
}
chrome.runtime.onMessage.addListener((message,sender,sendResponse)=>{
 if(sender.id!==chrome.runtime.id)return;
 const extensionPage=!!sender.url?.startsWith(chrome.runtime.getURL(''));
 const content=!!sender.tab && !!sender.url && isChatOrigin(sender.url);
 if(!extensionPage&&!content)return;
 if(message?.type==='ccn-store'){
  const method=message.method;const args=message.args;
  if(!allowed.has(method)||!Array.isArray(args)||args.length>4){sendResponse({ok:false,error:'invalid-operation'});return;}
  const task=async()=>{
   const privateContext=!!chrome.extension?.inIncognitoContext||!!sender.tab?.incognito;
   if(privateContext&&['saveDelta','importBackup','setSetting','deleteConversation','clearScope','enforceLimits','compact'].includes(method))throw new Error('隐私窗口默认不持久化');
   if(method==='saveDelta'){
    const c=args[0];if(!c||typeof c.scope!=='string'||c.scope.length>250||typeof c.id!=='string'||!Array.isArray(args[1])||args[1].length>100000)throw new Error('invalid-conversation');
    if(c.temporary||c.scope.startsWith('ephemeral:'))throw new Error('临时记录未启用持久化');
    const normalized=parseConversationDelta(c,{scope:c.scope,source:['network','dom','import','cache'].includes(c.source)?c.source:'cache',requestStartedAt:c.lastRequestAt});if(!normalized)throw new Error('invalid-data');
    // Full schema validation is repeated in the database; revisions come from stored values.
    await store.saveDelta(normalized,args[1],[]);
    void notifyCache(c.scope,c.id,'save',sender.tab?.id);
    return {saved:true};
   }
   if(method==='setSetting'&&(!String(args[0]).startsWith('ccn:')||JSON.stringify(args[1]).length>16384))throw new Error('invalid-setting');
   if(method==='getSetting'&&!String(args[0]).startsWith('ccn:'))throw new Error('invalid-setting');
   if(['loadConversation','listConversations','deleteConversation','clearScope','exportBackup','stats','revisions','enforceLimits','compact','exportCompressedBackup'].includes(method)&& (typeof args[0]!=='string'||!args[0]||args[0].length>250))throw new Error('invalid-scope');
   if(method==='importBackup'&&(typeof args[1]!=='string'||args[1].length>250||args[1].startsWith('ephemeral:')))throw new Error('invalid-import-scope');
   const value=await (store as any)[method](...args);
   if(method==='deleteConversation')void notifyCache(args[0],args[1],'delete',sender.tab?.id);
   if(method==='clearScope')void notifyCache(args[0],undefined,'clear',sender.tab?.id);
   if(method==='compact')void notifyCache(args[0],undefined,'save',sender.tab?.id);
   if(method==='importBackup')void notifyCache(args[1],undefined,'save',sender.tab?.id);
   if(method==='enforceLimits'&&value?.deletedIds)for(const id of value.deletedIds)void notifyCache(args[0],id,'delete');
   return value===undefined?null:value;
  };
  void task().then(value=>sendResponse({ok:true,value})).catch(error=>sendResponse({ok:false,error:error instanceof Error?error.message:'database-error'}));return true;
 }
 if(message?.type==='ccn-open-sidepanel' && content && sender.tab?.id!==undefined){
  if(chrome.sidePanel?.open){chrome.sidePanel.open({tabId:sender.tab.id}).then(()=>sendResponse({ok:true})).catch(()=>sendResponse({ok:false}));return true;}
  sendResponse({ok:false});return;
 }
});
chrome.tabs.onUpdated.addListener((tabId,change,tab)=>{
 if(change.url&&chrome.sidePanel?.setOptions)void chrome.sidePanel.setOptions({tabId,path:'sidepanel.html',enabled:isChatOrigin(change.url)}).catch(()=>{});
});
chrome.commands.onCommand.addListener(async command=>{
 if(command!=='toggle-navigator')return;const [tab]=await chrome.tabs.query({active:true,currentWindow:true});if(tab?.id)void chrome.tabs.sendMessage(tab.id,{type:'ccn-ui',action:'toggle'}).catch(()=>{});
});
