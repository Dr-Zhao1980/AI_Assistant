#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
npm ci
npm run typecheck
npm test
npm run audit
npm run build
node scripts/verify-dist.mjs
npm run test:e2e
npm run test:extension
echo 'Verification finished. See evidence/ and docs/TEST_REPORT.md.'
if [ -t 0 ]; then read -r -p 'Press Enter to close...'; fi
