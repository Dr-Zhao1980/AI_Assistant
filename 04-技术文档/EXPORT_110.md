# v1.1.0 导出实现与验证

此模块直接升级 v1.0.6 的 `packages/export`，不调用或修改原生定位引擎，也不修改缓存中的消息 UUID、父子关系或正文。所有格式先使用同一范围选择器取得当前分支、全部分支、子树、勾选消息或收藏消息的快照。

## 已实现的格式

| 格式 | 实际实现 |
|---|---|
| Markdown、TXT、HTML、JSON、DOCX、ZIP、SVG、Mermaid、Tree.md | 保留原有入口，修复公式和离线 HTML 分支投影 |
| PDF | 生成包含 KaTeX 样式、WOFF2 数学字体和实际排版公式的离线打印文档；打印按钮等待字体和图片完成，再由浏览器保存 PDF |
| PNG | 将选定消息的独立排版文档绘制为 2 倍分辨率长图；按小 Canvas 分块读取像素、流式编码为单个 PNG，不受单一 Canvas 高度上限截断 |
| TeX | UTF-8 XeLaTeX 源码，使用 ctexart、amsmath、amssymb、mathtools、listings、longtable、hyperref；正文转义、数学保留、代码采用 listings |
| CSV | UTF-8 BOM、RFC 4180 引号规则、按消息导出序号/分支 ID/角色/时间/思考过程/正文；可能触发电子表格公式的文本加前置单引号 |
| XLSX | 真正的 OOXML 工作簿，中文字体、冻结表头、自动筛选、文本单元格；长正文分为连续行并附分段序号，避免 Excel 单元格容量限制导致截断 |
| EPUB | EPUB 3，mimetype 首文件且不压缩；每条消息一个 XHTML 章节、目录导航及 NCX 兼容目录；KaTeX 字体和实际已获取图片作为本地资源 |
| Obsidian / Notion Markdown | 可选 YAML Frontmatter、公开思考摘要折叠块；默认 ZIP，Markdown 与实际取得的图片存放在 images/，其他资源放 attachments/；可关闭资源打包只输出 .md |

## 公式和中文修复

### 共享 Markdown 解析

四种数学分隔符 `$...$`、`\(...\)`、`$$...$$`、`\[...\]` 在 Markdown 转义及强调解析之前识别。新增对真实长文发现的问题的修复：Marked 的 Setext 标题规则会把独立 `=` 行以前的多行矩阵当成标题，绕过数学块扩展；现在仅在候选标题包含数学块开头时阻止该规则。矩阵的 `\\[2pt]` 行间距不会被错误识别成新的 `\[` 数学块，行内代码中的美元符号仍作为代码保留。

数学渲染使用固定版本 KaTeX，禁用信任型扩展，限制宏展开次数。合法公式生成 HTML 和 MathML。原文本无效或超出 KaTeX 支持范围时保留明确的可见提示与原式，避免静默空白；不会声称任意非法 TeX 均能自动修复。

### PDF 和 PNG

离线文档内嵌 KaTeX CSS 和 WOFF2 字体。PNG 使用与 HTML 相同的公式、代码高亮、表格与中文字体栈。打印和 PNG 中展开公开思考摘要，避免折叠内容在静态文件中丢失。PNG 只操作插件自己创建的离屏排版节点，不滚动 ChatGPT 页面。

超出 5 亿像素或 200 万像素高度的 PNG 会明确要求缩小选择范围，取消导出，不生成截断的“成功”图片。资源下载失败也不会伪装成已保存的资源。

### Word

先从 KaTeX 生成结构化 MathML，再转换为 Word 原生 `m:oMath`：分数、根式、上下标、积分和求和上下限、矩阵、括号、重音及方框等均使用结构化 OMML。无法精确映射的 MathML 结构使用 3 倍分辨率透明 PNG，图片替代文字保留公式源码。

浏览器按平台与实际字体度量选择可用字体：Windows 正文优先 Microsoft YaHei、macOS 优先 PingFang SC、Linux 优先 Noto Sans CJK SC；代码优先 Consolas，并回退 DejaVu Sans Mono / Liberation Mono。数学使用 Cambria Math，公式中的中文采用同一可用 CJK 字体。同时设置 `w:hint=eastAsia` 与 `w:lang` 的 `zh-CN`，避免读取器误选拉丁字体。序列化前过滤 XML 1.0 非法控制字符、孤立代理项和 Unicode 非字符，同时保留中文及合法补充平面字符。XML 转义由 OOXML 序列化器和显式 XML 转义函数完成。

## 分支和资源

离线 HTML 的分支选择器使用 `projectVisibleGraph()`，跳过结构节点找到最近的可见父节点，按真正的叶节点生成分支；不再把每条可见消息误列为一个分支。共享祖先只导出一次。表格中的分支 ID 也来自同一投影。

