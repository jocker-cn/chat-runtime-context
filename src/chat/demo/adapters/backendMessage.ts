import { EventType } from "@ag-ui/client";
import type {
  ActivitySnapshotEvent,
  BaseEvent,
  Message,
  RunAgentInput,
} from "@ag-ui/client";
import type {
  ThinkingActivityContent,
  ThinkingActivityPhase,
} from "../thinkingActivity";
import { THINKING_ACTIVITY_TYPE } from "../thinkingActivity";
import { MCP_APP_ACTIVITY_TYPE } from "../mcpAppActivity";
import { mergeWorkflowItem, WORKFLOW_ACTIVITY_TYPE, type WorkflowContent, type WorkflowItem } from "../workflowActivity";

export type BackendMessage = {
  isCompleted?: boolean;
  runId?: string;
  event:
    | "run_started"
    | "thinking_started"
    | "thinking_delta"
    | "thinking_completed"
    | "streaming_started"
    | "streaming"
    | "streaming_completed"
    | "function_call"
    | "tool_started"
    | "tool_failed"
    | "tool_result"
    | "mcp_started"
    | "mcp_result"
    | "mcp_app"
    | "messages_snapshot"
    | "completed"
    | "error";
  messages?: Message[];
  message?: {
    id?: string;
    content?: string;
    name?: string;
    arguments?: Record<string, unknown>;
    source?: "frontend" | "backend" | "mcp";
    status?: "requested" | "running" | "completed" | "failed";
    parentToolCallId?: string;
  };
  error?: string;
};

export type BackendMessageConversion = {
  events: BaseEvent[];
  terminal: boolean;
};

