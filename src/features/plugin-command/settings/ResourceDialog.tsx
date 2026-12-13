import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { exportSkillZip } from "../../ai-config";
import { downloadSkillFile, SkillEditor } from "../../ai-config/ui/SkillEditor";
import { CommandCatalog } from "../catalog";
import { CommandComposer } from "../composer/CommandComposer";
import type { CommandSubmission } from "../contract";
import { bindingsFor, mcpOption, resourceOptions, validateConfiguration } from "../plugins/providers";
import { Icon, ResourceIcon } from "./icons";
import type { PluginWorkspace } from "./pluginWorkspace";
import { ResourceEditor, addResource } from "./ResourceEditor";
import { McpEditor } from "./McpEditor";
import type { McpService } from "../plugins/mcp";
import { newMcpItem, type Draft, type LibraryItem } from "./library";
import styles from "./PluginSettings.module.css";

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
  const [draft, setDraft] = useState(item.draft!);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<CommandCatalog>();
  const [nested, setNested] = useState<LibraryItem>();
  const { skills, mcp } = workspace.getSnapshot();
  const service = draft.kind === "mcp" ? draft.mcp : undefined;
  const label = item.kind === "plugins" ? "插件" : item.kind === "skills" ? " Skill" : " MCP 服务";
  const model = draft.kind === "skills" ? draft.model : undefined;
  const plugin = draft.kind === "plugins" ? draft.plugin : undefined;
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
    onFinish?.(`已发布「${result.name}」v${result.revision}。${item.enabled || !item.revision ? "在聊天中输入 @ 即可使用。" : "启用后可在聊天中使用。"}`);
  }
  function tryCommands() {
    if (!plugin) return;
    if (preview) { setPreview(undefined); return; }
    const manifest = validateConfiguration({ ...plugin, revision: plugin.revision + 1 }, skills, mcp);
    const catalog = new CommandCatalog();
    catalog.register(manifest, bindingsFor(manifest));
    setPreview(catalog);
  }
  const title = `${item.revision || item.temporary ? "编辑" : "新建"}${label}`;
  return (
    <dialog className={`${styles.settings} ${styles.modal}`} ref={dialog} aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); close(); }}
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div className={styles.sheet}>
        <header className={styles.dialogHeader} data-editing="true">
          <ResourceIcon item={item}/>
          <h2 id={titleId}>{title}</h2>
          <button type="button" className={styles.round} aria-label="关闭" disabled={locked} onClick={close}><Icon name="close"/></button>
        </header>
        <div className={styles.dialogBody}>
          {preview && <Trial catalog={preview}/>}
          <fieldset className={styles.content} disabled={busy}>
            {model && <SkillEditor model={model} allowImport={!item.revision}
              onReading={setReading} update={(model) => update({ kind: "skills", model })}/>}
            {service && <McpEditor value={service} system={item.system} onTesting={setReading}
              update={(mcp) => update({ kind: "mcp", mcp })}/>}
            {plugin && <>
              <div className={styles.row}>
                <label>插件名称<input maxLength={160} value={plugin.name} placeholder="例如，投研助手"
                  onChange={(e) => update({ kind: "plugins", plugin: { ...plugin, name: e.target.value } })}/></label>
                <label className={styles.iconInput}>图标<input maxLength={4} value={plugin.icon ?? ""} placeholder="可选"
                  onChange={(e) => update({ kind: "plugins", plugin: { ...plugin, icon: e.target.value } })}/></label>
              </div>
              <label>插件说明<input maxLength={500} value={plugin.description ?? ""} placeholder="描述这组能力的用途"
                onChange={(e) => update({ kind: "plugins", plugin: { ...plugin, description: e.target.value } })}/></label>
              <ResourceEditor draft={plugin} options={resourceOptions(skills, mcp)} createMcp={() => setNested(newMcpItem())}
                update={(plugin) => update({ kind: "plugins", plugin })}/>
            </>}
          </fieldset>
        </div>
        {error && <p className={styles.error} role="alert">{error}</p>}
        <footer className={styles.actions}>
          {item.temporary && <button type="button" className={styles.danger} disabled={locked}
            onClick={() => { if (window.confirm("丢弃这份临时草稿？")) onFinish?.("已丢弃临时草稿。"); }}>丢弃草稿</button>}
          {model && <button type="button" disabled={locked} onClick={() => void run(() => {
            downloadSkillFile(`${model.bundle.rootDirectory}.zip`, exportSkillZip(model.bundle));
          })}>导出 ZIP</button>}
          <div className={styles.spacer}/>
          {plugin && <button type="button" disabled={locked || !plugin.commands.length} onClick={() => void run(tryCommands)}>
            <Icon name="chat"/>{preview ? "收起试用" : "试用"}
          </button>}
          {onCreated ? <button type="button" disabled={locked} onClick={close}>取消</button> :
            <button type="button" disabled={locked} onClick={() => onFinish?.("草稿暂存在本页，刷新后清除。", draft)}>保存草稿</button>}
          <button type="button" className={styles.primary} disabled={locked} onClick={() => void run(publish)}>
            {busy ? "发布中…" : onCreated ? "发布并添加" : "发布"}
          </button>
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
