// @vitest-environment jsdom
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/core";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRef, lazy, StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CommandCatalog, CommandComposer, CommandMessageContent,
  type CommandBinding, type CommandDraft, type CommandSubmission, type ComposerApi, type LivePickerProps, type PickerProps,
  type PickerSide, type PickerSpace, type Prepared,
} from "../../../src/features/plugin-command/composer";
import { stockCommands } from "../../../src/features/stocks/commands";
import { stockChoices } from "../../../src/features/stocks";
import { research, fundBinding } from "../../../src/chat/demo/extension-poc/plugins/research";

beforeEach(() => {
  const create = document.createRange.bind(document);
  vi.spyOn(document, "createRange").mockImplementation(() => {
    const range = create();
    range.getClientRects = () => [] as unknown as DOMRectList;
    range.getBoundingClientRect = () => new DOMRect();
    return range;
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function button(name: string | RegExp) { return screen.getByRole("button", { name }); }
function click(name: string | RegExp) { fireEvent.click(button(name)); }
function choose(name: RegExp) {
  click(/All tools/);
  fireEvent.click(screen.getByRole("option", { name }));
}
function check(name: RegExp) { fireEvent.click(screen.getByRole("checkbox", { name })); }
async function setup(binding: CommandBinding = fundBinding, check: CommandBinding = {}, showToolSearch = false) {
  const send = vi.fn<(data: CommandSubmission, draft: CommandDraft) => void>();
  const compact = vi.fn(() => "已切换");
  const catalog = new CommandCatalog({ internal: [{
    manifest: { id: "host", name: "系统", revision: 1, resources: {},
      commands: [{ id: "compact", name: "紧凑模式", select: "action" }] },
    bindings: { compact: { run: compact } },
  }] });
  const unregister = catalog.register(research, { screen: binding, check });
  const ref = createRef<ComposerApi>();
  const result = render(<StrictMode><CommandComposer ref={ref} onSend={send} catalog={catalog} showToolSearch={showToolSearch}/></StrictMode>);
  const editor = await screen.findByRole("textbox", { name: /^Message$/ });
  const api = ref.current!;
  return { ...result, editor, api, catalog, unregister, send, compact };
}

describe("standalone CommandComposer", () => {
  it("opens all tools with a single plus button, keeps keyboard controls and hides action badges", async () => {
    const { api, editor, compact } = await setup();
    const add = button("All tools");
    expect(add.textContent).toBe("");
    expect(screen.queryByRole("button", { name: "Internal tools" })).toBeNull();
    fireEvent.click(add);
    expect(add.getAttribute("aria-expanded")).toBe("true");
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(document.activeElement).toBe(editor);
    expect(screen.getByRole("listbox", { name: "All tools" }).textContent).not.toMatch(/立即执行|选择…|插入引用/);
    expect(screen.queryByText(/Esc/)).toBeNull();
    fireEvent.keyDown(editor, { key: "ArrowUp" });
    fireEvent.keyDown(editor, { key: "Enter" });
    await screen.findByText("已切换");
    expect(compact).toHaveBeenCalledOnce();
    expect(api.getDraft()).toEqual([]);
  });

  it("renders a binding's MenuIcon without changing the selected reference", async () => {
    const { editor, api } = await setup(fundBinding, {
      MenuIcon: () => <img alt="Risk logo" src="/risk.svg"/>,
    });
    click("All tools");
    const option = screen.getByRole("option", { name: "风险检查 投研助手" });
    expect(option.querySelector('[aria-hidden="true"] img')?.getAttribute("src")).toBe("/risk.svg");
    expect(option.textContent).not.toContain("✓");
    fireEvent.keyDown(editor, { key: "Enter" });
    expect(api.getDraft()).toMatchObject([{ kind: "ref", label: "风险检查" }]);
    expect(editor.querySelector('img[src="/risk.svg"]')).toBeNull();
  });

  it("keeps the menu usable while a lazy icon loads", async () => {
    let finish!: () => void;
    const ready = new Promise<void>(resolve => { finish = resolve; });
    const MenuIcon = lazy(async () => {
      await ready;
      return { default: () => <svg viewBox="0 0 16 16"/> };
    });
    const { editor } = await setup(fundBinding, { MenuIcon });
    click("All tools");
    const risk = screen.getByRole("option", { name: /^风险检查/ });
    expect(risk.textContent).toContain("✓");
    fireEvent.keyDown(editor, { key: "ArrowDown" });
    await act(async () => { finish(); });
    expect(risk.querySelector("svg")).toBeTruthy();
    expect(screen.getByRole("option", { name: /^基金筛选/ }).getAttribute("aria-selected")).toBe("true");
  });

  it("falls back to command, plugin and initial text while isolating a failed menu icon", async () => {
    const { catalog, api } = await setup(fundBinding, {
      MenuIcon: () => { throw new Error("Icon unavailable"); },
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    act(() => {
      catalog.register({
        id: "more", name: "More", icon: "★", revision: 1, resources: {},
        commands: [{ id: "extra", name: "Extra", select: "action" }],
      }, { extra: { run() {} } });
    });
    click("All tools");
    const icon = (name: RegExp) => screen.getByRole("option", { name }).querySelector('[aria-hidden="true"]');
    expect(icon(/^风险检查/)?.textContent).toBe("✓");
    expect(icon(/^Extra/)?.textContent).toBe("★");
    expect(icon(/紧凑模式/)?.textContent).toBe("系");
    fireEvent.click(screen.getByRole("option", { name: /^风险检查/ }));
    expect(api.getDraft()).toMatchObject([{ kind: "ref", label: "风险检查" }]);
  });

  it("can opt back into the separate search field without editing the message", async () => {
    const { api, compact } = await setup(fundBinding, {}, true);
    click("All tools");
    const search = screen.getByRole("searchbox", { name: "Search tools" });
    expect(document.activeElement).toBe(search);
    fireEvent.change(search, { target: { value: "紧凑" } });
    fireEvent.keyDown(search, { key: "Enter" });
    await screen.findByText("已切换");
    expect(compact).toHaveBeenCalledOnce();
    expect(api.getDraft()).toEqual([]);
  });

  it("lets users select menu text without choosing a tool and recovers after correcting a missing name", async () => {
    const { editor, api } = await setup();
    const { editor: instance } = editor as HTMLElement & { editor: Editor };
    act(() => { instance.commands.insertContent("@"); });
    const heading = screen.getByText("All tools");
    expect(fireEvent.mouseDown(heading)).toBe(true);
    const option = screen.getByRole("option", { name: /^风险检查/ });
    const text = option.querySelector("strong")!;
    const selection = window.getSelection()!;
    selection.selectAllChildren(text);
    fireEvent.click(text);
    expect(selection.toString()).toBe("风险检查");
    expect(screen.getByRole("listbox")).toBeTruthy();
    expect(api.getDraft()).toEqual([{ kind: "text", text: "@" }]);
    fireEvent.mouseDown(text);
    expect(selection.isCollapsed).toBe(true);
    act(() => { instance.commands.insertContent("riskzz"); });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.queryByText("No matching tools.")).toBeNull();
    act(() => { instance.commands.deleteRange({ from: 6, to: 8 }); });
    fireEvent.click(screen.getByRole("option", { name: /^风险检查/ }));
    expect(api.getDraft()).toMatchObject([{ kind: "ref", label: "风险检查" }]);
  });

  it("closes an opt-in menu search with no results and leaves the original text unchanged", async () => {
    const { api, editor } = await setup(fundBinding, {}, true);
    act(() => api.insertText("问题"));
    click("All tools");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzzz-no-result" } });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(document.activeElement).toBe(editor);
    expect(api.getDraft()).toEqual([{ kind: "text", text: "问题" }]);
  });

  it("searches spaced plugin and command names inline and replaces the full phrase only", async () => {
    const { editor, api, catalog } = await setup();
    const { editor: instance } = editor as HTMLElement & { editor: Editor };
    const type = (text: string) => act(() => { instance.commands.insertContent(text); });
    act(() => { catalog.register({ ...research, id: "desk", name: "Research Desk",
      commands: [{ id: "report", name: "Stock Report", resource: "risk", select: "reference", submit: "text" }],
    }); });
    type("使用 @research");
    type(" ");
    expect(screen.getByRole("option", { name: "Stock Report Research Desk" })).toBeTruthy();
    type("de");
    fireEvent.keyDown(editor, { key: "Enter" });
    expect(api.getDraft()).toMatchObject([{ text: "使用 " }, { kind: "ref", label: "Stock Report" }]);
    type("@STOCK\u00a0Rep");
    fireEvent.click(screen.getByRole("option", { name: /^Stock Report/ }));
    expect(api.getDraft()).toMatchObject([{ text: "使用 " }, { kind: "ref" }, { kind: "ref" }]);
  });

  it("does not reopen a dismissed phrase on space, but accepts a new trigger", async () => {
    const { editor, catalog } = await setup();
    act(() => { catalog.register(stockCommands.manifest, stockCommands.bindings); });
    const { editor: instance } = editor as HTMLElement & { editor: Editor };
    const type = (text: string) => act(() => { instance.commands.insertContent(text); });
    type("@Stock");
    fireEvent.keyDown(editor, { key: "Escape" });
    type(" ");
    expect(screen.queryByRole("listbox")).toBeNull();
    type("list");
    expect(screen.queryByRole("listbox")).toBeNull();
    type(" @Stock li");
    expect(screen.getByRole("option", { name: /^Stock list/ })).toBeTruthy();
  });

  it("leaves prose intact when a phrase stops matching, including a deliberate double space", async () => {
    const { editor, catalog, api } = await setup();
    act(() => { catalog.register(stockCommands.manifest, stockCommands.bindings); });
    const { editor: instance } = editor as HTMLElement & { editor: Editor };
    const type = (text: string) => act(() => { instance.commands.insertContent(text); });
    type("@Stock list");
    expect(screen.getByRole("option", { name: /^Stock list/ })).toBeTruthy();
    type(" please");
    expect(screen.queryByRole("listbox")).toBeNull();
    type(" @Stock  ");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(api.getDraft()).toEqual([{ kind: "text", text: "@Stock list please @Stock  " }]);
  });

  it("validates a batch before writing, preserves text, and undoes all external choices together", async () => {
    const { api, catalog, editor } = await setup();
    act(() => { catalog.register(stockCommands.manifest, stockCommands.bindings); });
    const key = { pluginId: "stocks", revision: 1, commandId: "list" };
    const choices = stockChoices(["000001", "600519"]);
    act(() => api.insertText("比较"));
    const before = api.getDraft();
    expect(() => api.insertReferences(key, [choices[0]!, { value: "bad", label: "bad" }])).toThrow();
    expect(api.getDraft()).toEqual(before);
    let ids: readonly string[] = [];
    act(() => { ids = api.insertReferences(key, choices); });
    expect(new Set(ids).size).toBe(2);
    expect(api.getDraft()).toMatchObject([...before, { ...choices[0], refId: ids[0] }, { ...choices[1], refId: ids[1] }]);
    fireEvent.keyDown(editor, { key: "z", code: "KeyZ", ctrlKey: true });
    expect(api.getDraft()).toEqual(before);
  });

  it("inserts an atomic reference, cancels and edits a picker, then submits only the surviving instances", async () => {
    const prepare = vi.fn(fundBinding.prepareSubmit!);
    const { editor, api, send } = await setup({ ...fundBinding, prepareSubmit: prepare });
    choose(/^风险检查/);
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(editor.textContent).toContain("风险检查"));
    click("Send");
    expect((await screen.findByRole("alert")).textContent).toMatch(/Enter a question/);
    act(() => api.insertText(" 对比 "));
    choose(/^基金筛选/);
    check(/基金 A/);
    expect(api.getDraft()[2]).toMatchObject({ value: { ids: ["F01"] } });
    click("取消");
    expect(api.getDraft()).toHaveLength(2);
    choose(/^基金筛选/);
    check(/基金 A/);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "F02" } });
    check(/基金 B/);
    click("加入输入框");
    const before = api.getDraft()[2]!;
    expect(before).toMatchObject({ kind: "ref", value: { ids: ["F01", "F02"] } });
    fireEvent.click(await screen.findByRole("button", { name: /Edit 基金 A/ }));
    check(/基金 A/);
    check(/基金 C/);
    click("更新选择");
    expect(api.getDraft()[2]).toMatchObject({ refId: before.kind === "ref" && before.refId, value: { ids: ["F02", "F03"] } });
    choose(/^基金筛选/);
    check(/基金 A/);
    click("加入输入框");
    expect(editor.querySelector("[data-remove-ref]")).toBeNull();
    fireEvent.keyDown(editor, { key: "Backspace", code: "Backspace", keyCode: 8 });
    expect(prepare).not.toHaveBeenCalled();
    click("Send");
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(send.mock.calls[0]![0].parts).toEqual([
      expect.objectContaining({ kind: "reference", commandId: "check" }),
      { kind: "text", text: " 对比 " },
      expect.objectContaining({ kind: "intent", commandId: "screen", args: { fundIds: ["F02", "F03"] } }),
    ]);
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(api.getDraft()).toEqual([]);
    expect(editor.innerHTML).not.toContain("F02");
  });

  it("filters typed triggers, dispatches actions only once, and protects IME and empty results", async () => {
    const { editor, api, compact, send } = await setup();
    const type = (textContent: string) => {
      const paragraph = editor.querySelector("p")!;
      paragraph.textContent = textContent;
      window.getSelection()?.collapse(paragraph.firstChild!, textContent.length);
      fireEvent.input(editor);
    };
    type("问一下 /");
    const internal = await screen.findByRole("option", { name: /紧凑模式/ });
    expect(screen.getByRole("listbox", { name: "Internal tools" })).toBeTruthy();
    expect(screen.getAllByRole("option")).toHaveLength(1);
    fireEvent.click(internal);
    await screen.findByText("已切换");
    expect(compact).toHaveBeenCalledTimes(1);
    expect(api.getDraft()).toEqual([{ kind: "text", text: "问一下 " }]);
    type("请查@fund");
    await screen.findByRole("option", { name: /^基金筛选/ });
    fireEvent.keyDown(editor, { key: "Enter", isComposing: true });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.keyDown(editor, { key: "Enter" });
    const dialog = await screen.findByRole("dialog");
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(editor.textContent).toBe("请查");
    type("@does-not-exist");
    await waitFor(() => expect(api.getDraft()).toEqual([{ kind: "text", text: "@does-not-exist" }]));
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.queryByText(/No matching tools/)).toBeNull();
    expect(button("All tools").getAttribute("aria-expanded")).toBe("false");
    expect(editor.hasAttribute("aria-activedescendant")).toBe(false);
    expect((button("Send") as HTMLButtonElement).disabled).toBe(false);
    fireEvent.keyDown(editor, { key: "Enter" });
    fireEvent.keyDown(editor, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(editor.textContent).toBe("@does-not-exist");
    expect(send).not.toHaveBeenCalled();
    for (const text of ["foo@test.com", "https://example.com/path", "/tmp/bin", "`/compact"]) {
      type(text);
      await waitFor(() => expect(api.getDraft()).toEqual([{ kind: "text", text }]));
      expect(screen.queryByRole("listbox")).toBeNull();
    }
  });

  it("preserves repeated references and requires confirmation for an exclusive group", async () => {
    const { api, catalog } = await setup();
    catalog.register({ ...research, id: "second", name: "第二个", commands: [
      { id: "ask", name: "另一位分析师", resource: "analyst", select: "reference", submit: "reference", exclusiveGroup: "agent" },
    ] });
    choose(/^风险检查/);
    choose(/^风险检查/);
    choose(/^投研分析师/);
    const prompt = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    choose(/^另一位分析师/);
    expect(api.getDraft()[2]).toMatchObject({ pluginId: "research" });
    choose(/^另一位分析师/);
    const draft = api.getDraft();
    expect(draft).toHaveLength(3);
    expect(draft[2]).toMatchObject({ pluginId: "second" });
    expect(new Set(draft.map((part) => part.kind === "ref" && part.refId)).size).toBe(3);
    expect(prompt).toHaveBeenCalledTimes(2);
  });

  it("keeps the original initial, cancel and confirm flow for a default picker", async () => {
    const calls: PickerProps[] = [];
    const { api } = await setup({
      validate: fundBinding.validate, prepareSubmit: fundBinding.prepareSubmit,
      Picker: (props: PickerProps) => { calls.push(props); return <span>Confirm</span>; },
    });
    choose(/^基金筛选/);
    expect(api.getDraft()).toEqual([]);
    act(() => calls.at(-1)!.confirm({ label: "A", value: { ids: ["F01"] } }));
    const saved = api.getDraft();
    const chip = await screen.findByRole("button", { name: "Edit A" });
    fireEvent.click(chip);
    expect(calls.at(-1)!.initial).toEqual({ ids: ["F01"] });
    act(() => calls.at(-1)!.cancel());
    expect(api.getDraft()).toEqual(saved);
    fireEvent.click(chip);
    act(() => calls.at(-1)!.confirm({ label: "B", value: { ids: ["F02"] } }));
    expect(api.getDraft()).toMatchObject([{ ...saved[0], label: "B", value: { ids: ["F02"] } }]);
  });

  it("keeps the exact document after a failed preparation and ignores stale/duplicate confirms", async () => {
    const calls: PickerProps[] = [];
    const prepare = vi.fn().mockResolvedValueOnce({ kind: "text", text: "ok" }).mockResolvedValueOnce({ kind: "error", message: "需要重选" });
    const { api, send, unmount } = await setup({ ...fundBinding, prepareSubmit: prepare,
      pickerInteraction: "confirm", Picker: (props) => { calls.push(props); return <p>测试</p>; },
    });
    act(() => api.insertText("问"));
    const choice = { label: "A", value: { ids: ["F01"] } };
    choose(/^基金筛选/);
    const cancelled = calls.at(-1)!;
    act(() => { cancelled.confirm([choice, { label: "无效", value: {} }]); });
    expect(api.getDraft()).toEqual([{ kind: "text", text: "问" }]);
    expect(screen.getByRole("alert").textContent).toMatch(/Invalid selection/);
    act(() => cancelled.cancel());
    expect(cancelled.signal.aborted).toBe(true);
    for (let count = 0; count < 2; count++) {
      choose(/^基金筛选/);
      const current = calls.at(-1)!;
      act(() => { cancelled.confirm(choice); current.confirm(choice); current.confirm(choice); });
    }
    const original = api.getDraft();
    expect(original).toHaveLength(3);
    click("Send");
    await screen.findByText(/需要重选/);
    expect(send).not.toHaveBeenCalled();
    expect(api.getDraft()).toEqual(original);
    expect(document.querySelectorAll("[data-invalid]")).toHaveLength(1);
    choose(/^基金筛选/);
    const last = calls.at(-1)!;
    unmount();
    expect(last.signal.aborted).toBe(true);
    expect(() => last.confirm(choice)).not.toThrow();
  });

  it("aborts old preparation if typing continues and rejects a revoked reference", async () => {
    let resolve!: (result: Prepared) => void;
    const prepare = vi.fn(() => new Promise<Prepared>((done) => { resolve = done; }));
    const { api, editor, send, unregister } = await setup({ ...fundBinding, prepareSubmit: prepare });
    choose(/^基金筛选/);
    check(/基金 B/);
    click("加入输入框");
    act(() => api.insertText("提问"));
    fireEvent.keyDown(editor, { key: "Enter" });
    fireEvent.keyDown(editor, { key: "Enter" });
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(api.invokeCommand({ pluginId: "research", revision: 7, commandId: "screen" })).toBe(false);
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => api.insertText("补充"));
    await act(async () => resolve({ kind: "text", text: "旧结果" }));
    expect(send).not.toHaveBeenCalled();
    expect(editor.textContent).toContain("提问补充");
    act(() => unregister());
    click("Send");
    await screen.findByText(/command is disabled/);
    expect(send).not.toHaveBeenCalled();
    const { editor: instance } = editor as HTMLElement & { editor: Editor };
    act(() => { instance.commands.setTextSelection(1); });
    fireEvent.keyDown(editor, { key: "Delete", code: "Delete", keyCode: 46 });
    click("Send");
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(send.mock.calls[0]![0].text).toBe("提问补充");
  });
});

