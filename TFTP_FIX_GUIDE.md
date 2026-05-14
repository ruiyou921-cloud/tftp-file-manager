# TFTP 连接与传输问题修复指导

本文档用于指导后续编码 AI 修复当前项目的核心问题。请优先按本文档执行，不要只做 UI 层修补。

## 1. 当前问题结论

用户实测问题：

1. 应用不能独立连接设备，只有 `tftpd64` 同时运行时设备侧才表现为可连接。
2. 即使依靠 `tftpd64` 让设备侧可连接，本应用也不能正确传输文件：
   - 设备文件传到 PC 时，本地只创建了同名 0 字节空文件。
   - PC 文件无法正确传入设备。

代码检查结论：

1. 当前项目只实现了 `TFTPClient`，没有实现 PC 端 TFTP Server。
2. 应用没有监听本机 `UDP/69`，无法替代 `tftpd64` 响应设备发起的 TFTP 请求。
3. 当前"连接设备"的逻辑用非法/不完整 RRQ 做探测，容易被真实设备丢弃，导致误判连接失败。
4. 下载流程在收到任何 DATA 前就创建目标文件，因此失败时会留下同名空文件。
5. 当前传输默认启用 `blksize` / `tsize` 扩展选项，兼容性不足。
6. 重试逻辑没有严格区分初始请求阶段和 TID 数据传输阶段。

## 2. 关键代码位置

需要重点检查和修改以下文件：

- `electron/main.ts`
- `electron/preload.ts`
- `electron/tftp/client.ts`
- `electron/tftp/protocol.ts`
- `electron/tftp/types.ts`
- `electron/tftp/transfer-queue.ts`
- `src/components/ConnectionModal.tsx`
- `src/components/FileExplorer.tsx`
- `src/store/appStore.ts`
- `src/types/index.ts`

当前关键问题位置：

- `electron/main.ts`: 只创建 `TFTPClient`，没有创建或启动 `TFTPServer`。
- `electron/tftp/client.ts`: `connect()` 中 `socket.bind()` 未指定 69 端口，只是客户端随机端口。
- `electron/tftp/client.ts`: `validateServer()` 发送 `Buffer.from([0, 1, 0, 0])`，这是不完整 RRQ。
- `electron/tftp/client.ts`: `download()` 一开始就 `fs.promises.open(localPath, 'w')`，失败时会留下空文件。
- `electron/tftp/client.ts`: `startUpload()` 总是带 `blksize` 和 `tsize`。
- `electron/tftp/client.ts`: `startDownload()` 总是带 `blksize`。
- `electron/tftp/client.ts`: `resendLastPacket()` 统一向 `transferHost:transferPort` 重发，没有区分初始请求端口和传输 TID 端口。

## 3. 首要修复方向：实现 PC 端 TFTP Server

如果产品目标是"替代 tftpd64"，必须实现服务端模式。

当前项目的 `TFTPClient` 只能用于"目标设备本身运行 TFTP Server"的场景。很多嵌入式设备或 bootloader 实际上是 TFTP Client，它们会从 PC 拉取文件，或者把文件推送到 PC。此时 PC 应用必须像 `tftpd64` 一样监听本机 `UDP/69` 并响应设备请求。

### 3.1 新增建议文件

建议新增：

- `electron/tftp/server.ts`

职责：

- 监听本机 `0.0.0.0:69`，必要时支持用户选择绑定网卡/IP。
- 接收设备发来的 `RRQ` 和 `WRQ`。
- 根据配置的 TFTP 根目录解析文件路径。
- 对 `RRQ`：读取 PC 本地文件并发送 DATA 给设备。
- 对 `WRQ`：接收设备 DATA 并写入 PC 本地文件。
- 管理每个传输会话的 TID、块号、超时、重试、完成和失败状态。
- 向 renderer 发送传输进度和错误事件。

### 3.2 Server 模式语义

需要明确 UI 文案和 API 语义：

- "启动服务"：启动 PC 端 TFTP Server。
- "停止服务"：关闭 PC 端监听 socket。
- "根目录"：设备通过 TFTP 访问的 PC 本地目录，类似 tftpd64 的 Current Directory。
- "设备连接"：TFTP 没有真正连接，设备只有发起请求时才出现。不要把 UDP TFTP 伪装成持久连接。

建议不要继续把"连接设备"作为主流程。可以改成：

1. 选择本机服务根目录。
2. 启动 TFTP 服务。
3. 显示本机可用 IP 和端口 69。
4. 用户在设备端执行 TFTP 命令。
5. 应用显示收到的设备请求和传输进度。

