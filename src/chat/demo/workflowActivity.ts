import type { ActivityMessage, Message } from "@ag-ui/client";

export const WORKFLOW_ACTIVITY_TYPE = "workflow_status_row";

export interface WorkflowItem {
  id: string;
  kind: "tool" | "mcp" | "plugin";
  name?: string;
  status: "pending" | "running" | "completed" | "failed" | "interrupted";
  detail?: string;
  arguments?: Record<string, unknown>;
  parentToolCallId?: string;
}

export interface WorkflowContent extends Record<string, unknown> {
  items: readonly WorkflowItem[];
  thinkingMessageId: string;
  phase: "thinking" | "executing" | "answering" | "completed" | "failed" | "interrupted";
}

export function isWorkflowActivity(
  message: Message,
): message is ActivityMessage & { content: WorkflowContent } {
  return message.role === "activity" &&
    message.activityType === WORKFLOW_ACTIVITY_TYPE &&
    Array.isArray(message.content.items);
}

export function mergeWorkflowItem(previous: WorkflowItem | undefined, next: WorkflowItem): WorkflowItem {
  if (!previous) { return next; }
  const terminal = previous.status === "completed" || previous.status === "failed";
  return {
    ...previous,
    ...next,
    name: next.name ?? previous.name,
    arguments: next.arguments ?? previous.arguments,
    detail: terminal ? previous.detail ?? next.detail : next.detail ?? previous.detail,
    parentToolCallId: next.parentToolCallId ?? previous.parentToolCallId,
    status: terminal || (previous.status === "running" && next.status === "pending")
      ? previous.status
      : next.status,
  };
}
