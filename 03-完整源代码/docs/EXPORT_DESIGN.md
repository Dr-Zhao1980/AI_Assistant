# v1.0.6 更新说明

当前版本请优先阅读 `FINAL_RELEASE_106.md`、`TEST_REPORT.md` 和 `COMPATIBILITY.md`；以下为保留的历史实现说明。

---

# 多格式导出设计与真实能力

核对版本：CCN 1.0.1。核对日期：2026-12-03。

## 1. 数据入口与范围

所有导出器接收 `Conversation`，不查询 ChatGPT 页面 DOM。目录当前挂载多少消息，不影响从已获取数据模型导出的范围；模型标记为 `partial` 时，导出正文和清单同步写明“部分已获取”。这不意味着能恢复尚未获取或已删除的消息。

`selectNodes()` 支持当前分支、全部已获取分支、指定节点子树、选中消息、收藏消息，并叠加角色和起止时间条件。UI 中的日期按浏览器本地时区解析为当日零点至截止日期 23:59:59。节点始终用稳定 ID 去重，结构节点和隐藏消息不进入阅读正文。对遍历使用显式栈及 visited 集合，损坏文件里的环不会造成导出死循环。

全部分支以深度优先顺序组织，共同祖先只出现一次。分叉后续消息带父节点引用；HTML 的分支选择器通过父节点链筛选一条路径。JSON 用节点字典和父子 ID 保存关系，不反复复制共享前缀。JSON 中隐藏的结构祖先会被跳过，连回最近的可见祖先。

## 2. 公共接口

入口为 `packages/export/index.ts`。

| 接口 | 行为 |
| --- | --- |
| `exportConversation(c, format, options)` | 生成 Blob、文件名、MIME 和警告列表；不隐式下载 |
| `downloadExport(result)` | 用户操作触发后创建下载链接，定时释放 Blob URL |
| `exportBatch(conversations, options)` | 每个会话独立文件夹，输出 Markdown、HTML、JSON 与批量清单 |
| `buildPrintHTML(c, options)` | 生成供浏览器打印的独立 HTML |
| `openPrintView(c, options)` | 立即预留新窗口，再异步生成文档；用户在打印对话框保存 PDF |
| `collectResources(c, selection, options)` | 明确勾选后尝试下载可读取的附件，返回资源与失败清单 |

`ExportOptions.signal` 支持取消；`onProgress(completed, total, stage)` 返回当前阶段真实处理条数。ZIP 会经历“生成格式文件”和“打包文件”多个阶段，各阶段计数独立。UI 显示阶段名称，不能把计数转换成一个虚构的全局完成百分比。

## 3. 各格式实现

### Markdown 与 TXT

Markdown 保留原始标题、列表、表格、代码语言与 LaTeX，并增加消息角色、时间、可定位锚点及父节点引用。未完成消息末尾未闭合的代码围栏会补齐，并加说明，避免下一条消息被吞进代码块。关闭代码块选项时采用有状态的围栏扫描，未闭合代码块也会省略。

TXT 用 Marked 的语法树转换为段落、制表符表格、列表与明确的代码区间，输出 UTF-8。代码、LaTeX 和中文保留，不依赖屏幕截图或页面选中文本。

### Word

通过 `docx` 生成真实 Office Open XML ZIP 包，包含 `word/document.xml`、样式、编号、页眉、页脚和关系文件，扩展名不是伪装的 HTML。

- 消息标题和 Markdown 标题映射为原生 Heading 样式。
- 生成可更新的原生 TOC 域；Word 首次打开时可能需要“更新域”才能计算页码。
- 表格是可编辑原生表格，首行设置重复表头；较长正文可分页。
- 列表使用原生编号层级。代码按行生成段落，保持缩进，允许跨页，不把整段长代码锁在一页。
- 正文与代码的中文字体分别声明 Noto Sans CJK SC、Noto Sans Mono CJK SC；它们是系统字体引用，未把字体二进制嵌入扩展。未安装时 Word 会按系统字体回退。最终样例已在具备 Noto CJK 的 LibreOffice 环境检查全部页面。
- 页眉包含标题，页脚包含原生页码域。
- **当前公式使用明确标记的可编辑 LaTeX 源码，不声称全部转换为 Word 原生 OMML 公式。** HTML/PDF 提供排版后的数学公式。
- XML 禁止的 C0 控制字符会移除，防止单个控制符破坏整个 Word 文件。

### HTML 与 PDF

HTML 自包含 CSS、20 个未修改的 KaTeX WOFF2 数学字体和固定的离线交互代码，不依赖 CDN。用户消息中的原始 HTML、SVG 或脚本标签按文本转义；链接仅允许没有凭据和敏感签名查询参数的 HTTP/HTTPS 地址，图片只自动嵌入符合限制的光栅 data URL。普通远程图片显示引用与“未嵌入”状态，不会在打开离线文档时偷偷加载第三方图片。

HTML 具有消息目录、全文搜索、分支选择、显示全部、打印按钮。网页脚本是固定源码，不将消息正文插入可执行脚本。导出页设 CSP，禁用网络默认资源、表单与 base URL 修改；字体仅允许 data URL。打印样式隐藏导航和按钮、重复表头、自动换行代码并保留可选择文字。

**PDF 是浏览器打印兼容方案。** 点击 PDF 会打开专用排版文档，用户再选择“打印 / 保存为 PDF”。需要打印对话框，不描述为无交互 PDF 自动下载。弹窗被阻止时给出允许弹窗或先导出 HTML 的明确提示。开发测试通过 Chromium 的打印引擎实际生成 PDF 样例；该自动化样例生成能力不等于普通扩展能绕过浏览器打印确认。

