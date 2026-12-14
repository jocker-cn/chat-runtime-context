import { Component, useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { RegisteredCommand } from "../catalog";
import type { CommandReference, PickerResult } from "../contract";
import styles from "./Composer.module.css";

export interface PickerSession {
  entry: RegisteredCommand;
  controller: AbortController;
  anchor: number;
  previous?: CommandReference;
}

interface PickerProps {
  session: PickerSession;
  error?: string;
  confirm(result: PickerResult): void;
  cancel(): void;
}

function useDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current!;
    if (element.showModal) { element.showModal(); }
    else { element.setAttribute("open", ""); }
    return () => element.close?.();
  }, []);
  return dialog;
}

function PickerContent({ session, error, confirm, cancel, title }: PickerProps & { title: string }) {
  const { entry, previous, controller } = session;
  const Picker = entry.binding.Picker!;
  return <div>
    <header>
      <div><small>{entry.pluginName}</small><h3 id={title}>{entry.command.name}</h3></div>
      <button type="button" aria-label="关闭选择器" onClick={cancel}>×</button>
    </header>
    <PickerBoundary>
      <Picker initial={previous?.value} signal={controller.signal} confirm={confirm} cancel={cancel}/>
    </PickerBoundary>
    {error && <p role="alert" className={styles.error}>{error}</p>}
  </div>;
}

export function PickerDialog(props: PickerProps) {
  const title = useId();
  const dialog = useDialog();
  const { session: { entry }, cancel } = props;
  return createPortal(
    <dialog className={styles.dialog} data-size={entry.binding.pickerSize} aria-labelledby={title} ref={dialog}
      onCancel={(event) => { event.preventDefault(); cancel(); }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing) { event.preventDefault(); cancel(); }
      }}
      onClick={(event) => { if (event.target === event.currentTarget) { cancel(); } }}>
      <PickerContent {...props} title={title}/>
    </dialog>, document.body,
  );
}

class PickerBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <p role="alert">Could not load the picker. Close it and try again.</p> : this.props.children;
  }
}
