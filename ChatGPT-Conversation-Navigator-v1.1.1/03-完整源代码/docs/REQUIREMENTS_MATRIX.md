# v1.1.0 需求与证据对照

| 用户要求 | 实现位置 | 验证与边界 |
|---|---|---|
| 原生跳转严禁改动 | 原 navigation/adapters + runtime 保护块 | 9 项 SHA 一致；新旧各 14 项浏览器场景 |
| 保留原生顶层弹窗 | final-presentation 的 dialog/closeModal | 2 项 SHA 一致；8 组主题/视口加最高 z-index 遮挡 |
| UTF-8 与 U+FFFF 拦截 | scripts/extension-encoding、verify-dist | 两套实际分发检查，无 Unicode 非字符 |
| 旧缓存不丢失 | storage v2 名称、键、仓库保留 | 原版源码写入后新版读取、收藏/中文备注/设置保留 |
| 全局扫描、进度、取消 | packages/scan、runtime、workspace-presentation | 分页、归档、项目、限流、取消、反压；真实 IndexedDB 6 组 |
| 全量分支及父子修复 | core parser、views、merge | parent 权威、children 补全、结构节点穿透、隐藏叶、部分 DOM 不覆盖完整树 |
| AI 多段合并 | groupConversationTurns | 仅确认父链/同轮或 commentary→final 合并；不合并再生成兄弟节点 |
| PDF 数学完整渲染 | export markdown/html、内嵌 KaTeX | 2 页实际 PDF，四种分隔符、矩阵与字体；非法原式提示 |
| Word 编码与 OMML | export docx/math | 合法 XML、可用中文字体、6 个 OMML；主例 2 页与透明图例 1 页实渲 |
| 高清长 PNG | export raster/png | 1920×13036 单 PNG，末尾存在，主页面不滚动 |
| TeX | export latex | 导言区及转义回归、实际文件；本机缺格式文件，未称编译通过 |
| CSV / XLSX | export tabular | 实际文件、文本单元格、注入防护、长正文分段复原 |
| EPUB | export epub | 实际文件、mimetype/OPF/XHTML/目录/字体核验；未测第三方阅读器 |
| Obsidian / Notion | export enhanced | YAML、折叠摘要、images/ ZIP；Notion 折叠表现取决于目标导入器 |
| 图片与 Canvas | export resources + scan resource bridge | 精确选中 UUID、真实字节、授权固定接口、CORS；缺失明确列出 |
| 哈希与差分写入 | storage fingerprint/saveDelta | 10,000 节点重复保存 0 消息写入、0 节点序列化；单变化写 1 行 |
| 体积/清理/压缩备份 | storage + cache UI | 512 行读取、每会话体积、清理、gzip 备份恢复；不删除原文压缩 |
| 三模式与持久化 | workspace presentation | 20 组 UI 回归、实际成品刷新持久化 |
| 鱼眼时间轴与预览 | rAF、transform/CSS transition | p50/p95 16.7ms、纯缩放 LayoutCount 增量 0、原导航调用一次 |
| UI 美化与适配 | Shadow DOM、独立 CSS 变量 | 4 种视口×深浅主题，无横向裁切；独立 SVG 节点图标 |
| 日志 | final-diagnostics | 有界、状态白名单、扫描/缓存数值，无正文/令牌/ID |
| 最终交付 | 7 目录 ZIP | 成品、user.js、完整源码、报告、样例、截图、SHA256SUMS |

测试范围与未验证项以 TEST_REPORT.md 和 COMPATIBILITY.md 为准。历史报告的数字不计入 v1.1.0 的通过数量。
