import type { Editor } from "@tiptap/core";
import type { Transaction } from "@tiptap/pm/state";
import { isHistoryTransaction } from "@tiptap/pm/history";
import { CommandCatalog, createReference, isJson, type RegisteredCommand } from "../catalog";
import {
  createId, type ActionResult, type Choice, type CommandDraft, type CommandReference, type CommandSubmission,
  type ComposerApi, type LiveChoice, type LiveSyncOptions, type PickerResult, type PluginStatus, type Trigger,
} from "../contract";
import { prepareSubmission, SubmissionError, validateDraft } from "../submission";
import {
  appendText, draftContent, findReference, mapAnchor, readDraft, readQuery, replaceRange,
  type CommandRange, type Query,
} from "./document";
import { CommandClipboard } from "./clipboard";
import type { PickerSession } from "./PickerDialog";
import { LiveSelection } from "./livePicker";
import type { InsertRequest } from "../insertion/formats";
import { target, writeContent } from "../insertion/insert";
import { documentBlocks } from "../insertion/content";

interface PendingAction {
  entry: RegisteredCommand;
  controller: AbortController;
  /** Cleared when the draft is replaced. An action may finish independently, but cannot edit the next draft. */
  trigger?: number;
}

export interface ActiveStatus {
  entry: RegisteredCommand;
  data: PluginStatus;
}

interface ComposerState {
  statuses: readonly ActiveStatus[];
  query?: Query;
  picker?: PickerSession;
  pickerError?: string;
  notice?: string;
  error?: { message: string; refId?: string };
  busy: boolean;
  empty: boolean;
}

type Send = (submission: CommandSubmission, draft: CommandDraft) => void | Promise<void>;

function message(reason: unknown) {
  return reason instanceof Error ? reason.message : "The operation failed. Try again.";
}

function cursor(editor: Editor): CommandRange {
  const { from, to } = editor.state.selection;
  return { from, to };
}

function references(entry: RegisteredCommand, choice?: Choice | Choice[], previous?: CommandReference) {
  const choices = Array.isArray(choice) ? choice : [choice];
  const group = entry.command.select !== "action" && entry.command.exclusiveGroup;
  if (!choices.length || (group && choices.length > 1)) { throw new Error("Select a valid reference."); }
  // Validate every choice before writing any of them. A multi-select is one undo step.
  const refs = choices.map((value, index) => ({
    kind: "ref" as const,
    ...createReference(entry, index === 0 && previous ? previous.refId : createId(), value),
  }));
  return { refs, group };
}

function exclusiveReference(editor: Editor, catalog: CommandCatalog, group: string, refId?: string) {
  for (const part of readDraft(editor.state.doc)) {
    if (part.kind !== "ref" || part.refId === refId) { continue; }
    const command = catalog.find(part)?.command;
    if (command && command.select !== "action" && command.exclusiveGroup === group) { return part; }
  }
}

/** A single live editor owns its bookmarks, clipboard, pending command and retry snapshot. */
export class ComposerSession {
  private state: ComposerState = { busy: false, empty: true, statuses: [] };
  private listeners = new Set<() => void>();
  private editor: Editor | null = null;
  private disabled = false;
  private writing = false;
  private focusAfterPicker = false;
  private activePicker?: PickerSession;
  private dismissed?: Query;
  private action?: PendingAction;
  private preparation?: AbortController;
  private retry?: CommandSubmission;
  composing = false;
  readonly clipboard: CommandClipboard;

  constructor(readonly catalog: CommandCatalog) {
    this.clipboard = new CommandClipboard(catalog);
  }

  getSnapshot = () => this.state;

  subscribe = (notify: () => void) => {
    this.listeners.add(notify);
    return () => { this.listeners.delete(notify); };
  };

  private set(patch: Partial<ComposerState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((notify) => notify());
  }

