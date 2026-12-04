> v1.0.4 更新以 NAVIGATION_FIX_104.md 与 TEST_REPORT.md 为准；下文为原设计与历史说明。

# 本地存储、增量事务与数据迁移

实现：`packages/storage/index.ts`。Edge 的跨上下文调用使用 `packages/storage/port.ts`；浏览器原生 IndexedDB 与 Node 测试环境使用同一事务实现。

## 1. 存储位置和隔离

L1 是运行时少量活跃会话和可重建索引。核心提供有容量限制的 `LRUCache`。L2 是 IndexedDB。L3 是显式下载的 CCN JSON/ZIP 备份。

Edge 将 IndexedDB 放在扩展源，由 service worker 接受经过验证的稀疏增量；ChatGPT 页面不能直接打开这个扩展数据库。油猴版本使用自身运行环境能够访问的 IndexedDB，并通过独立命名空间防止覆盖其他脚本的库；它不能获得扩展源隔离带来的相同安全边界，需在 COMPATIBILITY/SECURITY 文档中了解差异。

所有会话、消息、版本和删除状态都带 scope。scope 是运行时确认的账户与工作区组合，本模块拒绝空 scope。导入时必须由用户当前选择的范围重新指定 scope，备份里的原 scope 不被信任。搜索索引实例也必须在 scope 改变时清空或替换。

临时聊天默认不写数据库：`conversation.temporary` 为 true 时 `saveDelta` 直接返回。是否禁用采集、仅保留目录、私人浏览不落盘等由运行时在提交前执行；数据库本身不负责探测浏览器账号和隐私模式。

## 2. 数据表

当前数据库版本为 2，库名默认为 `ccn-local-v1`（名称不是 schema 版本）。

| 表 | 主键 | 用途与索引 |
| --- | --- | --- |
| conversations | scope + id | 标题、当前末端、可见路径、完整度、同步序号、阅读位置、最近节点、跨会话链接；byScope/byUpdatedAt |
| messages | scope + conversationId + id | 一条节点一行，正文、父子关系、附件元数据、本地标注；byConversation/byScope |
| message_revisions | scope + conversationId + nodeId + contentHash | 已完成正文的旧版本，幂等去重；byMessage/byConversation/byScope |
| settings | key | 插件设置；不存凭据 |
| tombstones | scope + id | 指定会话或整个 scope 的清除时间屏障，阻止在途旧写入复活缓存 |
| event_log | 自增 ID | 仅 scope、会话 ID、操作类型、变化数量和时间；不含正文或资源 URL |

收藏、备注、标签、附件放在对应节点中；分支由父子关系推导，避免维护第二份可能不一致的分支树。全文索引从已授权缓存重建，不把反向索引存为第二份正文。导航位置保存在会话元数据。这个设计比任务书建议的十余个独立表更轻量。

## 3. 增量保存与竞争处理

运行时按节流批次提交 `saveDelta(conversation, changedNodeIds, revisions)`。一个 `readwrite` 事务内完成：

1. 读取现有会话元数据与清除屏障。
2. 如果提交请求早于清除屏障，忽略该旧写入。
3. 仅读取、合并、写入 changedNodeIds 对应的消息行；首次存入会话时写入全部节点。
4. 合并不同标签页的子节点集合，保留双方新发现的分支；更旧请求不得覆盖较新的当前末端和正文。
5. 按独立 annotationsUpdatedAt 比较本地标注，即使后续服务端正文到达，也不会清空较新的备注/收藏。
6. 写入按 contentHash 去重的已完成历史正文、会话元数据和无正文事件日志。
7. 事务成功后发送 BroadcastChannel 元数据通知，让其他标签页按需刷新。

一个消息写入失败会中止整个事务，不会留下“头指针已推进但消息未写完”的半状态。错误向调用方抛出，由 UI 提示；不把失败当成已缓存。数据库操作短暂唤醒 service worker，核心持久性不依赖 worker 永久在线。

