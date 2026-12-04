# v1.0.6 更新说明

当前版本请优先阅读 `FINAL_RELEASE_106.md`、`TEST_REPORT.md` 和 `COMPATIBILITY.md`；以下为保留的历史实现说明。

---

# 1.0.3 新导航参考



- 原上游 ai-chat-outline，MIT：https://github.com/W-ArcherEmiya/ai-chat-outline （旧原生 messageId 导航路径，沿用项目已有来源声明）。
- 当前网页 DOM 公开观测（2026-10-23）：https://github.com/JoonJ14/ai-conversation-navigator/blob/main/DOM-REFERENCE.md （活动 region、隐藏 presentation、turn-key 与 ID 匹配）。
- 公开 userscript 的原生轮次 API 形状：https://gist.github.com/Fucose/fc9f1963666d75e7f93a5edceae137c7 （仅用于核对 `turnListApi`、`entries`、`scrollToKey` 参数；本版自行实现查找、唯一性与取消逻辑，不复制其模块加载或 AppScope 代码）。
- ChatMap 原生索引方向：https://github.com/zjz0810/ChatMap （参考无收集式滚动、稳定消息锚点的设计）。

这些是非公开网页结构的公开项目观测，不是官方稳定 API。真实登录页兼容性仍须实机核验。


---

# 调研总表与设计决策

核对日期：**2026-12-03**。本任务附件只有开发任务书，没有单独的原始脚本文件；本次从任务书指定的 GitHub 仓库获取并完整审读 `ai-chat-outline.js`。实际取得的脚本版本为 **v2.8.10**，固定 commit、文件 SHA-256、逐函数分析和上游测试命令见 [ORIGINAL_SCRIPT_ANALYSIS.md](ORIGINAL_SCRIPT_ANALYSIS.md)。

## 1. 可复核的阅读范围

