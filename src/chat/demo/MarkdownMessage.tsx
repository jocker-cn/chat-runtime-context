import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import ReactMarkdown, { type Components, type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { DemoMessageAction } from "./demoMessage";

export type MarkdownBlock =
  | { kind: "code"; offset: number; language: string; text: string }
  | { kind: "table"; offset: number; rows: string[][] };

export interface MarkdownMessageProps {
  onOpenLink?(url: string): void;
  renderBlock?(block: MarkdownBlock): ReactNode;
  restoreChart?(body: string): string;
  content: string;
  actions?: readonly DemoMessageAction[];
}

type Element = NonNullable<ExtraProps["node"]>;

interface FoldedFence {
  offset: number;
  removed: number;
  text?: string;
}

interface MarkdownSource {
  text: string;
  fences: FoldedFence[];
}

// A streaming revision must not send megabytes of chart JSON back through remark on every token.
// Fold only standalone fences, leave other code intact, and keep source offsets for resource IDs.
function foldCharts(content: string, restoreChart?: MarkdownMessageProps["restoreChart"]): MarkdownSource {
  const fences: FoldedFence[] = [];
  if (!restoreChart && content.length <= 8192) { return { text: content, fences }; }
  const opening = /^ {0,3}(`{3,}|~{3,})([^\n]*)\n/gm;
  // Positions are measured in three strings: compact input, folded Markdown and original text.
  let copied = 0, inputShrink = 0, originalShrink = 0;
  const parts: string[] = [];
  for (let start; (start = opening.exec(content));) {
    const marker = start[1]!, info = start[2]!.trim();
    if (marker[0] === "`" && info.includes("`")) { continue; }
    const body = opening.lastIndex;
    let end = -1, cursor = body;
    while (cursor < content.length) {
      const candidate = content.indexOf(marker, cursor);
      if (candidate < 0) { break; }
      cursor = candidate + marker.length;
      while (content[cursor] === marker[0]) cursor++;
      if (!/\n {0,3}$/.test(content.slice(Math.max(0, candidate - 4), candidate))) { continue; }
      while (content[cursor] === " " || content[cursor] === "\t" || content[cursor] === "\r") cursor++;
      if (cursor !== content.length && content[cursor] !== "\n") { continue; }
      end = content.lastIndexOf("\n", candidate) + 1;
      opening.lastIndex = cursor;
      break;
    }
    const limit = end < 0 ? content.length : end;
    if (/^chart(?:\s|$)/i.test(info)) {
      const raw = content.slice(body, limit);
      const text = end < 0 ? undefined : restoreChart?.(raw) ?? raw;
      if (raw.length <= 8192 && (text === raw || (!restoreChart && end < 0))) {
        if (end < 0) { break; }
        continue;
      }
      const markerOffset = start.index + start[0].indexOf(marker);
      const replacement = end < 0 ? "正在接收图表数据…" : "图表数据\n";
      parts.push(content.slice(copied, body), replacement);
      copied = limit;
      const offset = markerOffset - inputShrink;
      inputShrink += raw.length - replacement.length;
      originalShrink += (text?.length ?? raw.length) - replacement.length;
      fences.push({ offset, removed: originalShrink, text });
    }
    if (end < 0) { break; }
  }
  return { text: fences.length ? parts.join("") + content.slice(copied) : content, fences };
}

function originalOffset(offset: number, source: MarkdownSource) {
  return offset + (source.fences.findLast((item) => item.offset < offset)?.removed ?? 0);
}

// ReactMarkdown builds a <pre> even for an unterminated streamed fence.
function codeBlock(node: Element, source: MarkdownSource): MarkdownBlock | undefined {
  const offset = node.position?.start.offset;
  const end = node.position?.end.offset;
  if (offset === undefined || end === undefined || end - offset > 66000) { return; }
  const folded = source.fences.find((item) => item.offset === offset);
  if (folded) { return folded.text === undefined ? undefined
    : { kind: "code", language: "chart", text: folded.text, offset: originalOffset(offset, source) }; }
  const raw = source.text.slice(offset, end);
  const start = raw.match(/^(`{3,}|~{3,})[ \t]*([^\s]+)[^\n]*\n/);
  const close = raw.match(/\n {0,3}(`{3,}|~{3,})[ \t]*$/);
  const code = node.children[0];
  if (!start || !close || !close[1]!.startsWith(start[1]!) || code?.type !== "element") { return; }
  const text = code.children[0];
  if (text?.type === "text") { return { kind: "code", language: start[2]!, text: text.value, offset: originalOffset(offset, source) }; }
}

function tableBlock(node: Element, source: MarkdownSource): MarkdownBlock | undefined {
  const rows: string[][] = [];
  const offset = node.position?.start.offset;
  if (offset === undefined || (node.position?.end.offset ?? offset) - offset > 65536) { return; }
  for (const section of node.children) {
    if (section.type !== "element") { continue; }
    for (const row of section.children) {
      if (row.type !== "element" || row.tagName !== "tr") { continue; }
      const cells: string[] = [];
      for (const cell of row.children) {
        if (cell.type !== "element") { continue; }
        // Refuse mixed content instead of silently losing units, links or decorations.
        if (cell.children.length !== 1 || cell.children[0]?.type !== "text") { return; }
        cells.push(cell.children[0].value);
      }
      rows.push(cells);
    }
  }
  return { kind: "table", offset: originalOffset(offset, source), rows };
}

// Keep element component identities stable while a later paragraph is streamed.
const BlockContext = createContext<{
  source: MarkdownSource;
  renderBlock?: MarkdownMessageProps["renderBlock"];
}>({ source: { text: "", fences: [] } });

const components = {
  pre: function Code({ children, node, ...props }) {
    const { source, renderBlock } = useContext(BlockContext);
    const block = renderBlock && node && codeBlock(node, source);
    return (block && renderBlock?.(block)) ?? <pre {...props}>{children}</pre>;
  },
  table: function Table({ children, node }) {
    const { source, renderBlock } = useContext(BlockContext);
    const block = renderBlock && node && tableBlock(node, source);
    return <>
      <div className="markdown-table-scroll"><table>{children}</table></div>
      {block && renderBlock?.(block)}
    </>;
  },
  a: ({ children, href, node: _node, ...props }) => {
    const external = href?.startsWith("http://") || href?.startsWith("https://");

    return (
      <a
        {...props}
        href={href}
        target={external ? "_blank" : undefined}
        rel={external ? "noreferrer noopener" : undefined}
      >
        {children}
      </a>
    );
  },
} satisfies Components;

export function MarkdownMessage({
  content,
  actions = [],
  renderBlock,
  restoreChart,
  onOpenLink,
}: MarkdownMessageProps) {
  const [result, setResult] = useState<string>();
  const hasBlocks = !!renderBlock;
  const source = useMemo(() => hasBlocks ? foldCharts(content, restoreChart) : { text: content, fences: [] }, [content, hasBlocks, restoreChart]);
  const messageComponents = useMemo<Components>(
    () => ({
      ...components,
      // A reader may only follow explicit, approved links. Do not auto-load linked images there.
      ...(onOpenLink && { img: ({ alt }: { alt?: string }) => <span>{alt || "图片"}</span> }),
      a: (props) => {
        if (onOpenLink) {
          const href = props.href ?? "";
          if (!/^https?:\/\//i.test(href)) { return <span>{props.children}</span>; }
          return <a href={href} target="_blank" rel="noopener noreferrer"
            onClick={(event) => { event.preventDefault(); onOpenLink(href); }}>{props.children}</a>;
        }
        // Only actions explicitly supplied by this message can become buttons.
        const action = props.href?.startsWith("#action:")
          ? actions.find((item) => item.id === props.href?.slice("#action:".length))
          : undefined;

        if (action) {
          return (
            <button
              type="button"
              className="markdown-message-inline-action"
              onClick={() => setResult(action.result)}
            >
              {props.children}
            </button>
          );
        }

        const Link = components.a;
        return <Link {...props} />;
      },
    }),
    [actions, onOpenLink],
  );

  return (
    <div className="markdown-message">
      <BlockContext.Provider value={{ source, renderBlock }}>
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={messageComponents}>
          {source.text}
        </ReactMarkdown>
      </BlockContext.Provider>
      {actions.length > 0 && (
        <div className="markdown-message-actions" aria-label="Message actions">
          {actions.map((action) => (
            <button
              key={action.id}
              type="button"
              onClick={() => setResult(action.result)}
            >
              {action.label}
            </button>
          ))}
        </div>
      )}
      {result && (
        <output className="markdown-message-result" role="status">
          {result}
        </output>
      )}
    </div>
  );
}
