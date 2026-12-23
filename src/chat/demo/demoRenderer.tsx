import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  createFrameRenderer,
  useChatExtensions,
  useSelectBranch,
  type ChatExtensionStore,
  type FrameCardProps,
  type MessageRenderContext,
} from "../../core";
import {
  getDemoMessageText,
  isDemoAiErrorMessage,
  type DemoMessage,
} from "./demoMessage";
import { MarkdownMessage, type MarkdownBlock } from "./MarkdownMessage";
import { isThinkingActivityMessage } from "./thinkingActivity";
import { ApiRequestAction } from "./ApiRequestAction";
import { MessageContentEditor } from "./MessageContentEditor";
import { MCP_APP_ACTIVITY_TYPE, type McpAppPayload } from "./mcpAppActivity";
import { McpAppCard } from "./extension-poc/McpAppCard";
import { WorkflowStatusCard, WorkflowThinkingCard, type WorkflowMode } from "./extension-poc/WorkflowStatusCard";
import { isWorkflowActivity } from "./workflowActivity";
import { ResponseTraceDialog, useResponseTrace, type ResponseTraceStore } from "../../features/ai-response-trace";

export interface ReplySource { branchId: string; messageId: string; content: string }

export interface MessageWorkbench {
  openReply(source: ReplySource): void;
  restoreChart?(body: string): string;
  renderBlock(readSource: () => ReplySource, block: MarkdownBlock): ReactNode;
  openDashboard(source: Omit<ReplySource, "content">, payload: McpAppPayload): void;
}

export interface DemoChatExtensions extends ChatExtensionStore {
  workbench?: MessageWorkbench;
  readMessageText?(message: DemoMessage): string;
  getWorkflowMode?(this: ChatExtensionStore): WorkflowMode;
  retryUserError?: (
    message: DemoMessage,
    context: MessageRenderContext,
  ) => void;
  chatFromHere?: (
    message: DemoMessage,
    context: MessageRenderContext,
  ) => void;
  resolveMessageById?: (messageId: string) => DemoMessage | undefined;
  navigateToMessage?: (messageId: string) => void;
  renderUserContent?(message: DemoMessage): ReactNode;
  editCommandDraft?(message: DemoMessage): void;
  allowMessageEditing?: boolean;
  showApiRequest?: boolean;
  responseTraces?: ResponseTraceStore;
  resolveResponseTrace?: (message: { sourceId?: string; messageId: string }) => string | undefined;
}

export const demoRenderer = createFrameRenderer<DemoMessage>({
  cards: {
    user: UserMessageCard,
    assistant: AssistantMessageCard,
    reasoning: ReasoningMessageCard,
    activity: [
      {
        condition: (message) => message.role === "activity" && message.activityType === MCP_APP_ACTIVITY_TYPE,
        card: AppMessageCard,
      },
      { condition: isWorkflowActivity, card: WorkflowStatusCard },
      {
        condition: isDemoAiErrorMessage,
        card: AiErrorMessageCard,
      },
      {
        condition: isThinkingActivityMessage,
        card: WorkflowThinkingCard,
      },
    ],
    tool: ToolMessageCard,
  },
  fallback: FallbackMessageCard,
});

function AppMessageCard({ message, context }: FrameCardProps<DemoMessage>) {
  const { workbench } = useChatExtensions<DemoChatExtensions>();
  return <McpAppCard message={message} onOpenDashboard={workbench && ((payload) =>
    workbench.openDashboard({ messageId: message.id, branchId: context.branchId }, payload))}/>;
}

