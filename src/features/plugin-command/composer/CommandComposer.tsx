import {
  useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore,
  type ReactNode, type Ref,
} from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { isHistoryTransaction } from "@tiptap/pm/history";
import { CommandCatalog, createReference, type RegisteredCommand } from "../catalog";
import {
  createId, type Choice, type CommandDraft, type CommandReference, type CommandSubmission,
  type ComposerApi, type PickerResult, type Trigger,
} from "../contract";
import { prepareSubmission, SubmissionError, validateDraft } from "../submission";
import {
  appendText, draftContent, findReference, mapAnchor, readDraft, readQuery, referenceNode, replaceRange,
  type CommandRange, type Query,
} from "./document";
import { commandClipboard } from "./clipboard";
import { CommandMenu, type MenuApi } from "./CommandMenu";
import { PickerDialog, type PickerSession } from "./PickerDialog";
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

function message(reason: unknown) {
  return reason instanceof Error ? reason.message : "操作失败，请重试。";
}

function cursor(editor: Editor): CommandRange {
  const { from, to } = editor.state.selection;
  return { from, to };
}

export function CommandComposer({ catalog, disabled = false, menuPlacement = "above", onSend, children, toolbarExtra, ref }: CommandComposerProps) {
  const root = useRef<HTMLDivElement>(null);
  const listId = useId();
  const menu = useRef<MenuApi>(null);
  const [query, setQuery] = useState<Query>();
  const [picker, setPicker] = useState<PickerSession>();
  const activePicker = useRef<PickerSession>(undefined);
  const focusAfterPicker = useRef(false);
  const [pickerError, setPickerError] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState<{ message: string; refId?: string }>();
  const [busy, setBusy] = useState(false);
  const [empty, setEmpty] = useState(true);
  const composing = useRef(false);
  const writing = useRef(false);
  const action = useRef<AbortController>(undefined);
  const preparation = useRef<AbortController>(undefined);
  const retry = useRef<CommandSubmission>(undefined);
  const clipboard = useMemo(() => commandClipboard(catalog), [catalog]);
  const revision = useSyncExternalStore(catalog.subscribe, catalog.getSnapshot, catalog.getSnapshot);

  function change(write: () => void) {
    writing.current = true;
    setQuery(undefined);
    try { write(); } finally { writing.current = false; }
  }

  function cancelPicker(session: PickerSession, focus = true) {
    if (activePicker.current !== session) return;
    activePicker.current = undefined;
    session.controller.abort();
    focusAfterPicker.current = focus;
    setPicker(undefined);
  }

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [StarterKit.configure({ link: false, trailingNode: false }), referenceNode(catalog)],
    editorProps: {
      attributes: {
        class: styles.input, role: "textbox", "aria-multiline": "true", "aria-autocomplete": "list",
        "aria-label": "消息输入框，输入 @ 选择工具，/ 使用内部功能", "aria-controls": listId,
      },
    },
    onTransaction({ editor: current, transaction }) {
      if (!transaction.docChanged) return;
      retry.current = undefined;
      if (preparation.current) {
        preparation.current.abort();
        preparation.current = undefined;
        setBusy(false);
      }
      const session = activePicker.current;
      if (session) {
        const mapped = mapAnchor(session.anchor, transaction);
        if (mapped === undefined || (session.previous && !findReference(current, session.previous.refId))) {
          cancelPicker(session, false);
        } else session.anchor = mapped;
      }
      setNotice("");
      setError(undefined);
      setEmpty(current.isEmpty);
      if (writing.current || composing.current || current.view.composing || session || transaction.getMeta("paste") || isHistoryTransaction(transaction)) {
        setQuery(undefined);
      } else setQuery(readQuery(current));
    },
    onSelectionUpdate({ editor: current }) {
      if (writing.current) return;
      const { from, empty } = current.state.selection;
      setQuery((old) => empty && old?.to === from ? old : undefined);
    },
  }, [catalog]);

  // A modal makes the editor inert. Restore its DOM selection after the dialog has actually closed.
  useLayoutEffect(() => {
    if (!picker && focusAfterPicker.current) {
      focusAfterPicker.current = false;
      if (!disabled && editor && !editor.isDestroyed) editor.view.focus();
    }
  }, [picker, editor, disabled]);

  useLayoutEffect(() => {
    editor?.setEditable(!disabled, false);
    if (disabled) {
      preparation.current?.abort();
      action.current?.abort();
      if (activePicker.current) cancelPicker(activePicker.current, false);
      setQuery(undefined);
    }
  }, [editor, disabled]);

  useEffect(() => () => {
    preparation.current?.abort();
    action.current?.abort();
    activePicker.current?.controller.abort();
    activePicker.current = undefined;
  }, [catalog]);

  useEffect(() => {
    if (!query) return;
    const close = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setQuery(undefined);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("focusin", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("focusin", close);
    };
  }, [query]);

  useLayoutEffect(() => {
    if (!editor || editor.isDestroyed) return;
    if (picker && catalog.find(picker.entry) !== picker.entry) {
      cancelPicker(picker);
      setError({ message: "命令已变更，请重新选择。" });
    }
    for (const el of editor.view.dom.querySelectorAll<HTMLElement>("[data-command-ref]")) {
      const item = findReference(editor, el.dataset.commandRef!);
      const invalid = item && (!catalog.find(item.ref) || error?.refId === item.ref.refId);
      el.toggleAttribute("data-invalid", !!invalid);
      if (invalid && item) el.title = `${item.ref.label} · 请移除或重新选择`;
      else if (item) el.title = item.ref.label;
    }
  }, [editor, catalog, revision, picker, error]);

  function insert(entry: RegisteredCommand, range: CommandRange, choice?: Choice | Choice[], previous?: CommandReference) {
    if (!editor || editor.isDestroyed || disabled || catalog.find(entry) !== entry) throw new Error("当前命令已不可用。");
    const choices = Array.isArray(choice) ? choice : [choice];
    const group = entry.command.select !== "action" && entry.command.exclusiveGroup;
    if (!choices.length || (group && choices.length > 1)) throw new Error("请选择有效的引用。");
    // Validate every choice before writing any of them. A multi-select is one undo step.
    const refs = choices.map((value, index) => ({
      kind: "ref" as const,
      ...createReference(entry, index === 0 && previous ? previous.refId : createId(), value),
    }));
    const item = refs[0]!;
    const other = group && readDraft(editor.state.doc).find((part) => {
      if (part.kind !== "ref" || part.refId === item.refId) return false;
      const command = catalog.find(part)?.command;
      return command && command.select !== "action" && command.exclusiveGroup === group;
    });
    if (other && other.kind === "ref" && !window.confirm(`用「${item.label}」替换「${other.label}」？`)) return [];
    change(() => replaceRange(editor, range, refs, other && other.kind === "ref" ? other.refId : undefined));
    return refs.map((ref) => ref.refId);
  }

  function remove(id: string) {
    if (!editor || disabled) return;
    const found = findReference(editor, id);
    if (found) change(() => replaceRange(editor, found.range));
  }

  function update(id: string, choice: Choice) {
    const found = editor && findReference(editor, id);
    if (!found) throw new Error("未找到原引用。");
    const entry = catalog.require(found.ref);
    if (entry.command.select !== "picker" || !entry.command.editable) throw new Error("该引用不可编辑。");
    insert(entry, found.range, choice, found.ref);
  }

  useImperativeHandle(ref, () => ({
    focus() { editor?.view.focus(); },
    insertText(text) {
      if (!text) return;
      if (!editor || disabled || editor.isDestroyed || busy || activePicker.current || editor.view.composing) {
        throw new Error("请在当前编辑操作完成后重试。");
      }
      const { to } = cursor(editor);
      change(() => replaceRange(editor, { from: to, to }, [{ kind: "text", text }]));
    },
    insertReference(key, choice) {
      if (!editor) throw new Error("输入框尚未就绪。");
      return insert(catalog.require(key), cursor(editor), choice)[0] ?? "";
    },
    insertReferences(key, choices) {
      if (!editor || editor.isDestroyed || disabled || busy || activePicker.current || editor.view.composing) {
        throw new Error("请在当前编辑操作完成后重试。");
      }
      const { to } = cursor(editor);
      return insert(catalog.require(key), { from: to, to }, [...choices]);
    },
    updateReference: update,
    removeReference: remove,
    getDraft() { return editor ? readDraft(editor.state.doc) : []; },
    restoreDraft(draft) {
      if (!editor || disabled) return;
      if (activePicker.current) cancelPicker(activePicker.current, false);
      change(() => editor.commands.setContent({ type: "doc", content: [{ type: "paragraph", content: draftContent(draft) }] }));
      editor.commands.focus("end");
    },
  }));

  async function choose(entry: RegisteredCommand, previous?: CommandReference) {
    if (!editor || disabled || activePicker.current || action.current) return;
    const range = previous ? findReference(editor, previous.refId)?.range : query;
    if (!range) return;
    setError(undefined);
    setNotice("");
    setQuery(undefined);
    try {
      if (catalog.require(entry) !== entry) throw new Error("命令列表已变化，请重新选择。");
      if (entry.command.select === "reference") {
        if (!insert(entry, range).length) {
          if (range.from !== range.to) change(() => replaceRange(editor, range));
          else editor.view.focus();
        }
        return;
      }
      if (!previous && range.to !== range.from) change(() => replaceRange(editor, range));
      const controller = new AbortController();
      if (entry.command.select === "picker") {
        const session = { entry, controller, anchor: range.from, previous: previous && structuredClone(previous) };
        activePicker.current = session;
        setPickerError("");
        setPicker(session);
        return;
      }
      action.current = controller;
      try {
        const result = await entry.binding.run!({ signal: controller.signal });
        if (!controller.signal.aborted) setNotice(result || `已执行${entry.command.name}`);
      } catch (reason) {
        if (!controller.signal.aborted) setError({ message: message(reason) });
      } finally {
        action.current = undefined;
        if (!controller.signal.aborted && !editor.isDestroyed) editor.view.focus();
      }
    } catch (reason) { setError({ message: message(reason) }); }
  }

  function confirm(session: PickerSession, result: PickerResult) {
    if (!editor || activePicker.current !== session || session.controller.signal.aborted) return;
    try {
      const { anchor, previous } = session;
      const range = previous ? findReference(editor, previous.refId)?.range : { from: anchor, to: anchor };
      if (!range) { cancelPicker(session); return; }
      // The write is synchronous. Detach the bookmark before mapping our own replacement.
      activePicker.current = undefined;
      if ("kind" in result) {
        const { command } = session.entry;
        if (previous || command.select !== "picker" || command.submit !== "text" || !result.text.trim()
          || disabled || editor.isDestroyed || catalog.require(session.entry) !== session.entry) {
          throw new Error("无法追加文本，请重新选择。");
        }
        change(() => appendText(editor, result.text.trim()));
      } else if (!insert(session.entry, range, result, previous).length) {
        activePicker.current = session;
        return;
      }
      session.controller.abort();
      focusAfterPicker.current = true;
      setPicker(undefined);
    } catch (reason) {
      activePicker.current = session;
      setPickerError(message(reason));
    }
  }

  async function send() {
    if (!onSend || !editor || disabled || menu.current || activePicker.current || preparation.current || composing.current) return;
    const snapshot = readDraft(editor.state.doc);
    const controller = new AbortController();
    preparation.current = controller;
    setBusy(true);
    setError(undefined);
    setNotice("");
    try {
      if (retry.current) validateDraft(catalog, snapshot);
      const submission = retry.current ?? await prepareSubmission(catalog, snapshot, controller.signal);
      if (controller.signal.aborted || editor.isDestroyed) return;
      retry.current = submission;
      await onSend(structuredClone(submission), snapshot);
      if (!controller.signal.aborted && !editor.isDestroyed) {
        change(() => editor.commands.clearContent());
        editor.view.focus();
      }
    } catch (reason) {
      if (!controller.signal.aborted) setError({
        message: message(reason), refId: reason instanceof SubmissionError ? reason.refId : undefined,
      });
    } finally {
      if (preparation.current === controller) {
        preparation.current = undefined;
        if (!editor.isDestroyed) setBusy(false);
      }
    }
  }

  function toggle(trigger: Trigger) {
    if (!editor || disabled) return;
    editor.view.focus();
    const at = editor.state.selection.from;
    setQuery(query?.trigger === trigger ? undefined : {
      trigger, query: "", from: query?.from ?? at, to: query?.to ?? at,
    });
  }

  return (
    <div ref={root} className={styles.composer} data-menu={menuPlacement}>
      {query && editor && (
        <CommandMenu key={`${query.trigger}${query.query}`} ref={menu} input={editor.view.dom} id={listId}
          query={query} catalog={catalog} onChoose={(entry) => void choose(entry)}
          onClose={() => { setQuery(undefined); editor.view.focus(); }}/>
      )}
      {picker && <PickerDialog session={picker} error={pickerError} confirm={(choice) => confirm(picker, choice)}
        cancel={() => cancelPicker(picker)}/>}
      {children}
      {notice && <p className={styles.notice} role="status">{notice}</p>}
      {error && <p className={styles.error} role="alert">{error.message}</p>}
      <div className={styles.frame}
        onCompositionStart={() => { composing.current = true; setQuery(undefined); }}
        onCompositionEnd={() => {
          composing.current = false;
          queueMicrotask(() => {
            if (editor && !editor.isDestroyed && !activePicker.current) setQuery(readQuery(editor));
          });
        }}
        onCopyCapture={(event) => {
          if (editor && clipboard.copy(editor, event.clipboardData)) { event.preventDefault(); event.stopPropagation(); }
        }}
        onCutCapture={(event) => {
          if (editor && !disabled && clipboard.copy(editor, event.clipboardData)) {
            event.preventDefault(); event.stopPropagation();
            change(() => editor.commands.deleteSelection());
          }
        }}
        onPasteCapture={(event) => {
          if (!editor || disabled) return;
          event.preventDefault(); event.stopPropagation();
          change(() => clipboard.paste(editor, event.clipboardData));
        }}
        onClick={(event) => {
          if (!editor || disabled || !(event.target instanceof HTMLElement)) return;
          const { editRef, removeRef } = event.target.dataset;
          if (removeRef) remove(removeRef);
          if (editRef) {
            const item = findReference(editor, editRef);
            const entry = item && catalog.find(item.ref);
            if (entry && item) void choose(entry, item.ref);
            else setError({ message: "此引用已失效，请移除后重新选择。", refId: editRef });
          }
        }}
        onKeyDownCapture={(event) => {
          if (event.target instanceof HTMLButtonElement) return;
          if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229 || editor?.view.composing) {
            event.stopPropagation();
            return;
          }
          if (menu.current?.handleKey(event.key)) {
            event.preventDefault();
            event.stopPropagation();
            return;
          }
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            event.stopPropagation();
            if (!event.repeat) void send();
          }
        }}>
        {empty && <span className={styles.placeholder} aria-hidden="true">输入问题，@ 引用工具，/ 使用内部功能</span>}
        <EditorContent editor={editor}/>
      </div>
      <div className={styles.toolbar}>
        {(["@", "/"] as const).map((trigger) => (
          <button key={trigger} type="button" aria-label={trigger === "@" ? "@ 全部工具" : "/ 内部功能"}
            title={trigger === "@" ? "全部工具" : "内部功能"} disabled={!editor || disabled} aria-expanded={query?.trigger === trigger}
            aria-controls={listId} onMouseDown={(event) => event.preventDefault()} onClick={() => toggle(trigger)}>
            <b>{trigger}</b> <span>{trigger === "@" ? "全部工具" : "内部功能"}</span>
          </button>
        ))}
        {toolbarExtra && <div className={styles.toolbarExtra} onPointerDownCapture={() => setQuery(undefined)}
          onFocusCapture={() => setQuery(undefined)}>{toolbarExtra}</div>}
        <button className={styles.send} type="button" disabled={!onSend || !editor || disabled || empty || !!query || busy || !!picker}
          onClick={() => void send()}>{busy ? "准备中…" : "发送 ↑"}</button>
      </div>
    </div>
  );
}
