import type { RunAgentInput } from "@ag-ui/client";
import {
  addAssistantErrorMessage,
  AgUiAgentSource,
  CompareChatRuntime,
  clearErrorMessagesBeforeSend,
  createChatRuntimeQueueTarget,
  createMainBranchHistoryTurns,
  createQueueScheduler,
  createSubmissionQueue,
  type AssistantErrorMessageInput,
  type QueueScheduler,
  type SubmissionQueue,
} from "../../../core";
import { createAgent } from "../adapters/createAgent";
import { createChartTranscript } from "./workbench/chartTranscript";
import type { DemoMessage } from "../demoMessage";
import { createResponseTraceStore, type ResponseTraceStore } from "../../../features/ai-response-trace";
import { createAgUiResponseTraceObserver, type ResponseTraceMessageRef } from "../../../plugins/ag-ui-response-trace";
import type { CommandDraft, CommandSubmission } from "../../../features/plugin-command";

type CommandRequest = Pick<CommandSubmission, "submissionId" | "parts">;
type ChatInput = string | { text: string; parameters: { forwardedProps: CommandRequest } };

export interface ChatSubmission {
  text: string;
  referencedMessageId?: string;
  command?: CommandRequest;
  commandDraft?: CommandDraft;
}

export interface ExtensionPocRuntimeOptions {
  sseUrl?: string;
  threadId?: string;
  history?: readonly DemoMessage[];
}

export interface ExtensionPocRuntimeController {
  runtime: CompareChatRuntime<ChatInput, DemoMessage>;
  queue: SubmissionQueue<ChatSubmission>;
  scheduler: QueueScheduler<ChatSubmission>;
  responseTraces: ResponseTraceStore;
  readText(message: DemoMessage): string;
  restoreChart(body: string): string;
  historyKey(): string;
  readHistory(): DemoMessage[];
  resolveResponseTrace(message: ResponseTraceMessageRef): string | undefined;
  /** Changes sources for subsequent dispatches, without cancelling an active run. */
  setSecondaryAgentEnabled(enabled: boolean): void;
  /** Always creates a separate error Turn after the target run and Runtime settle. */
  submitBranchError(branchId: string, error: AssistantErrorMessageInput<DemoMessage>): Promise<void>;
  dispose(): Promise<void>;
}

export function createExtensionPocRuntime({
  sseUrl = "/api/deepseek/chat/stream",
  threadId = "extension-poc",
  history = [],
}: ExtensionPocRuntimeOptions = {}): ExtensionPocRuntimeController {
  let secondaryAgentEnabled = true;
  let disposed = false;
  const transcript = createChartTranscript();
  const initial = history.map(transcript.compact);
  const responseTraces = createResponseTraceStore();
  const traceObserver = createAgUiResponseTraceObserver(responseTraces);
  const sources = ["agent-a", "agent-b"].map((branchId, index) => {
    const label = index === 0 ? "Agent A" : "Agent B";
    const agent = createAgent({
      transport: "sse",
      url: sseUrl,
      options: {
        agentId: branchId,
        description: label,
        threadId: `${threadId}:${branchId}`,
        // Both renderers start from the visible transcript. The server keeps model context per branch.
        initialMessages: structuredClone(initial),
        handleRunErrors: true,
        showWorkflow: true,
        transport: { serializeRun: serializeChatStreamRun },
      },
    });
    agent.use(transcript.middleware);
    traceObserver.observe(agent, branchId);
    const source = new AgUiAgentSource<ChatInput>({ id: branchId, label, agent });
    return { branchId, label, metadata: { agent, liveMessageReader: source.messageReader }, source };
  });
  const runtime = new CompareChatRuntime<ChatInput, DemoMessage>({
    threadId,
    createInputMessage: (input, turnId) => ({ id: `${turnId}:input`, role: "user", content: typeof input === "string" ? input : input.text }),
    sources,
    historyTurns: createMainBranchHistoryTurns({ messages: initial, sourceBranchId: "agent-a" }),
  });
  const queue = createSubmissionQueue<ChatSubmission>();
  const target = createChatRuntimeQueueTarget<ChatSubmission, ChatInput>({
    runtime,
    toInput: ({ payload }) => payload.command
      ? { text: payload.text, parameters: { forwardedProps: payload.command } }
      : payload.text,
    toRunOptions: (item) => ({
      branchIds: secondaryAgentEnabled ? undefined : ["agent-a"],
      ...(item.payload.referencedMessageId || item.payload.commandDraft ? {
        inputMessage: {
          id: `${item.id}:input`,
          role: "user" as const,
          content: item.payload.text,
          referencedMessageId: item.payload.referencedMessageId,
          commandDraft: item.payload.commandDraft,
        },
      } : {}),
    }),
  });
  const scheduler = createQueueScheduler({
    queue,
    target: {
      ...target,
      dispatch: async (item, context) => {
        await clearErrorMessagesBeforeSend(runtime);
        await target.dispatch(item, context);
      },
    },
  });

  return {
    runtime,
    queue,
    scheduler,
    responseTraces,
    readText: transcript.readText,
    restoreChart: transcript.restoreChart,
    // Compare short session references first. Expand chart contents only for a real write.
    historyKey: () => JSON.stringify(readChatHistory(runtime)),
    readHistory: () => readChatHistory(runtime).map(transcript.restore),
    resolveResponseTrace: traceObserver.resolveMessage,
    setSecondaryAgentEnabled: (enabled) => { secondaryAgentEnabled = enabled; },
    submitBranchError: async (branchId, error) => {
      const sourceId = runtime.getSnapshot().branchesById[branchId]?.sourceId;
      if (!sourceId) { throw new Error(`Unknown Agent branch: ${branchId}`); }
      while (!disposed && runtime.getSnapshot().status === "running") {
        await waitUntilRuntimeStopsRunning(runtime);
      }
      if (disposed || runtime.getSnapshot().status === "closed") {
        throw new Error("Chat session closed; error submission cancelled.");
      }
      await addAssistantErrorMessage(runtime, error, sourceId);
    },
    dispose: async () => {
      disposed = true;
      scheduler.dispose();
      await runtime.dispose();
      traceObserver.dispose();
      responseTraces.dispose();
      transcript.dispose();
    },
  };
}

