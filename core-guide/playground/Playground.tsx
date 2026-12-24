import { HttpAgent, EventType, type RunAgentInput } from "@ag-ui/client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { createAgent } from "../../src/chat/demo/adapters/createAgent";
import { ChatPanel as ChinesePanel, createRuntime } from "../site/architecture/example/CoreChatExample";
import zhCode from "../site/architecture/example/CoreChatExample.tsx?raw";

import { ChatPanel as EnglishPanel } from "../site/en/architecture/example/CoreChatExample";
import enCode from "../site/en/architecture/example/CoreChatExample.tsx?raw";

const english = document.documentElement.lang === "en";
const textFor = (zh: string, en: string) => english ? en : zh;
const ChatPanel = english ? EnglishPanel : ChinesePanel;
export const source = english ? enCode : zhCode;

type Kind = "project" | "standard";
type Trace = { name: string; detail: string };
const answer = english ? [
  "AG-UI ", "streams ", "the reply. ", "The agent ", "joins the chunks. ",
  "The runtime ", "isolates the branch, ", "then ", "ChatRuntimeView ", "renders this card.",
] : [
  "AG-UI ", "先把", "回答分段发出。", "Agent ", "拼接文字，",
  "Runtime ", "把消息分给当前分支，", "最后由 ", "ChatRuntimeView ", "显示这张卡片。",
];

// Only the server is simulated. The stream is parsed by the real client or SSE adapter.
function mockFetch(kind: Kind, fail: () => boolean): typeof fetch {
  return async (_, options) => {
    const { runId, threadId } = JSON.parse(String(options?.body));
    const messageId = "answer-" + runId;
    const text = fail() ? answer.slice(0, 3) : answer;
    const broken = text.length < answer.length;
    const packets = kind === "project" ? [
      { event: "streaming_started", message: { id: messageId } },
      ...text.map(content => ({ event: "streaming", message: { id: messageId, content } })),
      { event: "streaming_completed", message: { id: messageId } },
      broken ? { event: "error", error: textFor("模拟服务异常", "Simulated service error") } : { event: "completed" },
    ] : [
      { type: EventType.RUN_STARTED, threadId, runId },
      { type: EventType.TEXT_MESSAGE_START, messageId, role: "assistant" },
      ...text.map(delta => ({ type: EventType.TEXT_MESSAGE_CONTENT, messageId, delta })),
      { type: EventType.TEXT_MESSAGE_END, messageId },
      broken ? { type: EventType.RUN_ERROR, message: textFor("模拟服务异常", "Simulated service error") }
        : { type: EventType.RUN_FINISHED, threadId, runId, outcome: { type: "success" } },
    ];
    const codec = new TextEncoder();
    let release = () => {};
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let index = 0;
        const signal = options?.signal;
        const timer = window.setInterval(() => {
          const packet = packets[index++];
          const payload = JSON.stringify(kind === "project" ? { ...packet, runId } : packet);
          controller.enqueue(codec.encode("data: " + payload + "\n\n"));
          if (index === packets.length) { release(); controller.close(); }
        }, 205);
        function abort() {
          release();
          controller.error(new DOMException("Cancelled", "AbortError"));
        }
        release = () => {
          window.clearInterval(timer);
          signal?.removeEventListener("abort", abort);
        };
        if (signal?.aborted) abort();
        else signal?.addEventListener("abort", abort, { once: true });
      },
      cancel() { release(); },
    });
    return new Response(stream, { headers: { "Content-Type": "text/event-stream" } });
  };
}

// Plain-text subset of extensionPocRuntime.ts. Use its controller for commands and history.
function serializeRun(input: RunAgentInput) {
  const user = input.messages.findLast(message => message.role === "user");
  return JSON.stringify({
    threadId: input.threadId, runId: input.runId, turnId: user?.id,
    message: user?.content, context: {}, tools: input.tools,
  });
}

function buildAgent(kind: Kind, fail: () => boolean) {
  const threadId = "guide-" + kind;
  const fetch = mockFetch(kind, fail);
  return kind === "project"
    ? createAgent({
        transport: "sse", url: "/api/deepseek/chat/stream",
        options: {
          agentId: "agent-a", threadId, handleRunErrors: true, showWorkflow: true,
          transport: { fetch, serializeRun },
        },
      })
    : new HttpAgent({ url: "/api/ag-ui", threadId, fetch });
}

