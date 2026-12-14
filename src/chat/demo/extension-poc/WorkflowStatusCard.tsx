import { useCallback, useSyncExternalStore } from "react";
import { useChatExtension, useChatExtensions, type FrameCardProps, type MessageReader, type MessageRenderContext } from "../../../core";
import type { DemoMessage } from "../demoMessage";
import type { DemoChatExtensions } from "../demoRenderer";
import { isThinkingActivityMessage, type ThinkingActivityPhase } from "../thinkingActivity";
import { ThinkContent, TypewriterText } from "../ThinkContent";
import { isWorkflowActivity, type WorkflowContent, type WorkflowItem } from "../workflowActivity";
import styles from "./ExtensionPocPage.module.css";

export type WorkflowMode = "single" | "list" | "icons";
export const workflowModeExtension = [{ scope: "conversation", id: "chat" }, "workflowMode"] as const;

const thinkingTitles: Record<ThinkingActivityPhase, string> = {
  processing: "Processing",
  thought: "Thought",
  answering: "AI Search",
  completed: "How AI Think",
};

export function WorkflowThinkingCard({ message, context }: FrameCardProps<DemoMessage>) {
  const workflowMode = useWorkflowMode();
  const live = useLiveActivity(context, message.id);
  const activity = live && isThinkingActivityMessage(live) ? live : message;
  if (!isThinkingActivityMessage(activity)) { return null; }
  const { phase, text, workflowStarted } = activity.content;
  if (workflowMode === "single" && workflowStarted !== undefined) { return null; }
  const typing = !workflowStarted && phase === "thought";
  return (
    <ThinkContent title={thinkingTitles[phase]} phase={phase} typing={typing}
      autoExpand={workflowStarted === undefined ? undefined : typing}>
      {text}
    </ThinkContent>
  );
}

export function WorkflowStatusCard({ message, context }: FrameCardProps<DemoMessage>) {
  const workflowMode = useWorkflowMode();
  const activity = useLiveActivity(context, message.id) ?? message;
  if (!workflowMode || !isWorkflowActivity(activity)) { return null; }
  const { content } = activity;
  const items = executionItems(content);
  if (workflowMode === "single") {
    return <SingleLineWorkflow content={{ ...content, items }} context={context} />;
  }
  if (items.length === 0) { return null; }
  return workflowMode === "list"
    ? <WorkflowList items={items} />
    : <WorkflowStatusRow items={items} />;
}

function useWorkflowMode() {
  const extensions = useChatExtensions<DemoChatExtensions>();
  const [mode] = useChatExtension<WorkflowMode>(...workflowModeExtension);
  return mode ?? extensions.getWorkflowMode?.();
}

type WorkflowCall = { first: WorkflowItem } & Partial<Record<WorkflowItem["kind"], WorkflowItem>>;

// A linked MCP result belongs to one stage. The outer result closes the whole call.
function callStatus({ tool, mcp, plugin, first }: WorkflowCall, runEnded: boolean) {
  if (tool?.status === "failed") { return "failed"; }
  if (tool?.status === "completed" || plugin) { return "completed"; }
  if (runEnded) { return tool?.status ?? first.status; }
  return mcp ? "running" : (tool ?? first).status;
}

function executionItem(id: string, call: WorkflowCall, runEnded: boolean): WorkflowItem {
  const { first, tool, mcp, plugin } = call;
  const item = tool ?? first;
  if (!mcp?.parentToolCallId && !plugin) { return item; }
  return {
    ...item,
    id,
    kind: "tool",
    name: tool?.name ?? mcp?.name ?? plugin?.name,
    status: callStatus(call, runEnded),
    arguments: tool?.arguments ?? mcp?.arguments,
    detail: tool?.detail ?? mcp?.detail,
  };
}

