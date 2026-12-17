import type { CommandCatalog } from "./catalog";
import { ReferenceView } from "./composer/ReferenceView";
import type { CommandDraft, DraftView } from "./contract";
import styles from "./composer/Composer.module.css";

/** Render the labels captured at send time, even if the plugin has since been removed. */
export function CommandMessageContent({ draft, text, catalog }: {
  draft?: CommandDraft | DraftView; text: string; catalog?: CommandCatalog;
}) {
  const valid = Array.isArray(draft) && draft.length && draft.every((part) =>
    part?.kind === "text" ? typeof part.text === "string" :
      part?.kind === "ref" && typeof part.refId === "string" && typeof part.label === "string");
  return (
    <p className={styles.message}>
      {valid ? draft.map((part) => part.kind === "text" ? part.text : (
        <ReferenceView key={part.refId} item={part} catalog={catalog} surface="message"/>
      )) : text}
    </p>
  );
}
