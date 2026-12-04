# 超长对话导航算法

## 模块与契约

- `packages/navigation/index.ts`：平台无关 `NavigationEngine`、结果验证、取消和搜索预算。
- `packages/adapters/navigation.ts`：ChatGPT DOM 标识、真正的会话滚动容器、原生 Prompt 目录、身份占位节点。
- `packages/adapters/native-navigation.ts`：可关闭的 MAIN-world React 导航能力探测。该能力是非公开网页实现，不是官方扩展 API。

```ts
const engine = new NavigationEngine(createNavigationAdapter({
  contextKey: () => routeEpoch + '|' + scope + '|' + conversationId + '|' + currentLeaf,
  experimental: () => settings.experimentalNavigation,
  requestNative: (node, conversation, signal) => bridge.request({
    type: 'navigate', conversationId: conversation.id,
    node: {id: node.id, messageId: node.messageId, turnId: node.turnId}
  }, signal)
}));
await engine.navigate(conversation, nodeId, progress => renderProgress(progress));
engine.cancel();
engine.destroy();
```

调用方必须在路由进入次数、账号/工作区范围和分支改变时更换 contextKey。仅使用 URL 不足以区分 A→B→A 或同一 URL 内切换账号。

## 策略链

1. **已挂载稳定身份**：尝试 Message ID / Node ID。Turn ID 只有在数据模型同角色拥有者唯一、DOM 角色也明确相同的时候才可用于确认。消息文本从来不是最终身份。
2. **原生 Prompt 目录**：目标为用户消息；直接身份优先。否则要求完整同数量、连续序号且标题与目标有佐证。点击后仍需查目标 ID。
3. **原生兼容 API（默认开启，可关闭）**：定位 `[data-thread-user-message-navigation-content]`，从 React current 树取得当前会话的 `ref.current.scrollToMessage`。只检查已提交的 entries。目标未进入 entries 时，可调用当前 `conversationSource.search({query:''},{signal})`，然后重新取 ref。
4. **身份占位节点**：匹配真正带有目标 ID 或已知 Turn ID 的 shell；滚动 shell 只用于触发挂载。没有身份的局部第 N 个槽位不视为全局第 N 条消息。
5. **自适应区间搜索**：根据当前已挂载消息真实 ID 查其 activePath 序号。记录已观测到的 `(序号, 绝对像素)`；只有上下界均有实际观测才插值。单侧只有方向证据时逐步扩大步长。位置估计始终只是下一次探测。
6. **有界历史加载**：到达一个局部窗口边缘时等待可能的前插/后插，并做小幅真实滚动触发加载；重复状态达到停滞阈值后停止。
7. **缓存预览**：没有通过目标校验则返回 `cached`。UI 保持本地正文可读，明确原网页定位没有完成。

如果非公开原生 API 已经发出请求但目标未被验证，不再立刻启动竞争性的坐标滚动。这样可避免页面稍后完成原生跳转时与插件互相抢滚动。

## 校验与取消

结果枚举只有 `verified / cancelled / cached / failed`；进度阶段另外区分 requested、seeking、mounted、verifying、verified、fallback。

成功条件同时包括：目标属于传入模型的当前路径；当前上下文仍匹配；目标元素仍连接且有面积、可见；稳定身份匹配；消息开头进入真实滚动视口并保持稳定。长消息仅露出末尾，不算已经定位到其开头。默认稳定时间 180 ms。

每次新点击取消旧任务。手动滚轮、触摸移动、页面指针操作和滚动快捷键会交还控制；插件自身面板操作通过 `data-ccn-root` 隔离。当前任务才会注册有界轮询，完成或销毁后清理定时器与监听器。页面重排导致锚点像素变化时清除旧区间，滚动容器变化时重新观测。

默认总预算 25 秒、原生步骤上限 14 秒、48 次区间探测，正常步长等待 140 ms。这些是保守上限，不是固定等待时间。已挂载身份定位不需要跑完策略链。MAIN-world 内部历史任务另有 12 秒总上限，MAIN 命令控制器 13 秒中止，导航桥接外层 15.5 秒超时；外层引擎先到达截止时间时会主动发送 cancel。桥接超时、销毁、路由及身份改变也会中止 MAIN 工作。

## 边界、分支与降级

返顶以 `activePath` 的第一条可见消息为目标；返底先验证最后一条可见消息，再展示其末尾。不把网页自身的局部滚动范围当作整个会话范围。

历史分支不属于当前 activePath 时直接返回 `cached`。真实分支切换只能通过页面原生版本切换并重新取得权威路径后执行；本地预览不会冒充服务端恢复。

一些页面灰度版本只提供匿名 DOM 或更换了原生 ref 形状。本版本宁可提供明确失败及缓存内容，也不以“继续”等重复文本猜中一条就报告成功。若取消后页面自身不支持终止已经发出的内部动画，插件无法保证阻止页面的所有后续动作；插件自己的下一步滚动和结果确认都会停下。

## 回归与量化验证

`tests/unit/navigation.test.ts` 实际执行 23 项通过。包含 5,000 条消息、局部挂载窗口、明显不均匀高度以及单条 27,000 px 消息的头/中/尾定位测试。另覆盖重复文本、不相容角色、同角色多版本 Turn ID、原生调用无挂载、瞬时可见后偏移、旧点击取消、路由/范围改变、手动滚动、零高度消息、占位挂载和 committed Fiber。

这是可复现的模拟单元回归。真实 Edge、Tampermonkey 沙箱和登录态 ChatGPT 不同灰度版本需要按 COMPATIBILITY 中的人工清单验证，不能把模拟通过说成全面真机通过。

## 与原项目的关系

原始源码分析、SHA、许可证证据和 75 项上游回归结果见 ORIGINAL_SCRIPT_ANALYSIS。借鉴并保留了稳定身份、当前提交 Fiber、原生历史准备、路由取消和验证式导航；没有复制上游 Token/Cookie 主动读取流程。

## 集成补充回归

`tests/unit/bridge.test.ts` 独立执行 22 项通过，包含请求起点身份绑定、未确认首屏全量快照、异步工作区摘要竞态、旧账号迟到、A→B→A、同工作区切用户、冲突工作区、XHR、采集关闭再开启、重新同步取消、桥接超时和销毁、单次新聊天路由转换。具体状态规则见 `BRIDGE_ISOLATION.md`。

原生兼容导航默认开启，只有用户点击导航才探测；也可以在设置中关闭。这样保持原脚本依赖网页原生长历史导航的主要路径，同时以能力探测、总预算、单任务取消、目标身份验证和缓存降级约束失败范围。它不承诺网页未公开对象长期稳定。

分支图 `tests/unit/graph.test.ts` 另有 6 项通过：10,000 节点长链压缩、局部展开、分支归并/折叠、宽图绘制预算、循环数据以及 SVG 文本安全。这里的数字仅指对应单元文件；整个交付的最终合并测试与浏览器结果以 `TEST_REPORT.md` 为准。
