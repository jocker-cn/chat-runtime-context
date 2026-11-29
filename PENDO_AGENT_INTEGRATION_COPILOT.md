# Pendo AI 对话采集接入说明（给 Copilot）

请在现有 Next.js + React + TypeScript 业务中接入 Pendo Agent Analytics。先定位实际发送、BE 返回会话信息、回答结束、用户评价的业务节点，再完成最小改动。

## 1. 已确定的接入方式

- 公司已经购买 Pendo，根节点已有官方安装脚本；不要重复安装 SDK，不新增 PendoProvider。
- 使用公司业务 App 中创建的 Pendo Agent ID，采集方式为 **Full conversations**。
- 使用 `window.pendo.trackAgent(eventType, agenticProperties, properties)`，或项目中已有的同名轻量封装。
- 用户 ID 保持现有企业用户 ID，不拼接环境。
- 市场字段使用项目现有的 **`wiMarket`**，例如 `retail-hk`；业务自定义事件属性显式传递该字段。
- 项目已有明确的回答结束节点；不要根据 SSE 断开、超时、文本变化或每个 chunk 自行推断结束。
- 不要求迁移 queue、Chat Runtime 或其他聊天架构；不修改发送、取消、重试和历史查询的业务语义。

## 2. 方法签名与参数位置

```ts
trackAgent(eventType, agenticProperties, properties?);
```

| 参数 | 传什么 |
| --- | --- |
| `eventType` | `prompt`、`agent_response` 或 `user_reaction` |
| 第二个参数 `agenticProperties` | Pendo 定义的 Agent、会话、消息、正文、模型、工具、附件等字段 |
| 第三个参数 `properties` | 自定义业务属性，如 `wiMarket`、`entry`、`durationMs`、`toolCallCount` |

第二个参数的字段要保持官方名称；额外业务字段放第三个参数。不要将整个 user message、请求参数或 BE 响应对象直接展开上传。

## 3. 必填字段与 ID 映射

| 字段 | 类型 | 来源与规则 |
| --- | --- | --- |
| `agentId` | string | Pendo 后台取得的 Agent ID，作为配置传入；不是 sessionId、App ID 或模型名称 |
| `conversationId` | string | 业务 `sessionId`；同一聊天会话保持一致 |
| `messageId` | string | 该条消息的稳定 ID；用户问题和回答必须不同 |
| `content` | string | 问题正文、最终回答正文，或评价值 |

ID 处理要求：

1. 用户消息还没有 BE messageId 时，前端可生成一次 `prompt:${crypto.randomUUID()}`，保存在该次请求的上下文里。
2. 如果 BE 在上报前已提供用户消息 ID，可直接使用它。一旦上报，不再换成另一个 ID 重报同一条消息。
3. 新会话发送时还没有 sessionId，就暂存这次问题，等 BE 首次返回 sessionId 后再上报 prompt；随后使用相同 sessionId 上报回答。
4. BE 如果只返回回答消息 ID，不能把它同时用于用户问题。回答使用该 ID，用户问题保留独立 ID。
5. 网络重试或重复结束通知复用同一消息 ID，并利用现有业务状态避免重复上报；不要每次 trackAgent 调用都生成 UUID。
6. 用户真正发送新问题、重新生成另一条回答时，使用对应的新消息 ID。
7. 多个并发请求的数据分别保存在各自请求上下文中，不使用全局“最后一条问题”变量。

## 4. 三个业务节点的调用示例

以下片段按业务已有节点接入，不要求创建新的聊天控制器。字段路径、导入路径按目标项目调整。不要上传示例占位值。

### A. 用户实际提交问题

发送时保存问题快照；如果已有 sessionId，可以立即上报，否则在 BE 返回 sessionId 的节点上报。

