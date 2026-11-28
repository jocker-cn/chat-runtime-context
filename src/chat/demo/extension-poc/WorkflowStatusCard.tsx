import { createContext, useCallback, useContext, useSyncExternalStore } from "react";
import type { FrameCardProps, MessageReader, MessageRenderContext } from "../../../core";
import type { DemoMessage } from "../demoMessage";
import { isThinkingActivityMessage, type ThinkingActivityPhase } from "../thinkingActivity";
import { ThinkContent, TypewriterText } from "../ThinkContent";
import { isWorkflowActivity, type WorkflowContent, type WorkflowItem } from "../workflowActivity";
import styles from "./ExtensionPocPage.module.css";

export type WorkflowMode = "single" | "list" | "icons";
export const WorkflowModeContext = createContext<WorkflowMode | null>(null);

const thinkingTitles: Record<ThinkingActivityPhase, string> = {
  processing: "Processing",
  thought: "Thought",
  answering: "AI Search",
  completed: "How AI Think",
};

export function WorkflowThinkingCard({ message, context }: FrameCardProps<DemoMessage>) {
  const mode = useContext(WorkflowModeContext);
  const live = useLiveActivity(context, message.id);
  const activity = live && isThinkingActivityMessage(live) ? live : message;
  if (!isThinkingActivityMessage(activity)) return null;
  const { phase, text, workflowStarted } = activity.content;
  if (mode === "single" && workflowStarted !== undefined) return null;
  const typing = !workflowStarted && phase === "thought";
  return (
    <ThinkContent
      title={thinkingTitles[phase]}
      phase={phase}
      autoExpand={workflowStarted === undefined ? undefined : typing}
      typing={typing}
    >
      {text}
    </ThinkContent>
  );
}

export function WorkflowStatusCard({ message, context }: FrameCardProps<DemoMessage>) {
  const mode = useContext(WorkflowModeContext);
  const activity = useLiveActivity(context, message.id) ?? message;
  if (!mode || !isWorkflowActivity(activity)) return null;
  const { content } = activity;
  if (mode === "single") {
    return <SingleLineWorkflow content={{ ...content, items: executionItems(content) }} context={context} />;
  }
  if (content.items.length === 0) return null;
  return mode === "list"
    ? <WorkflowList items={content.items} />
    : <WorkflowStatusRow items={executionItems(content)} />;
}

function executionItems({ items, phase }: WorkflowContent): WorkflowItem[] {
  const calls = new Map<string, { first: WorkflowItem; tool?: WorkflowItem; mcp?: WorkflowItem; plugin?: WorkflowItem }>();
  for (const item of items) {
    const id = item.parentToolCallId
      ? `tool:${item.parentToolCallId}`
      : item.kind === "plugin" ? `tool:${item.id.slice("plugin:".length)}` : item.id;
    const call = calls.get(id) ?? { first: item };
    call[item.kind] = item;
    calls.set(id, call);
  }

  const runEnded = phase === "completed" || phase === "failed" || phase === "interrupted";
  return Array.from(calls, ([id, { first, tool, mcp, plugin }]) => {
    const item = tool ?? first;
    if (!mcp?.parentToolCallId && !plugin) return item;

    // A linked MCP result belongs to one stage. The outer result closes the whole call.
    const status = tool?.status === "failed" ? "failed"
      : tool?.status === "completed" || plugin ? "completed"
      : runEnded ? tool?.status ?? item.status
      : mcp ? "running" : item.status;
    return { ...item, id, kind: "tool", name: tool?.name ?? mcp?.name ?? plugin?.name, status };
  });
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
  if (!active && !isThinking && content.phase !== "executing" && !(content.phase === "failed" && failure)) return null;
  return (
    <div className={styles.workflowSingle} aria-label="Current activity">
      {item ? <ItemLabel item={item} showIcon /> : (
        <>
          <span className={styles.workflowPulse} aria-hidden="true" />
          <span>Thinking</span>
          {think && isThinkingActivityMessage(think) && think.content.text && (
            <span className={styles.workflowExcerpt}>
              <TypewriterText text={think.content.text} active={think.content.phase === "thought"} />
            </span>
          )}
        </>
      )}
    </div>
  );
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
