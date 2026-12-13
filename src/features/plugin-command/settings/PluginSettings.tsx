import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { WorkbenchSplit, type WorkbenchSplitHandle, type WorkbenchStore } from "../../workbench";
import { matchesItem, newItem, publishedItems, savedDraft, type LibraryItem } from "./library";
import { getPluginWorkspace, type Kind, type PluginWorkspace } from "./pluginWorkspace";
import { ResourceDialog } from "./ResourceDialog";
import { createLibraryWorkbench, libraryEntry, reconcilePreviews } from "./ResourcePreview";
import { Icon, ResourceIcon } from "./icons";
import styles from "./PluginSettings.module.css";

interface SettingsProps {
  active?: boolean;
  onDirtyChange?(dirty: boolean): void;
  workspace?: PluginWorkspace;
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

  const [shown, setShown] = useState(false);
  const split = useRef<WorkbenchSplitHandle>(null);
  const directory = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const current = useRef<WorkbenchStore>(undefined);
  const workbench = useMemo(() => createLibraryWorkbench(workspace, {
    edit: setSelected,
    removed(item) {
      setDrafts((items) => items.filter((value) => value.id !== item.id || value.kind !== item.kind));
      setNotice(`已删除「${item.name}」。`);
    },
    locate(category, id) {
      setKind(category);
      setQuery("");
      split.current?.revealMain();
      requestAnimationFrame(() => {
        const element = Array.from(directory.current?.querySelectorAll<HTMLButtonElement>("[data-item]") ?? [])
          .find((button) => button.dataset.item === id);
        element?.focus({ preventScroll: true });
        element?.scrollIntoView?.({ block: "nearest" });
      });
    },
  }), [workspace]);
  useEffect(() => {
    current.current = workbench;
    return () => {
      current.current = undefined;
      queueMicrotask(() => { if (current.current !== workbench) workbench.dispose(); });
    };
  }, [workbench]);
  useEffect(() => { reconcilePreviews(workbench, state); }, [workbench, state]);

  const published = publishedItems(state, kind);
  const matches = (item: LibraryItem) => matchesItem(item, query);
  const groups = [
    { title: "临时草稿", items: drafts.filter((item) => item.kind === kind) },
    { title: "我的" + label, items: published.filter((item) => !item.system) },
    { title: "系统提供", items: published.filter((item) => item.system) },
  ].map((group) => ({ ...group, items: group.items.filter(matches) })).filter((group) => group.items.length);

  function open(item: LibraryItem, button?: HTMLButtonElement) {
    setNotice("");
    setError("");
    if (!item.revision || item.temporary) return setSelected(item);
    const { target, source } = libraryEntry(item);
    try {
      workbench.open(target, { source });
      if (button) opener.current = button;
      setShown(true);
    } catch { setError("该资源已更新，请刷新目录。"); }
  }
  function close() {
    setShown(false);
    opener.current?.focus({ preventScroll: true });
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
    <>
      <WorkbenchSplit workbench={workbench} ref={split} visible={active && shown} onClose={close}>
        <div className={`${styles.settings} ${styles.library}`}>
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
              <button className={styles.round} type="button" title={shown ? "收起工作台" : "打开工作台"} aria-label="工作台"
                aria-expanded={shown} onClick={(event) => {
                  opener.current = event.currentTarget;
                  if (shown) close(); else setShown(true);
                }}><Icon name="panel"/></button>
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
          <div ref={directory} className={styles.directory}>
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
                      <button type="button" className={styles.detail} aria-label={item.name} data-item={item.temporary ? undefined : item.id}
                        onClick={(event) => open(item, event.currentTarget)}>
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
        </div>
      </WorkbenchSplit>
      {active && selected && <ResourceDialog item={selected} workspace={workspace} onDirtyChange={onDirtyChange}
        onClose={() => setSelected(undefined)}
        onFinish={(message, draft) => {
          setDrafts((previous) => {
            const remaining = previous.filter((value) => value.id !== selected.id || value.kind !== selected.kind);
            return draft ? [savedDraft(selected, draft), ...remaining] : remaining;
          });
          if (!draft && selected.revision && !selected.temporary) {
            const updated = publishedItems(workspace.getSnapshot(), selected.kind).find((item) => item.id === selected.id);
            if (updated && updated.revision !== selected.revision) open(updated);
          }
          setQuery("");
          setNotice(message);
          setSelected(undefined);
        }}/>}
    </>
  );
}
