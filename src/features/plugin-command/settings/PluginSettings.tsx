import { useEffect, useState, useSyncExternalStore } from "react";
import { newSkillEditor, skillEditorView } from "../../ai-config";
import { createId } from "../contract";
import { getPluginWorkspace, type Kind, type PluginWorkspace } from "./pluginWorkspace";
import { ResourceDialog, newMcpItem, type Draft, type LibraryItem } from "./ResourceDialog";
import { Icon, ResourceIcon } from "./icons";
import styles from "./PluginSettings.module.css";

interface SettingsProps {
  active?: boolean;
  onDirtyChange?(dirty: boolean): void;
  workspace?: PluginWorkspace;
}

function newItem(kind: Kind): LibraryItem {
  if (kind === "mcp") return newMcpItem();
  const id = kind === "plugins" ? `plugin:${createId()}` : createId();
  const draft: Draft = kind === "plugins"
    ? { kind, plugin: { id, revision: 0, name: "", resources: {}, commands: [] } }
    : { kind, model: newSkillEditor() };
  return { kind, id, draft, name: "", description: "", revision: 0, system: false, enabled: false };
}

function savedDraft(item: LibraryItem, draft: Draft): LibraryItem {
  if (draft.kind === "mcp") return { ...item, draft, name: draft.mcp.name || "未命名服务",
    description: draft.mcp.description || "继续编辑", temporary: true };
  const skill = draft.kind === "skills" ? skillEditorView(draft.model, "SKILL.md") : undefined;
  const name = draft.kind === "plugins" ? draft.plugin.name : draft.model.displayName;
  const icon = draft.kind === "plugins" ? draft.plugin.icon : undefined;
  const description = draft.kind === "plugins" ? draft.plugin.description : skill?.details.summary;
  return { ...item, draft, icon, name: name || "未命名草稿", description: description || "继续编辑", temporary: true };
}

