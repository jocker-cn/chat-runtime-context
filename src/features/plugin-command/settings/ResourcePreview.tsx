import { useState, useSyncExternalStore } from "react";
import { exportSkillZip, skillEditorView, type SkillEditorModel } from "../../ai-config";
import { downloadSkillFile, SkillEditor } from "../../ai-config/ui/SkillEditor";
import { WorkbenchStore, type WorkbenchTarget, type WorkbenchViewProps } from "../../workbench";
import { CommandCatalog } from "../catalog";
import { mcpPlugin } from "../plugins/mcp";
import { bindingsFor, resourceOptions, skillPlugin } from "../plugins/providers";
import { Icon, ResourceIcon } from "./icons";
import { matchesItem, publishedItems, type LibraryItem } from "./library";
import { McpEditor } from "./McpEditor";
import type { Directory, Kind, PluginWorkspace } from "./pluginWorkspace";
import { Trial } from "./ResourceDialog";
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
  if (!item) return;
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

/** A directory has its own access scope. Its tabs never capture a chat controller or an editor draft. */
export function createLibraryWorkbench(workspace: PluginWorkspace, actions: LibraryActions) {
  const store = new WorkbenchStore();
  store.registerView("directory.detail", (props) => <ResourcePreview {...props} workspace={workspace} actions={actions}/>);
  for (const kind of kinds) {
    store.registerProvider({
      type: types[kind], execution: { mode: "native" }, views: ["directory.detail"],
      inputHint: "搜索插件、Skill 或 MCP 服务",
      canOpen: (target) => !!findItem(workspace.getSnapshot(), target),
      search: (query) => publishedItems(workspace.getSnapshot(), kind)
        .filter((item) => matchesItem(item, query)).slice(0, query ? 20 : 3).map(libraryEntry),
      async resolve(target, signal) {
        const item = findItem(workspace.getSnapshot(), target);
        if (!item) throw new Error("资源已更新或已删除，请刷新目录。");
        if (kind !== "skills") return { title: item.name, view: "directory.detail", icon: "grid" };
        const model = await workspace.loadSkill({ id: item.id, revision: Number(target.revision) }, signal);
        const name = model.displayName || item.name;
        const title = item.revision > 1 ? `${name} · v${target.revision}` : name;
        return { title, view: "directory.detail", icon: "document", output: model };
      },
    });
  }
  store.registerAction({
    id: "directory.locate", label: "定位到目录",
    when: ({ source }) => source?.type === "directory",
    run({ source }) {
      const kind = kinds.find((key) => key === source?.id);
      if (kind && typeof source?.at?.item === "string") actions.locate(kind, source.at.item);
    },
  });
  return store;
}

/** Remove deleted or superseded targets. Historical Skill versions are still addressable. */
export function reconcilePreviews(store: WorkbenchStore, directory: Directory) {
  if (directory.loading || directory.error) return;
  for (const tab of store.getSnapshot().tabs) {
    if (tab.target.type && !findItem(directory, tab.target)) store.close(tab.id);
  }
}

function ResourcePreview({ workspace, actions, target, requestOpen, output, signal }: WorkbenchViewProps & {
  workspace: PluginWorkspace;
  actions: LibraryActions;
}) {
  const state = useSyncExternalStore(workspace.subscribe, workspace.getSnapshot);
  const item = findItem(state, target);
  const model = target.type === "skill" ? output as SkillEditorModel : undefined;
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState("");
  const [trial, setTrial] = useState<CommandCatalog>();
  const revision = Number(target.revision);

  if (!item) return null;
  const draft = model ? { kind: "skills" as const, model } : item.draft;
  const plugin = draft?.kind === "plugins" ? draft.plugin : undefined;
  const service = draft?.kind === "mcp" ? draft.mcp : undefined;
  const old = revision !== item.revision;
  const locked = busy || testing;
  async function run(action: () => Promise<void> | void) {
    setError("");
    setBusy(true);
    try { await action(); }
    catch (reason) { if (!signal.aborted) setError(reason instanceof Error ? reason.message : "操作失败，请重试。"); }
    finally { if (!signal.aborted) setBusy(false); }
  }
  function tryCommands() {
    if (trial) { setTrial(undefined); return; }
    const manifest = plugin ?? (service ? mcpPlugin(state.mcp.find((s) => s.id === target.id)!)
      : skillPlugin(state.skills.find((s) => s.id === target.id)!));
    const catalog = new CommandCatalog();
    catalog.register(manifest, bindingsFor(manifest));
    setTrial(catalog);
  }

  return <article className={`${styles.settings} ${styles.preview}`} aria-label={`${labels[item.kind]} 详情`}>
    <header className={styles.dialogHeader}>
      <div className={styles.dialogTools}>
        <ResourceIcon item={item}/>
        <span className={styles.kind}>{labels[item.kind]} · v{revision}</span>
        <div className={styles.spacer}/>
        {item.kind === "skills" && item.revision > 1 && <select aria-label="查看 Skill 版本" value={revision}
          disabled={locked} onChange={(event) => requestOpen({ ...target, revision: event.target.value })}>
          {Array.from({ length: item.revision }, (_, i) => item.revision - i).map((v) =>
            <option key={v} value={v}>v{v}{v === item.revision ? " · 当前" : ""}</option>)}
        </select>}
        {!old && <button type="button" role="switch" aria-checked={item.enabled} disabled={locked}
          className={styles.switch} aria-label={`启用${labels[item.kind]}`} title={item.enabled ? "已启用，点击停用" : "已停用，点击启用"}
          onClick={() => void run(() => workspace.setEnabled(item.kind, item, !item.enabled))}><span/></button>}
      </div>
      <h2>{model?.displayName || item.name}</h2>
      <p>{model ? skillEditorView(model, "SKILL.md").details.summary : item.description}</p>
    </header>
    <div className={styles.dialogBody}>
      {trial && <Trial catalog={trial}/>}
      {item.unavailable && <p className={styles.error}>{item.unavailable}</p>}
      {model && <SkillEditor model={model}/>}
      {service && <McpEditor value={service} system={item.system} onTesting={setTesting}/>}
      {plugin && <ResourceEditor draft={plugin} options={resourceOptions(state.skills, state.mcp)} preview={(resource) => {
        const next = { type: resource.type, id: resource.target, revision: String(resource.revision) };
        return findItem(state, next) ? () => requestOpen(next) : undefined;
      }}/>}
    </div>
    {error && <p className={styles.error} role="alert">{error}</p>}
    <footer className={styles.actions}>
      {!item.system && !old && <button type="button" className={styles.danger} disabled={locked} onClick={() => void run(async () => {
        if (!window.confirm(`删除「${item.name}」？关联的命令将无法继续使用。`)) return;
        await workspace.remove(item.kind, item);
        actions.removed(item);
      })}>删除</button>}
      {model && <button type="button" disabled={locked} onClick={() => void run(() =>
        downloadSkillFile(`${model.bundle.rootDirectory}.zip`, exportSkillZip(model.bundle)))}>导出 ZIP</button>}
      <div className={styles.spacer}/>
      {!item.system && <button type="button" disabled={locked || !draft} onClick={() => actions.edit({ ...item, draft })}>
        {old ? "以此版本编辑" : "编辑"}
      </button>}
      {!old && <button type="button" className={styles.primary} disabled={locked || !draft || !!item.unavailable ||
        !!plugin && !plugin.commands.length || !!service && !item.enabled} onClick={() => void run(tryCommands)}>
        <Icon name="chat"/>{trial ? "收起试用" : "试用"}
      </button>}
    </footer>
  </article>;
}
