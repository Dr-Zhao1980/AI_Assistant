# 隐私、安全与本地数据边界

## 默认行为

CCN 不建立服务器，不上传对话、不埋点、不调用 AI 服务，不要求 API Key。它不读取、持久化或导出 Cookie、Authorization Header、登录 Token。页面正常响应中的用户标识仅用于生成隔离指纹；诊断与导出会去掉账号资料区标识。

捕获的会话在边界立即进行结构化投影。system/developer、隐藏分析/推理、非公开工具调用等正文不会进入本地消息库或导出。隐藏祖先只保留维持父链所需的空结构节点。DOM 只观察用户和 assistant 可见消息区。

自动同步范围为当前页面已收到的同源会话响应。可选手动重新同步仅请求当前 conversation ID；没有自动枚举其他对话、读取跨账号数据或绕过登录的路径。请求失败会保留已有数据并降级。

## MAIN / ISOLATED 边界

页面 postMessage token 是关联标识，不是能对宿主页面保密的认证凭据。宿主页面可以观察自己的消息，也可能伪造 DOM。不能因为携带 token 就把消息当作可信特权命令。

实际约束包括：相同 window 和 origin、固定消息类型、ID 与数量/大小校验、对输入重新解析、请求起点路由与身份世代、取消控制和限制同时在途任务。页面桥接不提供数据库读写、删除、下载或任意 fetch 的 RPC。原生导航只接收当前会话与目标 ID。

扩展后台校验 `sender.id`，只接受自身扩展页面或匹配 ChatGPT 域名的 content script，操作使用固定允许列表；来自 content script 的请求再做数据结构和资料区检查。没有 `externally_connectable` 或 web-accessible 缓存端点。

## 账号与工作区

自动指纹来自页面正常使用的账号标识和工作区选择信息，不保存原始身份凭据。每个会话/消息/版本/设置键都有自己的资料区边界。身份改变会取消旧工作并隔离旧内存；未知起点响应不会事后自动归属新账号。

如果正常页面请求无法确认身份，界面会明确显示当前标签页暂存。用户可以显式命名一个独立资料区做本地归档；这种手动资料区是用户指定的分类，不应假定名称证明服务端身份。没有账号绑定证据时，重开页面不会自动展示可能属于之前账号的手动缓存。需要时由用户重新选择资料区或导入备份。

临时聊天默认仅内存。Edge 隐私窗口不进行持久化写入。油猴环境缺少可靠的通用无痕检测 API，不能对所有管理器宣称能够自动判断隐私模式；建议在管理器中禁止该脚本在隐私窗口运行，或关闭持久化。此边界在兼容性文档中明确列出。

## 本地数据库并非加密保险箱

Edge 数据位于扩展来源 IndexedDB；油猴数据位于站点来源 IndexedDB。后者具备同源可见性，站点代码具有理论上的读写能力。两个版本都没有额外实现应用层加密。系统账户可读的浏览器配置、明文导出和备份应按普通个人文档保护。

用户点击清理只影响插件缓存，不会删除 ChatGPT 服务端对话。扩展卸载、浏览器数据清除、磁盘故障也可能删除本地数据。建议定期导出 JSON 备份。写入异常只报告错误代码，不把正文或原始服务端响应写到控制台或诊断文件。

## 导入与导出

- 导入 JSON 必须经过结构、节点数、文本大小、循环关系、角色与 URL 校验，`__proto__` 等不作为有效节点键。
- ZIP 只提取明确支持的 JSON 名称，限制输入文件、条目和解压总量；不把压缩包路径写到任意文件系统位置。
- Markdown 原始 HTML 被转义；HTML 导出生成安全内容。SVG 文本通过 XML 转义；代码块不会当作脚本执行。
- 链接限制协议；带凭据、可疑令牌查询参数或脚本协议的附件 URL 不持久化。失效或无法读取的资源明确标记。
- 可选资源下载由用户勾选触发，限制 HTTPS 主机、数量、文件类型、大小和时间，使用 `credentials: 'omit'`。不从网页复制身份 Header，不转发认证令牌。
- 诊断只有版本、浏览器、计数、能力、策略、用时和错误代码。完整 JSON 备份仍包含用户主动保存的正文，导出前应理解这一点。

## 已执行与未执行

本项目执行了恶意 HTML/URL、隐藏正文排除、循环图、账号隔离、晚响应、取消、ZIP 和真实 OOXML 等自动化测试。具体结果以 `TEST_REPORT.md` 为准。没有第三方渗透测试或扩展商店审核；不要把本报告描述成外部认证。

安全设计依据：[Chromium Stay secure](https://developer.chrome.com/docs/extensions/develop/security-privacy/stay-secure)、[Content script message security](https://developer.chrome.com/docs/extensions/develop/concepts/messaging#security-considerations)、[Chrome Storage and cookies](https://developer.chrome.com/docs/extensions/develop/concepts/storage-and-cookies)。核对：2026-12-03。
