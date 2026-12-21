import type { BackendMessage } from "../src/chat/demo/adapters/backendMessage";
import { reply, type ChatRequest } from "./reply";
import type { TaskChats } from "./taskChat";
import { TaskBook } from "./schedule";
import { createWorkspace } from "./workspace";

function* events(answer: ReturnType<typeof reply>, runId: string): Generator<BackendMessage> {
  yield { event: "run_started" };
  yield { event: "thinking_started" };
  yield { event: "thinking_delta", message: { content: "正在准备演示数据…" } };
  for (const [index, tool] of answer.calls.entries()) {
    const message = { id: `${runId}-tool-${index}`, name: tool.title, source: "mcp" as const };
    yield { event: "mcp_started", message };
    yield { event: "mcp_result", message: { ...message, status: "completed", content: tool.description + "（模拟）" } };
  }
  yield { event: "streaming_started" };
  for (const content of answer.content.match(/[\s\S]{1,18}/gu) ?? []) {
    yield { event: "streaming", message: { content } };
  }
  yield { event: "streaming_completed" };
  yield { event: "completed", isCompleted: true };
}

function stream(answer: ReturnType<typeof reply>, runId: string, signal: AbortSignal) {
  const encoder = new TextEncoder();
  const iterator = events(answer, runId);
  let timer: ReturnType<typeof setTimeout>;
  const cleanup = () => { clearTimeout(timer); signal.removeEventListener("abort", abort); };
  let abort: () => void;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      abort = () => { cleanup(); controller.close(); };
      if (signal.aborted) { abort(); return; }
      signal.addEventListener("abort", abort, { once: true });
      function tick() {
        const next = iterator.next();
        if (next.done) { abort(); return; }
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ runId, ...next.value })}\n\n`));
        timer = setTimeout(tick, next.value.event === "mcp_started" ? 270 : 48);
      }
      tick();
    },
    cancel: cleanup,
  });
  return new Response(body, { headers: { "Content-Type": "text/event-stream" } });
}

export function createDemoFetch(fallback: typeof fetch, tasks = new TaskBook(), chats?: TaskChats): typeof fetch {
  const workspace = createWorkspace();
  // A file URL on Windows resolves /__demo to /C:/__demo. Normalize only our virtual requests.
  const base = new URL(location.protocol === "file:" ? "https://offline.invalid/" : location.href);
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), base);
    if (url.origin !== base.origin || !url.pathname.startsWith("/__demo/")) { return fallback(input, init); }
    const request = new Request(input instanceof Request ? input : url, init);
    request.signal.throwIfAborted();
    if (url.pathname === "/__demo/chat") {
      const chat: ChatRequest = await request.json();
      request.signal.throwIfAborted();
      const scheduler = workspace.store.plugins.find(p => p.manifest.id === "schedule");
      const confirmation = tasks.submit(chat, !!scheduler?.enabled);
      const answer = confirmation ? { content: confirmation, calls: [] } : reply({ ...chat, taskTitle: chats?.titleFor(chat.threadId) }, workspace.store);
      return stream(answer, chat.runId, request.signal);
    }
    return workspace.handle(request, url, url.pathname.slice("/__demo/workspace/".length));
  };
}
