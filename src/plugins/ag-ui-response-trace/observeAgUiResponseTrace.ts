import type { AbstractAgent, AgentSubscriberParams, BaseEvent } from "@ag-ui/client";
import type { ResponseTraceStore } from "../../features/ai-response-trace";
import { createBackendEventReporter } from "./backendEvents";
import { reportAgUiEvents } from "./agUiEvents";

export interface ResponseTraceMessageRef {
  sourceId?: string;
  messageId: string;
}

type RunInput = AgentSubscriberParams["input"];
type Messages = AgentSubscriberParams["messages"];
type TracedEvent = BaseEvent & { messageId?: string; source?: string; event?: unknown };

interface Run {
  initialMessageIds: Set<string>;
  report: ReturnType<typeof createBackendEventReporter>;
  native: boolean;
  pending: { event: BaseEvent; receivedAt: number }[];
}

function messageKey(sourceId: string, messageId: string) {
  return JSON.stringify([sourceId, messageId]);
}

class SourceTrace {
  private readonly runs = new Map<string, Run>();
  private active = true;

  constructor(private readonly store: ResponseTraceStore, private readonly sourceId: string,
              private readonly messages: Map<string, string>) {}

  private responseId(input: RunInput) {
    return JSON.stringify([this.sourceId, input.threadId, input.runId]);
  }

  private start(input: RunInput, messages: Messages) {
    this.runs.set(this.responseId(input), {
      initialMessageIds: new Set(messages.map((message) => message.id)),
      report: createBackendEventReporter(this.store),
      native: false,
      pending: [],
    });
  }

  private bind(input: RunInput, messages: Messages, messageId?: string) {
    const id = this.responseId(input);
    const run = this.runs.get(id);
    if (!run) { return; }
    const add = (key: string) => {
      if (!run.initialMessageIds.has(key)) { this.messages.set(messageKey(this.sourceId, key), id); }
    };
    for (const message of messages) { add(message.id); }
    if (typeof messageId === "string") { add(messageId); }
    return { id, run };
  }

  private receive(input: RunInput, messages: Messages, event: TracedEvent) {
    const response = this.bind(input, messages, event.messageId);
    if (!response) { return; }
    const { id, run } = response;
    if (event.type === "RAW" && event.source === "copilot-backend") {
      run.native = true;
      run.pending = [];
      run.report(id, event.event);
    } else if (!run.native) {
      run.pending.push({ event: structuredClone(event), receivedAt: Date.now() });
    }
  }

  private error(input: RunInput, message: string, failed: boolean) {
    const id = this.responseId(input);
    const run = this.runs.get(id);
    if (!run) { return; }
    if (run.native) {
      run.report(id, { event: "error", error: message });
    } else if (failed && !run.pending.some((item) => item.event.type === "RUN_ERROR")) {
      run.pending.push({ event: { type: "RUN_ERROR", message } as BaseEvent, receivedAt: Date.now() });
    }
  }

  private finish(input: RunInput) {
    const id = this.responseId(input);
    const run = this.runs.get(id);
    this.runs.delete(id);
    if (run && !run.native) { reportAgUiEvents(this.store, id, run.pending); }
  }

  // A trace failure must not interrupt the Agent's normal event handling.
  private safely(handle: () => void) {
    if (!this.active) { return; }
    try { handle(); } catch (error) { console.error("Response trace observer failed.", error); }
  }

  subscribe(agent: AbstractAgent) {
    const subscription = agent.subscribe({
      onRunInitialized: ({ input, messages }) => this.safely(() => this.start(input, messages)),
      onEvent: ({ input, event, messages }) => this.safely(() => this.receive(input, messages, event)),
      onMessagesChanged: ({ input, messages }) => this.safely(() => { if (input) { this.bind(input, messages); } }),
      onRunErrorEvent: ({ input, event }) => this.safely(() => this.error(input, event.message, false)),
      onRunFailed: ({ input, error }) => this.safely(() => this.error(input, error.message, true)),
      onRunFinalized: ({ input }) => this.safely(() => this.finish(input)),
    });
    return () => {
      this.active = false;
      subscription.unsubscribe();
      this.runs.clear();
    };
  }
}

/** Independent AG-UI observer; never reads a Runtime or Turn/Branch. */
class TraceObserver {
  private readonly messages = new Map<string, string>();
  private readonly stops = new Set<() => void>();
  private disposed = false;

  constructor(private readonly store: ResponseTraceStore) {}

  observe = (agent: AbstractAgent, sourceId: string): (() => void) => {
    if (this.disposed) { return () => {}; }
    const unsubscribe = new SourceTrace(this.store, sourceId, this.messages).subscribe(agent);
    const stop = () => {
      if (this.stops.delete(stop)) { unsubscribe(); }
    };
    this.stops.add(stop);
    return stop;
  };

  resolveMessage = ({ sourceId, messageId }: ResponseTraceMessageRef) =>
    sourceId === undefined ? undefined : this.messages.get(messageKey(sourceId, messageId));

  dispose = () => {
    this.disposed = true;
    this.stops.forEach((stop) => stop());
    this.messages.clear();
  };
}

export function createAgUiResponseTraceObserver(store: ResponseTraceStore) {
  const { observe, resolveMessage, dispose } = new TraceObserver(store);
  return { observe, resolveMessage, dispose };
}
