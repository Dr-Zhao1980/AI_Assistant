# v1.1.0 数据模型、分支树与增量缓存验证

## 实现范围

本次在 v1.0.6 的数据模型与 IndexedDB 表结构上增量修改。`packages/navigation`、原生页面跳转适配器以及实际滚动/闪烁逻辑不在此模块的修改范围。`getAllPathIds`、`getPath`、`subtreeIds`、`branchLeaves` 的实现保持基线原样；新的分组和可视投影是只读视图，不替换节点 UUID，不重写原生轮次键。

### 权威拓扑

- `parent` 字段优先，包括显式 `null` 根。过期 `children` 提示不能把一个合法根错误挂到别的节点下。
- 只有确实缺少 `parent` 字段、且父节点声明没有歧义时，才用 `children` 补齐父边。
- 部分结构化记录使用 message UUID 而不是 mapping key 表示父边。解析器只使用唯一精确 UUID 别名；重名或无法确认的引用保留为待补全，不使用文字相似度或位置猜测。
- 图修复仍采用迭代算法，打断循环、保留缺失父节点标记。有效的服务端子节点顺序会保留。
- 完整结构化树上的权威父边和子边不会被局部 DOM 观察覆盖。DOM 仍可提供已确认身份的原生 turnId、当前显示信息及新观察到的消息。
- 完整树和已有历史分支仍采用增量合并，不因一次当前分支响应删掉旧分支、收藏和备注。

### 可视分支投影和多段回复

`projectVisibleGraph(conversation, selectedIds?)` 返回 `parentById`、`childrenById`、`roots`、`leaves`、`branchIdByNode`。投影会跨过结构节点和未选择节点寻找最近的可视祖先，使隐藏结构节点不再导致导出页面把每条消息误判成一个新分支。共享前缀只有一份，真正分叉从各分支的实际节点 ID 开始。

`groupConversationTurns(conversation, ids?)` 只返回显示/导出分组。满足同一条已确认祖链，并有相同 `turnId`、相同显式回复分组，或公开 `commentary → final` 证据时，才合并连续 AI 片段。不同的重生成兄弟节点不会合并。每个分组仍保留完整 `nodeIds` 和 `messageIds`，供原有跳转引擎精确定位。

仅明确用于公开显示的 `reasoning_recap` 会附到后续可见答案的 `reasoning` 字段。隐藏指令、私密 `analysis`、隐藏 recap 和内部工具正文仍不保留。普通可见 commentary 正文不会丢弃。

## IndexedDB 兼容与性能

数据库名称、版本 `2`、六张表和所有主键/索引不变。新版本增加的是消息记录上的可选 `hash` 属性，而不是数据库升级。会话元数据还增加可选 `visibleLeafIds`，用于正确统计隐藏结构尾节点前的可视末端。旧数据首次增量写入或执行整理时按有界批次读取一次补齐该索引；正文更新不会重新遍历整棵树。旧记录没有新属性也能直接读取；旧版收藏、标签、备注、修订、设置和跨账号隔离语义继续保留。

### 节点写入

1. 按传入的变更节点 ID，最多每批读取 256 个旧节点。
2. 合并已有注释、完整正文和正确拓扑；防止晚到的标签页覆盖更新的本地备注。
3. 比较正文、公开 recap、关系、状态、附件和注释等字段。正文会实际比较，不能以相同哈希掩盖不同内容。
4. 稀疏新增或移动节点时，补齐实际受影响父节点的 children；根据最近可视祖先增量更新末端索引，隐藏结构尾节点不再漏计分支。
5. 只有确实变化的节点才计算新指纹、UTF-8 序列化体积和执行 `put`。完全相同的节点不克隆、不做节点 JSON 序列化、不再次写入。
6. 完成答案的历史版本继续以既有主键去重保存。

节点指纹用于一致性检查，不作为消息身份或安全认证标识。新记录读取时会校验指纹；发现正文损坏会报告错误，整理操作不会默默把损坏记录重新标记成正常。

### 长会话读取

读取使用原主键范围，每批最多 512 条 `getAll`。不会先分配一个包含整个会话全部存储行的大数组，再建立另一份节点映射；也避免逐消息游标事件在万级记录下的调度开销。完整导航模型仍需在内存中保存当前会话的节点，不能把这一优化解释为完全不占用长对话内存。

### 缓存管理接口

| 接口 | 行为 |
| --- | --- |
| `listConversations(scope)` | 返回各会话逻辑字节数 `bytes`，不读取所有正文 |
| `stats(scope)` | 汇总会话数、可视消息数、分支数、正文与修订的逻辑字节数；`revisionBytes` 单列修订体积 |
| `deleteConversation(scope, id)` | 只删除当前账号下所选会话；既有 tombstone 防止在途旧请求把它恢复 |
| `compact(scope)` | 无损整理父子关系、旧记录指纹和字节统计，不删除正文、收藏、备注或历史修订 |
| `exportCompressedBackup(scope)` | 按会话和修订流式生成标准 gzip 数据，包装为可移植 JSON envelope |
| `importBackup(envelope, scope)` | 直接恢复压缩备份，覆盖导入中的账号命名空间，并保留备份版本 1 兼容性 |

