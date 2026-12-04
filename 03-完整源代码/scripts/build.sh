#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
command -v node >/dev/null || { echo 'Install Node.js 24 LTS first.'; exit 1; }
npm ci
npm run build
echo 'Built: dist/edge-extension and dist/userscript'
if [ -t 0 ]; then read -r -p 'Press Enter to close...'; fi
