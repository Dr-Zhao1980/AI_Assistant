# 技术库选择与边界

核对日期：2026-12-03。本文区分“考虑过”“已安装”“实际进入运行路径”。

## 证据口径

所有列出的版本、许可证字段与包大小来自维护者发布到 npm registry 的 `latest` 元数据，原始记录保存在 `evidence/library-research.json`，可通过 `node scripts/research-libraries.mjs` 重新获取。对于未采用的库，本次没有安装并运行性能对比，也没有声称审计全部源码。额外阅读了 WXT、Plasmo、Dexie、React Flow 与 KaTeX 官方入门/字体文档。已采用的库另以实际锁定版本、安装包类型声明、运行产物与测试验证。

**下表的体积是 npm `dist.unpackedSize`，包含发布包中的源码、类型、不同发行格式等，既不是浏览器最终下载体积，也不是 gzip 结果。** 不据此直接判断某库一定“更慢”或“更大”。工程取舍由双目标共享、可维护性、CSP、已知数据结构和本项目实际验证共同决定。

## 扩展框架

| 库与一手来源 | 核对版本 | 元数据许可 | 发布包未压缩大小 | 决策与理由 |
| --- | --- | --- | ---: | --- |
| [wxt](https://registry.npmjs.org/wxt/latest) | 0.21.5 | MIT | 0.34 MiB | **未采用**。提供入口、Manifest、浏览器目标与开发工作流；当前 Edge 与油猴共用小型 esbuild 构建，避免把单文件脚本绑定到扩展框架。 |
| [plasmo](https://registry.npmjs.org/plasmo/latest) | 0.90.5 | MIT | 0.17 MiB | **未采用**。官方文档提供 UI 框架、页面、消息与存储集成；本项目共享原生 DOM UI，现阶段不需要完整框架。 |

## 存储

| 库与一手来源 | 核对版本 | 元数据许可 | 发布包未压缩大小 | 决策与理由 |
| --- | --- | --- | ---: | --- |
| [dexie](https://registry.npmjs.org/dexie/latest) | 4.4.7 | Apache-2.0 | 3.09 MiB | **未采用**。IndexedDB 便利封装、声明版本及查询；本项目采用原生 IndexedDB 事务以控制增量记录与隔离键。未来迁移复杂时可重新评估。 |

## 图形与虚拟化

| 库与一手来源 | 核对版本 | 元数据许可 | 发布包未压缩大小 | 决策与理由 |
| --- | --- | --- | ---: | --- |
| [@xyflow/react](https://registry.npmjs.org/@xyflow/react/latest) | 13.0.3 | MIT | 1.26 MiB | **未采用**。可交互节点、边和视口组件；需要 React 生态。CCN 为树形拓扑和窗口化显示保留较小的独立实现。 |
| [d3](https://registry.npmjs.org/d3/latest) | 7.9.2 | ISC | 0.84 MiB | **未采用**。通用可视化工具集；本项目的树与轨道布局需求较窄，没有引入整套可视化 API。 |
| [elkjs](https://registry.npmjs.org/elkjs/latest) | 0.12.2 | EPL-2.0 OR GPL-3.0-or-later | 7.86 MiB | **未采用**。适用于一般复杂图布局；CCN 采用已知父子关系的树布局，不需要完整 ELK 算法包。 |
| [@dagrejs/dagre](https://registry.npmjs.org/@dagrejs/dagre/latest) | 3.1.4 | MIT | 1.36 MiB | **未采用**。有向图分层布局候选；当前图只需树和局部轨道，不引入额外全图布局过程。 |
| [@tanstack/virtual-core](https://registry.npmjs.org/@tanstack/virtual-core/latest) | 3.19.16 | MIT | 0.69 MiB | **未采用**。无 UI 框架绑定的虚拟列表候选；借鉴只渲染视口和 overscan 的通用设计，当前固定行高列表由共享 UI 自行维护。 |

## 搜索

| 库与一手来源 | 核对版本 | 元数据许可 | 发布包未压缩大小 | 决策与理由 |
| --- | --- | --- | ---: | --- |
| [fuse.js](https://registry.npmjs.org/fuse.js/latest) | 7.5.0 | Apache-2.0 | 0.40 MiB | **未采用**。容错模糊匹配便于短字段；对大量中文全文仍需文本切分与候选限制，不能单靠换库解决。 |
| [minisearch](https://registry.npmjs.org/minisearch/latest) | 7.2.0 | MIT | 0.79 MiB | **未采用**。内存全文索引候选；CCN 使用中文字符片段与英文 token 的混合候选检索，优先与增量模型保持一个实现。 |
| [flexsearch](https://registry.npmjs.org/flexsearch/latest) | 0.8.212 | Apache-2.0 | 2.23 MiB | **未采用**。全文搜索与编码配置候选；需单独验证中文召回和索引持久化策略。本版本没有声称做过库间速度实测。 |

## 内容转换

| 库与一手来源 | 核对版本 | 元数据许可 | 发布包未压缩大小 | 决策与理由 |
| --- | --- | --- | ---: | --- |
| [turndown](https://registry.npmjs.org/turndown/latest) | 7.2.5 | MIT | 0.18 MiB | **未采用**。HTML 转 Markdown；结构化内容优先保留原始 Markdown，DOM 观察数据已有单独转换适配，不再进行往返转换。 |
| [unified](https://registry.npmjs.org/unified/latest) | 11.0.5 | MIT | 0.14 MiB | **未采用**。语法树处理管线；适合复杂插件体系，当前固定格式输出用 Marked tokens 与独立渲染更直接。 |
| [remark](https://registry.npmjs.org/remark/latest) | 15.0.1 | MIT | 0.01 MiB | **未采用**。Markdown AST 管线候选；若将来需要严格扩展语法和完整保真转换，可替换当前解析层。 |
| [rehype](https://registry.npmjs.org/rehype/latest) | 13.0.2 | MIT | 0.01 MiB | **未采用**。HTML AST 管线候选；当前不执行原始 HTML，离线输出使用受控标签和转义。 |
| [dompurify](https://registry.npmjs.org/dompurify/latest) | 3.5.1 | (MPL-2.0 OR Apache-2.0) | 1.57 MiB | **保留依赖**。安全 HTML 清洗候选并锁定版本；当前导出路径主要用受控 token 渲染与原始 HTML 转义，未把未清洗 HTML 直接插入。后续引入富 HTML 时才应明确调用清洗。 |

## 导出

| 库与一手来源 | 核对版本 | 元数据许可 | 发布包未压缩大小 | 决策与理由 |
| --- | --- | --- | ---: | --- |
| [katex](https://registry.npmjs.org/katex/latest) | 0.19.1 | MIT | 3.86 MiB | **采用**。HTML/PDF 数学排版，JS/CSS 与 WOFF2 字体本地打包，trust=false；字体的实际 OFL 许可另行保留。 |
| [docx](https://registry.npmjs.org/docx/latest) | 9.16.2 | MIT | 19.68 MiB | **采用**。生成真正可编辑的 Office Open XML；已检查安装包类型声明、实际生成文档并渲染。 |
| [pdfmake](https://registry.npmjs.org/pdfmake/latest) | 0.3.15 | MIT | 11.42 MiB | **未采用**。适合程序化 PDF；本版本选择浏览器打印复用 HTML/KaTeX/CJK 排版，明确需要用户打印对话框。 |
| [jszip](https://registry.npmjs.org/jszip/latest) | 3.10.2 | (MIT OR GPL-3.0-or-later) | 0.66 MiB | **未采用**。ZIP 创建与读取候选；本版本 fflate 既满足导入也满足流式打包，避免重复 ZIP 依赖。 |

## 测试

| 库与一手来源 | 核对版本 | 元数据许可 | 发布包未压缩大小 | 决策与理由 |
| --- | --- | --- | ---: | --- |
| [playwright](https://registry.npmjs.org/playwright/latest) | 1.65.2 | Apache-2.0 | 4.83 MiB | **采用（开发）**。浏览器自动化；用于离线样例与模拟站点交互验证。并不提供真实 ChatGPT 登录权限。 |
| [vitest](https://registry.npmjs.org/vitest/latest) | 5.1.2 | MIT | 2.77 MiB | **采用（开发）**。单元与集成测试；用于核心模型、存储、导航和导出回归。 |

## 采用组合

本版本的运行主体为 TypeScript、原生 DOM/Shadow DOM、IndexedDB 和独立适配器；esbuild 同时生成 MV3 扩展与单文件油猴脚本。导出采用 Marked、KaTeX、docx 与 fflate，正文不依赖云服务。框架与库的选择不意味着实现了所有候选库的全部功能。

fflate 0.8.3 为本次实际锁定的 ZIP 组件（MIT），选用不需要 Blob Worker 的流式 Store 容器，以适应 MV3 CSP；它与 JSZip 的比较是接口/架构选择，没有声称进行了全库性能竞赛。

搜索与虚拟化的性能应查看项目自己的性能原始记录和测试报告；不能用第三方 README 中的宣传数字代替本项目测量。

## 官方文档入口

- [WXT 官方介绍](https://wxt.dev/guide/introduction.html)：扩展开发框架与浏览器目标。
- [Plasmo 官方文档](https://docs.plasmo.com/)：框架、页面、消息、内容脚本和 UI 工作流。
- [Dexie 官方文档](https://dexie.org/docs/)：IndexedDB 包装和事务；其云产品与本项目本地缓存无关。
- [React Flow 官方学习文档](https://reactflow.dev/learn)：节点、边、视口、布局与性能章节。
- [KaTeX 浏览器文档](https://katex.org/docs/browser) 与 [字体文档](https://katex.org/docs/font)：完整排版需要本地 CSS 与字体。
- [docx 官方文档](https://docx.js.org/)；[fflate 上游](https://github.com/101arrowz/fflate)；[Marked 上游](https://github.com/markedjs/marked)。
- [Playwright 官方文档](https://playwright.dev/docs/intro)；[Vitest 官方文档](https://vitest.dev/guide/)。

## 许可处理

这些库的元数据许可不替代实际发行许可文本。采用的生产依赖及传递依赖，以 `THIRD_PARTY_NOTICES.md`、`LICENSES.json` 与 `licenses/` 中实际复制的许可为准。尤其 KaTeX 字体为 OFL-1.1，不能仅按 JavaScript 包的 MIT 字段处理。
