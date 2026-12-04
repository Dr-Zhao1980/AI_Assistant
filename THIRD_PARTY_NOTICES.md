# Third-party notices

本项目代码采用 MIT 许可；各第三方组件与字体保留各自的许可和版权。核对日期：2026-12-03。

## 运行依赖及传递依赖

以下清单来自实际锁定文件的生产依赖及安装目录中的许可证。类型声明和命令行依赖可能被构建器移除，但仍完整保留其许可副本；没有把它们全部声称为浏览器中实际执行的代码。

| 组件 | 锁定版本 | 上游声明许可 | 完整许可 |
| --- | --- | --- | --- |
| @types/trusted-types | 2.0.7 | MIT | [licenses/types__trusted-types-2.0.7/LICENSE](licenses/types__trusted-types-2.0.7/LICENSE) |
| commander | 15.1.0 | MIT | [licenses/commander-15.1.0/LICENSE](licenses/commander-15.1.0/LICENSE) |
| docx | 9.16.2 | MIT | [licenses/docx-9.16.2/LICENSE](licenses/docx-9.16.2/LICENSE) |
| @types/node | 26.6.11 | MIT | [licenses/types__node-26.6.11/LICENSE](licenses/types__node-26.6.11/LICENSE) |
| undici-types | 8.9.0 | MIT | [licenses/undici-types-8.9.0/LICENSE](licenses/undici-types-8.9.0/LICENSE) |
| dompurify | 3.5.1 | (MPL-2.0 OR Apache-2.0) | [licenses/dompurify-3.5.1/LICENSE](licenses/dompurify-3.5.1/LICENSE) |
| fflate | 0.8.3 | MIT | [licenses/fflate-0.8.3/LICENSE](licenses/fflate-0.8.3/LICENSE) |
| katex | 0.19.1 | MIT | [licenses/katex-0.19.1/LICENSE](licenses/katex-0.19.1/LICENSE) |
| marked | 18.4.0 | MIT | [licenses/marked-18.4.0/LICENSE](licenses/marked-18.4.0/LICENSE) |
| nanoid | 6.0.2 | MIT | [licenses/nanoid-6.0.2/LICENSE](licenses/nanoid-6.0.2/LICENSE) |

DOMPurify 上游提供 MPL-2.0 OR Apache-2.0 双重选择。本发行采用 Apache-2.0 许可路径，完整 Apache 许可位于该组件的 LICENSE，另保留 LICENSE-MPL 以完整记录上游文件。

## 数学字体

KaTeX JavaScript/CSS 采用 MIT。其 KaTeX_* 数学字体的二进制 name 表明确写明 **SIL Open Font License 1.1**，不能仅以 npm 包的 MIT 字段代替字体许可。

- [完整 OFL-1.1 及字体版权](licenses/katex-fonts/OFL-1.1.txt)
- [20 个 WOFF2 文件的 SHA-256、对应 TTF 名称表与版权证据](licenses/katex-fonts/FONT_PROVENANCE.json)

字体版权：Copyright (c) 2009-2010 Design Science, Inc.；Copyright (c) 2014-2018 Khan Academy。字体二进制原样嵌入 data URL；只改写 CSS 中的资源地址与字体格式回退列表。保留 Reserved Font Names，不修改字体轮廓或名称。单文件 HTML 导出中也附带 KaTeX 和字体许可全文。Word 使用系统字体名称引用，不把 Noto 字体二进制打入扩展。

## 上游设计参考

- [ai-chat-outline](https://github.com/W-ArcherEmiya/ai-chat-outline)：v2.8.10 userscript 头声明 MIT。导航行为的分析和兼容性设计参考见 docs/ORIGINAL_SCRIPT_ANALYSIS.md 与 docs/NAVIGATION_ALGORITHM.md；CCN 使用独立名称、命名空间与更新路径。
- 其他研究项目仅作为算法、架构与已知问题的参考。本发行不复制没有明确开源许可的竞争项目代码。阅读过某项目并不表示复制、合并或运行过它的全部测试。

## 可核对清单

[LICENSES.json](LICENSES.json) 提供包名、版本、npm 解析地址、锁定完整性值、实际许可证文件 SHA-256。开发与测试工具（TypeScript、esbuild、Vitest、Playwright、jsdom、fake-indexeddb 等）由 npm 按锁定文件安装；node_modules 与测试浏览器二进制不随成品压缩包交付。它们各自的许可仍适用于其工具分发。
