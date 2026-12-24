// Save as src/CoreChatExample.tsx. Set url to an AG-UI endpoint accepting RunAgentInput.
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

// Register a card for each additional role. This example renders plain text.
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
      await runtime.send(text); // The turn has been accepted.
      setDraft("");
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Could not send. Try again.");
    }
  }

  return (
    <div className="chat-example">
      <ChatRuntimeView
        runtime={runtime}
        renderer={renderer}
        renderInput={({ message }) => <p className="question">{textOf(message)}</p>}
        empty={<p>Send a message to see the reply stream in.</p>}
        loadingIndicator={<span>Generating…</span>}
      />
      {status === "error" && <p role="alert">Reply failed. Please try again.</p>}
      {branch?.status === "cancelled" && <p role="status">Generation stopped.</p>}
      {problem && <p role="alert">{problem}</p>}
      <form onSubmit={(event) => { event.preventDefault(); void send(); }}>
        <input aria-label="Question" placeholder="Enter a message" value={draft}
          onChange={(event) => setDraft(event.target.value)} disabled={running} />
        {running
          ? <button type="button" onClick={() => void runtime.cancel()}>Stop</button>
          : <button type="submit" disabled={!draft.trim() || status === "closed"}>Send</button>}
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