export function PluginSettings({ active = true, onDirtyChange, workspace = getPluginWorkspace() }: SettingsProps) {
  const state = useSyncExternalStore(workspace.subscribe, workspace.getSnapshot);
  const [kind, setKind] = useState<Kind>("plugins");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<LibraryItem>();
  const [drafts, setDrafts] = useState<LibraryItem[]>([]);
  const [pending, setPending] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const label = kind === "plugins" ? "插件" : kind === "skills" ? " Skill" : " MCP 服务";

  useEffect(() => { void workspace.start(); }, [workspace]);
  useEffect(() => { if (!active) setSelected(undefined); }, [active]);

  const published: LibraryItem[] = kind === "plugins"
    ? state.plugins.map(({ manifest, enabled, system, unavailable }) => ({
      kind, id: manifest.id, revision: manifest.revision, name: manifest.name, icon: manifest.icon,
      description: manifest.description || `${manifest.commands.length} 个命令`,
      keywords: manifest.commands.flatMap((c) => [c.name, ...c.aliases ?? []]).join(" "),
      enabled, system, unavailable, draft: { kind, plugin: manifest },
    }))
    : kind === "skills" ? state.skills.map((item) => ({ ...item, kind, keywords: [item.slug, ...item.tags].join(" ") }))
    : state.mcp.map(({ id, name, revision, description, tools, url, enabled, system }) => ({
      kind, id, revision, name, enabled, system, description: description || `${tools.length} 个工具`,
      keywords: tools.map((tool) => `${tool.title} ${tool.name}`).join(" "),
      draft: { kind, mcp: { id, name, description, url, revision, tools: tools.map((tool) => tool.name), available: tools } },
    }));
  const matches = (item: LibraryItem) => [item.name, item.description, item.keywords]
    .some((text) => text?.toLowerCase().includes(query.trim().toLowerCase()));
  const groups = [
    { title: "临时草稿", items: drafts.filter((item) => item.kind === kind) },
    { title: "我的" + label, items: published.filter((item) => !item.system) },
    { title: "系统提供", items: published.filter((item) => item.system) },
  ].map((group) => ({ ...group, items: group.items.filter(matches) })).filter((group) => group.items.length);

  function open(item: LibraryItem) {
    setNotice("");
    setError("");
    setSelected(item);
  }
  async function toggle(item: LibraryItem) {
    setPending(item.id);
    setError("");
    setNotice("");
    try { await workspace.setEnabled(kind, item, !item.enabled); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "操作失败，请重试。"); }
    finally { setPending(""); }
  }

  return (
    <div className={styles.settings}>
      <header className={styles.top}>
        <div className={styles.titleBar}>
          <h1>插件管理</h1>
          <label className={styles.search}>
            <Icon name="search"/>
            <input type="search" aria-label={`搜索${label}`} placeholder={kind === "plugins" ? "搜索插件或命令" : kind === "mcp" ? "搜索 MCP 服务或工具" : "搜索 Skill、描述或标签"}
              value={query} onChange={(e) => setQuery(e.target.value)}/>
          </label>
          <button className={styles.round} type="button" title="刷新" aria-label="刷新目录" disabled={state.loading || !!pending}
            onClick={() => { setError(""); setNotice(""); void workspace.refresh(); }}><Icon name="refresh"/></button>
          <button className={styles.primary} type="button" aria-label={`新建${label}`}
            onClick={() => open(newItem(kind))}><Icon name="plus"/>新增</button>
        </div>
        <nav aria-label="插件管理">
          {(["plugins", "skills", "mcp"] as const).map((key) => (
            <button type="button" aria-pressed={kind === key} key={key}
              onClick={() => { setKind(key); setQuery(""); setError(""); setNotice(""); }}>
              {key === "plugins" ? "插件" : key === "skills" ? "Skill 资源库" : "MCP 服务"}
            </button>
          ))}
        </nav>
      </header>
      <div className={styles.directory}>
        {state.loading && <p role="status">正在加载目录…</p>}
        {(error || state.error) && <p className={styles.error} role="alert">{error || state.error}
          <button type="button" onClick={() => { setError(""); void workspace.refresh(); }}>重试</button></p>}
        {notice && <p className={styles.notice} role="status">{notice}</p>}
        {!groups.length && !state.loading && !state.error &&
          <p className={styles.hint}>{query ? `没有匹配的${label}，试试其他关键词。` : `还没有${label}，点击「新增」创建。`}</p>}
        {groups.map(({ title, items }) => (
          <section key={title} aria-label={title}>
            <h2>{title}</h2>
            <div className={styles.grid}>
              {items.map((item) => (
                <div className={styles.item} key={item.id}>
                  <button type="button" className={styles.detail} aria-label={item.name} onClick={() => open(item)}>
                    <ResourceIcon item={item}/>
                    <span>
                      <strong>{item.name}</strong>
                      <small title={item.unavailable || item.description}>{item.unavailable || item.description}</small>
                    </span>
                  </button>
                  {item.temporary ? <button type="button" className={styles.round} aria-label={`继续编辑 ${item.name}`}
                    onClick={() => open(item)}><Icon name="edit"/></button> : (
                    <button type="button" className={styles.round} aria-pressed={item.enabled}
                      aria-label={`${item.enabled ? "停用" : "启用"} ${item.name}`}
                      title={`v${item.revision} · ${item.enabled ? "已启用，点击停用" : "已停用，点击启用"}`}
                      disabled={!!pending || state.loading} onClick={() => void toggle(item)}>
                      <Icon name={item.enabled ? "check" : "plus"}/>
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
      {active && selected && <ResourceDialog item={selected} workspace={workspace} onDirtyChange={onDirtyChange}
        onClose={() => setSelected(undefined)}
        onFinish={(message, draft) => {
          setDrafts((previous) => {
            const remaining = previous.filter((value) => value.id !== selected.id);
            return draft ? [savedDraft(selected, draft), ...remaining] : remaining;
          });
          setQuery("");
          setNotice(message);
          setSelected(undefined);
        }}/>}
    </div>
  );
}