/** Persist the first Agent's transcript, matching the normal history loading path. */
function readChatHistory(runtime: CompareChatRuntime<ChatInput, DemoMessage>): DemoMessage[] {
  const snapshot = runtime.getSnapshot();
  return snapshot.turnIds.flatMap((id) => {
    const turn = snapshot.turnsById[id]!;
    const branch = turn.branchIds.map((branchId) => snapshot.branchesById[branchId]!)
      .find((item) => item.sourceId === "agent-a");
    return branch ? [
      ...(turn.inputMessage ? [turn.inputMessage] : []),
      ...branch.messageReader.getMessages().filter((message) => message.id !== turn.inputMessageId),
    ] : [];
  });
}

function waitUntilRuntimeStopsRunning(runtime: CompareChatRuntime<ChatInput, DemoMessage>): Promise<void> {
  if (runtime.getSnapshot().status !== "running") { return Promise.resolve(); }
  return new Promise((resolve) => {
    let unsubscribe = () => {};
    const checkStatus = () => {
      if (runtime.getSnapshot().status === "running") { return; }
      unsubscribe();
      resolve();
    };
    unsubscribe = runtime.subscribe(checkStatus);
    checkStatus();
  });
}

function serializeChatStreamRun(input: RunAgentInput): string {
  const user = input.messages.findLast((message) => message.role === "user");
  const content = user?.content;
  const message = typeof content === "string"
    ? content
    : content?.flatMap((part) => part.type === "text" ? [part.text] : []).join("") ?? "";
  const context = new Map<string, unknown>();
  for (const { description, value } of input.context) {
    let parsed: unknown = value;
    try {
      parsed = JSON.parse(value);
    } catch {
      // Plain text is a valid context value.
    }
    if (description.trim()) {
      context.set(description, parsed);
    } else if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      Object.entries(parsed).forEach(([key, item]) => context.set(key, item));
    }
  }
  // Only structured command parts belong on the model request. The UI transcript is stored separately.
  const command = input.forwardedProps as CommandRequest | undefined;
  return JSON.stringify({
    threadId: input.threadId,
    runId: input.runId,
    turnId: user?.id,
    message,
    ...(command?.submissionId && Array.isArray(command.parts)
      ? { submissionId: command.submissionId, parts: command.parts } : {}),
    context: Object.fromEntries(context),
    tools: input.tools,
  });
}

