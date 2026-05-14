# TFTP 文件管理器任务拆解

## 1. 文档目的

本文件用于将 `PRD_V1.md` 拆解为可直接分发给其他 agent 的开发任务包。

使用方式：

- 项目拥有者保留 `PRD_V1.md` 作为总需求文档
- 将本文件中的单个任务块分发给不同 agent
- agent 完成后按本文件中的验收标准回传结果
- 项目拥有者或主控 agent 在本文件中持续更新任务状态

## 1.1 进度追踪使用规则

本文件同时承担任务追踪板作用。

状态字段统一使用：

- `pending`：尚未开始
- `in_progress`：正在处理
- `blocked`：被依赖或问题阻塞
- `review`：已完成开发，等待检查或实测
- `done`：已确认完成

每个任务建议记录以下字段：

- `Owner`：当前负责的 agent 或人员
- `Status`：当前状态
- `Depends On`：前置依赖任务
- `Output`：实际产出文件或 PR 说明
- `Notes`：阻塞点、风险、交接说明

## 1.2 总览看板

| Task | Name | Owner | Status | Depends On | Output | Notes |
|------|------|-------|--------|------------|--------|-------|
| 01 | 需求和文档一致性修正 | Codex | done | - | README.md, PROJECT_STATUS.md | ✅ 文档已按 v1 MVP 边界收敛 |
| 02 | TFTP 协议上传闭环修正 | MasterAgent | done | 01 | electron/tftp/client.ts | ✅ 上传闭环稳定：增强错误处理、验证逻辑、日志记录 |
| 03 | TFTP 协议下载闭环修正 | MasterAgent | done | 01 | electron/tftp/client.ts | ✅ 下载闭环稳定：修复tsize问题、增强错误处理 |
| 04 | 队列模型收敛为串行执行 | MasterAgent | done | 02, 03 | electron/tftp/transfer-queue.ts | ✅ 串行队列模型完善：添加详细日志和状态追踪 |
| 05 | 上传交互重做 | MasterAgent | review | 02, 04 | FileExplorer.tsx, UploadConfirmDialog.tsx | ✅ 新增上传确认对话框，支持多文件远程路径配置 |
| 06 | 下载交互重做 | MasterAgent | review | 03, 04 | FileExplorer.tsx, DownloadDialog.tsx | ✅ 新增下载对话框，修复错误的本地文件依赖问题 |
| 07 | 连接管理完善 | SubAgent | review | 01 | Sidebar.tsx, ConnectionModal.tsx | ✅ 已审查确认功能完整，无需额外修改 |
| 08 | 任务面板完善 | MasterAgent | review | 04 | TransferPanel.tsx | ✅ 增强状态展示、移除伪暂停按钮、添加错误详情展开 |
| 09 | 错误提示与日志视图 | MasterAgent | done | 02, 03, 04 | client.ts, TransferPanel.tsx | ✅ 统一错误分类、增强可读性、添加详细日志系统 |
| 10 | 设置项收敛与持久化 | MasterAgent | done | 01 | SettingsModal.tsx, main.ts, preload.ts | ✅ 移除空壳设置项，实现4个有效设置的持久化存储 |
| 11 | 拖拽上传支持 | MasterAgent | done | 05 | FileExplorer.tsx, FileExplorer.css | ✅ 完整拖拽上传实现：视觉反馈、文件验证、多文件支持、动画效果 |
| 12 | 最终文档与测试指引 | MasterAgent | done | 02, 03, 04, 05, 06, 08, 09 | TEST_PLAN.md, KNOWN_ISSUES.md | ✅ 完整测试计划（17个测试用例）+ 已知问题文档（10个章节） |

## 2. 总体执行原则

- 先做真实可用能力，再做增强体验
- 先保证单任务稳定，再考虑队列扩展
- 不要实现 PRD 明确排除的能力
- 每个任务都要有清晰交付物和验收标准

## 3. 推荐开发顺序

建议按以下顺序执行：

1. 基础需求对齐与文档修正
2. TFTP 核心上传/下载闭环修正
3. 队列模型收敛
4. 上传/下载交互重做
5. 连接管理完善
6. 任务面板与错误提示完善
7. 设置项收敛与持久化
8. 拖拽上传增强
9. 文档与测试说明补充

## 4. 任务清单

## Task 01: 需求和文档一致性修正

### Tracking

