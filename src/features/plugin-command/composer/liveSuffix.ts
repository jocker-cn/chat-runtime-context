import { Mark, type JSONContent } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";

// A non-inclusive mark tracks provenance without styling the text or extending into subsequent typing.
export const liveSuffix = Mark.create({
  name: "commandSuffix",
  inclusive: false,
  keepOnSplit: false,
  addAttributes: () => ({
    owner: { default: null, rendered: false },
    original: { default: null, rendered: false },
  }),
  renderHTML: () => ["span", 0],
});

export function suffixOwner(node: PMNode) {
  const mark = node.marks.find((item) => item.type.name === liveSuffix.name);
  const text = node.type.name === "hardBreak" ? "\n" : node.text;
  return mark && text === mark.attrs.original ? mark.attrs.owner as string : undefined;
}

export function appendTextNodes(content: JSONContent[], text: string, owner?: string) {
  const append = (node: JSONContent) => {
    if (owner) { node.marks = [{ type: liveSuffix.name, attrs: { owner, original: node.text ?? "\n" } }]; }
    content.push(node);
  };
  text.split("\n").forEach((line, index) => {
    if (index) { append({ type: "hardBreak" }); }
    if (line) { append({ type: "text", text: line }); }
  });
}

export function afterSuffix(doc: PMNode, at: number, refId: string) {
  let node = doc.nodeAt(at);
  while (node && suffixOwner(node) === refId) {
    at += node.nodeSize;
    node = doc.nodeAt(at);
  }
  return at;
}

export function removeSuffixes(tr: Transaction, removed: Set<string>) {
  if (!removed.size) { return; }
  const ranges: { from: number; to: number }[] = [];
  tr.doc.descendants((node, pos) => {
    const owner = suffixOwner(node);
    if (owner && removed.has(owner)) { ranges.push({ from: pos, to: pos + node.nodeSize }); }
  });
  for (const { from, to } of ranges.reverse()) { tr.delete(from, to); }
}
