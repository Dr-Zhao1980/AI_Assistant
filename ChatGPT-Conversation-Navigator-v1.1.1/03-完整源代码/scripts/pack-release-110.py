#!/usr/bin/env python3
"""Create the seven-directory v1.1.0 release from verified source and evidence."""
import hashlib
import json
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT.parent
VERSION = json.loads((ROOT / "package.json").read_text())["version"]
assert VERSION == "1.1.0"
PROJECT = f"ChatGPT-Conversation-Navigator-v{VERSION}"
STAGE = OUTPUT / "release" / PROJECT
ARCHIVE = OUTPUT / (PROJECT + ".zip")

def copy_file(src, dest):
    src, dest = Path(src), Path(dest)
    if not src.is_file():
        raise FileNotFoundError(src)
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, dest)

def copy_tree(src, dest, ignore=None):
    shutil.copytree(src, dest, dirs_exist_ok=True, ignore=ignore)

def write(rel, text, windows=False):
    dest = STAGE / rel
    dest.parent.mkdir(parents=True, exist_ok=True)
    if windows:
        dest.write_bytes(text.replace("\r\n", "\n").replace("\n", "\r\n").encode("utf-8"))
    else:
        dest.write_text(text, encoding="utf-8")

def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()

for script in ["audit-navigation-110.mjs", "audit-dialog-110.mjs", "verify-dist.mjs"]:
    result = subprocess.run(["node", "scripts/" + script], cwd=ROOT, capture_output=True, text=True)
    if result.returncode:
        raise RuntimeError(script + " failed: " + result.stdout + result.stderr)
subprocess.run([sys.executable, "scripts/write-test-report-110.py"], cwd=ROOT, check=True, stdout=subprocess.DEVNULL)
summary = json.loads((ROOT / "evidence/v110/release-validation.json").read_text())
assert summary["automatedGatesPassed"]
assert summary["bundleSha256"] == sha(ROOT / "dist/userscript/ChatGPT-Conversation-Navigator.user.js")
render = json.loads((ROOT / "evidence/v110/document-render-report.json").read_text())
assert render["docxSha256"] == sha(ROOT / "evidence/export110/sample.docx")

if STAGE.exists():
    shutil.rmtree(STAGE)
STAGE.mkdir(parents=True)
copy_tree(ROOT / "dist/edge-extension", STAGE / "01-Edge浏览器扩展")
copy_file(ROOT / "dist/userscript/ChatGPT-Conversation-Navigator.user.js", STAGE / "02-油猴脚本/ChatGPT-Conversation-Navigator.user.js")
write("02-油猴脚本/安装提示.md", "# v1.1.0 油猴脚本\n\n导入同目录 `.user.js`，已有脚本请更新同一个条目，保留名称及 namespace。刷新 ChatGPT。运行依赖已内置，无需远程脚本。与 Edge 版选择一套启用；完整步骤见根目录《安装使用说明.md》。\n")

source = STAGE / "03-完整源代码"
ignore = shutil.ignore_patterns("node_modules", "__pycache__", "*.pyc", ".DS_Store", "temporary-profile")
for name in ["apps", "packages", "assets", "tests", "scripts", "docs", "licenses"]:
    copy_tree(ROOT / name, source / name, ignore=ignore)
for name in ["package.json", "package-lock.json", "tsconfig.json", "vitest.config.ts", "README.md", "CHANGELOG.md", "LICENSE", "THIRD_PARTY_NOTICES.md", "LICENSES.json", ".gitignore"]:
    copy_file(ROOT / name, source / name)

# Only current evidence, plus explicit baseline comparison results. No private
# uploads, old browser profiles, temporary bundles or stale failed screenshots.
for name in ["data110", "scan110", "nav110", "workspace110", "export110"]:
    copy_tree(ROOT / "evidence" / name, source / "evidence" / name,
              ignore=shutil.ignore_patterns("browser-test.js", "failure-*.png", "temporary-profile", "__pycache__"))
for name in ["navigation-audit.json", "dialog-audit.json", "unit-integration.json", "baseline-106-ui-csp.json", "release-validation.json", "document-render-report.json", "build.log", "typecheck.log"]:
    copy_file(ROOT / "evidence/v110" / name, source / "evidence/v110" / name)
