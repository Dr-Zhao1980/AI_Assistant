# v1.1.1 跳转兼容与时间轴修复报告

基于已交付的 v1.1.0 ZIP（SHA-256: 527a842d6b288796349665a8b6a6b6d0011f9994adde1b08cae3217437be96c6）。

## 本轮实际结果

- 浏览器合成测试 22/22 通过（其中 2 项旧版故障复现，20 项新版检查），页面异常 0；Chromium 144.0.7559.96。测试通过实际分发 bundle 的测试专用插桩暴露函数，并构造已提交 React Fiber、虚拟列表及 UI。不是登录后 ChatGPT 的实站测试。
- 核心源码与代码块审计 42/42 通过。旧发现算法完整保留（仅内部函数名重命名）；新增兼容发现；原生执行、历史预热、取消及身份校验代码不变。数据库/缓存、导出模块不变；后台成品逐字节一致。Manifest 除版本号外一致。
- 单独对修改的 native-navigation.ts 与 workspace-presentation.ts 执行严格 TypeScript 检查，均通过。实际分发 JS 语法、Chromium UTF-8 非字符、Manifest 资源检查通过。
- 5、10 条刻度分别占 35、70 CSS px；800px 高窗口中中心均为 y=400；53 条占 371px。10,000 条消息的 5,000 个用户刻度，在测试窗口内仅挂载 65 个；滚动时间轴不移动正文，隐藏目录重绘 0 次。
- 万条消息远跳测试 4 次请求各调用一次原生 API，试探滚动 0 次；目标错误、接口缺失、分支身份不确定均不报成功。

## 逐项检查

| 检查 | 结果 |
|---|---|
| baseline reproduced: API missing getRowElement | passed |
| baseline reproduced: nested native facade | passed |
| existing native list: 10k messages, far jumps | passed |
| older list with no getRowElement | passed |
| nested facade, exact assistant and user IDs | passed |
| layout in owner hook with actual UUID keys | passed |
| committed sibling entries / owner facade | passed |
| wrong conversation rejected | passed |
| ambiguous facade rejected | passed |
| no API no movement | passed |
| old conversation history prewarm shared with click | passed |
| rapid clicks cancel stale native request | passed |
| wrong mount cannot falsely verify | passed |
| missing native layout UUID never guessed | passed |
| theme synchronization across status changes | passed |
| userscript native compatibility | passed |
| 5 ticks centered, 10 ticks fixed spacing | passed |
| 53 question ticks compact | passed |
| 10k conversation virtualized, hidden directory not redrawn | passed |
| directory click dispatches existing verified engine | passed |
| timeline click dispatches existing verified engine | passed |
| short viewport compact rail | passed |

## 构建与边界

当前环境缺失 npm 固定依赖及完整类型定义，未能执行全部 npm 测试或完整 esbuild 重建；使用 `scripts/offline-hotfix-111.cjs` 对已验证 v1.1.0 成品执行确定性替换，使用同一份更新后的源码生成发现层与 UI 类，保留其他依赖和模块。本轮实际检查的是此成品，而非假定完整构建结果。旧版报告、测试证据、导出样例仅作历史记录，不计入本次通过数。

Windows Edge、真实登录 ChatGPT、Tampermonkey 管理器未实装测试。当前对话未收到用户所述新诊断文件，真实失败根因还未由日志确认；截图显示原生接口发现失败，本轮复现并修复两种可能的接口形态。私有接口若仍变化，安全停止，绝不恢复试探滚动。

本次缓存格式、数据库版本、权限、导出引擎均未修改；未重新执行 IndexedDB 和各类导出文件全量验证。

## 复现

`node scripts/audit-hotfix-111.mjs` 和 `node scripts/verify-dist.mjs` 可直接对源码/成品执行校验。离线复建：`node scripts/offline-hotfix-111.cjs <v1.1.0解压根目录> dist`（需 TypeScript）。对离线成品用 Python Playwright 执行 `python tests/e2e/hotfix-111.py <v1.1.0解压根目录>`，按环境指定 CCN_CHROMIUM_PATH。测试插桩对应该版本离线 bundle 的符号名，不适用于任意重新压缩版本。依赖齐全时，标准构建入口仍为 `npm ci && npm run build`，标准完整构建本轮未重新验证。
