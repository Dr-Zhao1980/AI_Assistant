# v1.0.6 最终整理版

## 修改范围

1. 所有共享弹层（消息、备注、分支、版本对比、设置、缓存、导出、诊断）使用同一顶层 dialog 机制；响应式尺寸、滚动正文、可换行工具栏、固定可见的关闭入口和底部按钮；保留 Escape 关闭，避免原生左栏裁切，关闭后恢复焦点而不主动移动 ChatGPT 阅读区域。
2. 面板和原生侧栏修正尺寸、溢出、极窄宽度、分支图与选中项，沿用 v1.0.5 闪烁和定位展示效果。所有导航引擎及缓存逻辑原样保留。
3. 新的 ChatGPT 导出中心：当前分支快捷 Markdown 下载、生成 Markdown 后复制、Word 下载、PDF 打印；自定义选择范围、角色、日期、主题、标题、目录、代码与附件选项；预览条数和缺失资源。支持原有 9 种文件下载与 PDF 打印流程，以及批量本地缓存 ZIP。Edge 工具栏 popup 增加“导出当前 ChatGPT 对话”入口。导出时冻结快照，检查范围、账号/会话切换、取消状态，禁止过期任务继续发起下载。关闭导出框取消尚未完成的任务；已开始的浏览器下载需在浏览器下载管理中取消。
4. 诊断操作记录：分类、筛选、耗时、状态、警告计数、文件大小、错误码、最近原生跳转结果、视口/身份确认及桥接能力；支持复制 JSON、下载 JSON / 文本、清空本页日志。未增加遥测、权限或第三方服务。

## 参考设计（公开项目，只借鉴功能，不复制新依赖）

- MDN： https://developer.mozilla.org/en-US/docs/Web/API/HTMLDialogElement/showModal — 顶层模态框、背景 inert，解决层叠上下文遮挡。
- thekester/chatgpt-export： https://github.com/thekester/chatgpt-export — 当前会话、多格式、资源清单、分支与部分失败诊断。采用类似的导出入口、明确部分数据与可下载日志；本版保持 CCN 原有解析/导出底层，不引入其账户历史遍历或下载接口。
- maks-bond/chatgpt-conversation-exporter： https://github.com/maks-bond/chatgpt-conversation-exporter — 本地 Markdown / JSON / TXT、下载与剪贴板交付。采用下载优先、复制作为补充；不采用其逐步加载虚拟消息的方式，以遵守现有导航约束。

源码及原版本许可证保持不变。上述参考来自 2026-12-04 查阅的公开 README / 文档，未宣称新项目源代码逐行审计。
