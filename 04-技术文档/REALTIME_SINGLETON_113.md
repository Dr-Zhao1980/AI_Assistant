# v1.1.3 — 单实例、实时同步与长会话性能专项验证

## 范围与结论

以 v1.1.2 原始交付 ZIP 为唯一基线。保留原生直接跳转、缓存数据库、导出引擎、三模式和固定 7px 居中时间轴。仅调整实例生命周期、原生窄导航条视觉抑制、实时路径合并、限频同步和显示索引。截图所示重叠可能为旧注入残留或 ChatGPT 原生导航，无法在当前环境证明具体归因。

| 本次检查 | 实际结果 |
|---|---|
| Edge content bundle / userscript bundle 合成浏览器实时与单实例 | 34/34（各 17） |
| 导航及时间轴合成浏览器回归 | 20/20 |
| 上述浏览器页面脚本错误 | 0 |
| 受保护源文件、关键代码区块 | 47/47 SHA-256 一致 |
| 10,000 节点现有会话 + 2 新节点 | Edge bundle 412ms；userscript bundle 421ms；65 可见刻度；0 正文滚动写入 |
| 10,000 条模拟原生列表远距离导航 | 97/87/86/143ms；4 次点击各 1 次原生派发；0 试探写入 |
| 发布文件 UTF-8、Unicode 非字符、JS 语法及 Manifest | 通过 |

耗时仅为本次合成 Chromium 环境观测值，包含测试等待条件，不代表真实网站端到端延迟，也不是性能保证。原生接口缺失或目标不能验证时仍安全停止。合成页面中的 Native facade 并非真实站点；两种发布 JS 经过测试专用入口注入以暴露内部函数，测试使用模拟 store 和原生列表。没有把这些结果计为真实 Edge 安装或登录网站验收。

## 关键行为

- 在异步初始化前使用跨执行环境 DOM 所有权租约和同步存活探测；主动清理明确属于本项目的失效根节点，持续监听重建/重复根。退出释放；未识别的第三方扩展界面不会被删除。更新后应刷新已打开的所有 ChatGPT 标签页，避免旧版本已注入脚本残留。无法保证抢占任何任意版本或第三方脚本。
- 仅时间轴模式抑制同侧、窄且可识别的 ChatGPT 原生提问导航区域的视觉显示和指针事件，退出时恢复原始属性；不删除原生节点/接口，不遮蔽正文。未知原生导航结构不强行隐藏。
- 识别发送、可信网络请求和明确父子身份信号，流式采集新消息；真实历史浏览不自动追加。服务器暂时落后时保留本地新消息，限频核对和有界重试（初次后最多 3 次，6/12/24 秒）。正常认证等待期间暂停读取并保留发送意图，真实账号/工作区切换则隔离并清理。
- 复用活动路径与阅读索引；问题目录、刻度、收藏与搜索的更新不要求全文重绘。隐藏的目录避免不必要构建，固定节距、鱼眼布局和跳转执行逻辑不变。
- 诊断增加 ownerRoots / ownerLease / nativeRailsMuted / pendingNodes / generating / retryCount / syncBusy，记录状态与计数，不包含正文或身份 ID。

## 证据与复现

`03-完整源代码/evidence/v113/live-browser-results.json`、`navigation/results.json`、`protected-audit.json` 和 `../distribution-validation.json`（相对 v113）为本轮原始结果。v112 及更早 evidence 和导出样例为历史记录，不作为本轮已重测证据。

本次离线构建：保留原始 v1.1.2 解压目录，进入新版源码目录，安装或提供 TypeScript（可设置 `CCN_TYPESCRIPT` 指向其模块），运行：

```sh
node scripts/offline-hotfix-113.cjs /path/to/unpacked/v1.1.2
node scripts/verify-dist.mjs
python scripts/audit-realtime-113.py /path/to/v1.1.2.zip
```

合成浏览器回归需 Python Playwright、Chromium（`CCN_CHROMIUM_PATH`，默认 `/usr/bin/chromium`）：

```sh
python tests/e2e/realtime-singleton-113.py
python tests/e2e/navigation-regression-113.py
```

以上两个脚本针对交付的离线补丁 bundle 符号，常规重新 minify 后需要调整测试暴露入口。原始源码构建方式仍为 npm ci + npm run build；本轮依赖环境不齐全，未重跑完整 npm 单元测试、严格全项目类型检查、真实 IndexedDB 升级、所有导出样例、真正 Edge service worker 或 Tampermonkey 管理器、已登录真实 ChatGPT 页面。不能承诺所有网站版本均无问题。六个修改的 TS 源文件已通过离线 transpile/syntax 检查。
