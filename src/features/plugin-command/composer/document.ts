import { Node, type Editor, type JSONContent } from "@tiptap/core";
import { Fragment, type Node as PMNode, type ResolvedPos } from "@tiptap/pm/model";
import { TextSelection, type Transaction } from "@tiptap/pm/state";
import { closeHistory } from "@tiptap/pm/history";
import type { CommandCatalog } from "../catalog";
import {
  commandKey, createId, type CommandDraft, type CommandReference, type DraftPart, type Trigger,
} from "../contract";

export interface CommandRange { from: number; to: number }
export interface Query extends CommandRange { trigger: Trigger; query: string }

export function matchTrigger(pos: ResolvedPos): Query | undefined {
  if (pos.parent.type.spec.code || pos.marks().some((mark) => mark.type.spec.code)) { return; }
  const before = pos.parent.textBetween(0, pos.parentOffset, "", (node) =>
    node.type.name === "hardBreak" ? "\n" : "\ufffc");
  if ((before.match(/`/g)?.length ?? 0) % 2) { return; }
  const match = before.match(/([@/])([^\s@/\\\ufffc]*)$/u);
  if (!match || match.index === undefined) { return; }
  const prev = before.slice(0, match.index);
  const trigger = match[1] as Trigger;
  if (prev && !/[\s（【「『《“‘(，。！？、：；\ufffc]$/u.test(prev)
    && !(trigger === "@" && /\p{Script=Han}$/u.test(prev) && !/[:/\\][^\s]*$/u.test(prev))) { return; }
  return { trigger, query: match[2]!, from: pos.pos - match[0].length, to: pos.pos };
}

export function readQuery(editor: Editor) {
  const { selection } = editor.state;
  return selection.empty ? matchTrigger(selection.$from) : undefined;
}

export function referenceText(catalog: CommandCatalog, ref: CommandReference) {
  const binding = catalog.find(ref)?.binding;
  return binding?.formatText && binding.validate?.(ref.value, ref.label) ? binding.formatText(ref.value) : ref.label;
}

function referenceLabel(ref: CommandReference, editable?: boolean) {
  const label = document.createElement(editable ? "button" : "span");
  if (label instanceof HTMLButtonElement) {
    label.type = "button";
    label.dataset.editRef = ref.refId;
    label.setAttribute("aria-label", `编辑${ref.label}`);
  }
  label.textContent = ref.label;
  return label;
}

function removeButton(ref: CommandReference) {
  const remove = document.createElement("button");
  remove.type = "button";
  remove.dataset.removeRef = ref.refId;
  remove.setAttribute("aria-label", `移除${ref.label}`);
  remove.textContent = "×";
  return remove;
}

function referenceView(catalog: CommandCatalog, ref: CommandReference) {
  const command = catalog.find(ref)?.command;
  const editable = command?.select === "picker" && command.editable;
  const dom = document.createElement("span");
  dom.contentEditable = "false";
  dom.dataset.commandRef = ref.refId;
  dom.title = ref.label;
  dom.append(referenceLabel(ref, editable), removeButton(ref));
  return {
    dom,
    stopEvent: (event: Event) => event.target instanceof HTMLButtonElement,
    ignoreMutation: () => true,
  };
}

/** HTML is a display format, never a way to import executable command identity. */
export function referenceNode(catalog: CommandCatalog) {
  return Node.create({
    name: "commandReference",
    inline: true, group: "inline", atom: true, selectable: true, draggable: false,
    addAttributes() {
      return Object.fromEntries(["refId", "pluginId", "revision", "commandId", "label", "value"]
        .map((name) => [name, { default: null, rendered: false }]));
    },
    renderHTML: ({ node }) => ["span", {}, String(node.attrs.label)],
    renderText: ({ node }) => referenceText(catalog, node.attrs as CommandReference),
    addNodeView: () => ({ node }) => referenceView(catalog, node.attrs as CommandReference),
  });
}

function appendDraftText(draft: DraftPart[], text: string) {
  const last = draft.at(-1);
  if (last?.kind === "text") { last.text += text; }
  else { draft.push({ kind: "text", text }); }
}

function readReference(ref: CommandReference): DraftPart {
  return { kind: "ref", ...commandKey(ref), refId: ref.refId, label: ref.label, value: structuredClone(ref.value) };
}

export function readDraft(doc: PMNode): DraftPart[] {
  const draft: DraftPart[] = [];
  let first = true;
  doc.descendants((node) => {
    if (node.isTextblock) {
      if (!first) { appendDraftText(draft, "\n"); }
      first = false;
    } else if (node.isText) { appendDraftText(draft, node.text!); }
    else if (node.type.name === "hardBreak") { appendDraftText(draft, "\n"); }
    else if (node.type.name === "commandReference") { draft.push(readReference(node.attrs as CommandReference)); }
  });
  return draft;
}

export function draftContent(draft: CommandDraft, copy = false): JSONContent[] {
  const content: JSONContent[] = [];
  for (const part of draft) {
    if (part.kind === "text") {
      part.text.split("\n").forEach((text, index) => {
        if (index) { content.push({ type: "hardBreak" }); }
        if (text) { content.push({ type: "text", text }); }
      });
    } else {
      const attrs = { ...commandKey(part), refId: copy ? createId() : part.refId, label: part.label, value: structuredClone(part.value) };
      content.push({ type: "commandReference", attrs });
    }
  }
  return content;
}

export function findReference(editor: Editor, id: string) {
  let found: { ref: CommandReference; range: CommandRange } | undefined;
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "commandReference" && node.attrs.refId === id) {
      found = { ref: node.attrs as CommandReference, range: { from: pos, to: pos + node.nodeSize } };
    }
  });
  return found;
}

/** The bookmark follows edits before it, but never relocates to a deleted anchor. */
export function mapAnchor(at: number, tr: Transaction) {
  const result = tr.mapping.mapResult(at, 1);
  return result.deletedAcross || result.deleted ? undefined : result.pos;
}

export function appendText(editor: Editor, text: string) {
  const end = TextSelection.atEnd(editor.state.doc).$to;
  const separator = end.parentOffset && !/\s$/.test(end.nodeBefore?.text ?? "") ? " " : "";
  replaceRange(editor, { from: end.pos, to: end.pos }, [{ kind: "text", text: separator + text }]);
}

export function replaceRange(editor: Editor, range: CommandRange, draft: CommandDraft = [], removeId?: string) {
  const tr = closeHistory(editor.state.tr);
  const old = removeId && findReference(editor, removeId);
  if (old) { tr.delete(old.range.from, old.range.to); }
  const from = tr.mapping.map(range.from);
  const to = tr.mapping.map(range.to);
  const content = Fragment.fromArray(draftContent(draft).map((node) => editor.schema.nodeFromJSON(node)));
  tr.replaceWith(from, to, content);
  tr.setSelection(TextSelection.near(tr.doc.resolve(from + content.size)));
  editor.view.dispatch(tr.scrollIntoView());
  // Backspace immediately after insertion must be a separate undo step.
  editor.view.dispatch(closeHistory(editor.state.tr));
  editor.view.focus();
}
