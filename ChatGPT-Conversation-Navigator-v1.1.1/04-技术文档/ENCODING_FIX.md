# 1.0.1 · Edge 扩展编码加载失败修复

核对日期：2026-12-03。适用问题：加载 1.0.0 的解压扩展时，Edge 针对 `content.js` 报告 UTF-8 / 文件编码错误。

**已确认根因在旧版构建产物。** 旧 `content.js` 含有两个直接写入文件的 Unicode 非字符 `U+FFFF`。它们可以通过普通 UTF-8 解码和 JavaScript 语法检查，但不符合 Chromium 扩展脚本文件加载阶段采用的字符有效性规则。1.0.1 调整构建输出并增加发布产物检查；真实 Edge 中能否顺利加载，仍需在用户的浏览器环境完成确认。

## 1. 旧产物中的证据

对原发布 `content.js` 按原始字节检查，发现：

| 位置（从 0 开始的字节偏移） | 文件中的字节 | 解码后的码点 | 所在内容 |
| ---: | --- | --- | --- |
| 387689 | `EF BF BF` | `U+FFFF` | KaTeX 的字符范围字符串 |
| 1060006 | `EF BF BF` | `U+FFFF` | DOCX 依赖使用的哨兵字符串 |

这些偏移只对应原始 1.0.0 文件，重新构建后的文件长度与位置会改变。文件中出现的是实际码点，不是由反斜杠和字母组成的源码转义 `\uFFFF`。旧文件的 SHA-256 为 `04b07744d4462532484718ea0d5935c314eb05c2aeefa31d4ddb9ae169ffad89`；旧 ZIP 内部文件与解压副本一致。原始记录见源码 `evidence/encoding-regression.json`，其中也记录了同样受影响的 `sidepanel.js`。

Chromium 的静态内容脚本校验路径是 `ContentScriptsHandler::Validate` → `script_parsing::ValidateFileSources` → `IsScriptValid` → `base::IsStringUTF8`。该实现除了检查字节序列，还通过 `IsValidCharacter` 拒绝 Unicode 非字符：`U+FDD0`–`U+FDEF` 及每个 Unicode 平面末尾的 `xxFFFE`、`xxFFFF`。`U+FFFF` 因而被拒绝。这里的“不是 UTF-8”错误提示比“UTF-8 字节能否解码”的含义更严格。官方实现入口见文末固定版本源码链接。

旧构建显式设置了 esbuild 的 `charset: 'utf8'`，将依赖字符串中的相应转义写成了实际字符。根因不需要通过改变会话数据或删除数学、Word 功能来处理。

## 2. 原来的检查为什么没有拦截

原发布检查包含 `node --check`、Manifest 路径与权限校验，也执行了合成页面中的脚本流程。这些检查覆盖 JavaScript 语法、文件结构及脚本执行，但没有覆盖扩展文件加载器的非字符拒绝规则。

Node 能解析某段 JavaScript，不能据此推出 Edge 的扩展加载器会接受这份文件。直接把脚本注入测试页面，也不会经过完全相同的扩展文件加载路径。此前无头环境未完成真实解压扩展加载验收；这项缺口已经记录，本次用户安装失败进一步暴露了发布检查中的具体遗漏。

## 3. 1.0.1 的修复

1. 构建输出改为 `charset: 'ascii'`，让适用的字符串内容以 JavaScript Unicode 转义写入文件。运行时仍会得到库所需的字符，中文界面、数学排版和 DOCX 语义保持原有行为。
2. 对最终分发脚本及扩展中的 JSON、HTML、CSS、SVG 增加严格 UTF-8 解码与 Unicode 非字符扫描，检查的是构建后的文件字节和解码码点。发现不合规产物即阻止分发检查通过。
3. 保留 JavaScript 语法、Manifest、文件引用和许可等原有检查，并重新构建扩展与独立油猴脚本，版本统一为 `1.0.1`。

例如，源码文件中由 ASCII 字节组成的 `\uFFFF` 转义可在 JavaScript 执行时恢复为哨兵值，不需要将 `EF BF BF` 直接保存在扩展脚本文件中。

