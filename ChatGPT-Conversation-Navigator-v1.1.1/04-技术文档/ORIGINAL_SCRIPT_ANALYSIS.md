# 原始脚本源码分析与迁移边界

核对日期：2026-12-03。当前附件只有开发任务书，没有另外附上原始脚本，因此从任务书指定的 GitHub 项目取得源码。

- 上游：[W-ArcherEmiya/ai-chat-outline](https://github.com/W-ArcherEmiya/ai-chat-outline)。
- 实际读取文件：[ai-chat-outline.js，固定 commit](https://github.com/W-ArcherEmiya/ai-chat-outline/blob/d2a794fdf27aa554b9e3ce13aad04dca4a5b0833/ai-chat-outline.js)。完整阅读 7,898 行。
- 元数据版本：`2.8.10`；HEAD：`d2a794fdf27aa554b9e3ce13aad04dca4a5b0833`。
- HEAD 提交日期：2026-10-19；合并说明：`Merge pull request #24 ... fix/catalog-navigation-v2810`。
- 源文件 SHA-256：`6eb922620220a915b29cc90101429636a306aa9941272f238a1d37a26b22c7ae`。
- 授权证据：脚本头部 `@author ArcherEmiya`、`@license MIT`，README 的 License 一节也写 MIT；仓库本次快照没有单独的 LICENSE 文件。不能把 GitHub API 的 license=null 误解为脚本没有授权，也不能声称已读不存在的许可证文件。

## 1. 指定函数逐项分析

| 上游函数 | 实际实现 | CCN 的处理 |
| --- | --- | --- |
| `getChatGptConversationCandidate` | 广度搜索包装层，最多 4,000 个对象、7 层，识别 mapping 别名，补齐仅存于字典键的 node ID | 结构化解析独立于 DOM；保留有界递归/遍历、ID 规范化的思路，增加输入大小与可见角色约束 |
| `getConversationPathNodes` | 有 current_node 时沿 parent 回溯，Set 防环；缺少当前叶时按时间排列全部节点 | 分离全图和 activePath；缺少可靠叶节点时标记部分/未知，不能把时间排序误称为当前分支 |
| `applyChatGptConversationData` | 提取当前路径用户消息，完整分支优于局部数据；旧会话响应只能存自己的缓存 | 同样要求请求开始时捕获路由和身份范围；晚响应不替换当前路径；保留整个已获得图，而不只保存用户消息 |
| `buildChatGptPathIndexByIdentity` | 将用户及其后的助手消息 ID 映射到问题索引，用于长回复期间的目录高亮 | 保留稳定身份映射；问题目录和详细消息路径分别建索引，不从当前 DOM 序号推导全局序号 |
| `storeChatGptConversationCache` | Map 形式 12 个会话的内存 LRU，保存当前路径和身份索引 | 本地持久化、账号范围和增量写入见 STORAGE_DESIGN；导航引擎本身不保存 DOM 的长期引用 |
| `restoreChatGptConversationCache` | 恢复目录、路径索引和来源状态，清空滚动坐标缓存 | 从本地模型恢复，实时 DOM 只用于定位；不因当前只挂载少量消息而缩短缓存目录 |
| `mergeChatGptAuthoritativeBranchWithLiveTail` | 在确认服务端末尾或已确认临时末尾之后，追加新 ID；卸载时保留已确认临时尾；有限次刷新去重 | 未获正式父关系的消息保持临时/未知，获得权威树后合并；历史分支不被新路径覆盖 |
| `installChatGptConversationInterceptors` | 保持原 fetch Promise，clone 会话响应；包装 XHR open/send 并读取成功响应 | 独立 MAIN-world 数据观察器，经过白名单净化再跨 world；不继承凭据拼装逻辑 |
| `getChatGptMessageNavigationApi` | 由导航根的 DOM Fiber 回溯 ref.current.scrollToMessage；必须解析到 React 当前提交树 | 可选 `native-navigation.ts` 保留 committed root 检查，只读取导航 ref、entries、conversationSource |
| `navigateWithChatGptMessageApi` | 必要时调用当前 conversationSource.search({query:''},{signal}) 加载历史；等待 ID 出现后调用 scrollToMessage；检查视口稳定 | 保留参数格式和当前上下文检查，结果由独立引擎校验；返回“已发出”不能视为“成功” |
| `navigateWithChatGptNativeToc` | 根据 Prompt N、标题与消息关系点击原生目录，再查询目标 | CCN 对完整同数目录需额外文本佐证；重复消息最终只接受稳定 ID，不将文本匹配生成新身份 |
| `seekVirtualMessageIntoView` | 有界次数、占位节点唤醒、方向滚动；这段历史代码仍在源文件，但 v2.8.10 ChatGPT 主点击路径大多已绕过 | CCN 保留为原生能力不可用时的有界降级；不与已发出的原生异步导航竞争 |
| `navigateChatGptBoundary` | 返顶按第一条 ID；返底先挂载最后一轮，再调用原生到底函数并检查底部距离 | 先证明目标是当前路径首/末条，末条校验后展示其末尾；不把局部虚拟窗口 scrollTop=0/底部误认作会话边界 |
| `setPanelCollapsed` | 保存展开位置、折叠边缘位置、独立折叠状态；展开时约束视口 | 共享 CCN 面板与浮标；隐藏后保留小图标，可设置彻底隐藏并用快捷键恢复 |

## 2. 上游最近的实际修复与对应回归风险

[CHANGELOG 固定快照](https://github.com/W-ArcherEmiya/ai-chat-outline/blob/d2a794fdf27aa554b9e3ce13aad04dca4a5b0833/CHANGELOG.md) 的 v2.8.10 与 v2.8.9 条目分别说明：

1. A→B→C 的旧 DOM、旧请求不能污染新目录；A→B→A 也必须区分进入次数。
2. 新用户消息可复用旧 DOM 元素，因此不能仅凭节点对象已经见过就丢弃新的 ID。
3. 图片或纯附件消息仍需要目录项与稳定身份。
4. React DOM 指针可能指向 alternate 树；旧 ref.current=null 不能掩盖当前 ref。
5. search 的参数是 `{query:''}`，字符串参数会导致内部读取 query.trim 失败。
6. 返底必须先证明当前虚拟窗口包含真正的最后一轮。
7. 原生 API 返回、目标已挂载、目标已在视口并稳定，是不同状态。
8. 自动定时坐标校正会与页面虚拟列表争夺滚动；现代原生跳转不应叠加这种循环。

这些是源码及变更记录揭示的历史问题，并非本次在登录后的 ChatGPT 上重新观测到的全部现象。

## 3. 实际测试

在取得的上游快照目录执行：

```sh
node --test tests/*.test.cjs
```

结果：75 个测试通过，0 失败。原始标准输出保存在 `evidence/upstream-tests.txt`，执行上下文及源码摘要保存在 `evidence/upstream-test-context.json`。覆盖目录顺序、附件、临时尾部、committed Fiber、旧路由、边界导航、折叠面板等。此结果仅证明上游自带测试在本环境通过，不能替代 CCN 的独立回归测试，也不能据此宣称所有真实网页行为不退化。

CCN 独立导航测试位于 `tests/unit/navigation.test.ts`。本次子模块验证为 23 项通过，含 5,000 条变高虚拟消息头/中/尾定位。分支图测试另有 6 项通过；桥接与账号竞态测试另有 22 项通过。总项目结果以最终 TEST_REPORT 为准。

## 4. 有意不照搬的部分

上游主动读取会话 Token、Cookie 并拼装 Authorization 请求；本任务明确禁止持久化凭据并要求最小权限，CCN 没有复制该凭据读取流程。遇到不能取得完整会话的数据源时，显示“部分已加载”，可依靠页面原有请求或用户导入补充。

上游调试输出含消息文字预览、URL 及组织候选；CCN 诊断应仅输出技术状态，不输出正文或凭据。

上游同时支持 Claude/Gemini，本次交付聚焦 ChatGPT，没有把未测试的多平台分支宣称为已实现。上游整个脚本也没有被直接作为第二套独立运行内核嵌进成品，以免互相抢占 fetch、观察器和滚动位置。

## 5. 访问限制

近期 3 条提交通过 GitHub API 与本地 Git HEAD 核对。原仓库 Issues/Pulls 列表接口返回 HTTP 403，直接打开 PR #24/#23 的网页检索也失败。本报告只引用实际取得的合并提交说明和 CHANGELOG，没有声称读过被阻断的 PR 讨论。原始 API 响应摘要保存在 `evidence/navigation-research`。
