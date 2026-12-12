import { useMemo, useRef, useState } from "react";
import {
  addSkillFile, attachReference, referenceLink, removeSkillFile, skillEditorView, skillSlug,
  updateSkillField, updateSkillFile, type SkillEditorModel,
} from "../controllers/skillEditorModel";
import { parseSkillDocument } from "../adapters/skillDocument";
import {
  assertPackageSafety, bundleFromMarkdown, decodeText, encodeText, importSkillZip, packageLimits,
} from "../adapters/skillPackage";
import { SkillMarkdown } from "./SkillMarkdown";
import styles from "./SkillEditor.module.css";

const MAIN = "SKILL.md";
type Mode = "edit" | "source" | "preview";
type Upload = "package" | "references" | "assets";
const referenceType = /\.(md|markdown|mdx|txt)$/i;

export function downloadSkillFile(name: string, bytes: Uint8Array) {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: name.endsWith(".zip") ? "application/zip" : "application/octet-stream" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The form, source and preview are views of the same SKILL.md and package files. */
export function SkillEditor({ model, update, onReading, allowImport = false }: {
  model: SkillEditorModel; update?(next: SkillEditorModel): void; allowImport?: boolean; onReading?(value: boolean): void;
}) {
  const [path, setPath] = useState(MAIN);
  const [mode, setMode] = useState<Mode>(update ? "edit" : "preview");
  const [fileName, setFileName] = useState<string>();
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const [preserveName, setPreserveName] = useState(!allowImport || !!model.displayName && skillSlug(model.displayName) !== model.bundle.rootDirectory);
  const upload = useRef<HTMLInputElement>(null);
  const uploadType = useRef<Upload>("assets");
  const view = useMemo(() => skillEditorView(model, path), [model, path]);
  const main = path === MAIN;
  const body = main ? view.body : view.text;
  const files = model.bundle.files.filter((f) => f.path !== MAIN);
  const report = (reason: unknown) => setError(reason instanceof Error ? reason.message : "文件操作失败。");

  function open(next: string, preview = mode === "preview") {
    setPath(next);
    setMode(preview ? "preview" : "edit");
    setError("");
    setFileName(undefined);
  }
  function change(edit: () => SkillEditorModel) {
    try {
      update?.(edit());
      setError("");
    } catch (reason) { report(reason); }
  }
  function selectFile(type: Upload) {
    const input = upload.current!;
    uploadType.current = type;
    input.accept = type === "package" ? ".zip,.md" : type === "references" ? ".md,.markdown,.mdx,.txt" : "";
    input.value = "";
    input.click();
  }
  async function addFile(file: File) {
    const type = uploadType.current;
    setReading(true);
    onReading?.(true);
    try {
      const zip = type === "package" && /\.zip$/i.test(file.name);
      if (file.size > (zip ? packageLimits.archiveBytes : packageLimits.fileBytes)) throw new Error("文件过大，单文件上限 2 MiB，ZIP 上限 12 MiB。");
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (type === "package") {
        const bundle = zip ? importSkillZip(bytes) : bundleFromMarkdown(decodeText(bytes));
        const parsed = parseSkillDocument(decodeText(bundle.files.find((item) => item.path === MAIN)!.bytes));
        if ((model.displayName || view.body || files.length) && !window.confirm("用导入的文件包替换当前草稿内容？")) return;
        update?.({ bundle, displayName: parsed.metadata?.name || bundle.rootDirectory, tags: "" });
        setPreserveName(true);
        open(MAIN, false);
        if (!parsed.metadata) setMode("source");
      } else {
        const next = `${type}/${file.name}`;
        const reference = type === "references";
        if (reference) {
          if (!referenceType.test(file.name)) throw new Error("参考文档支持 Markdown 和 TXT 文件。");
          decodeText(bytes);
        }
        const changed = reference ? attachReference(model, next, bytes) : addSkillFile(model, next, bytes);
        assertPackageSafety(changed.bundle);
        update?.(changed);
        open(reference ? next : MAIN, false);
      }
    } catch (reason) { report(reason); }
    finally { setReading(false); onReading?.(false); }
  }

  function createReference() {
    const name = fileName?.trim();
    if (!name || name.includes("/") || name.includes("\\") || name === "." || name === "..") {
      setError("输入文件名即可，例如 guide.md。");
      return;
    }
    const next = `references/${referenceType.test(name) ? name : name + ".md"}`;
    change(() => {
      const result = attachReference(model, next, encodeText(""));
      open(next, false);
      return result;
    });
  }
  function remove() {
    if (!window.confirm(`从文件包移除 ${path}？`)) return;
    change(() => {
      const next = removeSkillFile(model, path);
      const body = view.body.replaceAll(referenceLink(path), "").trimEnd();
      open(MAIN, false);
      return view.body.includes(referenceLink(path)) ? updateSkillField(next, "body", body) : next;
    });
  }
  function updateSource(source: string) {
    const parsed = parseSkillDocument(source);
    const next = updateSkillFile(model, MAIN, source);
    setPreserveName(true);
    if (parsed.metadata) next.bundle.rootDirectory = parsed.metadata.name;
    return next;
  }

  return (
    <fieldset className={styles.editor} disabled={reading}>
      {update && main && <>
        <div className={styles.bar}>
          <label>Skill 名称<input value={model.displayName} maxLength={160} placeholder="例如，发布风险检查"
            onChange={(e) => change(() => {
              const displayName = e.target.value;
              const next = preserveName ? model : updateSkillField(model, "name", skillSlug(displayName));
              return { ...next, displayName };
            })}/></label>
          {allowImport && <button type="button" onClick={() => selectFile("package")}>导入 SKILL.md 或 ZIP</button>}
        </div>
        {mode !== "source" && <label>描述<textarea value={view.details.summary} maxLength={1024} rows={2}
          placeholder="这个 Skill 能做什么，什么时候使用？"
          onChange={(e) => change(() => updateSkillField(model, "description", e.target.value))}/></label>}
      </>}
      {(update || !main) && <div className={styles.bar}>
        {!main && <button type="button" onClick={() => open(MAIN)}>‹ 返回正文</button>}
        <strong>{main ? "工作流指令" : path}</strong>
        {update && view.text !== undefined && <div className={styles.modes}>
          <button type="button" aria-pressed={mode === "edit"} onClick={() => setMode("edit")}>编辑</button>
          <button type="button" aria-pressed={mode === "preview"} onClick={() => setMode("preview")}>预览</button>
          {main && <button type="button" aria-pressed={mode === "source"} onClick={() => setMode("source")}>源码</button>}
        </div>}
      </div>}
      {view.text === undefined ? <div className={styles.fileInfo}>
        <span>{view.selected?.bytes.length.toLocaleString()} 字节 · 二进制附件</span>
      </div> : mode === "preview" ? (
        <SkillMarkdown key={path} path={path} text={body ?? ""} bundle={model.bundle} open={open}/>
      ) : (
        <textarea className={styles.source} rows={main ? 8 : 12} aria-label={main ? mode === "source" ? "SKILL.md 源码" : "Skill 工作流指令" : path}
          placeholder={main ? "用 Markdown 写下处理步骤、输出要求和注意事项…" : "用 Markdown 编写参考内容…"}
          value={mode === "source" ? view.source : body} onChange={(e) => change(() => {
            const value = e.target.value;
            if (!main) return updateSkillFile(model, path, value);
            return mode === "source" ? updateSource(value) : updateSkillField(model, "body", value);
          })}/>
      )}
      {!main && view.selected && <div className={styles.bar}>
        <button type="button" onClick={() => downloadSkillFile(path.split("/").at(-1)!, view.selected!.bytes)}>下载文件</button>
        {update && <button type="button" onClick={remove}>移除文件</button>}
      </div>}
      {update && main && <>
        <div className={styles.files}>
          <div className={styles.bar}>
            <strong>参考文档</strong>
            <button type="button" onClick={() => setFileName("")}>＋ 新建文档</button>
            <button type="button" onClick={() => selectFile("references")}>上传文档</button>
          </div>
          <small>保存在 references/，自动将链接加入正文。发送时带上已链接的文档。</small>
          {fileName !== undefined && <div className={styles.bar}>
            <label className={styles.filename}><span>references/</span>
              <input autoFocus aria-label="参考文档文件名" placeholder="guide.md" value={fileName}
                onChange={(e) => setFileName(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) createReference(); }}/>
            </label>
            <button type="button" onClick={createReference}>创建文档</button>
            <button type="button" onClick={() => setFileName(undefined)}>取消</button>
          </div>}
          <div className={styles.bar}>
            <strong>附件</strong>
            <button type="button" onClick={() => selectFile("assets")}>＋ 添加附件</button>
          </div>
          <small>保存在 assets/，随包发布，内容不会自动发送给模型。</small>
        </div>
        <input ref={upload} type="file" hidden aria-label="选择 Skill 文件"
          onChange={(e) => { const file = e.target.files?.[0]; if (file) void addFile(file); }}/>
      </>}
      {main && files.length > 0 && <div className={styles.list} aria-label="包内文件">
        {files.map((file) => <button type="button" key={file.path} onClick={() => open(file.path)}>{file.path}</button>)}
      </div>}
      {update && main && <details>
        <summary>更多设置</summary>
        <div className={styles.bar}>
          <label>标签<input value={model.tags} placeholder="用逗号分隔" onChange={(e) => update({ ...model, tags: e.target.value })}/></label>
        </div>
      </details>}
      {update && mode === "source" && view.diagnostics.map((issue, i) =>
        <small key={i}>{issue.path} {issue.line ? `第 ${issue.line} 行` : ""} · {issue.message}</small>)}
      {reading && <small role="status">正在读取文件…</small>}
      {error && <small role="alert">{error}</small>}
    </fieldset>
  );
}
