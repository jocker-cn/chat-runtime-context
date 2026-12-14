import { useState, type ChangeEvent, type Dispatch, type SetStateAction } from "react";
import type { WorkbenchViewProps } from "./contract";
import type { WorkbenchStore } from "./WorkbenchStore";
import styles from "./Files.module.css";

interface FilePreview { name?: string; text?: string; error?: string }

function selectedFile(event: ChangeEvent<HTMLInputElement>) {
  const file = event.target.files?.[0];
  event.target.value = "";
  return file;
}

function useFilePreview(signal: AbortSignal) {
  const [preview, setPreview] = useState<FilePreview>({});
  const [loading, setLoading] = useState(false);
  function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = selectedFile(event);
    if (!file || loading) { return; }
    if (!/\.(md|txt|log|csv|json)$/i.test(file.name) || file.size > 1024 * 1024) {
      return setPreview({ ...preview, error: "Choose a Markdown, TXT, LOG, CSV or JSON file up to 1 MB." });
    }
    setLoading(true);
    setPreview({ ...preview, error: undefined });
    void readFile(file, signal, setPreview, () => setLoading(false));
  }
  return { ...preview, loading, choose };
}

async function readFile(file: File, signal: AbortSignal, setPreview: Dispatch<SetStateAction<FilePreview>>, done: () => void) {
  try {
    const text = await file.text();
    if (!signal.aborted) { setPreview({ name: file.name, text }); }
  } catch {
    if (!signal.aborted) { setPreview((old) => ({ ...old, error: "Could not read the file." })); }
  } finally {
    if (!signal.aborted) { done(); }
  }
}

/** The browser grants access only to a file the user picked. Never interpret its contents as markup. */
function LocalFile({ signal }: WorkbenchViewProps) {
  const { name, text, error, loading, choose } = useFilePreview(signal);
  return <div className={styles.file}>
    <label>{name || "本地文件"}
      <input type="file" accept=".md,.txt,.log,.csv,.json" aria-label="选择本地文件" disabled={loading} onChange={choose} />
    </label>
    <p>仅本地只读预览，不上传。支持 1 MB 以内的 Markdown、TXT、LOG、CSV 和 JSON 文件。</p>
    {error && <p role="alert">{error}</p>}
    {text !== undefined && <pre>{text || "空文件"}</pre>}
  </div>;
}

export function registerLocalFiles(workbench: WorkbenchStore) {
  const removeView = workbench.registerView("local.reader", LocalFile);
  const removeProvider = workbench.registerProvider({
    type: "local", views: ["local.reader"],
    shortcuts: [{ title: "本地文件", icon: "folder", target: { type: "local", id: "reader" } }],
    canOpen: ({ id }) => id === "reader",
    resolve: () => ({ title: "本地文件", icon: "folder", view: "local.reader" }),
  });
  return () => { removeProvider(); removeView(); };
}
