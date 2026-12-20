// @vitest-environment jsdom
import { createRef, StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CommandCatalog, CommandComposer, PluginStatusBar,
  type CommandBinding, type ComposerApi, type ComposerSlots, type PluginManifest, type StatusContentProps,
} from "../../../src/features/plugin-command";

beforeEach(() => {
  const create = document.createRange.bind(document);
  vi.spyOn(document, "createRange").mockImplementation(() => {
    const range = create();
    range.getClientRects = () => [] as unknown as DOMRectList;
    range.getBoundingClientRect = () => new DOMRect();
    return range;
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const key = (commandId: string) => ({ pluginId: "tools", revision: 1, commandId });
const manifest: PluginManifest = {
  id: "tools", name: "Tools", revision: 1, resources: {},
  commands: ["Search", "Mode", "Notice"].map((id) => ({ id, name: id, select: "action" as const })),
};

function CustomStatus({ label, value, dismiss }: StatusContentProps) {
  return <button type="button" onClick={dismiss}>{label} ({String(value)})</button>;
}

async function setup(search: CommandBinding = { status: {}, run() {} }, slots?: ComposerSlots) {
  const catalog = new CommandCatalog();
  const unregister = catalog.register(manifest, {
    Search: search,
    Mode: {
      status: { layout: "row", Content: CustomStatus },
      run: () => ({ label: "Reasoning", value: 3 }),
    },
    Notice: { run: () => "Mode changed" },
  });
  const ref = createRef<ComposerApi>();
  const send = vi.fn();
  const result = render(<StrictMode>
    <CommandComposer catalog={catalog} ref={ref} slots={slots} onSend={send}/>
  </StrictMode>);
  const editor = await screen.findByRole("textbox");
  const api = ref.current!;
  const run = async (id: string) => act(async () => { expect(api.invokeCommand(key(id))).toBe(true); });
  return { ...result, catalog, unregister, editor, send, api, run };
}

describe("composer slots", () => {
  it("preserves the status bar with toolbar-only slots and respects explicit placement or opt-out", async () => {
    const s = await setup(undefined, { toolbarEnd: <button>Voice</button> });
    await s.run("Mode");
    const bar = () => screen.getByRole("group", { name: "Plugin statuses" });
    const location = () => bar().closest("[data-composer-slot]")?.getAttribute("data-composer-slot");
    expect(location()).toBe("editorTop");
    const Media = () => <div><PluginStatusBar/></div>;
    const update = (slots: ComposerSlots) => s.rerender(<StrictMode>
      <CommandComposer catalog={s.catalog} slots={slots}/>
    </StrictMode>);
    update({ toolbarStart: <Media/> });
    expect(location()).toBe("toolbarStart");
    update({ toolbarEnd: <button>Voice</button> });
    expect(location()).toBe("editorTop");
    update({ editorTop: null });
    expect(screen.queryByRole("group")).toBeNull();
  });

  it("orders all slots, keeps host controls and excludes them from the editor", async () => {
    const ref = createRef<ComposerApi>();
    const catalog = new CommandCatalog({ internal: [{ manifest, bindings: {
      Search: { run() {} }, Mode: { run() {} }, Notice: { run() {} },
    } }] });
    const send = vi.fn();
    const slots = {
      editorTop: <><span>Preview</span><span>Selection</span></>,
      editorBottom: <button>Bottom</button>,
      toolbarStart: <button>Start</button>,
      toolbarEnd: <><button>Model</button><button>Voice</button></>,
    };
    const { container } = render(
      <CommandComposer catalog={catalog} ref={ref} slots={slots} onSend={send} toolbarExtra={<button>Legacy</button>}>
        <span>Reply</span>
      </CommandComposer>,
    );
    const editor = await screen.findByRole("textbox");
    const order = [...container.querySelectorAll("span:not([aria-hidden]), [role=textbox], button")].map((el) =>
      el.getAttribute("aria-label") || el.textContent);
    expect(order).toEqual(["Preview", "Selection", "Reply", "Message", "Bottom", "All tools", "Start", "Legacy", "Model", "Voice", "Send"]);
    fireEvent.click(screen.getByLabelText("All tools"));
    expect(screen.getByRole("listbox")).toBeTruthy();
    fireEvent.pointerDown(screen.getByText("Start"));
    expect(screen.queryByRole("listbox")).toBeNull();
    fireEvent.keyDown(screen.getByText("Voice"), { key: "Enter" });
    expect(send).not.toHaveBeenCalled();
    expect(ref.current!.getDraft()).toEqual([]);
    expect(editor.textContent).toBe("");
  });

  it("lets the host move the status bar below the text and render multiple controls beside it", async () => {
    const { run, container } = await setup(undefined, {
      editorTop: <span>Image previews</span>, editorBottom: <PluginStatusBar/>,
      toolbarStart: <button>Media</button>, toolbarEnd: <><button>Model</button><button>Voice</button></>,
    });
    await run("Search");
    const bar = screen.getByRole("group", { name: "Plugin statuses" });
    expect(bar.closest("[data-composer-slot]")?.getAttribute("data-composer-slot")).toBe("editorBottom");
    expect(container.querySelector('[data-composer-slot="toolbarEnd"]')?.textContent).toBe("ModelVoice");
    expect(container.querySelector('[data-composer-slot="toolbarStart"]')?.textContent).toBe("Media");
  });
});

describe("plugin status lifecycle", () => {
  it("keeps multiple statuses apart from temporary notices, the draft and submitted data", async () => {
    const { api, editor, run, send } = await setup({ status: { layout: "inline", width: 140 }, run: () => "Search on" });
    await run("Search");
    await run("Mode");
    await run("Notice");
    const bar = screen.getByRole("group", { name: "Plugin statuses" });
    const inline = within(bar).getByText("Search on").closest<HTMLElement>("[data-status-layout]");
    expect(inline?.dataset.statusLayout).toBe("inline");
    expect(inline?.style.width).toBe("140px");
    expect(within(bar).getByText("Reasoning (3)").closest("[data-status-layout]")?.getAttribute("data-status-layout")).toBe("row");
    expect(within(bar).getAllByRole("button")).toHaveLength(2);
    expect(screen.getByText("Mode changed")).toBeTruthy();
    expect(api.getDraft()).toEqual([]);
    expect((screen.getByText("Send") as HTMLButtonElement).disabled).toBe(true);
    act(() => api.insertText("Hello"));
    expect(screen.queryByText("Mode changed")).toBeNull();
    expect(editor.textContent).toBe("Hello");
    fireEvent.click(screen.getByText("Send"));
    await waitFor(() => expect(send).toHaveBeenCalledOnce());
    expect(send.mock.calls[0]![0]).toMatchObject({ text: "Hello", parts: [{ kind: "text", text: "Hello" }] });
    expect(send.mock.calls[0]![1]).toEqual([{ kind: "text", text: "Hello" }]);
    expect(within(bar).getByText("Search on")).toBeTruthy();
    fireEvent.click(screen.getByText("Reasoning (3)"));
    expect(screen.queryByText("Reasoning (3)")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss Search on" }));
    expect(screen.queryByRole("group", { name: "Plugin statuses" })).toBeNull();
  });

  it("updates in place, supports toggling off, and notifies the plugin on user dismissal only", async () => {
    const onDismiss = vi.fn();
    const { api, run } = await setup({
      status: { layout: "row", onDismiss },
      run: ({ status }) => status ? null : { label: "Web on", value: { mode: 1 } },
    }, { editorTop: <><span>Preview</span><PluginStatusBar/></> });
    await run("Search");
    await run("Mode");
    const bar = screen.getByRole("group", { name: "Plugin statuses" });
    expect(bar.previousElementSibling?.textContent).toBe("Preview");
    const updated = { label: "Web changed", value: { mode: 2 } };
    act(() => { expect(api.setStatus(key("Search"), updated)).toBe(true); });
    updated.value.mode = 9;
    expect(bar.children).toHaveLength(2);
    expect(bar.firstElementChild?.textContent).toBe("Web changed");
    fireEvent.click(screen.getByLabelText("Dismiss Web changed"));
    expect(onDismiss).toHaveBeenCalledWith({ label: "Web changed", value: { mode: 2 } });
    await run("Search");
    await run("Search");
    expect(screen.queryByText("Web on")).toBeNull();
    act(() => { expect(api.setStatus(key("Mode"), null)).toBe(true); });
    expect(screen.queryByRole("group", { name: "Plugin statuses" })).toBeNull();
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(api.setStatus(key("Notice"), { label: "Not registered" })).toBe(false);
    expect(api.setStatus(key("Search"), { label: " " })).toBe(false);
  });

  it("does not revive a dismissed or unregistered status when asynchronous actions finish", async () => {
    let resolve!: (text: string) => void;
    let signal!: AbortSignal;
    const { api, run, unregister } = await setup({
      status: {}, run(input) { signal = input.signal; return new Promise<string>((done) => { resolve = done; }); },
    });
    await run("Search");
    act(() => { api.setStatus(key("Search"), { label: "Pending" }); });
    expect(signal.aborted).toBe(false);
    fireEvent.click(screen.getByLabelText("Dismiss Pending"));
    expect(signal.aborted).toBe(true);
    await act(async () => resolve("Late"));
    expect(screen.queryByText("Late")).toBeNull();
    await run("Mode");
    await run("Search");
    act(() => unregister());
    expect(signal.aborted).toBe(true);
    await act(async () => resolve("Revoked"));
    expect(screen.queryByText("Revoked")).toBeNull();
    expect(screen.queryByRole("group", { name: "Plugin statuses" })).toBeNull();
    expect(api.setStatus(key("Search"), { label: "Unavailable" })).toBe(false);
  });

  it("accepts host-driven updates for a picker without opening or submitting it", async () => {
    const { api, catalog, send } = await setup();
    const plugin = { pluginId: "host", revision: 1, commandId: "pick" };
    act(() => {
      catalog.register({
        id: "host", name: "Host", revision: 1, resources: { items: { type: "local", target: "items" } },
        commands: [{ id: "pick", name: "Pick", resource: "items", select: "picker", submit: "text" }],
      }, { pick: { Picker: () => <span>Picker open</span>, status: { width: "10rem", Content: CustomStatus } } });
      expect(api.setStatus(plugin, { label: "Selected", value: 2 })).toBe(true);
    });
    const status = screen.getByRole("button", { name: "Selected (2)" });
    expect(status.parentElement?.style.width).toBe("10rem");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.getDraft()).toEqual([]);
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(status);
    expect(screen.queryByText("Selected (2)")).toBeNull();
  });

  it("can finish a picker with only a status and leave existing message text unchanged", async () => {
    const { api, catalog, send } = await setup();
    const plugin = { pluginId: "filters", revision: 1, commandId: "pick" };
    act(() => {
      catalog.register({
        id: "filters", name: "Filters", revision: 1, resources: { region: { type: "local", target: "region" } },
        commands: [{ id: "pick", name: "Region", resource: "region", select: "picker", submit: "text" }],
      }, { pick: {
        status: {},
        Picker: ({ cancel }) => <button type="button" onClick={() => {
          if (api.setStatus(plugin, { label: "Europe", value: "eu" })) { cancel(); }
        }}>Apply filter</button>,
      } });
      api.insertText("Keep this text");
      expect(api.invokeCommand(plugin)).toBe(true);
    });
    fireEvent.click(await screen.findByRole("button", { name: "Apply filter" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    const bar = screen.getByRole("group", { name: "Plugin statuses" });
    expect(within(bar).getByText("Europe")).toBeTruthy();
    expect(api.getDraft()).toEqual([{ kind: "text", text: "Keep this text" }]);
    expect(send).not.toHaveBeenCalled();
  });

  it("isolates editors using one catalog and drops state on permission changes and unmount", async () => {
    let available = true;
    const catalog = new CommandCatalog({ available: () => available });
    catalog.register({ ...manifest, commands: [manifest.commands[0]!] }, { Search: { status: {}, run() {} } });
    const one = createRef<ComposerApi>();
    const two = createRef<ComposerApi>();
    const { unmount } = render(<><CommandComposer catalog={catalog} ref={one}/><CommandComposer catalog={catalog} ref={two}/></>);
    await screen.findAllByRole("textbox");
    const first = one.current!;
    act(() => { first.setStatus(key("Search"), { label: "Only here" }); });
    expect(screen.getAllByText("Only here")).toHaveLength(1);
    available = false;
    act(() => catalog.refresh());
    expect(screen.queryByText("Only here")).toBeNull();
    available = true;
    act(() => catalog.refresh());
    expect(screen.queryByText("Only here")).toBeNull();
    unmount();
    expect(first.setStatus(key("Search"), { label: "Stale" })).toBe(false);
  });

  it("falls back to a dismissible label if one custom status fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { api, run } = await setup({
      status: { Content() { throw new Error("Render failed."); } }, run() {},
    });
    await run("Search");
    await run("Mode");
    expect(log).toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("Dismiss Search"));
    expect(screen.getByText("Reasoning (3)")).toBeTruthy();
    act(() => api.insertText("Still editable"));
    expect(api.getDraft()).toEqual([{ kind: "text", text: "Still editable" }]);
  });
});
