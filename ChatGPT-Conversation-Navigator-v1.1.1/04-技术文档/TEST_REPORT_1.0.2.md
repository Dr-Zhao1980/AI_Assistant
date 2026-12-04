# CCN 1.0.2 实际测试报告（2026-12-03）

本次专门修复用户反馈的“扩展已注入、对话目录始终为空”。以下测试来自本次实际执行，不复用旧版本通过数量。

| 验证 | 结果 |
|---|---|
| Chromium 144.0.7559.96 内存 DOM 中的实际成品核心模块 | 6/6 通过，页面异常 0 |
| 实际成品运行时及面板，使用测试专用内存 Store 与不工作的桥接桩 | 2/2 通过，页面异常 0 |
| 分发物编码、JS 语法、MV3 结构、权限、图标、许可证 | 通过（scripts/verify-dist.mjs） |
| 登录后的 ChatGPT、Windows Edge、真实完整会话接口、Tampermonkey 管理器 | 未验收 |
| 独立扩展/用户脚本通过 URL 进行的整站仿真 | 受阻：本环境浏览器策略拒绝 chatgpt.com 和 localhost URL 导航；不是已通过项 |
| 全量 npm 构建、类型检查与原 151 项测试重跑 | 受阻：依赖仓库 DNS 不可用；本次用本地 TypeScript transpileModule 对修改模块进行离线构建并验证产物。未把语法转译称为类型检查。 |

六组核心测试：新版嵌套搜索单元与重复文本跳转、反向滚动容器、旧版消息结构、卸载窗口保留及单条增量、20 条 DOM 局部数据升级为 100 条结构化消息、1,000 条已挂载消息与尾部定位。另两组面板测试实际运行 `NavigatorRuntime`/`NavigatorUI`，用内存 Store 及失败的桥接桩，验证自动出现目录、点击目录和搜索结果实际跳转、筛选 AI 回复，以及页面只有 AI 回复时仍有可操作目录。浏览器页面内存测试没有修改浏览器策略，也没有向真实站点发送请求。

证据：源码 `evidence/compat-102/dom-results.json`、`ui-results.json`、`ui-False.png`、`ui-True.png`；`results.json` 为受阻的 URL 测试原始记录（包括测试环境非安全上下文的 crypto 异常，不代表真实 HTTPS 站点回归结果）。`evidence/distribution-validation.json` 为本次分发验证。运行方法：构建 dist 后运行 `python tests/e2e/compat-102-dom.py` 和 `python tests/e2e/compat-102-ui.py`，需本机 Chromium 与 Python Playwright；原 URL 测试在 `compat-102.py`，其中 localhost 权限只添加到临时测试副本，发布包未扩大站点权限。

1.0.1 原有测试、性能与导出样例记录只作历史参考，见 `TEST_REPORT_1.0.1.md` 及原 evidence 目录。没有重新验证全部导出及万级虚拟化整站流程。完整会话获取、真实页面原生导航及服务端分支切换仍受 ChatGPT 版本及权限影响。
