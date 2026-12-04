# 对话树与分支项目源码调研

核对日期：2026-12-03。以下均由指定仓库的实际文件、GitHub REST 仓库信息、默认分支最近 3 条 commit、最近 3 条 issue/pull 列表及许可证接口核对。版本是已读取 package.json/manifest.json 的版本，不冒称所有发布渠道的最新版本。没有执行这些上游项目的构建或测试，未把它们的测试存在视为测试通过。

## 核对表

| 项目 | 默认分支版本 / commit | 最近提交（UTC） | 许可证核对 | 阅读范围与维护线索 |
| --- | --- | --- | --- | --- |
| [ChatGraph](https://github.com/agent-max-agent/ChatGraph) | package 0.3.3；29db75012ab717151f89816ed1593c3b33dd8394 | 2026-10-22 | GPL-3.0，LICENSE 存在 | model.ts、page-state.ts、page-api.ts、model/history-scan 测试；PR #14 节流扫描、PR #13 连续链折叠；issue #15 拖动/滚动冲突 |
| [GPTree](https://github.com/corbin-c/gptree) | package 1.0.0；b394fbd7499d98ab9ac7eec1ebe065ba6b6069d4 | 2026-08-15 | license 接口 404，仓库 metadata 未声明 | tree-model/layout/interceptor、useConversationTree；近期 commit 包含减少分支导航延迟；读取的 issue/pull 列表为空 |
| [AIChatConversationTree](https://github.com/haziq-exe/AIChatConversationTree) | manifest 1.0.0；c6db81701323138014a873b0289587c338d06ab0 | 2026-03-10 | license 接口 404，metadata 未声明 | page-bridge.js 全文；content.js 中 fetch、路由、建树、父用户查找、assistant 搜索及显示过滤代码；未在树中找到独立测试目录 |
| [ChatMap](https://github.com/zjz0810/ChatMap) | package 1.0.0；7a1bb52df033ee42a1c98f119c9df63ae49dc7e7 | 2026-10-12（commit） | MIT，LICENSE 存在 | conversation-api-extractor、chatgpt-turn-order；下载观察/导航模块进行结构核查；仓库有大量 native navigation、history order、graph storage 测试文件；读取的 issue/pull 列表为空 |
| [Dendrite](https://github.com/Arham-Qureshi/Dendrite) | manifest 2.0.0；39c2993e36640aad4215daf09522d5b7c7a81848 | 2026-05-23 | license 接口 404，metadata 未声明 | fetch/XHR interceptor、navigator、WASM 包装及 wasm/tree_engine.cpp 全文；PR #2/#3/#4；未找到独立测试目录 |

许可证接口 404 不等于作者明确拒绝授权，也不构成许可。本项目不复制无许可证项目的实现代码，也不把下载的研究用原文件随安装包再分发。以上项目作为结构和风险比较的来源，CCN 核心数据层是独立实现。

## 1. ChatGraph：结构投影和连续链折叠值得采用

[model.ts 固定版本](https://github.com/agent-max-agent/ChatGraph/blob/29db75012ab717151f89816ed1593c3b33dd8394/src/model.ts) 明确剔除 analysis、thoughts、reasoning_recap 和工具调用，并跨过不可见祖先建立可见结构。它使用 `branching_from_conversation_id` 记录跨会话分支，还对共享祖先做图节点替代，避免同一前缀反复显示。`collapseLinearChains` 将连续段压缩；`layoutGraph` 按叶子分配列。

优点是分支语义集中于纯模型函数，有对应模型/折叠测试。需要改进的地方包括某些祖先遍历没有通用循环保护、布局为递归，以及读取页面数据的模块通过会话 Token 请求接口。这些方法不能原样用于本任务的隐私边界和万级长链。

CCN 采用其“分离树与可见路径、隐藏消息只参与结构、连续段折叠、明确跨会话证据”的设计思路，但用迭代图修复、自有模型和受限数据观察实现。没有采用主动扫描所有历史与持久化任何凭据的做法。实际问题记录：[PR #14](https://github.com/agent-max-agent/ChatGraph/pull/14)、[issue #15](https://github.com/agent-max-agent/ChatGraph/issues/15)。

## 2. GPTree：布局生态成熟，但完整保留原始角色不适合本任务

[tree-model.ts](https://github.com/corbin-c/gptree/blob/b394fbd7499d98ab9ac7eec1ebe065ba6b6069d4/src/lib/tree-model.ts) 把 mapping 转成 Map，并从 current_node 向祖先与默认后代扩展 activePath；[tree-layout.ts](https://github.com/corbin-c/gptree/blob/b394fbd7499d98ab9ac7eec1ebe065ba6b6069d4/src/lib/tree-layout.ts) 使用 Dagre 和 React Flow，把隐藏角色跨边连接为可见图。

这种拆分容易维护，但它的原始模型仍保存 system/tool 正文，显示层再隐藏；并且无条件沿最后子节点继续扩展 activePath，会把当前节点之后未经当前路径确认的后代视为活动。fetch 拦截匹配固定 URL 格式，也不足以覆盖完整的请求、路由和账户竞态。检索到的 hook 中还存在输出完整数据的 console 调试语句。

CCN 采用“模型/布局解耦”的一般设计，不引入 Plasmo + React Flow + Dagre 依赖：当前单会话树可以用更小的迭代 SVG 布局处理。CCN 在采集边界即剔除隐藏正文，不通过 UI 隐藏来代替数据最小化。

## 3. AIChatConversationTree：问答成对显示，但不能代替完整回复版本树

[content.js](https://github.com/haziq-exe/AIChatConversationTree/blob/c6db81701323138014a873b0289587c338d06ab0/content.js) 中 `buildVisibleNodeList` 收集用户节点，使用祖先查找把用户轮次连接，用 BFS 寻找其 assistant 回复，然后排序和 DFS 显示。page bridge 同时观察 fetch 与 XHR，并限制内存捕获的会话数量。

其问答卡片和可调节树形间距适合日常阅读；但为每个用户节点找一个 assistant 的投影不能直接保留所有重新生成的回复，递归显示也需为万级链改写。原代码还有直接请求、iframe 回退和较宽页面通信，CCN 没有继承这些请求回退。

CCN 目录可以按问答层级显示，但完整模型保留每个消息节点，问答是一种 UI 投影。双端使用统一模型、身份索引和可取消导航，避免 UI 投影改变历史语义。

## 4. ChatMap：虚拟窗口不能按 DOM 本地序号拼接

[chatgpt-turn-order.ts](https://github.com/zjz0810/ChatMap/blob/7a1bb52df033ee42a1c98f119c9df63ae49dc7e7/src/shared/chatgpt-turn-order.ts) 专门处理虚拟窗口的重叠锚点、反向排列、重复提问、临时答案，以及可见窗口只覆盖部分历史的情形。这是比单次 DOM 扫描更有价值的参考。会话 API 模块区分 404、鉴权失败和暂时失败冷却，并用 in-flight Map 合并重复请求。

其部分回退会使用唯一文本或窗口位置推断匹配，适合容错目录，但本项目的分支版本与精准定位要求更严格。CCN 不把文本相同当作身份，也不把没有父子证据的 DOM 邻居确认为树边；仅保留有共同稳定末端的可见尾部。

CCN 采用“局部观测不覆盖完整历史、请求有界、模型身份与 DOM 序号分离”的思路。未复制上述文本启发式分支识别。ChatMap 的测试文件清单是已检查的仓库事实，本次没有运行其测试，因此不引用通过率。

## 5. Dendrite：WASM 不是长对话可靠性的充分条件

[tree_engine.cpp](https://github.com/Arham-Qureshi/Dendrite/blob/39c2993e36640aad4215daf09522d5b7c7a81848/wasm/tree_engine.cpp) 使用 unordered_map 保存节点和子边，递归分配子树位置，BFS 取得子树；JavaScript 包装加载本地 WebAssembly。导航模块主要按 DOM anchor 查找再 scrollIntoView；缺少已卸载消息的完整查找链。

优点是图计算与 DOM 分离。代价是维护 C++/WASM 构建链，递归和循环输入问题仍然存在；源中 MAX_NODES 常量不等于已证明 10,000 节点的保护或性能保证。CCN 选择迭代 TypeScript 和按需图节点渲染，避免新增 WASM/CSP 维护负担。

## 结论与证据文件

本项目实际选用的核心结构是“ID 节点集合 + 明确父链 + 单独的活动路径 + 稀疏增量 + 本地独立标注时间戳”。分支保留与导航验证都不依赖文本相似度。图形布局、搜索和导出建立在同一份模型上。

原始 API 抓取和研究源码只用于本次工程核对；安装包仅包含 `evidence/tree-projects.json` 的最小公开核对清单（版本、commit、许可证、已读路径及相关 issue/pull URL），避免分发无许可源文件。上游 HEAD 会变化，固定 commit 链接用于复核本报告。
