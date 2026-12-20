import type { Editor } from "@tiptap/core";
import { Fragment } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import { createReference, type RegisteredCommand } from "../catalog";
import { createId, type CommandReference, type DraftPart, type LiveChoice } from "../contract";
import { dispatchEdit, draftContent, type CommandRange } from "./document";
import { afterSuffix, removeSuffixes, suffixOwner } from "./liveSuffix";

interface Member {
  key: string;
  ref: CommandReference;
  pos: number;
}

function choiceKey(ref: CommandReference) {
  // Older drafts and references inserted through ComposerApi have no group.
  return ref.live?.key ?? (typeof ref.value === "string" && ref.value ? ref.value : ref.refId);
}

function patchMembers(tr: Transaction, members: Member[], next: Map<string, CommandReference>) {
  const removed = new Set<string>();
  // Work backwards so removing an atom cannot shift any remaining positions.
  for (let i = members.length - 1; i >= 0; i--) {
    const { key, pos, ref: old } = members[i]!;
    const ref = next.get(key);
    if (!ref) { removed.add(old.refId); tr.delete(pos, pos + 1); continue; }
    const node = tr.doc.nodeAt(pos)!;
    if (!node.hasMarkup(node.type, ref, node.marks)) { tr.setNodeMarkup(pos, undefined, ref); }
    next.delete(key);
  }
  removeSuffixes(tr, removed);
}

function insertReferences(tr: Transaction, at: number, refs: CommandReference[], suffix: string) {
  if (!refs.length) { return at; }
  const draft: DraftPart[] = [];
  for (const ref of refs) {
    draft.push({ kind: "ref", ...ref });
    if (suffix) { draft.push({ kind: "text", text: suffix, suffixOf: ref.refId }); }
  }
  const schema = tr.doc.type.schema;
  const content = Fragment.fromArray(draftContent(draft).map((node) => schema.nodeFromJSON(node)));
  const parent = tr.doc.resolve(at).parent;
  if (parent.type.spec.code) { throw new Error("Move the cursor outside the code block to insert a reference."); }
  const wrap = parent === tr.doc;
  tr.insert(at, wrap ? schema.nodes.paragraph.create(null, content) : content);
  return at + content.size + (wrap ? 1 : 0);
}

function appendReferences(tr: Transaction, at: number, refs: CommandReference[], suffix: string) {
  const first = refs[0];
  if (!first) { return at; }
  const { nodeBefore, nodeAfter } = tr.doc.resolve(at);
  if (!suffix || suffix.trim() || !nodeAfter?.text?.startsWith(suffix) || suffixOwner(nodeAfter)) {
    return insertReferences(tr, at, refs, suffix);
  }
  // Reuse a user-owned gap exactly once, just as if the choices arrived one at a time.
  if (nodeBefore?.attrs.live?.groupId === first.live?.groupId) {
    return insertReferences(tr, at + suffix.length, refs, suffix);
  }
  const end = insertReferences(tr, at, [first], "");
  return insertReferences(tr, end + suffix.length, refs.slice(1), suffix);
}

/** One opening owns one group. Only its references participate, even when text separates them. */
export class LiveSelection {
  private readonly groupId: string;
  private readonly originalId?: string;
  private members: Member[] = [];
  // Rechecking a key during the same interaction restores its identity, including after Clear.
  private readonly ids = new Map<string, string>();

  constructor(private readonly entry: RegisteredCommand, previous?: CommandReference) {
    this.groupId = previous?.live?.groupId ?? createId();
    this.originalId = previous?.refId;
  }

  private owns(ref: CommandReference) {
    return ref.pluginId === this.entry.pluginId && ref.revision === this.entry.revision &&
      ref.commandId === this.entry.commandId && (ref.live?.groupId === this.groupId || ref.refId === this.originalId);
  }

  read(editor: Editor) {
    const members: Member[] = [];
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name !== "commandReference") { return; }
      const ref = node.attrs as CommandReference;
      if (this.owns(ref)) { members.push({ key: choiceKey(ref), ref, pos }); }
    });
    this.members = members;
    for (const { key, ref } of members) { this.ids.set(key, ref.refId); }
    const last = members.at(-1);
    return last ? afterSuffix(editor.state.doc, last.pos + 1, last.ref.refId) : undefined;
  }

  get choices(): LiveChoice[] {
    return this.members.map(({ key, ref }) => ({ key, label: ref.label, value: structuredClone(ref.value) }));
  }

  get firstRefId() { return this.members[0]?.ref.refId; }

  private validate(choices: readonly LiveChoice[]) {
    const next = new Map<string, CommandReference>();
    for (const choice of choices) {
      const { key } = choice;
      if (typeof key !== "string" || !key.trim() || next.has(key)) { throw new Error("Select unique, non-empty option keys."); }
      const ref = createReference(this.entry, this.ids.get(key) ?? createId(), choice);
      next.set(key, { ...ref, live: { groupId: this.groupId, key } });
    }
    return next;
  }

  sync(editor: Editor, range: CommandRange, choices: readonly LiveChoice[], suffix = "") {
    if (typeof suffix !== "string") { throw new Error("Invalid live picker suffix."); }
    const next = this.validate(choices);
    const tr = editor.state.tr;
    const overlaps = range.from < range.to && this.members.some(item =>
      item.pos >= range.from && item.pos < range.to && next.has(item.key));
    patchMembers(tr, this.members, next);
    if (next.size && range.from < range.to) {
      if (overlaps) { throw new Error("Select text outside the current group."); }
      tr.delete(tr.mapping.map(range.from), tr.mapping.map(range.to));
    }
    const caret = appendReferences(tr, tr.mapping.map(range.from), [...next.values()], suffix.replace(/\r\n?/g, "\n"));
    if (tr.docChanged) { dispatchEdit(editor, tr, caret); }
  }
}
