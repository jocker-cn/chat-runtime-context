// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerLocalFiles, registerWebPages, Workbench, WorkbenchSplit, WorkbenchStore, type WorkbenchEntry } from "../../../src/features/workbench";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const doc = (id: string) => ({ type: "doc", id });
const entry = (id: string) => ({ target: doc(id), title: id });

describe("standalone workbench", () => {
  it("supports a host toolbar, tab titles and new tab UI without replacing the split controls", async () => {
    const store = new WorkbenchStore();
    store.register({ type: "doc", title: "Document", View: () => <p>Report body</p> });
    const close = vi.fn();
    const view = render(<WorkbenchSplit workbench={store} visible onClose={close} className="company" slots={{
      toolbarEnd: <button type="button" onClick={() => store.open(doc("A"))}>Open report</button>,
      tabTitle: tab => <strong>{tab.title} preview</strong>,
      newTab: <p>Choose a report</p>,
    }}><main>Chat</main></WorkbenchSplit>);
    expect(screen.getByText("Choose a report").closest(".company")).toBeTruthy();
    fireEvent.click(screen.getByText("Open report"));
    expect(await screen.findByText("Report body")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Document" }).textContent).toContain("Document preview");
    fireEvent.click(screen.getByRole("button", { name: "收起工作台" }));
    expect(close).toHaveBeenCalledOnce();
    view.unmount();
    store.dispose();
  });

  it("works without a host, preserves a custom layout, and dispatches only explicit selections", async () => {
    const store = new WorkbenchStore();
    render(<Workbench workbench={store}/>);
    expect(screen.getByText("暂无可用资源")).toBeTruthy();
    const add = vi.fn();
    act(() => {
      store.registerProvider({
        type: "doc", views: ["read"], shortcuts: [entry("Welcome")],
        resolve: ({ id }) => ({ title: id, view: "read" }),
      });
      store.registerView("read", function Reader({ target, selection, setSelection, requestOpen }) {
        const [n, set] = useState(0);
        return <div>
          <h3>Reading {target.id} / {n}</h3>
          <button onClick={() => { set(n + 1); setSelection({ kind: "line", ids: ["12"] }); }}>Select</button>
          <button onClick={() => requestOpen(doc("Guide"))}>Follow</button>
          <span>{selection?.ids.join()}</span>
        </div>;
      });
      store.registerAction({
        id: "insert", label: "Insert", when: () => true, enabled: ({ selection }) => !!selection,
        run: add, clearSelection: true,
      });
    });
    fireEvent.click(screen.getByText("Welcome"));
    fireEvent.click(await screen.findByText("Select"));
    fireEvent.click(screen.getByText("Follow"));
    await screen.findByText("Reading Guide / 0");
    fireEvent.click(screen.getByLabelText("返回"));
    expect(screen.getByRole("heading").textContent).toBe("Reading Welcome / 1");
    expect(add).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Insert" }));
    await waitFor(() => expect(screen.queryByText("12")).toBeNull());
    expect(add.mock.calls[0]![0].selection.ids).toEqual(["12"]);
    const first = screen.getByRole("tab", { name: "Welcome" });
    fireEvent.keyDown(first, { key: "ArrowRight" });
    expect(screen.getByRole("heading").textContent).toBe("Reading Guide / 0");
  });

  it("isolates failed searches and old requests while allowing keyboard navigation", async () => {
    const store = new WorkbenchStore();
    const resolve = ({ id }: { id: string }) => ({ title: id, view: "read" });
    let old!: (entries: WorkbenchEntry[]) => void;
    let oldSignal!: AbortSignal;
    store.registerView("read", ({ target }) => <p>Showing {target.id}</p>);
    store.registerProvider({
      type: "doc", views: ["read"], resolve,
      search: (query, signal) => {
        if (query === "old") {
          oldSignal = signal;
          return new Promise((done) => { old = done; });
        }
        return query ? [entry("first"), entry("second")] : [];
      },
    });
    store.registerProvider({ type: "bad", views: ["read"], resolve, search: () => { throw Error(); } });
    render(<Workbench workbench={store}/>);
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "old" } });
    await waitFor(() => expect(old).toBeDefined());
    fireEvent.change(input, { target: { value: "new" } });
    expect(oldSignal.aborted).toBe(true);
    await screen.findByText("first");
    await act(async () => old([entry("stale")]));
    expect(screen.queryByText("stale")).toBeNull();
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(await screen.findByText("Showing second")).toBeTruthy();
  });

  it("limits a render exception to one tab; retry replaces only that view", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const store = new WorkbenchStore();
    let broken = true;
    store.registerView("read", ({ target }) => {
      if (target.id === "Bad" && broken) throw new Error("Reader failed");
      return <input aria-label={target.id}/>;
    });
    store.registerProvider({
      type: "doc", views: ["read"], resolve: ({ id }) => ({ title: id, view: "read" }),
    });
    store.open(doc("OK"));
    render(<Workbench workbench={store}/>);
    const other = await screen.findByRole("textbox", { name: "OK" });
    act(() => { store.open(doc("Bad")); });
    expect(await screen.findByText("Reader failed")).toBeTruthy();
    broken = false;
    fireEvent.click(screen.getByText("重试"));
    await screen.findByRole("textbox", { name: "Bad" });
    fireEvent.click(screen.getByRole("tab", { name: "OK" }));
    expect(screen.getByRole("textbox", { name: "OK" })).toBe(other);
  });

  it("blocks unsafe URLs, isolates a permitted preview and keeps other sites external", async () => {
    const store = new WorkbenchStore();
    const unregister = registerWebPages(store, ["https://safe.test", location.origin]);
    for (const id of ["javascript:alert(0)", "data:text/html,test", "http://example.org", "https://a:b@abc.org"]) {
      expect(() => store.open({ type: "web", id })).toThrow();
    }
    render(<Workbench workbench={store}/>);
    const field = screen.getByRole("combobox");
    fireEvent.change(field, { target: { value: "https://safe.test/content" } });
    fireEvent.keyDown(field, { key: "Enter" });
    const frame = await screen.findByTitle("网页预览：safe.test");
    expect(frame.getAttribute("sandbox")).toBe("");
    expect(frame.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(screen.getByRole("link").getAttribute("rel")).toBe("noopener noreferrer");
    act(() => { store.open({ type: "web", id: "https://safe.test.bad.net" }); });
    await screen.findByText(/cannot be embedded/);
    expect(document.querySelectorAll("iframe")).toHaveLength(1);
    act(unregister);
    expect(document.querySelector("iframe")).toBeNull();
  });

  it("keeps plain files local and inert, rejects oversized input, and discards a late read", async () => {
    const store = new WorkbenchStore();
    const request = vi.spyOn(globalThis, "fetch");
    registerLocalFiles(store);
    store.open({ type: "local", id: "reader" });
    render(<Workbench workbench={store}/>);
    const field = await screen.findByLabelText("选择本地文件");
    const choose = (file: object) => fireEvent.change(field, { target: { files: [file] } });
    const text = vi.fn().mockResolvedValue("<img src=x>");
    choose({ name: "oversized.txt", size: 1024 * 1024 + 1, text });
    expect(text).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("1 MB");
    choose({ name: "example.txt", size: 20, text });
    expect((await screen.findByText("<img src=x>")).tagName).toBe("PRE");
    expect(document.querySelector("img")).toBeNull();
    let finish!: (result: string) => void;
    choose({ name: "late.md", size: 20, text: () => new Promise((done) => { finish = done; }) });
    fireEvent.click(screen.getByLabelText("关闭标签：本地文件"));
    await act(async () => finish("late"));
    expect(screen.queryByText("late")).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });
});