```ts
// 每次真实提交只创建一次，保存到该次请求已有的上下文中。
const pendingPrompt = {
  messageId: `prompt:${crypto.randomUUID()}`,
  content: userMessage.content,
  suggestedPrompt: isSuggestedQuestion,
  files: uploadedFiles.map(file => ({
    type: file.type, // 按实际数据映射，例如 "pdf" / "csv"
    name: file.name,
  })),
  wiMarket,
};

// 已有 sessionId，或 BE 首次返回 sessionId 后执行一次：
trackAgent("prompt", {
  agentId: pendoAgentId,
  conversationId: sessionId,
  messageId: pendingPrompt.messageId,
  content: pendingPrompt.content,
  suggestedPrompt: pendingPrompt.suggestedPrompt,
  agentFilesUploaded: pendingPrompt.files,
}, {
  wiMarket: pendingPrompt.wiMarket,
  entry: "chat",
});
```

只在业务实际接受提交后采集，不在渲染或按钮点击但未提交成功的路径里采集。历史消息恢复不产生新 prompt 事件。

### B. 回答的明确结束节点

```ts
trackAgent("agent_response", {
  agentId: pendoAgentId,
  conversationId: sessionId,
  messageId: assistantMessageId, // BE 返回的回答消息 ID
  content: fullAnswer,          // 最终显示给用户的完整回答
  toolsUsed: toolNames,         // 可选，只传实际获取到的工具名称数组
  agentModelsUsed: modelNames,  // 可选，例如 ["your-model"]
  agentSubagentsUsed: subagentNames, // 可选
}, {
  wiMarket,
  durationMs,                   // 可选，业务测得的耗时，单位毫秒
  toolCallCount,                // 可选，实际调用次数，不是工具种类数
});
```

- 每条回答在明确结束节点上报一次，不对每个 SSE chunk 或每个工具事件发送 agent_response。
- 多个 Agent 各自生成用户可见回答时，每条回答使用自己的 messageId，不能共用一个 ID。
- 不把失败提示、取消通知或工具输出伪装成最终回答。失败/取消后若没有正式回答，第一阶段不发送 agent_response；问题已提交时仍可保留 prompt。
- 第三个参数里的耗时、次数等都是自定义属性，不会自动变成 Pendo 的工具执行 Trace。
- 省略没有数据的可选字段；未知工具信息不要伪造成已确认的空工具列表。

### C. 用户评价某条回答

```ts
trackAgent("user_reaction", {
  agentId: pendoAgentId,
  conversationId: sessionId,
  messageId: assistantMessageId, // 必须复用被评价回答的消息 ID
  content: "positive",
  agentUserReactionComments: ["回答有帮助"], // 可选，仅在用户确实提交文字评价时传
}, { wiMarket });
```

| 用户操作 | `content` |
| --- | --- |
| 点赞 | `positive` |
| 点踩 | `negative` |
| 取消评价 | `unreact` |

不要为评价重新生成消息 ID。评价变化后按实际操作再次上报即可。

## 5. 可选官方字段的含义

| 字段 | 类型 | 含义 |
| --- | --- | --- |
| `suggestedPrompt` | boolean | 用户是否点击系统给出的推荐/快捷问题发起；自己输入为 false，省略时默认 false |
| `agentFilesUploaded` | `{ type: string; name: string }[]` | 本次消息交互中用户上传的文件类型、名称，不包含文件内容，也不是回答生成的下载文件列表 |
| `toolsUsed` | string[] | 为生成这次回答实际调用的工具名称，例如 web_search、document_search |
| `agentModelsUsed` | string[] | 为生成回答使用的模型名称，支持多模型 |
| `agentSubagentsUsed` | string[] | 本次调用的内部子 Agent 名称 |
| `agentUserReactionComments` | string[] | 用户评价时实际提交的文字反馈 |

没有使用推荐问题、附件、工具或模型信息时，不必为字段填充假数据。
模型字段统一使用 `agentModelsUsed`；部分旧示例中的 modelUsed / agentModelUsed 不作为本次接入字段。

## 6. BE 工具调用如何交给前端

第一阶段只需要回答级工具统计。BE 可以在现有 SSE 事件或最终返回中增加相关信息，字段名由现有协议决定，前端映射到 Pendo 字段：

