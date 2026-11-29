# 运行、消息与导航

## 沿一次提交找所有者

| 路径 | 维护约束 |
| --- | --- |
| `src/core/queue/` → `src/core/chat/queue/` | Composer 提交进入 SubmissionQueue。Scheduler 领取一条，target 空闲才派发；成功 ack、失败保留供 retry、派发取消时 release。调度策略与运行错误策略留在已有队列/target，勿从按钮直接并发调用 Runtime。 |
| `src/chat/demo/adapters/` | `createAgent` 以 transport 判别 SSE/WebSocket，共用 `BackendTransportAgent` 与消息转换。当前工作台默认 SSE 地址为 `/api/deepseek/chat/stream`，可由 `VITE_COPILOT_SSE_URL` 覆盖。变更请求字段要核对 serializer 和实际 BE。 |
| `src/core/chat/source/` → `runtime/` | AG-UI 的 `agent.messages` 经 `AgUiAgentSource.messageReader` 暴露。Single/Compare 管 Turn、Branch、选择和运行状态，BranchMessageHub 按 Source 投影消息，合并帧通知并在终态收齐最后一次变更。复用 reader 和稳定快照，勿为每个 token 复制整棵历史。 |
| `src/core/chat/view/` → `frame/` → 业务 renderer | View 订阅拓扑，Branch 读自己的消息，Frame 将 message 与 render context 交给 Card。当前 `groupAdjacentMessages` 产出每个非空分支的一组响应；业务关联无需改变通用 group 的含义。 |
| `src/core/chat/operations/`、`history/` | 沿既有操作区分删除输入、某分支回答、整轮及临时消息。多 Source 删除可能部分成功，已成功的投影要一致，重试删除不存在的 ID 应安全。历史恢复使用已有主分支 helper。 |

**A/B。** `ExtensionPocPage` 的开关更新 controller，target 派发时选择来源。当前运行和历史轮次保留原有分支。工作台从 A 的主路径持久化和展示历史，mock 可为两个 Agent 分别复制上下文。新增分支错误走 `submitBranchError`，等待 Runtime 空闲后给目标来源新增错误轮次；发送前沿用尾部错误清理。

**取消。** 从 `runtime.cancel()` 沿 Source/AbortSignal 到 transport。WebSocket 对进入 run 的同一次取消幂等，停止订阅并保留连接；自定义 transport 实现 `cancel(input)` 才会通知 BE。本地 cancelled 只描述本地状态。改动时检查取消、迟到更新和 dispose 后的行为。[传输与取消约定](../../../../README.md)

## 新增消息行为

1. 先在 `src/chat/demo/demoRenderer.tsx` 核对 role 与按顺序首个命中的 condition，保留 fallback。MCP App、Workflow、AI 错误和 Thinking activity 各走对应的 Card。展示专用字段在业务消息与适配层解释。
2. 以渲染上下文的 `turnId/branchId` 限定范围，以实际消息 ID 标识卡片。当前 `adapters/backendMessage.ts` 按 run 转换事件，`workflowActivity.ts` 按 kind 与调用 ID 合并更新，`WorkflowStatusCard.tsx` 用 `parentToolCallId` 关联内外调用。不可仅凭名称或相邻到达推断父子；单独的 MCP 调用也可显示。给同名并发、结果先到、重复通知、外层工具迟于 MCP 完成分别验证。缺少关联字段时保留独立记录或暴露缺口。
3. 保持三个展示模式共用同一组业务事实。单行展示当前步骤，列表可展开详情，图标行更新同一调用状态。Thinking 支持流式更新与工具启动后的折叠。终态收到迟到的 pending/running 不应倒退，缺失结果不能报成功。修改时同时看快照、流式和 A/B 分支隔离。
4. 页面经 `ChatRuntimeView.extensions` 提供会话能力。依照 `ExtensionPocPage.tsx`，在已有 `sessionExtensions` 增加窄回调或按 scope/key 订阅的值。例如 `getWorkflowMode` 读现有 store 并给出默认 `icons`，其余组装仍依赖 controller。卡片用 `useChatExtensions` / `useChatExtension`，展示弹窗由需要它的消息组件拥有。无需专门为某个模式再加 Context、全页 Dialog Provider 或 store 工厂。
5. 消息编辑只改该 Card 的展示副本；引用定位、再次发送、持久化与模型上下文仍读原消息。卸载/刷新恢复，取消编辑恢复焦点。新增 Markdown 业务块时分别识别围栏和校验 payload，在原位置渲染已注册组件；保留普通 Markdown 和普通代码块，流式半截 JSON 暂缓业务组件渲染。指南里的订单/商品是接入示例。[中文指南](../../../../CODE_BLOCK_COMPONENT_GUIDE.zh-CN.md) · [English guide](../../../../CODE_BLOCK_COMPONENT_GUIDE.en.md)

## 导航与无障碍

导航轨通过 `useChatTurnNavigation` 订阅拓扑，用稳定 Turn/输入消息 ID 缓存 marker。普通列表在用户跳转时由 viewport adapter 定位 `data-turn-id`；引用通过 `data-message-id` 定位。只为悬浮或键盘聚焦的预览读取所选分支，不挂载真实业务卡片、不随 token 测量全部历史。可见项高亮、刻度区滚动与聊天视口滚动分别验证，遵守 reduced motion。实际虚拟列表、历史分页及拖动浏览仍属规划。

Rail 使用 button、可见项 aria-current 及 hover/focus 预览，保持 transcript 自己的 roving tabindex。组容器 Enter 进入内部控件，控件自身 Enter 保留原行为，Esc 返回组；离开组或打开对话框后不要争抢焦点。保留卸载时 observer、订阅和 tabindex 恢复。

**测试入口**　`test/core/chat/runtime/`、`test/core/chat/queue/`、`test/core/queue/`、`test/core/view/`、`test/core/frame/`、`test/plugins/chat-turn-navigation/`。业务转换、工作流与消息编辑从 `test/chat/demo/` 查。