  attach(editor: Editor | null, disabled: boolean) {
    this.editor = editor;
    this.disabled = disabled;
    editor?.setEditable(!disabled, false);
    if (disabled) {
      this.preparation?.abort();
      this.abortAction();
      if (this.activePicker) { this.cancelPicker(this.activePicker, false); }
      this.closeMenu();
    }
  }

  dispose = () => {
    this.preparation?.abort();
    this.abortAction();
    this.activePicker?.controller.abort();
    this.activePicker = undefined;
    this.state = { ...this.state, statuses: [] };
    this.editor = null;
  };

  change(write: () => void) {
    this.writing = true;
    this.dismissed = undefined;
    this.closeMenu();
    try { write(); } finally { this.writing = false; }
  }

  private mapPicker(session: PickerSession, editor: Editor, transaction: Transaction) {
    // An intentional insertion can replace the bookmark itself, e.g. an empty paragraph.
    const replacement = this.writing || session.manualDismiss ? editor.state.selection.to : undefined;
    const mapped = mapAnchor(session.anchor, transaction) ?? replacement;
    session.trigger = mapAnchor(session.trigger, transaction) ?? editor.state.selection.to;
    if (mapped === undefined || (session.previous && !findReference(editor, session.previous.refId))) {
      this.cancelPicker(session, false);
    } else {
      session.anchor = session.live?.read(editor) ?? mapped;
    }
  }

  onTransaction(editor: Editor, transaction: Transaction) {
    if (!transaction.docChanged) { return; }
    this.retry = undefined;
    this.preparation?.abort();
    this.preparation = undefined;
    const picker = this.activePicker;
    if (picker) { this.mapPicker(picker, editor, transaction); }
    if (this.action?.trigger !== undefined) { this.action.trigger = transaction.mapping.map(this.action.trigger); }
    const suppress = this.writing || this.composing || editor.view.composing || picker ||
      transaction.getMeta("paste") || isHistoryTransaction(transaction);
    this.set({ busy: false, notice: "", error: undefined, empty: editor.isEmpty, query: suppress ? undefined : this.currentQuery(editor) });
  }

  onSelectionUpdate(editor: Editor) {
    if (this.writing) { return; }
    const { from, empty } = editor.state.selection;
    if (!empty || this.state.query?.to !== from) { this.closeMenu(); }
  }

  private currentQuery(editor: Editor) {
    const query = readQuery(editor, this.catalog);
    const old = this.dismissed;
    if (old && query?.from === old.from && query.trigger === old.trigger && query.query.startsWith(old.query)) {
      return undefined;
    }
    this.dismissed = undefined;
    return query;
  }

  dismissNotice() {
    this.set({ notice: undefined });
  }

  dismissMenu() {
    const { query } = this.state;
    if (query && query.from < query.to) { this.dismissed = query; }
    this.closeMenu();
  }

  closeMenu() {
    if (this.state.query) { this.set({ query: undefined }); }
  }

  toggle(trigger: Trigger) {
    const { editor, state: { query } } = this;
    if (!editor || this.disabled || this.activePicker) { return; }
    editor.view.focus();
    const at = editor.state.selection.from;
    const visible = query && this.catalog.search(query).length ? query : undefined;
    if (visible?.trigger === trigger) { return this.dismissMenu(); }
    this.set({ query: { trigger, query: "", from: visible?.from ?? at, to: visible?.to ?? at } });
  }

  endComposition() {
    this.composing = false;
    queueMicrotask(() => {
      const editor = this.editor;
      if (editor && !editor.isDestroyed && !this.activePicker) { this.set({ query: this.currentQuery(editor) }); }
    });
  }

  refreshCommands() {
    const { picker, statuses } = this.state;
    const active = statuses.filter(({ entry }) => this.catalog.find(entry) === entry);
    if (active.length !== statuses.length) { this.set({ statuses: active }); }
    if (this.action && this.catalog.find(this.action.entry) !== this.action.entry) { this.abortAction(); }
    if (picker && this.catalog.find(picker.entry) !== picker.entry) {
      this.cancelPicker(picker);
      this.set({ error: { message: "The command has changed. Select it again." } });
    }
  }

