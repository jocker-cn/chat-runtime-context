// 保存为 src/CoreChatExample.tsx。把 url 指向接收 RunAgentInput 的 AG-UI 服务。
import { useEffect, useState, useSyncExternalStore } from "react";
import { HttpAgent, type AbstractAgent, type Message } from "@ag-ui/client";
import {
  ChatRuntimeView, SingleAgentRuntime, createAgUiAgentSource,
  createFrameRenderer, type FrameCardProps,
} from "./core";

export function createRuntime(agent: AbstractAgent) {
  const source = createAgUiAgentSource<string>({ id: "main", agent });
  return new SingleAgentRuntime<string>({
    threadId: agent.threadId,
    source,
    createInputMessage: (text, turnId) => ({
      id: turnId + ":input", role: "user", content: text,
    }),
  });
}

function textOf(message: Message) {
  return "content" in message && typeof message.content === "string"
    ? message.content : "";
}

// 这个最小示例只显示文本。其他 role 可以继续注册自己的 Card。
function AnswerCard({ message }: FrameCardProps) {
  return <p className="answer">{textOf(message)}</p>;
}

const renderer = createFrameRenderer({ cards: { assistant: AnswerCard } });

export function ChatPanel({ runtime }: { runtime: SingleAgentRuntime<string> }) {
  const { status, turnIds, turnsById, branchesById } = useSyncExternalStore(
    runtime.subscribe, runtime.getSnapshot,
  );
  const [draft, setDraft] = useState("");
  const [problem, setProblem] = useState("");
  const running = status === "running";
  const lastId = turnIds.at(-1);
  const branch = lastId ? branchesById[turnsById[lastId].branchIds[0]] : undefined;

  async function send() {
    const text = draft.trim();
    if (!text || running || status === "closed") return;
    setProblem("");
    try {
      await runtime.send(text); // 返回时只代表本轮已创建。
      setDraft("");
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "提交失败，请重试。");
    }
  }

  return (
    <div className="chat-example">
      <ChatRuntimeView
        runtime={runtime}
        renderer={renderer}
        renderInput={({ message }) => <p className="question">{textOf(message)}</p>}
        empty={<p>发送一条消息，观察回答如何逐段出现。</p>}
        loadingIndicator={<span>正在生成…</span>}
      />
      {status === "error" && <p role="alert">本轮回答失败，请重新发送。</p>}
      {branch?.status === "cancelled" && <p role="status">已停止生成。</p>}
      {problem && <p role="alert">{problem}</p>}
      <form onSubmit={(event) => { event.preventDefault(); void send(); }}>
        <input aria-label="问题" placeholder="输入一条消息" value={draft}
          onChange={(event) => setDraft(event.target.value)} disabled={running} />
        {running
          ? <button type="button" onClick={() => void runtime.cancel()}>停止</button>
          : <button type="submit" disabled={!draft.trim() || status === "closed"}>发送</button>}
      </form>
    </div>
  );
}

type Props = { url: string; threadId: string };

function Session({ url, threadId }: Props) {
  const [runtime, setRuntime] = useState<SingleAgentRuntime<string>>();
  useEffect(() => {
    const current = createRuntime(new HttpAgent({ url, threadId }));
    setRuntime(current);
    return () => { void current.dispose(); };
  }, [url, threadId]);
  return runtime ? <ChatPanel runtime={runtime} /> : null;
}

export default function CoreChatExample(props: Props) {
  return <Session key={JSON.stringify([props.url, props.threadId])} {...props} />;
}