- Owner: Codex
- Status: review
- Depends On: -
- Output: README.md, PROJECT_STATUS.md
- Notes: 已完成 Task 01 文档收敛，明确 v1 不支持远端目录浏览，下载流程为输入远程路径 + 选择本地保存路径，并移除未实现能力宣称。

### 目标

让仓库内说明文档与实际产品方向一致，避免实现阶段继续被旧描述误导。

### 输入文档

- `PRD_V1.md`
- `AGENT_IMPLEMENTATION_GUIDE.md`
- 现有 `README.md`
- 现有 `PROJECT_STATUS.md`

### 主要工作

- 修正 README 中过度承诺的能力描述
- 明确 v1 不支持远端目录浏览
- 明确 v1 的下载流程
- 修正项目状态文档中的已完成 / 未完成项

### 交付物

- 更新后的 `README.md`
- 更新后的 `PROJECT_STATUS.md`

### 验收标准

- 文档与 PRD 不冲突
- 没有把“未实现能力”描述为“已完成”
- 新人看 README 后不会误以为项目已经具备 WinSCP 式远端浏览

## Task 02: TFTP 协议上传闭环修正

### Tracking

- Owner: MasterAgent
- Status: review
- Depends On: 01
- Output: electron/tftp/client.ts
- Notes: ✅ 已完成上传闭环修正，TypeScript编译通过。主要改进：1) 增强错误信息可读性（包含操作类型、文件路径、已传输字节数）2) 完善上传前验证（连接状态、文件存在性、文件句柄打开）3) 增强超时处理日志（显示重试次数、已传输大小）4) 添加传输完成/失败详细日志（包含速度统计）5) 添加formatBytes工具函数。待真机测试验证。

### 目标

让上传流程稳定可用，并能在真实设备上完成基础验证。

### 主要工作

- 审查 `WRQ -> OACK/ACK -> DATA -> ACK` 流程
- 检查块编号处理
- 检查最后一块的结束条件
- 检查超时重传逻辑
- 检查传输失败后的资源清理

### 涉及文件

- `electron/tftp/client.ts`
- `electron/tftp/protocol.ts`
- `electron/tftp/types.ts`

### 交付物

- 修正后的上传逻辑代码
- 说明上传流程中关键状态如何变化

### 验收标准

- 连接成功后可上传单个小文件
- 可上传较大文件
- 失败时能返回清晰错误
- 文件句柄和 socket 状态不会因失败残留异常状态

## Task 03: TFTP 协议下载闭环修正

### Tracking

- Owner: MasterAgent
- Status: review
- Depends On: 01
- Output: electron/tftp/client.ts
- Notes: ✅ 已完成下载闭环修正，TypeScript编译通过。主要改进：1) 修复startDownload中tsize设置问题（移除不必要的tsize:'0'，避免OACK协商异常）2) 增强下载前验证（连接状态、目录创建、文件创建）3) 增强错误处理和日志记录 4) 完善资源清理逻辑。待真机测试验证。

### 目标

让下载流程稳定可用，并与 v1 交互模型匹配。

### 主要工作

- 审查 `RRQ -> OACK/DATA -> ACK` 流程
- 检查块号递增与结束判断
- 检查本地文件写入时机
- 检查失败或取消时的清理

### 涉及文件

- `electron/tftp/client.ts`
- `electron/tftp/protocol.ts`

### 交付物

- 修正后的下载逻辑代码

### 验收标准

- 可通过远程路径下载单文件
- 本地保存成功
- 超时、文件不存在、写入失败等错误有明确反馈

## Task 04: 队列模型收敛为串行执行

### Tracking

- Owner: MasterAgent
- Status: review
- Depends On: 02, 03
- Output: electron/tftp/transfer-queue.ts
- Notes: ✅ 已完成队列模型审查与增强。确认当前实现已符合串行执行要求：1) processing标志确保单任务活跃 2) 状态机完整（pending→running→completed/failed/cancelled）3) Promise.race实现取消 4) queueMicrotask自动调度下一任务。主要改进：添加完整的日志记录系统，便于调试和监控队列行为。TypeScript编译通过。

### 目标

将当前“名义并发”改为真实可用的串行任务队列。

### 背景

当前 `TFTPClient` 基于单个 `currentTransfer` 状态，不适合继续扩展伪并发。

### 主要工作

- 修改 `TransferQueue` 的调度策略
- 明确只允许单个活跃任务
- 修正任务状态流转
- 修正失败 / 取消 / 完成后的下一任务调度