for name in ["shipped-userscript", "distribution-browser", "word-render-final110", "word-fallback-render", "pdf-render-final"]:
    copy_tree(ROOT / "evidence/v110" / name, source / "evidence/v110" / name, ignore=ignore)
copy_file(ROOT / "evidence/distribution-validation.json", source / "evidence/distribution-validation.json")

copy_tree(ROOT / "docs", STAGE / "04-技术文档")
write("04-技术文档/阅读顺序.md", "# 当前文档入口\n\n请先阅读 TEST_REPORT.md、BASELINE_AUDIT_110.md、INSTALL.md，再查看 SCAN_110.md、DATA_110.md、EXPORT_110.md、UI_110_TEST_REPORT.md、REQUIREMENTS_MATRIX.md、COMPATIBILITY.md。\n\n其他带 1.0.x、104、105、106 标记的文档以及原架构分析为保留的历史记录；其中旧计数和旧公式导出说明不适用于 v1.1.0。全部原始本次证据在 03-完整源代码/evidence/。\n")
for path in ["evidence/v110/release-validation.json", "evidence/v110/navigation-audit.json", "evidence/v110/dialog-audit.json", "evidence/v110/document-render-report.json", "evidence/distribution-validation.json"]:
    copy_file(ROOT / path, STAGE / "04-技术文档/验证摘要" / Path(path).name)
copy_file(ROOT / "evidence/v110/distribution-browser/results.json", STAGE / "04-技术文档/验证摘要/actual-mv3-load.json")

copy_tree(ROOT / "assets/icons", STAGE / "05-界面截图与图标/icons")
for image in sorted((ROOT / "evidence/workspace110/browser").glob("*.png")):
    if not image.name.startswith("modal-fade-"):
        copy_file(image, STAGE / "05-界面截图与图标" / image.name)
copy_file(ROOT / "evidence/scan110/browser/global-scan-complete.png", STAGE / "05-界面截图与图标/global-scan-complete.png")
write("05-界面截图与图标/说明.md", "# 实际界面截图\n\n截图来自真实 Chromium 中运行的 v1.1.0 UI、runtime 与 IndexedDB，页面和对话均为合成数据，无真实账号。展示完整面板、极简胶囊、鱼眼预览、主题/视口适配及扫描完成。\n\n导出弹窗截图等待真实入场动画完成后拍摄，并保留页面最高 z-index 遮挡验证；不是界面设计稿，也不冒充 Windows Edge 真机截图。\n")

sample_out = STAGE / "06-导出文件示例"
for item in sorted((ROOT / "evidence/export110").iterdir()):
    if item.is_file() and (item.name.startswith("sample.") or item.name in ["formula-fallback.docx", "formula-fallback-0.png", "images-canvas-obsidian.zip", "long-sample.png", "long-bottom.png", "summary.json", "browser-results.json", "resources-results.json"]):
        copy_file(item, sample_out / item.name)
for name in ["word-render-final110", "word-fallback-render", "pdf-render-final"]:
    copy_tree(ROOT / "evidence/v110" / name, sample_out / "rendered" / name)
copy_file(ROOT / "evidence/v110/document-render-report.json", sample_out / "rendered/document-render-report.json")
for name in ["CCN-110-cache-sample.json", "CCN-110-cache-sample.compressed.json"]:
    copy_file(ROOT / "evidence/data110" / name, sample_out / "cache-backup" / name)
write("06-导出文件示例/说明.md", """# v1.1.0 实际导出样例

所有 sample.* 为本版本导出器实际生成的合成中文数学会话，包含代码、矩阵、积分、分支与公开思考摘要，无真实用户正文。

- sample.docx：6 个可编辑 OMML；rendered/word-render-final110 为实际 2 页渲染图与对应 PDF。
- formula-fallback.docx：复杂公式透明高清图片兼容路径；rendered/word-fallback-render 为 1 页实渲。
- sample.pdf：浏览器实际生成 2 页，rendered/pdf-render-final 有两页检查图。成品使用者在打印窗口另存 PDF。
- sample.png、long-sample.png：真实 PNG；长图为 1920×13036，long-bottom.png 用于核对末尾。
- sample.tex：标准 XeLaTeX 源码，本机因缺 xelatex.fmt 未完成编译，未列为通过。
- sample.csv、sample.xlsx、sample.epub：真实 CSV、OOXML 工作簿和 EPUB3，非改扩展名的替代文件。
- sample.obsidian.zip、sample.notion.zip：增强 Markdown；images-canvas-obsidian.zip 含实际捕获的 2 张 PNG。
- sample.html、md、txt、json、svg、mmd、tree.md、zip：原有格式保留并更新分支投影和数学。
- cache-backup/：小型合成完整备份和 gzip JSON 信封，可验证压缩备份导入。

summary.json 是样例生成时的哈希清单，可能还引用源码 evidence/export110 中保留的额外预览文件。完整交付校验以根目录 SHA256SUMS.txt 为准。测试范围、未验证项见 04-技术文档/TEST_REPORT.md。
""")

