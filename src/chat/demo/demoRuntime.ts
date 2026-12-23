import type { Message } from "@ag-ui/client";
import {
  BackendTransportAgent,
  type BackendTransportDisconnectEvent,
} from "./adapters/backendTransportAgent";
import { createAgent } from "./adapters/createAgent";
import {
  AgUiAgentSource,
  CompareChatRuntime,
  SingleAgentRuntime,
  addAssistantErrorMessage,
  addUserErrorMessage,
  clearErrorMessagesBeforeSend,
  createChatRuntimeQueueTarget,
  createMainBranchHistoryTurns,
  createQueueScheduler,
  createSubmissionQueue,
  removeAssistantErrorResponse,
  removeLastTurn,
  removeUserErrorMessage,
} from "../../core";
import type {
  ChatSourceMessageContext,
  QueueScheduler,
  SubmissionQueue,
} from "../../core";
import { StaticAnswerSource } from "./source/StaticAnswerSource";
import type { DemoMessage } from "./demoMessage";
import {
  observeAgUiAgentLifecycle,
  type AgUiLifecycleNotification,
} from "../../plugins";

export type { DemoMessage } from "./demoMessage";

export function createDemoRuntime() {
  return new CompareChatRuntime<string, DemoMessage>({
    threadId: "demo-thread",
    createInputMessage: (input, turnId) => ({
      id: `${turnId}:input`,
      role: "user",
      content: input,
    }),
    sources: [
      {
        branchId: "branch-a",
        label: "Branch A",
        source: new StaticAnswerSource<string, DemoMessage>({
          id: "static-a",
          label: "Branch A",
          resolve: async (input, context) => {
            await delay(200, context.signal);

            return [
              {
                id: `${context.turnId}:a:answer`,
                role: "assistant",
                content: `A answer: ${input}`,
              },
            ];
          },
        }),
      },
      {
        branchId: "branch-b",
        label: "Branch B",
        source: new StaticAnswerSource<string, DemoMessage>({
          id: "static-b",
          label: "Branch B",
          resolve: async (input, context) => {
            await delay(450, context.signal);

            return [
              {
                id: `${context.turnId}:b:answer`,
                role: "assistant",
                content: `B answer: ${input}`,
              },
            ];
          },
        }),
      },
    ],
  });
}

export interface BeComparisonRuntimeOptions {
  websocketUrl?: string;
  threadId?: string;
  /** New POC conversations start empty; existing demos retain their seeded history. */
  includeDemoHistory?: boolean;
  /** extension-poc handles errors within each Agent's original response branch. */
  handleRunErrors?: boolean;
}

export interface DemoRuntimeController<
  TRuntime extends CompareChatRuntime<string, DemoMessage> = CompareChatRuntime<
    string,
    DemoMessage
  >,
> {
  runtime: TRuntime;
  queue: SubmissionQueue<DemoSubmission>;
  scheduler: QueueScheduler<DemoSubmission>;
  addUserError(sourceBranchId?: string): Promise<void>;
  addAiError(sourceBranchId?: string): Promise<void>;
  removeUserMessage(): Promise<void>;
  removeUserError(): Promise<void>;
  removeAiError(): Promise<void>;
  removeAiResponse(sourceBranchId?: string): Promise<void>;
  clearErrors(): Promise<void>;
  cancelActiveTurn(): Promise<void>;
  retryUserError(message: DemoMessage): void;
  deleteLastTurn(): Promise<void>;
  dispose(): Promise<void>;
}

export interface DemoSubmission {
  text: string;
  referencedMessageId?: string;
  data?: Record<string, unknown>;
  attachments?: readonly unknown[];
}

export const DEMO_COMPARE_SOURCE_BRANCH_IDS = {
  agentA: "agent-a",
  agentB: "agent-b",
} as const;

export const DEMO_RETRY_USER_ERROR_PRIORITY = Number.MAX_SAFE_INTEGER;

type DemoCompareSourceBranchId =
  (typeof DEMO_COMPARE_SOURCE_BRANCH_IDS)[keyof typeof DEMO_COMPARE_SOURCE_BRANCH_IDS];

export type BeComparisonRuntimeController = DemoRuntimeController & {
  setSecondaryAgentEnabled(enabled: boolean): void;
  socket: {
    closeWithError(sourceBranchId: DemoCompareSourceBranchId): void;
  };
};

