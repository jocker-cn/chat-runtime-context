import { Mark, type JSONContent } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import type { FormatContent, FormattedPart } from "./formats";

// Code excludes other marks. Attach metadata to the native code mark and block directly.
export const commandFormat = Mark.create({
  name: "commandFormat", inclusive: false, keepOnSplit: false,
  addGlobalAttributes: () => [{
    types: ["commandFormat", "code", "codeBlock"],
    attributes: {
      formatId: { default: null, renderHTML: attrs => attrs.formatId ? { "data-command-format": attrs.formatId } : {} },
      formatVersion: { default: null, rendered: false },
    },
  }],
  renderHTML: ({ HTMLAttributes }) => ["span", HTMLAttributes, 0],
});

export function formattedNode({ format, version, content }: FormattedPart): JSONContent {
  const attrs = { formatId: format, formatVersion: version };
  if (content.type === "codeBlock") {
    return { type: "codeBlock", attrs: { ...attrs, language: content.language ?? null },
      content: content.text ? [{ type: "text", text: content.text }] : [] };
  }
  const code = content.marks?.some(mark => mark.type === "code");
  const identity = { type: code ? "code" : "commandFormat", attrs };
  const marks = code ? [identity] : [identity, ...content.marks?.map(({ type }) => ({ type })) ?? []];
  return { type: "text", text: content.text, marks };
}

function part(format: string, version: number, content: FormatContent): FormattedPart {
  return { kind: "formatted", format, version, content };
}

export function readFormatted(node: PMNode) {
  if (node.type.name === "codeBlock") {
    const { formatId, formatVersion, language } = node.attrs;
    return part(formatId ?? "codeBlock", formatVersion ?? 1, {
      type: "codeBlock", text: node.textContent, ...(language ? { language } : {}),
    });
  }
  if (!node.isText) { return; }
  const identity = node.marks.find(mark => mark.type.name === "commandFormat" || mark.type.name === "code");
  if (!identity) { return; }
  const marks = node.marks.filter(mark => mark.type.name !== "commandFormat").map(mark => ({ type: mark.type.name }));
  return part(identity.attrs.formatId ?? "inlineCode", identity.attrs.formatVersion ?? 1,
    { type: "text", text: node.text!, ...(marks.length ? { marks } : {}) } as FormatContent);
}

/** readDraft records one newline between text blocks. Restore those boundaries without doubling them. */
export function documentBlocks(nodes: JSONContent[]) {
  const blocks: JSONContent[] = [];
  let inline: JSONContent[] = [];
  for (const node of nodes) {
    if (node.type !== "codeBlock") { inline.push(node); continue; }
    const adjacent = inline.length === 1 && inline[0].type === "hardBreak" && blocks.length;
    if (!adjacent && inline.length) { blocks.push(paragraph(inline, !!blocks.length, true)); }
    blocks.push(node);
    inline = [];
  }
  if (inline.length || !blocks.length) { blocks.push(paragraph(inline, !!blocks.length, false)); }
  return blocks;
}

function paragraph(nodes: JSONContent[], after: boolean, before: boolean): JSONContent {
  if (after && nodes[0]?.type === "hardBreak") { nodes.shift(); }
  if (before && nodes.at(-1)?.type === "hardBreak") { nodes.pop(); }
  return { type: "paragraph", content: nodes };
}
