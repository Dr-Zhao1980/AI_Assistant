# v1.1.0 原包与不可变模块审计

## 基线来源

升级基于用户提供的 `ChatGPT-Conversation-Navigator-v1.0.6.zip` 中 `03-完整源代码`。

原包大小：12,464,527 字节。SHA-256：

`7f6aada5d3e118325d6d8dc4ada4fd8eb825c95fdec956638b495dfc99f6d834`

基线清单来自只读解包目录；审计默认只比较，不更新基线。

## 9 项导航字节审计

以下 6 个完整文件及其长度与 v1.0.6 完全一致：

- `packages/navigation/index.ts`
- `packages/adapters/native-navigation.ts`
- `packages/adapters/navigation.ts`
- `packages/adapters/bridge.ts`
- `packages/adapters/dom.ts`
- `packages/adapters/page-world.ts`

另有 `packages/ui/runtime.ts` 的 3 个完整保护块：引擎构造、navigate/resume/boundary/cancel 动作、原生分支切换方法。

主引擎 SHA-256：

`b364589ba1a718fe923361c006659090a5830a3b2ca415f6386dc77fa4146eef`

原生适配器 SHA-256：

`daf3e33c8975fa34b384d50287fee2a691b226784c821e8b2992f7ed5adaa44f`

完整报告 `evidence/v110/navigation-audit.json` 包含每项原版和新版的 SHA-256，9 项均为 `unchanged: true`。覆盖原生轮次键、UUID 映射、历史索引预加载、零试探性滚动、身份校验、安全区瞬时对齐、薄荷闪烁及取消。

## 顶层弹窗

`packages/ui/final-presentation.ts` 的 `dialog()` 与 `closeModal()` 两个方法逐字节保留。原生 `<dialog>` 继续调用 `showModal()`，新主题只改变样式。两项 SHA 对比见 `evidence/v110/dialog-audit.json`。

## 新功能边界

扫描与资源读取位于新建的 `packages/scan`，在旧 page observer 前捕获原生 fetch。扫描响应走独立管道，不假装页面切换会话；补齐当前会话时保留活动路径和阅读位置。

三模式 UI 分发原有 navigate 动作。合并 AI 多段消息只改变展示，保留原始 UUID 与父边；切换时间轴的绘制窗口不属于主对话定位。

IndexedDB 仍使用原名称、版本 2、对象仓库与主键，哈希和可视叶索引为可选字段，旧行无需清库迁移。真实旧版写入后的升级读取证据见 `DATA_110.md`。

## 复跑

```bash
node scripts/audit-navigation-110.mjs
node scripts/audit-dialog-110.mjs
node tests/e2e/navigation-110.mjs
```

正常开发不应使用 `--record-baseline`。同一浏览器回归套件对只读 v1.0.6 与新版分别运行 14 个场景，均通过。旧版遗留夹具经只读基线复现存在 8 项不匹配：导航 2 项、桥接与 runtime 模拟 5 项、原生 dialog 查询 1 项。只修测试夹具、授权会话刷新顺序及 native dialog 断言，未改导航或弹窗源代码。原版原始结果见 `evidence/scan110/baseline-106-navigation-unit.json`、`baseline-106-bridge-csp-unit.json` 和 `evidence/v110/baseline-106-ui-csp.json`。

哈希证明源码边界，执行测试证明本次场景行为；都不能保证未来 ChatGPT 私有接口永久不变。