describe("external commands", () => {
  const funds = { pluginId: "research", revision: 7, commandId: "screen" };
  const risk = { ...funds, commandId: "check" };
  const compactKey = { pluginId: "host", revision: 1, commandId: "compact" };

  it("uses the last selection end from an outside button and reopens only the requested live group", async () => {
    const { api, editor, send } = await setup();
    const { editor: instance } = editor as HTMLElement & { editor: Editor };
    render(<button onClick={() => api.invokeCommand(funds)}>Choose funds</button>);
    act(() => {
      api.insertText("Compare now");
      instance.commands.setTextSelection({ from: 1, to: 8 });
      button("Choose funds").focus();
    });
    click("Choose funds");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByRole("dialog").dataset.placement).toMatch(/above|below/);
    expect(api.invokeCommand(risk)).toBe(false);
    check(/基金 A/);
    click("加入输入框");
    const first = api.getDraft()[1]!;
    expect(api.getDraft()).toMatchObject([{ text: "Compare" }, { label: "基金 A" }, { text: " now" }]);
    expect(document.activeElement).toBe(editor);
    click("Choose funds");
    expect(screen.queryAllByRole("checkbox", { checked: true })).toHaveLength(0);
    check(/基金 B/);
    click("加入输入框");
    const second = api.getDraft()[2]!;
    if (first.kind !== "ref") { throw new Error("Expected a reference."); }
    act(() => { expect(api.editReference(first.refId)).toBe(true); });
    expect(screen.getByRole("checkbox", { name: /基金 A/, checked: true })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: /基金 B/, checked: false })).toBeTruthy();
    check(/基金 C/);
    click("更新选择");
    expect(api.getDraft()).toMatchObject([
      { text: "Compare" }, { refId: first.refId, value: { ids: ["F01", "F03"] } }, second, { text: " now" },
    ]);
    expect(send).not.toHaveBeenCalled();
    click("Send");
    await waitFor(() => expect(send).toHaveBeenCalledOnce());
    expect(send.mock.calls[0]![0].parts[1]).toMatchObject({ kind: "intent", args: { fundIds: ["F01", "F03"] } });
    expect(api.editReference(first.refId)).toBe(false);
  });

  it("inserts a fixed reference without consuming a pending trigger and refuses to edit it", async () => {
    const { editor, api, unregister } = await setup();
    const { editor: instance } = editor as HTMLElement & { editor: Editor };
    act(() => { instance.commands.insertContent("Review @fund"); });
    expect(screen.getByRole("listbox")).toBeTruthy();
    act(() => { expect(api.invokeCommand(risk)).toBe(true); });
    expect(screen.queryByRole("listbox")).toBeNull();
    const saved = api.getDraft();
    expect(saved).toMatchObject([{ text: "Review @fund" }, { ...risk, label: "风险检查" }]);
    const item = saved[1]!;
    expect(item.kind === "ref" && api.editReference(item.refId)).toBe(false);
    expect(api.invokeCommand({ ...risk, revision: 8 })).toBe(false);
    act(() => unregister());
    expect(api.invokeCommand(funds)).toBe(false);
    expect(api.getDraft()).toEqual(saved);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("reactivates a single picker by typed mention, menu or API and commits in place", async () => {
    const { editor, api, catalog, send } = await setup();
    const key = { pluginId: "filters", commandId: "screen", revision: 1 };
    let picker!: PickerProps;
    act(() => {
      catalog.register({ id: "filters", revision: 1, name: "Filters",
        resources: { stock: { type: "local", target: "screen" } },
        commands: [{ id: "screen", name: "Screener", resource: "stock", select: "picker",
          editable: true, submit: "text", instanceMode: "single" }],
      }, { screen: {
        Picker: (props: PickerProps) => { picker = props; return <span>Filter</span>; },
        validate: v => typeof v === "string", formatText: v => `Screener with ${v}`,
      } });
    });
    const { editor: instance } = editor as HTMLElement & { editor: Editor };
    const choice = (value: string) => ({ label: "Screener", value });
    act(() => api.insertText("Before "));
    choose(/^Screener/);
    act(() => { picker.confirm(choice("A"), { close: false }); });
    const first = api.getDraft()[1]!;
    if (first.kind !== "ref") { throw new Error("Expected a reference."); }
    act(() => { picker.confirm(choice("B")); });
    act(() => api.insertText(" after"));
    const draft = api.getDraft();
    expect(draft).toMatchObject([{ text: "Before " }, { refId: first.refId, value: "B" }, { text: " after" }]);
    act(() => { instance.commands.setTextSelection(1); instance.commands.insertContent("@Screener"); });
    fireEvent.keyDown(editor, { key: "Enter" });
    expect(picker.initial).toBe("B");
    act(() => picker.cancel());
    expect(api.getDraft()).toEqual(draft);
    choose(/^Screener/);
    expect(picker.initial).toBe("B");
    act(() => { expect(picker.confirm(choice("C"))).toBe(true); });
    act(() => { expect(api.invokeCommand(key)).toBe(true); });
    expect(picker.initial).toBe("C");
    act(() => { expect(picker.insert({ format: "reference", value: choice("D") })).toBe(true); picker.close(); });
    expect(api.getDraft()).toMatchObject([{ text: "Before " }, { refId: first.refId, value: "D" }, { text: " after" }]);
    await waitFor(() => expect(editor.querySelectorAll("[data-command-ref]")).toHaveLength(1));
    click("Send");
    await waitFor(() => expect(send).toHaveBeenCalledOnce());
    expect(send.mock.calls[0]![0].text).toBe("Before Screener with D after");
    act(() => { expect(api.invokeCommand(key)).toBe(true); });
    expect(picker.initial).toBeUndefined();
    act(() => picker.cancel());
  });

  it("keeps a single fixed reference on reselection, same-editor paste and API insertion", async () => {
    const { editor, api, catalog } = await setup();
    const key = { pluginId: "solo", commandId: "use", revision: 1 };
    act(() => {
      catalog.register({ id: "solo", revision: 1, name: "Solo", resources: { x: { type: "local", target: "solo" } },
        commands: [{ id: "use", name: "Solo", select: "reference", submit: "reference", resource: "x", instanceMode: "single" }] });
    });
    choose(/^Solo/);
    const first = api.getDraft()[0]!;
    if (first.kind !== "ref") { throw new Error("Expected a reference."); }
    choose(/^Solo/);
    const { editor: instance } = editor as HTMLElement & { editor: Editor };
    act(() => { instance.commands.insertContent(" @Solo"); });
    fireEvent.keyDown(editor, { key: "Enter" });
    expect(api.getDraft()).toEqual([first, { kind: "text", text: " " }]);
    act(() => { expect(api.insertReference(key)).toBe(first.refId); instance.commands.setTextSelection({ from: 1, to: 2 }); });
    const data = new Map<string, string>();
    const clipboardData = { setData: (k: string, v: string) => data.set(k, v), getData: (k: string) => data.get(k) ?? "" };
    fireEvent.copy(editor, { clipboardData });
    act(() => { instance.commands.setTextSelection(3); });
    fireEvent.paste(editor, { clipboardData });
    expect(api.getDraft().filter(p => p.kind === "ref")).toEqual([first]);
    act(() => { api.removeReference(first.refId); expect(api.insertReference(key)).not.toBe(first.refId); });
  });

  it("restores an editable dialog in place and rejects late results after removal", async () => {
    const calls: PickerProps[] = [];
    const { api, unregister } = await setup({
      validate: fundBinding.validate, prepareSubmit: fundBinding.prepareSubmit,
      Picker: (props: PickerProps) => { calls.push(props); return <span>Confirm</span>; },
    });
    act(() => { expect(api.invokeCommand(funds)).toBe(true); });
    expect(screen.getByRole("dialog").dataset.placement).toBe("dialog");
    expect(calls.at(-1)!.insertText("bypass prepare")).toBe(false);
    expect(api.getDraft()).toEqual([]);
    act(() => calls.at(-1)!.confirm({ label: "A", value: { ids: ["F01"] } }));
    const first = api.getDraft()[0]!;
    if (first.kind !== "ref") { throw new Error("Expected a reference."); }
    act(() => { expect(api.editReference(first.refId)).toBe(true); });
    expect(calls.at(-1)!.initial).toEqual(first.value);
    act(() => calls.at(-1)!.confirm({ label: "B", value: { ids: ["F02"] } }));
    const saved = api.getDraft();
    expect(saved).toMatchObject([{ refId: first.refId, label: "B" }]);
    act(() => { expect(api.editReference(first.refId)).toBe(true); });
    const stale = calls.at(-1)!;
    act(() => unregister());
    expect(stale.signal.aborted).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => stale.confirm({ label: "C", value: { ids: ["F03"] } }));
    expect(api.editReference(first.refId)).toBe(false);
    expect(api.getDraft()).toEqual(saved);
  });

  it("respects availability, composition, disabled state and editor lifetime", async () => {
    let available = false;
    const catalog = new CommandCatalog({ available: () => available });
    catalog.register(research, { screen: fundBinding });
    const ref = createRef<ComposerApi>();
    const renderEditor = (disabled: boolean) => <CommandComposer ref={ref} catalog={catalog} disabled={disabled}/>;
    const { rerender, unmount } = render(renderEditor(false));
    const editor = await screen.findByRole("textbox");
    const api = ref.current!;
    expect(api.invokeCommand(funds)).toBe(false);
    available = true;
    rerender(renderEditor(true));
    expect(api.invokeCommand(funds)).toBe(false);
    rerender(renderEditor(false));
    fireEvent.compositionStart(editor);
    expect(api.invokeCommand(funds)).toBe(false);
    fireEvent.compositionEnd(editor);
    await waitFor(() => expect((editor as HTMLElement & { editor: Editor }).editor.view.composing).toBe(false));
    act(() => { expect(api.invokeCommand(funds)).toBe(true); });
    expect(screen.getByRole("dialog")).toBeTruthy();
    unmount();
    expect(api.invokeCommand(funds)).toBe(false);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("runs an action once, keeps the draft and does not send a message", async () => {
    const { api, send, compact, editor } = await setup();
    act(() => api.insertText("Keep this"));
    act(() => {
      expect(api.invokeCommand(compactKey)).toBe(true);
      expect(api.invokeCommand(compactKey)).toBe(false);
    });
    await screen.findByText("已切换");
    expect(compact).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(editor);
    expect(api.getDraft()).toEqual([{ kind: "text", text: "Keep this" }]);
    expect(send).not.toHaveBeenCalled();
  });
});

describe("picker text and clickable references", () => {
  const manifest = {
    id: "phrases", name: "Phrases", revision: 1, resources: { source: { type: "local", target: "phrases" } },
    commands: [{ id: "add", name: "Snippet", resource: "source", select: "picker", submit: "text" } as const],
  };

  it.each(["confirm", "live"] as const)("inserts literal text at the %s picker bookmark without losing focus", async mode => {
    const { editor, api, catalog, send } = await setup();
    const { editor: instance } = editor as HTMLElement & { editor: Editor };
    let current!: PickerProps | LivePickerProps;
    function Snippets(props: PickerProps | LivePickerProps) {
      current = props;
      return <button type="button" onClick={() => props.insertText("one ")}>Insert snippet</button>;
    }
    const binding: CommandBinding = mode === "live"
      ? { pickerInteraction: "live", Picker: Snippets, validate: () => true }
      : { Picker: Snippets };
    act(() => {
      catalog.register(manifest, { add: binding });
      api.insertText("A B");
      instance.commands.setTextSelection(3);
    });
    choose(/^Snippet/);
    const action = button("Insert snippet");
    act(() => { action.focus(); });
    fireEvent.click(action);
    act(() => { expect(current.insertText("<b>x</b>\r\n@check ")).toBe(true); });
    expect(document.activeElement).toBe(action);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(api.getDraft()).toEqual([{ kind: "text", text: "A one <b>x</b>\n@check B" }]);
    expect(editor.querySelector("b, [data-command-ref], [data-edit-ref]")).toBeNull();
    const stale = current.insertText;
    click("Close picker");
    expect(stale("late")).toBe(false);
    act(() => { instance.commands.undo(); });
    expect(api.getDraft()).toEqual([{ kind: "text", text: "A one B" }]);
    fireEvent.click(editor);
    expect(screen.queryByRole("dialog")).toBeNull();
    click("Send");
    await waitFor(() => expect(send).toHaveBeenCalledOnce());
    expect(send.mock.calls[0]![0].parts).toEqual([{ kind: "text", text: "A one B" }]);
  });

  it("protects the original reference when reopening an editable text picker", async () => {
    const { catalog, api } = await setup();
    let picker!: PickerProps;
    const commands = [{ ...manifest.commands[0]!, editable: true }];
    act(() => {
      catalog.register({ ...manifest, commands }, { add: {
        validate: () => true,
        Picker: (props: PickerProps) => { picker = props; return <span>Options</span>; },
      } });
    });
    choose(/^Snippet/);
    act(() => picker.confirm({ label: "Option", value: "a" }));
    const before = api.getDraft();
    fireEvent.click(await screen.findByRole("button", { name: "Edit Option" }));
    expect(picker.initial).toBe("a");
    expect(picker.insertText("untracked")).toBe(false);
    act(() => picker.cancel());
    expect(api.getDraft()).toEqual(before);
  });

  it.each([undefined, false])("keeps live choices atomic without click-to-edit for editable=%s", async editable => {
    const { catalog, editor, api } = await setup();
    let picker!: LivePickerProps;
    const commands = [{ ...manifest.commands[0]!, editable }];
    act(() => {
      catalog.register({ ...manifest, commands }, { add: {
        pickerInteraction: "live", validate: () => true,
        Picker: props => { picker = props; return <span>Options</span>; },
      } });
    });
    choose(/^Snippet/);
    act(() => {
      picker.syncChoices([{ key: "a", value: "a", label: "Option" }]);
      picker.insertText(" x");
      picker.insertText("y");
      picker.close();
    });
    const label = await screen.findByText("Option");
    expect(label.closest("[data-command-ref]")).toBeTruthy();
    expect(editor.querySelector("[data-edit-ref]")).toBeNull();
    fireEvent.click(label);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.getDraft()).toMatchObject([{ kind: "ref", label: "Option" }, { kind: "text", text: " xy" }]);
  });
});

