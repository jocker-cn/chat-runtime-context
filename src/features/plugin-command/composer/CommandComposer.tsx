import {
  useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useSyncExternalStore,
  type ClipboardEvent, type KeyboardEvent, type ReactNode, type Ref,
} from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import type { CommandCatalog } from "../catalog";
import type { CommandDraft, CommandSubmission, ComposerApi } from "../contract";
import { commandFormat } from "../insertion/content";
import { referenceNode } from "./document";
import { liveSuffix } from "./liveSuffix";
import { ReferenceContext } from "./ReferenceView";
import { ComposerSession } from "./ComposerSession";
import { CommandMenu, type MenuApi } from "./CommandMenu";
import { PickerDialog } from "./PickerDialog";
import { StatusContext, usePluginStatuses } from "./PluginStatusBar";
import styles from "./Composer.module.css";
import layout from "./ComposerSlots.module.css";

export interface ComposerSlots {
  editorTop?: ReactNode;
  editorBottom?: ReactNode;
  /** Immediately after the + button. */
  toolbarStart?: ReactNode;
  /** Immediately before Send, after any legacy toolbarExtra controls. */
  toolbarEnd?: ReactNode;
}

export interface CommandComposerProps {
  catalog: CommandCatalog;
  /** When omitted, the host only offers drafting and reference insertion. */
  onSend?(submission: CommandSubmission, draft: CommandDraft): void | Promise<void>;
  disabled?: boolean;
  menuPlacement?: "above" | "below";
  /** Opt in to a separate search field when opening the menu with +. */
  showToolSearch?: boolean;
  /** Toolbar-only slots retain the status bar. Custom editor slots own its placement. */
  slots?: ComposerSlots;
  /** Host-owned content, e.g. a reply to a previous message. */
  children?: ReactNode;
  /** Host controls next to Send, independent of the command registry and submission. */
  toolbarExtra?: ReactNode;
  ref?: Ref<ComposerApi>;
}

/** Chat input and plugin trial. Each mounted editor owns one command session. */
export function CommandComposer({
  catalog, disabled = false, menuPlacement = "above", showToolSearch = false, onSend, slots = {},
  children, toolbarExtra, ref,
}: CommandComposerProps) {
  const root = useRef<HTMLDivElement>(null);
  const listId = useId();
  const menu = useRef<MenuApi>(null);
  const session = useMemo(() => new ComposerSession(catalog), [catalog]);
  const { query, picker, pickerError, notice, error, busy, empty, statuses } = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const { context: statusContext, fallback } = usePluginStatuses(statuses, session.dismissStatus);
  const editorTop = slots.editorTop === undefined && slots.editorBottom === undefined ? fallback : slots.editorTop;
  const revision = useSyncExternalStore(catalog.subscribe, catalog.getSnapshot, catalog.getSnapshot);

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [StarterKit.configure({ link: false, trailingNode: false }), commandFormat, liveSuffix, referenceNode(catalog)],
    editorProps: {
      attributes: {
        class: styles.input, "data-command-surface": "editor", role: "textbox", "aria-multiline": "true", "aria-autocomplete": "list",
        "aria-label": "Message", "aria-controls": listId,
      },
    },
    onTransaction: ({ editor, transaction }) => session.onTransaction(editor, transaction),
    onSelectionUpdate: ({ editor }) => session.onSelectionUpdate(editor),
  }, [session]);

  useLayoutEffect(() => () => session.dispose(), [session]);
  useLayoutEffect(() => session.attach(editor, disabled), [session, editor, disabled]);
  useLayoutEffect(() => session.restoreFocus(), [session, editor, disabled, picker]);
  useLayoutEffect(() => session.refreshCommands(), [session, revision, picker]);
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

  function keepEditorKey(event: KeyboardEvent) {
    if (event.target instanceof HTMLButtonElement) { return true; }
    if (session.composing || event.nativeEvent.isComposing || event.keyCode === 229 || editor?.view.composing) {
      event.stopPropagation();
      return true;
    }
    if (event.key === "Enter" && editor?.isActive("codeBlock")) { return true; }
    if (event.key === "Escape" && picker) {
      event.preventDefault();
      event.stopPropagation();
      if (!picker.manualDismiss) { session.cancelPicker(picker); }
      return true;
    }
    return false;
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (keepEditorKey(event)) { return; }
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

  const closeMenu = () => session.closeMenu();
  const slotEvents = { onPointerDownCapture: closeMenu, onFocusCapture: closeMenu };
  const customToolbar = slots.toolbarStart != null || slots.toolbarEnd != null;

  const composer = (
    <div ref={root} className={styles.composer} data-menu={menuPlacement}>
      {query && matches && menuOpen && editor && (
        <CommandMenu key={`${query.trigger}${query.query}`} ref={menu} input={editor.view.dom} id={listId}
          query={query} matches={matches} catalog={catalog} showToolSearch={showToolSearch}
          onChoose={(entry) => session.choose(entry)}
          onClose={() => { session.dismissMenu(); editor.view.focus(); }}/>
      )}
      {picker && root.current && (
        <PickerDialog anchor={root.current} session={picker} error={pickerError}
          status={statuses.find(item => item.entry === picker.entry)?.data}
          insert={request => session.insertContent(request, picker)}
          insertText={(text) => session.insertPickerText(picker, text)}
          syncChoices={(choices, options) => session.syncChoices(picker, choices, options)}
          confirm={(choice, options) => session.confirm(picker, choice, options?.close)}
          cancel={(focus) => session.cancelPicker(picker, focus)}/>
      )}
      {editorTop != null && (
        <div data-composer-slot="editorTop" className={layout.editorSlot} {...slotEvents}>{editorTop}</div>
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

      {slots.editorBottom != null && (
        <div data-composer-slot="editorBottom" className={layout.editorSlot} {...slotEvents}>{slots.editorBottom}</div>
      )}
      <div className={customToolbar ? `${styles.toolbar} ${layout.toolbar}` : styles.toolbar}>
        <button className={styles.add} type="button" aria-label="All tools" title="All tools"
          aria-haspopup="listbox" aria-expanded={menuOpen && query?.trigger === "@"} aria-controls={listId}
          disabled={!editor || disabled || picker?.manualDismiss} onMouseDown={(event) => event.preventDefault()}
          onClick={() => session.toggle("@")}>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none"
            stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
            <path d="M10 3v14M3 10h14"/>
          </svg>
        </button>
        {slots.toolbarStart != null && (
          <div data-composer-slot="toolbarStart" className={layout.toolbarStart} {...slotEvents}>{slots.toolbarStart}</div>
        )}
        {(toolbarExtra != null || slots.toolbarEnd != null) && (
          <div data-composer-slot="toolbarEnd" {...slotEvents}
            className={customToolbar ? `${styles.toolbarExtra} ${layout.toolbarEnd}` : styles.toolbarExtra}>
            {toolbarExtra}
            {slots.toolbarEnd}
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
  return <StatusContext.Provider value={statusContext}>{composer}</StatusContext.Provider>;
}
