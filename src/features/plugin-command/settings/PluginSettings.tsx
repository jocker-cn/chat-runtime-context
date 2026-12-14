import { type RefObject, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { WorkbenchSplit, type WorkbenchSplitHandle, useWorkbenchLifetime } from "../../workbench";
import { matchesItem, newItem, publishedItems, savedDraft, type Draft, type LibraryItem } from "./library";
import { getPluginWorkspace, type Kind, type PluginWorkspace } from "./pluginWorkspace";
import { ResourceDialog } from "./ResourceDialog";
import { createLibraryWorkbench, libraryEntry, reconcilePreviews } from "./ResourcePreview";
import { Icon, ResourceIcon, SystemPluginIcons, type PluginIcons } from "./icons";
import styles from "./PluginSettings.module.css";

interface SettingsProps {
  active?: boolean;
  onDirtyChange?(dirty: boolean): void;
  workspace?: PluginWorkspace;
  systemIcons?: PluginIcons;
}

function useLibrary() {
  const [kind, setKind] = useState<Kind>("plugins");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<LibraryItem>();
  const [drafts, setDrafts] = useState<LibraryItem[]>([]);
  const [pending, setPending] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const label = kind === "plugins" ? "插件" : kind === "skills" ? " Skill" : " MCP 服务";

  return { kind, setKind, query, setQuery, selected, setSelected, drafts, setDrafts, pending, setPending,
    notice, setNotice, error, setError, label };
}

type Library = ReturnType<typeof useLibrary>;

function focusItem(root: HTMLElement | null, id: string) {
  const element = Array.from(root?.querySelectorAll<HTMLButtonElement>("[data-item]") ?? [])
    .find((button) => button.dataset.item === id);
  element?.focus({ preventScroll: true });
  element?.scrollIntoView?.({ block: "nearest" });
}

function selectCategory(kind: Kind, setKind: Library["setKind"], setQuery: Library["setQuery"]) {
  setKind(kind);
  setQuery("");
}

function useDirectoryActions(library: Library) {
  const split = useRef<WorkbenchSplitHandle>(null);
  const directory = useRef<HTMLDivElement>(null);
  const actions = usePreviewActions(library, split, directory);
  return { split, directory, actions };
}

function usePreviewActions({ setKind, setQuery, setDrafts, setNotice, setSelected }: Library,
  split: RefObject<WorkbenchSplitHandle | null>, directory: RefObject<HTMLDivElement | null>) {
  return useMemo(() => ({
    edit: setSelected,
    removed(item: LibraryItem) {
      setDrafts((items) => without(items, item));
      setNotice(`已删除「${item.name}」。`);
    },
    locate(category: Kind, id: string) {
      selectCategory(category, setKind, setQuery);
      split.current?.revealMain();
      requestAnimationFrame(() => focusItem(directory.current, id));
    },
  }), [setKind, setQuery, setDrafts, setNotice, setSelected]);
}

function without(items: LibraryItem[], item: LibraryItem) {
  return items.filter((value) => value.id !== item.id || value.kind !== item.kind);
}

function useDirectory(workspace: PluginWorkspace, active: boolean) {
  const state = useSyncExternalStore(workspace.subscribe, workspace.getSnapshot);
  const library = useLibrary();
  const { split, directory, actions } = useDirectoryActions(library);
  const [shown, setShown] = useState(false);
  const opener = useRef<HTMLButtonElement | null>(null);
  const workbench = useMemo(() => createLibraryWorkbench(workspace, actions), [workspace, actions]);
  useWorkbenchLifetime(workbench);
  const { setSelected } = library;
  useEffect(() => { void workspace.start(); }, [workspace]);
  useEffect(() => { if (!active) { setSelected(undefined); } }, [active, setSelected]);
  useEffect(() => { reconcilePreviews(workbench, state); }, [workbench, state]);
  return { ...library, state, workspace, split, directory, workbench, shown, setShown, opener };
}

type Panel = ReturnType<typeof useDirectory>;

function groupsFor({ state, kind, drafts, label, query }: Panel) {
  const published = publishedItems(state, kind);
  const matches = (item: LibraryItem) => matchesItem(item, query);
  return  [
    { title: "临时草稿", items: drafts.filter((item) => item.kind === kind) },
    { title: "我的" + label, items: published.filter((item) => !item.system) },
    { title: "系统提供", items: published.filter((item) => item.system) },
  ].map((group) => ({ ...group, items: group.items.filter(matches) })).filter((group) => group.items.length);

}

function openItem(panel: Panel, item: LibraryItem, button?: HTMLButtonElement) {
  const { setNotice, setError, setSelected, workbench, opener, setShown } = panel;
  setNotice("");
  setError("");
  if (!item.revision || item.temporary) { return setSelected(item); }
  const { target, source } = libraryEntry(item);
  try {
    workbench.open(target, { source });
    if (button) { opener.current = button; }
    setShown(true);
  } catch { setError("This resource has changed. Refresh the catalog."); }
}

function close({ setShown, opener }: Panel) {
  setShown(false);
  opener.current?.focus({ preventScroll: true });
}

async function toggle({ kind, setPending, setError, setNotice, workspace }: Panel, item: LibraryItem) {
  setPending(item.id);
  setError("");
  setNotice("");
  try { await workspace.setEnabled(kind, item, !item.enabled); }
  catch (reason) { setError(reason instanceof Error ? reason.message : "The operation failed. Try again."); }
  finally { setPending(""); }
}

function finish(panel: Panel, selected: LibraryItem, message: string, draft?: Draft) {
  panel.setDrafts((previous) => {
    const remaining = without(previous, selected);
    return draft ? [savedDraft(selected, draft), ...remaining] : remaining;
  });
  if (!draft && selected.revision && !selected.temporary) {
    const updated = publishedItems(panel.workspace.getSnapshot(), selected.kind).find((item) => item.id === selected.id);
    if (updated && updated.revision !== selected.revision) { openItem(panel, updated); }
  }
  panel.setQuery("");
  panel.setNotice(message);
  panel.setSelected(undefined);
}

function DirectoryButtons(panel: Panel) {
  const { state, pending, workspace, setNotice, setError, shown, opener, setShown, label, kind } = panel;
  return <>
    <button className={styles.round} type="button" title="刷新" aria-label="刷新目录" disabled={state.loading || !!pending}
      onClick={() => { setError(""); setNotice(""); void workspace.refresh(); }}><Icon name="refresh"/></button>
    <button className={styles.round} type="button" title={shown ? "收起工作台" : "打开工作台"} aria-label="工作台"
      aria-expanded={shown} onClick={(event) => {
        opener.current = event.currentTarget;
        if (shown) { close(panel); } else { setShown(true); }
      }}><Icon name="panel"/></button>
    <button className={styles.primary} type="button" aria-label={`新建${label}`}
      onClick={() => openItem(panel, newItem(kind))}><Icon name="plus"/>新增</button>
  </>;
}

function Categories({ kind, setKind, setQuery, setError, setNotice }: Panel) {
  return <nav aria-label="插件管理">
    {(["plugins", "skills", "mcp"] as const).map((key) => (
      <button type="button" aria-pressed={kind === key} key={key}
        onClick={() => { selectCategory(key, setKind, setQuery); setError(""); setNotice(""); }}>
        {key === "plugins" ? "插件" : key === "skills" ? "Skill 资源库" : "MCP 服务"}
      </button>
    ))}
  </nav>;
}

function Header(panel: Panel) {
  const { label, kind, query, setQuery } = panel;
  return <header className={styles.top}>
    <div className={styles.titleBar}>
      <h1>插件管理</h1>
      <label className={styles.search}>
        <Icon name="search"/>
        <input type="search" aria-label={`搜索${label}`} placeholder={kind === "plugins" ? "搜索插件或命令" : kind === "mcp" ? "搜索 MCP 服务或工具" : "搜索 Skill、描述或标签"}
          value={query} onChange={(e) => setQuery(e.target.value)}/>
      </label>
      <DirectoryButtons {...panel}/>
    </div>
    <Categories {...panel}/>
  </header>;
}

function ItemAction({ panel, item }: { panel: Panel; item: LibraryItem }) {
  const { pending, state } = panel;
  return item.temporary ? <button type="button" className={styles.round} aria-label={`继续编辑 ${item.name}`}
    onClick={() => openItem(panel, item)}><Icon name="edit"/></button> : (
    <button type="button" className={styles.round} aria-pressed={item.enabled}
      aria-label={`${item.enabled ? "停用" : "启用"} ${item.name}`}
      title={`v${item.revision} · ${item.enabled ? "已启用，点击停用" : "已停用，点击启用"}`}
      disabled={!!pending || state.loading} onClick={() => void toggle(panel, item)}>
      <Icon name={item.enabled ? "check" : "plus"}/>
    </button>
  );
}

function Item({ panel, item }: { panel: Panel; item: LibraryItem }) {
  return <div className={styles.item}>
    <button type="button" className={styles.detail} aria-label={item.name} data-item={item.temporary ? undefined : item.id}
      onClick={(event) => openItem(panel, item, event.currentTarget)}>
      <ResourceIcon item={item}/>
      <span>
        <strong>{item.name}</strong>
        <small title={item.unavailable || item.description}>{item.unavailable || item.description}</small>
      </span>
    </button>
    <ItemAction panel={panel} item={item}/>
  </div>;
}

function Notices({ panel, empty }: { panel: Panel; empty: boolean }) {
  const { state, error, setError, workspace, notice, query, label } = panel;
  return <>
    {state.loading && <p role="status">正在加载目录…</p>}
    {(error || state.error) && <p className={styles.error} role="alert">{error || state.error}
      <button type="button" onClick={() => { setError(""); void workspace.refresh(); }}>重试</button></p>}
    {notice && <p className={styles.notice} role="status">{notice}</p>}
    {empty && !state.loading && !state.error &&
      <p className={styles.hint}>{query ? `没有匹配的${label}，试试其他关键词。` : `还没有${label}，点击「新增」创建。`}</p>}
  </>;
}

function Directory(panel: Panel) {
  const groups = groupsFor(panel);
  return <div ref={panel.directory} className={styles.directory}>
    <Notices panel={panel} empty={!groups.length}/>
    {groups.map(({ title, items }) => (
      <section key={title} aria-label={title}>
        <h2>{title}</h2>
        <div className={styles.grid}>
          {items.map((item) => <Item key={item.id} item={item} panel={panel}/>)}
        </div>
      </section>
    ))}
  </div>;
}

export function PluginSettings({ systemIcons, active = true, onDirtyChange, workspace = getPluginWorkspace() }: SettingsProps) {
  const panel = useDirectory(workspace, active);
  const { workbench, split, shown, selected, setSelected } = panel;
  return <SystemPluginIcons.Provider value={systemIcons}>
    <WorkbenchSplit workbench={workbench} ref={split} visible={active && shown} onClose={() => close(panel)}>
      <div className={`${styles.settings} ${styles.library}`}>
        <Header {...panel}/>
        <Directory {...panel}/>
      </div>
    </WorkbenchSplit>
    {active && selected && <ResourceDialog item={selected} workspace={workspace} onDirtyChange={onDirtyChange}
      onClose={() => setSelected(undefined)} onFinish={(message, draft) => finish(panel, selected, message, draft)}/>}
  </SystemPluginIcons.Provider>;
}
