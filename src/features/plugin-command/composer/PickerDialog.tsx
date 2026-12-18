import { Component, useEffectEvent, useId, useLayoutEffect, useRef, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { RegisteredCommand } from "../catalog";
import type { LiveSelection } from "./livePicker";
import type { CommandReference, LiveChoice, PickerResult } from "../contract";
import { openPicker } from "./pickerPosition";
import styles from "./Composer.module.css";

export interface PickerSession {
  entry: RegisteredCommand;
  controller: AbortController;
  anchor: number;
  previous?: CommandReference;
  live?: LiveSelection;
}

interface PickerProps {
  anchor: HTMLElement;
  session: PickerSession;
  error?: string;
  confirm(result: PickerResult): void;
  syncChoices(choices: readonly LiveChoice[]): void;
  cancel(restoreFocus?: boolean): void;
}

function clickedBackdrop(event: MouseEvent<HTMLDialogElement>) {
  const dialog = event.currentTarget;
  if (event.target !== dialog || dialog.dataset.placement !== "dialog") { return false; }
  const { left, top, right, bottom } = dialog.getBoundingClientRect();
  return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
}

export function PickerDialog({ anchor, session, error, confirm, syncChoices, cancel }: PickerProps) {
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const { entry, previous, controller } = session;
  const { pickerPresentation, pickerSize, pickerInteraction, Picker } = entry.binding;
  const { showHeader = true, showCloseButton = true } = pickerPresentation ?? {};
  const width = pickerPresentation?.width ?? (pickerSize === "wide" ? "var(--picker-anchor-width, 100%)" : undefined);

  const dismiss = useEffectEvent(() => cancel(false));
  useLayoutEffect(() => openPicker(dialog.current!, anchor, pickerPresentation, dismiss), [anchor, pickerPresentation]);

  return createPortal(
    <dialog className={styles.dialog} data-size={pickerSize} ref={dialog} style={{ width }}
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
        <PickerBoundary>
          {pickerInteraction === "live" ? (
            <Picker choices={session.live!.choices} signal={controller.signal} syncChoices={syncChoices} close={() => cancel()}/>
          ) : Picker && (
            <Picker initial={previous?.value} signal={controller.signal} confirm={confirm} cancel={() => cancel()}/>
          )}
        </PickerBoundary>
        {error && <p role="alert" className={styles.error}>{error}</p>}
      </div>
    </dialog>, anchor.closest('dialog[open], [role="dialog"], [role="alertdialog"]') ?? document.body,
  );
}

class PickerBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <p role="alert">Could not load the picker. Close it and try again.</p> : this.props.children;
  }
}