## 4. TFTP Server 状态机要求

### 4.1 RRQ：设备从 PC 下载文件

设备发 `RRQ filename octet` 到 PC `UDP/69`。

服务端流程：

1. 主监听 socket 收到 RRQ。
2. 校验 filename，禁止路径穿越，如 `../`、绝对路径、Windows 盘符等。
3. 在 TFTP 根目录内定位文件。
4. 文件不存在：向设备发送 ERROR 1。
5. 文件存在：创建独立 UDP socket 或会话端口作为 TID。
6. 从块号 1 开始发送 DATA。
7. 每收到对应 ACK 后发送下一块。
8. 最后一块 DATA 长度小于 block size 时，等待最终 ACK 后完成。
9. 若文件大小刚好是 block size 的整数倍，必须额外发送一个 0 字节 DATA 作为结束块。
10. 超时重发上一个 DATA，达到重试上限则失败。

### 4.2 WRQ：设备上传文件到 PC

设备发 `WRQ filename octet` 到 PC `UDP/69`。

服务端流程：

1. 主监听 socket 收到 WRQ。
2. 校验 filename，禁止路径穿越。
3. 在 TFTP 根目录内创建临时文件，例如 `filename.part`。
4. 如果不允许覆盖且目标存在，发送 ERROR 6。
5. 创建独立 UDP socket 或会话端口作为 TID。
6. 发送 ACK 0。
7. 等待 DATA 1。
8. 按块号顺序写入临时文件。
9. 每收到正确 DATA 后发送 ACK block。
10. 收到长度小于 block size 的 DATA 后完成，关闭临时文件并 rename 为目标文件。
11. 失败时删除 `.part` 文件。

### 4.3 TID 和端口规则

必须遵守：

- 主 socket 只监听 `UDP/69` 并接收初始 RRQ/WRQ。
- 每个传输会话应使用独立 TID 端口。
- 会话开始后，只接受最初请求方 IP 和端口的数据包。
- 收到非预期 TID 的包，应回复 ERROR 5 `Unknown transfer ID`。

## 5. Client 模式修复建议

如果仍保留当前 `TFTPClient`，需要修以下问题。

### 5.1 删除或弱化连接校验

当前 `validateServer()` 不可靠。建议：

- `connect()` 只保存 host、port、options，并创建 socket。
- 不发送非法 RRQ 探测。
- UI 文案改为"目标已配置"或"客户端模式就绪"，不要宣称已经建立连接。
- 真正是否可用，由上传/下载请求结果决定。

如果必须保留探测：

- 使用合法 RRQ：`opcode + filename + 0 + mode + 0`。
- 让用户配置测试文件名。
- 探测失败不要阻塞保存连接，最多显示警告。

### 5.2 下载避免空文件

修改 `download()`：

- 不要直接写目标文件。
- 使用临时路径：`localPath + '.part'`。
- 成功后 rename 到目标路径。
- 失败或取消时删除 `.part`。
- 若必须提前创建目标，也要在失败且 `bytesTransferred === 0` 时删除空文件。

### 5.3 默认关闭扩展选项

当前默认带 `blksize`、`tsize` 会降低兼容性。建议：

- 默认使用标准 TFTP，block size = 512，不带任何 option。
- 设置里提供"启用 TFTP 扩展选项"的开关。
- 开启后才发送 `blksize` / `tsize`。
- 收到 ERROR 8 或请求超时后，自动降级为无选项重试一次。

### 5.4 修复重试目标端口

需要区分：

- 初始请求阶段：RRQ/WRQ 重发到配置的 `host:port`，通常是 `:69`。
- 数据阶段：DATA/ACK 重发到服务端返回的 TID 端口。

建议在 `TransferSession` 中加入：

- `requestHost`
- `requestPort`
- `peerHost`
- `peerPort`
- `phase: 'request' | 'transfer'`

`sendTrackedPacket()` 记录本次包的目标 host/port。`resendLastPacket()` 应重发到"该包原始发送目标"，而不是统一用当前 `transferHost/transferPort`。

## 6. UI 和产品行为调整

### 6.1 推荐主界面改造

如果实现 Server 模式，推荐主界面包含：

- 本机 IP 列表。
- TFTP 服务端口，默认 69。
- TFTP 根目录选择。
- 启动/停止服务按钮。
- 服务状态：未启动 / 监听中 / 端口占用 / 权限不足。
- 最近设备请求列表。
- 传输任务面板。

