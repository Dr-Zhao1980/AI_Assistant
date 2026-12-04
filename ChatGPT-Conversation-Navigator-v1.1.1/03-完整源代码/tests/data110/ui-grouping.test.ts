// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NavigatorUI } from '../../packages/ui';
import { DEFAULT_SETTINGS, parseConversation } from '../../packages/core';
import type { UIModel } from '../../packages/ui';
let ui: NavigatorUI | undefined;
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe(){} disconnect(){} unobserve(){} });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener(){}, removeEventListener(){} }));
  vi.stubGlobal('requestAnimationFrame', (fn:FrameRequestCallback) => setTimeout(()=>fn(performance.now()),0));
  vi.stubGlobal('cancelAnimationFrame', (id:number) => clearTimeout(id));
});
afterEach(()=>{ui?.destroy();ui=undefined;document.body.replaceChildren();vi.unstubAllGlobals();});
function model():UIModel {
  const c = parseConversation({ id:'grouped', title:'AI 分段显示回归',current_node:'final',mapping:{
    u:{parent:null,children:['comment'],message:{id:'u',author:{role:'user'},content:{parts:['问题']}}},
    comment:{parent:'u',children:['final'],message:{id:'comment',author:{role:'assistant'},channel:'commentary',content:{parts:['公开进度']}}},
    final:{parent:'comment',children:[],message:{id:'final',author:{role:'assistant'},channel:'final',content:{parts:['旧答案']}}}
  }},{scope:'test',source:'network',observedAt:1800000000000})!;
  return { conversation:c,settings:{...DEFAULT_SETTINGS,outline:'answers'},status:'ready',scope:'test',scopeStatus:'test',selectedNodeId:'',platform:'userscript' };
}
describe('grouped UI regressions',()=>{
  it('refreshes an assistant grouped snippet when only content/update time changes',()=>{
    const value=model();ui=new NavigatorUI(value,async()=>undefined);
    expect(ui.root.querySelectorAll('.item')).toHaveLength(2);expect(ui.root.querySelectorAll('.item-title')[1].textContent).toContain('旧答案');
    value.conversation!.nodes.final.content='流式更新后的新答案';value.conversation!.updatedAt++;
    ui.update({...value});expect(ui.root.querySelectorAll('.item-title')[1].textContent).toContain('新答案');expect(ui.root.querySelectorAll('.item-title')[1].textContent).not.toContain('旧答案');
  });
  it('highlights the grouped row when the viewport selects a later member UUID',()=>{
    const value=model();ui=new NavigatorUI(value,async()=>undefined);ui.update({...value,selectedNodeId:'final'});
    const row=ui.root.querySelector('.item.current') as HTMLElement|null;expect(row?.dataset.nodeId).toBe('comment');expect(row?.textContent).toContain('公开进度');
  });
});