  private insert(entry: RegisteredCommand, range: CommandRange, choice?: Choice | Choice[], previous?: CommandReference, suffix?: string) {
    const { editor, catalog } = this;
    if (!editor || editor.isDestroyed || this.disabled || catalog.find(entry) !== entry) { throw new Error("This command is no longer available."); }
    const { refs, group } = references(entry, choice, previous);
    const item = refs[0]!;
    const other = group ? exclusiveReference(editor, catalog, group, item.refId) : undefined;
    if (other && !window.confirm(`Replace “${other.label}” with “${item.label}”?`)) { return []; }
    const draft = suffix ? [...refs, { kind: "text" as const, text: suffix.replace(/\r\n?/g, "\n") }] : refs;
    this.change(() => replaceRange(editor, range, draft, { removeId: other?.refId, focus: !this.activePicker }));
    return refs.map((ref) => ref.refId);
  }

  remove(id: string) {
    const { editor } = this;
    if (!editor || this.disabled) { return; }
    const found = findReference(editor, id);
    if (found) { this.change(() => replaceRange(editor, found.range)); }
  }

  private update(id: string, choice: Choice) {
    const found = this.editor && findReference(this.editor, id);
    if (!found) { throw new Error("Original reference not found."); }
    const entry = this.catalog.require(found.ref);
    if (entry.command.select !== "picker" || !entry.command.editable) { throw new Error("This reference cannot be edited."); }
    this.insert(entry, found.range, choice, found.ref);
  }

  private insertionPoint(editText = false) {
    const { editor, disabled, activePicker, state: { busy } } = this;
    // Continuing to type cancels preparation. Once handed to the host the submission is already committed.
    const locked = busy && (!editText || !!this.retry);
    if (!editor || disabled || editor.isDestroyed || locked || activePicker || editor.view.composing) {
      throw new Error("Finish the current edit and try again.");
    }
    const { to } = cursor(editor);
    return { editor, range: { from: to, to } };
  }

  private restoreDraft(draft: CommandDraft) {
    const { editor } = this;
    if (!editor || this.disabled) { return; }
    if (this.activePicker) { this.cancelPicker(this.activePicker, false); }
    const content = documentBlocks(draftContent(draft, false, this.catalog.formats));
    if (this.action) { this.action.trigger = undefined; }
    this.change(() => editor.commands.setContent({ type: "doc", content }));
    editor.commands.focus("end");
  }

  insertContent(request: InsertRequest, source?: PickerSession | PendingAction): boolean {
    const { editor, activePicker, composing, disabled } = this;
    if (!editor || editor.isDestroyed || disabled || composing || editor.view.composing || this.state.busy || this.writing) { return false; }
    if (activePicker && activePicker !== source) { return false; }
    if (source && source !== activePicker && source !== this.action) { return false; }
    if (source && (source.trigger === undefined || source.controller.signal.aborted || activePicker?.previous
      || this.catalog.find(source.entry) !== source.entry)) { return false; }
    try {
      const range = target(editor, request.at, source?.trigger);
      return this.writeInsertion(editor, request, range, source?.entry);
    } catch (error) {
      this.set(activePicker ? { pickerError: message(error) } : { error: { message: message(error) } });
      return false;
    }
  }

  private writeInsertion(editor: Editor, request: InsertRequest, range: CommandRange, entry?: RegisteredCommand) {
    if (request.format === "reference") {
      const owner = entry ?? (request.key && this.catalog.require(request.key));
      if (!owner || (entry && request.key)) { return false; }
      if (!request.value || typeof request.value !== "object" || Array.isArray(request.value)) { return false; }
      const inserted = this.insert(owner, range, request.value as Choice, undefined, request.suffix);
      if (inserted.length && this.state.pickerError) { this.set({ pickerError: "" }); }
      return !!inserted.length;
    }
    if (entry?.command.select === "picker" && entry.command.submit === "prepare") { return false; }
    this.change(() => writeContent(editor, range, request, this.catalog.formats));
    if (this.state.pickerError) { this.set({ pickerError: "" }); }
    if (!this.activePicker) { editor.view.focus(); }
    return true;
  }

