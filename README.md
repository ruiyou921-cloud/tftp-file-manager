# TFTP 文件管理器（v1 / MVP）

面向嵌入式开发场景的 TFTP 桌面工具（Windows 优先），目标是以更直观的方式替代 `tftpd64` 完成日常文件上传与下载。

## v1 范围边界

### 已实现/对齐的 MVP 能力
- 连接目标设备（IP、端口、TFTP 基础参数）
- 本地文件浏览与选择
- 上传任务创建与执行（含任务状态展示）
- 下载任务创建与执行（通过输入远程路径）
- 连接记录复用与基础任务面板

### v1 明确不支持
- 远端目录浏览 / 远端文件树
- 断点续传
- 并发传输（v1 以单任务稳定性优先）
- 系统托盘
- 自动更新
- 多语言
- SFTP / FTP / SSH

## 下载流程（v1）

1. 点击“下载”入口
2. 输入远程文件路径
3. 选择本地保存路径
4. 创建下载任务并在任务面板查看进度与结果

说明：v1 下载流程不依赖远端目录浏览。

## 快速开始

### 环境要求
- Node.js >= 18
- npm >= 9

### 安装依赖
```bash
npm install
```

### 开发运行
```bash
npm run dev
```

### 构建
```bash
npm run build:win
```

## 常用命令
```bash
npm run typecheck
npm run lint
npm run lint:fix
npm run clean
```

## 开源协作

- 许可证：MIT，详见 `LICENSE`
- 贡献说明：详见 `CONTRIBUTING.md`
- 安全说明：TFTP 无认证、无加密，请只在可信局域网使用，详见 `SECURITY.md`

仓库只提交源码、配置和必要文档；`release/`、`release-*`、`dist/`、`dist-electron/`、`electron-cache/` 等构建产物和缓存不进入 Git。

## 项目结构

```text
tftpd/
├─ electron/
│  ├─ main.ts
│  ├─ preload.ts
│  └─ tftp/
├─ src/
│  ├─ components/
│  ├─ store/
│  └─ types/
└─ package.json
```

## 维护状态

项目当前以稳定维护为主。历史开发过程文档不再随源码发布，后续使用说明、贡献流程和安全注意事项以本 README、`CONTRIBUTING.md`、`SECURITY.md` 为准。
