import { useSyncExternalStore } from "react";
import { skillEditorView, type SkillEditorModel } from "../../ai-config";
import { SkillEditor } from "../../ai-config/ui/SkillEditor";
import { WorkbenchStore, type WorkbenchTarget, type WorkbenchViewProps } from "../../workbench";
import type { ResourceProvider, ResourceView } from "../../workbench";
import { mcpPlugin } from "../plugins/mcp";
import { skillPlugin } from "../plugins/providers";
import { Icon, ResourceIcon } from "./icons";
import { matchesItem, publishedItems, type LibraryItem } from "./library";
import { McpEditor } from "./McpEditor";
import type { Directory, Kind, PluginWorkspace } from "./pluginWorkspace";
import { Trial, ExportSkill, useResourceActions } from "./ResourceActions";
import { ResourceEditor } from "./ResourceEditor";
import styles from "./PluginSettings.module.css";

const types = { plugins: "plugin", skills: "skill", mcp: "mcp" } as const;
const labels = { plugins: "插件", skills: "Skill", mcp: "MCP 服务" };
const kinds = Object.keys(types) as Kind[];

export function libraryEntry(item: LibraryItem) {
  return {
    title: item.name, detail: `${labels[item.kind]} · v${item.revision}`,
    target: { type: types[item.kind], id: item.id, revision: String(item.revision) },
    source: { type: "directory", id: item.kind, at: { item: item.id } },
  };
}

function findItem(directory: Directory, target: WorkbenchTarget) {
  const kind = kinds.find((key) => types[key] === target.type);
  const item = kind && publishedItems(directory, kind).find((it) => it.id === target.id);
  if (!item) { return; }
  const version = Number(target.revision);
  if (version === item.revision || (kind === "skills" && Number.isInteger(version) && version > 0 && version < item.revision)) {
    return item;
  }
}

interface LibraryActions {
  edit(item: LibraryItem): void;
  removed(item: LibraryItem): void;
  locate(kind: Kind, id: string): void;
}

async function resolveItem(workspace: PluginWorkspace, target: WorkbenchTarget, signal: AbortSignal): Promise<ResourceView> {
  const item = findItem(workspace.getSnapshot(), target);
  if (!item) { throw new Error("资源已更新或已删除，请刷新目录。"); }
  if (item.kind !== "skills") { return { title: item.name, view: "directory.detail", icon: "grid" }; }
  const model = await workspace.loadSkill({ id: item.id, revision: Number(target.revision) }, signal);
  const name = model.displayName || item.name;
  const title = item.revision > 1 ? `${name} · v${target.revision}` : name;
  return { title, view: "directory.detail", icon: "document", output: model };
}

function libraryProvider(workspace: PluginWorkspace, kind: Kind): ResourceProvider {
  return {
    type: types[kind], execution: { mode: "native" }, views: ["directory.detail"],
    inputHint: "搜索插件、Skill 或 MCP 服务",
    canOpen: (target) => !!findItem(workspace.getSnapshot(), target),
    search: (query) => publishedItems(workspace.getSnapshot(), kind)
      .filter((item) => matchesItem(item, query)).slice(0, query ? 20 : 3).map(libraryEntry),
    resolve: (target, signal) => resolveItem(workspace, target, signal),
  };
}

/** A directory has its own access scope. Its tabs never capture a chat controller or an editor draft. */
export function createLibraryWorkbench(workspace: PluginWorkspace, actions: LibraryActions) {
  const store = new WorkbenchStore();
  store.registerView("directory.detail", (props) => <ResourcePreview {...props} workspace={workspace} actions={actions}/>);
  for (const kind of kinds) { store.registerProvider(libraryProvider(workspace, kind)); }
  store.registerAction({
    id: "directory.locate", label: "定位到目录",
    when: ({ source }) => source?.type === "directory",
    run({ source }) {
      const kind = kinds.find((key) => key === source?.id);
      if (kind && typeof source?.at?.item === "string") { actions.locate(kind, source.at.item); }
    },
  });
  return store;
}

/** Remove deleted or superseded targets. Historical Skill versions are still addressable. */
export function reconcilePreviews(store: WorkbenchStore, directory: Directory) {
  if (directory.loading || directory.error) { return; }
  for (const tab of store.getSnapshot().tabs) {
    if (tab.target.type && !findItem(directory, tab.target)) { store.close(tab.id); }
  }
}

interface PreviewProps extends WorkbenchViewProps {
  workspace: PluginWorkspace;
  actions: LibraryActions;
}