describe("live picker", () => {
  async function liveSetup() {
    const calls: LivePickerProps[] = [];
    const result = await setup({
      ...fundBinding, pickerInteraction: "live",
      Picker: (props) => { calls.push(props); return <span>Live</span>; },
    });
    const a = { key: "a", value: { ids: ["F01"] }, label: "A" };
    const b = { key: "b", value: { ids: ["F02"] }, label: "B" };
    return { ...result, calls, a, b };
  }

  async function stockSetup() {
    const result = await setup();
    act(() => { result.catalog.register(stockCommands.manifest, stockCommands.bindings); });
    const { editor: instance } = result.editor as HTMLElement & { editor: Editor };
    return { ...result, instance };
  }

  it("updates the trigger position immediately, preserves focus and keeps changes on Escape", async () => {
    const { api, instance, editor, send } = await stockSetup();
    act(() => {
      instance.commands.insertContent("Before  after");
      instance.commands.setTextSelection(8);
      instance.commands.insertContent("@Stock list");
    });
    fireEvent.click(screen.getByRole("option", { name: /^Stock list/ }));
    const input = screen.getByRole("searchbox");
    const dialog = screen.getByRole("dialog");
    check(/000001/);
    expect(api.getDraft()).toMatchObject([{ text: "Before " }, { value: "000001" }, { text: " after" }]);
    const first = api.getDraft()[1];
    fireEvent.change(input, { target: { value: "600519" } });
    check(/600519/);
    expect(document.activeElement).toBe(input);
    expect(screen.getByRole("dialog")).toBe(dialog);
    expect(api.getDraft()[1]).toEqual(first);
    check(/600519/);
    expect(api.getDraft()).toEqual([{ kind: "text", text: "Before " }, first, { kind: "text", text: " after" }]);
    click("取消选择平安银行");
    expect(api.getDraft()).toEqual([{ kind: "text", text: "Before  after" }]);
    expect(screen.getByRole("dialog")).toBe(dialog);
    check(/600519/);
    expect((button("Send") as HTMLButtonElement).disabled).toBe(false);
    fireEvent.keyDown(input, { key: "Escape" });
    expect(document.activeElement).toBe(editor);
    expect(screen.queryByRole("dialog")).toBeNull();
    click("Send");
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(send.mock.calls[0]![0]).toMatchObject({
      text: "Before [stock:600519] after", parts: [{ kind: "text", text: "Before [stock:600519] after" }],
    });
    expect(JSON.stringify(send.mock.calls[0]![0])).not.toContain("groupId");
  });

  it("resumes a single live group after restoring a draft and preserves all selected items", async () => {
    const { api, catalog, send } = await setup();
    act(() => {
      const commands = stockCommands.manifest.commands.map(c => ({ ...c, instanceMode: "single" as const }));
      catalog.register({ ...stockCommands.manifest, commands }, stockCommands.bindings);
    });
    choose(/^Stock list/);
    check(/000001/);
    check(/600519/);
    click("确认");
    const draft = api.getDraft();
    act(() => api.restoreDraft(draft));
    choose(/^Stock list/);
    expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(2);
    check(/600519/);
    click("确认");
    expect(api.getDraft()).toEqual(draft.slice(0, 2));
    act(() => { api.invokeCommand({ pluginId: "stocks", revision: 1, commandId: "list" }); });
    expect(screen.getByRole("checkbox", { name: /000001/, checked: true })).toBeTruthy();
    check(/600519/);
    click("确认");
    click("Send");
    await waitFor(() => expect(send).toHaveBeenCalledOnce());
    expect(send.mock.calls[0]![0].text).toBe("[stock:000001] [stock:600519]");
  });

  it("recovers the clicked group only, even for adjacent groups sharing the same code", async () => {
    const { api, editor, instance } = await stockSetup();
    choose(/^Stock list/);
    check(/600519/);
    fireEvent.pointerDown(document.body);
    const first = api.getDraft();
    choose(/^Stock list/);
    expect(screen.getByRole("checkbox", { name: /600519/, checked: false })).toBeTruthy();
    check(/600519/);
    check(/000001/);
    click("确认");
    const saved = api.getDraft();
    act(() => api.restoreDraft(saved));
    fireEvent.click(await screen.findByRole("button", { name: /Edit .*000001/ }));
    expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(2);
    check(/000001/);
    expect(api.getDraft()).toEqual(saved.slice(0, -2));
    expect(screen.getByRole("dialog")).toBeTruthy();
    check(/300750/);
    const beforeClear = api.getDraft();
    click("清空");
    expect(api.getDraft()).toEqual(first);
    expect(document.activeElement).toBe(button("确认"));
    expect(screen.queryAllByRole("checkbox", { checked: true })).toHaveLength(0);
    click("Close picker");
    fireEvent.keyDown(editor, { key: "z", code: "KeyZ", ctrlKey: true });
    expect(api.getDraft()).toEqual(beforeClear);
    act(() => { instance.commands.setTextSelection(instance.state.selection.from - 1); });
    fireEvent.keyDown(editor, { key: "Backspace", code: "Backspace", keyCode: 8 });
    expect(api.getDraft()).toEqual(saved.slice(0, -2));
    await waitFor(() => expect(screen.getAllByRole("button", { name: /Edit .*600519/ })).toHaveLength(2));
    fireEvent.click(screen.getAllByRole("button", { name: /Edit .*600519/ })[1]!);
    expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(1);
    expect(screen.getByRole("checkbox", { name: /300750/, checked: false })).toBeTruthy();
  });

  it("preserves intervening prose and other commands when editing or clearing a live group", async () => {
    const { api, instance } = await stockSetup();
    choose(/^Stock list/);
    check(/000001/);
    check(/600519/);
    click("确认");
    act(() => {
      instance.commands.setTextSelection(2);
      api.insertText(" vs ");
    });
    choose(/^风险检查/);
    const other = api.getDraft()[2];
    fireEvent.click(await screen.findByRole("button", { name: /Edit .*000001/ }));
    check(/000001/);
    check(/300750/);
    expect(api.getDraft()).toMatchObject([
      { text: " vs " }, other!, { value: "600519" }, { text: " " }, { value: "300750" }, { text: " " },
    ]);
    click("清空");
    expect(api.getDraft()).toEqual([{ kind: "text", text: " vs " }, other]);
  });

  it("keeps a live suffix outside the label and preserves a manually retyped space", async () => {
    const { api, instance, editor } = await stockSetup();
    choose(/^Stock list/);
    check(/000001/);
    const label = "[平安银行....000001]";
    await waitFor(() => expect(editor.textContent).toBe(label + " "));
    expect(editor.querySelector("[data-command-ref]")?.textContent).toBe(label);
    expect(instance.state.selection.from).toBe(3);
    click("确认");
    act(() => {
      instance.commands.deleteRange({ from: 2, to: 3 });
      api.insertText(" note");
    });
    expect(api.getDraft()[1]).toEqual({ kind: "text", text: " note" });
    click(/Edit .*000001/);
    check(/000001/);
    expect(api.getDraft()).toEqual([{ kind: "text", text: " note" }]);
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("reuses an existing space consistently when adding a batch before prose", async () => {
    const { api, editor, calls, a, b } = await liveSetup();
    const { editor: instance } = editor as HTMLElement & { editor: Editor };
    act(() => {
      api.insertText("Before  after");
      instance.commands.setTextSelection(8);
    });
    choose(/^基金筛选/);
    const { syncChoices } = calls.at(-1)!;
    act(() => syncChoices([a, b], { suffix: " " }));
    await waitFor(() => expect(editor.textContent).toBe("Before A B after"));
    act(() => syncChoices([a], { suffix: " " }));
    expect(api.getDraft()).toMatchObject([{ text: "Before " }, { label: "A" }, { text: " after" }]);
    act(() => syncChoices([]));
    expect(api.getDraft()).toEqual([{ kind: "text", text: "Before  after" }]);
  });

  it("adds a custom suffix only to new keys, including multiple choices in one undo step", async () => {
    const { api, editor, calls, a, b } = await liveSetup();
    choose(/^基金筛选/);
    const { syncChoices, close } = calls.at(-1)!;
    act(() => syncChoices([a, b], { suffix: ", " }));
    const initial = api.getDraft();
    expect(initial).toMatchObject([{ label: "A" }, { text: ", " }, { label: "B" }, { text: ", " }]);
    act(() => syncChoices([a, b], { suffix: "\n" }));
    expect(api.getDraft()).toEqual(initial);
    act(() => syncChoices([a], { suffix: "\n" }));
    expect(api.getDraft()).toEqual(initial.slice(0, 2));
    act(() => syncChoices([a, b], { suffix: "\r\n" }));
    expect(api.getDraft()).toMatchObject([{ label: "A" }, { text: ", " }, { label: "B" }, { text: "\n" }]);
    act(() => syncChoices([]));
    expect(api.getDraft()).toEqual([]);
    act(() => { syncChoices([a, b], { suffix: " " }); close(); });
    expect(api.getDraft()).toHaveLength(4);
    fireEvent.keyDown(editor, { key: "z", code: "KeyZ", ctrlKey: true });
    expect(api.getDraft()).toEqual([]);
  });

  it("saves fund selections once and reopens the whole selection after closing or cancelling edits", async () => {
    const { api } = await setup();
    choose(/^基金筛选/);
    check(/基金 A/);
    check(/基金 B/);
    const saved = api.getDraft();
    expect(saved).toMatchObject([{ label: "基金 A、基金 B", value: { ids: ["F01", "F02"] } }]);
    click("加入输入框");
    expect(api.getDraft()).toEqual(saved);
    fireEvent.click(await screen.findByRole("button", { name: /Edit 基金 A、基金 B/ }));
    expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(2);
    check(/基金 A/);
    check(/基金 B/);
    expect(api.getDraft()).toEqual([]);
    check(/基金 C/);
    click("取消");
    expect(api.getDraft()).toEqual(saved);
    fireEvent.click(await screen.findByRole("button", { name: /Edit 基金 A、基金 B/ }));
    check(/基金 B/);
    check(/基金 C/);
    click("更新选择");
    fireEvent.click(await screen.findByRole("button", { name: /Edit 基金 A、基金 C/ }));
    expect(screen.getByRole("checkbox", { name: /基金 A/, checked: true })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: /基金 B/, checked: false })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: /基金 C/, checked: true })).toBeTruthy();
    expect(api.getDraft()).toMatchObject([{ label: "基金 A、基金 C", value: { ids: ["F01", "F03"] } }]);
  });

  it("restores pre-live fund drafts without combining separate references to the same command", async () => {
    const { api } = await setup();
    const key = { kind: "ref" as const, pluginId: "research", commandId: "screen", revision: 7 };
    const other = { ...key, refId: "old1", label: "基金 B", value: { ids: ["F02"] } };
    act(() => api.restoreDraft([
      other, { ...key, refId: "old2", label: "基金 A、基金 C", value: { ids: ["F01", "F03"] } },
    ]));
    fireEvent.click(await screen.findByRole("button", { name: /Edit 基金 A、基金 C/ }));
    expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(2);
    expect(screen.getByRole("checkbox", { name: /基金 B/, checked: false })).toBeTruthy();
    check(/基金 C/);
    click("更新选择");
    expect(api.getDraft()).toMatchObject([other, { refId: "old2", label: "基金 A", value: { ids: ["F01"] } }]);
  });

  it("pastes a distinct group without leaking live keys to the system clipboard", async () => {
    const { api, editor, instance } = await stockSetup();
    choose(/^Stock list/);
    check(/000001/);
    check(/600519/);
    click("确认");
    const original = api.getDraft();
    const data = new Map<string, string>();
    const clipboardData = {
      setData: (type: string, value: string) => data.set(type, value),
      getData: (type: string) => data.get(type) ?? "",
    };
    act(() => { instance.commands.selectAll(); });
    fireEvent.copy(editor, { clipboardData });
    expect(data.get("text/plain")).toBe("[stock:000001] [stock:600519] ");
    expect([...data.values()].join(" ")).not.toMatch(/groupId|suffixOf/);
    act(() => { instance.commands.setTextSelection(instance.state.doc.content.size - 1); });
    fireEvent.paste(editor, { clipboardData });
    expect(api.getDraft()).toHaveLength(2 * original.length);
    await waitFor(() => expect(screen.getAllByRole("button", { name: /Edit .*000001/ })).toHaveLength(2));
    fireEvent.click(screen.getAllByRole("button", { name: /Edit .*000001/ })[1]!);
    expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(2);
    click("清空");
    expect(api.getDraft()).toEqual(original);
  });

  it("validates the full selection, keeps IDs on updates, and ignores stale callbacks", async () => {
    const { api, send, unregister, calls, a, b } = await liveSetup();
    act(() => api.insertText("Compare "));
    choose(/^基金筛选/);
    const first = calls.at(-1)!;
    act(() => first.syncChoices([a]));
    const saved = api.getDraft();
    const ref = saved[1]!;
    expect(ref.kind).toBe("ref");
    act(() => first.syncChoices([b, { ...a, value: {} }]));
    expect(screen.getByRole("alert").textContent).toMatch(/Invalid selection/);
    expect(api.getDraft()).toEqual(saved);
    act(() => first.syncChoices([a, a]));
    expect(screen.getByRole("alert").textContent).toMatch(/unique/);
    expect(api.getDraft()).toEqual(saved);
    act(() => first.syncChoices([{ ...b, key: "a" }]));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(api.getDraft()[1]).toMatchObject({ refId: ref.kind === "ref" && ref.refId, label: "B", value: b.value });
    act(() => first.close());
    expect(first.signal.aborted).toBe(true);
    choose(/^基金筛选/);
    const second = calls.at(-1)!;
    const before = api.getDraft();
    act(() => { first.syncChoices([]); first.close(); });
    expect(screen.getByRole("dialog")).toBeTruthy();
    act(() => second.close());
    click("Send");
    await waitFor(() => expect(send).toHaveBeenCalledOnce());
    expect(send.mock.calls[0]![0].parts[1]).toMatchObject({ kind: "intent", args: { fundIds: ["F02"] } });
    act(() => api.restoreDraft(before));
    choose(/^基金筛选/);
    const stale = calls.at(-1)!;
    act(() => unregister());
    expect(stale.signal.aborted).toBe(true);
    act(() => stale.syncChoices([a]));
    expect(api.getDraft()).toEqual(before);
  });
});