function LivePanel({ runtime, events }: {
  runtime: ReturnType<typeof createRuntime>; events: Trace[];
}) {
  const state = useSyncExternalStore(runtime.subscribe, runtime.getSnapshot);
  const latest = state.turnIds.at(-1);
  const branch = latest ? state.branchesById[state.turnsById[latest].branchIds[0]] : null;
  const log = useRef<HTMLOListElement>(null);
  const chat = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
    const pane = chat.current?.querySelector(".crt-runtime");
    if (pane) pane.scrollTop = pane.scrollHeight;
  }, [events, state]);
  return <>
    <div className="watch">
      <span>Runtime <code data-state={state.status}>{state.status}</code></span>
      <span>{textFor("分支", "Branch")} <code data-state={branch?.status}>{branch?.status ?? "—"}</code></span>
      <span>{textFor("轮次", "Turns")} <code>{state.turnIds.length}</code></span>
    </div>
    <div className="live-body">
      <div ref={chat}>
        <div className="live-head"><strong>ChatRuntimeView</strong>
          <button type="button" className="link-button"
            onClick={() => void runtime.send(textFor("一段回答如何出现在界面上？", "How does a reply reach the screen?"))}
            disabled={state.status === "running"}>{textFor("发送示例问题", "Send a sample question")}</button>
        </div>
        <ChatPanel runtime={runtime} />
      </div>
      <section>
        <div className="live-head"><strong>{textFor("本轮 AG-UI 事件", "AG-UI events")}</strong><span>{events.length}{textFor(" 条", " events")}</span></div>
        {events.length === 0 && <p className="log-empty">{textFor("等待第一次调用 runAgent()", "Waiting for runAgent()")}</p>}
        <ol className="live-log" ref={log} aria-label={textFor("收到的事件", "Received events")} tabIndex={0}>
          {events.map(({ name, detail }, i) => (
            <li key={i} data-type={name}>
              <code>{name}</code>{detail && <span>{detail}</span>}
            </li>
          ))}
        </ol>
      </section>
    </div>
  </>;
}

function Preview({ kind, failure }: { kind: Kind; failure: { current: boolean } }) {
  const [events, setEvents] = useState<Trace[]>([]);
  const [runtime, setRuntime] = useState<ReturnType<typeof createRuntime>>();
  useEffect(() => {
    let active = true;
    const agent = buildAgent(kind, () => failure.current);
    const observer = agent.subscribe({
      onRunInitialized() { if (active) setEvents([]); },
      onEvent({ event }) {
        if (!active) return;
        const item = event as { delta?: string; event?: { event?: string }; activityType?: string; message?: string };
        const detail = item.delta ?? item.event?.event ?? item.activityType ?? item.message ?? "";
        setEvents(previous => [...previous, { name: event.type, detail }]);
      },
    });
    const live = createRuntime(agent);
    setRuntime(live);
    return () => {
      active = false;
      observer.unsubscribe();
      void live.dispose();
    };
  }, [kind, failure]);
  return runtime && <LivePanel runtime={runtime} events={events} />;
}

function Playground() {
  const [kind, setKind] = useState<Kind>("project");
  const [session, setSession] = useState(0);
  const failure = useRef(false);
  return <>
    <div className="live-toolbar">
      <div className="switch" role="group" aria-label={textFor("模拟的服务类型", "Simulated service")}>
        <button aria-pressed={kind === "project"} onClick={() => setKind("project")}>{textFor("项目 SSE", "Project SSE")}</button>
        <button aria-pressed={kind === "standard"} onClick={() => setKind("standard")}>{textFor("标准 AG-UI", "Standard AG-UI")}</button>
      </div>
      <label><input type="checkbox" onChange={event => { failure.current = event.target.checked; }} />{textFor("模拟失败", "Simulate failure")}</label>
      <button className="link-button" onClick={() => setSession(n => n + 1)}>{textFor("重置会话", "Reset session")}</button>
    </div>
    <Preview key={kind + session} kind={kind} failure={failure} />
  </>;
}

export function mount(container: HTMLElement) {
  const root = createRoot(container);
  root.render(<Playground />);
  return () => root.unmount();
}
