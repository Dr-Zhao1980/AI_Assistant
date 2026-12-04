# v1.1.0 全局扫描与导航保护

## 实际行为

完整面板中的 **加载全部对话** 打开浏览器顶层模态框；点击 **开始全局扫描** 才请求历史列表。面板和模态框同时显示发现数、完成数、节点数、进度条及取消按钮。扫描包含当前账号、当前工作区接口可访问的普通历史、归档历史、项目列表和项目内会话。

扫描按列表游标或 offset 分页、按会话 ID 去重，再逐个取得完整 `mapping`。服务器如果返回分段 mapping，按不透明 cursor 继续取得节点并合并；不同 UUID 不合并为同一个消息。隐藏节点保留拓扑位置，显示和导出如何归组由核心视图投影处理。不是每条消息都计作一个分支。

扫描不会打开其他会话、切换 ChatGPT 路由、点击分支箭头、调用原生跳转或移动网页。所有结构化请求仅为当前站点的 GET。请求失败时不会模拟用户滚动；界面明确提示当前结果可能部分完成，保留原有完整树，只允许既有 DOM 采集器补充已挂载消息。

取消会终止未完成请求、限流等待和下一会话获取；已经完成的本地写入保留。账号、工作区、网页路由变化也会取消。当前正在查看的会话若收到另一 `current_node`，扫描集成只补充树与内容，保留网页已确认的活动路径和阅读位置。

## 模块边界

新增模块为 `packages/scan/{types,engine,page,client,index,resources}.ts`。`installResourcePageBridge()`、`installScanPageBridge()` 依次安装在 v1.0.6 的 `installPageObserver()` 之前，保存原始 fetch。扫描请求通过该原始函数进行，因此不会被旧观察器当作当前会话响应重放，也不会触发其历史预加载或替换当前原生索引。

旧 `packages/navigation/index.ts` 和全部 `packages/adapters/*.ts` 文件未修改。新 MAIN 模块仅观察正常网页请求中非机密的 `chatgpt-account-id` 选择器；页面本身的 fetch Promise 和 Response 原样返回。临时会话访问令牌只存在于 MAIN 扫描函数内，绝不进入 postMessage、诊断日志或 IndexedDB；无需用户提供 API Key。

扫描独立使用 `CCN_SCAN_V110` 协议。客户端使用随机关联 nonce、协议版本、request ID、完整账号哈希/工作区哈希和 route epoch 校验事件。关联 nonce 不是认证秘密，页面可以观察它。此协议没有任意 URL、脚本、写服务器数据或跨域代理能力。

每条完整会话送达客户端后，MAIN 等待异步存储回调的 ACK 才拉取下一条。内存同时保留一个会话树及轻量的会话 ID 集合，不将所有历史正文积累成一个大数组。客户端和 MAIN 都会丢弃取消后或上下文变化后的迟到结果。

## 分页、失败与完成判定

支持的固定同源接口路径：

| 用途 | 路径 |
| --- | --- |
| 确认当前登录用户 | `/api/auth/session` |
| 普通及归档列表 | `/backend-api/conversations` |
| 项目列表 | `/backend-api/gizmos/snorlax/sidebar` |
| 项目会话列表 | `/backend-api/gizmos/{id}/conversations` |
| 完整消息树 | `/backend-api/conversation/{id}` |

未提供游标的主列表采用 offset；满页且没有 total 时继续读下一页确认结束。项目列表及项目会话使用不透明游标。重复游标、重复页、无进展、缺失父子引用、mapping ID 不符、分页父节点冲突或服务器明确表示仍有数据但无后续 cursor，都不能被报告为成功全量扫描。

单条会话 404、格式不符等会记录分类失败并继续其他会话。401/403 和账号身份变化停止后续读取。429/503 最多重试三次，优先采用 `Retry-After`，等待始终可取消。只有所有请求范围和会话完成且没有警告，整体状态才为 `complete`；部分不可用、服务端提示缺失或触及界限则为 `partial`/`unavailable`。