  readonly api: ComposerApi = {
    insert: request => this.insertContent(request),
    focus: () => this.editor?.view.focus(),
    invokeCommand: (key) => this.dispatch(this.catalog.find(key)),
    editReference: (refId) => this.edit(refId),
    setStatus: (key, status) => this.setStatus(this.catalog.find(key), status),
    insertText: (text) => {
      if (!text) { return; }
      const { editor, range } = this.insertionPoint(true);
      this.change(() => writeContent(editor, range, { format: "text", value: text }, this.catalog.formats));
      editor.view.focus();
    },
    insertReference: (key, choice) => {
      if (!this.editor) { throw new Error("The composer is not ready."); }
      return this.insert(this.catalog.require(key), cursor(this.editor), choice)[0] ?? "";
    },
    insertReferences: (key, choices) => {
      const { range } = this.insertionPoint();
      return this.insert(this.catalog.require(key), range, [...choices]);
    },
    updateReference: (id, choice) => this.update(id, choice),
    removeReference: (id) => this.remove(id),
    getDraft: () => this.editor ? readDraft(this.editor.state.doc) : [],
    restoreDraft: (draft) => this.restoreDraft(draft),
  };

  edit(refId: string) {
    const item = this.editor && findReference(this.editor, refId);
    if (!item) { return false; }
    const entry = this.catalog.find(item.ref);
    if (entry?.command.select !== "picker" || !entry.command.editable) { return false; }
    return this.dispatch(entry, item.range, item.ref);
  }

  choose(entry: RegisteredCommand) {
    if (this.state.query) { this.dispatch(entry, this.state.query); }
  }

  private dispatch(entry?: RegisteredCommand, range?: CommandRange, previous?: CommandReference) {
    const { editor, disabled, activePicker, action, composing } = this;
    if (!entry || !editor || editor.isDestroyed || disabled || activePicker || action || this.state.busy) { return false; }
    if (composing || editor.view.composing) { return false; }
    // Only a menu selection consumes a trigger. External commands preserve the draft and selection text.
    const { to } = editor.state.selection;
    try {
      if (previous) { createReference(entry, previous.refId, previous); }
      this.set({ error: undefined, notice: "", query: undefined });
      return this.select(editor, entry, range ?? { from: to, to }, previous);
    } catch (reason) {
      this.set({ error: { message: message(reason), refId: previous?.refId } });
      return false;
    }
  }

  private select(editor: Editor, entry: RegisteredCommand, range: CommandRange, previous?: CommandReference) {
    if (this.catalog.require(entry) !== entry) { throw new Error("The command list has changed. Select again."); }
    if (entry.command.select === "reference") {
      if (this.insert(entry, range).length) { return true; }
      if (range.from !== range.to) { this.change(() => replaceRange(editor, range)); }
      else { editor.view.focus(); }
      return false;
    }
    if (!previous && range.to !== range.from) { this.change(() => replaceRange(editor, range)); }
    if (entry.command.select === "picker") { this.startPicker(editor, entry, range.from, previous); }
    else { void this.runAction(editor, entry, range.from); }
    return true;
  }

  private setStatus(entry: RegisteredCommand | undefined, data: PluginStatus | null) {
    if (!entry?.binding.status || !this.editor || this.editor.isDestroyed) { return false; }
    const statuses = [...this.state.statuses];
    const index = statuses.findIndex((item) => item.entry === entry);
    if (data === null) {
      if (index < 0) { return false; }
      if (this.action?.entry === entry) { this.abortAction(); }
      statuses.splice(index, 1);
    } else {
      if (typeof data?.label !== "string" || !data.label.trim() || !isJson(data)) { return false; }
      statuses[index < 0 ? statuses.length : index] = { entry, data: structuredClone(data) };
    }
    this.set({ statuses });
    return true;
  }

