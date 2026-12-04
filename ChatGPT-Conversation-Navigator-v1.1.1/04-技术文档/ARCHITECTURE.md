# 架构、数据流与维护边界

## 1. 两个入口，一套业务代码

CCN 1.0.1 的导航、树结构、存储 API、搜索、导出、虚拟列表和分支图均由共享 TypeScript 包提供。Edge 入口只增加 Manifest、Service Worker、原生侧栏及工具栏；userscript 入口提供 unsafeWindow 和管理器菜单适配。构建工具为 esbuild，无运行期 CDN 或远程脚本。

UI 使用原生 DOM + Shadow DOM。没有引入 React / React Flow，是因为此处关键交互只有一个虚拟列表、一个受限规模的 SVG 分支投影和几组弹层；无需把网页的 React 实例当作自己的 UI 运行时，也不需要为了三种构建目标维护多套 CSS。

## 2. 数据流

```mermaid
flowchart TD
    A["页面已有响应"] --> B["MAIN 观察与最小化"]
    B --> C["带路由和身份世代的消息"]
    D["局部 DOM 观察"] --> E["共享模型与增量合并"]
    C --> E
    F["用户导入 JSON / ZIP"] --> G["校验与资料区绑定"]
    G --> E
    E --> H["内存与身份索引"]
    E --> I["节流持久化"]
    H --> J["目录、搜索与图"]
    H --> K["验证式导航"]
    H --> L["范围过滤与导出"]
    I --> M["扩展后台 IndexedDB"]
    I --> N["油猴站点 IndexedDB"]
```

页面观察器没有 chrome.storage、下载、打开任意 URL 或读取本地缓存的能力。它只观察同源会话相关响应，把原始 payload 立即投影成必要的可见消息与结构；隐藏正文和凭据不进入桥接消息。

数据进入共享模型后，消息内容、来源、可信度、同步状态和明确父关系保留。完整 mapping 是当前路径的结构证据；DOM 是当前已挂载窗口的观察证据。二者不是可互换的数据源。DOM 卸载不能删除本地节点。

## 3. 运行环境与存储位置

| 环境 | UI / 采集 | 数据库 | 主要边界 |
| --- | --- | --- | --- |
| Edge 网页面板 | ISOLATED content script；MAIN 仅观察与原生 API 适配 | 扩展 Service Worker 的 IndexedDB | 页面不能通过桥接查询扩展缓存或调用删除操作 |
| Edge 原生侧栏 | 扩展来源页面，共享 UI | 同一扩展 IndexedDB | 以当前 ChatGPT 标签页为目标，动作通过受限消息转发 |
| Tampermonkey | 管理器沙箱，unsafeWindow 观察正常网页请求 | ChatGPT 来源 IndexedDB | 同源页面脚本理论上可访问，不能宣传为扩展级隔离 |

Chromium 官方说明 content script 中的 Web Storage / IndexedDB 属于宿主站点，而扩展来源中的数据库由扩展页面和 Service Worker 共享。因此 Edge 版本没有直接在 content script 中创建数据库。[官方存储边界](https://developer.chrome.com/docs/extensions/develop/concepts/storage-and-cookies)。

## 4. 生命周期

初始化先进行实例占用检查、读取设置并建立页面桥接，然后恢复当前会话、挂载 UI 和局部 DOM 观察器。桥接握手只做有限次初始化重试，不长期轮询接口。

路由、账号、工作区或当前分支改变时，旧导航被取消。晚返回的数据必须通过请求起点的身份 / 路由世代检查。标签页内存中的未确认响应不能因为后来识别出账号，就自动改归该账号。停止采集与停止持久化都有独立开关。

写入使用每个会话独立的 dirty ID 集合。多个变化合并到一个批事务；流式 Token 不会触发整库重写。关闭页面时尝试提交已经排队的变化，但浏览器强制终止仍可能丢失最后一个节流窗口；备份是持久化存储以外的恢复途径。

## 5. 大数据约束

内存会话 LRU 默认保留四个会话；当前模型按 ID 查找，不按 DOM 序号查找。目录只创建可见行加少量 overscan。图布局把长的单子链压缩为摘要卡片，普通投影有节点预算，局部展开与聚焦保持可操作性。

初始 / 全历史搜索索引分批让出主线程；普通变更只索引受影响消息。数学排版、Word 和 ZIP 的大对象仍受浏览器内存限制，不能承诺任意大小文件的恒定内存。真实性能及导出样例见 `TEST_REPORT.md`、`evidence/performance.json`。

## 6. 如何跟进 ChatGPT 更新

1. 先在诊断中区分接口结构、数据来源、DOM 标识、原生目录和原生消息上下文能力。
2. DOM 标识变更优先修改 `adapters/navigation.ts` 和 `adapters/dom.ts`，保留稳定 ID 校验规则。
3. 响应 envelope 变化修改 `adapters/page-world.ts` 或 `core/index.ts` 的解析边界；不要把原始响应整个透传或落盘。
4. 原生 Fiber 变化仅修改 `adapters/native-navigation.ts`，保持能力探测、实验开关和缓存降级。
5. 增加合成回归用例后再构建两个分发物。源适配器测试通过不能替代真实登录页面验收。

API 依据：[Content scripts](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts)、[消息传递安全](https://developer.chrome.com/docs/extensions/develop/concepts/messaging)、[Edge Side Panel](https://learn.microsoft.com/microsoft-edge/extensions/developer-guide/sidebar)。核对日期：2026-12-03。