| 研究方向 | 项目 | 实际阅读与采用情况 | 详细记录 |
| --- | --- | --- | --- |
| 原始导航 | [ai-chat-outline](https://github.com/W-ArcherEmiya/ai-chat-outline) | 完整读取 7,898 行脚本、全部指定关键函数、上游测试与变更记录；实际运行上游 75 项测试 | ORIGINAL_SCRIPT_ANALYSIS.md |
| 导航与阅读 | [ChronoChat](https://github.com/sickn33/chronochat)、[AI-MarkDone](https://github.com/zhaoliangbin42/AI-MarkDone)、[ChatGPT Nexus](https://github.com/roonakyadav/chatgpt-nexus) | 实际源码、commit、版本字段、许可证及能取得的 Issues/PR；接口受限处单列，未把简介当实测 | RESEARCH_NAVIGATION.md |
| 树与分支 | [ChatGraph](https://github.com/agent-max-agent/ChatGraph)、[GPTree](https://github.com/corbin-c/gptree)、[AIChatConversationTree](https://github.com/haziq-exe/AIChatConversationTree)、[ChatMap](https://github.com/zjz0810/ChatMap)、[Dendrite](https://github.com/Arham-Qureshi/Dendrite) | 阅读模型、布局、拦截/导航与部分测试源码；核对仓库元数据、近期提交和许可 | RESEARCH_TREES.md |
| 导出 | [ChatGPT Export](https://github.com/thekester/chatgpt-export)、[ChatGPT Chat Exporter](https://github.com/rashidazarang/chatgpt-chat-exporter)、[AI Thread Exporter](https://github.com/dulhara79/chatgpt-thread-exporter)、[ChatGPT Thread Exporter](https://github.com/lrq3000/chatgpt-thread-exporter) | 阅读具体提取、渲染、资源及测试代码，核对近期 issue；没有复制完整竞争产品 | RESEARCH_EXPORT.md |
| 工具链 | WXT、Plasmo、Dexie、React Flow、D3、ELK、Dagre、TanStack Virtual、Fuse、MiniSearch、FlexSearch、Turndown、Unified/Remark/Rehype、DOMPurify、KaTeX、docx、pdfmake、JSZip、Playwright、Vitest | 22 项官方文档 / 仓库 / npm 元数据对比；区分实际采用与仅做选型比较 | RESEARCH_LIBRARIES.md |

所有重点项目的核对版本、日期、许可证、优缺点、固定代码链接及采用/放弃理由分别保存在以上分报告中。没有用 Stars 数量代替工程判断，也没有把“发现测试文件”写成“测试通过”。除了原始 ai-chat-outline 的测试，本次不声称运行过其他竞品的完整构建或测试。

## 2. 官方平台规范

本次通过公开搜索和官方页面核对以下文档：

- [Microsoft Edge 原生侧栏](https://learn.microsoft.com/microsoft-edge/extensions/developer-guide/sidebar)：`sidePanel` 权限、扩展来源页面、用户手势开启和兼容性限制。
- [Edge MV2 → MV3](https://learn.microsoft.com/microsoft-edge/extensions/developer-guide/migrate-your-extension-from-manifest-v2-to-v3)：本地打包执行代码、Service Worker 和 CSP。
- [Chromium content_scripts manifest](https://developer.chrome.com/docs/extensions/reference/manifest/content-scripts)：`document_start`、MAIN 与 ISOLATED world。
- [Content scripts](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts)：隔离执行环境、页面 CSP 和交互边界。
- [Storage and cookies](https://developer.chrome.com/docs/extensions/develop/concepts/storage-and-cookies)：content script 的 Web Storage 属于宿主页面，扩展数据库应放在扩展来源。
- [Message passing](https://developer.chrome.com/docs/extensions/develop/concepts/messaging) 和 [Stay secure](https://developer.chrome.com/docs/extensions/develop/security-privacy/stay-secure)：内容脚本消息不等于可信输入，特权操作需要最小范围和再次校验。

这些官方文档没有承诺 ChatGPT 私有接口或 React 对象的稳定性。CCN 的私有适配来自源码观察和合成测试，不能宣称为 OpenAI 官方扩展 API。

## 3. 最终技术选择

| 事项 | 选择 | 原因 |
| --- | --- | --- |
| 双格式构建 | TypeScript + esbuild | 一个核心，同步产生 MV3 与独立 userscript；所有代码本地打包 |
| UI | 原生 DOM + Shadow DOM | 避免跟随网页 React 运行时，减少依赖与样式冲突 |
| 超长目录 | 固定行高虚拟列表 | 实际创建可见区附近行；目标不依赖行号 |
| 分支图 | 自有迭代 SVG 布局 + 长链压缩 | 万级链无需递归；图形节点有绘制预算 |
| 历史结构 | ID 节点字典 + 明确父链 + 独立 activePath | 保留共同祖先和旧分支，不用文本猜身份 |
| 本地数据库 | 直接 IndexedDB 事务 + 受限扩展 RPC | 六类表足够；避免在 content script 使用站点数据库 |
| 搜索 | Unicode 字符 n-gram 倒排 + 异步分批建索引 | 中文子串与混合文本无需只适合英语的分词器 |
| 文档 | marked 解析 + 安全渲染、docx、KaTeX、本地字体 | 真实可编辑 Word 与可搜索 PDF；复杂公式边界清楚 |
| ZIP | fflate | 体积小，支持导出归档及有界 JSON 导入 |
| 验证 | Vitest、fake-indexeddb、Playwright + 合成页面 | 算法/存储/浏览器分别验证，真实登录验收另列 |

DOMPurify 保留在锁定依赖与许可证清单中；当前输出渲染器使用显式 Markdown token 渲染、HTML 转义和 URL 白名单，并没有把未净化 HTML 直接交给 DOM。精确采用与未采用路径见导出分报告及依赖清单。

## 4. 没有照搬的部分

上游脚本中的主动读取登录 Token / Cookie、对页面源码全局探索、未经校验即返回成功、宽泛跨会话抓取，以及通过文本顺序推定身份的启发式没有原样继承。CCN 采用请求起点身份绑定、严格成功验证和可取消任务；未知关系保留为未知。

无许可证项目、声明 `UNLICENSED` 的项目没有被当作可复制源码使用。研究用原文件不随最终压缩包分发；包内保留公开元数据、固定代码链接和已读路径证据。实际运行依赖及字体的许可全文则随源码、扩展和单文件脚本一起交付。

## 5. 验证与限制

研究中的“最新版本”以核对当时读取的默认分支 / manifest / package / registry 为准，不等同于所有商店渠道的最终发布版本。被 GitHub API 限流或拒绝的 release/Issues/PR 查询保留失败说明。真实登录后的接口、原生跳转、Edge Sidebar 和 Tampermonkey 权限仍需目标环境验收，详见 TEST_REPORT.md。
