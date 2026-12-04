// @vitest-environment jsdom
import {describe,it,expect,vi} from 'vitest';
import {NavigatorUI} from '../../packages/ui';
import {DEFAULT_SETTINGS} from '../../packages/core';
describe('UI without HTML sinks',()=>{
 it('creates icons and settings while innerHTML assignment is blocked',()=>{
  vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});vi.stubGlobal('matchMedia',()=>({matches:false,addEventListener(){},removeEventListener(){}}));
  const setter=vi.spyOn(Element.prototype,'innerHTML','set').mockImplementation(()=>{throw new TypeError('TrustedHTML required');});
  let ui:NavigatorUI|undefined;
  try{ui=new NavigatorUI({conversation:null,settings:{...DEFAULT_SETTINGS},status:'',scope:'ephemeral:test',scopeStatus:'当前标签页暂存',platform:'userscript'},()=>{});ui.showSettings();expect(ui.root.querySelectorAll('svg').length).toBeGreaterThan(5);expect(setter).not.toHaveBeenCalled();const dialog=ui.root.querySelector('dialog[open]');expect(dialog).toBeInstanceOf(HTMLDialogElement);expect(dialog?.getAttribute('aria-modal')).toBe('true');}finally{ui?.destroy();setter.mockRestore();vi.unstubAllGlobals();}
 });
});