for kind in ["build", "verify"]:
    write(f"07-构建与测试脚本/{kind}.bat", f'@echo off\nchcp 65001 >nul\ncall "%~dp0..\\03-完整源代码\\scripts\\{kind}.bat"\nexit /b %errorlevel%\n', windows=True)
    write(f"07-构建与测试脚本/{kind}.sh", f'#!/usr/bin/env bash\nset -euo pipefail\nccn_wrapper_dir="$(cd -- "$(dirname -- "${{BASH_SOURCE[0]}}")" && pwd)"\nexec bash -- "$ccn_wrapper_dir/../03-完整源代码/scripts/{kind}.sh" "$@"\n')
write("07-构建与测试脚本/README.md", """# v1.1.0 开发与复现

普通使用者不需要运行脚本，01/02 目录已是成品。开发需要 Node.js（本次 24.22.3）与 npm；按 package-lock.json 安装固定依赖。

1. 进入 03-完整源代码，执行 npm ci。
2. npm run typecheck；npm test（统一全部测试）；npm run audit（导航 9 项、dialog 2 项）。
3. npm run build，得到 dist/edge-extension 与 dist/userscript；构建自动执行 Unicode/语法/Manifest 检查。
4. npx playwright install chromium；npm run test:e2e。可用 CCN_CHROMIUM_PATH 指定浏览器。
5. npm run test:extension 尝试实际解压 MV3；本次环境为 blocked，不计为通过。CCN_REQUIRE_EXTENSION=1 使 blocked 退出非零。
6. npm run samples 重生合成导出样例，需要 Python Playwright；可用 CCN_PYTHON、CCN_BROWSER_EXECUTABLE 指定路径。DOCX 实渲需额外 LibreOffice；TeX 编译需完整 TeX Live + ctex。

Windows 可用 build.bat / verify.bat；Linux 用 bash build.sh / bash verify.sh。verify 包括类型、统一测试、审计、构建及浏览器测试，不隐瞒扩展实装环境状态。

要重做旧版升级验证，请设置 CCN_BASELINE_SOURCE 为原 v1.0.6 的 03-完整源代码。缺少旧版源码时数据测试明确记录 baseline106CodeAvailable:false，不宣称完成旧版实际写入对照。导航对照：node tests/e2e/navigation-110.mjs <旧源码目录> baseline-v106。

重新生成本版机器报告：npx vitest run --reporter=json --outputFile=evidence/v110/unit-integration.json，再运行浏览器/样例检查；python3 scripts/write-test-report-110.py 只汇总已有实际结果，不制造通过记录。打包：python3 scripts/pack-release.py <输出目录>。

没有 node_modules、浏览器安装包、登录凭据或私人会话。源码保留了早期版本脚本供追溯，当前入口以 package.json 和本页为准。
""")
copy_file(ROOT / "docs/INSTALL.md", STAGE / "安装使用说明.md")
copy_file(ROOT / "docs/TEST_REPORT.md", STAGE / "测试报告.md")
copy_file(ROOT / "CHANGELOG.md", STAGE / "CHANGELOG.md")
for name in ["LICENSE", "LICENSES.json", "THIRD_PARTY_NOTICES.md"]:
    copy_file(ROOT / name, STAGE / name)