为避免异常服务端响应占满浏览器，单响应限制为 32 MiB，单会话累计文本传输约束为 64 MiB / 100,000 节点，单列表最多 2,000 页、单树最多 1,000 页、单轮全局扫描最多 100,000 会话。达到界限会显示部分结果，不能冒称全部完成。

这些路径是 ChatGPT 网页使用的非公开接口，未来网站调整可能使某些列表不可用。它们没有可承诺永久兼容的官方 API 稳定性保证。本次服务器响应由自动化测试夹具模拟；没有使用真实登录账号进行批量历史读取。

## 导航代码审计

基线压缩包：`ChatGPT-Conversation-Navigator-v1.0.6.zip`。

SHA-256：`7f6aada5d3e118325d6d8dc4ada4fd8eb825c95fdec956638b495dfc99f6d834`。

运行 `node scripts/audit-navigation-110.mjs`，会与从该原包记录的 `scripts/navigation-baseline-106.json` 比较，并输出 `evidence/v110/navigation-audit.json`。9 项强制检查包含：

- 导航引擎整文件：直接跳转、身份确认、顶部安全区瞬时对齐和薄荷青绿闪烁。
- 原生适配器整文件：UUID → 原生 key、`scrollToKey`、旧 message-ID ref、原生历史预加载、零试探性滚动。
- DOM 身份适配器、DOM 采集器、旧 bridge 和 page observer 整文件。
- runtime 的原生引擎构造行、navigate/resume/boundary/cancel 动作整块、原生分支切换整方法。

任何受保护字节变化都会使审计进程以非零状态退出。源码字节匹配之外，还执行了真实 Chromium 的导航行为回归。

另一个独立审计 `node scripts/audit-dialog-110.mjs` 对 `final-presentation.ts` 中原生 `showModal()` 弹窗及关闭/焦点恢复两个方法进行逐字节比较。结果写入 `evidence/v110/dialog-audit.json`，不改变上述九项导航审计的范围。

## 验证与样例

| 验证层 | 测试内容 | 证据 |
| --- | --- | --- |
| 单元/协议 | 分页、分支 mapping、重复 cursor、取消、账号、ACK 背压、限流、UTF-8/体积界限、token 不跨 bridge | `evidence/scan110/vitest.json` |
| Chromium + IndexedDB + UI | 点按钮实际扫描 5 个合成会话、普通/归档/项目去重、保存批注、保持当前路径、重扫、取消、接口失败、零位置写入 | `evidence/scan110/browser/results.json` |
| 实际备份样例 | 由浏览器扫描后真实 IndexedDB 导出，包含 5 个会话、隐藏历史分支与书签/备注 | `evidence/scan110/browser/global-scan-backup.json` |
| 原生导航新版本 | 14 项正常源码构建回归，含万条消息跨度定位、UUID、旧 ref、重复身份拒绝、闪烁颜色、预加载 | `evidence/nav110/v110/results.json` |
| 原生导航旧版本对照 | 同样 14 项用不可变 v1.0.6 源码重新构建运行 | `evidence/nav110/baseline-v106/results.json` |

UI 测试不是用假 Storage 类绕过持久化：它使用真实 Chromium IndexedDB 和生产 `NavigatorRuntime`、扫描 bridge、`ConversationStore`、顶层模态框及实际按钮事件。仅 ChatGPT HTTP 内容是合成夹具，不含用户私有聊天。

## 图片与文件资源的独立解析

`packages/scan/resources.ts` 提供 `ResourceClient` 和 `installResourcePageBridge()`。它同样在旧 page observer 之前安装，并使用独立的 `CCN_RESOURCE_V110` 通道。只有导出资源选项启用后，调用方才传入当前 scope、用户/工作区哈希、route epoch 和 conversation ID，解析 `file-…`、`file_…`、`file-service://…`、`sediment://…` 形式的文件标识。

