#!/usr/bin/env python3
"""Summarize actual v1.1.0 evidence. Never substitutes missing test runs."""
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
def load(name):
    return json.loads((ROOT / name).read_text(encoding="utf-8"))
unit = load("evidence/v110/unit-integration.json")
nav = load("evidence/v110/navigation-audit.json")
dialog = load("evidence/v110/dialog-audit.json")
ui = load("evidence/workspace110/browser/results.json")
scan = load("evidence/scan110/browser/results.json")
resources = load("evidence/scan110/resources-browser/results.json")
navigation = load("evidence/nav110/v110/results.json")
baseline = load("evidence/nav110/baseline-v106/results.json")
db = load("evidence/data110/native-indexeddb-report.json")
exports = load("evidence/export110/browser-results.json")
assets = load("evidence/export110/resources-results.json")
shipped = load("evidence/v110/shipped-userscript/results.json")
distribution = load("evidence/v110/distribution-browser/results.json")
render = load("evidence/v110/document-render-report.json")
build = load("evidence/distribution-validation.json")

assert unit["success"] and unit["numFailedTests"] == 0 and unit["numPendingTests"] == 0
assert nav["passed"] and dialog["passed"]
for report in [ui, scan, resources, navigation, baseline, shipped]:
    assert report["passed"] and not report.get("pageErrors") and all(c["status"] == "passed" for c in report["checks"])
