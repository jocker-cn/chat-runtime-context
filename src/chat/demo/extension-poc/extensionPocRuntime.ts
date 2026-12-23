import type { RunAgentInput } from "@ag-ui/client";
import {
  addAssistantErrorMessage,
  AgUiAgentSource,
  CompareChatRuntime,
  clearErrorMessagesBeforeSend,
  createChatRuntimeQueueTarget,
  createMainBranchHistoryTurns,
  createMultiBranchHistoryTurns,
  createQueueScheduler,
  createSubmissionQueue,
  type AssistantErrorMessageInput,
  type QueueItem,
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

export type ChatHistory = readonly DemoMessage[] | {
  agentA: readonly DemoMessage[];
  agentB?: readonly DemoMessage[];
};

export interface ExtensionPocRuntimeOptions {
  sseUrl?: string;
  threadId?: string;
  history?: ChatHistory;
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

function submissionInput({ payload }: QueueItem<ChatSubmission>): ChatInput {
  if (!payload.command) { return payload.text; }
  return { text: payload.text, parameters: { forwardedProps: payload.command } };
}

function runOptions({ id, payload }: QueueItem<ChatSubmission>, secondaryEnabled: boolean) {
  const branchIds = secondaryEnabled ? undefined : ["agent-a"];
  if (!payload.referencedMessageId && !payload.commandDraft) { return { branchIds }; }
  const inputMessage: DemoMessage = {
    id: `${id}:input`,
    role: "user",
    content: payload.text,
    referencedMessageId: payload.referencedMessageId,
    commandDraft: payload.commandDraft,
  };
  return { branchIds, inputMessage };
}

class SessionRuntime implements ExtensionPocRuntimeController {
  private secondaryEnabled = true;
  private disposed = false;
  private readonly transcript = createChartTranscript();
  readonly responseTraces = createResponseTraceStore();
  private readonly traceObserver = createAgUiResponseTraceObserver(this.responseTraces);
  readonly readText = this.transcript.readText;
  readonly restoreChart = this.transcript.restoreChart;
  readonly resolveResponseTrace = this.traceObserver.resolveMessage;
  readonly runtime: CompareChatRuntime<ChatInput, DemoMessage>;
  readonly queue = createSubmissionQueue<ChatSubmission>();
  readonly scheduler: QueueScheduler<ChatSubmission>;

  constructor({ threadId = "extension-poc", history = [], sseUrl = "/api/deepseek/chat/stream" }: ExtensionPocRuntimeOptions) {
    const { agentA, agentB } = "agentA" in history ? history : { agentA: history };
    const initial = agentA.map(this.transcript.compact);
    const secondary = agentB?.length ? agentB.map(this.transcript.compact) : undefined;
    const sources = [
      this.createSource("agent-a", "Agent A", sseUrl, threadId, initial),
      this.createSource("agent-b", "Agent B", sseUrl, threadId, secondary ?? initial),
    ];
    this.runtime = new CompareChatRuntime<ChatInput, DemoMessage>({
      threadId, sources,
      createInputMessage: (input, turnId) => ({
        id: `${turnId}:input`, role: "user", content: typeof input === "string" ? input : input.text,
      }),
      historyTurns: secondary
        ? createMultiBranchHistoryTurns([
            { sourceBranchId: "agent-a", messages: initial },
            { sourceBranchId: "agent-b", messages: secondary },
          ], { createTurnId: (message) => message.clientTurnId ?? message.id })
        : createMainBranchHistoryTurns({ messages: initial, sourceBranchId: "agent-a" }),
    });
    this.scheduler = this.createScheduler();
  }

  private createSource(branchId: string, label: string, url: string, threadId: string, initial: DemoMessage[]) {
    const agent = createAgent({
      transport: "sse", url,
      options: {
        agentId: branchId, description: label, threadId: `${threadId}:${branchId}`,
        initialMessages: structuredClone(initial), handleRunErrors: true, showWorkflow: true,
        transport: { serializeRun: serializeChatStreamRun },
      },
    });
    agent.use(this.transcript.middleware);
    this.traceObserver.observe(agent, branchId);
    const source = new AgUiAgentSource<ChatInput>({ id: branchId, label, agent });
    return { branchId, label, metadata: { agent, liveMessageReader: source.messageReader }, source };
  }

  private createScheduler() {
    const target = createChatRuntimeQueueTarget<ChatSubmission, ChatInput, unknown, DemoMessage>({
      runtime: this.runtime,
      toInput: submissionInput,
      toRunOptions: (item) => runOptions(item, this.secondaryEnabled),
    });
    return createQueueScheduler({
      queue: this.queue,
      target: { ...target, dispatch: async (item, context) => {
        await clearErrorMessagesBeforeSend(this.runtime);
        await target.dispatch(item, context);
      } },
    });
  }

  // Compare short session references first. Expand chart contents only for a real write.
  historyKey = () => JSON.stringify(readChatHistory(this.runtime));
  readHistory = () => readChatHistory(this.runtime).map(this.transcript.restore);

  setSecondaryAgentEnabled = (enabled: boolean) => {
    this.secondaryEnabled = enabled;
  };

  submitBranchError = async (branchId: string, error: AssistantErrorMessageInput<DemoMessage>) => {
    const sourceId = this.runtime.getSnapshot().branchesById[branchId]?.sourceId;
    if (!sourceId) { throw new Error(`Unknown Agent branch: ${branchId}`); }
    while (!this.disposed && this.runtime.getSnapshot().status === "running") {
      await waitUntilRuntimeStopsRunning(this.runtime);
    }
    if (this.disposed || this.runtime.getSnapshot().status === "closed") {
      throw new Error("Chat session closed; error submission cancelled.");
    }
    await addAssistantErrorMessage(this.runtime, error, sourceId);
  };

  dispose = async () => {
    this.disposed = true;
    this.scheduler.dispose();
    try {
      await this.runtime.dispose();
    } finally {
      this.traceObserver.dispose();
      this.responseTraces.dispose();
      this.transcript.dispose();
    }
  };
}

export function createExtensionPocRuntime(options: ExtensionPocRuntimeOptions = {}): ExtensionPocRuntimeController {
  return new SessionRuntime(options);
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

function contextValue(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return value; // Plain text is a valid context value.
  }
}

function streamContext(entries: RunAgentInput["context"]) {
  const context = new Map<string, unknown>();
  for (const { description, value } of entries) {
    const parsed = contextValue(value);
    if (description.trim()) {
      context.set(description, parsed);
    } else if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      Object.entries(parsed).forEach(([key, item]) => context.set(key, item));
    }
  }
  return Object.fromEntries(context);
}

// Only structured command parts belong on the model request. The UI transcript is stored separately.
function streamCommand(props: unknown) {
  const command = props as CommandRequest | undefined;
  if (!command?.submissionId || !Array.isArray(command.parts)) { return {}; }
  return { submissionId: command.submissionId, parts: command.parts };
}

function serializeChatStreamRun(input: RunAgentInput): string {
  const user = input.messages.findLast((message) => message.role === "user");
  const content = user?.content;
  const message = typeof content === "string"
    ? content
    : content?.flatMap((part) => part.type === "text" ? [part.text] : []).join("") ?? "";
  return JSON.stringify({
    threadId: input.threadId, runId: input.runId,
    turnId: user?.id, message,
    ...streamCommand(input.forwardedProps),
    context: streamContext(input.context),
    tools: input.tools,
  });
}
