import type { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { isJson } from "../catalog";
import { dispatchEdit, replaceRange, type CommandRange } from "../composer/document";
import { formattedNode } from "./content";
import type { FormatRegistry, InsertPosition, InsertRequest, FormattedPart } from "./formats";

export function target(editor: Editor, at: InsertPosition = "cursor", trigger?: number): CommandRange {
  const { doc, selection } = editor.state;
  if (at === "selection") { return { from: selection.from, to: selection.to }; }
  let pos = selection.head;
  if (at === "trigger") { pos = trigger ?? pos; }
  else if (at === "start") { pos = doc.firstChild?.type.spec.code ? 0 : TextSelection.atStart(doc).from; }
  else if (at === "end") { pos = doc.lastChild?.type.spec.code ? doc.content.size : TextSelection.atEnd(doc).to; }
  else if (at !== "cursor") { throw new Error("Invalid insertion position."); }
  return { from: pos, to: pos };
}

function insertBlock(editor: Editor, { from, to }: CommandRange, part: FormattedPart) {
  const tr = editor.state.tr;
  const node = editor.schema.nodeFromJSON(formattedNode(part));
  const start = tr.doc.resolve(from);
  if (start.parent.isTextblock && start.parentOffset === 0 && start.end() === to) {
    tr.replaceWith(start.before(), start.after(), node);
  } else { tr.replaceRangeWith(from, to, node); }
  let caret: number | undefined;
  tr.doc.descendants((child, pos) => {
    if (child === node) { caret = pos + 1 + node.content.size; }
    return caret === undefined;
  });
  if (caret === undefined) { throw new Error("Cannot insert a code block here."); }
  dispatchEdit(editor, tr, caret);
}

function literal(editor: Editor, range: CommandRange, value: InsertRequest["value"]) {
  if (typeof value !== "string" || !value) { throw new Error("Expected non-empty text."); }
  const text = value.replace(/\r\n?/g, "\n");
  if (editor.state.doc.resolve(range.from).parent.type.spec.code) {
    const tr = editor.state.tr.insertText(text, range.from, range.to);
    dispatchEdit(editor, tr, tr.mapping.map(range.to));
  } else { replaceRange(editor, range, [{ kind: "text", text }], { focus: false }); }
}

export function writeContent(editor: Editor, range: CommandRange, request: InsertRequest, formats: FormatRegistry) {
  const { value, format } = request;
  if (format === "text") { return literal(editor, range, value); }
  if (!isJson(value)) { throw new Error("Invalid format value."); }
  const part = formats.create(format, value);
  if (part.content.type === "codeBlock") { return insertBlock(editor, range, part); }
  replaceRange(editor, range, [part], { focus: false, formats });
}