export type BeSingleRuntimeController = DemoRuntimeController<
  SingleAgentRuntime<string, DemoMessage>
> & {
  socket: {
    closeWithError(): void;
  };
};

export function createBeComparisonRuntime({
  websocketUrl = "ws://localhost:8080/ws/copilot",
  threadId = "ab-chat",
  includeDemoHistory = true,
  handleRunErrors = false,
}: BeComparisonRuntimeOptions = {}): BeComparisonRuntimeController {
  let secondaryAgentEnabled = true;
  const sourceAHistoryMessages = includeDemoHistory ? createSourceAMockHistory() : [];
  const agentA = createSocketAgent({
    websocketUrl,
    agentId: DEMO_COMPARE_SOURCE_BRANCH_IDS.agentA,
    description: "Agent A",
    threadId: `${threadId}:${DEMO_COMPARE_SOURCE_BRANCH_IDS.agentA}`,
    initialMessages: sourceAHistoryMessages,
    handleRunErrors,
  });
  const agentB = createSocketAgent({
    websocketUrl,
    agentId: DEMO_COMPARE_SOURCE_BRANCH_IDS.agentB,
    description: "Agent B",
    threadId: `${threadId}:${DEMO_COMPARE_SOURCE_BRANCH_IDS.agentB}`,
    handleRunErrors,
  });
  const sourceA = new DemoAgUiAgentSource({
    id: DEMO_COMPARE_SOURCE_BRANCH_IDS.agentA,
    label: "Agent A",
    agent: agentA,
  });
  const sourceB = new DemoAgUiAgentSource({
    id: DEMO_COMPARE_SOURCE_BRANCH_IDS.agentB,
    label: "Agent B",
    agent: agentB,
  });
  const unsubscribeAgentA = observeDemoAgentLifecycle(
    agentA,
    DEMO_COMPARE_SOURCE_BRANCH_IDS.agentA,
  );
  const unsubscribeAgentB = observeDemoAgentLifecycle(
    agentB,
    DEMO_COMPARE_SOURCE_BRANCH_IDS.agentB,
  );

  const runtime = new CompareChatRuntime<string, DemoMessage>({
    threadId,
    createInputMessage: (input, turnId) => ({
      id: `${turnId}:input`,
      role: "user",
      content: input,
    }),
    sources: [
      {
        branchId: DEMO_COMPARE_SOURCE_BRANCH_IDS.agentA,
        label: "Agent A",
        metadata: {
          agent: agentA,
        },
        source: sourceA,
      },
      {
        branchId: DEMO_COMPARE_SOURCE_BRANCH_IDS.agentB,
        label: "Agent B",
        metadata: {
          agent: agentB,
        },
        source: sourceB,
      },
    ],
    historyTurns: createMainBranchHistoryTurns({
      messages: sourceAHistoryMessages,
      sourceBranchId: DEMO_COMPARE_SOURCE_BRANCH_IDS.agentA,
      branchLabel: "Agent A",
      getCreatedAt: (_inputMessage, turnIndex) =>
        Date.now() - 1000 * 60 * (10 - turnIndex * 5),
      getSelection: () => ({
        score: 1,
        metadata: {
          sourceId: DEMO_COMPARE_SOURCE_BRANCH_IDS.agentA,
          history: true,
        },
      }),
    }),
  });

  const controller = createDemoRuntimeController(runtime, {
    getBranchIds: () =>
      secondaryAgentEnabled
        ? undefined
        : [DEMO_COMPARE_SOURCE_BRANCH_IDS.agentA],
  });
  if (!handleRunErrors) {
    agentA.onDisconnected = (event) => {
      void addSocketDisconnectError(
        runtime,
        controller.queue,
        DEMO_COMPARE_SOURCE_BRANCH_IDS.agentA,
        event,
      ).catch(reportSocketDisconnectError);
    };
    agentB.onDisconnected = (event) => {
      void addSocketDisconnectError(
        runtime,
        controller.queue,
        DEMO_COMPARE_SOURCE_BRANCH_IDS.agentB,
        event,
      ).catch(reportSocketDisconnectError);
    };
  }
  return {
    ...controller,
    setSecondaryAgentEnabled: (enabled) => {
      secondaryAgentEnabled = enabled;
    },
    dispose: async () => {
      unsubscribeAgentA();
      unsubscribeAgentB();
      await controller.dispose();
    },
    socket: {
      closeWithError: (sourceBranchId) => {
        const agent =
          sourceBranchId === DEMO_COMPARE_SOURCE_BRANCH_IDS.agentA
            ? agentA
            : agentB;
        agent.close({ notifyDisconnected: true });
      },
    },
  };
}

