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

async function setup(pickerPresentation: PickerPresentation, live = false) {
  const catalog = new CommandCatalog();
  let confirm!: PickerProps;
  let instant!: LivePickerProps;
  const validate = (value: unknown) => typeof value === "string";
  const unregister = catalog.register(manifest, { pick: live ? {
    pickerPresentation, pickerInteraction: "live", validate,
    Picker: (props: LivePickerProps) => {
      instant = props;
      return <button type="button" onClick={props.close}>Done</button>;
    },
  } : {
    pickerPresentation, validate,
    Picker: (props: PickerProps) => {
      confirm = props;
      return <>
        <input aria-label="Query"/>
        <button type="button" onClick={() => props.confirm({ kind: "text", text: "hello" })}>Write</button>
        <button type="button" onClick={props.close}>Done</button>
      </>;
    },
  } });
  const ref = createRef<ComposerApi>();
  const app = (disabled = false) => <StrictMode>
    <CommandComposer ref={ref} catalog={catalog} disabled={disabled}/>
    <button type="button">Outside</button>
  </StrictMode>;
  const view = render(app());
  const editor = await screen.findByRole("textbox", { name: "Message" });
  const api = ref.current!;
  const open = () => act(() => { expect(api.invokeCommand(key)).toBe(true); });
  open();
  return { api, editor, open, unregister, disable: () => view.rerender(app(true)), unmount: view.unmount,
    get confirm() { return confirm; }, get instant() { return instant; } };
}

describe("picker dismissal", () => {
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