describe("picker placement", () => {
  it("keeps a default dialog and opts into a host class, styles and a headerless plain live picker", async () => {
    const { catalog } = await setup({ ...fundBinding, pickerPresentation: { mode: "dialog" } });
    choose(/^基金筛选/);
    const original = screen.getByRole("dialog");
    expect(button("Close picker")).toBeTruthy();
    expect(original.style.overflow).toBe("");
    click("Close picker");
    act(() => {
      catalog.register({ ...research, id: "custom", name: "Custom" }, {
        screen: { ...fundBinding, pickerPresentation: {
          mode: "popover", placement: "above", unstyled: true, showHeader: false,
          className: "custom-picker shadow", style: { width: 400, maxHeight: 220, overflow: "visible" },
        } },
      });
    });
    choose(/^基金筛选 Custom/);
    const dialog = screen.getByRole("dialog", { name: "基金筛选" });
    expect(dialog.classList.contains("custom-picker")).toBe(true);
    expect(dialog.classList.contains("shadow")).toBe(true);
    expect(dialog.classList.contains(original.className)).toBe(false);
    expect(dialog.style.width).toBe("400px");
    expect(dialog.style.maxHeight).toBe("220px");
    expect(dialog.style.overflow).toBe("visible");
    expect(dialog.querySelector("header")).toBeNull();
    fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each(["dialog", "popover"] as const)("owns the nested popup for a %s from first render to dismissal", async mode => {
    const presentation = mode === "dialog" ? { mode } : { mode, placement: "auto" as const };
    const { editor } = await setup({
      ...fundBinding,
      pickerPresentation: { ...presentation, width: "32rem", style: { width: 100 } },
      Picker: ({ getPopupContainer, close }: LivePickerProps) => createPortal(
        <button type="button" onClick={close}>Nested option</button>, getPopupContainer(),
      ),
    });
    choose(/^基金筛选/);
    const dialog = screen.getByRole("dialog");
    expect(dialog.style.width).toBe("32rem");
    const nested = button("Nested option");
    const root = nested.closest("[data-picker-overlay]")!;
    expect(root).toBeTruthy();
    if (mode === "dialog") { expect(dialog.contains(root)).toBe(true); }
    fireEvent.pointerDown(nested);
    act(() => { nested.focus(); });
    expect(screen.getByRole("dialog")).toBe(dialog);
    fireEvent.click(nested);
    expect(root.isConnected).toBe(false);
    expect(document.activeElement).toBe(editor);
  });

  it("lets a live popover hide just the close button and keep the plugin's save action", async () => {
    const { editor, api } = await setup({ ...fundBinding,
      pickerPresentation: { mode: "popover", placement: "auto", showCloseButton: false },
    });
    choose(/^基金筛选/);
    expect(screen.getByRole("heading", { name: "基金筛选" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Close picker" })).toBeNull();
    check(/基金 A/);
    click("加入输入框");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(editor);
    expect(api.getDraft()).toMatchObject([{ label: "基金 A" }]);
  });

  it("keeps an accessible name and lets a custom modal handle Escape before the host", async () => {
    const { editor } = await setup({
      validate: fundBinding.validate, prepareSubmit: fundBinding.prepareSubmit,
      pickerPresentation: { mode: "dialog", showHeader: false, showCloseButton: true },
      Picker: ({ cancel }: PickerProps) => (
        <header>
          <input aria-label="Filter" onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); } }}/>
          <button type="button" onClick={cancel}>Dismiss</button>
        </header>
      ),
    });
    choose(/^基金筛选/);
    const dialog = screen.getByRole("dialog", { name: "基金筛选" });
    expect(dialog.querySelectorAll("header")).toHaveLength(1);
    expect(screen.queryByRole("heading", { name: "基金筛选" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Close picker" })).toBeNull();
    fireEvent.keyDown(screen.getByLabelText("Filter"), { key: "Escape" });
    expect(screen.getByRole("dialog")).toBe(dialog);
    click("Dismiss");
    expect(document.activeElement).toBe(editor);
    choose(/^基金筛选/);
    fireEvent.keyDown(button("Dismiss"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each([
    ["above", 330, "above"], ["below", 330, "below"], ["auto", 565, "above"],
    ["above", 30, "below"], ["below", 650, "above"], ["auto", 30, "below"],
  ] as const)("places %s at y=%i on the %s side", async (placement, y, side) => {
    const { editor, api, send } = await setup({ ...fundBinding, pickerPresentation: { mode: "popover", placement } });
    const anchor = editor.closest("[data-menu]")!;
    vi.spyOn(anchor, "getBoundingClientRect").mockReturnValue(new DOMRect(100, y, 600, 100));
    choose(/^基金筛选/);
    const dialog = screen.getByRole("dialog");
    const input = screen.getByRole("searchbox");
    expect(dialog.dataset.placement).toBe(side);
    expect(dialog.style.top).toBe(`${side === "above" ? y - 8 : y + 108}px`);
    expect(document.activeElement).toBe(input);
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.keyDown(input, { key: "Escape", isComposing: true });
    expect(screen.getByRole("dialog")).toBe(dialog);
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(editor);
    expect(api.getDraft()).toEqual([]);
    expect(send).not.toHaveBeenCalled();
  });

  it("lets the plugin choose a side and a width wider than the input, without reopening on scroll", async () => {
    vi.stubGlobal("innerWidth", 1600);
    vi.stubGlobal("innerHeight", 900);
    const placement = vi.fn(({ above }: PickerSpace): PickerSide => above < 360 ? "below" : "above");
    const { editor } = await setup({ ...fundBinding, pickerPresentation: { mode: "popover", placement, width: 1200 } });
    const bounds = vi.spyOn(editor.closest("[data-menu]")!, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(620, 310, 420, 100));
    choose(/^基金筛选/);
    const dialog = screen.getByRole("dialog");
    expect(placement).toHaveBeenCalledWith({ above: 290, below: 470 });
    expect(dialog.dataset.placement).toBe("below");
    expect(dialog.style.width).toBe("1200px");
    expect(dialog.style.getPropertyValue("--picker-anchor-width")).toBe("420px");
    check(/基金 A/);
    placement.mockClear();
    fireEvent.scroll(screen.getByRole("searchbox"));
    expect(placement).not.toHaveBeenCalled();
    vi.spyOn(dialog, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 1200, 250));
    bounds.mockReturnValue(new DOMRect(620, 420, 420, 100));
    fireEvent.scroll(window);
    expect(dialog.style.left).toBe("388px");
    expect(dialog.dataset.placement).toBe("above");
    expect(screen.getByRole("dialog")).toBe(dialog);
    expect(screen.getByRole("checkbox", { name: /基金 A/, checked: true })).toBeTruthy();
  });

  it("honors a pinned side even when the built-in preference would flip", async () => {
    const { editor } = await setup({ ...fundBinding, pickerPresentation: { mode: "popover", placement: () => "above" } });
    vi.spyOn(editor.closest("[data-menu]")!, "getBoundingClientRect").mockReturnValue(new DOMRect(20, 160, 420, 80));
    choose(/^基金筛选/);
    const dialog = screen.getByRole("dialog");
    expect(dialog.dataset.placement).toBe("above");
    expect(dialog.style.getPropertyValue("--picker-available-height")).toBe("140px");
    expect(dialog.style.width).toBe("");
  });

  it("keeps the picker usable if a placement callback fails", async () => {
    const placement = () => { throw new Error("Unavailable layout"); };
    const { editor } = await setup({ ...fundBinding, pickerPresentation: { mode: "popover", placement } });
    vi.spyOn(editor.closest("[data-menu]")!, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 300, 90));
    choose(/^基金筛选/);
    expect(screen.getByRole("dialog").dataset.placement).toBe("below");
  });

  it("passes CSS widths through to dialogs, including plugins using the legacy wide preset", async () => {
    await setup({ ...fundBinding, pickerSize: "wide", pickerPresentation: { mode: "dialog", width: "80vw" } });
    choose(/^基金筛选/);
    expect(screen.getByRole("dialog").style.width).toBe("80vw");
  });

  it("follows the input, clamps to the viewport, and keeps the popover and its choices on narrow screens", async () => {
    const { editor, api } = await setup({ ...fundBinding, pickerPresentation: { mode: "popover", placement: "auto", width: 440 } });
    const bounds = vi.spyOn(editor.closest("[data-menu]")!, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(960, 520, 700, 120));
    choose(/^基金筛选/);
    check(/基金 A/);
    const dialog = screen.getByRole("dialog");
    vi.spyOn(dialog, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 440, 240));
    fireEvent.resize(window);
    expect(parseFloat(dialog.style.left) + 440).toBe(window.innerWidth - 12);
    bounds.mockReturnValue(new DOMRect(5, 70, 520, 120));
    fireEvent.scroll(window);
    expect(dialog.dataset.placement).toBe("below");
    expect(dialog.style.left).toBe("12px");
    vi.stubGlobal("innerWidth", 360);
    fireEvent.resize(window);
    expect(dialog.dataset.placement).toBe("below");
    expect(dialog.style.getPropertyValue("--picker-available-width")).toBe("336px");
    expect(dialog.style.width).toBe("440px");
    expect(dialog.style.top).toBe("198px");
    expect(screen.getByRole("dialog")).toBe(dialog);
    vi.stubGlobal("innerWidth", 840);
    fireEvent.resize(window);
    expect(dialog.dataset.placement).toBe("below");
    click("加入输入框");
    expect(api.getDraft()).toMatchObject([{ kind: "ref", value: { ids: ["F01"] } }]);
    expect(document.activeElement).toBe(editor);
    bounds.mockClear();
    fireEvent.scroll(window);
    expect(bounds).not.toHaveBeenCalled();
  });

  it("keeps clicks in the picker, including a React portal, away from the host focus handler", async () => {
    const { editor, api } = await setup({ ...fundBinding, pickerInteraction: "confirm", Picker: ({ confirm }) => (
      <div>
        <input aria-label="Filter"/>
        {createPortal(<button type="button" onClick={() => confirm({ label: "基金 A", value: { ids: ["F01"] } })}>
          Pick result
        </button>, document.body)}
      </div>
    ) });
    choose(/^基金筛选/);
    const dialog = screen.getByRole("dialog");
    const refocus = () => editor.focus();
    document.addEventListener("click", refocus);
    try {
      fireEvent.click(dialog);
      fireEvent.click(screen.getByLabelText("Filter"));
      expect(screen.getByRole("dialog")).toBe(dialog);
      const item = button("Pick result");
      fireEvent.pointerDown(item);
      act(() => item.focus());
      expect(screen.getByRole("dialog")).toBe(dialog);
      fireEvent.click(item);
      expect(api.getDraft()).toMatchObject([{ kind: "ref", label: "基金 A" }]);
      expect(screen.queryByRole("dialog")).toBeNull();
    } finally { document.removeEventListener("click", refocus); }
  });

  it("only closes a modal from its backdrop, not from its own unused space", async () => {
    await setup({ ...fundBinding, pickerPresentation: { mode: "dialog" } });
    choose(/^基金筛选/);
    const dialog = screen.getByRole("dialog");
    vi.spyOn(dialog, "getBoundingClientRect").mockReturnValue(new DOMRect(150, 150, 400, 250));
    fireEvent.click(dialog, { clientX: 160, clientY: 200 });
    expect(screen.getByRole("dialog")).toBe(dialog);
    fireEvent.click(dialog, { clientX: 10, clientY: 10 });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("cancels on outside pointer or focus, aborts the picker and ignores late results", async () => {
    const calls: PickerProps[] = [];
    const { api, editor } = await setup({ ...fundBinding,
      pickerInteraction: "confirm", Picker: (props) => { calls.push(props); return <input aria-label="筛选"/>; },
    });
    act(() => api.insertText("保留"));
    const outside = document.createElement("button");
    document.body.append(outside);
    try {
      choose(/^基金筛选/);
      const first = calls.at(-1)!;
      fireEvent.pointerDown(screen.getByLabelText("筛选"));
      expect(first.signal.aborted).toBe(false);
      fireEvent.pointerDown(outside);
      expect(first.signal.aborted).toBe(true);
      choose(/^基金筛选/);
      act(() => outside.focus());
      expect(calls.at(-1)!.signal.aborted).toBe(true);
      expect(document.activeElement).toBe(outside);
      expect(screen.queryByRole("dialog")).toBeNull();
      act(() => first.confirm({ label: "基金 A", value: { ids: ["F01"] } }));
      expect(editor.textContent).toBe("保留");
    } finally { outside.remove(); }
  });

  it("defaults to a dialog but preserves an explicit popover with little vertical room", async () => {
    const { editor, unmount } = await setup({ ...fundBinding, pickerPresentation: undefined });
    choose(/^基金筛选/);
    expect(screen.getByRole("dialog").dataset.placement).toBe("dialog");
    fireEvent.pointerDown(editor);
    expect(screen.getByRole("dialog")).toBeTruthy();
    unmount();
    vi.stubGlobal("innerHeight", 260);
    const next = await setup();
    vi.spyOn(next.editor.closest("[data-menu]")!, "getBoundingClientRect").mockReturnValue(new DOMRect(10, 80, 460, 80));
    choose(/^基金筛选/);
    const popover = screen.getByRole("dialog");
    expect(popover.dataset.placement).toBe("below");
    expect(popover.style.getPropertyValue("--picker-available-height")).toBe("120px");
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("plugin inline references", () => {
  it("treats a custom reference as one unit, supports undo and shares only checked content with history", async () => {
    const { editor, api, catalog, unregister } = await setup(fundBinding, {
      referenceClassName: "pdf",
      ReferenceContent: ({ label, surface, selected }) =>
        <strong data-surface={surface} data-selected={selected}>{label}</strong>,
    });
    const { editor: instance } = editor as HTMLElement & { editor: Editor };
    act(() => api.insertText("前"));
    choose(/^风险检查/);
    act(() => api.insertText("后"));
    const draft = api.getDraft();
    const history = render(<CommandMessageContent catalog={catalog} draft={draft} text="fallback"/>);
    const readOnly = history.container.querySelector(".pdf strong");
    expect(readOnly?.getAttribute("data-surface")).toBe("message");
    expect(history.container.querySelector("button")).toBeNull();
    await waitFor(() => expect(editor.querySelector(".pdf strong")?.getAttribute("data-surface")).toBe("editor"));
    expect(editor.querySelector("[data-command-ref] button")).toBeNull();
    expect(editor.querySelector(".pdf")?.closest('[contenteditable="false"]')).toBeTruthy();
    act(() => { instance.commands.setNodeSelection(2); });
    await waitFor(() => expect(editor.querySelector(".pdf strong")?.getAttribute("data-selected")).toBe("true"));
    fireEvent.keyDown(editor, { key: "Backspace", keyCode: 8 });
    expect(api.getDraft()).toEqual([{ kind: "text", text: "前后" }]);
    fireEvent.keyDown(editor, { key: "z", ctrlKey: true, code: "KeyZ" });
    expect(api.getDraft()).toEqual(draft);
    act(() => { instance.commands.setTextSelection(2); });
    fireEvent.keyDown(editor, { key: "Delete", keyCode: 46 });
    expect(api.getDraft()).toEqual([{ kind: "text", text: "前后" }]);
    expect(history.container.textContent).toBe("前风险检查后");
    act(() => unregister());
    expect(history.container.querySelector(".pdf")).toBeNull();
    expect(history.container.textContent).toBe("前风险检查后");
  });

  it("reopens a picker through nested content and separates visible text from the draft and request", async () => {
    const { api, editor, send, catalog } = await setup({
      ...fundBinding,
      ReferenceContent: ({ surface, label, value }) => (
        <em data-value={JSON.stringify(value)} data-surface={surface}>组合 · {label}</em>
      ),
    });
    act(() => api.insertText("比较"));
    choose(/^基金筛选/);
    check(/基金 B/);
    click("加入输入框");
    const draft = api.getDraft();
    const label = await screen.findByText("组合 · 基金 B");
    expect(label.getAttribute("data-value")).toBe('{"ids":["F02"]}');
    fireEvent.click(label);
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: /基金 B/ }).checked).toBe(true);
    check(/基金 A/);
    click("更新选择");
    await waitFor(() => expect(editor.textContent).toContain("组合 · 基金 B、基金 A"));
    expect(api.getDraft()[1]).toMatchObject({ ...draft[1], label: "基金 B、基金 A", value: { ids: ["F02", "F01"] } });
    click("Send");
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    const [sent, saved] = send.mock.calls[0]!;
    expect(JSON.stringify([sent, saved])).not.toContain("组合 ·");
    expect(sent.parts[1]).toMatchObject({ kind: "intent", args: { fundIds: ["F02", "F01"] } });
    const history = render(<CommandMessageContent catalog={catalog} draft={saved} text={sent.text}/>);
    expect(history.container.querySelector("em")?.dataset.surface).toBe("message");
    expect(history.container.querySelector("button")).toBeNull();
  });

  it("keeps the original label for legacy, mismatched and malformed snapshots", async () => {
    const custom = vi.fn(() => <strong>custom</strong>);
    const { catalog } = await setup({ ...fundBinding, ReferenceContent: custom });
    const legacy = { kind: "ref" as const, refId: "1", label: "原始标签" };
    const current = { ...legacy, pluginId: "research", commandId: "screen", revision: 7 };
    const draft = [
      legacy, { ...current, refId: "2", value: { ids: ["missing"] } },
      { ...current, refId: "3", value: { ids: ["F01"] }, revision: 8 },
    ];
    const history = render(<CommandMessageContent catalog={catalog} text="fallback" draft={draft}/>);
    expect(history.container.textContent).toBe("原始标签".repeat(3));
    expect(custom).not.toHaveBeenCalled();
  });

  it("isolates a failing renderer from the editor and other references", async () => {
    const { api, catalog, editor } = await setup(fundBinding, {
      ReferenceContent: () => { throw new Error("Broken renderer"); },
    });
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    choose(/^风险检查/);
    await waitFor(() => expect(editor.textContent).toBe("风险检查"));
    act(() => api.insertText("继续输入"));
    const history = render(<CommandMessageContent catalog={catalog} text="" draft={api.getDraft()}/>);
    expect(history.container.textContent).toBe("风险检查继续输入");
    expect(editor.textContent).toBe("风险检查继续输入");
    expect(consoleError).toHaveBeenCalled();
  });
});
