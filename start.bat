@echo off
chcp 65001 >nul
echo ========================================
echo TFTP文件管理器 - 快速启动脚本
echo ========================================
echo.

echo [1/3] 检查Node.js环境...
where node >nul 2>&1
if %errorlevel% neq 0 (
    echo [错误] 未找到Node.js，请先安装Node.js
    echo 下载地址: https://nodejs.org/
    pause
    exit /b 1
)
echo [√] Node.js已安装

echo.
echo [2/3] 检查依赖...
if not exist "node_modules" (
    echo [!] 未找到node_modules目录，开始安装依赖...
    call npm install
    if %errorlevel% neq 0 (
        echo [错误] 依赖安装失败
        pause
        exit /b 1
    )
) else (
    echo [√] 依赖已安装
)

echo.
echo [3/3] 启动开发服务器...
echo.
echo ========================================
echo 应用启动中，请稍候...
echo ========================================
echo.

call npm run dev

pause