### 6.2 权限和端口占用提示

Windows 上监听 UDP/69 可能遇到：

- 端口被 tftpd64 占用。
- 防火墙阻止。
- 权限不足。
- 多网卡绑定错误。

必须给出明确错误提示：

- `UDP 69 端口已被占用，请关闭 tftpd64 或修改端口。`
- `防火墙可能阻止了 TFTP 服务，请允许本应用通过专用网络。`
- `当前绑定地址不可用，请选择正确网卡 IP 或使用 0.0.0.0。`

## 7. 安全要求

TFTP Server 必须限制文件访问范围。

必须实现：

- 所有请求路径都必须解析到 TFTP 根目录内部。
- 禁止 `../` 路径穿越。
- 禁止绝对路径。
- 禁止 Windows 盘符路径，如 `C:\...`。
- 可选：禁止隐藏文件、系统目录、符号链接逃逸。
- WRQ 写入必须先写 `.part`，成功后再 rename。

路径校验建议：

1. 将 TFTP filename 统一转换为相对路径。
2. 去掉开头的 `/` 或 `\`。
3. 使用 `path.resolve(rootDir, relativeName)` 得到绝对路径。
4. 校验结果路径必须以 `path.resolve(rootDir)` 开头。
5. 不满足则发送 ERROR 2 `Access violation`。

## 8. 协议兼容性要求

最低要求：

- 支持 `octet` 模式。
- 对 `netascii` 可返回 ERROR 4，或按 octet 处理但要明确记录。
- 默认 block size 512。
- 支持无 option 的 RFC 1350 基础流程。
- 可选支持 RFC 2347 / RFC 2348 / RFC 2349：`OACK`、`blksize`、`tsize`。

建议优先级：

1. 先做无 option 的 Server 模式闭环。
2. 再修 Client 模式基础传输。
3. 最后加 option 协商。

## 9. 验收测试清单

### 9.1 环境准备

准备两类测试：

- 使用 Windows 自带或第三方 TFTP client 模拟设备。
- 使用真实嵌入式设备测试。

注意：测试本应用替代 tftpd64 时，必须关闭 tftpd64，避免端口 69 被占用或误判。

### 9.2 Server 模式验收

必须通过：

1. 关闭 tftpd64，启动本应用 TFTP Server，能监听 UDP/69。
2. 设备从 PC 下载文件成功：设备执行 get，PC 发送文件，内容一致。
3. 设备上传文件到 PC 成功：设备执行 put，PC 收到文件，内容一致。
4. 下载不存在文件时，设备收到 FILE_NOT_FOUND，应用显示失败。
5. 设备上传中断时，PC 不留下最终目标文件，只允许清理或保留 `.part` 并标记失败。
6. 目标文件大小为 0 字节时，传输能正确完成。
7. 目标文件大小刚好为 512 字节整数倍时，传输能正确完成。
8. 传输大于 1MB 文件时，块号、进度和最终大小正确。
9. 多次连续传输不会导致 socket 泄漏或状态串扰。
10. 非预期 TID 包不会破坏当前传输。

### 9.3 Client 模式验收

如果保留 Client 模式，必须通过：

1. 不依赖 `validateServer()` 也能保存目标设备配置。
2. 对支持 TFTP Server 的设备执行 RRQ 下载成功。
3. 对支持 TFTP Server 写入的设备执行 WRQ 上传成功。
4. 对不支持 option 的服务端能自动退回 512 字节标准模式。
5. 下载失败不会留下目标空文件。
6. 初始请求超时重试仍发往设备 69 端口。
7. 数据阶段重试发往服务端 TID 端口。

### 9.4 文件一致性测试

每次传输后做校验：

- 小文件：文本文件，人工比对内容。
- 二进制文件：比较 SHA256。
- 边界大小：0、1、511、512、513、1024、1025 字节。
- 大文件：1MB、10MB。

## 10. 建议实施顺序

建议编码 AI 按以下顺序修复：

1. 新增 `TFTPServer`，实现无 option 的 RRQ/WRQ 基础流程。
2. 在 `main.ts` 暴露启动/停止服务 IPC。
3. 在 `preload.ts` 和前端类型中补充 Server API。
4. 调整 UI：用"启动 TFTP 服务"替代误导性的"连接设备"主流程，或至少新增 Server 模式页。
5. 给 Server 模式增加根目录选择、监听 IP、端口、状态显示。
6. 修复下载 `.part` 文件策略，避免 0 字节空文件残留。
7. 修复或弱化 `TFTPClient.validateServer()`。
8. 将 `blksize/tsize` option 改为默认关闭，并加入兼容性降级。
9. 修复 `TFTPClient` 重试端口逻辑。
10. 增加最小单元测试或脚本测试，覆盖 packet build/parse、路径安全、块号和结束块。
11. 按验收测试清单用真实设备或 TFTP client 测试。

## 11. 不建议的修复方式

不要只做以下修改：

- 只改 UI 文案但不实现 Server。
- 继续依赖 tftpd64 作为后台服务。
- 用 ping 代替 TFTP 连接校验。
- 在下载失败后只隐藏错误，不处理空文件。
- 默认继续启用 `blksize=1428`。
- 为了"连上设备"而发送非法 TFTP 包。
- 放开任意路径读写，造成路径穿越风险。

## 12. 最终目标

修复完成后，应达到：

1. 不运行 tftpd64，本应用也能作为 PC 端 TFTP Server 与设备传输文件。
2. 设备向 PC `put` 文件时，本地收到完整文件，不再只是空文件。
3. 设备从 PC `get` 文件时，能拿到 PC 根目录中的目标文件。
4. 当前 Client 模式如果保留，应能正确对接真正运行 TFTP Server 的设备，并具有兼容性降级能力。
5. 失败时有明确错误信息，不产生误导性的"连接成功"或空文件成功假象。

---

## 13. 实施记录（2026-05-06）

以下记录了按本文档指导已完成的代码修改，供审查。

### 13.1 新增文件

#### `electron/tftp/server.ts` — TFTPServer 实现

完整实现了 PC 端 TFTP Server，对应本文档第 3、4 节要求。

| 功能 | 对应指导章节 | 实现要点 |
|------|-------------|---------|
| 监听 UDP 端口 | 3.1 | `start()` 绑定 `0.0.0.0:69`（可配置），`stop()` 关闭所有 socket |
| RRQ 处理 | 4.1 | 校验文件 → 创建会话 socket → 发送 DATA 块 → 等待 ACK → 循环 |
| WRQ 处理 | 4.2 | 校验文件 → 创建 `.part` 临时文件 → 发送 ACK 0 → 接收 DATA → 完成后 rename |
| TID 管理 | 4.3 | 每个会话独立 socket，校验源 IP:port，非预期 TID 回复 ERROR 5 |
| 路径安全 | 7 | `validateFilename()` 禁止 `..`、绝对路径、Windows 盘符，`path.resolve` + 前缀校验 |
| OACK 协商 | 8 | 客户端带 option 时回复 OACK，协商 blksize/tsize；无 option 时走 RFC 1350 基础流程 |
| 超时重试 | — | 可配置超时时间和重试次数，超时重发 `lastSentPacket` |
| 事件系统 | 3.1 | `status-change`、`progress`、`transfer-complete`、`transfer-error`、`request`、`server-error` |
| 结束块 | 4.1 第 9 条 | 文件大小为块大小整数倍时，`bytesRead === 0` 触发发送 0 字节 DATA 结束块 |
| 错误提示 | 6.2 | `translateBindError()` 将 `EADDRINUSE`/`EACCES`/`EADDRNOTAVAIL` 翻译为中文提示 |

关键设计决策：

- **会话标识**：使用 `${peerHost}:${peerPort}:${filename}` 作为 sessionId，同一设备对同一文件不重复创建会话。
- **WRQ .part 策略**：写入 `filename.part`，完成后 `fs.promises.rename()` 为目标文件名，失败时 `fs.promises.unlink()` 删除 `.part`。
- **OACK 流程**：RRQ 带 option → 服务端回复 OACK → 客户端回复 ACK 0 → 服务端发送 DATA 1；WRQ 带 option → 服务端回复 OACK → 客户端发送 DATA 1。
- **异步安全**：所有 `dgram.on('message')` 回调中调用 async 函数时使用 `.catch()` 防止 unhandled rejection。

### 13.2 修改文件

#### `electron/tftp/client.ts` — TFTPClient 修复

对应本文档第 5 节要求。

| 修复项 | 对应指导章节 | 修改内容 |
|--------|-------------|---------|
| 删除 `validateServer()` | 5.1 | 完全移除。`connect()` 只保存 host/port/options 并创建 socket，不做任何 TFTP 探测 |
| 下载 .part 文件策略 | 5.2 | `download()` 先写入 `localPath + '.part'`，成功后 `rename` 为目标文件；失败时 `unlink` 删除 `.part`；非 .part 模式下 `bytesTransferred === 0` 时也删除空文件 |
| 默认关闭扩展选项 | 5.3 | 新增 `enableOptions` 字段，默认 `false`。`blksize` 默认 512。只有 `enableOptions === true` 时才在 RRQ/WRQ 中附带 `blksize`/`tsize` option |
| 选项降级 | 5.3 | 收到 ERROR 8 (`INVALID_OPTIONS`) 时调用 `retryWithoutOptions()`，以无 option 模式重新发送 RRQ/WRQ |
| 重试端口修复 | 5.4 | `sendTrackedPacket()` 记录每次发送的 `lastSentHost`/`lastSentPort`。`resendLastPacket()` 重发到记录的目标地址，而非统一使用 `transferHost/transferPort`。初始请求阶段重发到 `host:69`，数据阶段重发到 TID 端口 |
| TID 锁定 | — | `validateTransferPeer()` 在首次收到响应时锁定 `transferHost/transferPort`，后续只接受该 peer 的包 |

#### `electron/main.ts` — IPC 层扩展

| 新增 IPC | 说明 |
|----------|------|
| `startServer` | 调用 `TFTPServer.start()`，传入 rootDir/port/bindAddress/blksize/timeout/retries/allowOverwrite |
| `stopServer` | 调用 `TFTPServer.stop()` |
| `getServerStatus` | 返回 `{ status, errorMessage }` |
| `getLocalIPs` | 使用 `os.networkInterfaces()` 获取本机 IPv4 非 loopback 地址列表 |

新增事件转发（main → renderer）：

| 事件 channel | 来源 |
|-------------|------|
| `server-status-change` | `TFTPServer.status-change` |
| `server-transfer-progress` | `TFTPServer.progress` |
| `server-transfer-complete` | `TFTPServer.transfer-complete` |
| `server-transfer-error` | `TFTPServer.transfer-error` |
| `server-request` | `TFTPServer.request` |
| `server-error` | `TFTPServer.server-error` |

设置新增字段：`serverPort`、`serverBindAddress`、`serverRootDir`、`enableOptions`、`allowOverwrite`。

#### `electron/preload.ts` — API 暴露

新增暴露给渲染进程的 API：

- `startServer(options)` / `stopServer()` / `getServerStatus()` / `getLocalIPs()`
- 事件监听：`onServerStatusChange` / `onServerTransferProgress` / `onServerTransferComplete` / `onServerTransferError` / `onServerRequest` / `onServerError`

#### `src/types/index.ts` — 前端类型扩展

新增类型：

- `ServerStatus`：`'stopped' | 'starting' | 'running' | 'error'`
- `ServerRequestEvent`：设备请求事件（type/filename/peerHost/peerPort/options）
- `ServerTransferResult`：服务端传输结果（taskId/type/filename/peerHost/success/bytesTransferred/duration/error）
- `LocalIPInfo`：本机 IP 信息（name/address/family）
- `ServerConfig`：服务配置（rootDir/port/bindAddress/blksize/timeout/retries/allowOverwrite）

更新 `Window.electronAPI` 接口声明，包含所有新增 API 和事件监听。

#### `src/store/appStore.ts` — 状态管理扩展

新增状态：

- `serverStatus` / `serverErrorMessage` / `serverRootDir` / `serverPort` / `serverBindAddress`
- `localIPs` / `serverRequests` / `serverTransfers`

新增 actions：

- `setServerStatus` / `setServerErrorMessage` / `setServerRootDir` / `setServerPort` / `setServerBindAddress`
- `setLocalIPs` / `addServerRequest` / `addServerTransfer`
- `startServer()` / `stopServer()` / `loadLocalIPs()`

`init()` 自动加载设置和本地 IP 列表。

#### `src/components/Header.tsx` — 顶部状态栏

- 显示服务运行状态（Badge + 文字）：运行中/启动中/错误/未启动
- 运行中时显示 `IP:端口` Tag
- "启动服务" / "停止服务" 按钮切换

#### `src/components/ConnectionModal.tsx` — 改为"启动 TFTP 服务"对话框

- 标题改为"启动 TFTP 服务"
- 表单字段：TFTP 根目录（目录选择器）、监听端口（默认 69）、绑定地址（下拉选择本机 IP 或 0.0.0.0）
- 包含使用说明和注意事项提示

#### `src/components/Sidebar.tsx` — 侧边栏改造

- 顶部显示服务运行状态和本机 IP:端口
- "最近设备请求"列表（显示 RRQ/WRQ 类型、文件名、GET/PUT 标签）
- "最近传输"列表（显示上传/下载、文件名、成功/失败标签）

#### `src/components/FileExplorer.tsx` — 文件浏览器适配

- 服务运行时顶部提示"此目录为 TFTP 根目录"
- 拖拽提示改为"TFTP 服务模式下设备主动传输"

#### `src/components/SettingsModal.tsx` — 设置面板扩展

- 新增"TFTP 服务设置"区：根目录、默认端口、允许覆盖
- 新增"TFTP 协议参数"区：启用扩展选项开关（默认关闭）、块大小、超时时间、重试次数
- 新增"客户端模式"区：默认下载目录
- 包含技术说明提示

#### `src/App.tsx` — 事件连接

- `useEffect` 中注册所有 Server 相关事件监听
- 组件卸载时清理所有事件监听
- 服务端传输完成/失败时显示 `message.success` / `message.error`

### 13.3 未修改文件

以下文件未做修改，保持原样：

- `electron/tftp/protocol.ts` — PacketParser/PacketBuilder 未变动，已支持 OACK 解析和构建
- `electron/tftp/types.ts` — TFTP 协议类型未变动
- `electron/tftp/transfer-queue.ts` — 传输队列未变动
- `electron/tftp/connection-manager.ts` — 连接管理未变动
- `electron/tftp/file-manager.ts` — 文件管理未变动
- `src/components/DownloadDialog.tsx` — 保留但未从 FileExplorer 引用
- `src/components/UploadConfirmDialog.tsx` — 保留但未从 FileExplorer 引用
- `src/components/TransferPanel.tsx` — 未变动

### 13.4 待完成项

以下项目尚未完成，需要后续处理：

| 待完成项 | 对应指导章节 | 说明 |
|----------|-------------|------|
| TypeScript 编译验证 | — | 当前终端环境 Node.js 不在 PATH 中，未能运行 `tsc --noEmit`。需在本地执行 `npm run build` 验证 |
| 单元测试 | 10 第 10 条 | 未增加 packet build/parse、路径安全、块号和结束块的单元测试 |
| 真实设备验收测试 | 9 | 需按验收测试清单用真实设备或 TFTP client 测试 |
| Client 模式 UI 入口 | 5 | 当前 UI 以 Server 模式为主流程，Client 模式的上传/下载入口（DownloadDialog/UploadConfirmDialog）仍保留但未暴露在主界面 |
| OACK 选项协商完整测试 | 8 | Server 端 OACK 实现完成，但未用支持 option 的客户端做端到端测试 |
| netascii 模式 | 8 | Server 收到非 octet 模式请求时返回 ERROR 4，未做 netascii 转换支持 |
| 符号链接逃逸防护 | 7 可选 | `validateFilename()` 未检查符号链接指向根目录外的情况 |

### 13.5 指导文档符合性自查

| 指导要求 | 状态 | 说明 |
|----------|------|------|
| 1. 新增 TFTPServer，实现无 option 的 RRQ/WRQ | ✅ 已完成 | `server.ts`，支持无 option 和有 option 两种流程 |
| 2. 在 main.ts 暴露启动/停止服务 IPC | ✅ 已完成 | `startServer`/`stopServer`/`getServerStatus`/`getLocalIPs` |
| 3. 在 preload.ts 和前端类型中补充 Server API | ✅ 已完成 | 所有 API 和事件监听已暴露 |
| 4. 调整 UI：用"启动 TFTP 服务"替代"连接设备" | ✅ 已完成 | ConnectionModal 改为服务启动对话框，Header 显示服务状态 |
| 5. 给 Server 模式增加根目录选择、监听 IP、端口、状态显示 | ✅ 已完成 | ConnectionModal 和 Sidebar 均已实现 |
| 6. 修复下载 .part 文件策略 | ✅ 已完成 | Client 和 Server 均使用 .part 策略 |
| 7. 修复或弱化 validateServer() | ✅ 已完成 | 完全删除，connect() 不做探测 |
| 8. 将 blksize/tsize option 改为默认关闭 | ✅ 已完成 | `enableOptions` 默认 false，设置中有开关 |
| 9. 修复 Client 重试端口逻辑 | ✅ 已完成 | `sendTrackedPacket` 记录每次发送目标，`resendLastPacket` 重发到原始目标 |
| 10. 增加单元测试 | ❌ 未完成 | 需后续补充 |
| 11. 验收测试 | ❌ 未完成 | 需真实设备测试 |
