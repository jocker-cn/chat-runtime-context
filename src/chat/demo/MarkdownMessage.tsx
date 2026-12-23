import { createContext, useContext, useMemo, useState, type ComponentProps, type ReactNode } from "react";
import ReactMarkdown, { type Components, type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import { foldCharts, originalOffset, type MarkdownSource } from "../../features/message-chart";
import type { DemoMessageAction } from "./demoMessage";

export type MarkdownBlock =
  | { kind: "code"; offset: number; language: string; text: string }
  | { kind: "table"; offset: number; rows: string[][] };

export interface MarkdownMessageProps {
  streaming?: boolean;
  onOpenLink?(url: string): void;
  renderBlock?(block: MarkdownBlock): ReactNode;
  restoreChart?(body: string): string;
  content: string;
  actions?: readonly DemoMessageAction[];
}

type Element = NonNullable<ExtraProps["node"]>;

// ReactMarkdown builds a <pre> even for an unterminated streamed fence.
function codeBlock(node: Element, source: MarkdownSource): MarkdownBlock | undefined {
  const offset = node.position?.start.offset;
  const end = node.position?.end.offset;
  if (offset === undefined || end === undefined || end - offset > 66000) { return; }
  const folded = source.fences.find((item) => item.offset === offset);
  if (folded) {
    if (folded.text === undefined) { return; }
    return { kind: "code", language: "chart", text: folded.text, offset: originalOffset(offset, source) };
  }
  return fencedCode(node, source.text.slice(offset, end), originalOffset(offset, source));
}

function fencedCode(node: Element, raw: string, offset: number): MarkdownBlock | undefined {
  const start = raw.match(/^(`{3,}|~{3,})[ \t]*([^\s]+)[^\n]*\n/);
  const close = raw.match(/\n {0,3}(`{3,}|~{3,})[ \t]*$/);
  const code = node.children[0];
  if (!start || !close || !close[1]!.startsWith(start[1]!) || code?.type !== "element") { return; }
  const text = code.children[0];
  if (text?.type === "text") { return { kind: "code", language: start[2]!, text: text.value, offset }; }
}

function plainCells(row: Element) {
  const cells: string[] = [];
  for (const cell of row.children) {
    if (cell.type !== "element") { continue; }
    // Refuse mixed content instead of silently losing units, links or decorations.
    if (cell.children.length !== 1 || cell.children[0]?.type !== "text") { return; }
    cells.push(cell.children[0].value);
  }
  return cells;
}

function tableBlock(node: Element, source: MarkdownSource): MarkdownBlock | undefined {
  const rows: string[][] = [];
  const offset = node.position?.start.offset;
  if (offset === undefined || (node.position?.end.offset ?? offset) - offset > 65536) { return; }
  for (const section of node.children) {
    if (section.type !== "element") { continue; }
    for (const row of section.children) {
      if (row.type !== "element" || row.tagName !== "tr") { continue; }
      const cells = plainCells(row);
      if (!cells) { return; }
      rows.push(cells);
    }
  }
  return { kind: "table", offset: originalOffset(offset, source), rows };
}

interface MessageContext extends Omit<MarkdownMessageProps, "content" | "restoreChart"> {
  source: MarkdownSource;
  setResult?(value: string): void;
}

// Keep element component identities stable while a later paragraph is streamed.
const BlockContext = createContext<MessageContext>({ source: { text: "", fences: [] } });

function ReaderLink({ href = "", children, open }: { href?: string; children?: ReactNode; open(url: string): void }) {
  if (!/^https?:\/\//i.test(href)) { return <span>{children}</span>; }
  return <a href={href} target="_blank" rel="noopener noreferrer"
    onClick={(event) => { event.preventDefault(); open(href); }}>{children}</a>;
}

function MessageLink({ children, href, node: _node, ...props }: ComponentProps<"a"> & ExtraProps) {
  const { onOpenLink, actions, setResult } = useContext(BlockContext);
  if (onOpenLink) { return <ReaderLink href={href} open={onOpenLink}>{children}</ReaderLink>; }
  // Only actions explicitly supplied by this message can become buttons.
  const id = href?.startsWith("#action:") ? href.slice("#action:".length) : undefined;
  const action = id === undefined ? undefined : actions?.find((item) => item.id === id);
  if (action) {
    return <button type="button" className="markdown-message-inline-action"
      onClick={() => setResult?.(action.result)}>{children}</button>;
  }
  const external = href?.startsWith("http://") || href?.startsWith("https://");
  return <a {...props} href={href} target={external ? "_blank" : undefined}
    rel={external ? "noreferrer noopener" : undefined}>{children}</a>;
}

const components = {
  pre: function Code({ children, node, ...props }) {
    const { source, renderBlock, streaming } = useContext(BlockContext);
    const block = renderBlock && node && codeBlock(node, source);
    const code = node?.children[0];
    if (!block && streaming && renderBlock && code?.type === "element" &&
        Array.isArray(code.properties.className) && code.properties.className.includes("language-file")) {
      return <span role="status">正在生成文件…</span>;
    }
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
  a: MessageLink,
} satisfies Components;

// A reader may only follow explicit, approved links. Do not auto-load linked images there.
const readerComponents: Components = {
  ...components,
  img: ({ alt }) => <span>{alt || "图片"}</span>,
};

export function MarkdownMessage({ content, actions = [], renderBlock, restoreChart, onOpenLink, streaming }: MarkdownMessageProps) {
  const [result, setResult] = useState<string>();
  const hasBlocks = !!renderBlock;
  const source = useMemo(() => hasBlocks ? foldCharts(content, restoreChart) : { text: content, fences: [] },
    [content, hasBlocks, restoreChart]);
  return (
    <div className="markdown-message">
      <BlockContext.Provider value={{ source, renderBlock, actions, onOpenLink, setResult, streaming }}>
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={onOpenLink ? readerComponents : components}>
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
