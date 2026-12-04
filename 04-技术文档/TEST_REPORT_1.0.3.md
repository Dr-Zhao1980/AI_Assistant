# CCN 1.0.3 直接定位修复 · 实测报告（2026-12-03）

本次针对用户实机反馈：结构化目录已取得，但点击目录时页面来回跳动且最终进入缓存预览。此版重构有效运行的导航策略，移除试探滚动；不是简单调节步长或延长超时。

| 检查 | 本次结果 |
|---|---|
| Chromium 144.0.7559.96 内存页面：实际分发脚本的新导航引擎 + MAIN 原生适配器 | 11/11 组通过 |
| v1.0.2 DOM 识别、反向容器、增量、1,000 条已挂载消息回归 | 6/6 组通过 |
| 实际分发的面板和运行时（测试用内存 Store/Bridge 桩） | 2/2 组通过 |
| 上述 19 组页面脚本异常 | 0 |
| 导航引擎、DOM/原生适配器、核心类型的独立 TypeScript strict 检查 | 通过 |
| MV3、脚本语法、Chromium UTF-8、站点权限、图标、ZIP 校验 | 通过 |
| 真实登录 ChatGPT、Windows Edge、Tampermonkey、真实页面 MAIN/ISOLATED 端到端桥接 | 未验收 |
| 完整依赖安装、全量 npm 构建、旧全套 Vitest/整站 E2E、导出样例重新生成 | 未执行；本次沿用 1.0.1 的已打包依赖进行离线静态补丁构建，旧验证及样例只作历史参考 |

## 新导航测试实证

`tests/e2e/direct-103.py` 加载成品中的实际新模块，创建合成的 committed React Fiber、原生轮次键 API 和当前只有一条消息挂载的虚拟列表。原生 API 是模拟实现，非 ChatGPT 登录页面的实际 API。测试统计插件对滚动容器的写入次数、调用的轮次键和高亮身份。

- 10,000 条结构化消息，仅一条挂载：头、中、尾、远距离及 AI 回复共五次直接跳转；每次恰好一个原生键调用，插件坐标写入 0 次；匹配精确 ID，高亮正确。
- 原生目录缺失目标、重复原生 ID、原生所有者属于其他会话：不猜坐标，不跳转。
- 原生错误挂载其他消息：不宣称成功、不二次移动，不高亮错误消息。
- 历史索引加载后定位，旧版 `scrollToMessage` 路径，隐藏时间线排除，快速连续点击取消旧任务均通过。
- 已挂载消息：唯一一次 instant 定位；已可见时 0 次位置写入。
- 唯一已确认且有实际几何尺寸的消息壳：仅一次瞬时位置写入。没有可验证壳时不移动。

原始证据：`evidence/direct-103/results.json`、`direct-test.log`、`keyed-10000.png`、`regression-dom-results.json`、`regression-ui-results.json`、`regression-*.log`、`distribution-validation.log`、`core-typecheck.log`。旧版记录保留，不将旧成绩算入本次。

执行方式（在源码目录）：`python tests/e2e/direct-103.py`、`python tests/e2e/compat-102-dom.py`、`python tests/e2e/compat-102-ui.py`。当前验证用离线构建中保留的模块命名作为测试挂接点；正常 npm/esbuild 全量构建后须使用常规测试入口或调整挂接点。环境需 Python Playwright 及 Chromium；测试中浏览器路径为 `/usr/lib/chromium/chromium`。核心类型检查命令见 `evidence/direct-103/core-typecheck.log`。

现实边界：私有原生 API 非稳定扩展 API，真实站点可能不暴露轮次键或尚未载入历史索引；无权或已删除内容不可恢复。本次测试证明新引擎不进行反复试探滚动、能够调用所模拟的原生接口，并不能证明每个真实灰度页面必定可以定位。旧原生 API 的内部动画及无法取消的页面自身动作不由扩展控制；扩展自身不发出平滑滚动或补偿滚动。