export interface BeSingleRuntimeOptions {
  websocketUrl?: string;
  threadId?: string;
}

export function createBeSingleRuntime({
  websocketUrl = "ws://localhost:8080/ws/copilot",
  threadId = "single-chat",
}: BeSingleRuntimeOptions = {}): BeSingleRuntimeController {
  const historyMessages = createSingleAgentMockHistory();
  const agent = createSocketAgent({
    websocketUrl,
    agentId: "agent-single",
    description: "Single Agent",
    threadId,
    initialMessages: historyMessages,
  });
  const source = new DemoAgUiAgentSource({
    id: "agent-single",
    label: "Single Agent",
    agent,
  });
  const unsubscribeAgent = observeDemoAgentLifecycle(agent, "agent-single");

  const runtime = new SingleAgentRuntime<string, DemoMessage>({
    threadId,
    branchId: "agent-single",
    branchLabel: "Single Agent",
    metadata: {
      agent,
    },
    createInputMessage: (input, turnId) => ({
      id: `${turnId}:input`,
      role: "user",
      content: input,
    }),
    source,
    historyMessages,
  });

  const controller = createDemoRuntimeController(runtime);
  agent.onDisconnected = (event) => {
    void addSocketDisconnectError(
      runtime,
      controller.queue,
      "agent-single",
      event,
    ).catch(reportSocketDisconnectError);
  };
  return {
    ...controller,
    dispose: async () => {
      unsubscribeAgent();
      await controller.dispose();
    },
    socket: {
      closeWithError: () => {
        agent.close({ notifyDisconnected: true });
      },
    },
  };
}

export function createDemoRuntimeController<
  TRuntime extends CompareChatRuntime<string, DemoMessage>,
>(
  runtime: TRuntime,
  options: { getBranchIds?: () => readonly string[] | undefined } = {},
): DemoRuntimeController<TRuntime> {
  const queue = createSubmissionQueue<DemoSubmission>();
  const runtimeTarget = createChatRuntimeQueueTarget<DemoSubmission, string>({
    runtime,
    toInput: (item) => item.payload.text,
    toRunOptions: (item) => {
      const referencedMessageId = item.payload.referencedMessageId;
      const branchIds = options.getBranchIds?.();
      if (!referencedMessageId && !branchIds) {
        return undefined;
      }

      return {
        branchIds,
        ...(referencedMessageId
          ? {
              inputMessage: {
                id: `${item.id}:input`,
                role: "user",
                content: item.payload.text,
                referencedMessageId,
              } as DemoMessage,
            }
          : {}),
      };
    },
  });
  const scheduler = createQueueScheduler({
    queue,
    target: {
      ...runtimeTarget,
      dispatch: async (item, context) => {
        await clearErrorMessagesBeforeSend(runtime);
        await runtimeTarget.dispatch(item, context);
      },
    },
  });

  return {
    runtime,
    queue,
    scheduler,
    addUserError: (sourceBranchId) =>
      addUserErrorMessage(
        runtime,
        "This message could not be sent.",
        sourceBranchId,
      ),
    addAiError: (sourceBranchId) =>
      addAssistantErrorMessage(
        runtime,
        {
          content: {
            message: "The connection was interrupted. Please try again.",
            code: DEMO_AI_ERROR_SCENARIO_CODE,
          },
        },
        sourceBranchId,
      ),
    removeAiError: () => removeAssistantErrorResponse(runtime),
    removeAiResponse: async (sourceBranchId) => {
      const target = resolveLastAssistantResponseTarget(
        runtime,
        sourceBranchId,
      );
      if (target) {
        await runtime.removeBranchResponse(target.turnId, target.branchId);
      }
    },
    removeUserMessage: async () => {
      const turnId = runtime.getSnapshot().turnIds.at(-1);
      if (turnId) {
        await runtime.removeTurnInput(turnId);
      }
    },
    removeUserError: () => removeUserErrorMessage(runtime),
    clearErrors: () => clearErrorMessagesBeforeSend(runtime),
    cancelActiveTurn: async () => {
      const turnId = runtime.getSnapshot().activeTurnId;
      if (turnId) {
        await runtime.cancel({ turnId });
      }
    },
    retryUserError: (message) => {
      const text = getUserErrorText(message);
      if (text !== undefined) {
        queue.enqueue(
          { text },
          { priority: DEMO_RETRY_USER_ERROR_PRIORITY },
        );
      }
    },
    deleteLastTurn: () => removeLastTurn(runtime),
    dispose: async () => {
      scheduler.dispose();
      await runtime.dispose();
    },
  };
}

