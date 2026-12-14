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

interface EditorProps {
  model: SkillEditorModel;
  update?(next: SkillEditorModel): void;
  allowImport?: boolean;
  onReading?(value: boolean): void;
}

function useFiles({ model, update, onReading, allowImport = false }: EditorProps) {
  const [path, setPath] = useState(MAIN);
  const [mode, setMode] = useState<Mode>(update ? "edit" : "preview");
  const [fileName, setFileName] = useState<string>();
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const [preserveName, setPreserveName] = useState(!allowImport || !!model.displayName && skillSlug(model.displayName) !== model.bundle.rootDirectory);
  const upload = useRef<HTMLInputElement>(null);
  const uploadType = useRef<Upload>("assets");
  const view = useMemo(() => skillEditorView(model, path), [model, path]);
  return { model, update, onReading, allowImport, path, setPath, mode, setMode, fileName, setFileName, error, setError,
    reading, setReading, preserveName, setPreserveName, upload, uploadType, view };
}

function useSkillEditor(props: EditorProps) {
  const state = useFiles(props);
  const { path, model, view, mode, setMode, setPath, setFileName, setError } = state;
  const main = path === MAIN;
  const body = main ? view.body : view.text;
  const files = model.bundle.files.filter((f) => f.path !== MAIN);
  const report = (reason: unknown) => setError(reason instanceof Error ? reason.message : "File operation failed.");
  function open(next: string, preview = mode === "preview") {
    setPath(next);
    setMode(preview ? "preview" : "edit");
    setError("");
    setFileName(undefined);
  }
  return { ...state, main, body, files, report, open };
}

type Panel = ReturnType<typeof useSkillEditor>;

function change({ update, setError, report }: Panel, edit: () => SkillEditorModel) {
  try {
    update?.(edit());
    setError("");
  } catch (reason) { report(reason); }
}

function selectFile({ upload, uploadType }: Panel, type: Upload) {
  const input = upload.current!;
  uploadType.current = type;
  input.accept = type === "package" ? ".zip,.md" : type === "references" ? ".md,.markdown,.mdx,.txt" : "";
  input.value = "";
  input.click();
}

function importBundle({ model, view, files, update, setPreserveName, open, setMode }: Panel, zip: boolean, bytes: Uint8Array) {
  const bundle = zip ? importSkillZip(bytes) : bundleFromMarkdown(decodeText(bytes));
  const parsed = parseSkillDocument(decodeText(bundle.files.find((item) => item.path === MAIN)!.bytes));
  if ((model.displayName || view.body || files.length) && !window.confirm("用导入的文件包替换当前草稿内容？")) { return; }
  update?.({ bundle, displayName: parsed.metadata?.name || bundle.rootDirectory, tags: "" });
  setPreserveName(true);
  open(MAIN, false);
  if (!parsed.metadata) { setMode("source"); }
}

function attachFile({ model, update, open }: Panel, type: Upload, file: File, bytes: Uint8Array) {
  const next = `${type}/${file.name}`;
  const reference = type === "references";
  if (reference) {
    if (!referenceType.test(file.name)) { throw new Error("Reference files must be Markdown or TXT."); }
    decodeText(bytes);
  }
  const changed = reference ? attachReference(model, next, bytes) : addSkillFile(model, next, bytes);
  assertPackageSafety(changed.bundle);
  update?.(changed);
  open(reference ? next : MAIN, false);
}

async function readUpload(panel: Panel, file: File, type: Upload) {
  const zip = type === "package" && /\.zip$/i.test(file.name);
  if (file.size > (zip ? packageLimits.archiveBytes : packageLimits.fileBytes)) { throw new Error("File too large. The limit is 2 MiB per file or 12 MiB for a ZIP archive."); }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (type === "package") { importBundle(panel, zip, bytes); }
  else { attachFile(panel, type, file, bytes); }
}

