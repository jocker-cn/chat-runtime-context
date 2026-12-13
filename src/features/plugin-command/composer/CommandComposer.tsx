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

function useCommandEditor(session: ComposerSession, listId: string) {
  return useEditor({
    immediatelyRender: false,
    extensions: [StarterKit.configure({ link: false, trailingNode: false }), referenceNode(session.catalog)],
    editorProps: {
      attributes: {
        class: styles.input, role: "textbox", "aria-multiline": "true", "aria-autocomplete": "list",
        "aria-label": "消息输入框，输入 @ 选择工具，/ 使用内部功能", "aria-controls": listId,
      },
    },
    onTransaction: ({ editor, transaction }) => session.onTransaction(editor, transaction),
    onSelectionUpdate: ({ editor }) => session.onSelectionUpdate(editor),
  }, [session]);
}

function useMenuRoot(session: ComposerSession, open: boolean) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) { return; }
    const close = (event: Event) => { if (!root.current?.contains(event.target as Node)) { session.closeMenu(); } };
    document.addEventListener("pointerdown", close);
    document.addEventListener("focusin", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("focusin", close);
    };
  }, [session, open]);
  return root;
}

function useComposer({ catalog, disabled = false, ref, onSend }: CommandComposerProps) {
  const listId = useId();
  const menu = useRef<MenuApi>(null);
  const session = useMemo(() => new ComposerSession(catalog), [catalog]);
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const revision = useSyncExternalStore(catalog.subscribe, catalog.getSnapshot, catalog.getSnapshot);
  const editor = useCommandEditor(session, listId);
  useLayoutEffect(() => () => session.dispose(), [session]);
  useLayoutEffect(() => session.attach(editor, disabled), [session, editor, disabled]);
  useLayoutEffect(() => session.restoreFocus(), [session, editor, disabled, state.picker]);
  useLayoutEffect(() => session.refreshReferences(), [session, editor, revision, state.picker, state.error]);
  useImperativeHandle(ref, () => session.api, [session]);
  const send = () => { if (!menu.current) { void session.send(onSend); } };
  return { session, state, editor, listId, menu, disabled, send, canSend: !!onSend };
}

type Composer = ReturnType<typeof useComposer>;

function ComposerOverlays({ composer }: { composer: Composer }) {
  const { session, editor, state: { query, picker, pickerError }, menu, listId } = composer;
  return <>
    {query && editor && <CommandMenu key={`${query.trigger}${query.query}`} ref={menu} input={editor.view.dom} id={listId}
      query={query} catalog={session.catalog} onChoose={(entry) => session.choose(entry)}
      onClose={() => { session.closeMenu(); editor.view.focus(); }}/>}
    {picker && <PickerDialog session={picker} error={pickerError} confirm={(choice) => session.confirm(picker, choice)}
      cancel={() => session.cancelPicker(picker)}/>}
  </>;
}

function clipboardEvent(event: ClipboardEvent, { session, editor, disabled }: Composer) {
  const { clipboard } = session;
  if (!editor || (disabled && event.type !== "copy")) { return; }
  if (event.type !== "paste" && !clipboard.copy(editor, event.clipboardData)) { return; }
  event.preventDefault();
  event.stopPropagation();
  if (event.type === "paste") { session.change(() => clipboard.paste(editor, event.clipboardData)); }
  if (event.type === "cut") { session.change(() => editor.commands.deleteSelection()); }
}

function keyDown(event: KeyboardEvent, { session, editor, menu, send }: Composer) {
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

function clickReference(target: EventTarget, { session, editor, disabled }: Composer) {
  if (!editor || disabled || !(target instanceof HTMLElement)) { return; }
  const { editRef, removeRef } = target.dataset;
  if (removeRef) { session.remove(removeRef); }
  if (editRef) { session.edit(editRef); }
}

function EditorFrame({ composer }: { composer: Composer }) {
  const { editor, session, state: { empty } } = composer;
  const clipboard = (event: ClipboardEvent) => clipboardEvent(event, composer);
  return <div className={styles.frame}
    onCompositionStart={() => { session.composing = true; session.closeMenu(); }}
    onCompositionEnd={() => session.endComposition()}
    onCopyCapture={clipboard} onCutCapture={clipboard} onPasteCapture={clipboard}
    onClick={(event) => clickReference(event.target, composer)}
    onKeyDownCapture={(event) => keyDown(event, composer)}>
    {empty && <span className={styles.placeholder} aria-hidden="true">输入问题，@ 引用工具，/ 使用内部功能</span>}
    <EditorContent editor={editor}/>
  </div>;
}

function Triggers({ composer }: { composer: Composer }) {
  const { listId, session, editor, disabled, state: { query } } = composer;
  return (["@", "/"] as const).map((trigger) => (
    <button key={trigger} type="button" aria-label={trigger === "@" ? "@ 全部工具" : "/ 内部功能"}
      title={trigger === "@" ? "全部工具" : "内部功能"} disabled={!editor || disabled} aria-expanded={query?.trigger === trigger}
      aria-controls={listId} onMouseDown={(event) => event.preventDefault()} onClick={() => session.toggle(trigger)}>
      <b>{trigger}</b> <span>{trigger === "@" ? "全部工具" : "内部功能"}</span>
    </button>
  ));
}

function Toolbar({ composer, extra }: { composer: Composer; extra?: ReactNode }) {
  const { session, canSend, editor, disabled, state: { busy, empty, query, picker } } = composer;
  const blocked = !canSend || !editor || disabled || empty || !!query || busy || !!picker;
  return <div className={styles.toolbar}>
    <Triggers composer={composer}/>
    {extra && <div className={styles.toolbarExtra} onPointerDownCapture={() => session.closeMenu()}
      onFocusCapture={() => session.closeMenu()}>{extra}</div>}
    <button className={styles.send} type="button" disabled={blocked} onClick={composer.send}>
      {busy ? "准备中…" : "发送 ↑"}
    </button>
  </div>;
}

export function CommandComposer(props: CommandComposerProps) {
  const composer = useComposer(props);
  const { session, state: { query, notice, error } } = composer;
  const root = useMenuRoot(session, !!query);
  return <div ref={root} className={styles.composer} data-menu={props.menuPlacement ?? "above"}>
    <ComposerOverlays composer={composer}/>
    {props.children}
    {notice && <p className={styles.notice} role="status">{notice}</p>}
    {error && <p className={styles.error} role="alert">{error.message}</p>}
    <EditorFrame composer={composer}/>
    <Toolbar composer={composer} extra={props.toolbarExtra}/>
  </div>;
}
