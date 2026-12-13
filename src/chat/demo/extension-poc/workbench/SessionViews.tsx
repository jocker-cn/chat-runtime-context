import { useState, useSyncExternalStore } from "react";
import { type MessageReader } from "../../../../core";
import { StockSelector, stocks } from "../../../../features/stocks";
import type { WorkbenchEntry, WorkbenchViewProps } from "../../../../features/workbench";
import { isWorkflowActivity } from "../../workflowActivity";
import type { ReplySource } from "../../demoRenderer";
import type { ExtensionPocRuntimeController } from "../extensionPocRuntime";
import styles from "./SessionViews.module.css";

type Runtime = ExtensionPocRuntimeController["runtime"];
const paused = () => () => {};

type Snapshot = ReturnType<Runtime["getSnapshot"]>;
type ReadText = ExtensionPocRuntimeController["readText"];

function* completedReplies(state: Snapshot, readText: ReadText) {
  for (let i = state.turnIds.length - 1; i >= 0; i--) {
    const turn = state.turnsById[state.turnIds[i]!]!;
    for (const branchId of turn.branchIds) {
      const branch = state.branchesById[branchId];
      if (!branch || branch.status === "running") { continue; }
      const messages = branch.messageReader.getMessages();
      for (let index = messages.length - 1; index >= 0; index--) {
        const message = messages[index]!;
        if (message.role !== "assistant") { continue; }
        yield { messageId: message.id, branchId, content: readText(message) };
      }
    }
  }
}

export function recentReplies(runtime: Runtime, query: string, limit: number, readText: ReadText) {
  const found: ReplySource[] = [];
  const keyword = query.toLowerCase();
  for (const reply of completedReplies(runtime.getSnapshot(), readText)) {
    if (!reply.content || (keyword && !reply.content.toLowerCase().includes(keyword))) { continue; }
    found.push(reply);
    if (found.length >= limit) { break; }
  }
  return found;
}

interface RepliesProps {
  readText: ReadText;
  active: boolean;
  runtime: Runtime;
  entry(source: ReplySource): WorkbenchEntry;
  requestOpen: WorkbenchViewProps["requestOpen"];
}

export function Replies({ runtime, readText, entry, requestOpen, active }: RepliesProps) {
  useSyncExternalStore(active ? runtime.subscribe : paused, runtime.getSnapshot, runtime.getSnapshot);
  const [query, setQuery] = useState("");
  const replies = recentReplies(runtime, query.trim(), 50, readText);
  return <div className={styles.page}>
    <h2>会话回复</h2>
    <input className={styles.filter} aria-label="搜索会话回复" placeholder="搜索回复内容" value={query}
      onChange={(event) => setQuery(event.target.value)}/>
    <ReplyList items={replies.map(entry)} query={query} requestOpen={requestOpen}/>
  </div>;
}

function ReplyList({ items, query, requestOpen }: Pick<RepliesProps, "requestOpen"> & {
  items: WorkbenchEntry[]; query: string;
}) {
  return <div className={styles.replies}>
    {items.map(({ target, detail, title }) => (
      <button key={target.id} type="button" onClick={() => requestOpen(target)}>
        <small>{detail}</small><span>{title}</span>
      </button>
    ))}
    {!items.length && <p role="status">{query ? "没有匹配的回复" : "暂无已完成的回复"}</p>}
  </div>;
}

const status = {
  pending: "等待中", idle: "等待中", running: "执行中", completed: "已完成", cancelled: "已取消",
  failed: "失败", error: "失败", interrupted: "已中断",
};

/** Read only the projected branch, never request/response bodies, credentials or a global console. */
function Activity({ reader }: { reader: MessageReader }) {
  const items = useSyncExternalStore(reader.subscribe, reader.getMessages, reader.getMessages);
  const calls = items.filter(isWorkflowActivity).flatMap((message) => message.content.items).slice(-30);
  return calls.map((item, index) => <li key={index}>
    <small>{item.kind === "mcp" ? "MCP" : item.kind === "tool" ? "工具" : "插件"}</small>
    <code>{item.name && /^[\w.:-]{1,96}$/.test(item.name) ? item.name : "调用"}</code>
    <span data-state={item.status}>{status[item.status]}</span>
  </li>);
}

interface LogProps {
  snapshot: Snapshot;
  agent: string;
  active: boolean;
  index: number;
  id: string;
}

function TurnLog({ snapshot, agent, active, id, index }: LogProps) {
  const branches = snapshot.turnsById[id]!.branchIds.map((key) => snapshot.branchesById[key]!)
    .filter((branch) => !agent || branch.sourceId === agent);
  if (!branches.length) { return null; }
  return <section className={styles.log}>
    <h3>第 {snapshot.turnIds.length - index} 轮</h3>
    {branches.map((branch) => <ul key={branch.id}>
      <li><b>{branch.label || (branch.sourceId === "agent-b" ? "Agent B" : "Agent A")}</b>
        <span data-state={branch.status}>{status[branch.status]}</span>
      </li>
      {active && <Activity reader={branch.messageReader}/>}
    </ul>)}
  </section>;
}

function AgentFilter({ agent, setAgent }: { agent: string; setAgent(value: string): void }) {
  return <header><h2>运行日志</h2>
    <select aria-label="按 Agent 筛选" value={agent} onChange={(event) => setAgent(event.target.value)}>
      <option value="">全部 Agent</option>
      <option value="agent-a">Agent A</option>
      <option value="agent-b">Agent B</option>
    </select>
  </header>;
}

export function RunLog({ runtime, active }: { runtime: Runtime; active: boolean }) {
  const snapshot = useSyncExternalStore(active ? runtime.subscribe : paused, runtime.getSnapshot, runtime.getSnapshot);
  const [agent, setAgent] = useState("");
  const turns = snapshot.turnIds.slice(-30).reverse();
  return <div className={styles.page}>
    <AgentFilter agent={agent} setAgent={setAgent}/>
    <p>当前会话最近 30 轮的分支和工具状态</p>
    {!turns.length && <p role="status">还没有运行记录</p>}
    {turns.map((id, index) => <TurnLog key={id} id={id} index={index} snapshot={snapshot} agent={agent} active={active}/>)}
  </div>;
}

export function Stocks({ selection, setSelection }: WorkbenchViewProps) {
  const ids = selection?.ids ?? [];
  return <div className={`${styles.page} ${styles.stocks}`}>
    <header>
      <h2>股票列表</h2><small>已选 {ids.length} / {stocks.size}</small>
      {!!ids.length && <button type="button" onClick={() => setSelection(null)}>清空</button>}
    </header>
    <StockSelector selected={ids}
      onChange={(codes) => setSelection(codes.length ? { kind: "stocks", ids: codes } : null)}/>
  </div>;
}
