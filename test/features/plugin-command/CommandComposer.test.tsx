// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRef, StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommandCatalog } from "../../../src/features/plugin-command/catalog";
import { CommandComposer } from "../../../src/features/plugin-command/composer/CommandComposer";
import type {
  CommandBinding, CommandDraft, CommandSubmission, ComposerApi, PickerProps, Prepared,
} from "../../../src/features/plugin-command/contract";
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
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function button(name: string | RegExp) { return screen.getByRole("button", { name }); }
function click(name: string | RegExp) { fireEvent.click(button(name)); }
function choose(name: RegExp) {
  click(/全部工具/);
  fireEvent.click(screen.getByRole("option", { name }));
}
function check(name: RegExp) { fireEvent.click(screen.getByRole("checkbox", { name })); }
async function setup(binding: CommandBinding = fundBinding) {
  const send = vi.fn<(data: CommandSubmission, draft: CommandDraft) => void>();
  const compact = vi.fn(() => "已切换");
  const catalog = new CommandCatalog({ internal: [{
    manifest: { id: "host", name: "系统", revision: 1, resources: {},
      commands: [{ id: "compact", name: "紧凑模式", select: "action" }] },
    bindings: { compact: { run: compact } },
  }] });
  const unregister = catalog.register(research, { screen: binding });
  const ref = createRef<ComposerApi>();
  const result = render(<StrictMode><CommandComposer ref={ref} onSend={send} catalog={catalog}/></StrictMode>);
  const editor = await screen.findByRole("textbox", { name: /消息输入/ });
  const api = ref.current!;
  return { ...result, editor, api, catalog, unregister, send, compact };
}

describe("standalone CommandComposer", () => {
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
    expect(editor.textContent).toContain("风险检查");
    click("发送 ↑");
    expect((await screen.findByRole("alert")).textContent).toMatch(/Enter a question/);
    act(() => api.insertText(" 对比 "));
    choose(/^基金筛选/);
    check(/基金 A/);
    expect(api.getDraft()).toHaveLength(2);
    click("取消");
    expect(api.getDraft()).toHaveLength(2);
    choose(/^基金筛选/);
    check(/基金 A/);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "F02" } });
    check(/基金 B/);
    click("加入输入框");
    const before = api.getDraft()[2]!;
    expect(before).toMatchObject({ kind: "ref", value: { ids: ["F01", "F02"] } });
    click(/编辑基金 A/);
    check(/基金 A/);
    check(/基金 C/);
    click("更新选择");
    expect(api.getDraft()[2]).toMatchObject({ refId: before.kind === "ref" && before.refId, value: { ids: ["F02", "F03"] } });
    choose(/^基金筛选/);
    check(/基金 A/);
    click("加入输入框");
    click("移除基金 A");
    expect(prepare).not.toHaveBeenCalled();
    click("发送 ↑");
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
    await screen.findByText(/没有匹配/);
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

  it("keeps the exact document after a failed preparation and ignores stale/duplicate confirms", async () => {
    const calls: PickerProps[] = [];
    const prepare = vi.fn().mockResolvedValueOnce({ kind: "text", text: "ok" }).mockResolvedValueOnce({ kind: "error", message: "需要重选" });
    const { api, send, unmount } = await setup({ ...fundBinding, prepareSubmit: prepare,
      Picker: (props) => { calls.push(props); return <p>测试</p>; },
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
    click("发送 ↑");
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
    act(() => api.insertText("补充"));
    await act(async () => resolve({ kind: "text", text: "旧结果" }));
    expect(send).not.toHaveBeenCalled();
    expect(editor.textContent).toContain("提问补充");
    act(() => unregister());
    click("发送 ↑");
    await screen.findByText(/command is disabled/);
    expect(send).not.toHaveBeenCalled();
    click("移除基金 B");
    click("发送 ↑");
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(send.mock.calls[0]![0].text).toBe("提问补充");
  });
});
