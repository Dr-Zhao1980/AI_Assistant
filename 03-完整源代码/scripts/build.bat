@echo off
setlocal
cd /d "%~dp0.."
where node >nul 2>nul
if errorlevel 1 (
 echo Install Node.js 24 LTS first.
 pause
 exit /b 1
)
call npm ci
if errorlevel 1 goto failed
call npm run build
if errorlevel 1 goto failed
echo Built: dist\edge-extension and dist\userscript
pause
exit /b 0
:failed
echo Build failed. See details above.
pause
exit /b 1