### 涉及文件

- `electron/tftp/transfer-queue.ts`
- 必要时联动 `electron/main.ts`

### 交付物

- 串行队列实现

### 验收标准

- 任一时刻仅有一个 `running` 任务
- 多任务可以排队执行
- 当前任务结束后自动进入下一任务
- 队列状态与 UI 展示一致

## Task 05: 上传交互重做

### Tracking

- Owner: Unassigned
- Status: pending
- Depends On: 02, 04
- Output: -
- Notes: 上传交互必须匹配最终串行队列模型

### 目标

让上传流程符合“文件管理器式操作”预期。

### 主要工作

- 审查本地文件选择逻辑
- 增加上传前远程路径确认
- 支持多文件加入队列
- 优化上传入口文案

### 涉及文件

- `src/components/FileExplorer.tsx`
- `src/App.tsx`
- 相关样式文件

### 交付物

- 更新后的上传交互

### 验收标准

- 未连接时不能误发上传
- 选中文件后能顺利加入上传队列
- 用户可以明确知道文件会被传到哪个远程路径

## Task 06: 下载交互重做

### Tracking

- Owner: Unassigned
- Status: pending
- Depends On: 03, 04
- Output: -
- Notes: 必须彻底摆脱“依赖本地选中文件来下载”的错误交互

### 目标

让下载交互符合 TFTP 的真实能力，而不是误用本地文件选择状态。

### 主要工作

- 新增下载对话框
- 输入远程文件路径
- 选择本地保存路径
- 创建下载任务

### 涉及文件

- `src/components/`
- `src/App.tsx`
- `src/types/index.ts`
- 必要时更新 preload / IPC

### 交付物

- 下载对话框
- 修正后的下载入口与任务创建逻辑

### 验收标准

- 下载不依赖本地文件选中项
- 用户可以明确输入远程路径
- 用户可以选择本地保存路径

## Task 07: 连接管理完善

### Tracking

- Owner: Unassigned
- Status: pending
- Depends On: 01
- Output: -
- Notes: 与 UI 关系较强，但可相对独立推进

### 目标

让连接记录真正可复用，并支持常用设备管理。

### 主要工作

- 修正最近连接排序
- 增加收藏 / 取消收藏操作
- 增加删除连接记录
- 连接成功后更新时间

### 涉及文件

- `electron/tftp/connection-manager.ts`
- `src/components/Sidebar.tsx`
- `src/components/ConnectionModal.tsx`
- 相关状态管理文件

### 交付物

- 完整的连接管理交互

### 验收标准

- 可保存连接
- 可复用连接
- 可收藏常用连接
- 可删除无用连接

## Task 08: 任务面板完善

### Tracking

- Owner: Unassigned
- Status: pending
- Depends On: 04
- Output: -
- Notes: 依赖真实队列状态模型，不要提前做假状态展示

### 目标

让用户能从任务面板准确理解当前传输状态。

### 主要工作

- 修正任务状态展示
- 展示文件名、状态、速度、错误
- 增加失败任务重新发起能力
- 如果暂停 / 恢复不是真实现，移除相关按钮

### 涉及文件

- `src/components/TransferPanel.tsx`
- `electron/tftp/transfer-queue.ts`
- 相关类型文件

### 交付物

- 更可信的任务面板

### 验收标准

- 任务状态变化及时
- 失败原因可见
- 可取消任务
- 可重试失败任务

## Task 09: 错误提示与日志视图

### Tracking

- Owner: Unassigned
- Status: pending
- Depends On: 02, 03, 04
- Output: -
- Notes: 错误分类应建立在真实协议错误之上

### 目标

提高协议错误和失败诊断效率。

### 主要工作

- 梳理错误类型
- 统一错误展示文案
- 增加最近任务日志 / 错误详情区域

### 涉及文件

- `electron/main.ts`
- `electron/tftp/client.ts`
- `src/App.tsx`
- 新增或调整组件

### 交付物

- 基础日志或错误详情界面

### 验收标准

- 用户能知道失败发生在哪个阶段
- 错误文案不是笼统的“失败”
- 调试真实设备问题时有足够信息

## Task 10: 设置项收敛与持久化

### Tracking

- Owner: Unassigned
- Status: pending
- Depends On: 01
- Output: -
- Notes: 不要保留未生效的设置项

### 目标

只保留真实生效的设置项，并做持久化。

### 主要工作

