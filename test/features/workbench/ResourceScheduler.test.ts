import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkbenchStore, type WorkerExecution, type WorkerRequest } from "../../../src/features/workbench";

class TestWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  request!: WorkerRequest;
  terminate = vi.fn();
  postMessage(request: WorkerRequest) { this.request = request; }
  reply(output: unknown, id = this.request.id) {
    this.onmessage?.({ data: { id, ok: true, output } } as MessageEvent);
  }
}

const target = (id: string) => ({ type: "prices", id });
const advance = (ms = 1) => vi.advanceTimersByTimeAsync(ms);
function setup(overrides: Partial<WorkerExecution> = {}) {
  const store = new WorkbenchStore();
  const workers: TestWorker[] = [];
  let allowed = true;
  const execution: WorkerExecution = {
    mode: "worker-canvas", input: ({ id }) => id, timeoutMs: 100,
    createWorker() {
      const worker = new TestWorker();
      workers.push(worker);
      return worker as unknown as Worker;
    },
    ...overrides,
  };
  const viewOff = store.registerView("plot", () => null);
  const remove = store.registerProvider({
    type: "prices", views: ["plot"], execution, canOpen: () => allowed,
    resolve: ({ id }) => ({ title: id, view: "plot" }),
  });
  const tab = (id: string) => store.getSnapshot().tabs.find((item) => item.id === id);
  const preview = (signal = new AbortController().signal) => store.preparePreview("prices", "preview", signal);
  return { store, workers, tab, remove, viewOff, preview, revoke: () => { allowed = false; } };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("per-workbench task scheduling", () => {
  it("preempts a preview for a foreground canvas, ignores late results and resumes the preview", async () => {
    const { store, tab, workers, preview } = setup();
    const pending = preview();
    await advance(35);
    const first = workers[0]!;
    const late = first.onmessage!;
    expect(first.request).toMatchObject({ mode: "worker", input: "preview" });
    const id = store.open(target("A"));
    expect(store.open(target("A"))).toBe(id);
    await advance();
    expect(first.terminate).toHaveBeenCalledOnce();
    const active = workers[1]!;
    expect(active.request).toMatchObject({ mode: "worker-canvas", input: "A" });
    late({ data: { id: first.request.id, ok: true, output: "obsolete" } } as MessageEvent);
    active.reply("wrong", -1);
    await advance();
    expect(tab(id)?.status).toBe("loading");
    active.reply("chart");
    await advance(35);
    expect(tab(id)).toMatchObject({ status: "ready", output: "chart" });
    expect(active.terminate).toHaveBeenCalledOnce();
    workers[2]!.reply("preview complete");
    await expect(pending).resolves.toBe("preview complete");
    store.dispose();
  });

  it("runs only the visible tab, parks background work, and preserves a completed output", async () => {
    const { store, workers, tab } = setup({ mode: "worker" });
    const a = store.open(target("A"), { focus: false });
    await advance(16000);
    expect(workers).toHaveLength(0);
    expect(tab(a)?.status).toBe("loading");
    store.activate(a);
    await advance();
    expect(workers[0]?.request.mode).toBe("worker");
    store.setVisible(false);
    expect(workers[0]?.terminate).toHaveBeenCalledOnce();
    await advance(16000);
    store.setVisible(true);
    await advance();
    const b = store.open(target("B"));
    await advance();
    expect(workers[1]?.terminate).toHaveBeenCalledOnce();
    workers[2]!.reply("B");
    await advance();
    store.activate(a);
    await advance();
    const stale = workers[3]!.onmessage!;
    store.close(a);
    expect(workers[3]?.terminate).toHaveBeenCalledOnce();
    stale({ data: { id: workers[3]!.request.id, ok: true, output: "A" } } as MessageEvent);
    expect(tab(b)).toMatchObject({ status: "ready", output: "B" });
    expect(tab(a)).toBeUndefined();
    store.dispose();
  });

  it("terminates a hung task, allows a fresh retry and rechecks access before revealing results", async () => {
    const { store, tab, workers, revoke } = setup();
    const id = store.open(target("A"));
    await advance(110);
    expect(tab(id)?.error).toContain("timed out");
    expect(workers[0]!.terminate).toHaveBeenCalledOnce();
    store.retry(id);
    await advance();
    revoke();
    workers[1]!.reply("secret");
    await advance();
    expect(tab(id)?.status).toBe("error");
    expect(tab(id)?.output).toBeUndefined();
    store.dispose();
  });

  it("cancels queued and running work on preview abort, unregister and session disposal", async () => {
    const { store, workers, preview, remove } = setup();
    const controller = new AbortController();
    const first = preview(controller.signal);
    const second = preview();
    await advance(34);
    controller.abort();
    await expect(first).rejects.toMatchObject({ name: "AbortError" });
    expect(workers[0]!.terminate).toHaveBeenCalledOnce();
    remove();
    await expect(second).rejects.toMatchObject({ name: "AbortError" });
    await advance(100);
    expect(workers).toHaveLength(1);
    const other = setup();
    const last = other.preview();
    await advance(35);
    other.store.dispose();
    await expect(last).rejects.toMatchObject({ name: "AbortError" });
    expect(other.workers[0]!.terminate).toHaveBeenCalledOnce();
    store.dispose();
  });

  it("checks access again before a parked job can send any input to a worker", async () => {
    const { store, workers, tab, revoke } = setup();
    const id = store.open(target("A"), { focus: false });
    await advance();
    revoke();
    store.activate(id);
    await advance();
    expect(workers).toHaveLength(0);
    expect(tab(id)?.error).toContain("access denied");
    store.dispose();
  });

  it("preserves the first preview's deadline when more previews arrive and bounds the queue", async () => {
    const { store, workers, preview } = setup();
    const results = [preview()];
    await advance(28);
    results.push(preview());
    await advance(5);
    expect(workers).toHaveLength(1);
    for (let i = 2; i < 16; i++) results.push(preview());
    await expect(preview()).rejects.toThrow("Too many");
    const finished = Promise.allSettled(results);
    store.dispose();
    expect((await finished).every((result) => result.status === "rejected")).toBe(true);
    expect(workers[0]!.terminate).toHaveBeenCalledOnce();
  });

  it("fails closed on unsupported workers or invalid environments and never falls back to native", async () => {
    const { store, tab } = setup({ createWorker: () => { throw new Error("blocked"); } });
    const a = store.open(target("A"));
    await advance();
    expect(tab(a)?.error).toContain("Could not start the worker");
    store.registerProvider({ type: "web", views: ["plot"], execution: { mode: "sandbox" },
      resolve: () => ({ title: "blocked", view: "plot" }) });
    const unsafe = store.open({ type: "web", id: "url" });
    await advance();
    expect(tab(unsafe)?.status).toBe("error");
    expect(() => setup({ timeoutMs: -1 })).toThrow();
    store.dispose();
  });
});