只设置 `charset` 仍不足以形成完整保证。esbuild 官方文档明确列出正则表达式、注释等处理边界，因此本次还检查每个实际生成的脚本，而不把构建参数本身当作验收结果。新 `content.js` 仍包含合法的非 ASCII 内容，不能将其描述为“全部文件纯 ASCII”。检查应针对 Chromium 拒绝的非字符，不能把“文件里有中文”视为错误。官方测试也明确允许 UTF-8 BOM 和 NUL；它们不是本次故障原因。

## 4. 安装或更新 1.0.1

### 之前加载失败，尚未成功安装

1. 完整解压修复版压缩包到一个固定文件夹。
2. 在 Edge 地址栏打开 `edge://extensions`，开启「开发人员模式」。
3. 点击「加载解压缩的扩展」，选择新包中的 `01-Edge浏览器扩展`。所选目录内应直接看到 `manifest.json` 和 `content.js`。
4. 检查扩展卡片显示版本 `1.0.1`，然后打开或刷新 ChatGPT 标签页。

### 已有可用旧版，希望保留本地缓存

1. 如果旧版仍能打开，先从缓存管理导出 JSON / ZIP 备份。
2. 将修复版 `01-Edge浏览器扩展` 的完整内容替换到原来已经加载的同一个目录，避免新旧文件混用。
3. 在 `edge://extensions` 点击该扩展卡片的刷新按钮，确认版本变为 `1.0.1`，再刷新 ChatGPT 标签页。

保留原加载目录有助于保持原扩展身份；更换目录或移除后重新安装可能影响本地扩展资料的访问，因此已有重要缓存时先备份。油猴版用户则在 Tampermonkey 中用修复版完整脚本更新原条目，并确认版本为 `1.0.1`。普通使用者不需要 Node.js，也不需要手动修改 `content.js`。

## 5. 验证范围与复现

本次已经实际执行以下编码专项检查：

- 新增的分发检查用于旧产物时，准确拒绝 `content.js`，报告 `U+FFFF` 位于字节偏移 `387689`，复现了原检查遗漏。
- 1.0.1 重新构建并通过分发检查；被扫描的扩展文本和独立油猴脚本均为有效 UTF-8，`unicodeNoncharacters` 为 `0`。
- 本次验证的新版 `content.js` 为 **1,164,381 字节**，SHA-256 为 `828442f3eb1b493dac0859e5d317c7a84e7d63d72a8b0ebde6c9296b37e10dc6`。

专项前后对比记录位于源码 `evidence/encoding-regression.json` 与 `evidence/distribution-validation.json`。完整测试状态以随包 `TEST_REPORT.md` 为准；这里不将编码检查与浏览器安装验收合并为同一结论。

**真实 Windows / macOS Edge 的扩展加载和已登录 ChatGPT 页面仍需用户环境验证。** 本地静态检查或 Chromium 合成页面测试不等同于在用户的 Edge 中安装成功。如果修复版仍报错，记录扩展卡片显示的版本、完整错误文字和所指文件名，可进一步区分是否选到了旧目录或存在另一项加载问题。

开发者可在完整源码目录复现构建与分发检查：

```bash
npm ci
npm run build
npm run verify:dist
```

## 6. 官方依据

- [esbuild Charset 文档](https://esbuild.github.io/api/#charset)：默认转义策略、`utf8` 选项，以及正则表达式和注释的边界。
- [Chromium 146.0.7643.1 静态内容脚本 Manifest 校验](https://raw.githubusercontent.com/chromium/chromium/146.0.7643.1/extensions/common/manifest_handlers/content_scripts_handler.cc)：`ContentScriptsHandler::Validate` 调用 `ValidateFileSources`。
- [同版本内容脚本文件校验](https://raw.githubusercontent.com/chromium/chromium/146.0.7643.1/extensions/common/utils/content_script_utils.cc)：`ValidateFileSources`、`IsScriptValid` 及对 `base::IsStringUTF8` 的调用。
- [同版本字符有效性实现](https://raw.githubusercontent.com/chromium/chromium/146.0.7643.1/base/strings/utf_string_conversion_utils.h)：`IsValidCharacter` 与非字符判定。
- [同版本官方 UTF-8 测试](https://raw.githubusercontent.com/chromium/chromium/146.0.7643.1/base/strings/string_util_unittest.cc)：正常字符、BOM、NUL，以及 `TestNoncharacters` 的不同校验预期。

这里引用 Chromium 代码用于解释共同内核的文件检查机制，没有把某个 Chromium 源码版本当作用户当前 Edge 的确切版本。
