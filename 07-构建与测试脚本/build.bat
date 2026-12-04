@echo off
chcp 65001 >nul
call "%~dp0..\03-完整源代码\scripts\build.bat"
exit /b %errorlevel%
