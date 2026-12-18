import {
  useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useSyncExternalStore,
  type ClipboardEvent, type KeyboardEvent, type ReactNode, type Ref,
} from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import type { CommandCatalog } from "../catalog";
import type { CommandDraft, CommandSubmission, ComposerApi } from "../contract";
import { referenceNode } from "./document";
import { liveSuffix } from "./liveSuffix";
import { ReferenceContext } from "./ReferenceView";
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
  /** Opt in to a separate search field when opening the menu with +. */
  showToolSearch?: boolean;
  /** Host-owned content, e.g. a reply to a previous message. */
  children?: ReactNode;
  /** Host controls next to Send, independent of the command registry and submission. */
  toolbarExtra?: ReactNode;
  ref?: Ref<ComposerApi>;
}

/** Chat input and plugin trial. Each mounted editor owns one command session. */
export function CommandComposer({
  catalog, disabled = false, menuPlacement = "above", showToolSearch = false, onSend, children, toolbarExtra, ref,
}: CommandComposerProps) {
  const root = useRef<HTMLDivElement>(null);
  const listId = useId();
  const menu = useRef<MenuApi>(null);
  const session = useMemo(() => new ComposerSession(catalog), [catalog]);
  const { query, picker, pickerError, notice, error, busy, empty } = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const revision = useSyncExternalStore(catalog.subscribe, catalog.getSnapshot, catalog.getSnapshot);

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [StarterKit.configure({ link: false, trailingNode: false }), liveSuffix, referenceNode(catalog)],
    editorProps: {
      attributes: {
        class: styles.input, role: "textbox", "aria-multiline": "true", "aria-autocomplete": "list",
        "aria-label": "Message", "aria-controls": listId,
      },
    },
    onTransaction: ({ editor, transaction }) => session.onTransaction(editor, transaction),
    onSelectionUpdate: ({ editor }) => session.onSelectionUpdate(editor),
  }, [session]);

  useLayoutEffect(() => () => session.dispose(), [session]);
  useLayoutEffect(() => session.attach(editor, disabled), [session, editor, disabled]);
  useLayoutEffect(() => session.restoreFocus(), [session, editor, disabled, picker]);
  useLayoutEffect(() => session.refreshPicker(), [session, revision, picker]);
  useImperativeHandle(ref, () => session.api, [session]);

  const matches = query && catalog.search(query);
  const menuOpen = !!matches?.length;
  const hasQuery = !!query;
  useEffect(() => {
    if (!hasQuery) { return; }
    function closeOutside(event: Event) {
      if (root.current && !event.composedPath().includes(root.current)) { session.dismissMenu(); }
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [session, hasQuery]);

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
    const unmatched = hasQuery && !menuOpen;
    if (!handled && !(unmatched && event.key === "Escape") && (event.key !== "Enter" || event.shiftKey)) { return; }
    event.preventDefault();
    event.stopPropagation();
    // A failed lookup must not send the user's draft on the first Enter.
    if (unmatched) { session.dismissMenu(); }
    else if (!handled && !event.repeat) { send(); }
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

  const references = useMemo(() => ({
    catalog, errorId: error?.refId,
    edit: disabled ? undefined : (id: string) => session.edit(id),
  }), [catalog, disabled, session, error?.refId]);

  return (
    <div ref={root} className={styles.composer} data-menu={menuPlacement}>
      {query && matches && menuOpen && editor && (
        <CommandMenu key={`${query.trigger}${query.query}`} ref={menu} input={editor.view.dom} id={listId}
          query={query} matches={matches} catalog={catalog} showToolSearch={showToolSearch}
          onChoose={(entry) => session.choose(entry)}
          onClose={() => { session.dismissMenu(); editor.view.focus(); }}/>
      )}
      {picker && root.current && (
        <PickerDialog anchor={root.current} session={picker} error={pickerError}
          syncChoices={(choices, options) => session.syncChoices(picker, choices, options)}
          confirm={(choice) => session.confirm(picker, choice)} cancel={(focus) => session.cancelPicker(picker, focus)}/>
      )}
      {children}
      {notice && (
        <div className={styles.notice}>
          <span role="status">{notice}</span>
          <button type="button" aria-label="Dismiss notification" title="Dismiss"
            onClick={() => { session.dismissNotice(); editor?.view.focus(); }}>×</button>
        </div>
      )}
      {error && <p className={styles.error} role="alert">{error.message}</p>}

      <div className={styles.frame}
        onCompositionStart={() => { session.composing = true; session.closeMenu(); }}
        onCompositionEnd={() => session.endComposition()}
        onCopyCapture={handleClipboard} onCutCapture={handleClipboard} onPasteCapture={handleClipboard}
        onKeyDownCapture={handleKeyDown}>
        {empty && <span className={styles.placeholder} aria-hidden="true">Ask anything, @ for tools, / for commands</span>}
        <ReferenceContext.Provider value={references}>
          <EditorContent editor={editor}/>
        </ReferenceContext.Provider>
      </div>

      <div className={styles.toolbar}>
        <button className={styles.add} type="button" aria-label="All tools" title="All tools"
          aria-haspopup="listbox" aria-expanded={menuOpen && query?.trigger === "@"} aria-controls={listId}
          disabled={!editor || disabled} onMouseDown={(event) => event.preventDefault()}
          onClick={() => session.toggle("@")}>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none"
            stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
            <path d="M10 3v14M3 10h14"/>
          </svg>
        </button>
        {toolbarExtra && (
          <div className={styles.toolbarExtra} onPointerDownCapture={() => session.closeMenu()}
            onFocusCapture={() => session.closeMenu()}>
            {toolbarExtra}
          </div>
        )}
        <button className={styles.send} type="button" disabled={sendDisabled} onClick={send}>
          {busy ? "Preparing…" : "Send"}
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none"
            stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M8 14V2m-5 5 5-5 5 5"/>
          </svg>
        </button>
      </div>
    </div>
  );
}
