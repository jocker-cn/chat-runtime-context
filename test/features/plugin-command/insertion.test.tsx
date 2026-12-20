// @vitest-environment jsdom
import { createRef, StrictMode } from "react";
import type { Editor } from "@tiptap/core";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CommandCatalog, CommandComposer, CommandMessageContent, defineFormat, prepareSubmission,
  type ComposerApi, type LivePickerProps, type Insert, type PluginManifest, type InsertRequest,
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

const manifest: PluginManifest = {
  id: "test", name: "Tools", revision: 1, resources: { data: { type: "local", target: "items" } },
  commands: [
    { id: "choose", resource: "data", name: "Choose", select: "picker", submit: "text", editable: true },
    { id: "action", name: "Action", select: "action" },
  ],
};
const key = { pluginId: "test", revision: 1, commandId: "choose" };
const a = { label: "A", value: 1, key: "a" };
const b = { label: "B", value: 2, key: "b" };
const formula = defineFormat<{ expression: string }>({
  id: "demo.formula", version: 1,
  toContent: value => ({ type: "text", text: value.expression, marks: [{ type: "code" }] }),
  toText: content => `[formula:${content.text}]`,
});
const snippet = { format: "codeBlock", value: { language: "ts", code: "x = 1" } };

async function setup(allowEditorInteraction = true) {
  const catalog = new CommandCatalog();
  let picker!: LivePickerProps;
  let action!: Insert;
  const unregister = catalog.register(manifest, {
    choose: {
      pickerInteraction: "live", validate: value => typeof value === "number",
      pickerPresentation: { mode: "popover", placement: "above", allowEditorInteraction },
      Picker: props => { picker = props; return <button onClick={props.close}>Done</button>; },
    },
    action: { run: props => { action = props.insert; action({ format: "text", value: "ok" }); } },
  }, [formula]);
  const ref = createRef<ComposerApi>();
  const send = vi.fn();
  render(<StrictMode><CommandComposer ref={ref} onSend={send} catalog={catalog}/></StrictMode>);
  const field = await screen.findByRole("textbox") as HTMLElement & { editor: Editor };
  const api = ref.current!;
  const move = (pos: number | { from: number; to: number }) => act(() => { field.editor.commands.setTextSelection(pos); });
  const insert = (request: InsertRequest) => act(() => { expect(api.insert(request)).toBe(true); });
  const open = () => act(() => { expect(api.invokeCommand(key)).toBe(true); });
  return { field, api, insert, move, open, catalog, send, unregister, get picker() { return picker; }, get action() { return action; } };
}