公开思考摘要只来自模型中明确存在的 `reasoning` 字段；不推测或制造缺失内容。图片/Canvas 内容只有在实际取得字节后才列入资源目录。已加载资源可从精确匹配所选消息 UUID 的 img / canvas 节点只读保存；不同消息及混合未选消息的容器被排除。结构化文件可通过独立 MAIN resolver 获取实际字节，令牌和签名 URL 不进入导出清单。仅有文件名、内部资源指针或过期链接而未取得字节时，保留缺失状态。Notion 的 Markdown 导入器可能将 HTML `<details>` 展平，这属于目标应用的导入行为；Obsidian 使用其可折叠 Callout 语法。

## CSP 与 Trusted Types

新增导出代码不使用 `innerHTML`、`DOMParser(..., 'text/html')`、动态脚本或新 Trusted Types policy。`dom.ts` 将受控导出标记通过 `createElementNS`、`setAttribute`、`createTextNode` 建成 DOM；跳过脚本、事件处理属性与不安全链接。严格 `require-trusted-types-for 'script'; trusted-types 'none'` 页面实际验证 PNG、复杂公式图片 Word 和 EPUB 导出成功。

## 已执行验证

- 20 个原有导出测试 + 17 个 v1.1.0 测试：37 / 37 通过。Word 原有“保留 LaTeX 文本”的断言更新为检查真实 OMML 分数结构。
- Chromium 158.0.8127.0 中生成 16 种文件，全部取得实际字节；另生成真实 PDF 和复杂公式透明图片 DOCX。
- 常规 PNG：1920 像素宽，包含中文、矩阵、积分、表格、代码高亮；人工查看图像确认。
- 长图 PNG：1920 × 13036，跨多个 Canvas 分块；人工查看末尾确认“完整长图终点”及随后内容存在。
- PDF：通过 Chromium 实际打印为 2 页 PDF，页面中公式实际排版，无 `.math-fallback`；人工查看第一页的中文、矩阵、分数、积分。
- DOCX：解包并检查原生 OMML、中文字体、XML 合法性；复杂公式的透明 PNG 实际存在于 `word/media/`。LibreOffice 实渲发现并修复缺失 CJK 字体回退与 macron 重音问题：可用 CJK 字体选择，以及 `m:bar` 上横线结构。最终 LibreOffice 实际渲染为 2 页，逐页确认中文正文全部可读、上横线、矩阵和积分正确；透明公式图片兼容样例另行实渲为 1 页。证据在 `evidence/v110/word-render-final110` 与 `word-fallback-render`；未在 Windows Microsoft Word 界面中验证打开。
- 图片 / Canvas：严格 Trusted Types 实际浏览器下，只捕获选中消息中的 1 个 Canvas 与 1 张已加载图片；排除其他消息及混合消息容器。真实 ZIP 包含 2 张 PNG 和对应 Markdown 链接，缓存对象不变、页面 scrollY 不变。
- XLSX：检查实际 OOXML 工作簿；超过单元格长度的中文与 emoji 正文分段后逐字拼接恢复。
- EPUB：检查第一个 ZIP 条目、压缩方法、全部 XHTML/OPF/NCX XML、目录引用和字体资源。未运行第三方 epubcheck 或真实阅读器。
- 真实上传长 Markdown 的内部匿名压力检查：930495 字节，2159 个块级与 2412 个行内公式，按公式内容及显示模式去重后 2888 个；2875 个转换为 OMML，8 个进入透明图片兼容路径，5 个原式语法或 KaTeX 支持问题。只交付计数，不包含用户全文或消息 ID。
- 已尝试 XeLaTeX 命令，但执行环境缺少 `xelatex.fmt` 格式文件，无法完成编译。因此 TeX 当前验证为源码结构与转义测试，不将其记为已编译成功。

Python 浏览器脚本支持 `CCN_BROWSER_EXECUTABLE` 指定 Chromium / Edge 的真实可执行路径。

证据：`evidence/export110/browser-results.json`、`real-input-counts.json`、实际样例、PDF、PNG 和 `tests/export110/`。浏览器测试使用合成会话，不等同于在用户已登录的 ChatGPT 页面或 Edge 中完成端到端验证。

## 参考来源与许可

功能与交互参考用户指定的 [pionxzh/chatgpt-exporter](https://github.com/pionxzh/chatgpt-exporter) 和 [rashidazarang/chatgpt-chat-exporter](https://github.com/rashidazarang/chatgpt-chat-exporter)。本次新增转换与打包代码在当前项目内实现，无新增运行时依赖、无远程脚本。KaTeX、数学字体、docx、marked、fflate 继续使用项目已有许可证与固定版本。

## 重新生成样例

在完整源码目录执行：

```bash
npm ci
python3 -m pip install playwright
python3 -m playwright install chromium
npm run samples
```

可设置 `CCN_PYTHON` 选择 Python，设置 `CCN_BROWSER_EXECUTABLE` 或 `CCN_CHROMIUM_PATH` 选择浏览器。`npm run samples` 会编译合成导出入口并运行两个 Python 浏览器脚本，不使用真实账号或私人对话。DOCX 实渲额外需要 LibreOffice；TeX 编译需要包含 ctex 的 TeX Live；这些不是扩展运行时依赖。
