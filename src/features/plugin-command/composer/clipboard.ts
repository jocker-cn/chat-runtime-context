import type { Editor } from "@tiptap/core";
import type { CommandCatalog } from "../catalog";
import type { CommandDraft } from "../contract";
import { createId } from "../contract";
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
    if (!draft.some((part) => part.kind === "ref")) { return false; }
    const text = draft.map((part) => part.kind === "text" ? part.text : referenceText(this.catalog, part)).join("");
    this.last = { id: createId(), text, draft };
    data.setData("text/plain", text);
    data.setData(format, this.last.id);
    return true;
  }

  paste(editor: Editor, data: DataTransfer) {
    const text = data.getData("text/plain").replace(/\r\n?/g, "\n");
    if (this.last && text === this.last.text && data.getData(format) === this.last.id) {
      editor.commands.insertContent(draftContent(this.last.draft, true));
    } else if (text) {
      editor.commands.insertContent(draftContent([{ kind: "text", text }]));
    }
  }
}
