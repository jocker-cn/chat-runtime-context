import type { Editor } from "@tiptap/core";
import type { CommandCatalog } from "../catalog";
import type { CommandDraft, CommandReference } from "../contract";
import { createId, keyOf } from "../contract";
import { documentBlocks } from "../insertion/content";
import { draftContent, readDraft, referenceText } from "./document";

const format = "application/x-command-copy";

/** The clipboard contains display text and an opaque nonce. Only this live editor has the actual values. */
export class CommandClipboard {
  private last?: { id: string; text: string; draft: CommandDraft };

  constructor(private readonly catalog: CommandCatalog) {}

  copy(editor: Editor, data: DataTransfer) {
    this.last = undefined;
    const { selection, doc } = editor.state;
    if (selection.empty) { return false; }
    const draft = readDraft(doc.cut(selection.from, selection.to));
    if (!draft.some((part) => part.kind !== "text")) { return false; }
    const text = draft.map(part => {
      if (part.kind === "formatted") { return this.catalog.formats.text(part); }
      return part.kind === "text" ? part.text : referenceText(this.catalog, part);
    }).join("");
    this.last = { id: createId(), text, draft };
    data.setData("text/plain", text);
    data.setData(format, this.last.id);
    return true;
  }

  private withoutExistingSingles(editor: Editor, draft: CommandDraft) {
    const { from, to } = editor.state.selection;
    const existing = new Set<string>();
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name !== "commandReference" || (pos >= from && pos < to)) { return; }
      const ref = node.attrs as CommandReference;
      const command = this.catalog.find(ref)?.command;
      if (command && command.select !== "action" && command.instanceMode === "single") { existing.add(keyOf(ref)); }
    });
    const skipped = new Set(draft.flatMap(p => p.kind === "ref" && existing.has(keyOf(p)) ? [p.refId] : []));
    return draft.filter(p => p.kind === "ref" ? !skipped.has(p.refId)
      : p.kind !== "text" || !p.suffixOf || !skipped.has(p.suffixOf));
  }

  paste(editor: Editor, data: DataTransfer) {
    const text = data.getData("text/plain").replace(/\r\n?/g, "\n");
    if (text && editor.state.selection.$from.parent.type.spec.code) {
      editor.view.dispatch(editor.state.tr.insertText(text));
    } else if (this.last && text === this.last.text && data.getData(format) === this.last.id) {
      const draft = this.withoutExistingSingles(editor, this.last.draft);
      if (!draft.length) { return; }
      const nodes = draftContent(draft, true, this.catalog.formats);
      editor.commands.insertContent(nodes.some(node => node.type === "codeBlock") ? documentBlocks(nodes) : nodes);
    } else if (text) {
      editor.commands.insertContent(draftContent([{ kind: "text", text }]));
    }
  }
}