async function addFile(panel: Panel, file: File) {
  const { uploadType, setReading, onReading, report } = panel;
  setReading(true);
  onReading?.(true);
  try { await readUpload(panel, file, uploadType.current); }
  catch (reason) { report(reason); }
  finally { setReading(false); onReading?.(false); }
}

function createReference(panel: Panel) {
  const { fileName, setError, open, model } = panel;
  const name = fileName?.trim();
  if (!name || name.includes("/") || name.includes("\\") || name === "." || name === "..") {
    setError("Enter a file name such as guide.md.");
    return;
  }
  const next = `references/${referenceType.test(name) ? name : name + ".md"}`;
  change(panel, () => {
    const result = attachReference(model, next, encodeText(""));
    open(next, false);
    return result;
  });
}

function remove(panel: Panel) {
  const { model, view, open, path } = panel;
  if (!window.confirm(`从文件包移除 ${path}？`)) { return; }
  change(panel, () => {
    const next = removeSkillFile(model, path);
    const body = view.body.replaceAll(referenceLink(path), "").trimEnd();
    open(MAIN, false);
    return view.body.includes(referenceLink(path)) ? updateSkillField(next, "body", body) : next;
  });
}

function updateSource({ model, setPreserveName }: Panel, source: string) {
  const parsed = parseSkillDocument(source);
  const next = updateSkillFile(model, MAIN, source);
  setPreserveName(true);
  if (parsed.metadata) { next.bundle.rootDirectory = parsed.metadata.name; }
  return next;
}

function rename({ model, preserveName }: Panel, displayName: string) {
  const next = preserveName ? model : updateSkillField(model, "name", skillSlug(displayName));
  return { ...next, displayName };
}

function Identity(panel: Panel) {
  const { model, allowImport, mode, view } = panel;
  return <>
    <div className={styles.bar}>
      <label>Skill 名称<input value={model.displayName} maxLength={160} placeholder="输入 Skill 名称"
        onChange={(e) => change(panel, () => rename(panel, e.target.value))}/></label>
      {allowImport && <button type="button" onClick={() => selectFile(panel, "package")}>导入 SKILL.md 或 ZIP</button>}
    </div>
    {mode !== "source" && <label>描述<textarea value={view.details.summary} maxLength={1024} rows={2}
      placeholder="这个 Skill 能做什么，什么时候使用？"
      onChange={(e) => change(panel, () => updateSkillField(model, "description", e.target.value))}/></label>}
  </>;
}

function ModeBar({ main, update, open, view, path, mode, setMode }: Panel) {
  return <div className={styles.bar}>
    {!main && <button type="button" onClick={() => open(MAIN)}>‹ 返回正文</button>}
    <strong>{main ? "工作流指令" : path}</strong>
    {update && view.text !== undefined && <div className={styles.modes}>
      <button type="button" aria-pressed={mode === "edit"} onClick={() => setMode("edit")}>编辑</button>
      <button type="button" aria-pressed={mode === "preview"} onClick={() => setMode("preview")}>预览</button>
      {main && <button type="button" aria-pressed={mode === "source"} onClick={() => setMode("source")}>源码</button>}
    </div>}
  </div>;
}

function editText(panel: Panel, value: string) {
  const { main, model, mode, path } = panel;
  if (!main) { return updateSkillFile(model, path, value); }
  return mode === "source" ? updateSource(panel, value) : updateSkillField(model, "body", value);
}

function Contents(panel: Panel) {
  const { model, main, view, path, body, mode, open } = panel;
  return (view.text === undefined ? <div className={styles.fileInfo}>
    <span>{view.selected?.bytes.length.toLocaleString()} 字节 · 二进制附件</span>
  </div> : mode === "preview" ? (
    <SkillMarkdown key={path} path={path} text={body ?? ""} bundle={model.bundle} open={open}/>
  ) : (
    <textarea className={styles.source} rows={main ? 8 : 12} aria-label={main ? mode === "source" ? "SKILL.md 源码" : "Skill 工作流指令" : path}
      placeholder={main ? "用 Markdown 写下处理步骤、输出要求和注意事项…" : "用 Markdown 编写参考内容…"}
      value={mode === "source" ? view.source : body} onChange={(e) => change(panel, () => editText(panel, e.target.value))}/>
  ));
}