function executionItems({ items, phase }: WorkflowContent): WorkflowItem[] {
  const calls = new Map<string, WorkflowCall>();
  for (const item of items) {
    const id = item.parentToolCallId
      ? `tool:${item.parentToolCallId}`
      : item.kind === "plugin" ? `tool:${item.id.slice("plugin:".length)}` : item.id;
    const call = calls.get(id) ?? { first: item };
    call[item.kind] = item;
    calls.set(id, call);
  }

  const runEnded = phase === "completed" || phase === "failed" || phase === "interrupted";
  return Array.from(calls, ([id, call]) => executionItem(id, call, runEnded));
}

function useLiveActivity(context: MessageRenderContext, messageId: string) {
  // The Source reader already listens before runAgent starts. The branch view
  // coalesces updates to earlier messages, while both activities can change live.
  const reader = context.branchStatus === "running"
    ? context.branchMetadata?.liveMessageReader as MessageReader | undefined
    : undefined;
  const subscribe = useCallback((notify: () => void) => (
    reader?.subscribe(notify) ?? (() => {})
  ), [reader]);
  const snapshot = useCallback(() => (
    reader?.getMessages().find((message) => message.id === messageId) as DemoMessage | undefined
  ), [reader, messageId]);
  return useSyncExternalStore(subscribe, snapshot, () => undefined);
}

function SingleLineWorkflow({ content, context }: { content: WorkflowContent; context: MessageRenderContext }) {
  const think = useLiveActivity(context, content.thinkingMessageId);
  const active = content.items.findLast((item) => item.status === "running" || item.status === "pending");
  const failure = content.items.findLast((item) => item.status === "failed");
  const isThinking = content.phase === "thinking";
  const item = isThinking ? undefined : active ?? (content.phase === "failed" ? failure : content.items.at(-1));
  if (!active && !isThinking && content.phase !== "executing" && !(content.phase === "failed" && failure)) { return null; }
  return (
    <div className={styles.workflowSingle} aria-label="Current activity">
      {item ? <ItemLabel item={item} showIcon /> : <ThinkingStatus think={think} />}
    </div>
  );
}

function ThinkingStatus({ think }: { think?: DemoMessage }) {
  return <>
    <span className={styles.workflowPulse} aria-hidden="true" />
    <span>Thinking</span>
    {think && isThinkingActivityMessage(think) && think.content.text && (
      <span className={styles.workflowExcerpt}>
        <TypewriterText text={think.content.text} active={think.content.phase === "thought"} />
      </span>
    )}
  </>;
}

function WorkflowList({ items }: { items: readonly WorkflowItem[] }) {
  return (
    <div className={styles.workflowList} aria-label="Execution details">
      {items.map((item) => (
        <details key={item.id} className={styles.workflowDetail}>
          <summary><ItemLabel item={item} /></summary>
          {item.arguments && <pre>{JSON.stringify(item.arguments, null, 2)}</pre>}
          {item.detail && <pre>{item.detail}</pre>}
          {!item.arguments && !item.detail && <p>No details yet.</p>}
        </details>
      ))}
    </div>
  );
}

function WorkflowStatusRow({ items }: { items: readonly WorkflowItem[] }) {
  return (
    <ul className={styles.workflowRow} aria-label="Execution status">
      {items.map((item) => (
        <li key={item.id}><ItemLabel item={item} showIcon /></li>
      ))}
    </ul>
  );
}

const kindLabel = { tool: "Tool", mcp: "MCP", plugin: "App" };
const kindIcon = { tool: "⚙", mcp: "⇄", plugin: "▦" };
const statusLabel = {
  pending: "Queued",
  running: "Running",
  completed: "Completed",
  failed: "Failed",
  interrupted: "No result",
};

function ItemLabel({ item, showIcon }: { item: WorkflowItem; showIcon?: boolean }) {
  return (
    <span className={styles.workflowItem} data-status={item.status} title={item.status === "failed" ? item.detail : undefined}>
      {showIcon && <span className={styles.workflowKind} title={kindLabel[item.kind]} aria-hidden="true">{kindIcon[item.kind]}</span>}
      <span>{item.name ?? kindLabel[item.kind]}</span>
      <span className={styles.workflowState}>{item.kind === "plugin" && item.status === "completed" ? "Available" : statusLabel[item.status]}</span>
    </span>
  );
}
