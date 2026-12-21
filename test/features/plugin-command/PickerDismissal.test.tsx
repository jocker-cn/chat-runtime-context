// @vitest-environment jsdom
import { createRef, StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CommandCatalog, CommandComposer, type ComposerApi, type LivePickerProps, type PickerProps,
  type PickerPresentation, type PluginManifest,
} from "../../../src/features/plugin-command";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const manifest: PluginManifest = {
  id: "tools", name: "Tools", revision: 1, resources: { choices: { type: "local", target: "test" } },
  commands: [{ id: "pick", resource: "choices", name: "Picker", select: "picker", submit: "text", editable: true }],
};
const key = { pluginId: "tools", commandId: "pick", revision: 1 };
const manual = { mode: "popover", placement: "above", dismissMode: "manual" } as const;
const label = { label: "A", value: "a" };
const button = (name: string) => screen.getByRole("button", { name });
const dialog = () => screen.queryByRole("dialog");
const escape = (node: Element) => fireEvent.keyDown(node, { key: "Escape" });

async function setup(pickerPresentation: PickerPresentation, live = false, status?: { onDismiss(): void }) {
  const catalog = new CommandCatalog();
  let confirm!: PickerProps;
  let instant!: LivePickerProps;
  const validate = (value: unknown) => typeof value === "string";
  const unregister = catalog.register(manifest, { pick: live ? {
    pickerPresentation, pickerInteraction: "live", status, validate,
    Picker: (props: LivePickerProps) => {
      instant = props;
      return <button type="button" onClick={props.close}>Done</button>;
    },
  } : {
    pickerPresentation, status, validate,
    Picker: (props: PickerProps) => {
      confirm = props;
      return <>
        <input aria-label="Query"/>
        <button type="button" onClick={() => props.confirm({ kind: "text", text: "hello" })}>Write</button>
        <button type="button" onClick={props.close}>Done</button>
      </>;
    },
  } });
  const send = vi.fn();
  const ref = createRef<ComposerApi>();
  const app = (disabled = false) => <StrictMode>
    <CommandComposer ref={ref} catalog={catalog} disabled={disabled} onSend={send}/>
    <button type="button">Outside</button>
  </StrictMode>;
  const view = render(app());
  const editor = await screen.findByRole("textbox", { name: "Message" });
  const api = ref.current!;
  const open = () => act(() => { expect(api.invokeCommand(key)).toBe(true); });
  open();
  return { api, editor, open, send, unregister, disable: () => view.rerender(app(true)), unmount: view.unmount,
    get confirm() { return confirm; }, get instant() { return instant; } };
}

