# v1.1.0 兼容性与验证范围

## 安装产品

Edge 成品采用 Manifest V3，最低 Chromium 目标沿用原版 chrome116，权限仍是 storage、sidePanel 和 ChatGPT 两个站点。全部内容脚本经过 UTF-8 严格解码、Unicode 非字符拦截、JS 语法与 Manifest 引用检查；数学字体、许可、图标和依赖随包提供。

油猴文件为独立 IIFE，保留原名、namespace、document-start、unsafeWindow 和管理器菜单声明，没有远程脚本依赖。真实成品文件已在 Chromium 以初始注入运行，6 组冒烟测试覆盖模式持久化、完整结构、顶层弹窗、实际 CSV 下载、收藏/压缩备份和重复注入。

## 已验证

- Chromium 158.0.8127.0：合成同源接口、页面源码、真实 IndexedDB、输出文件与浏览器下载。
- 同一组 14 个原生导航场景分别测试 v1.0.6 和 v1.1.0；原引擎字节未变。
- 原 v1.0.6 存储源码实际写入 DB v2，新源码读取保留全部消息、收藏、中文备注和设置。
- 深浅主题及 1504×900、375×600、320×300、310×480 样式视口；原生顶层防遮挡、键盘、拖动和鱼眼缩放。
- 严格 Trusted Types 下 PNG、Word 图片降级、EPUB；资源 CORS 及凭据隔离。
- LibreOffice：DOCX 主样例 2 页和图片公式样例 1 页真实渲染；Chromium：PDF 样例 2 页。

## 本环境未通过或未执行

| 项目 | 实际情况 |
|---|---|
| 解压 MV3 实装 | 可用无头 Chromium 在 12 秒内未出现扩展 service worker，状态 blocked，后续扩展运行项 not-run；不列为成功 |
| Windows Edge + 登录 ChatGPT | 环境没有可用的完整 Edge 或真实登录页面，未执行联合验收 |
| Tampermonkey 管理器 | 已测实际脚本文件，未在管理器真实沙箱中安装验收 |
| Microsoft Word | OOXML/OMML 和 LibreOffice 实渲通过，未在 Windows Word UI 验证 |
| XeLaTeX 编译 | 已尝试执行，环境缺少 xelatex.fmt / 完整 ctex；只列源码结构与转义通过 |
| EPUB 阅读器 | 容器、XML、目录、资源检查通过，未运行外部 epubcheck 或每一款阅读器 |

`tests/e2e/distribution-110.mjs` 对环境阻塞默认退出 0，但报告明确 passed:false/status:blocked；设置 `CCN_REQUIRE_EXTENSION=1` 可把该阻塞作为失败门槛。worker 已启动后的断言错误始终退出非零。没有借助禁用同源/CORS 安全选项让测试通过。

## 功能边界

ChatGPT 列表、mapping、资源与原生定位是私有接口，可能按账号、工作区或灰度版本变化。扫描只读取当前已授权可访问数据；失败、重复游标、缺失节点与预算限制会标记部分完成。无法从服务端获取且此前未缓存的内容无法恢复。

时间轴保留真实刻度身份，长会话按窗口绘制；轮次合并只影响展示，不改消息 ID。核心定位不做试探性滚动。已确认目标后原版的一次 instant 安全区对齐仍保留。

压缩功能生成 gzip 备份，不宣称压缩浏览器实际磁盘页。PDF 需要用户在打印对话框另存。PNG 超大像素总量会明确要求缩小选择，不生成截断文件。公式支持遵循固定版本 KaTeX；非法原式明确显示提示。资源未取得字节会列入缺失清单。公开思考摘要只来自已有字段。

覆盖升级保留原目录、扩展 ID 和浏览器配置文件。新装到不同路径或换安装形态，需要显式备份/导入。
