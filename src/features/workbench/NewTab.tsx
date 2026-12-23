import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { ResourceProvider, WorkbenchEntry } from "./contract";
import type { WorkbenchStore } from "./WorkbenchStore";
import { targetKey } from "./ResourceVersions";
import { Icon } from "./Icon";
import styles from "./Workbench.module.css";

interface NewTabProps {
  workbench: WorkbenchStore;
  providers: readonly ResourceProvider[];
  active: boolean;
}

type Results = Map<ResourceProvider, readonly WorkbenchEntry[]>;
type Report = (provider: ResourceProvider, entries: readonly WorkbenchEntry[]) => void;

function allowed(provider: ResourceProvider, item: WorkbenchEntry) {
  return item.target.type === provider.type && provider.canOpen?.(item.target) !== false;
}

async function search(provider: ResourceProvider, query: string, signal: AbortSignal, report: Report) {
  try {
    const entries = await provider.search?.(query, signal);
    if (entries && !signal.aborted) {
      report(provider, entries.filter((item) => allowed(provider, item)).slice(0, 30));
    }
  } catch {
    if (!signal.aborted) { report(provider, []); }
  }
}

function finishSearch(providers: readonly ResourceProvider[], results: Results): Results {
  return new Map(providers.map((provider) => [provider, results.get(provider) ?? []]));
}

function useSearch(providers: readonly ResourceProvider[], query: string, active: boolean) {
  const [results, setResults] = useState<Results>(new Map());
  useEffect(() => {
    setResults(new Map());
    if (!active) { return; }
    const report: Report = (provider, entries) => setResults((old) => new Map(old).set(provider, entries));
    return scheduleSearch(providers, query, report, () => {
      setResults((old) => finishSearch(providers, old));
    });
  }, [active, providers, query]);
  return { results, loading: providers.some((provider) => provider.search && !results.has(provider)) };
}

function scheduleSearch(providers: readonly ResourceProvider[], query: string, report: Report, expire: () => void) {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    for (const provider of providers) {
      if (provider.search) { void search(provider, query, controller.signal, report); }
    }
  }, query ? 100 : 0);
  const timeout = setTimeout(() => { controller.abort(); expire(); }, 4000);
  return () => { clearTimeout(timeout); clearTimeout(timer); controller.abort(); };
}

function suggestions(providers: readonly ResourceProvider[], query: string, results: Results) {
  const shortcuts: WorkbenchEntry[] = [];
  const entries = new Map<string, WorkbenchEntry>();
  for (const provider of providers) {
    try {
      addShortcuts(provider, query, entries, shortcuts);
      for (const item of results.get(provider) ?? []) { entries.set(targetKey(item.target), item); }
    } catch {
      // A broken matcher or permission check cannot disable the other sources.
      continue;
    }
  }
  return { matches: [...entries.values()], shortcuts };
}

function addShortcuts(provider: ResourceProvider, query: string, entries: Map<string, WorkbenchEntry>,
  shortcuts: WorkbenchEntry[]) {
  const exact = query && provider.matchInput?.(query);
  if (exact && allowed(provider, exact)) { entries.set(targetKey(exact.target), exact); }
  for (const item of provider.shortcuts ?? []) {
    if (!allowed(provider, item)) { continue; }
    shortcuts.push(item);
    if (query && (item.title + " " + (item.detail ?? "")).toLowerCase().includes(query.toLowerCase())) {
      entries.set(targetKey(item.target), item);
    }
  }
}

function useSearchField(active: boolean) {
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (active) { field.current?.focus({ preventScroll: true }); }
  }, [active]);
  return field;
}

function useSearchInput(active: boolean) {
  const [input, setInput] = useState("");
  const [index, setIndex] = useState(0);
  const [error, setError] = useState("");
  const field = useSearchField(active);
  const listId = useId();
  function change(value: string) {
    setInput(value);
    setIndex(0);
    setError("");
  }
  return { input, field, listId, index, setIndex, change, error, setError };
}

