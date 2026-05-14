# 贡献指南

感谢你关注 TFTP 文件管理器。提交 issue 或 pull request 前，请先确认问题属于当前 v1 / MVP 范围。

## 开发环境

- Node.js >= 18
- npm >= 9

```bash
npm install
npm run dev
```

## 提交前检查

```bash
npm run typecheck
npm run lint
```

## Pull Request 要求

- 保持改动聚焦，避免把构建产物、缓存或本地配置提交到仓库。
- 涉及 TFTP 协议行为时，请说明兼容的设备或服务端实现。
- 涉及 UI 行为时，请附上变更前后的说明或截图。