统计的字节数是节点/修订 UTF-8 数据量，不是浏览器实际分配的数据库文件大小。IndexedDB 的物理压缩由浏览器管理；“整理缓存索引”不会承诺立即缩小磁盘文件。

压缩备份限制解压后数据不超过 256 MB，验证 envelope 与 gzip 声明的长度，再分配固定上限的解压缓冲区。备份中不保存浏览器身份、会话令牌或原账号 scope。压缩数据是标准 gzip，JSON envelope 的 `data` 为 Base64；无需服务器参与。

## 实际验证

测试数据全部是合成内容，未在报告或样例中包含用户的真实对话。

### 自动化单元与回归

- 原有 core/storage/import 回归：**48/48 通过**。
- 新增分支投影、拓扑保护、增量缓存和分组 UI 回归：**28/28 通过**。
- 类型检查：`tsc --noEmit` 通过（交付总报告应以最终集成后的最新结果为准）。
- 新测试涵盖明确根、歧义父边、精确 UUID 别名、DOM 错边、结构节点投影、真正分叉、AI 分段聚合、公开摘要与私密分析隔离、同长度附件变更、旧版无 hash 数据、零重复写入、1 节点增量、伪造/碰撞哈希、跨标签页注释、压缩恢复、损坏检测、按账号删除及万级会话。

JSON 原始结果：`evidence/data110/baseline-regression-report.json`、`evidence/data110/data110-unit-report.json`。

### 原生 Chromium IndexedDB

在 **Chromium 158.0.8127.0**、独立合成域名的真实 IndexedDB 上，通过 **13/13 断言**，页面异常为 0。此测试不依赖 fake-indexeddb。

首先用 **未修改的 v1.0.6 ConversationStore 源码** 创建数据库并写入 30 条消息、收藏、中文备注与深色偏好；随后由 v1.1.0 打开同一个数据库，确认数据与设置保留，数据库版本仍为 2。整理后 30 条旧消息得到新指纹，内容未删除。

随后测试 10,000 条消息：

| 操作 | 本次耗时 | 消息行写入 | 节点序列化字节 |
| --- | ---: | ---: | ---: |
| 首次保存 | 892.1 ms | 10,000 | 7,653,918 |
| 完全相同的整树再次扫描 | 615.7 ms | **0** | **0** |
| 完整读取并验证 | 501.2 ms | 0 | 不适用 |
| 整树中只有 1 条正文变更 | 751.1 ms | **1** | **786** |

这些时间是本环境一次实测，受硬件、正文长度与浏览器调度影响，不构成所有电脑上的速度保证。读取的单批上限实测为 512，未出现对 messages 表的无界全量读取。附带 JS 堆快照包含测试夹具和其他对象，不作为孤立的内存分配性能结论。

原始报告：`evidence/data110/native-indexeddb-report.json`。真实生成的备份样例：`CCN-110-cache-sample.json`、`CCN-110-cache-sample.compressed.json`。已在真实 IndexedDB 上将该压缩样例恢复到新的账号命名空间，并验证中文备注和公开 recap。

此处证明数据库、分支数据处理与合成场景，不代表已在真实登录账号中验证 ChatGPT 未公开接口或 Edge UI。

## 重跑

在完整源码目录安装锁定依赖后运行：

```bash
node node_modules/vitest/vitest.mjs run tests/unit/core.test.ts tests/unit/storage.test.ts tests/unit/import.test.ts
node node_modules/vitest/vitest.mjs run --config tests/data110/vitest.config.mts
node tests/data110/browser.mjs
```

原生数据库测试支持 `CCN_CHROMIUM_PATH`（兼容 `CCN_CHROMIUM`）指定 Chromium/Edge 可执行文件、`CCN_BASELINE_SOURCE` 指定解压后的 v1.0.6 完整源码目录。未提供可用旧源码时，报告明确标记 `baseline106CodeAvailable: false`，不虚称完成旧版本代码写入测试。

## 扩展后台 RPC 验证

新增 compact / exportCompressedBackup 的集成验证通过真实 ExtensionStore → background 消息监听器路由，底层存储方法使用可观测 mock。覆盖合法 scope、原生页面/网页内容脚本、压缩结果 JSON 序列化与实际 gzip 解码、隐私窗口 compact 拒绝、无效 scope 拒绝以及不含正文的缓存变更广播。测试发现并修复现有 RPC scope gate 未提前拒绝空字符串的问题；底层数据库原先也会拒绝空 scope，此处将检查提前到后台入口。

`npm test -- tests/integration` 最终 **19/19 通过**（其中 storage-rpc 为 7 项，新增 4 项）；页面运行时回归也包括在该结果中。JSON 结果见 `evidence/data110/integration-report.json`。此测试覆盖后台消息路由，不能替代真实 Edge 扩展安装验证。