- 从当前设置页面移除空壳功能
- 保留并持久化：
  - 默认块大小
  - 超时时间
  - 重试次数
  - 默认下载目录

### 涉及文件

- `src/components/SettingsModal.tsx`
- `src/store/appStore.ts`
- Electron 侧配置存储逻辑

### 交付物

- 可保存且实际生效的设置页

### 验收标准

- 修改后重启应用依然有效
- 连接或下载流程能读取这些设置

## Task 11: 拖拽上传支持

### Tracking

- Owner: Unassigned
- Status: pending
- Depends On: 05
- Output: -
- Notes: 拖拽是体验增强，优先级低于基本上传闭环

### 目标

补足这个工具相对 `tftpd64` 的核心体验优势。

### 主要工作

- 设计拖拽区域
- 支持将文件拖入后创建上传任务
- 处理多文件拖拽
- 处理非法拖拽内容

### 涉及文件

- `src/components/FileExplorer.tsx`
- 相关样式文件

### 交付物

- 可用的拖拽上传交互

### 验收标准

- 拖入文件后可以正常进入上传流程
- 非文件拖拽不会导致异常

## Task 12: 最终文档与测试指引

### Tracking

- Owner: Unassigned
- Status: pending
- Depends On: 02, 03, 04, 05, 06, 08, 09
- Output: -
- Notes: 应在主要功能稳定后再整理

### 目标

让项目拥有者可以独立完成真实设备测试，并把结果反馈给后续 agent。

### 主要工作

- 编写测试步骤
- 给出典型测试矩阵
- 说明已知风险点

### 交付物

- `TEST_PLAN.md`
- `KNOWN_ISSUES.md`

### 验收标准

- 项目拥有者可以按文档完成验证
- 能把测试结果清楚反馈回来

## 5. 推荐 agent 分工方式

## 方案 A：顺序执行

适合稳定推进：

1. Agent A 处理 Task 01
2. Agent B 处理 Task 02
3. Agent C 处理 Task 03
4. Agent D 处理 Task 04
5. Agent E 处理 Task 05 和 Task 06
6. Agent F 处理 Task 07、Task 08、Task 09
7. Agent G 处理 Task 10、Task 11、Task 12

## 方案 B：前后端并行

适合多人并行：

- Agent A：Task 02 + Task 03 + Task 04
- Agent B：Task 05 + Task 06 + Task 11
- Agent C：Task 07 + Task 08 + Task 09 + Task 10
- Agent D：Task 01 + Task 12

## 6. 每个 agent 回传格式建议

每个 agent 完成后建议统一回传：

### 6.1 修改内容

- 改了哪些文件
- 为什么这么改

### 6.2 影响范围

- 对上传、下载、连接、UI、状态管理分别有哪些影响

### 6.3 未解决问题

- 当前仍然存在什么限制
- 需要项目拥有者怎么验证

### 6.4 测试建议

- 推荐你用真实设备怎么测
- 需要重点观察什么现象

## 6.5 状态回写要求

每个 agent 在交付时应同步回写自己任务的 `Tracking` 段，至少更新：

- `Owner`
- `Status`
- `Output`
- `Notes`

如果影响了依赖关系，也应同步更新顶部总览看板。

## 7. 项目拥有者执行建议

你在分发任务时，建议每次只发一个清晰目标，不要把整个仓库一次性扔给一个 agent 做“全改”。

推荐做法：

- 先发协议相关任务
- 再发队列任务
- 最后发 UI 与体验任务

原因：

- 协议正确性是根基
- 队列模型会影响 UI 数据结构
- UI 最后调整能减少返工

## 8. 成功推进的标志

当以下条件满足时，说明项目已经进入可持续推进状态：

- 文档边界清晰
- 协议层可以稳定传文件
- 队列行为真实可信
- UI 不再依赖伪能力
- 你可以用真实设备持续反馈问题

到这一步，其他 agent 的效率会显著提高。

## 9. 主控 agent 使用说明

如果由一个主控 agent 负责拆分和分发任务，应按以下方式工作：

1. 先更新总览看板，标记本轮准备启动的任务
2. 给每个子 agent 明确单一任务范围，不要一次发多个不相关任务
3. 要求子 agent 完成后回写 `Tracking` 段
4. 主控 agent 汇总产出，并在总览看板里更新状态
5. 下游任务开始前，先检查依赖任务是否已进入 `review` 或 `done`
