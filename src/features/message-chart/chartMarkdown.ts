import { inlineLimit } from "./chartText";

interface FoldedFence {
  offset: number;
  removed: number;
  text?: string;
}

export interface MarkdownSource {
  text: string;
  fences: FoldedFence[];
}

interface Folding {
  fences: FoldedFence[];
  copied: number;
  inputShrink: number;
  originalShrink: number;
  parts: string[];
}

type Restore = (body: string) => string;

function closingFence(content: string, marker: string, cursor: number) {
  while (cursor < content.length) {
    const candidate = content.indexOf(marker, cursor);
    if (candidate < 0) { return; }
    cursor = candidate + marker.length;
    while (content[cursor] === marker[0]) { cursor++; }
    if (!/\n {0,3}$/.test(content.slice(Math.max(0, candidate - 4), candidate))) { continue; }
    while (content[cursor] === " " || content[cursor] === "\t" || content[cursor] === "\r") { cursor++; }
    if (cursor === content.length || content[cursor] === "\n") {
      return { start: content.lastIndexOf("\n", candidate) + 1, end: cursor };
    }
  }
}

// Retain positions in compact input, folded Markdown and the original message.
function fold(state: Folding, content: string, opening: RegExpExecArray, end?: number, restore?: Restore) {
  const body = opening.index + opening[0].length;
  const raw = content.slice(body, end);
  const text = end === undefined ? undefined : restore?.(raw) ?? raw;
  if (raw.length <= inlineLimit && (text === raw || (!restore && end === undefined))) { return; }
  const marker = opening.index + opening[0].indexOf(opening[1]!);
  const offset = marker - state.inputShrink;
  const replacement = end === undefined ? "正在接收图表数据…" : "图表数据\n";
  state.parts.push(content.slice(state.copied, body), replacement);
  state.copied = end ?? content.length;
  state.inputShrink += raw.length - replacement.length;
  state.originalShrink += (text?.length ?? raw.length) - replacement.length;
  state.fences.push({ offset, removed: state.originalShrink, text });
}

// Keep complete chart bodies out of repeated Markdown parsing while a response is streaming.
export function foldCharts(content: string, restore?: Restore): MarkdownSource {
  if (!restore && content.length <= inlineLimit) { return { text: content, fences: [] }; }
  const state: Folding = { copied: 0, inputShrink: 0, originalShrink: 0, parts: [], fences: [] };
  const opening = /^ {0,3}(`{3,}|~{3,})([^\n]*)\n/gm;
  for (let start; (start = opening.exec(content));) {
    const marker = start[1]!, info = start[2]!.trim();
    if (marker[0] === "`" && info.includes("`")) { continue; }
    const close = closingFence(content, marker, opening.lastIndex);
    if (/^chart(?:\s|$)/i.test(info)) { fold(state, content, start, close?.start, restore); }
    if (!close) { break; }
    opening.lastIndex = close.end;
  }
  const text = state.fences.length ? state.parts.join("") + content.slice(state.copied) : content;
  return { text, fences: state.fences };
}

export function originalOffset(offset: number, source: MarkdownSource) {
  return offset + (source.fences.findLast((item) => item.offset < offset)?.removed ?? 0);
}