assert db["baseline106CodeAvailable"] and all(c["passed"] for c in db["assertions"]) and not db["pageErrors"]
assert all(c["status"] == "passed" for c in exports["results"]) and not exports["pageErrors"]
assert assets["status"] == "passed" and assets["unmodified"]
assert render["passed"] and build["chromiumUtf8"] == "passed"
assert distribution["status"] in ["passed", "blocked"]
bundle = ROOT / "dist/userscript/ChatGPT-Conversation-Navigator.user.js"
assert hashlib.sha256(bundle.read_bytes()).hexdigest() == shipped["bundleSha256"], "Built userscript changed after its browser test"
counts = {
    "unitAndIntegration": unit["numPassedTests"],
    "testFiles": len(unit["testResults"]),
    "navigationHashes": len(nav["checks"]),
    "dialogHashes": len(dialog["checks"]),
    "shippedUserscript": len(shipped["checks"]),
    "ui": len(ui["checks"]),
    "scan": len(scan["checks"]),
    "resourceBridge": len(resources["checks"]),
    "navigation": len(navigation["checks"]),
    "nativeIndexedDB": len(db["assertions"]),
    "exportBrowser": len(exports["results"]),
    "selectedResourceCapture": 1,
    "baselineNavigationComparison": len(baseline["checks"]),
}
browser_total = sum(counts[k] for k in ["shippedUserscript", "ui", "scan", "resourceBridge", "navigation", "nativeIndexedDB", "exportBrowser", "selectedResourceCapture"])
summary = {"version": "1.1.0", "counts": counts, "browserChecks": browser_total, "browser": ui["browser"], "automatedGatesPassed": True, "actualMV3Load": distribution["status"], "realEdgeValidated": False, "realLoggedInChatGPTValidated": False, "xelatexCompiled": False, "bundleSha256": shipped["bundleSha256"], "navigationBaselineArchiveSha256": nav["baselineArchiveSha256"]}
(ROOT / "evidence/v110/release-validation.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
timings = db["timings"]
report = f"""# ChatGPT Conversation Navigator v1.1.0 测试报告

报告日期：2026-12-04。基线为用户提供的 v1.0.6，测试和生成文件均来自本次工作源码。测试材料为合成对话；真实上传长文只保留匿名统计，不包含全文或消息 ID。

## 结果总览

**统一单元与集成 {counts['unitAndIntegration']}/{counts['unitAndIntegration']} 通过，{counts['testFiles']} 个测试文件，失败 0、跳过 0。** 不把各子模块的独立运行重复相加。

浏览器、原生 IndexedDB 与实际导出检查合计 **{browser_total}/{browser_total} 项通过**。原 v1.0.6 的 14 项导航对照另行记录，不计入新版通过总数。

| 验证组 | 实际结果 | 证据（完整源码目录下） |
|---|---:|---|
| 类型检查 | 通过 | evidence/v110/typecheck.log |
| 统一单元与集成 | {counts['unitAndIntegration']}/{counts['unitAndIntegration']} | evidence/v110/unit-integration.json |
| 不可变导航源码 | 9/9 SHA-256 相同 | evidence/v110/navigation-audit.json |
| 原生顶层弹窗方法 | 2/2 SHA-256 相同 | evidence/v110/dialog-audit.json |
| 最终 user.js 成品运行 | {counts['shippedUserscript']}/{counts['shippedUserscript']} | evidence/v110/shipped-userscript/results.json |
| 三模式、时间轴与响应式 | {counts['ui']}/{counts['ui']} | evidence/workspace110/browser/results.json |
| 手动扫描按钮、页面与 IndexedDB | {counts['scan']}/{counts['scan']} | evidence/scan110/browser/results.json |
| 资源解析与真实 CORS | {counts['resourceBridge']}/{counts['resourceBridge']} | evidence/scan110/resources-browser/results.json |
| 原生定位行为 | {counts['navigation']}/{counts['navigation']} | evidence/nav110/v110/results.json |
| 原生 IndexedDB | {counts['nativeIndexedDB']}/{counts['nativeIndexedDB']} | evidence/data110/native-indexeddb-report.json |
| 导出浏览器、CSP 与文件 | {counts['exportBrowser']}/{counts['exportBrowser']} | evidence/export110/browser-results.json |
| 精确消息图片/Canvas 打包 | 通过 | evidence/export110/resources-results.json |
| DOCX、PDF 实渲 | 主 DOCX 2 页、图片公式 DOCX 1 页、PDF 2 页 | evidence/v110/document-render-report.json |
| 分发编码、脚本、Manifest、许可 | 通过 | evidence/distribution-validation.json |
| 实际 MV3 解压加载 | **{distribution['status']}，未计为通过** | evidence/v110/distribution-browser/results.json |

## 1. 核心保护审计

原包 SHA-256 为 `{nav['baselineArchiveSha256']}`。6 个导航/适配文件和 runtime 的 3 个保护块逐字节保持 v1.0.6 原状。`turnListApi.scrollToKey`、精确 UUID→原生键、原生历史预加载、零试探性滚动、确认身份后的 instant 安全区对齐和薄荷闪烁均在这些保护范围内。

原生 `dialog()` 与 `closeModal()` 两个方法也逐字节不变。浏览器测试检查 `:modal`，在页面插入最高 z-index 遮挡后仍命中弹窗。UTF-8 检查对实际成品执行，所有分发脚本中的 Unicode 非字符数量为 0。

完整导航浏览器回归对新版和只读原版各执行 14 项，均通过。统一测试时发现旧版遗留夹具中的 8 个不匹配项，已在不可变原版同依赖下复现：导航 2、桥接/runtime 模拟 5、native dialog 查询 1。仅修夹具和断言，并新增授权确认阶段切路由拒绝测试，没有为通过测试改变保护源码。基线原始失败报告保留，详见 BASELINE_AUDIT_110.md。

## 2. 全局扫描与分支

扫描测试覆盖普通历史、归档、项目、offset/cursor、分页 mapping、隐藏分支、重复游标、缺失父子引用、429/503 退避、取消、路由/账号/工作区变化与逐会话 ACK 背压。

真实 Chromium 用手动按钮启动扫描，结果写入实际 IndexedDB；合成备份包含五个会话，并保留收藏、备注和旧分支。当前活动路径不被扫描返回的隐藏分支切换。局部 DOM 与迟到部分响应不能覆盖已获取完整树。

拓扑采用 parent 权威、children 仅补确定缺失关系；可视投影跨越 structural 节点。HTML 分支选择器按真正的可见叶生成，不再将每一条消息误标成分支。AI 多段分组保留每个原始 ID，不合并再生成兄弟节点。

## 3. 数学、中文与导出文件

实际生成 16 种文件，加 PDF 打印为 17 个界面入口。样例包括四种数学分隔符、中文、emoji、表格、代码、分支、公开摘要、矩阵、积分及上横线。

- **PDF**：真实 Chromium 输出 2 页，6 个 KaTeX 公式、0 个样例 math-fallback，数学字体内嵌。两页均实际读图；PDF 的第二页保留思考摘要和分支末尾。
- **Word**：样例含 6 个原生 OMML，所有 XML 严格可解析。实际渲染中发现的字体缺失导致中文消失与 bar 误作重音问题已修复。最终 2 页逐页读图且提取文本核对中文；复杂公式透明 PNG 兼容样例另行渲染 1 页。数学、代码、中文完整，未宣称在 Microsoft Word UI 中验收。
- **PNG**：实际生成 1920×13036 长图，跨多个 Canvas 分块流式编码；已读图核对末尾，正文无截断。只操作离屏导出视图，不移动 ChatGPT 页面。
- **TeX**：生成 UTF-8 文件，含 ctexart、amsmath、amssymb、listings 等；正文/代码转义与数学保留测试通过。已尝试编译，但本机缺少 xelatex.fmt，因此不计为编译通过。
- **CSV/XLSX**：BOM/引号、文本单元格、分支/角色/时间/公开思考/正文均检查；长中文与 emoji 通过分段后逐字复原验证。实际成品 UI 下载 CSV 另有验收。
- **EPUB**：首 mimetype 未压缩、OPF/XHTML/NCX 可解析、目录和字体引用成立。未使用外部阅读器或 epubcheck。
- **Obsidian/Notion**：Frontmatter、折叠摘要、资源 ZIP 实际生成；选中消息内 1 张图和 1 个 Canvas 形成 2 张 PNG，排除未选消息，缓存不变、scrollY 不变。

严格 Trusted Types 下 PNG、Word 图片兼容路径与 EPUB 均实际成功。受控 DOM 构建保留 SVG viewBox/preserveAspectRatio 大小写，不要求放松站点策略。

930,495 字节的用户长文仅用于内部匿名压力核对：2,159 块级、2,412 行内公式；2,888 个去重公式中 2,875 可转 OMML、8 走图片兼容、5 为原式语法或 KaTeX 支持问题。报告保留计数，未将非法原式宣称为可成功渲染。

## 4. 旧数据兼容与性能

由未修改的 v1.0.6 存储源码实际写入旧 DB v2，新版打开同库，30 条消息、收藏、中文备注和设置完整保留，数据库版本仍为 2。新增字段为可选元数据，不清库迁移。

| 10,000 节点原生 IndexedDB 实测 | 结果 |
|---|---:|
| 首次写入 | {timings['initialWriteMs']:.1f} ms |
| 重复保存完整树 | {timings['identicalScanMs']:.1f} ms，消息写入 0，节点序列化 0 字节 |
| 读取完整会话 | {timings['readMs']:.1f} ms，单批最多 512 行 |
| 整树仅 1 节点正文变化 | {timings['oneChangeMs']:.1f} ms，消息写入 1 行 |

这些是单次合成环境实测，不是所有设备的性能保证。缓存哈希先筛选，再比较实际语义字段，不能仅靠碰撞概率决定删除或覆盖内容。压缩备份经原入口恢复，中文备注与公开摘要保留。隐藏结构尾节点和稀疏增量的分支数量有专门回归。

## 5. 三模式与视觉核验

20 组浏览器用例覆盖模式持久化、胶囊拖动、快捷键、预览收藏、精确跳转、当前视口刻度、主题和减少动画偏好，以及 4 种尺寸×深浅主题。

万条消息实际绘制 91 个刻度。轨道滚轮 scrollY 保持 77→77；点击刻度调用原导航一次，verified、attempts=0，位置操作为 instant。鱼眼帧时与 LayoutCount 详见 UI_110_TEST_REPORT.md，纯缩放阶段 LayoutCount 增量 0。

人工视觉检查发现原截图处于 150ms 淡入动画的第一帧。正式截图已改为等待真实动画完成、两个绘制帧和稳定时间，断言 opacity=1、filter=none、运行中动画为 0，再拍摄；没有修改生产样式绕过检查。最终窄屏和深色弹窗文字、按钮清晰，顶层遮挡测试仍通过。

## 6. 环境限制和实际未执行项

可用浏览器为 Chromium {ui['browser']}，测试未关闭 Web 安全、同源/CORS 或站点隔离。启动参数仅包含容器运行所需选项。

实际加载解压 MV3 文件夹的尝试中，没有在 12 秒内启动扩展 service worker，报告为 blocked、passed:false，后续四项 not-run；不作为 Edge 安装成功证据。本机没有可用的完整 Edge/Chrome 作为第二条实装验证途径。

未完成真实登录 ChatGPT、Windows Edge、Tampermonkey 管理器、Microsoft Word、外部 EPUB 阅读器验收。TeX 未完成实际编译。未来网站接口与布局变化仍可能影响私有适配，此版本不会通过新增滚动搜索绕过原生定位边界。

## 复现与交付

在完整源码目录运行 `npm ci`、`npm run typecheck`、`npm test`、`npm run audit`、`npm run build`；安装 Playwright 浏览器后运行 `npm run test:e2e`。实际扩展尝试用 `npm run test:extension`；`CCN_REQUIRE_EXTENSION=1` 可将环境阻塞设置为硬失败门槛。导出样例用 `npm run samples`，需要 Python Playwright，详见 EXPORT_110.md。

完整源码和测试输入随包提供。原始报告位于源码 evidence/，交付包的 06 目录有实际导出文件，05 目录有稳定界面截图，SHA256SUMS.txt 覆盖所有包内文件。
"""
(ROOT / "docs/TEST_REPORT.md").write_text(report, encoding="utf-8")
print(json.dumps(summary, ensure_ascii=False, indent=2))