describe("picker dismissal", () => {
  it("sends live choices, clears the draft once and keeps the picker usable", async () => {
    const s = await setup(manual, true);
    const panel = dialog();
    const send = button("Send") as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    act(() => { s.instant.insertText("Review "); s.instant.syncChoices([{ key: "a", ...label }]); });
    expect(send.disabled).toBe(false);
    await act(async () => { fireEvent.click(send); });
    expect(s.send).toHaveBeenCalledOnce();
    expect(s.send.mock.calls[0][1]).toMatchObject([{ text: "Review " }, label]);
    expect(s.api.getDraft()).toEqual([]);
    expect(s.instant.choices).toEqual([]);
    expect(send.disabled).toBe(true);
    expect(dialog()).toBe(panel);
    act(() => { expect(s.instant.syncChoices([{ key: "b", label: "B", value: "b" }])).toBe(true); });
    expect(s.api.getDraft()).toMatchObject([{ label: "B" }]);
  });

  it("retains the open picker and draft after a failed Enter send, then clears on retry", async () => {
    const s = await setup(manual);
    const panel = dialog();
    fireEvent.click(button("Write"));
    s.send.mockRejectedValueOnce(new Error("Offline"));
    const enter = () => act(async () => { fireEvent.keyDown(s.editor, { key: "Enter" }); });
    await enter();
    expect(s.api.getDraft()).toEqual([{ kind: "text", text: "hello" }]);
    expect(dialog()).toBe(panel);
    await enter();
    expect(s.send).toHaveBeenCalledTimes(2);
    expect(s.send.mock.calls[1][0]).toEqual(s.send.mock.calls[0][0]);
    expect(s.api.getDraft()).toEqual([]);
    expect(dialog()).toBe(panel);
  });

  it("preserves outside focus when a pending picker finishes", async () => {
    const s = await setup(manual);
    const outside = button("Outside");
    act(() => outside.focus());
    await act(async () => {
      await Promise.resolve();
      expect(s.confirm.confirm(label, { close: true })).toBe(true);
    });
    expect(dialog()).toBeNull();
    expect(s.api.getDraft()).toMatchObject([label]);
    expect(document.activeElement).toBe(outside);
  });

  it("rejects non-cloneable status data without losing the last valid state", async () => {
    const s = await setup(manual, false, { onDismiss: vi.fn() });
    act(() => { expect(s.confirm.setStatus({ label: "Original" })).toBe(true); });
    const wrapped = new Proxy({ id: "A" }, {});
    expect(s.confirm.setStatus({ label: "Invalid", value: wrapped })).toBe(false);
    expect(s.confirm.status).toEqual({ label: "Original" });
    expect(dialog()).toBeTruthy();
  });

  it("rejects a picker status update from the abort callback during unmount", async () => {
    const s = await setup(manual, false, { onDismiss: vi.fn() });
    const picker = s.confirm;
    const results: boolean[] = [];
    picker.signal.addEventListener("abort", () => results.push(picker.setStatus({ label: "Late" })));
    s.unmount();
    expect(results).toEqual([false]);
  });

  it.each([false, true])("manages status without changing the draft or leaking callbacks, live=%s", async live => {
    const onDismiss = vi.fn();
    const s = await setup(manual, live, { onDismiss });
    const current = () => live ? s.instant : s.confirm;
    const initial = current();
    const data = { label: "Selected", value: { id: 3 } };
    act(() => { expect(initial.setStatus(data)).toBe(true); });
    data.value.id = 8;
    expect(current().status?.value).toEqual({ id: 3 });
    expect(screen.getByRole("status").textContent).toBe("Selected");
    expect(s.api.getDraft()).toEqual([]);
    act(() => initial.close());
    s.open();
    expect(initial.clearStatus()).toBe(false);
    expect(initial.setStatus(data)).toBe(false);
    expect(current().status?.value).toEqual({ id: 3 });
    act(() => { expect(current().clearStatus()).toBe(true); });
    expect(onDismiss).not.toHaveBeenCalled();
    expect(current().status).toBeUndefined();
    expect(screen.queryByRole("status")).toBeNull();
    act(() => { expect(current().setStatus(data)).toBe(true); });
    fireEvent.click(button("Dismiss Selected"));
    expect(current().status).toBeUndefined();
    expect(onDismiss).toHaveBeenCalledOnce();
    expect(s.api.getDraft()).toEqual([]);
  });

  it("reports rejected and successful live writes without closing on failure", async () => {
    const s = await setup(manual, true);
    const picker = s.instant;
    const choice = { key: "one", ...label };
    expect(picker.setStatus({ label: "Not enabled" })).toBe(false);
    act(() => { expect(picker.syncChoices([choice, choice])).toBe(false); });
    expect(s.api.getDraft()).toEqual([]);
    expect(screen.getByRole("alert")).toBeTruthy();
    act(() => { expect(picker.syncChoices([choice])).toBe(true); });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(s.api.getDraft()).toMatchObject([label]);
    expect(dialog()).toBeTruthy();
    act(() => picker.close());
    expect(picker.syncChoices([])).toBe(false);
  });

  it("guards all host insert methods while the picker owns the edit", async () => {
    const s = await setup(manual);
    expect(s.api.insert({ format: "text", value: "ignored" })).toBe(false);
    expect(() => s.api.insertReference(key, label)).toThrow(/Finish the current edit/);
    expect(() => s.api.insertReferences(key, [label])).toThrow(/Finish the current edit/);
    expect(s.api.getDraft()).toEqual([]);
    const original = s.confirm;
    act(() => { expect(original.confirm({ ...label, value: 1 })).toBe(false); });
    act(() => { expect(original.confirm(label, { close: true })).toBe(true); });
    expect(original.confirm(label)).toBe(false);
    expect(s.api.getDraft()).toMatchObject([label]);
  });

  it("keeps the default popover when a title or blank click causes the host to refocus the editor", async () => {
    const s = await setup({ mode: "popover", placement: "above" });
    const original = dialog()!;
    const field = screen.getByLabelText("Query");
    const heading = screen.getByRole("heading", { name: "Picker" });
    for (const target of [heading, original]) {
      act(() => field.focus());
      field.addEventListener("blur", () => s.editor.focus(), { once: true });
      fireEvent.pointerDown(target);
      expect(fireEvent.mouseDown(target)).toBe(true);
      act(() => field.blur());
      expect(document.activeElement).toBe(s.editor);
      fireEvent.pointerUp(target);
      fireEvent.click(target);
      expect(dialog()).toBe(original);
    }
    fireEvent.keyDown(s.editor, { key: "Tab" });
    act(() => button("Outside").focus());
    expect(dialog()).toBeNull();
  });

  it("ignores host capture on the title but still closes on a real outside pointer", async () => {
    const s = await setup({ mode: "popover", placement: "above" });
    const original = dialog()!;
    document.addEventListener("pointerdown", () => s.editor.focus(), { capture: true, once: true });
    fireEvent.pointerDown(screen.getByRole("heading", { name: "Picker" }));
    expect(dialog()).toBe(original);
    fireEvent.pointerDown(button("Outside"));
    expect(dialog()).toBeNull();
  });

  it("preserves a manual popover on outside pointer, external focus, editor Escape and repeated confirmations", async () => {
    const s = await setup(manual);
    const original = dialog()!;
    const old = s.confirm;
    expect(screen.queryByRole("button", { name: "Close picker" })).toBeNull();
    fireEvent.pointerDown(button("Outside"));
    act(() => button("Outside").focus());
    expect(document.activeElement).toBe(button("Outside"));
    fireEvent.pointerDown(s.editor);
    act(() => s.editor.focus());
    escape(s.editor);
    escape(original);
    expect(dialog()).toBe(original);
    const write = button("Write");
    act(() => write.focus());
    fireEvent.click(write);
    fireEvent.click(write);
    expect(document.activeElement).toBe(write);
    expect(s.api.getDraft()).toEqual([{ kind: "text", text: "hello hello" }]);
    expect(old.signal.aborted).toBe(false);
    fireEvent.click(button("Done"));
    expect(dialog()).toBeNull();
    expect(old.signal.aborted).toBe(true);
    expect(document.activeElement).toBe(s.editor);
    s.open();
    act(() => { old.close(); old.cancel(); old.confirm(label, { close: true }); });
    expect(dialog()).toBeTruthy();
    act(() => s.confirm.cancel());
    expect(dialog()).toBeNull();
  });

  it("ignores the backdrop and native cancel while keeping live changes until explicit dismissal", async () => {
    const s = await setup({ mode: "dialog", dismissMode: "manual" }, true);
    const original = dialog()!;
    const { signal } = s.instant;
    vi.spyOn(original, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 120, 250, 280));
    fireEvent.click(original, { clientX: 20, clientY: 25 });
    const event = new Event("cancel", { cancelable: true });
    fireEvent(original, event);
    expect(event.defaultPrevented).toBe(true);
    escape(button("Done"));
    act(() => s.instant.syncChoices([{ ...label, key: "a" }]));
    expect(dialog()).toBe(original);
    expect(signal.aborted).toBe(false);
    fireEvent.click(button("Done"));
    expect(signal.aborted).toBe(true);
    expect(dialog()).toBeNull();
    expect(s.api.getDraft()).toMatchObject([{ label: "A" }]);
  });

  it("only closes on successful save and keeps a reselected reference in place", async () => {
    const s = await setup({ mode: "dialog", dismissMode: "manual", showHeader: false });
    act(() => s.confirm.confirm({ label: "Invalid", value: 42 }, { close: true }));
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(dialog()).toBeTruthy();
    act(() => s.confirm.confirm(label));
    expect(screen.queryByRole("alert")).toBeNull();
    const original = s.api.getDraft()[0]!;
    if (original.kind !== "ref") { throw new Error("Expected a reference."); }
    act(() => s.confirm.close());
    act(() => { expect(s.api.editReference(original.refId)).toBe(true); });
    act(() => s.confirm.confirm({ label: "B", value: "b" }));
    expect(dialog()).toBeTruthy();
    act(() => s.confirm.confirm({ label: "C", value: "c" }, { close: true }));
    expect(dialog()).toBeNull();
    expect(s.api.getDraft()).toMatchObject([{ refId: original.refId, label: "C" }]);
  });

  it("supports an explicit close button and keeps auto confirmation compatible", async () => {
    const s = await setup({ ...manual, showCloseButton: true });
    fireEvent.click(button("Close picker"));
    expect(dialog()).toBeNull();
    s.unmount();
    const auto = await setup({ ...manual, dismissMode: "auto" });
    expect(button("Close picker")).toBeTruthy();
    act(() => auto.confirm.confirm(label, { close: false }));
    expect(dialog()).toBeTruthy();
    fireEvent.click(button("Write"));
    expect(dialog()).toBeNull();
    auto.open();
    fireEvent.pointerDown(document.body);
    expect(dialog()).toBeNull();
  });

  it.each(["disable", "unregister", "unmount"] as const)("still aborts a manual session on %s", async reason => {
    const s = await setup(manual);
    const current = s.confirm;
    act(() => { s[reason](); });
    expect(current.signal.aborted).toBe(true);
    expect(dialog()).toBeNull();
    expect(current.insertText("late")).toBe(false);
  });
});