function usePreview(props: PreviewProps) {
  const { workspace, target, output } = props;
  const state = useSyncExternalStore(workspace.subscribe, workspace.getSnapshot);
  const ops = useResourceActions(props.signal);
  const item = findItem(state, target);
  if (!item) { return; }
  const model = target.type === "skill" ? output as SkillEditorModel : undefined;
  const revision = Number(target.revision);
  const draft = model ? { kind: "skills" as const, model } : item.draft;
  const plugin = draft?.kind === "plugins" ? draft.plugin : undefined;
  const service = draft?.kind === "mcp" ? draft.mcp : undefined;
  return { ...ops, ...props, state, item, model, revision, draft, plugin, service, old: revision !== item.revision };
}

type Preview = NonNullable<ReturnType<typeof usePreview>>;

function tryCommands({ preview, setPreview, plugin, service, state, target, workspace }: Preview) {
  if (preview) { return setPreview(undefined); }
  const manifest = plugin ?? (service ? mcpPlugin(state.mcp.find((s) => s.id === target.id)!)
    : skillPlugin(state.skills.find((s) => s.id === target.id)!));
  setPreview(workspace.trial(manifest));
}

function Versions({ item, revision, locked, requestOpen, target }: Preview) {
  if (item.kind !== "skills" || item.revision <= 1) { return null; }
  return <select aria-label="查看 Skill 版本" value={revision}
    disabled={locked} onChange={(event) => requestOpen({ ...target, revision: event.target.value })}>
    {Array.from({ length: item.revision }, (_, i) => item.revision - i).map((v) =>
      <option key={v} value={v}>v{v}{v === item.revision ? " · 当前" : ""}</option>)}
  </select>;
}

function PreviewTools(panel: Preview) {
  const { item, revision, old, locked, run, workspace } = panel;
  return <div className={styles.dialogTools}>
    <ResourceIcon item={item}/>
    <span className={styles.kind}>{labels[item.kind]} · v{revision}</span>
    <div className={styles.spacer}/>
    <Versions {...panel}/>
    {!old && <button type="button" role="switch" aria-checked={item.enabled} disabled={locked}
      className={styles.switch} aria-label={`启用${labels[item.kind]}`} title={item.enabled ? "已启用，点击停用" : "已停用，点击启用"}
      onClick={() => void run(() => workspace.setEnabled(item.kind, item, !item.enabled))}><span/></button>}
  </div>;
}

function PreviewBody({ preview, item, model, plugin, service, setReading, workspace, state, requestOpen }: Preview) {
  return <div className={styles.dialogBody}>
    {preview && <Trial catalog={preview}/>}
    {item.unavailable && <p className={styles.error}>{item.unavailable}</p>}
    {model && <SkillEditor model={model}/>}
    {service && <McpEditor value={service} system={item.system} onTesting={setReading}/>}
    {plugin && <ResourceEditor draft={plugin} options={workspace.options()} preview={(resource) => {
      const next = { type: resource.type, id: resource.target, revision: String(resource.revision) };
      return findItem(state, next) ? () => requestOpen(next) : undefined;
    }}/>}
  </div>;
}

function PreviewFiles(panel: Preview) {
  const { item, old, locked, model, run, workspace, actions } = panel;
  return <>
    {!item.system && !old && <button type="button" className={styles.danger} disabled={locked} onClick={() => void run(async () => {
      if (!window.confirm(`删除「${item.name}」？关联的命令将无法继续使用。`)) { return; }
      await workspace.remove(item.kind, item);
      actions.removed(item);
    })}>删除</button>}
    {model && <ExportSkill model={model} actions={panel}/>}
  </>;
}

function PreviewFooter(panel: Preview) {
  const { item, draft, old, plugin, service, preview, actions, locked, run } = panel;
  return <footer className={styles.actions}>
    <PreviewFiles {...panel}/>
    <div className={styles.spacer}/>
    {!item.system && <button type="button" disabled={locked || !draft} onClick={() => actions.edit({ ...item, draft })}>
      {old ? "以此版本编辑" : "编辑"}
    </button>}
    {!old && <button type="button" className={styles.primary} disabled={locked || !draft || !!item.unavailable ||
      !!plugin && !plugin.commands.length || !!service && !item.enabled} onClick={() => void run(() => tryCommands(panel))}>
      <Icon name="chat"/>{preview ? "收起试用" : "试用"}
    </button>}
  </footer>;
}

function ResourcePreview(props: PreviewProps) {
  const panel = usePreview(props);
  if (!panel) { return null; }
  const { item, model, error } = panel;
  return <article className={`${styles.settings} ${styles.preview}`} aria-label={`${labels[item.kind]} 详情`}>
    <header className={styles.dialogHeader}>
      <PreviewTools {...panel}/>
      <h2>{model?.displayName || item.name}</h2>
      <p>{model ? skillEditorView(model, "SKILL.md").details.summary : item.description}</p>
    </header>
    <PreviewBody {...panel}/>
    {error && <p className={styles.error} role="alert">{error}</p>}
    <PreviewFooter {...panel}/>
  </article>;
}