KaTeX 设置 `trust: false`、宏展开上限和尺寸上限。不能解析的公式会保留错误/源码表示；Mermaid 消息代码保留可编辑 Mermaid 源码，不在导出文档执行任意图表脚本。

### JSON、Mermaid、树目录与 SVG

JSON 包装格式为：

```json
{
  "format": "ccn-conversation",
  "version": 1,
  "exportedAt": "ISO timestamp",
  "selection": { "scope": "all" },
  "conversation": { "id": "...", "scope": "import", "nodes": {} },
  "manifest": { "format": "ccn-export-manifest", "version": 1 }
}
```

导出账号存储命名空间替换为 `import`；导入时由目标资料区重新赋值。备注、收藏、标签及 `annotationsUpdatedAt` 保留，跨标签页合并时不会丢失其修改时间。只序列化允许字段，不序列化任意页面对象、Cookie、会话 Token、请求 Header。

Mermaid 用生成的 `n0`、`n1` 等标识符，并清理节点标签中的语法分隔字符。SVG 直接生成 XML，所有文本转义，以分支轨道与父子连线展示，保留完整选择。对于几千节点的 SVG，画布会很大，导出器明确提示适合用矢量工具缩放查看。

### ZIP 与批量

ZIP 包含 Markdown、TXT、HTML、真实 DOCX、SVG、Mermaid、树目录、标准名 `conversation.json`、`manifest.json` 及使用说明。ZIP 不自动制作 PDF，打开其中 HTML 后打印即可。批量导出每个会话拥有独立目录和 `conversation.json`。

采用 fflate 的 `Zip` + `ZipPassThrough` 流式容器，64 KiB 数据块写入，合作式让出主线程。避免动态 Blob Worker 在 MV3 CSP 下失效。文件名经 Windows 禁用字符与目录路径清理；ZIP 入口禁止 `../` 和绝对路径。Store 模式不额外压缩正文，换取稳定的流式写入与可取消行为，体积可能大于 Deflate 压缩。

## 4. 图片、附件与缺失报告

默认保留附件名称和可安全归档的链接；仅有链接绝不标记为已经离线保存。失效、未获取、被安全规则拒绝的资源会在正文及清单中明确显示。

ZIP 的“尝试下载附件”必须由用户明确勾选。下载器只允许 HTTPS 的 ChatGPT 与 OAI 资源域名，不跟随重定向，不转发 Cookie 或 Authorization，采用 `credentials: omit` 与 `no-referrer`。默认每文件 10 MiB、总计 30 MiB、每次 10 秒，均有上限。受登录、CORS 或签名有效期限制的文件可能失败；清单只记录文件名、状态与原因，不记录签名 URL。下载器不会取得额外服务器权限，也不会自动绕过这些限制。

已存在的安全光栅 data URL 可嵌入 HTML；ZIP 另存资源文件并去重。Base64 结构不合法时拒绝嵌入；Word 从 PNG/JPEG/GIF 头部读取尺寸，按原比例缩放，无法验证尺寸时给出占位说明。Word 不直接嵌入兼容性不确定的 WebP。当前不会把不可访问的沙箱指针伪造成附件。

## 5. 性能、取消与边界

每 32 条消息让出一次任务执行；资源与 ZIP 按块让出。取消会在处理边界抛出 AbortError，已取消任务不会最终触发下载。`docx` 的 Office 打包是第三方库的一次异步调用，无法中断其内部同步阶段；取消信号会在返回后再次检查。单条极长消息的 Markdown 解析和 JSON.stringify 仍有同步成本，不能承诺无限规模无阻塞。

实际测试环境为 Node 24.22.3 / Linux x64，短中文消息交替带代码，单次测量，不代表所有设备或包含大量图片的真实会话。

| 消息数 | Markdown | HTML | JSON | DOCX（不生成目录） |
| --- | ---: | ---: | ---: | ---: |
| 100 | 14.12 ms | 55.01 ms | 5.32 ms | 85.23 ms |
| 500 | 28.15 ms | 65.36 ms | 8.45 ms | 未单独测量 |
| 1,000 | 51.76 ms | 78.51 ms | 13.12 ms | 209.46 ms |
| 5,000 | 293.78 ms | 451.71 ms | 87.39 ms | 未单独测量 |
| 10,000 | 610.26 ms | 834.54 ms | 190.03 ms | 1,808.97 ms |

原始记录在 `evidence/export-benchmark.json`。样本生成脚本 `tests/performance/export-benchmark.ts` 可复测；当前数字只覆盖生成 Blob，不包括用户磁盘写入、Word 打开、浏览器打印超长文档的耗时。

## 6. 已验证与待验证

已执行 20 项导出单元测试；独立浏览器测试用 Chromium 158.0.8127.0 检查 8 条消息的离线搜索、旧分支筛选、9 个 KaTeX 表达式与零页面脚本错误。实际生成全部格式样例。Word 经 LibreOffice 渲染并检查 4 页；PDF 经 Chromium 打印生成、Poppler 逐页检查 3 页，文本抽取验证中文、公式标识、表格与代码可读取。

待真实环境验证：不同 Windows Word 版本的字体回退、真实 Edge 打印对话框、受账户权限保护的全部附件类型、极大多媒体文档的浏览器打印上限。不能把离线样例通过等同于这些环境全部通过。
