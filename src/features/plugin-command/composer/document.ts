import { Node, type Editor, type JSONContent } from "@tiptap/core";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { Fragment, type Node as PMNode, type ResolvedPos } from "@tiptap/pm/model";
import { NodeSelection, TextSelection, type Transaction } from "@tiptap/pm/state";
import { closeHistory } from "@tiptap/pm/history";
import { formattedNode, readFormatted } from "../insertion/content";
import { builtinFormats, type FormatRegistry, type FormattedPart } from "../insertion/formats";
import { EditorReference } from "./ReferenceView";
import { appendTextNodes, removeSuffixes, suffixOwner } from "./liveSuffix";
import type { CommandCatalog } from "../catalog";
import {
  commandKey, createId, type CommandDraft, type CommandKey, type CommandReference, type DraftPart, type Trigger,
} from "../contract";

export interface CommandRange { from: number; to: number }
export interface Query extends CommandRange { trigger: Trigger; query: string }

export function matchTrigger(pos: ResolvedPos): Query | undefined {
  if (pos.parent.type.spec.code || pos.marks().some((mark) => mark.type.spec.code)) { return; }
  const before = pos.parent.textBetween(0, pos.parentOffset, "", (node) =>
    node.type.name === "hardBreak" ? "\n" : "\ufffc");
  if ((before.match(/`/g)?.length ?? 0) % 2) { return; }
  const match = before.match(/([@/])([^\r\n\t@/\\\ufffc]*)$/u);
  if (!match || match.index === undefined) { return; }
  const prev = before.slice(0, match.index);
  const trigger = match[1] as Trigger;
  if (prev && !/[\s（【「『《“‘(，。！？、：；\ufffc]$/u.test(prev)
    && !(trigger === "@" && /\p{Script=Han}$/u.test(prev) && !/[:/\\][^\s]*$/u.test(prev))) { return; }
  const query = match[2]!.replace(/[\u00a0\u3000]/g, " ");
  if (query.startsWith(" ") || query.includes("  ")) { return; }
  return { trigger, query, from: pos.pos - match[0].length, to: pos.pos };
}

export function readQuery(editor: Editor, catalog: CommandCatalog) {
  const { selection } = editor.state;
  const query = selection.empty ? matchTrigger(selection.$from) : undefined;
  // Stop consuming prose as soon as a phrase no longer matches any available command.
  if (query?.query.includes(" ") && !catalog.search(query).length) { return; }
  return query;
}

export function referenceText(catalog: CommandCatalog, ref: CommandReference) {
  const binding = catalog.find(ref)?.binding;
  return binding?.formatText && binding.validate?.(ref.value, ref.label) ? binding.formatText(ref.value) : ref.label;
}

function deleteReference(editor: Editor, backwards: boolean) {
  const selection = editor.state.selection;
  if (!editor.isEditable || editor.view.composing) { return false; }
  if (selection instanceof NodeSelection) {
    if (selection.node.type.name !== "commandReference") { return false; }
    replaceRange(editor, selection);
    return true;
  }
  if (!selection.empty) { return false; }
  const { $from, from: at } = selection;
  const node = backwards ? $from.nodeBefore : $from.nodeAfter;
  if (node?.type.name !== "commandReference") { return false; }
  replaceRange(editor, backwards ? { from: at - 1, to: at } : { from: at, to: at + 1 });
  return true;
}

const referenceView = ReactNodeViewRenderer(EditorReference, {
  as: "span", attrs: { "data-command-atom": "" },
  stopEvent: ({ event }) => event.target instanceof Element && !!event.target.closest("[data-edit-ref]"),
});

function referenceAttributes() {
  return Object.fromEntries(["refId", "pluginId", "revision", "commandId", "label", "value", "live"]
    .map((name) => [name, { default: null, rendered: false }]));
}

/** HTML is a display format, never a way to import executable command identity. */
export function referenceNode(catalog: CommandCatalog) {
  return Node.create({
    name: "commandReference", inline: true, group: "inline", atom: true,
    addAttributes: referenceAttributes,
    renderHTML: ({ node }) => ["span", {}, String(node.attrs.label)],
    renderText: ({ node }) => referenceText(catalog, node.attrs as CommandReference),
    addKeyboardShortcuts() {
      return {
        Backspace: () => deleteReference(this.editor, true),
        Delete: () => deleteReference(this.editor, false),
      };
    },
    addNodeView: () => referenceView,
  });
}

function appendDraftText(draft: DraftPart[], text: string, suffixOf?: string) {
  const last = draft.at(-1);
  if (last?.kind === "text" && last.suffixOf === suffixOf) { last.text += text; }
  else { draft.push(suffixOf ? { kind: "text", text, suffixOf } : { kind: "text", text }); }
}

function referenceAttrs(ref: CommandReference, copies?: Map<string, string>): CommandReference {
  const refId = copies ? createId() : ref.refId;
  const attrs = { ...commandKey(ref), refId, label: ref.label, value: structuredClone(ref.value) };
  if (!ref.live) { return attrs; }
  const { groupId, key } = ref.live;
  // Pasted groups stay editable together without sharing ownership with the original.
  if (copies && !copies.has(groupId)) { copies.set(groupId, createId()); }
  return { ...attrs, live: { groupId: copies?.get(groupId) ?? groupId, key } };
}

export function readDraft(doc: PMNode): DraftPart[] {
  const draft: DraftPart[] = [];
  let first = true;
  doc.descendants(node => {
    if (node.isTextblock && !first) { appendDraftText(draft, "\n"); }
    if (node.isTextblock) { first = false; }
    const formatted = readFormatted(node);
    if (formatted) { draft.push(formatted); return false; }
    if (node.isText) { appendDraftText(draft, node.text!, suffixOwner(node)); }
    else if (node.type.name === "hardBreak") { appendDraftText(draft, "\n", suffixOwner(node)); }
    else if (node.type.name === "commandReference") { draft.push({ kind: "ref", ...referenceAttrs(node.attrs as CommandReference) }); }
  });
  return draft;
}

function restoreFormat(content: JSONContent[], part: FormattedPart, formats: FormatRegistry) {
  if (formats.accepts(part)) { content.push(formattedNode(part)); }
  else if (typeof part.content?.text === "string") { appendTextNodes(content, part.content.text); }
}

export function draftContent(draft: CommandDraft, copy = false, formats = builtinFormats): JSONContent[] {
  const content: JSONContent[] = [];
  const copies = copy ? new Map<string, string>() : undefined;
  const ids = new Map<string, string>();
  for (const part of draft) {
    if (part.kind === "text") { appendTextNodes(content, part.text, part.suffixOf && ids.get(part.suffixOf)); }
    else if (part.kind === "formatted") { restoreFormat(content, part, formats); }
    else {
      const attrs = referenceAttrs(part, copies);
      ids.set(part.refId, attrs.refId);
      content.push({ type: "commandReference", attrs });
    }
  }
  return content;
}

export function findReference(editor: Editor, id: string | CommandKey) {
  let found: { ref: CommandReference; range: CommandRange } | undefined;
  editor.state.doc.descendants((node, pos) => {
    if (found || node.type.name !== "commandReference") { return; }
    const ref = node.attrs as CommandReference;
    const matches = typeof id === "string" ? ref.refId === id :
      ref.pluginId === id.pluginId && ref.commandId === id.commandId && ref.revision === id.revision;
    if (matches) { found = { ref, range: { from: pos, to: pos + node.nodeSize } }; }
  });
  return found;
}

/** The bookmark follows edits before it, but never relocates to a deleted anchor. */
export function mapAnchor(at: number, tr: Transaction) {
  const result = tr.mapping.mapResult(at, 1);
  return result.deletedAcross || result.deleted ? undefined : result.pos;
}

export function appendText(editor: Editor, text: string, focus = true) {
  const end = TextSelection.atEnd(editor.state.doc).$to;
  if (end.parent.type.spec.code) {
    const pos = editor.state.doc.content.size;
    return replaceRange(editor, { from: pos, to: pos }, [{ kind: "text", text }], { focus });
  }
  const separator = end.parentOffset && !/\s$/.test(end.nodeBefore?.text ?? "") ? " " : "";
  replaceRange(editor, { from: end.pos, to: end.pos }, [{ kind: "text", text: separator + text }], { focus });
}

function inlineContent(editor: Editor, parent: PMNode, nodes: JSONContent[]) {
  const content = Fragment.fromArray(nodes.map(node => editor.schema.nodeFromJSON(node)));
  if (content.size && parent.type.spec.code) { throw new Error("Only plain text can be inserted inside code."); }
  if (content.size && parent.type.name === "doc") {
    return { content: Fragment.from(editor.schema.nodes.paragraph.create(null, content)), offset: 1 };
  }
  return { content, offset: 0 };
}

export function replaceRange(editor: Editor, range: CommandRange, draft: CommandDraft = [],
  { removeId, focus = true, formats = builtinFormats }: { removeId?: string; focus?: boolean; formats?: typeof builtinFormats } = {}) {
  const tr = editor.state.tr;
  const old = removeId && findReference(editor, removeId);
  if (old) { tr.delete(old.range.from, old.range.to); removeSuffixes(tr, new Set([old.ref.refId])); }
  const from = tr.mapping.map(range.from);
  const to = tr.mapping.map(range.to);
  const { content, offset } = inlineContent(editor, tr.doc.resolve(from).parent, draftContent(draft, false, formats));
  const removed = !content.size && to === from + 1 ? tr.doc.nodeAt(from) : null;
  tr.replaceWith(from, to, content);
  if (removed?.attrs.live) { removeSuffixes(tr, new Set([removed.attrs.refId])); }
  dispatchEdit(editor, tr, from + content.size - offset);
  if (focus) { editor.view.focus(); }
}

/** Live pickers update the document and caret without moving focus out of the picker. */
export function dispatchEdit(editor: Editor, tr: Transaction, caret: number) {
  tr.setSelection(TextSelection.near(tr.doc.resolve(caret)));
  editor.view.dispatch(closeHistory(tr).scrollIntoView());
  // Backspace immediately after insertion must be a separate undo step.
  editor.view.dispatch(closeHistory(editor.state.tr));
}
