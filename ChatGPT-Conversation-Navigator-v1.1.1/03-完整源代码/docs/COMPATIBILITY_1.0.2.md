# 兼容性矩阵与降级行为

核对日期：2026-12-03。编译目标 Chromium 116+；实际测试浏览器版本及结果以 TEST_REPORT 为准。最低版本不是对所有历史版本完成测试的声明。

| 能力 | Edge 扩展 | 油猴脚本 | 边界 |
| --- | --- | --- | --- |
| 共享目录、搜索、树、收藏、备注 | 支持 | 支持 | 基于已获取的数据 |
| 超长对话定位 | 支持多策略与验证 | 共享同一引擎 | 原生私有机制可能变化，失败显示缓存 |
| 结构化响应观察 | MAIN world | unsafeWindow | 管理器不允许时使用 DOM 部分目录 |
| 缓存 | 扩展 IndexedDB | 站点 IndexedDB | 油猴没有扩展来源隔离 |
| 浏览器原生侧栏 | `chrome.sidePanel` | 无此 API | 油猴使用网页面板 / 气泡 |
| 工具栏入口 / Options | 支持 | 管理器菜单与网页设置 | 相同业务设置 |
| MD/TXT/HTML/JSON/真实 DOCX/ZIP/图 | 支持 | 支持 | 本地依赖全部打包 |
| PDF | 打印预览 → 保存 PDF | 同样 | 需要浏览器打印交互 |
| 原生历史版本切换 | 能识别并验证时尝试 | 同样 | 没有控件/证据时手动切换 |
| 隐私窗口默认不落盘 | 使用扩展上下文判断 | 无通用可靠检测 | 油猴请关闭隐私运行或持久化 |
| 账号自动隔离 | 正常请求起点可识别时 | 同样 | 未确认时内存暂存 |
| 与另一版本同时安装 | 实例锁保留一套 UI | 同样 | 建议只启用其中一个 |

## 非公开网页机制

ChatGPT 的 `/backend-api`、mapping、React Fiber 和页面消息导航上下文不是对扩展公开承诺的稳定 API。本项目把这些内容限制在 adapter 中；原生消息导航兼容默认开启，仅在用户点击导航时经能力探测调用，并支持在设置中关闭。该适配可能随网页更新改变，错误会隔离并降级，不把请求已发送当作定位成功。

即使网页只挂载十几条消息，结构化模型仍可保留万级消息目录。是否能让网页真正挂载任意旧消息，仍取决于页面原生加载机制。已发送请求、到达附近和成功定位严格区分。若私有 API 调用已经派发但未验证，引擎不会立即启动相互竞争的页面滚动。

## 未获取内容

无法恢复安装前已删除且服务端不再返回的消息。附件名称、可安全保存的链接和可用性会保留，但没有权限、过期签名、CORS 或浏览器内存限制可能阻止资源下载。备份不能恢复不存在的附件二进制。

结构化导出不复制隐藏系统或推理内容。某些工具结果若没有明确用户可见性，会作为空结构祖先保留。语音、多模态及工作区灰度新字段需逐步通过真实样本适配。

## 导出排版

HTML 和打印 PDF 使用本地 KaTeX 字体；复杂 Mermaid 保留源码，默认不引入另一个大型执行引擎。DOCX 的复杂 LaTeX 以明确标记的源码保留，不宣称全部转换为 Word 原生公式。HTML 导出支持本地搜索和分支筛选，远程图片未下载时显示引用 / 缺失说明。

超长 Word/ZIP 打包阶段可能短时占用主线程和较多内存。任务有进度、取消检查和分块处理，但第三方库内部打包不等于完全流式编码；规模与实际耗时见性能报告。

## 平台验收边界

本次交付可以完成源码构建、单元/集成、脱敏合成页面的 Chromium 自动化与文件样例检查。不能将这些结果等同于登录后的真实 ChatGPT / Microsoft Edge / Tampermonkey 所有版本均通过。未完成的真实环境验收清单：

1. Windows 当前 Edge 稳定版加载解压扩展；实际工具栏、侧栏、options 权限。
2. 已登录个人 / Team 工作区的正常响应结构和路由切换。
3. 原生 Fiber 可用时的历史挂载、实际编辑消息、重新生成回复与版本箭头。
4. Tampermonkey 当前稳定版的 unsafeWindow、脚本运行权限与隐私窗口设置。
5. 无障碍工具、浏览器特殊缩放、未来灰度布局和特殊文件消息。

遇到问题，请导出不含正文的诊断 JSON 并提供复现步骤；不要发送登录 Cookie 或 Token。

官方参考：[Edge Side Panel](https://learn.microsoft.com/microsoft-edge/extensions/developer-guide/sidebar)、[Manifest V3 迁移](https://learn.microsoft.com/microsoft-edge/extensions/developer-guide/migrate-your-extension-from-manifest-v2-to-v3)、[Manifest content_scripts/world](https://developer.chrome.com/docs/extensions/reference/manifest/content-scripts)。
