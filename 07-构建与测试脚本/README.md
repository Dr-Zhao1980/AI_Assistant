# v1.1.2

In source directory:
- `node scripts/offline-hotfix-112.cjs <extracted-v1.1.1-root>`
- `node scripts/verify-dist.mjs`
- `python scripts/audit-live-112.py <v1.1.1.zip>`
- `python tests/e2e/live-update-112.py` (baseline cases require original v1.1.1 distribution in parent directory; use a separate working copy before running).
- `python tests/e2e/navigation-regression-112.py`
- `python tests/e2e/page-stream-112.py`
- `python tests/e2e/cache-delta-112.py`

Install Playwright and use CCN_CHROMIUM_PATH for your local browser executable. Old scripts and evidence below are historical.

# v1.1.1 构建与复现

普通用户直接安装 01 或 02，不需编译。进入 03-完整源代码，按固定依赖运行 npm ci、npm run build（本轮环境无法完整执行）；新版保护审计为 npm run audit。离线构建和复现当前实际测试的命令见根目录《测试报告.md》。以下旧版说明仅作追溯。

# v1.1.0 开发与复现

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
