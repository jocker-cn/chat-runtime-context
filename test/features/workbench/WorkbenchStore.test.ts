import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkbenchStore, type ResourceProvider, type ResourceView, type WorkbenchAction } from "../../../src/features/workbench";

const target = (id: string, line = 1) => ({ type: "doc", id, at: { line } });
const resolveDoc: ResourceProvider["resolve"] = ({ id }) => ({ view: "read", title: id });
function create(resolve = resolveDoc) {
  const store = new WorkbenchStore();
  const removeView = store.registerView("read", () => null);
  const remove = store.registerProvider({ type: "doc", views: ["read"], resolve });
  return { store, removeView, remove, tab: (id: string) => store.getSnapshot().tabs.find((item) => item.id === id)! };
}

afterEach(() => { vi.useRealTimers(); });

describe("workbench resource lifetime", () => {
  it("keeps resolved native data and selection local to each tab, including explicit duplicates", async () => {
    let reads = 0;
    const { store, tab } = create(({ id }) => ({ view: "read", title: id, output: { read: ++reads } }));
    const a = store.open(target("guide"));
    await Promise.resolve();
    store.setSelection(tab(a), { kind: "line", ids: ["4"] });
    const duplicate = store.open(target("guide"), { mode: "new" });
    await Promise.resolve();
    expect(tab(a).output).toEqual({ read: 1 });
    expect(tab(a).selection?.ids).toEqual(["4"]);
    expect(tab(duplicate).output).toEqual({ read: 2 });
    expect(tab(duplicate).selection).toBeNull();
    store.close(a);
    expect(tab(duplicate).signal.aborted).toBe(false);
    expect(tab(duplicate).output).toEqual({ read: 2 });
    store.dispose();
  });

  it("separates canonical identity from reading position, snapshots, explicit duplicates and origins", async () => {
    const resolve = vi.fn(resolveDoc);
    const { store, tab } = create(resolve);
    const a = store.open(target("A", 12), { source: target("src1") });
    const lifetime = tab(a).signal;
    expect(store.open(target("A", 48), { source: target("src2") })).toBe(a);
    await Promise.resolve();
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(tab(a).signal).toBe(lifetime);
    expect(tab(a).target.at?.line).toBe(48);
    expect(tab(a).sources.map((item) => item.id)).toEqual(["src1", "src2"]);
    expect(tab(a).source?.id).toBe("src2");
    const snapshot = store.open({ ...target("A"), revision: "2" });
    const clone = store.open(target("A"), { mode: "new" });
    expect(new Set([a, snapshot, clone]).size).toBe(3);
    store.newTab();
    store.open(target("A"));
    expect(store.getSnapshot().tabs).toHaveLength(3);
    store.dispose();
    expect(lifetime.aborted).toBe(true);
  });

  it("keeps link history, visits and drag order independent and avoids return loops", async () => {
    const { store, tab } = create();
    const a = store.open(target("A", 48));
    const b = store.open(target("B"), { source: target("A") });
    const c = store.open(target("C"), { source: target("B") });
    store.move(c, 0);
    expect(store.getSnapshot().tabs.map((item) => item.id)).toEqual([c, a, b]);
    store.back();
    expect(store.getSnapshot().activeId).toBe(b);
    store.close(b);
    expect(store.getSnapshot().activeId).toBe(a);
    expect(tab(a).target.at).toEqual({ line: 48 });
    store.open(target("C"), { source: target("A") });
    store.open(target("A"), { source: target("C") });
    expect(store.getSnapshot().canGoBack).toBe(false);
    store.activate(c);
    const d = store.open(target("D"), { focus: false });
    expect(store.getSnapshot().activeId).toBe(c);
    store.close(c);
    expect(store.getSnapshot().activeId).toBe(a);
    store.close(a);
    expect(store.getSnapshot().activeId).toBe(d);
    store.close(d);
    expect(store.getSnapshot().tabs[0]?.status).toBe("new");
    store.dispose();
  });

  it("only accepts approved views, rechecks rights, and revokes open documents and pending actions", async () => {
    const { store, remove, tab } = create();
    expect(() => store.registerView("read", () => null)).toThrow();
    const run = vi.fn();
    const action: WorkbenchAction = { id: "a", label: "action", when: () => true, run };
    let allowed = true;
    store.registerProvider({
      type: "preview", views: ["picture"], canOpen: () => allowed, resolve: resolveDoc,
    });
    const preview = store.open({ type: "preview", id: "1" });
    await Promise.resolve();
    expect(tab(preview).status).toBe("error");
    allowed = false;
    expect(() => store.open({ type: "preview", id: "1" })).toThrow();
    const id = store.open(target("A"));
    await Promise.resolve();
    const off = store.registerAction(action);
    await store.run(id, action);
    off();
    await store.run(id, action);
    expect(run).toHaveBeenCalledTimes(1);
    const signal = tab(id).signal;
    remove();
    expect(signal.aborted).toBe(true);
    expect(tab(id)).toBeUndefined();
    expect(() => store.open(target("A"))).toThrow();
    store.dispose();
  });

  it("ignores stale resolutions after closing, timing out or retrying and never steals focus", async () => {
    vi.useFakeTimers();
    const jobs: ((view: ResourceView) => void)[] = [];
    const { store, tab } = create(() => new Promise((done) => jobs.push(done)));
    const id = store.open(target("A"));
    const stale = tab(id);
    await vi.advanceTimersByTimeAsync(15001);
    expect(tab(id).status).toBe("error");
    expect(stale.signal.aborted).toBe(true);
    store.retry(id);
    const b = store.open(target("B"));
    const other = tab(b).signal;
    store.close(b);
    expect(other.aborted).toBe(true);
    const active = store.newTab();
    jobs[1]!({ view: "read", title: "ok" });
    jobs[0]!({ view: "read", title: "stale" });
    jobs[2]!({ view: "read", title: "closed" });
    await Promise.resolve();
    store.setSelection(stale, { kind: "x", ids: ["bad"] });
    store.fail(stale, new Error());
    expect(tab(id)).toMatchObject({ status: "ready", title: "ok", selection: null });
    expect(tab(b)).toBeUndefined();
    expect(store.getSnapshot().activeId).toBe(active);
    store.dispose();
  });

  it("cancels actions on selection change or unregistration and guards double confirmation", async () => {
    const { store, tab, removeView } = create();
    const id = store.open(target("A"));
    await Promise.resolve();
    let finish!: () => void;
    const run = vi.fn((_context, _signal: AbortSignal) => new Promise<void>((done) => { finish = done; }));
    const action: WorkbenchAction = { id: "insert", label: "insert", when: () => true, run, clearSelection: true };
    const remove = store.registerAction(action);
    store.setSelection(tab(id), { kind: "line", ids: ["1"] });
    const task = store.run(id, action);
    await store.run(id, action);
    expect(run).toHaveBeenCalledTimes(1);
    store.setSelection(tab(id), { kind: "line", ids: ["2"] });
    expect(run.mock.calls[0]?.[1].aborted).toBe(true);
    finish();
    await task;
    expect(tab(id).selection?.ids).toEqual(["2"]);
    const late = store.run(id, action);
    remove();
    expect(run.mock.calls[1]?.[1].aborted).toBe(true);
    finish();
    await late;
    removeView();
    expect(tab(id)).toBeUndefined();
    store.dispose();
  });

  it("registers a view and its actions atomically, scopes identical action ids and cleans up only its own tabs", async () => {
    const store = new WorkbenchStore();
    const run = vi.fn();
    const action = { id: "add", label: "Add", run };
    const resource = { type: "doc", View: () => null, actions: [action] };
    const empty = store.getSnapshot();
    expect(() => store.register({ ...resource, actions: [action, action] })).toThrow();
    expect(store.getSnapshot()).toBe(empty);
    expect(store.getView("doc")).toBeUndefined();

    const remove = store.register({ ...resource, resolve: ({ id }) => ({ title: "Doc " + id, output: 42 }) });
    store.register({ ...resource, type: "chart", title: "Chart" });
    const charts = store.open({ type: "chart", id: "1" });
    const id = store.open(target("A"));
    await vi.waitFor(() => expect(store.getSnapshot().tabs.every(tab => tab.status === "ready")).toBe(true));
    const { tabs, actions } = store.getSnapshot();
    const document = tabs.find(tab => tab.id === id)!;
    expect(document).toMatchObject({ title: "Doc A", output: 42 });
    expect(actions.filter(item => item.when(document))).toHaveLength(1);
    await store.run(id, actions.find(item => item.when(document))!);
    expect(run).toHaveBeenCalledOnce();
    remove();
    expect(document.signal.aborted).toBe(true);
    expect(store.getView("doc")).toBeUndefined();
    expect(store.getSnapshot().actions).toHaveLength(1);
    expect(store.getSnapshot().tabs.map(tab => tab.id)).toEqual([charts]);
    store.register(resource);
    remove();
    expect(store.getView("doc")).toBe(resource.View);
    store.dispose();
  });

  it("does not let a stale unregister handle tear down a reinstalled registration", async () => {
    const store = new WorkbenchStore();
    const provider = { type: "doc", views: ["read"], resolve: resolveDoc };
    const view = () => null;
    const oldProvider = store.registerProvider(provider);
    const oldView = store.registerView("read", view);
    oldProvider();
    oldView();
    store.registerProvider(provider);
    store.registerView("read", view);
    const id = store.open(target("readme"));
    await Promise.resolve();
    oldProvider();
    oldView();
    expect(store.getSnapshot().tabs[0]).toMatchObject({ id, status: "ready" });
    store.dispose();
  });
});
