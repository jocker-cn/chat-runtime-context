// Save as src/ProjectChatExample.tsx. Reuse the SSE adapter, queue and renderer from /extension-poc.
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ChatRuntimeView, createChatExtensionStore } from "./core";
import "./core/chat/styles/default.css";
import { demoRenderer, type DemoChatExtensions } from "./chat/demo/demoRenderer";
import { getDemoMessageText } from "./chat/demo/demoMessage";
import {
  createExtensionPocRuntime, type ExtensionPocRuntimeController,
} from "./chat/demo/extension-poc/extensionPocRuntime";

type Props = { threadId: string; sseUrl?: string };

function ProjectPanel({ controller }: { controller: ExtensionPocRuntimeController }) {
  const { runtime, queue } = controller;
  const { status } = useSyncExternalStore(runtime.subscribe, runtime.getSnapshot);
  const [draft, setDraft] = useState("");
  const [compare, setCompare] = useState(false);
  const extensions = useMemo<DemoChatExtensions>(() => ({
    ...createChatExtensionStore(),
    readMessageText: controller.readText,
    showApiRequest: false,
  }), [controller]);

  return (
    <section>
      <label>
        <input type="checkbox" checked={compare} onChange={event => {
          const enabled = event.target.checked;
          controller.setSecondaryAgentEnabled(enabled);
          setCompare(enabled);
        }} />
        Also ask Agent B
      </label>
      <ChatRuntimeView
        runtime={runtime}
        renderer={demoRenderer}
        extensions={extensions}
        renderInput={({ message }) => <p>{getDemoMessageText(message)}</p>}
        empty={<p>Ask a question. Enable comparison for two parallel replies.</p>}
        loadingIndicator={<span>Generating…</span>}
      />
      <form onSubmit={event => {
        event.preventDefault();
        const text = draft.trim();
        if (!text) return;
        queue.enqueue({ text });
        setDraft("");
      }}>
        <input aria-label="Question" placeholder="Enter a message" value={draft} onChange={e => setDraft(e.target.value)} />
        <button type="submit" disabled={!draft.trim()}>
          {status === "running" ? "Queue" : "Send"}
        </button>
        {status === "running" && (
          <button type="button" onClick={() => void runtime.cancel()}>Stop this turn</button>
        )}
      </form>
    </section>
  );
}

function ProjectSession({ threadId, sseUrl }: Props) {
  const [controller, setController] = useState<ExtensionPocRuntimeController>();
  useEffect(() => {
    const current = createExtensionPocRuntime({ threadId, sseUrl });
    current.setSecondaryAgentEnabled(false);
    setController(current);
    return () => { void current.dispose(); };
  }, [threadId, sseUrl]);
  return controller ? <ProjectPanel controller={controller} /> : null;
}

export default function ProjectChatExample(props: Props) {
  return <ProjectSession key={JSON.stringify([props.threadId, props.sseUrl])} {...props} />;
}