const DEMO_AI_ERROR_SCENARIO_CODE = "DEMO_AI_ERROR_WITH_CONTEXT";

class DemoAgUiAgentSource extends AgUiAgentSource<string> {
  public override addLocalMessage(
    message: Message,
    context: ChatSourceMessageContext,
  ): void {
    if (!isDemoAiErrorScenario(message)) {
      super.addLocalMessage(message, context);
      return;
    }

    const toolCallId = `${message.id}:tool-call`;
    this.agent.addMessages([
      {
        id: `${message.id}:reasoning`,
        role: "reasoning",
        content: "Checking the connection and preparing a recovery path.",
      },
      {
        id: `${message.id}:tool`,
        role: "tool",
        toolCallId,
        content: "Connection probe failed before the final answer.",
      },
      message,
    ]);
  }
}

function isDemoAiErrorScenario(message: Message) {
  const content: unknown = message.content;
  return (
    message.role === "activity" &&
    content !== null &&
    typeof content === "object" &&
    "code" in content &&
    content.code === DEMO_AI_ERROR_SCENARIO_CODE
  );
}

function resolveLastAssistantResponseTarget(
  runtime: CompareChatRuntime<string, DemoMessage>,
  sourceBranchId?: string,
): { turnId: string; branchId: string } | undefined {
  const snapshot = runtime.getSnapshot();
  const turnId = snapshot.turnIds.at(-1);
  if (!turnId) return undefined;

  const turn = snapshot.turnsById[turnId];
  const branchId =
    sourceBranchId === undefined
      ? turn?.branchIds.length === 1
        ? turn.branchIds[0]
        : undefined
      : turn?.branchIds.find(
          (candidateId) =>
            snapshot.branchesById[candidateId]?.sourceId === sourceBranchId,
        );
  if (!branchId) {
    throw new Error(`Unable to resolve a response Branch for turn "${turnId}".`);
  }

  return { turnId, branchId };
}

function getUserErrorText(message: DemoMessage) {
  if (
    message.role !== "user" ||
    message.status?.trim()?.toLowerCase() !== "error" ||
    typeof message.content !== "string"
  ) {
    return undefined;
  }

  return message.content;
}

async function addSocketDisconnectError(
  runtime: CompareChatRuntime<string, DemoMessage>,
  queue: SubmissionQueue<DemoSubmission>,
  sourceBranchId: string,
  event: BackendTransportDisconnectEvent,
) {
  const canAddMessage = await waitUntilRuntimeStopsRunning(runtime);
  if (!canAddMessage || queue.size > 0) {
    return;
  }

  await addAssistantErrorMessage(
    runtime,
    {
      content: {
        message: "Socket disconnected. Send a new message to reconnect.",
        code: "SOCKET_DISCONNECTED",
        detail: event.error.message,
        closeCode: event.code,
      },
    },
    sourceBranchId,
  );
}

function reportSocketDisconnectError(error: unknown) {
  console.error("Failed to add Socket disconnect Error Message.", error);
}

function waitUntilRuntimeStopsRunning(
  runtime: CompareChatRuntime<string, DemoMessage>,
): Promise<boolean> {
  const status = runtime.getSnapshot().status;
  if (status !== "running") {
    return Promise.resolve(status !== "closed");
  }

  return new Promise((resolve) => {
    let unsubscribe: () => void = () => undefined;
    const checkStatus = () => {
      const nextStatus = runtime.getSnapshot().status;
      if (nextStatus === "running") {
        return;
      }

      unsubscribe();
      resolve(nextStatus !== "closed");
    };
    unsubscribe = runtime.subscribe(checkStatus);
    checkStatus();
  });
}

function createSocketAgent({
  websocketUrl,
  agentId,
  description,
  threadId,
  initialMessages = [],
  handleRunErrors = false,
}: {
  websocketUrl: string;
  agentId: string;
  description: string;
  threadId: string;
  initialMessages?: Message[];
  handleRunErrors?: boolean;
}) {
  return createAgent({
    transport: "websocket",
    url: websocketUrl,
    options: {
      agentId,
      description,
      threadId,
      initialMessages,
      handleRunErrors,
    },
  });
}

