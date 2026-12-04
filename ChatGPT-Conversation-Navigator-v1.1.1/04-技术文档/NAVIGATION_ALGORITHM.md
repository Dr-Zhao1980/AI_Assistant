> v1.0.4 更新以 NAVIGATION_FIX_104.md 与 TEST_REPORT.md 为准；下文为原设计与历史说明。

# 1.0.3 直接跳转算法与兼容性说明

## 根因和修改决策

旧版 `NavigationEngine.navigate` 在原生导航和占位节点失败后，最多执行 48 次 adaptive-seek/bounded-load 试探，并等待、重新对齐；ChatGPT 自己的虚拟列表同时重估高度，会导致页面反复移动。这是已确认的旧代码缺陷。截图显示未完成原网页身份验证，但没有用户页面 DOM/Fiber 诊断，因此不能确认其原生接口不可用的具体原因。另一个已确认的旧代码缺陷是 MAIN 适配器只从旧导航根向上寻找 `props.ref.current.scrollToMessage`，未检查当前 committed tree 的 `turnListApi`。

## 新策略：一条请求，精确身份，零试探

1. 本地结构化目录保留完整 messageId、nodeId、当前分支及已有缓存正文，缓存不存滚动坐标作为定位依据。
2. 在当前活跃会话真实 DOM 中精确匹配节点 ID 或消息 ID，排除隐藏的 presentation 时间线。已可见直接高亮，否则按目标实际元素几何仅执行一次 `behavior:'instant'` 的位置写入。绝不根据消息序号估计位置。
3. 目标不在 DOM 中，通过 MAIN bridge 请求一次。限定当前路由与会话身份；从活动时间线及消息 DOM 的 React Fiber 定位 committed tree，而非过期 alternate。读取当前会话 `entries`，要求准确且唯一的 messageId -> turnKey；先尝试 `turnListApi.scrollToKey(key, resolveExactChild, {align:'top',signal,behavior:'instant'})`。不读取通用 React hook 状态、认证数据或未授权历史。`entries` 不完整且发现精确绑定的 `conversationSource` 时，尝试原生 history search 补充索引，不滚动扫描。没有 keyed API 时才可使用旧的 `scrollToMessage(messageId)`。
4. 若尚未派发任何原生定位请求且找不到可用原生接口或目标索引，可对唯一、属于当前会话、有尺寸的精确消息壳做一次瞬时直接定位。没有这样的锚点则不移动。它不是按比率猜测，不做连续探测。
5. 所有派发之后仅观察目标是否挂载且稳定可见、身份匹配；不进行第二次位置校正。目标稳定后通过 Web Animations 做短暂青绿色闪烁高亮；系统减少动态效果时使用短暂静态高亮。不使用 smooth 滚动。未验证时停止并显示状态，不自动弹出旧版消息详情遮挡页面；目录右侧 ⋯ 可主动打开缓存正文。
6. 新点击、路由和资料区变化、用户手动操作取消旧任务；支持 abort 的原生轮次键调用传入 AbortSignal，过期请求结果不会覆盖当前选择。已启动且不支持取消的旧网页内部动作仍不受扩展完全控制。

## 缓存与兼容性

继续使用 v1.0.2 的结构化索引和 IndexedDB，不重写分支、导出和收藏。每次跳转从当前 committed entries 重新验证唯一映射，避免使用分支切换前的旧 turnKey/坐标。一次升级迁移自动启用原生导航兼容（旧安装中的 false 可能是旧默认）；升级后用户可再次关闭且该选择会保存。没有可用原生接口时，未挂载的目标只能依赖确切页面壳或本地缓存。标题/表格/代码的目录子项在此版定位到所属消息；为满足单次定位，不再执行第二次子标题滚动。首尾按钮定位首尾消息，不再附加末尾二次滚动。

## 参考

- 原上游 ai-chat-outline，MIT：https://github.com/W-ArcherEmiya/ai-chat-outline （旧原生 messageId 导航路径，沿用项目已有来源声明）。
- 当前网页 DOM 公开观测（2026-10-23）：https://github.com/JoonJ14/ai-conversation-navigator/blob/main/DOM-REFERENCE.md （活动 region、隐藏 presentation、turn-key 与 ID 匹配）。
- 公开 userscript 的原生轮次 API 形状：https://gist.github.com/Fucose/fc9f1963666d75e7f93a5edceae137c7 （仅用于核对 `turnListApi`、`entries`、`scrollToKey` 参数；本版自行实现查找、唯一性与取消逻辑，不复制其模块加载或 AppScope 代码）。
- ChatMap 原生索引方向：https://github.com/zjz0810/ChatMap （参考无收集式滚动、稳定消息锚点的设计）。

这些是非公开网页结构的公开项目观测，不是官方稳定 API。真实登录页兼容性仍须实机核验。
