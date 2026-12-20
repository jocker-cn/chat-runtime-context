import { Component, useCallback, useEffectEvent, useId, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { RegisteredCommand } from "../catalog";
import type { LiveSelection } from "./livePicker";
import type { CommandReference, LivePickerProps, PickerResult } from "../contract";
import { openPicker } from "./pickerPosition";
import styles from "./Composer.module.css";
import frame from "./Picker.module.css";

export interface PickerSession {
  entry: RegisteredCommand;
  controller: AbortController;
  anchor: number;
  trigger: number;
  previous?: CommandReference;
  live?: LiveSelection;
}

interface PickerProps {
  anchor: HTMLElement;
  session: PickerSession;
  error?: string;
  insert: LivePickerProps["insert"];
  insertText(text: string): boolean;
  confirm(result: PickerResult): void;
  syncChoices: LivePickerProps["syncChoices"];
  cancel(restoreFocus?: boolean): void;
}

function clickedBackdrop(event: MouseEvent<HTMLDialogElement>) {
  const dialog = event.currentTarget;
  if (event.target !== dialog || dialog.dataset.placement !== "dialog") { return false; }
  const { left, top, right, bottom } = dialog.getBoundingClientRect();
  return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
}

export function PickerDialog({ anchor, session, error, insert, insertText, confirm, syncChoices, cancel }: PickerProps) {
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const { entry, previous, controller } = session;
  const { pickerPresentation, pickerSize, pickerInteraction, Picker } = entry.binding;
  const { showHeader = true, showCloseButton = true, unstyled, className, style } = pickerPresentation ?? {};
  const width = pickerPresentation?.width ?? style?.width ?? (pickerSize === "wide" ? "var(--picker-anchor-width, 100%)" : undefined);
  const classes = [unstyled ? frame.plain : styles.dialog, className].filter(Boolean).join(" ");
  const owner = anchor.closest('dialog[open], [role="dialog"], [role="alertdialog"]') ?? anchor.ownerDocument.body;
  const nativeLayer = typeof anchor.showPopover === "function";
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const getPopupContainer = useCallback(() => container!, [container]);
  const controls = { signal: controller.signal, getPopupContainer, insert, insertText };
  const layer = <div ref={setContainer} className={frame.overlay} data-picker-overlay=""
    popover={nativeLayer ? "manual" : undefined}/>;

  const dismiss = useEffectEvent(() => cancel(false));
  useLayoutEffect(() => {
    if (container) { return openPicker(dialog.current!, anchor, pickerPresentation, dismiss, container); }
  }, [anchor, pickerPresentation, container]);

  return createPortal(
    <dialog className={classes} data-size={pickerSize} ref={dialog} style={{ ...style, width }}
      aria-labelledby={showHeader ? title : undefined} aria-label={showHeader ? undefined : entry.command.name}
      onCancel={(event) => { event.preventDefault(); event.stopPropagation(); cancel(); }}
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onFocus={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.defaultPrevented || event.key !== "Escape" || event.nativeEvent.isComposing || event.keyCode === 229) { return; }
        event.preventDefault();
        event.stopPropagation();
        cancel();
      }}
      onClick={(event) => {
        event.stopPropagation();
        if (clickedBackdrop(event)) { cancel(); }
      }}>
      <div>
        {showHeader && (
          <header className={styles.pickerHeader}>
            <div><small>{entry.pluginName}</small><h3 id={title}>{entry.command.name}</h3></div>
            {showCloseButton && <button type="button" aria-label="Close picker" onClick={() => cancel()}>×</button>}
          </header>
        )}
        {container && (
          <PickerBoundary>
            {pickerInteraction === "live" ? (
              <Picker {...controls} choices={session.live!.choices} syncChoices={syncChoices} close={() => cancel()}/>
            ) : Picker && (
              <Picker {...controls} initial={previous?.value} confirm={confirm} cancel={() => cancel()}/>
            )}
          </PickerBoundary>
        )}
        {error && <p role="alert" className={styles.error}>{error}</p>}
        {!nativeLayer && pickerPresentation?.mode === "popover" ? createPortal(layer, owner) : layer}
      </div>
    </dialog>, owner,
  );
}

class PickerBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <p role="alert">Could not load the picker. Close it and try again.</p> : this.props.children;
  }
}
