# ChatGPT Conversation Navigator v1.1.3

本次是 v1.1.2 的单实例与实时同步修复。优先保留精确原生跳转、原缓存、现有导出和固定 7px 居中鱼眼时间轴。备份缓存后，将本包 `01-Edge浏览器扩展` 覆盖至原扩展目录，在 `edge://extensions` 重新加载，确认 1.1.3；然后刷新或关闭重开所有 ChatGPT 标签页（禁用旧扩展不一定卸载已注入的脚本）。油猴更新同一脚本；建议二选一。不要卸载原扩展或清空缓存。若重叠仍在，导出新的诊断日志，检查 ownerRoots、nativeRailsMuted 与 liveUpdate 状态。详见本版测试报告；真实 Edge/登录环境尚未验收。

以下为历史安装与功能说明，其中版本号和测试结果仅代表对应历史版本。

---

# v1.1.2 live-update hotfix

See evidence/v112 and the release test report. Original navigation, exports, and IndexedDB schema preserved. Offline rebuild: scripts/offline-hotfix-112.cjs; full rebuild: npm ci && npm run build.

# ChatGPT Conversation Navigator v1.1.0

基于用户提供的 **v1.0.6 源码**升级的本地会话导航器。交付 Edge Manifest V3 扩展和独立 Tampermonkey 脚本，无需 API Key 或远程依赖脚本。

## 本版重点

- 原生直接跳转保持原样：6 个导航/页面适配文件和 3 个 runtime 集成块与 v1.0.6 **逐字节 SHA-256 相同**。保留精确 UUID、`turnListApi.scrollToKey`、历史预加载、零试探性滚动、确认身份后瞬时安全区对齐与薄荷高亮。
- 原生 `HTMLDialogElement.showModal()` 和关闭方法逐字节保留，构建强制检查 UTF-8 与全部 Unicode 非字符。
- 手动全局扫描：分页读取当前账号/工作区可访问的普通、归档及项目会话，抓取完整 mapping、隐藏分支；提供进度及取消，未成功获取的部分明确报告。
- 三模式界面：极简胶囊、完整面板、鱼眼时间轴。Shadow DOM 和独立变量隔离样式，自动跟随深浅主题，持久记住模式和停靠位置。
- 导出中心共 **17 个入口**：MD、DOCX、PDF、TXT、HTML、JSON、ZIP、SVG、Mermaid、Tree.md，以及 PNG、TeX、CSV、XLSX、EPUB、Obsidian、Notion。
- PDF/PNG 使用内嵌 KaTeX 字体；Word 使用可编辑 OMML，复杂公式采用透明高清图片，修复中文字体回退与 XML 编码。
- 数据兼容：IndexedDB 版本仍为 2，名称、对象仓库与主键不变；节点哈希与差分写入、512 行分批读取、缓存体积统计、按会话清理、索引整理及 gzip 压缩备份。

## 安装与升级

**从 v1.0.6 升级时，将新成品覆盖到原来已加载的扩展目录，再在 `edge://extensions` 点击重新加载，最后刷新 ChatGPT 标签页。保留原扩展身份和浏览器配置文件才能继续使用原缓存。**

油猴版更新同一个脚本，保持原名称与 namespace。Edge 版和油猴版选择一套启用。详细步骤见 [安装说明](docs/INSTALL.md)。

## 快捷键

| 快捷键 | 操作 |
|---|---|
| Alt+Shift+1 / 2 / 3 | 极简 / 完整 / 时间轴 |
| Alt+Shift+T | 时间轴 |
| Alt+Shift+N / F | 保留原有显示隐藏 / 搜索 |
| 方向键、Home、End、PageUp、PageDown | 时间轴内选择刻度 |
| Enter / 空格 | 调用原有跳转引擎 |
| Escape | 关闭弹窗或取消定位 |

超长时间轴只绘制当前窗口内最多 150 个刻度，滚轮仅切换时间轴自己的范围；每个刻度仍对应一个实际提问或合并后的 AI 轮次。主对话没有滚动搜索。

## 开发与验证

```bash
npm ci
npm run typecheck
npm test
npm run audit
npm run build
npx playwright install chromium
npm run test:e2e
npm run test:extension
```

可用 `CCN_CHROMIUM_PATH` 指向已有 Chromium / Edge。测试可在交付包中文目录中运行。导出样例复现见 `docs/EXPORT_110.md` 和交付包 `07-构建与测试脚本/README.md`。

## 报告索引

- [本版测试报告](docs/TEST_REPORT.md)：通过项、原始证据、环境限制。
- [不可变模块审计](docs/BASELINE_AUDIT_110.md)：基线原包与导航、弹窗字节比较。
- [全局扫描](docs/SCAN_110.md)、[缓存与拓扑](docs/DATA_110.md)、[导出](docs/EXPORT_110.md)、[时间轴与界面](docs/UI_110_TEST_REPORT.md)。
- [兼容性](docs/COMPATIBILITY.md)、[需求对照](docs/REQUIREMENTS_MATRIX.md)。

本次可执行验证使用 Chromium 158 和合成同源响应。真实登录 ChatGPT、Windows Edge、Tampermonkey 管理器与 Microsoft Word 的整套安装验收没有在此环境完成，不列为通过项。TeX 源码已验证结构与转义，本机缺少 XeLaTeX 格式文件，未将编译列为通过。历史版本文档只用于追溯，以以上 v1.1.0 文档为准。
