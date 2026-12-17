import { useId, useLayoutEffect, useRef, useState } from "react";
import { SkillEditor } from "../../ai-config/skill";
import { ExportSkill, Trial, useResourceActions } from "./ResourceActions";
import type { PluginManifest } from "../../plugin-command";
import { mcpOption } from "../plugins/providers";
import { Icon, ResourceIcon } from "./icons";
import type { PluginWorkspace } from "./pluginWorkspace";
import { ResourceEditor, addResource } from "./ResourceEditor";
import { McpEditor } from "./McpEditor";
import type { McpService } from "../plugins/mcp";
import { newMcpItem, type Draft, type LibraryItem } from "./library";
import styles from "./PluginSettings.module.css";

interface DialogProps {
  item: LibraryItem;
  workspace: PluginWorkspace;
  onDirtyChange?(dirty: boolean): void;
  onClose(): void;
  onFinish?(message: string, draft?: Draft): void;
  onCreated?(head: McpService): void;
}

function useModal(dirty: boolean, onDirtyChange: DialogProps["onDirtyChange"]) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current!;
    if (element.showModal) { element.showModal(); }
    else { element.setAttribute("open", ""); }
    element.querySelector<HTMLInputElement>("input:not([type=hidden])")?.focus();
    return () => element.close?.();
  }, []);
  useLayoutEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);
  return dialog;
}

function useDraft(props: DialogProps) {
  const actions = useResourceActions();
  const [draft, setDraft] = useState(props.item.draft!);
  const [dirty, setDirty] = useState(false);
  const [nested, setNested] = useState<LibraryItem>();
  const dialog = useModal(dirty, props.onDirtyChange);
  function update(value: Draft) {
    setDraft(value);
    setDirty(true);
    actions.setPreview(undefined);
    actions.setError("");
  }
  return { ...actions, ...props, draft, dirty, nested, setNested, update, dialog };
}

type Panel = ReturnType<typeof useDraft>;

function closeDialog({ locked, dirty, onClose }: Panel) {
  if (locked || dirty && !window.confirm("放弃未保存的修改？")) { return; }
  onClose();
}

async function publish({ draft, item, workspace, onCreated, onFinish }: Panel) {
  if (draft.kind === "mcp") {
    const { id, revision, name, description, url, tools } = draft.mcp;
    if (!name.trim()) { throw new Error("Enter a service name."); }
    if (!tools.length) { throw new Error("Test the connection and select at least one tool."); }
    const head = await workspace.publishMcp({ id, revision, name: name.trim(), description, url: url.trim(), tools });
    if (onCreated) { onCreated(head); }
    else { onFinish?.(`已发布「${head.name}」v${head.revision}。可在插件中添加此服务。`); }
    return;
  }
  const result = draft.kind === "plugins" ? await workspace.publish(draft.plugin) : await workspace.publishSkill(item, draft.model);
  onFinish?.(`已发布「${result.name}」v${result.revision}。${item.enabled || !item.revision ? "在聊天中输入 @ 即可使用。" : "启用后可在聊天中使用。"}`);
}

function PluginFields({ plugin, update }: { plugin: PluginManifest; update(value: Draft): void }) {
  return <>
    <div className={styles.row}>
      <label>插件名称<input maxLength={160} value={plugin.name} placeholder="输入插件名称"
        onChange={(e) => update({ kind: "plugins", plugin: { ...plugin, name: e.target.value } })}/></label>
      <label className={styles.iconInput}>图标<input maxLength={4} value={plugin.icon ?? ""} placeholder="可选"
        onChange={(e) => update({ kind: "plugins", plugin: { ...plugin, icon: e.target.value } })}/></label>
    </div>
    <label>插件说明<input maxLength={500} value={plugin.description ?? ""} placeholder="描述这组能力的用途"
      onChange={(e) => update({ kind: "plugins", plugin: { ...plugin, description: e.target.value } })}/></label>
  </>;
}

