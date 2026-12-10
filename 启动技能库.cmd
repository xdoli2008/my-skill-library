@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo 未找到 Node.js，请先安装 Node.js 22 或更新版本：https://nodejs.org/
  pause
  exit /b 1
)
node "%~dp0app\launcher.mjs"
if errorlevel 1 (
  echo.
  echo 请根据上方提示处理后重新双击此文件。
  pause
  exit /b 1
)