copy_tree(ROOT / "licenses", STAGE / "licenses")
write("交付清单.md", f"""# ChatGPT Conversation Navigator v1.1.0

交付日期：2026-12-04。严格从 v1.0.6 升级，沿用七目录结构。

| 目录 | 内容 |
|---|---|
| 01-Edge浏览器扩展 | 完整预构建 Manifest V3 成品 |
| 02-油猴脚本 | 独立 .user.js |
| 03-完整源代码 | 源码、固定依赖、测试与原始证据 |
| 04-技术文档 | 本版报告、审计、设计与升级说明 |
| 05-界面截图与图标 | 稳定实际 UI 截图及原创图标 |
| 06-导出文件示例 | 17 个导出入口的真实文件及渲染证据 |
| 07-构建与测试脚本 | Windows/Linux 入口与复现命令 |

统一 {summary['counts']['unitAndIntegration']} 项单元/集成、{summary['browserChecks']} 项浏览器/IndexedDB/导出检查通过；导航 9 项与 dialog 2 项 SHA 一致。原 v1.0.6 导航 14 项对照单独记录。

实际无头 Chromium 解压 MV3 加载状态为 **blocked**，未启动 service worker；真实 Windows Edge、登录网站、Tampermonkey 管理器与 Microsoft Word 未完成验收。TeX 源码检查通过，缺 xelatex.fmt 未编译。详见《测试报告.md》。

从 v1.0.6 升级应覆盖原扩展目录、保留扩展身份，再重新加载并刷新网页。重要缓存可先备份。原数据库版本/名称/键保持兼容。

SHA256SUMS.txt 覆盖除自身以外的所有文件。没有附带原始私人上传内容、登录凭据、浏览器 profile 或 node_modules。
""")

files = sorted(p for p in STAGE.rglob("*") if p.is_file())
for file in files:
    rel = file.relative_to(STAGE)
    if any(part in {"node_modules", "temporary-profile", "__pycache__", ".git", "upload"} for part in rel.parts):
        raise RuntimeError("Forbidden member: " + str(rel))
write("SHA256SUMS.txt", "".join(f"{sha(file)}  {file.relative_to(STAGE).as_posix()}\n" for file in files))
files = sorted(p for p in STAGE.rglob("*") if p.is_file())
with zipfile.ZipFile(ARCHIVE, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
    for file in files:
        archive.write(file, f"{PROJECT}/{file.relative_to(STAGE).as_posix()}")

with zipfile.ZipFile(ARCHIVE) as archive:
    assert archive.testzip() is None
    names = archive.namelist()
    assert len(names) == len(set(names))
    assert all(not name.startswith("/") and ".." not in Path(name).parts for name in names)
    sums = archive.read(PROJECT + "/SHA256SUMS.txt").decode("utf-8").splitlines()
    for line in sums:
        digest, name = line.split("  ", 1)
        assert hashlib.sha256(archive.read(PROJECT + "/" + name)).hexdigest() == digest, name
    for name in names:
        if name.endswith(".js") and ("/01-Edge浏览器扩展/" in name or "/02-油猴脚本/" in name):
            text = archive.read(name).decode("utf-8", errors="strict")
            assert not any(0xFDD0 <= ord(ch) <= 0xFDEF or (ord(ch) & 0xFFFF) in (0xFFFE, 0xFFFF) for ch in text), name
    required = ["01-Edge浏览器扩展/manifest.json", "02-油猴脚本/ChatGPT-Conversation-Navigator.user.js", "03-完整源代码/package-lock.json", "04-技术文档/TEST_REPORT.md", "06-导出文件示例/sample.docx", "06-导出文件示例/sample.pdf", "06-导出文件示例/sample.png", "06-导出文件示例/sample.tex", "06-导出文件示例/sample.csv", "06-导出文件示例/sample.xlsx", "06-导出文件示例/sample.epub", "07-构建与测试脚本/verify.bat"]
    assert all(PROJECT + "/" + name in names for name in required)
release = {"archive": str(ARCHIVE), "files": len(files), "uncompressedBytes": sum(f.stat().st_size for f in files), "archiveBytes": ARCHIVE.stat().st_size, "sha256": sha(ARCHIVE), "integrity": "passed", "allMemberSha256": "passed", "packagedJavascriptUtf8": "passed", **summary}
(OUTPUT / (PROJECT + ".release.json")).write_text(json.dumps(release, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps(release, ensure_ascii=False, indent=2))
