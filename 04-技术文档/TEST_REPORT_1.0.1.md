# 实际测试与验收报告

版本：CCN 1.0.1。报告日期：2026-12-03。下述结果来自实际执行输出，不是预期结果。1.0.1 重新执行类型、单元/集成、构建编码与浏览器回归；性能基准和导出排版证据沿用同日 1.0.0 的未改动模块记录。此次构建编码故障与修复见 ENCODING_FIX.md。原始机器结果位于源码中的 evidence/。时间戳 JSON 使用 UTC，本文日期按 Asia/Shanghai 的交付日记录。

## 1. 验收结论

| 项目 | 结果 | 证据 |
| --- | --- | --- |
| TypeScript 全项目类型检查 | 通过 | npm run typecheck 实际执行 |
| CCN 单元与集成 | **151/151 通过，0 失败** | evidence/unit-test-results.json |
| 上游 ai-chat-outline | **75/75 通过，0 失败** | evidence/upstream-tests.txt、upstream-test-context.json |
| 合成页面浏览器流程 | **11/11 通过，页面脚本错误 0** | evidence/e2e/results.json |
| 构建与分发物 | 通过；双格式成品、语法、Chromium UTF-8/非字符校验、路径、图标尺寸、站点权限、许可证 | evidence/distribution-validation.json |
| 真实 DOCX | 生成并用 LibreOffice 渲染，4 页逐页检查 | evidence/export-samples/render-validation.json、rendered/ |
| PDF | Chromium 生成，Poppler 渲染，3 页逐页检查并抽取文本 | 同上 |
| HTML 搜索与分支 | 8 条消息、9 处 KaTeX、2 条搜索命中、旧分支 6 条，无脚本错误 | evidence/export-samples/browser-validation.json |
| Windows Microsoft Edge 真机 | **待验证** | 当前环境未安装 Windows Edge |
| 实际加载解压扩展 | **本环境未完成验收** | 无头测试构建未产生扩展 Service Worker / 注入 UI |
| 登录后的真实 ChatGPT | **待验证** | 没有使用真实账号或真实对话 |
| Tampermonkey 管理器安装 | **待验证** | 测试为单文件脚本在浏览器 document-start 的执行，不等同于管理器安装验收 |

不能把前面的模拟与静态检查写成“真实 Edge / ChatGPT 全部兼容”。安装包已构建为可以加载的目录格式，但并未经过扩展商店审查或发布。

## 2. 实际环境

- Node.js：v24.22.3；系统：Linux 6.18.64，x64。
- CPU：INTEL(R) XEON(R) PLATINUM 8573C；执行环境报告逻辑 CPU 9 个、内存约 9.734 GB。
- 测试浏览器：158.0.8127.0，@sparticuz/chromium 158.0.0 提供的 headless_shell。
- 预装 Chromium 启动器没有对应可执行文件；Playwright 官方浏览器下载地址返回 HTTP 403。因此使用上述 npm 分发的无头浏览器执行页面与文件测试。没有关闭 web security。
- 另以忽略 Playwright 默认 --disable-extensions 参数的方式重试解压扩展，仍没有 Service Worker 或注入面板；没有把这个结果当作安装成功。见 evidence/browser-environment.json。
- 数据库单元与基准使用 fake-indexeddb；真正浏览器页面流程另验证了 userscript 站点 IndexedDB 的持久化和备份。
- 所有对话均为合成数据；没有访问真实用户账号、登录凭据或私人对话。

## 3. 单元与集成明细

下表对应 13 个 CCN 测试文件。测试配置显式限定 tests/unit 和 tests/integration，研究目录中的上游测试文件不混入 CCN 计数。

| 文件 | 用例数 | 最终结果 |
| --- | ---: | --- |
| runtime.test.ts | 12 | 通过 |
| storage-rpc.test.ts | 3 | 通过 |
| bridge.test.ts | 22 | 通过 |
| build-encoding.test.ts | 6 | 通过 |
| core.test.ts | 25 | 通过 |
| dom.test.ts | 4 | 通过 |
| export.test.ts | 20 | 通过 |
| graph.test.ts | 6 | 通过 |
| import.test.ts | 5 | 通过 |
| navigation.test.ts | 23 | 通过 |
| search.test.ts | 6 | 通过 |
| storage.test.ts | 18 | 通过 |
| ui-csp.test.ts | 1 | 通过 |