function observeDemoAgentLifecycle(
  agent: BackendTransportAgent,
  sourceId: string,
) {
  return observeAgUiAgentLifecycle(agent, {
    sourceId,
    onNotification: handleDemoAgUiLifecycleNotification,
  });
}

function handleDemoAgUiLifecycleNotification(
  _notification: AgUiLifecycleNotification,
) {
  // TODO: Forward normalized AG-UI lifecycle notifications to business Zustand actions.
}

export function createSourceAMockHistory(): DemoMessage[] {
  return [
    {
      id: "history-a-1:user",
      role: "user",
      content: "帮我总结一下发布 ID 2131 的风险。",
    },
    {
      id: "history-a-1:assistant",
      role: "assistant",
      content:
        "已确认发布 ID 2131。当前主要风险集中在发布说明缺少回滚口径、灰度观察指标不完整，以及上线后通知链路需要补充负责人。",
    },
    {
      id: "history-a-2:user",
      role: "user",
      content: "如果今晚发布，优先处理哪几个风险？",
    },
    {
      id: "history-a-2:assistant",
      role: "assistant",
      content: `## 发布风险评估

> **结论：** 今晚可以发布，但必须先关闭 P0 风险，并为 P1 风险指定负责人。

| 优先级 | 风险项 | 当前状态 | 建议动作 |
| :--- | :--- | :---: | :--- |
| P0 | 回滚验证记录 | 未完成 | 补跑回滚演练并上传记录 |
| P0 | 灰度指标阈值 | 待确认 | 明确错误率和延迟阈值 |
| P1 | 客服通知模板 | 草稿 | 发布前完成审核 |

### 快捷操作

| [生成检查单](#action:checklist) | [查看回滚方案](#action:rollback) |
| --- | --- |
| [AG-UI 文档](https://docs.ag-ui.com/) | [React 文档](https://react.dev/) |

### 今晚执行顺序

1. 运行发布前检查命令。
2. 确认回滚负责人和观察窗口。
3. 完成灰度后再扩大流量。

- [x] 发布说明已完成
- [ ] 回滚记录已归档
- [ ] 观察指标已确认

相关资料：[AG-UI 文档](https://docs.ag-ui.com/)

\`\`\`bash
pnpm release:check --id 2131 --strict
\`\`\``,
      actions: [
        {
          id: "checklist",
          label: "生成检查单",
          result: "检查单已生成：2 个 P0 项、1 个 P1 项等待处理。",
        },
        {
          id: "rollback",
          label: "查看回滚方案",
          result: "回滚方案：停止扩量，回退版本，并持续观察核心指标 15 分钟。",
        },
      ],
    },
  ];
}

function createSingleAgentMockHistory(): DemoMessage[] {
  return [
    {
      id: "history-single-0:assistant",
      role: "assistant",
      content: "test",
    },
    {
      id: "history-single-1:user",
      role: "user",
      content: "先帮我看一下当前发布准备情况。",
    },
    {
      id: "history-single-1:assistant",
      role: "assistant",
      content:
        "当前发布准备还缺两项确认：发布窗口负责人和回滚验证记录。建议先补齐这两项，再进入最终确认。",
    },
    {
      id: "history-single-2:user",
      role: "user",
      content: "如果只能先补一项，应该选哪个？",
    },
    {
      id: "history-single-2:assistant",
      role: "assistant",
      content: `### 建议：优先补回滚验证记录

回滚记录直接决定故障后的恢复可信度，负责人则可以在发布窗口前临时确认。

| 检查项 | 权重 | 结果 |
| --- | ---: | --- |
| 回滚脚本可执行 | 40% | 通过 |
| 数据兼容性验证 | 35% | 待补充 |
| 负责人确认 | 25% | 待确认 |

**下一步：** 执行 \`rollback:verify\`，然后把结果附到发布单。

> 不要在缺少数据兼容性验证时直接扩大灰度范围。`,
      actions: [
        {
          id: "verify",
          label: "开始验证",
          result: "验证任务已创建，等待数据兼容性检查结果。",
        },
      ],
    },
  ];
}

function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }

    const timeout = window.setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        window.clearTimeout(timeout);
        reject(new DOMException("Aborted", "AbortError"));
      },
      { once: true },
    );
  });
}
