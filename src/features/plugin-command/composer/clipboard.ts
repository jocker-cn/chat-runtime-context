import type { Editor } from "@tiptap/core";
import type { CommandCatalog } from "../catalog";
import type { CommandDraft } from "../contract";
import { createId } from "../contract";
import { draftContent, readDraft, referenceText } from "./document";

const format = "application/x-command-copy";

/** The clipboard contains display text and an opaque nonce. Only this live editor has the actual values. */
export function commandClipboard(catalog: CommandCatalog) {
  let last: { id: string; text: string; draft: CommandDraft } | undefined;
  return {
    copy(editor: Editor, data: DataTransfer) {
      last = undefined;
      const { selection, doc } = editor.state;
      if (selection.empty) return false;
      const draft = readDraft(doc.cut(selection.from, selection.to));
      if (!draft.some((part) => part.kind === "ref")) return false;
      const text = draft.map((part) => part.kind === "text" ? part.text : referenceText(catalog, part)).join("");
      last = { id: createId(), text, draft };
      data.setData("text/plain", text);
      data.setData(format, last.id);
      return true;
    },
    paste(editor: Editor, data: DataTransfer) {
      const text = data.getData("text/plain").replace(/\r\n?/g, "\n");
      if (last && text === last.text && data.getData(format) === last.id) {
        editor.commands.insertContent(draftContent(last.draft, true));
      } else if (text) {
        editor.commands.insertContent(draftContent([{ kind: "text", text }]));
      }
    },
  };
}
