import type { ResponseTraceEntry, ResponseTraceStore } from "../../features/ai-response-trace";
// This is the current backend's RAW payload contract, confined to this event handler.
type BackendMessage = {
  event?: unknown;
  message?: { id?: string; content?: string; name?: string; arguments?: unknown };
  error?: string;
};

interface Frame {
  type: string;
  id: string;
  receivedAt: number;
  message?: BackendMessage;
  payload: unknown;
}

function readFrame(payload: unknown, receivedAt: number): Frame {
  const message = payload && typeof payload === "object" ? payload as BackendMessage : undefined;
  const type = typeof message?.event === "string" ? message.event : "unknown";
  return { type, id: message?.message?.id ?? "unknown", receivedAt, message, payload };
}

function streamType(type: string) {
  if (["thinking_started", "thinking_delta", "thinking_completed"].includes(type)) { return "thinking"; }
  if (["streaming_started", "streaming", "streaming_completed"].includes(type)) { return "streaming"; }
}

class BackendResponse {
  private readonly streams = new Map<string, ResponseTraceEntry>();
  private readonly calls = new Map<string, ResponseTraceEntry>();
  private sequence = 0;
  private hasError = false;

  constructor(private readonly store: ResponseTraceStore, readonly id: string) {}

  private create(type: string, content: unknown, startedAt: number): ResponseTraceEntry {
    return { id: String(++this.sequence), type, name: type, content, startedAt };
  }

  private stream({ type, id, message, receivedAt }: Frame, group: string) {
    const key = `${group}:${id}`;
    const entry = this.streams.get(key) ?? this.create(group, "", receivedAt);
    this.streams.set(key, entry);
    if (type === "thinking_delta" || type === "streaming") {
      entry.content = String(entry.content) + (message?.message?.content ?? "");
    }
    if (type.endsWith("_completed")) {
      entry.endedAt = receivedAt;
      this.streams.delete(key);
    }
    return entry;
  }

  private toolResult({ id, type, message, receivedAt }: Frame) {
    const call = this.calls.get(id);
    if (call) {
      this.store.report(this.id, { id: call.id, type: call.type, endedAt: receivedAt });
      this.calls.delete(id);
    }
    return { ...this.create(type, message?.message?.content ?? message, receivedAt), endedAt: receivedAt };
  }

  private event(frame: Frame) {
    const { type, message, payload, receivedAt } = frame;
    if (type === "tool_result") { return this.toolResult(frame); }
    if (type === "function_call") {
      const call = this.create(type, message?.message ?? payload, receivedAt);
      this.calls.set(frame.id, call);
      return call;
    }
    const entry = this.create(type, message?.error ?? message?.message ?? payload, receivedAt);
    if (["run_started", "completed", "error"].includes(type)) { entry.endedAt = receivedAt; }
    return entry;
  }

  report(frame: Frame) {
    const { type, receivedAt, payload } = frame;
    // The SDK may repeat the same native backend error through its error callback.
    if (type === "error" && this.hasError) { return; }
    if (type === "error") { this.hasError = true; }
    const group = streamType(type);
    const entry = group ? this.stream(frame, group) : this.event(frame);
    this.store.report(this.id, { ...entry, appendDetail: { receivedAt, payload } });
  }
}

/** Keep the native payload contract in this plugin, independent of the recorder. */
export function createBackendEventReporter(store: ResponseTraceStore) {
  let response: BackendResponse | undefined;
  return (responseId: string, payload: unknown, receivedAt = Date.now()) => {
    if (response?.id !== responseId) { response = new BackendResponse(store, responseId); }
    response.report(readFrame(payload, receivedAt));
  };
}
