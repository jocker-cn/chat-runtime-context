import { useEffect, useEffectEvent, useMemo, useRef, useState, type RefObject } from "react";
import { createReleaseRiskHistory } from "../releaseRiskHistory";
import { chartExample } from "./chartExample";
import { chatData, type PocChatSession } from "./chatHistory";
import { createExtensionPocRuntime, type ChatHistory, type ChatSubmission, type ExtensionPocRuntimeController } from "./extensionPocRuntime";

export type ChatExample = "chart" | "release";

export interface ChatPageProps {
  defaultSecondaryEnabled?: boolean;
  sessionId?: string;
  example?: ChatExample;
  onCreated?(id: string): void;
}

type Session = PocChatSession & { messages: ChatHistory };
type Controller = ExtensionPocRuntimeController;
type Report = (message: string) => void;
type Enqueue = (id: string, message: ChatSubmission) => void;

function loadHistory(id: string, accept: (session: Session) => void, report: Report) {
  let active = true;
  report("");
  void Promise.all([chatData.getSession(id), chatData.getHistory(id)]).then(([metadata, messages]) => {
    if (active) { accept({ ...metadata, messages }); }
  }).catch((reason: unknown) => {
    if (active) { report(reason instanceof Error ? reason.message : "Could not load chat history."); }
  });
  return () => { active = false; };
}

function useHistory(props: ChatPageProps) {
  const { sessionId, example } = props;
  const threadId = sessionId ?? (example ? `${example}-example` : "empty-draft");
  const [session, setSession] = useState<Session | undefined>(() => {
    if (sessionId) { return; }
    if (example === "release") { return { id: threadId, title: "发布风险讨论", messages: createReleaseRiskHistory() }; }
    if (example === "chart") { return { id: threadId, title: "图表示例", messages: chartExample() }; }
    return { id: threadId, title: "新对话", messages: [] };
  });
  const [historyError, report] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (sessionId && session?.id !== sessionId) { return loadHistory(sessionId, setSession, report); }
  }, [sessionId, session?.id, reload]);
  const current = session?.id === threadId ? session : undefined;
  return { threadId, title: current?.title ?? "新对话", history: current?.messages, setSession,
    historyError, retry: () => setReload((value) => value + 1) };
}

function historyWriter(id: string, controller: Controller, report: Report) {
  // Do not rewrite an unchanged transcript on hydration, effect replay or navigation.
  let last: string | undefined = controller.historyKey();
  return () => {
    const next = controller.historyKey();
    if (next === last) { return; }
    last = next;
    void chatData.saveHistory(id, controller.readHistory()).catch((reason: unknown) => {
      if (last === next) { last = undefined; }
      report(`Could not save chat history. ${reason instanceof Error ? reason.message : String(reason)}`);
    });
  };
}

function persistHistory(id: string, controller: Controller, report: Report) {
  let active = true;
  const save = historyWriter(id, controller, (error) => { if (active) { report(error); } });
  const unsubscribe = controller.runtime.subscribe(() => {
    const { status } = controller.runtime.getSnapshot();
    if (status !== "running" && status !== "closed") { save(); }
  });
  return () => {
    active = false;
    unsubscribe();
    save();
  };
}

function useSessionRuntime(threadId: string, history: ChatHistory | undefined, sessionId: string | undefined, report: Report) {
  const sseUrl = import.meta.env.VITE_COPILOT_SSE_URL;
  const controller = useMemo(() => createExtensionPocRuntime({ threadId, history, sseUrl }), [threadId, history, sseUrl]);
  const owner = useRef<Controller | null>(null);
  useEffect(() => {
    owner.current = controller;
    const flush = sessionId && history ? persistHistory(sessionId, controller, report) : undefined;
    return () => {
      owner.current = null;
      flush?.();
      queueMicrotask(() => { if (owner.current !== controller) { void controller.dispose(); } });
    };
  }, [controller, sessionId, history, report]);
  return { controller, owner };
}

function titleFrom(text: string) {
  const characters = Array.from(text.trim().replace(/\s+/g, " "));
  return characters.slice(0, 24).join("") + (characters.length > 24 ? "…" : "");
}

function createEnqueue({ title, setSession }: ReturnType<typeof useHistory>, controller: Controller, report: Report) {
  return (id: string, message: ChatSubmission) => {
    controller.queue.enqueue(message);
    report("");
    if (title !== "新对话") { return; }
    const name = titleFrom(message.text);
    setSession((current) => current?.id === id ? { ...current, title: name } : current);
    void chatData.renameSession(id, name).catch((reason: unknown) => report(String(reason)));
  };
}

interface FirstSend {
  created?: PocChatSession;
  message?: ChatSubmission;
}

// Retain a successful POST for a retry if loading the write revision fails.
async function startSession(first: FirstSend, owner: RefObject<Controller | null>, message: ChatSubmission) {
  const origin = owner.current;
  if (!origin) { return; }
  const metadata = first.created ??= await chatData.createSession();
  if (owner.current !== origin) { return; }
  const messages = await chatData.getHistory(metadata.id);
  if (owner.current !== origin) { return; }
  first.message = message;
  return { ...metadata, messages };
}

function useHandoff(sessionId: string | undefined, history: ChatHistory | undefined, enqueue: Enqueue) {
  const first = useRef<FirstSend>({});
  const handoff = useEffectEvent(enqueue);
  useEffect(() => {
    const { created, message } = first.current;
    if (!history || !sessionId || sessionId !== created?.id || !message) { return; }
    first.current = {};
    handoff(sessionId, message);
  }, [sessionId, history]);
  return first;
}

function useSend({ sessionId, example, onCreated }: ChatPageProps, { history, setSession }: ReturnType<typeof useHistory>,
  owner: RefObject<Controller | null>, enqueue: Enqueue) {
  const first = useHandoff(sessionId, history, enqueue);
  const [starting, setStarting] = useState(false);
  if (example || starting || (!sessionId && !onCreated)) { return; }
  return async (message: ChatSubmission) => {
    if (sessionId) { return enqueue(sessionId, message); }
    setStarting(true);
    const session = await startSession(first.current, owner, message).finally(() => setStarting(false));
    if (session) {
      setSession(session);
      onCreated?.(session.id);
    }
  };
}

export function useChatSession(props: ChatPageProps) {
  const [formError, setFormError] = useState("");
  const [secondaryEnabled, setSecondaryEnabled] = useState(props.defaultSecondaryEnabled ?? true);
  const data = useHistory(props);
  const { threadId, history, title, historyError, retry } = data;
  const { controller, owner } = useSessionRuntime(threadId, history, props.sessionId, setFormError);
  useEffect(() => controller.setSecondaryAgentEnabled(secondaryEnabled), [controller, secondaryEnabled]);
  const enqueue = createEnqueue(data, controller, setFormError);
  const send = useSend(props, data, owner, enqueue);
  return { controller, title, ready: !!history, historyError, retry, formError, setFormError,
    secondaryEnabled, setSecondaryEnabled, send, example: !!props.example };
}
