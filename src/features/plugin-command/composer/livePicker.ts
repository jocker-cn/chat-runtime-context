import type { Editor } from "@tiptap/core";
import type { Transaction } from "@tiptap/pm/state";
import { createReference, type RegisteredCommand } from "../catalog";
import { createId, type CommandReference, type LiveChoice } from "../contract";
import { dispatchEdit } from "./document";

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
  // Work backwards so removing an atom cannot shift any remaining positions.
  for (let i = members.length - 1; i >= 0; i--) {
    const { key, pos } = members[i]!;
    const ref = next.get(key);
    if (!ref) { tr.delete(pos, pos + 1); continue; }
    const node = tr.doc.nodeAt(pos)!;
    if (!node.hasMarkup(node.type, ref, node.marks)) { tr.setNodeMarkup(pos, undefined, ref); }
    next.delete(key);
  }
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
    return last ? last.pos + 1 : undefined;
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

  sync(editor: Editor, anchor: number, choices: readonly LiveChoice[]) {
    const next = this.validate(choices);
    const tr = editor.state.tr;
    patchMembers(tr, this.members, next);
    const at = tr.mapping.map(anchor);
    const additions = Array.from(next.values(), (ref) => editor.schema.node("commandReference", ref));
    if (additions.length) { tr.insert(at, additions); }
    if (tr.docChanged) { dispatchEdit(editor, tr, at + additions.length); }
  }
}