跨标签页通知包含 scope、conversationId、operation、timestamp，不广播对话正文。存储服务提供 `onChange` 返回取消监听函数。标签页退出时应 `close()`。

## 4. 稀疏跨上下文通信

Edge 不需要每次把全树正文传给 service worker。它发送完整会话元数据以及变化节点。接收端使用 `parseConversationDelta` 白名单校验：与普通完整解析不同，这个函数保留引用暂未包含于稀疏载荷中的 currentNodeId/activePath。数据库从已有消息行恢复剩余数据。

这种稀疏载荷只是已有会话的一次增量，不应宣称独立完整备份。普通 JSON 导入依然通过 `parseConversation`，不会把无效引用冒充已获取正文。

## 5. 备份、导入和限制

`exportBackup(scope)` 返回 `ccn-backup/version:1`，包含该 scope 所有缓存会话和正文版本。备份的 scope 替换为 `import`，不携带账户标识和浏览器设置；不包括 Cookie、Authorization Header、登录 Token。

`importBackup(data, targetScope)` 支持 CCN 备份、单会话导出包装、官方 mapping 对象和 conversations 数组。它先验证所有会话，再写入目标 scope；不采用导入文件指定的账号。每个会话事务是原子的，多会话导入不是单个巨型原子事务：如果后续会话发生容量错误，已完成会话会保留，UI 应报告错误并允许重试。幂等主键与版本键让重试不会重复创建相同消息。

输入保护包括 200,000 节点/会话、8,000,000 字符/单条正文、256,000,000 总正文字符/会话、最多 10,000 会话/导入；这些是拒绝畸形输入的上限，不代表推荐日常使用规模。持续超长数据仍可能达到浏览器存储配额，建议定期下载备份。

过期清理由 `enforceLimits` 执行。运行时在普通保存后按 scope 最多每分钟执行一次，也在用户修改保留期或容量时执行。保留期 0 表示不按日期过期。超过容量预算时按最旧会话淘汰，当前正在写入的会话受保护；如果它单独超过预算，返回 `overBudget`，UI 保留这次快照并暂停此 scope 后续写入，提示导出或提高上限。清理会话正文与版本，不会删除 ChatGPT 服务端数据。占用统计为规范化正文/节点/版本序列化后的 UTF-8 字节估算，不能代替浏览器 `navigator.storage.estimate()` 提供的实际源占用。无正文操作日志在每次保存事务内裁剪为最近 500 条/范围，不依赖清理设置或定时器。

扩展后台对无痕 content sender 以及 `chrome.extension.inIncognitoContext` 上下文统一拒绝写入、导入、设置和清理操作。原生侧栏还检查当前附属标签页的 incognito 状态；只读预览和显式导出继续可用。后台跨标签页通知仅发送 scope、会话 ID、操作种类，不发送正文。

## 6. 升级、恢复和边界

`onupgradeneeded` 只创建缺失的表/索引，不删除现有内容。已有 v1 设置表的迁移有实际回归测试。其他标签页持有旧数据库连接时，会收到明确的关闭标签页提示；连接收到 versionchange 会主动关闭。

清除浏览器站点数据、卸载扩展、浏览器磁盘故障或用户主动清空 IndexedDB 都可能删除本地数据；只有导出的备份能在这些情况下恢复。强行关闭标签页前最后一批尚未完成的节流数据可能丢失，不能承诺 token 级持久化。已提交的事务由浏览器负责恢复，不依赖内存日志。

## 7. 实测覆盖

`tests/unit/storage.test.ts` 使用 fake-indexeddb 实际执行事务，覆盖隔离、稀疏保存、恢复、双标签页分支并集、正文与标注独立冲突顺序、版本去重、临时会话、清除屏障、导入、升级、保留期，以及注入 QuotaExceededError 时的原子回滚与重试。它验证事务逻辑，不等同于 Edge 真机磁盘、崩溃和配额实测。浏览器测试及尚待验证项见 TEST_REPORT.md。
