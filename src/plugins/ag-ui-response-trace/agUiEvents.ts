import type { BaseEvent } from "@ag-ui/client";
import type { ResponseTraceEntry, ResponseTraceStore } from "../../features/ai-response-trace";

type Observed = { event: BaseEvent; receivedAt: number };
type EventData = BaseEvent & Record<string, unknown>;

/** One response owns its own tool calls and text streams. The recorder stores each frame once. */
class AgUiEntries {
  private readonly streams = new Map<string, ResponseTraceEntry>();
  private readonly tools = new Map<string, ResponseTraceEntry>();
  private sequence = 0;

  constructor(private readonly store: ResponseTraceStore, private readonly responseId: string) {}

  private create(type: string, startedAt: number, content: unknown, name = type): ResponseTraceEntry {
    return { id: String(++this.sequence), type, startedAt, content, name };
  }

  private text(type: string, phase: string, event: EventData, at: number) {
    const key = `${type}:${String(event.messageId)}`;
    const entry = this.streams.get(key) ?? this.create(type, at, "");
    if (phase === "CONTENT") { entry.content = String(entry.content) + String(event.delta ?? ""); }
    if (phase === "END") {
      entry.endedAt = at;
      this.streams.delete(key);
    } else {
      this.streams.set(key, entry);
    }
    return entry;
  }

  private activity(event: EventData, at: number) {
    const key = `activity:${String(event.messageId)}`;
    const name = String(event.activityType ?? event.type);
    const entry = this.streams.get(key) ?? this.create(event.type, at, event.content, name);
    entry.content = event.content;
    this.streams.set(key, entry);
    return entry;
  }

  private result(event: EventData, at: number) {
    const id = String(event.toolCallId);
    const call = this.tools.get(id);
    if (call) {
      this.store.report(this.responseId, { id: call.id, type: call.type, endedAt: at });
      this.tools.delete(id);
    }
    return { ...this.create(event.type, at, event.content), endedAt: at };
  }

  private tool(event: EventData, at: number) {
    const id = String(event.toolCallId);
    if (event.type === "TOOL_CALL_START") {
      const call = this.create("TOOL_CALL", at, "", String(event.toolCallName ?? "TOOL_CALL"));
      this.tools.set(id, call);
      return call;
    }
    if (event.type === "TOOL_CALL_RESULT") { return this.result(event, at); }
    const call = this.tools.get(id);
    if (!call) { return this.create(event.type, at, event); }
    if (event.type === "TOOL_CALL_ARGS") { call.content = String(call.content) + String(event.delta ?? ""); }
    return call;
  }

  private entry(event: EventData, at: number) {
    const stream = /^(TEXT_MESSAGE|REASONING_MESSAGE)_(START|CONTENT|END)$/.exec(event.type);
    if (stream) { return this.text(stream[1]!, stream[2]!, event, at); }
    if (event.type === "ACTIVITY_SNAPSHOT") { return this.activity(event, at); }
    if (/^TOOL_CALL_(START|ARGS|END|RESULT)$/.test(event.type)) { return this.tool(event, at); }
    const entry = event.type === "RUN_ERROR"
      ? this.create(event.type, at, event.message, "error")
      : this.create(event.type, at, event);
    if (["RUN_STARTED", "RUN_FINISHED", "RUN_ERROR"].includes(event.type)) { entry.endedAt = at; }
    return entry;
  }

  report(frame: Observed) {
    const entry = this.entry(frame.event as EventData, frame.receivedAt);
    this.store.report(this.responseId, { ...entry, appendDetail: frame });
  }
}

export function reportAgUiEvents(store: ResponseTraceStore, responseId: string, events: readonly Observed[]) {
  const entries = new AgUiEntries(store, responseId);
  for (const frame of events) { entries.report(frame); }
}