MAIN 用当前会话读取固定 `/backend-api/files/download/{fileId}?post_id=&inline=false` 元信息接口，再读取其中受限的 OpenAI HTTPS 下载地址。签名 URL 和登录令牌始终留在 MAIN 内存；回传仅包含二进制字节和 MIME。CDN 请求不含 Authorization、Cookie、账号选择器或 Referer，拒绝重定向和任意外部主机。支持常见图片、PDF、文本/表格、JSON 和 DOCX；不保存可执行 HTML/JavaScript/SVG。无 MIME 的二进制响应仅在魔数可确认为常见栅格图或 PDF 时接收。单文件最大 30 MiB、最多四个并行请求、账号/路由变化或显式取消立即终止。

资源专门验证保存在 `evidence/scan110/resources-browser/results.json`，样例是 `resolved-file.png`。实际 Chromium 正常安全配置下验证了：合法跨域响应可取得图片字节、CDN 请求不携带凭据、不匹配的 CORS Origin 会失败、元信息 403 不越权重试、桥接事件不含令牌或签名 URL。测试没有使用 `--disable-web-security`。Playwright 对省略的 CORS 头会自动补入允许值，因此拒绝用例明确返回不匹配的 `Access-Control-Allow-Origin`，验证真实浏览器拦截。

遇到已过期、无权访问、CORS 拒绝、不支持的资源标识或类型时，解析返回 unavailable，由导出清单保留明确缺失记录，不把占位符声称为已保存原文件。此行为不改变导航或已有缓存。

旧包包含的 `tests/unit/navigation.test.ts` 有两处过时夹具/断言：无角色的配对 ID 容器被误设成用户语义单元；无历史源的旧 message-ID ref 被误当成必须拒绝的 keyed 列表。这两处在未修改的 v1.0.6 上也失败（21 项中 19 项通过），详见 `baseline-106-navigation-unit.json`。本版只改测试语义并新增真正的 keyed 缺目标拒绝测试，生产导航代码保持原字节，修正后 22 项通过。

统一回归还发现旧 bridge/UI 测试的六处夹具不匹配，在不可变 v1.0.6 的两个原始测试文件上也完整复现（23 项中 17 项通过，见 `evidence/scan110/baseline-106-bridge-csp-unit.json`）。其中 resync 早已先确认同源 session 再读取固定会话接口，旧断言漏掉此请求；四个 runtime 夹具缺少原有 `DomCollector.scan()`；CSP 测试使用的旧 ARIA 选择器未匹配原生 dialog。bridge 测试只补齐请求和 DOM 夹具，并加强精确 URL、当前账号请求头、令牌不出桥、切换路由立即取消与禁止异会话请求的断言，修正后 23/23 通过（`evidence/scan110/bridge-unit-fixed-fixtures.json`）。这些修正不涉及任何生产导航或 page observer 代码。

运行命令：

```sh
npm run typecheck
npx playwright install chromium
npx vitest run --config tests/scan110/vitest.config.ts
node tests/e2e/scan-ui-110.mjs
node tests/e2e/resources-110.mjs
node tests/e2e/navigation-110.mjs
node scripts/audit-navigation-110.mjs
node scripts/audit-dialog-110.mjs
```

浏览器测试优先使用 `CCN_CHROMIUM_PATH=/absolute/path/to/chromium`（兼容旧 `CCN_CHROMIUM`），其次使用 `npx playwright install chromium` 安装的浏览器。`tests/e2e/browser-runtime.mjs` 不依赖开发机目录；只有正常浏览器缺失时才尝试可选的 `@sparticuz/chromium` 或容器 `/tmp/chromium`。测试始终保留跨域安全检查。14 项原生回归也可对旧源码运行：`node tests/e2e/navigation-110.mjs /path/to/v1.0.6/source baseline-v106`。

## 参考

`pionxzh/chatgpt-exporter` 的公开接口层提供了历史/项目分页和 mapping 结构的核对依据：[src/api.ts](https://github.com/pionxzh/chatgpt-exporter/blob/master/src/api.ts)。本版扫描模块为独立实现；未复制其 cookie/令牌存储方式，不沿用自动滚动的提取策略。
