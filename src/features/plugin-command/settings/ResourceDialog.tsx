import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { exportSkillZip, skillEditorView, type SkillEditorModel } from "../../ai-config";
import { downloadSkillFile, SkillEditor } from "../../ai-config/ui/SkillEditor";
import { CommandCatalog } from "../catalog";
import { CommandComposer } from "../composer/CommandComposer";
import { createId, type CommandSubmission, type PluginManifest } from "../contract";
import { bindingsFor, mcpOption, resourceOptions, skillPlugin, validateConfiguration } from "../plugins/providers";
import { Icon, ResourceIcon } from "./icons";
import type { Kind, PluginWorkspace, Target } from "./pluginWorkspace";
import { ResourceEditor, addResource } from "./ResourceEditor";
import { McpEditor, type McpEditorState } from "./McpEditor";
import { mcpPlugin, type McpService } from "../plugins/mcp";
import styles from "./PluginSettings.module.css";

export type Draft = { kind: "plugins"; plugin: PluginManifest } | { kind: "skills"; model: SkillEditorModel }
  | { kind: "mcp"; mcp: McpEditorState };
export interface LibraryItem extends Target {
  kind: Kind;
  name: string;
  description: string;
  keywords?: string;
  icon?: string;
  enabled: boolean;
  system: boolean;
  unavailable?: string;
  temporary?: boolean;
  draft?: Draft;
}

export function newMcpItem(): LibraryItem {
  const id = createId();
  const mcp = { id, revision: 0, name: "", description: "", url: "", tools: [] };
  return { ...mcp, kind: "mcp", system: false, enabled: false, draft: { kind: "mcp", mcp } };
}

