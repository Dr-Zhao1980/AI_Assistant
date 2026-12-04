# v1.1.0 参考来源与实现选择

以下是用户指定的开源参考，本次已查阅相关仓库与公开源码。参考其功能与交互方向，当前实现直接扩展用户的 v1.0.6 工程，没有整体引入这些仓库的代码，也没有增加运行时远程依赖。

| 参考 | 本次对应设计 |
|---|---|
| [pionxzh/chatgpt-exporter](https://github.com/pionxzh/chatgpt-exporter) 与其 [api.ts](https://github.com/pionxzh/chatgpt-exporter/blob/master/src/api.ts) | 从已登录同源会话读结构化历史、分页拉取、公式与离线格式输出 |
| [rashidazarang/chatgpt-chat-exporter](https://github.com/rashidazarang/chatgpt-chat-exporter) | 多格式导出与独立阅读文档的产品方向 |
| [voyager-crew/voyager](https://github.com/voyager-crew/voyager) | 时间轴、轻量导航与鼠标附近的动态刻度体验 |
| [Robbings/chatgpt-graph-navigator](https://github.com/Robbings/chatgpt-graph-navigator) | 分支浏览和图形导航的视觉参考 |

具体取舍：保留用户已经验证的原生跳转，新增时间轴只分发既有动作；新增扫描与资源桥接走独立管道；Word 采用项目现有 docx 依赖及自建 MathML→OMML 转换；PNG/EPUB/XLSX 使用现有 KaTeX、fflate 和独立序列化实现。未复制受不兼容许可证约束的外部源文件。

准确许可与版本以根目录 LICENSE、THIRD_PARTY_NOTICES.md、LICENSES.json 及 licenses/ 为准。KaTeX 字体来源和 OFL 文本随成品内置。网页及私有端点会改变，参考仓库不构成本产品兼容性保证；实际执行结果见 TEST_REPORT.md。
