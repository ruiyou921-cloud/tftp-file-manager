# TFTP文件管理器 - 快速启动脚本 (PowerShell)

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "TFTP文件管理器 - 快速启动脚本" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

# 检查Node.js环境
Write-Host "[1/3] 检查Node.js环境..." -ForegroundColor Yellow
try {
    $nodeVersion = node --version
    Write-Host "[√] Node.js已安装: $nodeVersion" -ForegroundColor Green
} catch {
    Write-Host "[错误] 未找到Node.js，请先安装Node.js" -ForegroundColor Red
    Write-Host "下载地址: https://nodejs.org/" -ForegroundColor Yellow
    Read-Host "按回车键退出"
    exit 1
}

# 检查依赖
Write-Host ""
Write-Host "[2/3] 检查依赖..." -ForegroundColor Yellow
if (-not (Test-Path "node_modules")) {
    Write-Host "[!] 未找到node_modules目录，开始安装依赖..." -ForegroundColor Yellow
    & "C:\Program Files\nodejs\npm.cmd" install
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[错误] 依赖安装失败" -ForegroundColor Red
        Read-Host "按回车键退出"
        exit 1
    }
} else {
    Write-Host "[√] 依赖已安装" -ForegroundColor Green
}

# 启动开发服务器
Write-Host ""
Write-Host "[3/3] 启动开发服务器..." -ForegroundColor Yellow
Write-Host ""
Write-Host "========================================" -ForegroundColor Cyan
Write-Host "应用启动中，请稍候..." -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

& "C:\Program Files\nodejs\npm.cmd" run dev

Read-Host "按回车键退出"
