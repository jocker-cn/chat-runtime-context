import type { ReactNode } from "react";
import type { CommandCatalog } from "./catalog";
import { ReferenceView } from "./composer/ReferenceView";
import type { CommandDraft, DraftView } from "./contract";
import { builtinFormats, type FormattedPart } from "./insertion/formats";
import styles from "./composer/Composer.module.css";

const tags = { bold: "strong", italic: "em", strike: "s", underline: "u", code: "code" } as const;

function FormattedContent({ part, catalog }: { part: FormattedPart; catalog?: CommandCatalog }) {
  const { content, format } = part;
  if (!(catalog?.formats ?? builtinFormats).accepts(part)) { return <>{content.text}</>; }
  if (content.type === "codeBlock") {
    return <pre data-command-format={format}><code data-language={content.language}>{content.text}</code></pre>;
  }
  if (content.marks?.some(mark => mark.type === "code")) {
    return <code data-command-format={format}>{content.text}</code>;
  }
  const children = content.marks?.reduce<ReactNode>((inner, mark) => {
    const Tag = tags[mark.type];
    return <Tag>{inner}</Tag>;
  }, content.text);
  return <span data-command-format={format}>{children ?? content.text}</span>;
}

/** Render the labels captured at send time, even if the plugin has since been removed. */
export function CommandMessageContent({ draft, text, catalog }: {
  draft?: CommandDraft | DraftView; text: string; catalog?: CommandCatalog;
}) {
  const valid = Array.isArray(draft) && draft.length && draft.every((part) =>
    part?.kind === "text" ? typeof part.text === "string" :
      part?.kind === "formatted" ? typeof part.content?.text === "string" :
        part?.kind === "ref" && typeof part.refId === "string" && typeof part.label === "string");
  const formatted = valid && draft.some(part => part.kind === "formatted");
  const Container = formatted ? "div" : "p";
  return (
    <Container className={styles.message} data-command-surface="message">
      {valid ? draft.map((part, i) => {
        if (part.kind === "text") { return part.text; }
        if (part.kind === "formatted") { return <FormattedContent key={i} part={part} catalog={catalog}/>; }
        return <ReferenceView key={part.refId} item={part} catalog={catalog} surface="message"/>;
      }) : text}
    </Container>
  );
}