function DraftFields({ draft, update, setReading, item, workspace, setNested }: Panel) {
  if (draft.kind === "skills") {
    return <SkillEditor model={draft.model} allowImport={!item.revision} onReading={setReading}
      update={(model) => update({ kind: "skills", model })}/>;
  }
  if (draft.kind === "mcp") {
    return <McpEditor value={draft.mcp} system={item.system} onTesting={setReading} update={(mcp) => update({ kind: "mcp", mcp })}/>;
  }
  return <>
    <PluginFields plugin={draft.plugin} update={update}/>
    <ResourceEditor draft={draft.plugin} options={workspace.options()} createMcp={() => setNested(newMcpItem())}
      update={(plugin) => update({ kind: "plugins", plugin })}/>
  </>;
}

function DraftTools(panel: Panel) {
  const { draft, item, locked, onFinish, run, preview, setPreview, workspace } = panel;
  const plugin = draft.kind === "plugins" ? draft.plugin : undefined;
  return <>
    {item.temporary && <button type="button" className={styles.danger} disabled={locked}
      onClick={() => { if (window.confirm("丢弃这份临时草稿？")) { onFinish?.("已丢弃临时草稿。"); } }}>丢弃草稿</button>}
    {draft.kind === "skills" && <ExportSkill model={draft.model} actions={panel}/>}
    <div className={styles.spacer}/>
    {plugin && <button type="button" disabled={locked || !plugin.commands.length}
      onClick={() => void run(() => setPreview(preview ? undefined : workspace.trial(plugin, true)))}>
      <Icon name="chat"/>{preview ? "收起试用" : "试用"}
    </button>}
  </>;
}

function DraftFooter(panel: Panel) {
  const { onCreated, locked, onFinish, draft, busy, run } = panel;
  return <footer className={styles.actions}>
    <DraftTools {...panel}/>
    {onCreated ? <button type="button" disabled={locked} onClick={() => closeDialog(panel)}>取消</button> :
      <button type="button" disabled={locked} onClick={() => onFinish?.("草稿暂存在本页，刷新后清除。", draft)}>保存草稿</button>}
    <button type="button" className={styles.primary} disabled={locked} onClick={() => void run(() => publish(panel))}>
      {busy ? "发布中…" : onCreated ? "发布并添加" : "发布"}
    </button>
  </footer>;
}

function DraftHeader({ panel, titleId }: { panel: Panel; titleId: string }) {
  const { item, locked } = panel;
  const label = item.kind === "plugins" ? "插件" : item.kind === "skills" ? " Skill" : " MCP 服务";
  return <header className={styles.dialogHeader} data-editing="true">
    <ResourceIcon item={item}/>
    <h2 id={titleId}>{item.revision || item.temporary ? "编辑" : "新建"}{label}</h2>
    <button type="button" className={styles.round} aria-label="关闭" disabled={locked} onClick={() => closeDialog(panel)}>
      <Icon name="close"/>
    </button>
  </header>;
}

function DraftSheet({ panel, titleId }: { panel: Panel; titleId: string }) {
  const { preview, busy, error } = panel;
  return <div className={styles.sheet}>
    <DraftHeader panel={panel} titleId={titleId}/>
    <div className={styles.dialogBody}>
      {preview && <Trial catalog={preview}/>}
      <fieldset className={styles.content} disabled={busy}><DraftFields {...panel}/></fieldset>
    </div>
    {error && <p className={styles.error} role="alert">{error}</p>}
    <DraftFooter {...panel}/>
  </div>;
}

function NestedService({ nested, draft, workspace, setNested, update }: Panel) {
  if (!nested || draft.kind !== "plugins") { return null; }
  return <ResourceDialog item={nested} workspace={workspace} onClose={() => setNested(undefined)}
    onCreated={(head) => {
      update({ kind: "plugins", plugin: addResource(draft.plugin, mcpOption(head)) });
      setNested(undefined);
    }}/>;
}

export function ResourceDialog(props: DialogProps) {
  const panel = useDraft(props);
  const titleId = useId();
  return <dialog className={`${styles.settings} ${styles.modal}`} ref={panel.dialog} aria-labelledby={titleId}
    onCancel={(event) => { event.preventDefault(); closeDialog(panel); }}
    onClick={(event) => { if (event.target === event.currentTarget) { closeDialog(panel); } }}>
    <DraftSheet panel={panel} titleId={titleId}/>
    <NestedService {...panel}/>
  </dialog>;
}