function UserMessageCard({
  message,
  context,
}: FrameCardProps<DemoMessage>) {
  const contentId = useId();
  const isError = message.status?.trim()?.toLowerCase() === "error";
  const { retryUserError, readMessageText = getDemoMessageText, resolveMessageById, navigateToMessage, renderUserContent, editCommandDraft } = useChatExtensions<DemoChatExtensions>();
  const referencedMessage = useMemo(() => {
    if (!message.referencedMessageId || !resolveMessageById) {
      return undefined;
    }

    return resolveMessageById(message.referencedMessageId);
  }, [resolveMessageById, message.referencedMessageId]);
  const referencedText = referencedMessage
    ? readMessageText(referencedMessage)
    : undefined;

  return (
    <article
      className="message-card message-card-user"
      data-status={isError ? "error" : undefined}
      tabIndex={0}
      aria-label={isError ? "User message failed" : "User message"}
      aria-describedby={contentId}
    >
      {isError ? (
        <strong className="message-card-error-label">Failed to send</strong>
      ) : null}
      {referencedText ? (
        navigateToMessage ? <button
          type="button"
          className="message-card-reference message-card-reference-link"
          title={referencedText}
          aria-label="定位引用的原消息"
          onClick={() => navigateToMessage(message.referencedMessageId!)}
        >
          {referencedText}
        </button> : <div
          className="message-card-reference"
          title={referencedText}
        >
          {referencedText}
        </div>
      ) : null}
      <div id={contentId}>{renderUserContent?.(message) ?? getDemoMessageText(message)}</div>
      {message.commandDraft && editCommandDraft && (
        <div className="message-card-actions">
          <button type="button" onClick={() => editCommandDraft(message)}>重新编辑</button>
        </div>
      )}
      {isError && retryUserError ? (
        <div className="message-card-actions">
          <button
            className="message-card-retry"
            type="button"
            aria-label="Retry user message"
            title="Retry user message"
            onClick={() => retryUserError(message, context)}
          >
            !
          </button>
        </div>
      ) : null}
    </article>
  );
}

function AiErrorMessageCard({ message, context }: FrameCardProps<DemoMessage>) {
  const contentId = useId();
  const { responseTraces, resolveResponseTrace } = useChatExtensions<DemoChatExtensions>();
  const finished = ["completed", "cancelled", "error"].includes(context.branchStatus ?? "");
  const trace = useResponseTrace(responseTraces, finished
    ? resolveResponseTrace?.({ sourceId: context.sourceId, messageId: message.id }) : undefined);
  const [traceOpen, setTraceOpen] = useState(false);
  if (!isDemoAiErrorMessage(message)) {
    return null;
  }

  return (
    <article
      className="message-card message-card-ai-error"
      tabIndex={0}
      aria-label="AI error"
      aria-describedby={contentId}
    >
      <strong className="message-card-error-label">AI response error</strong>
      <div id={contentId} role="alert">
        {activityErrorText(message)}
      </div>
      {typeof message.content.thinkingText === "string" && message.content.thinkingText && (
        <details><summary>失败前的思考内容</summary><div>{message.content.thinkingText}</div></details>
      )}
      {responseTraces && <div className="message-card-actions"><button type="button" disabled={!trace}
        onClick={() => setTraceOpen(true)}>查看响应过程</button></div>}
      <ResponseTraceDialog open={traceOpen} trace={trace} onClose={() => setTraceOpen(false)} />
    </article>
  );
}