  dismissStatus = async (item: ActiveStatus) => {
    if (!this.state.statuses.includes(item) || this.catalog.find(item.entry) !== item.entry) { return; }
    if (!this.setStatus(item.entry, null)) { return; }
    try { await item.entry.binding.status?.onDismiss?.(structuredClone(item.data)); }
    catch (reason) {
      if (this.editor && this.catalog.find(item.entry) === item.entry) { this.set({ error: { message: message(reason) } }); }
    }
  };

  private abortAction() {
    const pending = this.action;
    this.action = undefined;
    pending?.controller.abort();
  }

  private finishAction(entry: RegisteredCommand, result: ActionResult) {
    this.action = undefined;
    if (!entry.binding.status) {
      this.set({ notice: typeof result === "string" && result ? result : `Executed ${entry.command.name}` });
      return;
    }
    if (result === null) { this.setStatus(entry, null); return; }
    const data = typeof result === "object" ? result : { label: result || entry.command.name };
    if (!this.setStatus(entry, data)) { throw new Error("Invalid plugin status."); }
  }

  private actionControls(action: PendingAction) {
    const insert = (request: InsertRequest) => this.insertContent(request, action);
    const status = this.state.statuses.find(item => item.entry === action.entry)?.data;
    return { insert, signal: action.controller.signal, status: structuredClone(status) };
  }

  private async runAction(editor: Editor, entry: RegisteredCommand, trigger: number) {
    const controller = new AbortController();
    const action = { entry, controller, trigger };
    this.action = action;
    try {
      const result = await entry.binding.run!(this.actionControls(action));
      if (controller.signal.aborted || this.catalog.find(entry) !== entry) { return; }
      this.finishAction(entry, result);
    } catch (reason) {
      if (!controller.signal.aborted) { this.set({ error: { message: message(reason) } }); }
    } finally {
      if (this.action?.controller === controller) { this.action = undefined; }
      if (!controller.signal.aborted && !editor.isDestroyed) { editor.view.focus(); }
    }
  }

  private startPicker(editor: Editor, entry: RegisteredCommand, anchor: number, previous?: CommandReference) {
    const manualDismiss = entry.binding.pickerPresentation?.dismissMode === "manual";
    const picker: PickerSession = { entry, controller: new AbortController(), trigger: anchor, anchor, manualDismiss };
    if (entry.binding.pickerInteraction === "live") {
      picker.live = new LiveSelection(entry, previous);
      picker.anchor = picker.live.read(editor) ?? anchor;
    } else if (previous) { picker.previous = structuredClone(previous); }
    this.activePicker = picker;
    this.set({ pickerError: "", picker });
  }

  cancelPicker(session: PickerSession, focus = true) {
    if (this.activePicker !== session) { return; }
    this.activePicker = undefined;
    session.controller.abort();
    this.focusAfterPicker = focus;
    this.set({ picker: undefined });
  }

  restoreFocus() {
    if (this.state.picker || !this.focusAfterPicker) { return; }
    this.focusAfterPicker = false;
    if (!this.disabled && this.editor && !this.editor.isDestroyed) { this.editor.view.focus(); }
  }

  private appendChoice(editor: Editor, { previous, entry }: PickerSession, text: string) {
    const { command } = entry;
    if (previous || command.select !== "picker" || command.submit !== "text" || !text.trim()
      || this.disabled || editor.isDestroyed || this.catalog.require(entry) !== entry) {
      throw new Error("Could not append text. Select again.");
    }
    this.change(() => appendText(editor, text.trim(), false));
  }

  private applyChoice(editor: Editor, session: PickerSession, result: PickerResult) {
    const { anchor, previous } = session;
    const range = previous ? findReference(editor, previous.refId)?.range : { from: anchor, to: anchor };
    if (!range) { this.cancelPicker(session); return false; }
    if ("kind" in result) {
      this.appendChoice(editor, session, result.text);
      return true;
    }
    return this.insert(session.entry, range, result, previous).length > 0;
  }