```json
{
  "toolsUsed": ["web_search", "document_search"],
  "agentModelsUsed": ["your-model"],
  "agentSubagentsUsed": ["research"],
  "toolCallCount": 5
}
```

工具名称按实际调用整理，可去重展示工具种类；如果还需要次数，则单独返回真实 toolCallCount，不能拿去重后的数组长度冒充调用次数。
如果前端拿不到 BE 内部工具信息，先只接问题、回答、评价，并明确标记工具统计尚未接入；不要从回答文本猜测。

如果需要每次工具的调用顺序、输入输出、耗时、错误和层级关系，需要 BE 接入 Pendo Python/TypeScript SDK 的 Trace。仅传 toolsUsed 不会生成调用链，不用前端伪造 agent_trace。
本次前端接入不需要额外实现后端 Trace。

## 7. 现有封装与开关

- 优先复用目标项目已有的 trackAgent 封装；本参考模块公开了 `trackAgent` 及 AgentMessageProperties、AgentReactionProperties、TrackAgent 类型。
- 这些 TypeScript 类型是本地根据官方协议定义的，不是从 Pendo 官方类型包导入。
- `snapshotAgentArgs` 是封装内部的对象/数组复制函数，不是 Pendo API，也不是业务要传的参数，不需要业务调用。
- 本参考封装依赖根安装脚本设置的 `window.__appPendoConfig.enabled`。复制到目标项目时核对当前脚本与封装开关一致，不要直接删除业务 market 开关，也不要因为 SDK 已存在就绕过停用条件。
- 本参考仓库的脚本参数仍叫 environment；目标业务已经使用 wiMarket 时，保持目标业务现有命名，本次调用在第三个参数显式传 wiMarket，不自动改回 environment。
- 业务页面必须能在自身运行上下文调用 window.pendo.trackAgent；仅扩展隔离上下文里存在的方法，不等于网页可直接调用。遇到此情况应报告接入阻塞，不重复注入第二套 SDK。
- SSR、未启用、SDK 缺失或异常不能影响聊天。SDK 加载中的排队由官方脚本完成，不新增私有事件队列和无限重试。
- content 会发送真实问题与回答正文；保留业务已有的内容处理及 Pendo redaction 设置。上传文件名并不等于上传文件正文。

## 8. 验证与交付

请完成以下实际验证，并汇报修改文件与验证结果：

1. 根脚本只加载一次，使用正确的公司 App ID 和 Pendo Agent ID。
2. 提交一个新问题：产生一个 prompt；在 BE 首次返回 sessionId 后上报的路径也能工作。
3. 收到多个 SSE chunk：仅明确结束时产生一个 agent_response。
4. 两者 conversationId 相同、messageId 不同；发送第三个参数的 wiMarket 正确。
5. 点赞、点踩、取消评价关联同一条回答 ID。
6. 重复结束通知、React 重渲染、历史加载不产生额外消息事件；并发请求不串消息或会话。
7. 无附件、没有工具信息、未启用、SDK 被拦截等情况不影响正常聊天。

先通过 Pendo debugger 的事件日志核对实际事件，再到 Product → Agent Analytics → 目标 Agent → Conversations 查看。
Conversations 按小时批处理，通常下一批整点开始后的 15 分钟内可见；不能只凭列表未立即出现就反复发送同一条测试消息。
本地防重复标记只表示已调用上报，不是服务端确认；flushNow 也不提供成功送达确认。

## 官方参考

- [Conversations API：参数、消息顺序和处理周期](https://support.pendo.io/hc/en-us/articles/41103585431707-Send-conversation-events-using-the-client-side-or-server-side-API)
- [Conversation properties：必填与可选字段](https://support.pendo.io/hc/en-us/articles/51793357149467-Conversation-properties)
- [配置 Agent 与 Full conversations](https://support.pendo.io/hc/en-us/articles/41103266988699-Add-and-configure-AI-agents-in-Pendo)
- [理解工具调用 Trace](https://support.pendo.io/hc/en-us/articles/51793557975451-Understand-and-review-agent-traces)