export function ResourceDialog({ item, workspace, onDirtyChange, onClose, onFinish, onCreated }: {
  item: LibraryItem;
  workspace: PluginWorkspace;
  onDirtyChange?(dirty: boolean): void;
  onClose(): void;
  onFinish?(message: string, draft?: Draft): void;
  onCreated?(head: McpService): void;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState(!item.revision || item.temporary);
  const [revision, setRevision] = useState(item.revision);
  const [draft, setDraft] = useState(item.draft);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [enabled, setEnabled] = useState(item.enabled);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [preview, setPreview] = useState<CommandCatalog>();
  const [nested, setNested] = useState<LibraryItem>();
  const { skills, mcp } = workspace.getSnapshot();
  const service = draft?.kind === "mcp" ? draft.mcp : undefined;
  const label = item.kind === "plugins" ? "插件" : item.kind === "skills" ? " Skill" : " MCP 服务";
  const model = draft?.kind === "skills" ? draft.model : undefined;
  const plugin = draft?.kind === "plugins" ? draft.plugin : undefined;
  const old = revision !== item.revision;
  const locked = busy || reading;
  const report = (reason: unknown) => setError(reason instanceof Error ? reason.message : "操作失败，请重试。");

  useLayoutEffect(() => {
    const element = dialog.current!;
    if (element.showModal) element.showModal();
    else element.setAttribute("open", "");
    element.querySelector<HTMLInputElement>("input:not([type=hidden])")?.focus();
    return () => element.close?.();
  }, []);
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);
  useEffect(() => {
    if (item.draft || item.kind !== "skills") return;
    const controller = new AbortController();
    setDraft(undefined);
    setError("");
    void workspace.loadSkill({ id: item.id, revision }, controller.signal).then(
      (model) => { if (!controller.signal.aborted) setDraft({ kind: "skills", model }); },
      (error) => { if (!controller.signal.aborted) report(error); },
    );
    return () => controller.abort();
  }, [item, workspace, revision, reload]);

  function close() {
    if (locked || dirty && !window.confirm("放弃未保存的修改？")) return;
    onClose();
  }
  function update(value: Draft) {
    setDraft(value);
    setDirty(true);
    setPreview(undefined);
    setError("");
  }
  async function run(action: () => Promise<void> | void) {
    setBusy(true);
    setError("");
    try { await action(); }
    catch (reason) { report(reason); }
    finally { setBusy(false); }
  }
  async function publish() {
    if (!draft) return;
    if (draft.kind === "mcp") {
      const { id, revision, name, description, url, tools } = draft.mcp;
      if (!name.trim()) throw new Error("请填写服务名称。");
      if (!tools.length) throw new Error("请测试连接并选择至少一个工具。");
      const head = await workspace.publishMcp({ id, revision, name: name.trim(), description, url: url.trim(), tools });
      if (onCreated) onCreated(head);
      else onFinish?.(`已发布「${head.name}」v${head.revision}。可在插件中添加此服务。`);
      return;
    }
    const result = draft.kind === "plugins" ? await workspace.publish(draft.plugin) : await workspace.publishSkill(item, draft.model);
    onFinish?.(`已发布「${result.name}」v${result.revision}。${enabled || !item.revision ? "在聊天中输入 @ 即可使用。" : "启用后可在聊天中使用。"}`);
  }
  async function remove() {
    if (!window.confirm(`删除「${item.name}」？关联的命令将无法继续使用。`)) return;
    await workspace.remove(item.kind, item);
    onFinish?.(`已删除「${item.name}」。`);
  }
  function tryCommands() {
    if (preview) { setPreview(undefined); return; }
    const manifest = plugin && editing ? validateConfiguration({ ...plugin, revision: plugin.revision + 1 }, skills, mcp)
      : plugin ?? (service ? mcpPlugin(mcp.find((s) => s.id === item.id)!) : skillPlugin(skills.find((s) => s.id === item.id)!));
    const catalog = new CommandCatalog();
    catalog.register(manifest, bindingsFor(manifest));
    setPreview(catalog);
  }
  const title = editing ? `${item.revision || item.temporary ? "编辑" : "新建"}${label}` : model?.displayName || item.name;
  const summary = model && !editing ? skillEditorView(model, "SKILL.md").details.summary : item.description;
  return (
    <dialog className={styles.modal} ref={dialog} aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); close(); }}
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div className={styles.sheet}>
        <header className={styles.dialogHeader} data-editing={!!editing}>
          <div className={styles.dialogTools}>
            <ResourceIcon item={item}/>
            <div className={styles.spacer}/>
            {!editing && item.kind === "skills" && item.revision > 1 && (
              <select aria-label="查看 Skill 版本" value={revision} disabled={locked} onChange={(e) => {
                setPreview(undefined);
                setRevision(Number(e.target.value));
              }}>
                {Array.from({ length: item.revision }, (_, i) => item.revision - i).map((v) =>
                  <option key={v} value={v}>v{v}{v === item.revision ? " · 当前" : ""}</option>)}
              </select>
            )}
            {!editing && <button type="button" role="switch" aria-checked={enabled} disabled={locked}
              className={styles.switch} aria-label={`启用${label}`} title={enabled ? "已启用" : "已停用"}
              onClick={() => void run(async () => {
                await workspace.setEnabled(item.kind, item, !enabled);
                setEnabled(!enabled);
              })}><span/></button>}
            <button type="button" className={styles.round} aria-label="关闭" disabled={locked} onClick={close}><Icon name="close"/></button>
          </div>
          <h2 id={titleId}>{title}{!editing && <span>{label.trim()} · v{revision}</span>}</h2>
          {!editing && <p>{summary}</p>}
        </header>
        <div className={styles.dialogBody}>
          {preview && <Trial catalog={preview}/>}
          {item.unavailable && !editing && <p className={styles.error}>{item.unavailable}</p>}
          {!draft && (error ? <button type="button" onClick={() => setReload((value) => value + 1)}>重新加载</button> :
            <p role="status">正在读取 Skill…</p>)}
          <fieldset className={styles.content} disabled={busy}>
            {model && <SkillEditor key={`${editing}-${revision}`} model={model} allowImport={!item.revision}
              onReading={setReading} update={editing ? (model) => update({ kind: "skills", model }) : undefined}/>}
            {service && <McpEditor key={String(editing)} value={service} system={item.system} onTesting={setReading}
              update={editing ? (mcp) => update({ kind: "mcp", mcp }) : undefined}/>}
            {plugin && <>
              {editing && <>
                <div className={styles.row}>
                  <label>插件名称<input maxLength={160} value={plugin.name} placeholder="例如，投研助手"
                    onChange={(e) => update({ kind: "plugins", plugin: { ...plugin, name: e.target.value } })}/></label>
                  <label className={styles.iconInput}>图标<input maxLength={4} value={plugin.icon ?? ""} placeholder="可选"
                    onChange={(e) => update({ kind: "plugins", plugin: { ...plugin, icon: e.target.value } })}/></label>
                </div>
                <label>插件说明<input maxLength={500} value={plugin.description ?? ""} placeholder="描述这组能力的用途"
                  onChange={(e) => update({ kind: "plugins", plugin: { ...plugin, description: e.target.value } })}/></label>
              </>}
              <ResourceEditor draft={plugin} options={resourceOptions(skills, mcp)} editable={!!editing} createMcp={() => setNested(newMcpItem())}
                update={(plugin) => update({ kind: "plugins", plugin })}/>
            </>}
          </fieldset>
        </div>
        {error && <p className={styles.error} role="alert">{error}</p>}
        <footer className={styles.actions}>
          {editing && item.temporary && <button type="button" className={styles.danger} disabled={locked}
            onClick={() => { if (window.confirm("丢弃这份临时草稿？")) onFinish?.("已丢弃临时草稿。"); }}>丢弃草稿</button>}
          {!editing && !item.system && <button type="button" className={styles.danger} disabled={locked}
            onClick={() => void run(remove)}>删除</button>}
          {model && <button type="button" disabled={locked} onClick={() => void run(() => {
            downloadSkillFile(`${model.bundle.rootDirectory}.zip`, exportSkillZip(model.bundle));
          })}>导出 ZIP</button>}
          <div className={styles.spacer}/>
          {!editing && !item.system && <button type="button" disabled={locked || !draft}
            onClick={() => { setEditing(true); setPreview(undefined); setDirty(old); setError(""); }}>
            {old ? "以此版本编辑" : "编辑"}
          </button>}
          {(!editing && !old || plugin && editing) && <button type="button" disabled={locked || !draft || !!plugin && !plugin.commands.length || !!service && !enabled}
            className={editing ? undefined : styles.primary} onClick={() => void run(tryCommands)}>
            <Icon name="chat"/>{preview ? "收起试用" : "试用"}
          </button>}
          {editing && draft && <>
            {onCreated ? <button type="button" disabled={locked} onClick={close}>取消</button> :
              <button type="button" disabled={locked} onClick={() => onFinish?.("草稿暂存在本页，刷新后清除。", draft)}>保存草稿</button>}
            <button type="button" className={styles.primary} disabled={locked} onClick={() => void run(publish)}>
              {busy ? "发布中…" : onCreated ? "发布并添加" : "发布"}
            </button>
          </>}
        </footer>
      </div>
      {nested && plugin && <ResourceDialog item={nested} workspace={workspace} onClose={() => setNested(undefined)}
        onCreated={(head) => {
          update({ kind: "plugins", plugin: addResource(plugin, mcpOption(head)) });
          setNested(undefined);
        }}/>}
    </dialog>
  );
}

function Trial({ catalog }: { catalog: CommandCatalog }) {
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