function AssistantMessageCard({
  message,
  context,
}: FrameCardProps<DemoMessage>) {
  const selectBranch = useSelectBranch();
  const { chatFromHere, allowMessageEditing, showApiRequest = true, workbench, readMessageText = getDemoMessageText, responseTraces, resolveResponseTrace } = useChatExtensions<DemoChatExtensions>();
  const finished = ["completed", "cancelled", "error"].includes(context.branchStatus ?? "");
  const trace = useResponseTrace(responseTraces, finished
    ? resolveResponseTrace?.({ sourceId: context.sourceId, messageId: message.id }) : undefined);
  const [traceOpen, setTraceOpen] = useState(false);
  const isSelected = context.isSelectedBranch;
  const contentId = useId();
  const [savedContent, setSavedContent] = useState<string>();
  const [editing, setEditing] = useState(false);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const canEdit = allowMessageEditing && typeof message.content === "string" && finished;
  // Resolve a complete reply on user actions only, never for each streamed token.
  const displayContent = savedContent ?? getDemoMessageText(message);
  const readSource = () => ({
    messageId: message.id, branchId: context.branchId, content: savedContent ?? readMessageText(message),
  });
  useLayoutEffect(() => {
    if (!editing && restoreFocus.current) {
      restoreFocus.current = false;
      editButtonRef.current?.focus({ preventScroll: true });
    }
  }, [editing]);
  const finishEditing = () => {
    restoreFocus.current = true;
    setEditing(false);
  };
  return (
    <article
      className="message-card message-card-assistant"
      data-message-id={message.id}
      tabIndex={0}
      aria-label="AI response"
      aria-describedby={contentId}
    >
      <div id={contentId}>
        {editing ? <MessageContentEditor
          content={readSource().content}
          onSave={(content) => {
            setSavedContent(content);
            finishEditing();
          }}
          onCancel={finishEditing}
        /> : <MarkdownMessage content={displayContent} actions={message.actions} streaming={context.branchStatus === "running"}
          restoreChart={savedContent === undefined ? workbench?.restoreChart : undefined}
          renderBlock={workbench && ((block) => block.kind === "table" && context.branchStatus === "running"
            ? null : workbench.renderBlock(readSource, block))} />}
      </div>
      <div hidden={editing}>
        {showApiRequest && <ApiRequestAction />}
        <div className="message-card-actions">
          {responseTraces && <button type="button" disabled={!trace}
            onClick={() => setTraceOpen(true)}>查看响应过程</button>}
          {workbench && displayContent && context.branchStatus !== "running" &&
            <button type="button" onClick={() => workbench.openReply(readSource())}>在工作台阅读</button>}
          {canEdit ? (
            <button ref={editButtonRef} type="button" aria-label="编辑消息"
              onClick={() => setEditing(true)}>
              编辑
            </button>
          ) : null}
          {chatFromHere ? (
            <button
              type="button"
              onClick={() => chatFromHere(message, context)}
            >
              Chat from here
            </button>
          ) : null}
          <button
            type="button"
            disabled={isSelected}
            onClick={() => {
              selectBranch(context.turnId, context.branchId, {
                score: 1,
                metadata: {
                  sourceId: context.sourceId,
                },
              });
            }}
          >
            {isSelected ? "已选择" : "选择"}
          </button>
        </div>
      </div>
      <ResponseTraceDialog open={traceOpen} trace={trace} onClose={() => setTraceOpen(false)} />
    </article>
  );
}

function ReasoningMessageCard({ message }: FrameCardProps<DemoMessage>) {
  const contentId = useId();
  return (
    <article
      className="message-card message-card-reasoning"
      tabIndex={0}
      aria-label="AI reasoning"
      aria-describedby={contentId}
    >
      <div id={contentId}>
        <MarkdownMessage content={getDemoMessageText(message)} />
      </div>
    </article>
  );
}

function ToolMessageCard({ message }: FrameCardProps<DemoMessage>) {
  const contentId = useId();

  return (
    <pre
      className="message-card message-card-tool"
      role="article"
      tabIndex={0}
      aria-label="Tool message"
      aria-describedby={contentId}
    >
      <code id={contentId}>{getDemoMessageText(message)}</code>
    </pre>
  );
}

function FallbackMessageCard({ message }: FrameCardProps<DemoMessage>) {
  const contentId = useId();

  return (
    <article
      className="message-card"
      tabIndex={0}
      aria-label={`${capitalize(message.role)} message`}
      aria-describedby={contentId}
    >
      <strong>{message.role}</strong>
      <p id={contentId}>{getDemoMessageText(message)}</p>
    </article>
  );
}

function capitalize(value: string) {
  return value.length > 0
    ? `${value[0]?.toUpperCase()}${value.slice(1)}`
    : value;
}

function activityErrorText(message: DemoMessage) {
  const content: unknown = message.content;
  if (typeof content === "string") {
    return content;
  }
  if (content && typeof content === "object" && "message" in content && typeof content.message === "string") {
    return content.message;
  }
  return "The connection was interrupted.";
}
