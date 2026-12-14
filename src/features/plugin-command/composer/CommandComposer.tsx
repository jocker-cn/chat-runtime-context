import {
  useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useSyncExternalStore,
  type ClipboardEvent, type KeyboardEvent, type ReactNode, type Ref,
} from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import type { CommandCatalog } from "../catalog";
import type { CommandDraft, CommandSubmission, ComposerApi } from "../contract";
import { referenceNode } from "./document";
import { ComposerSession } from "./ComposerSession";
import { CommandMenu, type MenuApi } from "./CommandMenu";
import { PickerDialog } from "./PickerDialog";
import styles from "./Composer.module.css";
import "../../../theme/tokens.css";

export interface CommandComposerProps {
  catalog: CommandCatalog;
  /** When omitted, the host only offers drafting and reference insertion. */
  onSend?(submission: CommandSubmission, draft: CommandDraft): void | Promise<void>;
  disabled?: boolean;
  menuPlacement?: "above" | "below";
  /** Host-owned content, e.g. a reply to a previous message. */
  children?: ReactNode;
  /** Host controls next to Send, independent of the command registry and submission. */
  toolbarExtra?: ReactNode;
  ref?: Ref<ComposerApi>;
}

/** Chat input and plugin trial. Each mounted editor owns one command session. */
export function CommandComposer({
  catalog, disabled = false, menuPlacement = "above", onSend, children, toolbarExtra, ref,
}: CommandComposerProps) {
  const root = useRef<HTMLDivElement>(null);
  const listId = useId();
  const menu = useRef<MenuApi>(null);
  const session = useMemo(() => new ComposerSession(catalog), [catalog]);
  const { query, picker, pickerError, notice, error, busy, empty } = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const revision = useSyncExternalStore(catalog.subscribe, catalog.getSnapshot, catalog.getSnapshot);

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [StarterKit.configure({ link: false, trailingNode: false }), referenceNode(catalog)],
    editorProps: {
      attributes: {
        class: styles.input, role: "textbox", "aria-multiline": "true", "aria-autocomplete": "list",
        "aria-label": "消息输入框，输入 @ 选择工具，/ 使用内部功能", "aria-controls": listId,
      },
    },
    onTransaction: ({ editor, transaction }) => session.onTransaction(editor, transaction),
    onSelectionUpdate: ({ editor }) => session.onSelectionUpdate(editor),
  }, [session]);

  useLayoutEffect(() => () => session.dispose(), [session]);
  useLayoutEffect(() => session.attach(editor, disabled), [session, editor, disabled]);
  useLayoutEffect(() => session.restoreFocus(), [session, editor, disabled, picker]);
  useLayoutEffect(() => session.refreshReferences(), [session, editor, revision, picker, error]);
  useImperativeHandle(ref, () => session.api, [session]);

  const menuOpen = !!query;
  useEffect(() => {
    if (!menuOpen) { return; }
    function closeOutside(event: Event) {
      if (!root.current?.contains(event.target as Node)) { session.closeMenu(); }
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [session, menuOpen]);

  const sendDisabled = !onSend || !editor || disabled || empty || menuOpen || busy || !!picker;
  function send() {
    if (!menu.current) { void session.send(onSend); }
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (event.target instanceof HTMLButtonElement) { return; }
    if (session.composing || event.nativeEvent.isComposing || event.keyCode === 229 || editor?.view.composing) {
      event.stopPropagation();
      return;
    }
    const handled = menu.current?.handleKey(event.key);
    if (!handled && (event.key !== "Enter" || event.shiftKey)) { return; }
    event.preventDefault();
    event.stopPropagation();
    if (!handled && !event.repeat) { send(); }
  }

  function handleClipboard(event: ClipboardEvent) {
    if (!editor || (disabled && event.type !== "copy")) { return; }
    const { clipboard } = session;
    if (event.type !== "paste" && !clipboard.copy(editor, event.clipboardData)) { return; }
    event.preventDefault();
    event.stopPropagation();
    if (event.type === "paste") { session.change(() => clipboard.paste(editor, event.clipboardData)); }
    if (event.type === "cut") { session.change(() => editor.commands.deleteSelection()); }
  }

  function clickReference(target: EventTarget) {
    if (!editor || disabled || !(target instanceof HTMLElement)) { return; }
    const { editRef, removeRef } = target.dataset;
    if (removeRef) { session.remove(removeRef); }
    if (editRef) { session.edit(editRef); }
  }

  return (
    <div ref={root} className={styles.composer} data-menu={menuPlacement}>
      {query && editor && (
        <CommandMenu key={`${query.trigger}${query.query}`} ref={menu} input={editor.view.dom} id={listId}
          query={query} catalog={catalog} onChoose={(entry) => session.choose(entry)}
          onClose={() => { session.closeMenu(); editor.view.focus(); }}/>
      )}
      {picker && (
        <PickerDialog session={picker} error={pickerError}
          confirm={(choice) => session.confirm(picker, choice)} cancel={() => session.cancelPicker(picker)}/>
      )}
      {children}
      {notice && <p className={styles.notice} role="status">{notice}</p>}
      {error && <p className={styles.error} role="alert">{error.message}</p>}

      <div className={styles.frame}
        onCompositionStart={() => { session.composing = true; session.closeMenu(); }}
        onCompositionEnd={() => session.endComposition()}
        onCopyCapture={handleClipboard} onCutCapture={handleClipboard} onPasteCapture={handleClipboard}
        onClick={(event) => clickReference(event.target)} onKeyDownCapture={handleKeyDown}>
        {empty && <span className={styles.placeholder} aria-hidden="true">输入问题，@ 引用工具，/ 使用内部功能</span>}
        <EditorContent editor={editor}/>
      </div>

      <div className={styles.toolbar}>
        {(["@", "/"] as const).map((trigger) => {
          const label = trigger === "@" ? "全部工具" : "内部功能";
          return (
            <button key={trigger} type="button" aria-label={`${trigger} ${label}`} title={label}
              disabled={!editor || disabled} aria-expanded={query?.trigger === trigger} aria-controls={listId}
              onMouseDown={(event) => event.preventDefault()} onClick={() => session.toggle(trigger)}>
              <b>{trigger}</b> <span>{label}</span>
            </button>
          );
        })}
        {toolbarExtra && (
          <div className={styles.toolbarExtra} onPointerDownCapture={() => session.closeMenu()}
            onFocusCapture={() => session.closeMenu()}>
            {toolbarExtra}
          </div>
        )}
        <button className={styles.send} type="button" disabled={sendDisabled} onClick={send}>
          {busy ? "准备中…" : "发送 ↑"}
        </button>
      </div>
    </div>
  );
}
