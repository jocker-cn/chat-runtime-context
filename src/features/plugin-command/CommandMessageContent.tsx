import type { DraftView } from "./contract";
import styles from "./composer/Composer.module.css";

/** Render the labels captured at send time, even if the plugin has since been removed. */
export function CommandMessageContent({ draft, text }: { draft?: DraftView; text: string }) {
  const valid = Array.isArray(draft) && draft.length && draft.every((part) =>
    part?.kind === "text" ? typeof part.text === "string" :
      part?.kind === "ref" && typeof part.refId === "string" && typeof part.label === "string");
  return (
    <p className={styles.message}>
      {valid ? draft.map((part) => part.kind === "text" ? part.text : (
        <span key={part.refId} data-command-ref={part.refId} title={part.label}>
          <span>{part.label}</span>
        </span>
      )) : text}
    </p>
  );
}