  private checkLiveGroup(editor: Editor, session: PickerSession, count: number) {
    const { command } = session.entry;
    if (!count || command.select !== "picker" || !command.exclusiveGroup) { return; }
    if (count > 1 || exclusiveReference(editor, this.catalog, command.exclusiveGroup, session.live?.firstRefId)) {
      throw new Error("Only one reference is allowed in this group. Remove the other reference first.");
    }
  }

  insertPickerText(session: PickerSession, text: string) {
    const editor = this.editor;
    if (!editor || !text || typeof text !== "string" || session.entry.command.select !== "picker") { return false; }
    if (session.entry.command.submit !== "text" || this.activePicker !== session || session.previous) { return false; }
    const range = { from: session.anchor, to: session.anchor };
    if (this.catalog.find(session.entry) !== session.entry || session.controller.signal.aborted || editor.isDestroyed || this.disabled) { return false; }
    this.writeInsertion(editor, { format: "text", value: text }, range, session.entry);
    session.anchor = editor.state.selection.to;
    return true;
  }

  syncChoices(session: PickerSession, choices: readonly LiveChoice[], options?: LiveSyncOptions) {
    const { editor } = this;
    const { live, controller, entry } = session;
    if (!live || session !== this.activePicker || controller.signal.aborted || this.disabled || !editor || editor.isDestroyed) { return; }
    if (this.catalog.find(entry) !== entry) { return this.refreshCommands(); }
    try {
      this.checkLiveGroup(editor, session, choices.length);
      const range = options?.at ? target(editor, options.at, session.trigger) : { from: session.anchor, to: session.anchor };
      this.change(() => live.sync(editor, range, choices, options?.suffix));
      if (this.state.pickerError) { this.set({ pickerError: "" }); }
    } catch (reason) { this.set({ pickerError: message(reason) }); }
  }

  confirm(session: PickerSession, result: PickerResult, close = !session.manualDismiss) {
    if (!this.editor || this.writing || session.live || this.activePicker !== session || session.controller.signal.aborted) { return; }
    try {
      if (!this.applyChoice(this.editor, session, result)) { return; }
      if (close) { this.cancelPicker(session); }
      else if (this.state.pickerError) { this.set({ pickerError: "" }); }
    } catch (reason) { this.set({ pickerError: message(reason) }); }
  }

  private async submit(editor: Editor, onSend: Send, signal: AbortSignal) {
    const snapshot = readDraft(editor.state.doc);
    if (this.retry) { validateDraft(this.catalog, snapshot); }
    const submission = this.retry ?? await prepareSubmission(this.catalog, snapshot, signal);
    if (signal.aborted || editor.isDestroyed) { return; }
    this.retry = submission;
    await onSend(structuredClone(submission), snapshot);
    if (!signal.aborted && !editor.isDestroyed) {
      if (this.action) { this.action.trigger = undefined; }
      this.change(() => editor.commands.clearContent());
      editor.view.focus();
    }
  }

  private reportFailure(reason: unknown) {
    const refId = reason instanceof SubmissionError ? reason.refId : undefined;
    this.set({ error: { message: message(reason), refId } });
  }

  async send(onSend?: Send) {
    const { editor, disabled, activePicker, preparation, composing } = this;
    if (!onSend || !editor || disabled || activePicker || preparation || composing) { return; }
    const controller = new AbortController();
    this.preparation = controller;
    this.set({ busy: true, error: undefined, notice: "" });
    try { await this.submit(editor, onSend, controller.signal); }
    catch (reason) { if (!controller.signal.aborted) { this.reportFailure(reason); } }
    finally {
      if (this.preparation === controller) {
        this.preparation = undefined;
        if (!editor.isDestroyed) { this.set({ busy: false }); }
      }
    }
  }
}