export function createBackendMessageEventConverter(input: RunAgentInput, showWorkflow = false) {
  const textMessageIds = new Set<string>();
  const thinkingMessageId = `thinking:${input.runId}`;
  let thinkingPhase: ThinkingActivityPhase = "processing";
  let thinkingText = "";
  let toolCallIndex = 0;
  let workflowPhase: WorkflowContent["phase"] = "thinking";
  const workflowItems = new Map<string, WorkflowItem>();

  const thinkingSnapshot = (): ActivitySnapshotEvent => ({
    type: EventType.ACTIVITY_SNAPSHOT,
    messageId: thinkingMessageId,
    activityType: THINKING_ACTIVITY_TYPE,
    content: {
      phase: thinkingPhase,
      text: thinkingText,
      ...(showWorkflow ? { workflowStarted: workflowItems.size > 0 } : {}),
    } satisfies ThinkingActivityContent,
    replace: true,
  });

  const workflowSnapshot = (): ActivitySnapshotEvent => ({
    type: EventType.ACTIVITY_SNAPSHOT,
    messageId: `workflow-row:${input.runId}`,
    activityType: WORKFLOW_ACTIVITY_TYPE,
    content: {
      items: [...workflowItems.values()],
      thinkingMessageId,
      phase: workflowPhase,
    } satisfies WorkflowContent,
    replace: true,
  });

  function updateWorkflow(
    events: BaseEvent[], kind: WorkflowItem["kind"], id: string | undefined,
    status: WorkflowItem["status"], details: BackendMessage["message"],
  ) {
    if (!showWorkflow || !id) { return; }
    const first = workflowItems.size === 0;
    const key = `${kind}:${id}`;
    const previous = workflowItems.get(key);
    const item = mergeWorkflowItem(previous, {
      id: key,
      kind,
      status,
      name: details?.name,
      detail: kind === "plugin" ? undefined : details?.content,
      arguments: kind === "plugin" ? undefined : details?.arguments,
      parentToolCallId: details?.parentToolCallId,
    });
    workflowItems.set(key, item);
    if (workflowPhase === "thinking" && (!previous || previous.status !== item.status)) {
      workflowPhase = "executing";
    }
    if (first) { events.push(thinkingSnapshot()); }
    events.push(workflowSnapshot());
  }

  function finishWorkflow(events: BaseEvent[], phase: WorkflowContent["phase"]) {
    if (!showWorkflow) { return; }
    workflowPhase = phase;
    for (const [id, item] of workflowItems) {
      if (item.status === "running" || item.status === "pending") {
        workflowItems.set(id, { ...item, status: "interrupted" });
      }
    }
    events.push(workflowSnapshot());
  }

  return {
    cancel(): BaseEvent[] {
      const events: BaseEvent[] = [];
      if (showWorkflow) {
        thinkingPhase = "completed";
        events.push(thinkingSnapshot());
        finishWorkflow(events, "interrupted");
      }
      return events;
    },
    fail(error: string): BackendMessageConversion {
      const events: BaseEvent[] = [];
      textMessageIds.forEach((messageId) => events.push({
        type: EventType.TEXT_MESSAGE_END,
        messageId,
      }));
      textMessageIds.clear();
      finishWorkflow(events, "failed");
      // Replace the run's placeholder rather than leaving it in Processing.
      events.push({
        type: EventType.ACTIVITY_SNAPSHOT,
        messageId: thinkingMessageId,
        activityType: "error",
        content: { message: error, phase: "error", thinkingText },
        replace: true,
      }, {
        type: EventType.RUN_ERROR,
        message: error,
      });
      return { events, terminal: true };
    },

    start(): BaseEvent[] {
      return [
        {
          type: EventType.RUN_STARTED,
          threadId: input.threadId,
          runId: input.runId,
        },
        thinkingSnapshot(),
        ...(showWorkflow ? [workflowSnapshot()] : []),
      ];
    },

    convert(message: BackendMessage): BackendMessageConversion {
      const events: BaseEvent[] = [];
      const messageId = message.message?.id ?? `assistant-${input.runId}`;
      let terminal = false;

      switch (message.event) {
        case "run_started":
        case "thinking_completed":
          break;
        case "thinking_started":
          thinkingPhase = "thought";
          events.push(thinkingSnapshot());
          if (showWorkflow && workflowPhase !== "thinking") {
            workflowPhase = "thinking";
            events.push(workflowSnapshot());
          }
          break;
        case "thinking_delta":
          thinkingPhase = "thought";
          thinkingText += message.message?.content ?? "";
          events.push(thinkingSnapshot());
          break;
        case "streaming_started":
          thinkingPhase = "answering";
          events.push(thinkingSnapshot());
          if (showWorkflow) {
            workflowPhase = "answering";
            events.push(workflowSnapshot());
          }
          textMessageIds.add(messageId);
          events.push({
            type: EventType.TEXT_MESSAGE_START,
            messageId,
            role: "assistant",
          });
          break;
        case "streaming":
          events.push({
            type: EventType.TEXT_MESSAGE_CONTENT,
            messageId,
            delta: message.message?.content ?? "",
          });
          break;
        case "streaming_completed":
          if (textMessageIds.delete(messageId)) {
            events.push({
              type: EventType.TEXT_MESSAGE_END,
              messageId,
            });
          }
          break;
        case "function_call": {
          const toolCallId = message.message?.id ?? `tool-${input.runId}-${toolCallIndex++}-${
            message.message?.name ?? "unknown"
          }`;
          updateWorkflow(events, "tool", toolCallId, "pending", message.message);
          if (showWorkflow && (message.message?.source === "backend" || message.message?.source === "mcp")) { break; }
          events.push(
            {
              type: EventType.TOOL_CALL_START,
              toolCallId,
              toolCallName: message.message?.name ?? "unknown",
            },
            {
              type: EventType.TOOL_CALL_ARGS,
              toolCallId,
              delta: JSON.stringify(message.message?.arguments ?? {}),
            },
            {
              type: EventType.TOOL_CALL_END,
              toolCallId,
            },
          );
          break;
        }
        case "tool_started":
          updateWorkflow(events, "tool", message.message?.id, "running", message.message);
          break;
        case "tool_failed":
          updateWorkflow(events, "tool", message.message?.id, "failed", message.message);
          break;
        case "mcp_started":
        case "mcp_result":
          updateWorkflow(events, "mcp", message.message?.id,
            message.event === "mcp_started" ? "running" : message.message?.status === "failed" ? "failed" : "completed",
            message.message);
          break;
        case "tool_result":
          updateWorkflow(events, "tool", message.message?.id,
            message.message?.status === "failed" ? "failed" : "completed", message.message);
          if (showWorkflow) { break; }
          events.push({
            type: EventType.TOOL_CALL_RESULT,
            messageId: `result:${messageId}`,
            toolCallId: messageId,
            content: message.message?.content ?? "",
            role: "tool",
          });
          break;
        case "mcp_app":
          updateWorkflow(events, "plugin", message.message?.id, "completed", message.message);
          events.push({
            type: EventType.ACTIVITY_SNAPSHOT,
            messageId: `mcp-app:${messageId}`,
            activityType: MCP_APP_ACTIVITY_TYPE,
            content: message.message?.arguments ?? {},
            replace: true,
          } satisfies ActivitySnapshotEvent);
          break;
        case "messages_snapshot":
          events.push({
            type: EventType.MESSAGES_SNAPSHOT,
            messages: message.messages ?? [],
          });
          if (showWorkflow) { events.push(thinkingSnapshot(), workflowSnapshot()); }
          break;
        case "completed":
          thinkingPhase = "completed";
          finishWorkflow(events, "completed");
          events.push(thinkingSnapshot(), {
            type: EventType.RUN_FINISHED,
            threadId: input.threadId,
            runId: input.runId,
            outcome: { type: "success" },
          });
          terminal = true;
          break;
        case "error":
          finishWorkflow(events, "failed");
          events.push({
            type: EventType.RUN_ERROR,
            message: message.error ?? "Backend error.",
          });
          terminal = true;
          break;
      }

      return { events, terminal };
    },
  };
}
