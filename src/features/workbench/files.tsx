import { useState, type ChangeEvent } from "react";
import type { WorkbenchViewProps } from "./contract";
import type { WorkbenchStore } from "./WorkbenchStore";
import styles from "./Files.module.css";

/** The browser grants access only to a file the user picked. Never interpret its contents as markup. */
function LocalFile({ signal }: WorkbenchViewProps) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [text, setText] = useState<string>();
  const [loading, setLoading] = useState(false);
  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || loading) return;
    setError("");
    if (!/\.(md|txt|log|csv|json)$/i.test(file.name) || file.size > 1024 * 1024) {
      setError("请选择不超过 1 MB 的 Markdown、TXT、LOG、CSV 或 JSON 文件。");
      return;
    }
    setLoading(true);
    try {
      const content = await file.text();
      if (!signal.aborted) { setName(file.name); setText(content); }
    } catch {
      if (!signal.aborted) setError("文件读取失败。");
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }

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
