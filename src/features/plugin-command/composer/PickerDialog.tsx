import { Component, useCallback, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { RegisteredCommand } from "../catalog";
import type { LiveSelection } from "./livePicker";
import type { CommandReference, LivePickerProps, PickerProps as PluginPickerProps } from "../contract";
import { openPicker } from "./pickerPosition";
import styles from "./Composer.module.css";
import frame from "./Picker.module.css";

export interface PickerSession extends Pick<PluginPickerProps, "setStatus" | "clearStatus"> {
  entry: RegisteredCommand;
  controller: AbortController;
  anchor: number;
  manualDismiss: boolean;
  trigger: number;
  previous?: CommandReference;
  live?: LiveSelection;
}

interface PickerProps {
  anchor: HTMLElement;
  session: PickerSession;
  status: PluginPickerProps["status"];
  error?: string;
  insert: LivePickerProps["insert"];
  insertText(text: string): boolean;
  confirm: PluginPickerProps["confirm"];
  syncChoices: LivePickerProps["syncChoices"];
  cancel(restoreFocus?: boolean): void;
}

function clickedBackdrop(event: MouseEvent<HTMLDialogElement>) {
  const dialog = event.currentTarget;
  if (event.target !== dialog || dialog.dataset.placement !== "dialog") { return false; }
  const { left, top, right, bottom } = dialog.getBoundingClientRect();
  return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
}

export function PickerDialog({ anchor, session, status, error, insert, insertText, confirm, syncChoices, cancel }: PickerProps) {
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const { entry, previous, controller, manualDismiss } = session;
  const { pickerPresentation, pickerSize, pickerInteraction, Picker } = entry.binding;
  const { showHeader = true, showCloseButton = !manualDismiss, unstyled, className, style } = pickerPresentation ?? {};
  const width = pickerPresentation?.width ?? style?.width ?? (pickerSize === "wide" ? "var(--picker-anchor-width, 100%)" : undefined);
  const floating = pickerPresentation?.mode === "popover" && frame.popover;
  const classes = [unstyled ? frame.plain : styles.dialog, floating, className].filter(Boolean).join(" ");
  const owner = anchor.closest('dialog[open], [role="dialog"], [role="alertdialog"]') ?? anchor.ownerDocument.body;
  const nativeLayer = typeof anchor.showPopover === "function";
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const getPopupContainer = useCallback(() => container!, [container]);
  const close = () => cancel();
  const escape = () => { if (!manualDismiss) { close(); } };
  const snapshot = useMemo(() => structuredClone(status), [status]);
  const controls = {
    signal: controller.signal, getPopupContainer, insert, insertText, close,
    status: snapshot, setStatus: session.setStatus, clearStatus: session.clearStatus,
  };
  const layer = <div ref={setContainer} className={frame.overlay} data-picker-overlay=""
    popover={nativeLayer ? "manual" : undefined}/>;

  const dismiss = useEffectEvent(() => cancel(false));
  useLayoutEffect(() => {
    if (container) { return openPicker(dialog.current!, anchor, pickerPresentation, dismiss, container); }
  }, [anchor, pickerPresentation, container]);

  return createPortal(
    <dialog className={classes} data-size={pickerSize} ref={dialog} style={{ ...style, width }}
      aria-labelledby={showHeader ? title : undefined} aria-label={showHeader ? undefined : entry.command.name}
      onCancel={(event) => { event.preventDefault(); event.stopPropagation(); escape(); }}
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onFocus={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.defaultPrevented || event.key !== "Escape" || event.nativeEvent.isComposing || event.keyCode === 229) { return; }
        event.preventDefault();
        event.stopPropagation();
        escape();
      }}
      onClick={(event) => {
        event.stopPropagation();
        if (!manualDismiss && clickedBackdrop(event)) { close(); }
      }}>
      <div>
        {showHeader && (
          <header className={styles.pickerHeader}>
            <div><small>{entry.pluginName}</small><h3 id={title}>{entry.command.name}</h3></div>
            {showCloseButton && <button type="button" aria-label="Close picker" onClick={close}>×</button>}
          </header>
        )}
        {container && (
          <PickerBoundary fallbackClose={showHeader && showCloseButton ? undefined : close}>
            {pickerInteraction === "live" ? (
              <Picker {...controls} choices={session.live!.choices} syncChoices={syncChoices}/>
            ) : Picker && (
              <Picker {...controls} initial={previous?.value} confirm={confirm} cancel={close}/>
            )}
          </PickerBoundary>
        )}
        {error && <p role="alert" className={styles.error}>{error}</p>}
        {!nativeLayer && pickerPresentation?.mode === "popover" ? createPortal(layer, owner) : layer}
      </div>
    </dialog>, owner,
  );
}

class PickerBoundary extends Component<{ children: ReactNode; fallbackClose?: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) { return this.props.children; }
    return <div role="alert">
      Could not load the picker. Close it and try again.
      {this.props.fallbackClose && <button type="button" onClick={this.props.fallbackClose}>Close picker</button>}
    </div>;
  }
}
