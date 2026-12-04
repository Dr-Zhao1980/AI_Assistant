import {installPageObserver} from '../../packages/adapters/page-world';
import {startRuntime} from '../../packages/ui/runtime';
import {installScanPageBridge,installResourcePageBridge} from '../../packages/scan';
declare const unsafeWindow:Window|undefined;
declare function GM_registerMenuCommand(name:string,run:()=>void):void;
try{const target=typeof unsafeWindow!=='undefined'&&unsafeWindow?unsafeWindow:window;installResourcePageBridge(target);installScanPageBridge(target);installPageObserver(target);}catch{/* DOM collection remains available if the userscript manager blocks page-world access. */}
const runtime=startRuntime('userscript');
if(typeof GM_registerMenuCommand==='function'){
 GM_registerMenuCommand('显示 / 隐藏 CCN',()=>{document.dispatchEvent(new KeyboardEvent('keydown',{altKey:true,shiftKey:true,code:'KeyN',key:'N'}));});
 GM_registerMenuCommand('暂停 CCN 采集与持久化',()=>void runtime.then(r=>r.action('settings',{capture:false,persistence:false})));
}
