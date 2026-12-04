@echo off
setlocal
cd /d "%~dp0.."
call npm ci
if errorlevel 1 goto failed
call npm run typecheck
if errorlevel 1 goto failed
call npm test
if errorlevel 1 goto failed
call npm run audit
if errorlevel 1 goto failed
call npm run build
if errorlevel 1 goto failed
node scripts/verify-dist.mjs
if errorlevel 1 goto failed
call npm run test:e2e
if errorlevel 1 goto failed
call npm run test:extension
if errorlevel 1 goto failed
echo Verification finished. See evidence and docs\TEST_REPORT.md.
pause
exit /b 0
:failed
echo Verification failed. See details above.
echo Browser tests require: npx playwright install chromium
pause
exit /b 1