function NewReference(panel: Panel) {
  const { fileName, setFileName } = panel;
  return <div className={styles.bar}>
    <label className={styles.filename}><span>references/</span>
      <input autoFocus aria-label="参考文档文件名" placeholder="guide.md" value={fileName}
        onChange={(e) => setFileName(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { createReference(panel); } }}/>
    </label>
    <button type="button" onClick={() => createReference(panel)}>创建文档</button>
    <button type="button" onClick={() => setFileName(undefined)}>取消</button>
  </div>;
}

function Attachments(panel: Panel) {
  const { upload } = panel;
  return <>
    <div className={styles.bar}>
      <strong>附件</strong>
      <button type="button" onClick={() => selectFile(panel, "assets")}>＋ 添加附件</button>
    </div>
    <small>保存在 assets/，随包发布，内容不会自动发送给模型。</small>
    <input ref={upload} type="file" hidden aria-label="选择 Skill 文件"
      onChange={(e) => { const file = e.target.files?.[0]; if (file) { void addFile(panel, file); } }}/>
  </>;
}

function Files(panel: Panel) {
  const { setFileName, fileName } = panel;
  return <div className={styles.files}>
    <div className={styles.bar}>
      <strong>参考文档</strong>
      <button type="button" onClick={() => setFileName("")}>＋ 新建文档</button>
      <button type="button" onClick={() => selectFile(panel, "references")}>上传文档</button>
    </div>
    <small>保存在 references/，自动将链接加入正文。发送时带上已链接的文档。</small>
    {fileName !== undefined && <NewReference {...panel}/>}
    <Attachments {...panel}/>
  </div>;
}

function RelatedFiles(panel: Panel) {
  const { main, files, open, view, path, update } = panel;
  return <>
    {!main && view.selected && <div className={styles.bar}>
      <button type="button" onClick={() => downloadSkillFile(path.split("/").at(-1)!, view.selected!.bytes)}>下载文件</button>
      {update && <button type="button" onClick={() => remove(panel)}>移除文件</button>}
    </div>}
    {update && main && <>
      <Files {...panel}/>
    </>}
    {main && files.length > 0 && <div className={styles.list} aria-label="包内文件">
      {files.map((file) => <button type="button" key={file.path} onClick={() => open(file.path)}>{file.path}</button>)}
    </div>}
  </>;
}

function Advanced({ update, main, model, mode, view }: Panel) {
  return <>
    {update && main && <details>
      <summary>更多设置</summary>
      <div className={styles.bar}>
        <label>标签<input value={model.tags} placeholder="用逗号分隔" onChange={(e) => update({ ...model, tags: e.target.value })}/></label>
      </div>
    </details>}
    {update && mode === "source" && view.diagnostics.map((issue, i) =>
      <small key={i}>{issue.path} {issue.line ? `line ${issue.line}` : ""} · {issue.message}</small>)}
  </>;
}

/** The form, source and preview are views of the same SKILL.md and package files. */
export function SkillEditor(props: EditorProps) {
  const panel = useSkillEditor(props);
  const { reading, update, main, error } = panel;
  return <fieldset className={styles.editor} disabled={reading}>
    {update && main && <Identity {...panel}/>}
    {(update || !main) && <ModeBar {...panel}/>}
    <Contents {...panel}/>
    <RelatedFiles {...panel}/>
    <Advanced {...panel}/>
    {reading && <small role="status">正在读取文件…</small>}
    {error && <small role="alert">{error}</small>}
  </fieldset>;
}