describe("composer insertion", () => {
  it("keeps focus in the next control when a previous send completes", async () => {
    const s = await setup();
    let complete!: () => void;
    const pending = new Promise<void>(resolve => { complete = resolve; });
    s.send.mockReturnValueOnce(pending);
    s.insert({ format: "text", value: "Submit" });
    const next = render(<input aria-label="Next task"/>).getByLabelText("Next task");
    fireEvent.keyDown(s.field, { key: "Enter" });
    await waitFor(() => expect(s.send).toHaveBeenCalledOnce());
    act(() => next.focus());
    await act(async () => { complete(); await pending; });
    expect(s.api.getDraft()).toEqual([]);
    expect(document.activeElement).toBe(next);
  });

  it("does not steal focus when an async action writes and finishes after the user moves away", async () => {
    const s = await setup();
    const { getByRole } = render(<button>Other control</button>);
    const outside = getByRole("button", { name: "Other control" });
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    const command = { ...key, pluginId: "background", commandId: "action" };
    act(() => {
      s.catalog.register({ ...manifest, id: command.pluginId, commands: [manifest.commands[1]!] }, {
        action: { run: async ({ insert }) => { await pending; insert({ format: "text", value: "Done" }); } },
      });
      s.field.focus();
      expect(s.api.invokeCommand(command)).toBe(true);
      outside.focus();
    });
    await act(async () => { finish(); await pending; });
    expect(s.api.getDraft()).toEqual([{ kind: "text", text: "Done" }]);
    expect(document.activeElement).toBe(outside);
  });

  it("keeps group placement by default, follows a moved cursor when requested and removes only deselected references", async () => {
    const s = await setup();
    s.insert({ format: "text", value: "one two" });
    s.move(5);
    s.open();
    act(() => s.picker.syncChoices([a]));
    fireEvent.pointerDown(s.field);
    act(() => { s.field.focus(); });
    s.move(1);
    expect(screen.getByRole("dialog")).toBeTruthy();
    act(() => s.picker.syncChoices([a, b]));
    await waitFor(() => expect(s.field.textContent).toBe("one ABtwo"));
    act(() => s.picker.syncChoices([a]));
    s.move(1);
    act(() => s.picker.syncChoices([a, b], { at: "cursor", suffix: " " }));
    await waitFor(() => expect(s.field.textContent).toBe("B one Atwo"));
    act(() => s.picker.syncChoices([a], { at: "cursor" }));
    await waitFor(() => expect(s.field.textContent).toBe("one Atwo"));
    fireEvent.keyDown(s.field, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("retains legacy outside dismissal and invalidates stale handles", async () => {
    const s = await setup(false);
    s.open();
    const stale = s.picker.insert;
    fireEvent.pointerDown(s.field);
    expect(screen.queryByRole("dialog")).toBeNull();
    s.open();
    expect(stale(snippet)).toBe(false);
    expect(s.api.getDraft()).toEqual([]);
  });

  it("keeps trigger separate from cursor and respects selection, start and end", async () => {
    const s = await setup();
    s.insert({ format: "text", value: "ab" });
    s.move(2);
    s.open();
    s.move(3);
    act(() => {
      s.picker.insert({ format: "text", value: "c" });
      s.picker.insert({ at: "trigger", format: "text", value: "-" });
      s.picker.insert({ at: "start", format: "text", value: "[" });
      s.picker.insert({ at: "end", format: "text", value: "]" });
    });
    expect(s.field.textContent).toBe("[a-bc]");
    s.move({ from: 3, to: 5 });
    act(() => { s.picker.insert({ at: "selection", format: "text", value: "!" }); });
    expect(s.field.textContent).toBe("[a!c]");
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("edits native code at the latest caret, restores the snapshot and sends only the new Markdown", async () => {
    const s = await setup();
    s.insert({ format: "text", value: "ab" });
    s.open();
    s.move(2);
    act(() => { expect(s.picker.insert(snippet)).toBe(true); });
    expect(s.field.querySelector("pre code")?.textContent).toBe("x = 1");
    expect(s.field.editor.isActive("codeBlock")).toBe(true);
    act(() => s.picker.close());
    act(() => { s.field.editor.commands.insertContent("2"); });
    fireEvent.keyDown(s.field, { key: "Enter", code: "Enter", keyCode: 13 });
    expect(s.send).not.toHaveBeenCalled();
    s.insert({ format: "text", value: "  @choose" });
    expect(screen.queryByRole("listbox")).toBeNull();
    const draft = s.api.getDraft();
    expect(draft).toMatchObject([{ text: "a\n" }, { kind: "formatted", format: "codeBlock",
      content: { text: "x = 12\n  @choose", language: "ts" } }, { text: "\nb" }]);
    act(() => s.api.restoreDraft(draft));
    expect(s.api.getDraft()).toEqual(draft);
    const message = render(<CommandMessageContent draft={draft} catalog={s.catalog} text="fallback"/>);
    expect(message.container.querySelector("pre code")?.textContent).toBe("x = 12\n  @choose");
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(s.send).toHaveBeenCalledOnce());
    const text = "a\n```ts\nx = 12\n  @choose\n```\nb";
    expect(s.send.mock.calls[0][0]).toMatchObject({ text, parts: [{ kind: "text", text }] });
  });

  it("exposes the same styling hooks in the editor and the sent message", async () => {
    const s = await setup();
    s.insert({ format: "inlineCode", value: "one" });
    s.insert({ format: "demo.formula", value: { expression: "PE" } });
    s.insert(snippet);
    const message = render(<CommandMessageContent draft={s.api.getDraft()} catalog={s.catalog} text="fallback"/>);
    const surfaces = [s.field, message.container.querySelector('[data-command-surface="message"]')!];
    expect(s.field.getAttribute("data-command-surface")).toBe("editor");
    for (const surface of surfaces) {
      expect(surface.querySelector('code[data-command-format="inlineCode"]')?.textContent).toBe("one");
      expect(surface.querySelector('code[data-command-format="demo.formula"]')?.textContent).toBe("PE");
      expect(surface.querySelector('pre[data-command-format="codeBlock"] code')?.textContent).toBe("x = 1");
    }
  });

  it("supports empty documents, content after code and undo", async () => {
    const s = await setup();
    s.insert(snippet);
    s.insert({ format: "text", at: "end", value: "after" });
    s.insert({ format: "text", at: "start", value: "before" });
    const draft = s.api.getDraft();
    expect(draft).toMatchObject([{ text: "before\n" }, { format: "codeBlock" }, { text: "\nafter" }]);
    act(() => { s.field.editor.commands.undo(); });
    expect(s.api.getDraft()).toEqual(draft.slice(1));
  });

  it("serializes an edited custom format and falls back to plain text when it disappears", async () => {
    const s = await setup();
    s.insert({ format: "demo.formula", value: { expression: "PE" } });
    s.move(2);
    act(() => { s.field.editor.commands.insertContent("X"); });
    const draft = s.api.getDraft();
    expect(s.field.querySelector("code")?.textContent).toBe("PXE");
    expect((await prepareSubmission(s.catalog, draft, new AbortController().signal)).text).toBe("[formula:PXE]");
    act(() => s.unregister());
    act(() => s.api.restoreDraft(draft));
    expect(s.api.getDraft()).toEqual([{ kind: "text", text: "PXE" }]);
    expect((await prepareSubmission(s.catalog, draft, new AbortController().signal)).text).toBe("PXE");
  });

  it("guards action lifetime and validates reference ownership before editing", async () => {
    const s = await setup();
    await act(async () => { s.api.invokeCommand({ ...key, commandId: "action" }); });
    expect(s.action(snippet)).toBe(false);
    expect(s.field.textContent).toBe("ok");
    s.insert({ format: "reference", key, value: a, suffix: " " });
    expect(s.api.getDraft()).toMatchObject([{ text: "ok" }, { kind: "ref", label: "A" }, { text: " " }]);
    const draft = s.api.getDraft();
    act(() => { expect(s.api.insert({ format: "reference", key, value: { label: "bad", value: false } })).toBe(false); });
    act(() => { expect(s.api.insert({ format: "missing", value: 0 })).toBe(false); });
    expect(s.api.getDraft()).toEqual(draft);
  });

  it("keeps a picker open after replacing an empty paragraph or the trigger itself", async () => {
    const s = await setup();
    s.open();
    act(() => { expect(s.picker.insert(snippet)).toBe(true); });
    expect(screen.getByRole("dialog")).toBeTruthy();
    act(() => { expect(s.picker.insert({ format: "text", value: "!" })).toBe(true); });
    expect(s.field.textContent).toBe("x = 1!");
  });

  it("places new choices at a selection without moving existing ones and preserves undo", async () => {
    const s = await setup();
    s.insert({ format: "text", value: "abc" });
    s.move(2);
    s.open();
    s.move({ from: 2, to: 3 });
    act(() => s.picker.syncChoices([a], { at: "selection" }));
    expect(s.api.getDraft()).toMatchObject([{ text: "a" }, { label: "A" }, { text: "c" }]);
    expect(screen.getByRole("dialog")).toBeTruthy();
    act(() => s.picker.syncChoices([a, b], { at: "end" }));
    expect(s.api.getDraft()).toMatchObject([{ text: "a" }, { label: "A" }, { text: "c" }, { label: "B" }]);
    act(() => { s.field.editor.commands.undo(); });
    expect(s.api.getDraft()).toMatchObject([{ text: "a" }, { label: "A" }, { text: "c" }]);
  });

  it("round trips inline styles and escapes nested fences without injecting format metadata", async () => {
    const s = await setup();
    const bold = defineFormat<string>({
      id: "bold", version: 1,
      toContent: text => ({ type: "text", text, marks: [{ type: "bold" }] }),
      toText: ({ text }) => "**" + text + "**",
    });
    const plugin = { id: "styles", revision: 1, name: "Styles", resources: {}, commands: [] };
    act(() => { s.catalog.register(plugin, {}, [bold]); });
    s.insert({ format: "bold", value: "value" });
    s.insert({ format: "inlineCode", value: "a`b" });
    s.insert({ format: "codeBlock", value: { code: "```" } });
    const draft = s.api.getDraft();
    act(() => s.api.restoreDraft(draft));
    expect(s.api.getDraft()).toEqual(draft);
    expect(s.field.querySelector("strong")?.textContent).toBe("value");
    const sent = await prepareSubmission(s.catalog, draft, new AbortController().signal);
    expect(sent.parts).toEqual([{ kind: "text", text: "**value**``a`b``\n````\n```\n````" }]);
    expect(() => s.catalog.register({ ...plugin, id: "other" }, {}, [bold])).toThrow(/registered/);
  });

  it("does not let a pending action write into a restored draft", async () => {
    const s = await setup();
    let finish!: () => void;
    let delayed!: Insert;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    act(() => {
      s.catalog.register({ ...manifest, id: "async", commands: [manifest.commands[1]] }, {
        action: { run: ({ insert }) => { delayed = insert; return pending; } },
      });
      s.api.invokeCommand({ ...key, pluginId: "async", commandId: "action" });
      s.api.restoreDraft([{ kind: "text", text: "restored" }]);
    });
    expect(delayed(snippet)).toBe(false);
    await act(async () => { finish(); await pending; });
    expect(s.field.textContent).toBe("restored");
  });
});