覆盖的风险包括：隐藏正文剔除、完整/部分路径、缺父与循环、反序输入、新旧分支、临时正式身份、同一消息版本、旧响应与同轮 A→B→A、账号/工作区哈希延迟与冲突、page bridge 超时取消、重复文本、原生请求未验证、虚拟消息、数据库原子失败/恢复/升级、清除屏障、跨标签标注、无痕原生侧栏、稀疏 RPC、停用后排队写入、恶意 ZIP 的展开声明、正文转义、DOCX/XML/ZIP 真实结构等。

## 4. 浏览器合成页面流程

浏览器访问由 Playwright 拦截并提供的合成 chatgpt.com 页面，网页按需挂载约 14 条消息，通过正常 fetch 返回脱敏 mapping。脚本在 document-start 注入，网页和 CCN 本身都运行真实 DOM、布局、事件、IndexedDB 和下载。

| 流程 | 结果 | 整个流程耗时 |
| --- | --- | ---: |
| userscript initializes, complete structured conversation and bounded rows | 通过 | 449 ms |
| explicit local profile enables separate persistence | 通过 | 253 ms |
| first message navigation verifies exact identity among repeats | 通过 | 263 ms |
| bookmark and cached message preview work | 通过 | 253 ms |
| Chinese full text and note search | 通过 | 606 ms |
| edited early question retains entire old branch | 通过 | 758 ms |
| settings dark theme and hidden bubble restore | 通过 | 261 ms |
| offline backup persists branch nodes and annotations | 通过 | 1457 ms |
| duplicate userscript injection does not duplicate panel | 通过 | 726 ms |
| export Word via real download, valid OOXML container | 通过 | 210 ms |
| 10k full directory stays bounded and branch graph compressed | 通过 | 3213 ms |

表中时间包含自动化点击、等待、截图/存储等流程开销，不应当宣称为单个函数的性能。万级浏览器流程既检查完整目录数量，也检查同时挂载的导航行保持小于 30、分支 SVG 有界。它不证明 ChatGPT 服务端能返回同样规模的真实会话。

## 5. 性能基准

样本分别包含 100、500、1,000、5,000 和 10,000 条消息。每个样本约 80% 为活动长链，20% 为历史兄弟分支，包含重复中文问题、Markdown、代码与 LaTeX。解析/初次索引/导出为一次冷测；搜索与单节点增量为多次测量的中位数。没有用随意的硬阈值把性能标成通过。

| 消息数 | 解析 ms | 首次索引 ms | 搜索中位 ms | 单节点更新中位 ms | 分支布局 ms | 图卡片数 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 2.839 | 16.623 | 0.033 | 0.008 | 1.151 | 41 |
| 500 | 6.631 | 68.362 | 0.009 | 0.013 | 2.456 | 131 |
| 1,000 | 27.466 | 85.335 | 0.006 | 0.005 | 3.526 | 220 |
| 5,000 | 78.377 | 661.856 | 0.008 | 0.015 | 17.944 | 220 |
| 10,000 | 39.4 | 594.055 | 0.005 | 0.008 | 17.912 | 220 |

10,000 节点样本中，160→10,000 的一次增量扩容实测 **20.066 ms**；普通更新只改变 1 个节点；图模型默认预算为 220 卡片。初次同步建索引约 594.055 ms，所以实际运行时使用每 128 条让出主线程的异步路径。

fake-indexeddb 的存取耗时只表示事务逻辑，不能代表用户 Edge 的磁盘速度。内存增量没有强制 GC，且包含保留的基准对象，不能用它证明无泄漏或给出精确峰值。真实用户超长正文、附件和慢设备会改变结果。

独立导出基准在 evidence/export-benchmark.json，包含 100–10,000 条短消息的 MD/HTML/JSON/DOCX 生成结果。DOCX 和 ZIP 库内部打包仍可能占用主线程；本版本不承诺任意大小文件都恒定内存、无停顿。

## 6. 导出文件的真实检查

