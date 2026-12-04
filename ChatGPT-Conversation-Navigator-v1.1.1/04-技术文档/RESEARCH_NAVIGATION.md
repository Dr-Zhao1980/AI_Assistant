# 导航与阅读项目的源码调研

核对日期：2026-12-03。版本列是本次成功取得的默认分支包版本，不等于承诺它一定是最新的商店版本。GitHub Release 查询有 403 限制时不虚构发行版。

| 项目 | 实际快照 / 维护证据 | 许可证 | 已阅读源码与测试 | 取舍 |
| --- | --- | --- | --- | --- |
| [ai-chat-outline](https://github.com/W-ArcherEmiya/ai-chat-outline) | v2.8.10；`d2a794fdf27aa554b9e3ce13aad04dca4a5b0833`；2026-10-19 合并目录导航修复 | 脚本和 README 声明 MIT；无独立 LICENSE | 全部 7,898 行脚本、CHANGELOG、ChatGPT 导航测试、清理测试；实际运行全部 75 项原测试通过 | 主要导航参考，保留 committed Fiber 和当前源 search 历史准备；移除凭据拼装和不加限制的泛化 UI 耦合 |
| [ChronoChat](https://github.com/sickn33/chronochat) | package/manifest 1.2.12；`3010d7b5c669762c6a5e4ee951767df95a15f68c`；2026-09-18，最近提交含依赖安全修订 | MIT，Copyright 2025 ChronoChat | `src/page_bridge.js`、`src/content/40_features.js` 的虚拟寻址/列表窗口、`tests/content-script.integration.test.js` 的挂载测试片段 | 借鉴界面列表窗口化、分层桥接与可重复宿主页 fixture。未复制代码；其文本候选评分、从顶部按 80 步扫描和 Authorization 回退不直接采用 |
| [AI-MarkDone](https://github.com/zhaoliangbin42/AI-MarkDone) | package 6.3.0；`ddeac74cb7d5740a551f2aaa416b201bb2a40398`；2026-10-30 release 提交 | MIT，Copyright 2025 BenkoZhao | `src/contracts/conversationNavigation.ts`、`src/drivers/content/chatgpt/ChatGPTConversationNavigation.ts` 前 260 行、导航单测、2026-10-14 导航设计记录 | 借鉴统一导航入口、共享 deadline、失败原因、身份冲突禁止降级。其完整 reader/annotation/export 架构过大，不作为运行依赖 |
| [ChatGPT Nexus](https://github.com/roonakyadav/chatgpt-nexus) | package 1.7.5；`4d3b2e5f5d61207290b49d9a4f37a4c392525afc`；2026-08-24，最近提交 Three.js Clock 修正 | package 明示 UNLICENSED；NOTICE 仅说明 local project copy，未取得允许复制的开源许可 | `src/core/utils/conversationIdentity.ts`、`src/pages/pageWorld/fiberReader.ts` 的前 170 行、manifest/NOTICE/package | 仅研究路线身份和按需扫描设计，不复制代码、UI、字体、图标或资产。React/Three 与可视特效不适合本项目体积目标 |

## 具体比较

**数据完整性与导航完成度必须拆开。** ai-chat-outline 在服务端映射中建立完整用户目录，然后单独管理 DOM 绑定；这直接解决虚拟列表卸载造成目录变短的问题。CCN 扩展为全角色消息树，但仍遵守“部分 DOM 不能覆盖完整结构”的优先级。

**请求成功不等于定位成功。** AI-MarkDone 的导航契约区分 source-unavailable、identity-conflict、hydration-timeout；它的设计记录明确要求有效身份、连接锚点与已证明的落点。CCN 同样用独立 NavigationResult 表达结果，由 UI 根据 verified 状态显示成功。

**原生索引有明显收益，也有稳定性边界。** ai-chat-outline 的 committed ref 加载完整历史比一味扫 DOM 更适合回收式虚拟页面；但它依赖 React 私有对象。CCN 将其做成默认开启、先探测能力且可在设置关闭、可诊断的独立模块。源码研究不能替代真实登录环境的兼容性验收。

**查找成本应有预算。** ChronoChat 有 80 次虚拟查找上限；Nexus 的阅读器也有深度、种子、节点和时间限制。CCN 用有限导航步骤、原生总时间与图形节点预算，避免无限滚动或一次性渲染所有 SVG 卡片。

## Issues / PR 核对情况

GitHub API 的仓库元数据和近 3 条提交成功返回并留存。ChronoChat Issues 返回空列表。AI-MarkDone 最近 Issues 成功取得：#21 的 PDF 空白报告、#23 的粘贴卡顿报告，以及包含于 Issues 返回列表的 PR #22（页面宽度扩展）；它们说明导出/输入处理仍应独立做回归，但不证明 CCN 存在相同问题。

ai-chat-outline、Nexus 的 Issues 请求，以及各项目独立 Pulls/最新 Release 请求出现 HTTP 403；原项目 PR #24/#23 的网页读取也失败。没有把未读取的 PR 讨论写成已审阅。原始响应可查 `evidence/navigation-research/*.json`，仅包含公共仓库元数据。

## 官方与工具选型参考

- [Microsoft Edge Side Panel 开发文档](https://learn.microsoft.com/microsoft-edge/extensions/developer-guide/sidebar)：原生侧栏需要 sidePanel 声明与用户交互打开；不等同于任意页面代码有权调用扩展 API。
- [Chromium content scripts](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts)：MAIN/ISOLATED world 必须明确分工。
- [Chromium MV3 CSP](https://developer.chrome.com/docs/extensions/reference/manifest/content-security-policy)：执行依赖随包交付。

CCN 的导航与图形层采用 TypeScript 和原生 DOM/SVG，不引入 React Flow、D3、ELK 或 Dagre。对话树是单父树，单链压缩后可用迭代布局直接处理；无需重型通用图编辑器。下游维护可在需要复杂 DAG 或拖放编辑时重新评估。