function useSuggestions({ workbench, providers, active }: NewTabProps) {
  const form = useSearchInput(active);
  const query = form.input.trim();
  const { results, loading } = useSearch(providers, query, active);
  const { shortcuts, matches } = suggestions(providers, query, results);
  const selected = Math.min(form.index, Math.max(matches.length - 1, 0));
  const hint = providers.find((item) => item.inputHint)?.inputHint;
  function open(item: WorkbenchEntry) {
    try { workbench.open(item.target, { source: item.source }); }
    catch { form.setError("This resource is no longer available. Search again."); }
  }
  return { ...form, query, selected, hint, matches, shortcuts, loading, open };
}

type Search = ReturnType<typeof useSuggestions>;

function keyDown(event: KeyboardEvent<HTMLInputElement>, search: Search) {
  if (event.nativeEvent.isComposing) { return; }
  const { matches, selected, input, listId } = search;
  if (event.key === "Escape" && input) {
    event.stopPropagation();
    search.change("");
  } else if (event.key === "Enter" && matches[selected]) {
    search.open(matches[selected]);
  } else if (matches.length && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
    const next = (selected + (event.key === "ArrowUp" ? -1 : 1) + matches.length) % matches.length;
    search.setIndex(next);
    document.getElementById(`${listId}-${next}`)?.scrollIntoView?.({ block: "nearest" });
  } else { return; }
  event.preventDefault();
}

function SearchField({ search }: { search: Search }) {
  const { input, field, hint, listId, matches, selected, change } = search;
  return <div className={styles.search}>
    <Icon name="search" size={19} />
    <input ref={field} role="combobox" aria-label="搜索工作台资源" aria-controls={listId}
      aria-expanded={!!matches.length} aria-autocomplete="list" autoComplete="off" maxLength={2048}
      aria-activedescendant={matches.length ? `${listId}-${selected}` : undefined}
      placeholder={hint ?? "搜索资源"} value={input} onKeyDown={(event) => keyDown(event, search)}
      onChange={(event) => change(event.target.value)}/>
    {!!input && <button type="button" aria-label="清空搜索" onClick={() => { change(""); field.current?.focus(); }}>
      <Icon name="close" />
    </button>}
  </div>;
}

function Shortcuts({ shortcuts, open }: Pick<Search, "shortcuts" | "open">) {
  return <>
    <h3>打开</h3>
    <div className={styles.shortcuts}>
      {shortcuts.map((item) => <button key={targetKey(item.target)} type="button" onClick={() => open(item)}
        title={item.detail ?? item.title}>
        <Icon name={item.icon ?? "document"} size={20} />
        <span>{item.title}</span>
      </button>)}
    </div>
  </>;
}

function SearchResults({ listId, matches, selected, open }: Pick<Search, "listId" | "matches" | "selected" | "open">) {
  return <div id={listId} role="listbox" aria-label="工作台资源">
    {matches.map((item, i) => <button type="button" key={targetKey(item.target)} id={`${listId}-${i}`}
      role="option" aria-selected={i === selected} className={styles.match} onClick={() => open(item)}>
      <Icon name={item.icon ?? "document"} size={19} />
      <span><strong>{item.title}</strong>{item.detail && <small>{item.detail}</small>}</span>
      <Icon name="next" size={14} />
    </button>)}
  </div>;
}

export function NewTab(props: NewTabProps) {
  const search = useSuggestions(props);
  const { query, error, matches, shortcuts, open, loading } = search;
  return <div className={styles.start} data-workbench="new-tab">
    <SearchField search={search}/>
    {error && <p role="alert">{error}</p>}
    {!query && !!shortcuts.length && <Shortcuts shortcuts={shortcuts} open={open}/>}
    {!!matches.length && <h3>{query ? "搜索结果" : "推荐"}</h3>}
    <SearchResults listId={search.listId} matches={matches} selected={search.selected} open={open}/>
    {!matches.length && (query || !shortcuts.length) &&
      <p className={styles.muted} role="status">{loading ? "正在搜索…" : query ? "没有找到匹配的资源" : "暂无可用资源"}</p>}
  </div>;
}
