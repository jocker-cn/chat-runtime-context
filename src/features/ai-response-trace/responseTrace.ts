import { useCallback, useSyncExternalStore } from "react";

/** Names and types belong to the caller; this module knows no protocol. */
export interface ResponseTraceEntry {
  id: string;
  type: string;
  name?: string;
  content?: unknown;
  startedAt: number;
  endedAt?: number;
  details?: unknown;
}

export type ResponseTraceReport = Omit<ResponseTraceEntry, "id" | "startedAt"> & {
  id?: string;
  startedAt?: number;
  /** Append one detail to a stream without cloning the entire history on every delta. */
  appendDetail?: unknown;
};

export interface ResponseTraceRecord {
  id: string;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  entries: readonly ResponseTraceEntry[];
}

export interface ResponseTraceStore {
  /** Omit id to append; reuse an id to update an event without changing its order. */
  report(responseId: string, event: ResponseTraceReport): string | undefined;
  getSnapshot(responseId?: string): ResponseTraceRecord | undefined;
  subscribe(responseId: string | undefined, listener: () => void): () => void;
  dispose(): void;
}

interface DetailFrame { value: unknown; previous?: DetailFrame }
interface StoredEntry { fields: ResponseTraceEntry; tail?: DetailFrame; snapshot: ResponseTraceEntry }

// Only the inspector needs the full list. Each snapshot pins an immutable tail, so a
// stream of n deltas neither copies n² array slots nor changes a previous snapshot.
function withFrames(fields: ResponseTraceEntry, tail: DetailFrame): ResponseTraceEntry {
  let cached: readonly unknown[] | undefined;
  return Object.freeze({
    ...fields,
    get details() {
      if (!cached) {
        const frames = [];
        for (let item: DetailFrame | undefined = tail; item; item = item.previous) { frames.push(item.value); }
        const initial = Array.isArray(fields.details) ? fields.details : [];
        cached = Object.freeze(initial.concat(frames.reverse()));
      }
      return cached;
    },
  });
}

interface ResponseState {
  entries: Map<string, StoredEntry>;
  sequence: number;
  record?: ResponseTraceRecord;
}

function nextId(response: ResponseState) {
  let id: string;
  do { id = `event-${++response.sequence}`; } while (response.entries.has(id));
  return id;
}

function mergeEntry(id: string, event: ResponseTraceReport, previous?: StoredEntry): StoredEntry {
  const { appendDetail, ...payload } = event;
  // Cloning accumulated immutable text would copy a whole chart per token.
  const text = typeof payload.content === "string" ? payload.content : undefined;
  if (text !== undefined) { delete payload.content; }
  const fields = { ...previous?.fields, ...structuredClone(payload), id,
    startedAt: event.startedAt ?? previous?.fields.startedAt ?? Date.now() };
  if (text !== undefined) { fields.content = text; }
  freeze(fields);
  const tail = appendFrame("details" in payload ? undefined : previous?.tail, appendDetail);
  return { fields, tail, snapshot: tail ? withFrames(fields, tail) : fields };
}

function appendFrame(previous: DetailFrame | undefined, detail: unknown) {
  if (detail === undefined) { return previous; }
  const value = structuredClone(detail);
  freeze(value);
  return { value, previous };
}

function traceRecord(id: string, response: ResponseState): ResponseTraceRecord {
  const entries = Object.freeze(Array.from(response.entries.values(), (item) => item.snapshot));
  let startedAt = Infinity;
  let endedAt = -Infinity;
  for (const item of entries) {
    startedAt = Math.min(startedAt, item.startedAt);
    endedAt = Math.max(endedAt, item.endedAt ?? item.startedAt);
  }
  return Object.freeze({ id, entries, startedAt, endedAt, durationMs: Math.max(0, endedAt - startedAt) });
}

class ResponseTraces implements ResponseTraceStore {
  private readonly responses = new Map<string, ResponseState>();
  private readonly listeners = new Map<string, Set<() => void>>();
  private disposed = false;

  report = (responseId: string, event: ResponseTraceReport) => {
    if (this.disposed) { return; }
    const response: ResponseState = this.responses.get(responseId) ?? { entries: new Map(), sequence: 0 };
    const id = event.id ?? nextId(response);
    response.entries.set(id, mergeEntry(id, event, response.entries.get(id)));
    response.record = traceRecord(responseId, response);
    this.responses.set(responseId, response);
    this.listeners.get(responseId)?.forEach((listener) => listener());
    return id;
  };

  getSnapshot = (id?: string) => id === undefined ? undefined : this.responses.get(id)?.record;

  subscribe = (id: string | undefined, listener: () => void) => {
    if (id === undefined || this.disposed) { return () => {}; }
    const set = this.listeners.get(id) ?? new Set();
    set.add(listener);
    this.listeners.set(id, set);
    return () => {
      set.delete(listener);
      if (!set.size && this.listeners.get(id) === set) { this.listeners.delete(id); }
    };
  };

  dispose = () => {
    this.disposed = true;
    this.responses.clear();
    this.listeners.forEach((set) => set.forEach((listener) => listener()));
    this.listeners.clear();
  };
}

/** Read-only event snapshots, scoped to the caller's chosen response ID. */
export function createResponseTraceStore(): ResponseTraceStore {
  return new ResponseTraces();
}

export function useResponseTrace(store?: ResponseTraceStore, responseId?: string): ResponseTraceRecord | undefined {
  const subscribe = useCallback((listener: () => void) => store?.subscribe(responseId, listener) ?? (() => {}), [store, responseId]);
  const getSnapshot = useCallback(() => store?.getSnapshot(responseId), [store, responseId]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

function freeze(value: unknown, seen = new WeakSet<object>()): void {
  if (!value || typeof value !== "object" || Object.isFrozen(value) || seen.has(value)) { return; }
  seen.add(value);
  Object.freeze(value);
  Object.values(value).forEach((item) => freeze(item, seen));
}

export function parseJson(value: string): unknown {
  try { return JSON.parse(value); } catch { return value; }
}