样例为一段具有旧分支和新分支的中文数学对话，包含公式、代码、表格、来源、图片/附件缺失说明和本地标注。每种格式实际生成文件，而非只测试函数返回字符串。

- **Markdown/TXT**：检查中文、完整正文、代码、LaTeX、角色和选定范围，无隐藏正文。
- **DOCX**：检查 ZIP/Office Open XML 部件，文档可编辑结构包含标题、目录、表格、页眉/页脚/页码；LibreOffice 渲染 4 页，逐页查看，内容未越出正文边界。没有在 Windows Microsoft Word 中执行打开测试。
- **PDF**：从独立打印 HTML 生成，Poppler 渲染 3 页；中文、代码、表格和数学正常可见；抽取文本命中双站定位、原始分支、协方差、import math、参数、RMSE。可选取文本，不是整页截图拼接。
- **HTML**：离线打开，搜索和分支筛选实际操作；字体内嵌，数学表达式存在，不依赖 CDN。
- **JSON/ZIP**：重新解析及结构去重验证；备份重新导入到显式目标资料区，批量 ZIP 中多个会话均可读。
- **SVG/Mermaid/树目录**：结构来源同一模型，XML/文本转义和节点范围经过检查。

Word 复杂公式保留明确标注的 LaTeX，未冒充 OMML。Word 目录页码可能需要更新域。生产 UI 的 PDF 需要用户在浏览器打印窗口选择保存；开发时 page.pdf 的自动生成并不代表成品无交互下载 PDF。

## 7. 本次修复的实际问题

| 发现的问题 | 修复与回归 |
| --- | --- |
| 1.0.0 的 content.js 含真实 U+FFFF，被 Edge 安装校验拒绝 | 1.0.1 ASCII 转义输出；新增标准 UTF-8 与所有 66 个非字符校验，先证实旧产物失败，再验证新产物 |
| 稀疏节点 RPC 经过普通解析丢失完整路径 | 独立 delta 校验，保留完整 path 元数据；RPC 用例验证 |
| 扩展缓存通知只到扩展页面，未到 content tabs | 后台向匹配 ChatGPT 的标签页发送最小元数据通知 |
| 停止缓存后已排队写入仍执行 | 写入世代屏障与队列清理；停用回归 |
| 初始未知快照被后识别账号重新归属 | 请求起点身份上下文、未知内存区、确认请求再绑定 |
| A→B→A 同一事件循环被同 ID 判断跳过 | 路由 epoch 独立于会话 ID；取消回归 |
| 新用户 session 与较新工作区证据冲突 | 保持 unknown，等待更晚明确 selector |
| 逐个新增节点回溯祖先造成平方级增长 | 仅潜在闭环回溯；160→10k 增长基准与孤儿/反序测试 |
| 默认测试发现器扫描研究用竞品测试 | 明确限定本项目测试目录，不混合上游统计 |
| 浏览器测试误将零尺寸 Shadow DOM 宿主当可见元素 | 使用 attached 宿主与实际可见面板断言；完整流程重跑 |

这些是已修复的开发阶段失败，不在最终通过结果中隐藏成未运行。最终 CCN 已执行用例没有未解决失败；真实平台未完成项目仍按下节保留。

## 8. 仍待真实环境验收

1. Windows Edge 加载、图标、工具栏、Service Worker、原生侧栏及扩展权限。
2. 已登录 ChatGPT 的真实完整数据、私有原生导航上下文、各种灰度 DOM。
3. 实际编辑/重新生成/原生版本切换和 Branch in new chat 的不同版本表现。
4. Tampermonkey 当前版本的沙箱、unsafeWindow、脚本执行权限与隐私窗口。
5. 真实附件的身份权限、过期地址、下载策略；Windows Word 字体回退与打印对话框。

## 9. 复现

在完整源代码目录运行：

```bash
npm ci
npm run typecheck
npm test
npm run build
npm run verify:dist
npx playwright install chromium
npm run test:e2e
npm run bench
node scripts/generate-samples.mjs
node tests/e2e/export-browser.mjs
```

可设置 CCN_CHROMIUM 指向已安装 Chromium/Chrome；如果要求解压扩展也必须通过才成功退出，设置 CCN_REQUIRE_EXTENSION=1。真实 Edge 的人工验收单见 COMPATIBILITY.md。
