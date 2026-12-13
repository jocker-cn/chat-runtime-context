import { useEffect, useRef, useState } from "react";
import { exportSkillZip, type SkillEditorModel } from "../../ai-config";
import { downloadSkillFile } from "../../ai-config/ui/SkillEditor";
import type { CommandCatalog } from "../catalog";
import type { CommandSubmission } from "../contract";
import { CommandComposer } from "../composer/CommandComposer";
import styles from "./PluginSettings.module.css";

export function useResourceActions(signal?: AbortSignal) {
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<CommandCatalog>();
  async function run(action: () => Promise<void> | void) {
    setBusy(true);
    setError("");
    try { await action(); }
    catch (reason) {
      if (!signal?.aborted) { setError(reason instanceof Error ? reason.message : "操作失败，请重试。"); }
    } finally { if (!signal?.aborted) { setBusy(false); } }
  }
  return { busy, locked: busy || reading, setReading, error, setError, preview, setPreview, run };
}

export function ExportSkill({ model, actions }: { model: SkillEditorModel; actions: ReturnType<typeof useResourceActions> }) {
  function download() {
    downloadSkillFile(`${model.bundle.rootDirectory}.zip`, exportSkillZip(model.bundle));
  }
  return <button type="button" disabled={actions.locked} onClick={() => void actions.run(download)}>导出 ZIP</button>;
}

export function Trial({ catalog }: { catalog: CommandCatalog }) {
  const [result, setResult] = useState<CommandSubmission>();
  const root = useRef<HTMLElement>(null);
  useEffect(() => { root.current?.scrollIntoView?.({ block: "start" }); }, []);
  return (
    <section ref={root} className={styles.trial} aria-label="试用命令">
      <p className={styles.hint}>输入 @ 选择命令。这里只预览发送内容，不会请求模型。</p>
      <CommandComposer catalog={catalog} menuPlacement="below" onSend={(data) => setResult(data)}/>
      {result && <pre className={styles.payload}>{JSON.stringify(result, null, 2)}</pre>}
    </section>
  );
}
