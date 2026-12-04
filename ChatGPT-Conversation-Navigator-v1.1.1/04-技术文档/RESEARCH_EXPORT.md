# 导出项目源码调研

核对日期：2026-12-03。下列版本是实际抓取的默认分支 `manifest.json` 或 `package.json` 所声明版本；不把搜索摘要或仓库热度当作兼容性证据。源码、元数据、近期提交、Issues/PR 列表已通过上游 GitHub/Raw GitHub 读取。只审阅与导出相关的选定模块与测试，没有执行这些上游项目的完整测试套件。

## 1. 项目清单

| 项目 | 核对版本与提交 | 维护状态证据 | 许可 | 审阅重点 |
| --- | --- | --- | --- | --- |
| [thekester/chatgpt-export](https://github.com/thekester/chatgpt-export) | manifest 0.6.59；`13568bf75688de74a5af563b20d5ccd28f4ad532` | API 显示最后推送 2026-10-24；最新提交修复 JSX 导出；本次 Issues/PR 查询返回空列表 | MIT，实际 LICENSE | `src/render.js`、`src/zip.js`、Manifest |
| [rashidazarang/chatgpt-chat-exporter](https://github.com/rashidazarang/chatgpt-chat-exporter) | package 1.2.5；`5d55fbc92eb3342f9f806d77ab9f1cdf07befdb2` | 最后推送 2026-11-24；仍有近期依赖 PR；2026-12-02 的 #57 报告长会话代码块遗漏 | MIT，实际 LICENSE | `src/extraction-engine.js` 的结构化记录与安全处理部分；`test/stored-record.test.js`、`test/hardening.test.js` |
| [dulhara79/chatgpt-thread-exporter](https://github.com/dulhara79/chatgpt-thread-exporter) | manifest 0.6.5；`70555c69f8127fe63bbf019009d088684b4aa99d` | 最后推送 2026-09-14；#23 修复导出保真架构，API 显示 2026-09-08 合并 | MIT，实际 LICENSE | `src/ir/parse.js`、`src/ir/docx.js`、`src/ir/pdf.js`、`tests/renderers.test.js` |
| [lrq3000/chatgpt-thread-exporter](https://github.com/lrq3000/chatgpt-thread-exporter) | package 0.1.8；`07ae8afd10cabe682d0104ed6b5bc82e10d68142` | 最后推送 2026-10-08；近期提交包括原生 Save As 与长对话分支修复；本次 Issues/PR 查询返回空列表 | MIT，实际 LICENSE | `src/chatgpt_parser.ts`、`src/markdown_formatter.ts`、`src/chatgpt_parser.test.ts` |

上述“推送日期”是仓库 API 的 `pushed_at`，不等同于版本发布日期。测试目录中存在回归用例不意味着它们已经在 CCN 环境执行。

## 2. 实际代码观察与取舍

### ChatGPT Export

[render.js](https://github.com/thekester/chatgpt-export/blob/13568bf75688de74a5af563b20d5ccd28f4ad532/src/render.js) 以 `current_node` 反向遍历 `mapping.parent` 构造路径，区分可见消息、工具调用与隐藏消息，对富组件、引用和媒体做转换。其 Marked renderer 把原始 HTML 作为文本展示，避免将回复中的 HTML 直接执行。文件中另有临时 OpenAI 链接过滤逻辑。

[zip.js](https://github.com/thekester/chatgpt-export/blob/13568bf75688de74a5af563b20d5ccd28f4ad532/src/zip.js) 自行实现 CRC、Store ZIP 与 ZIP64。优点是无需服务器，结构化记录和媒体归档相互分离；代价是自维护 ZIP 容器与不断变化的富组件适配。

CCN 借鉴“模型优先、媒体清单分离、原始 HTML 不执行”的原则，采用独立实现和 fflate 维护 ZIP 格式；不复制其 JSX 转换器，也不把全部工具输出都当成用户可见回复。

### ChatGPT Chat Exporter

[结构化记录测试](https://github.com/rashidazarang/chatgpt-chat-exporter/blob/5d55fbc92eb3342f9f806d77ab9f1cdf07befdb2/test/stored-record.test.js) 明确覆盖生成图片去重、隐藏工具输出、被中止的回复、图片指针、旧分支与完整性判断。源码采用统一引擎输出多种发行形式，避免用户脚本和控制台版独立漂移。

[Issue #57](https://github.com/rashidazarang/chatgpt-chat-exporter/issues/57) 在核对时仍为 open，报告带 SVG 的长会话在后续消息遗漏代码块。这是作者收到的用户报告，不是本项目复现实验，不能据此宣称上游所有会话都受影响。

CCN 采用一个共享导出包，并把 Markdown 代码围栏、HTML 转义、重复短消息和原分支保留纳入自身测试。没有照搬上游主动读取登录 Token 的请求路径；不持久化身份凭据。CCN 的有限兼容处理也不能被描述为继承了该项目全部真实站点验证。

### AI Thread Exporter

[DOCX IR renderer](https://github.com/dulhara79/chatgpt-thread-exporter/blob/70555c69f8127fe63bbf019009d088684b4aa99d/src/ir/docx.js) 分离块与行内结构，保留嵌套列表、代码的逐行段落、重复表头、TOC 与编号关系；显式移除 XML 不接受的 C0 控制符。其上下文提供 OMML 公式转换入口。[renderer tests](https://github.com/dulhara79/chatgpt-thread-exporter/blob/70555c69f8127fe63bbf019009d088684b4aa99d/tests/renderers.test.js) 检查表头、列表层级、代码保真、TOC 与脚本字体覆盖。

CCN 采用对应的结构性要求，使用 `docx` 库生成真实 Office XML，不手写整套容器。当前没有实现完整 TeX 到 OMML 转换，因此明确保留带标记的 LaTeX；不能借用上游项目的 OMML 声明来声称 CCN 已实现原生 Word 公式。

该项目的 pdfmake 与字体组合适合完全自动的 PDF 生成。CCN 在本次双发行、单文件油猴场景使用浏览器打印：数学排版可复用 KaTeX，中文依赖系统字体，避免打包大型 CJK 字体和第二套排版引擎，但需要用户的打印确认。

### ChatGPT Thread Exporter

[parser](https://github.com/lrq3000/chatgpt-thread-exporter/blob/07ae8afd10cabe682d0104ed6b5bc82e10d68142/src/chatgpt_parser.ts) 同时处理 mapping、turns、引用位置信息及不同来源；[formatter](https://github.com/lrq3000/chatgpt-thread-exporter/blob/07ae8afd10cabe682d0104ed6b5bc82e10d68142/src/markdown_formatter.ts) 按每条 assistant 回复建立引用编号和文末资料清单，使用 Map 去重。

CCN 借鉴结构身份与源内容分离的做法；当前保留采集模型里已有的安全引用链接，不假称已覆盖上游所有连接器引用格式。该项目提供的 reasoning 导出选项不纳入 CCN：隐藏系统内容、内部推理与非用户可见工具通道均不应该通过插件导出。

## 3. 许可证及复用边界

这四个项目的实际 LICENSE 均为 MIT。本发行的导出模块为独立实现，没有复制这些项目的大段源码。研究用下载副本不应被当作本项目运行组件；若分发研究副本，必须连同它们的实际 LICENSE 分发。已打包的第三方运行库及字体许可见项目根目录 `THIRD_PARTY_NOTICES.md` 与 `licenses/`。

## 4. 主要技术依据

- [KaTeX 浏览器部署说明](https://katex.org/docs/browser)：CSS 与字体是完整数学排版的一部分；CCN 把 20 个 WOFF2 字体嵌入离线 HTML。
- [KaTeX 字体说明](https://katex.org/docs/font)：字体格式及 CSS 路径要求。
- [docx 官方文档](https://docx.js.org/)：浏览器与 Node 的 Office Open XML 生成能力；本项目实际使用安装包 TypeScript 声明校对 API。
- [fflate 上游源码与说明](https://github.com/101arrowz/fflate)：流式 ZIP 与同步/异步选项；本项目选择无需 Blob Worker 的 Store 流式路径。
- [SIL OFL 正文](https://openfontlicense.org/open-font-license-official-text/)：实际 KaTeX 字体元数据写明 OFL-1.1，已单独保存全文，未仅依赖 npm 的 MIT 字段。
