import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { ResourceProvider, WorkbenchEntry } from "./contract";
import type { WorkbenchStore } from "./WorkbenchStore";
import { Icon } from "./Icon";
import styles from "./Workbench.module.css";

const identity = ({ target }: WorkbenchEntry) => JSON.stringify([target.type, target.id, target.revision]);

function useSearch(providers: readonly ResourceProvider[], query: string, active: boolean) {
  const [results, setResults] = useState<Map<ResourceProvider, readonly WorkbenchEntry[]>>(new Map());
  useEffect(() => {
    setResults(new Map());
    if (!active) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => {
      for (const provider of providers) {
        if (!provider.search) continue;
        void Promise.resolve().then(() => provider.search!(query, signal)).then((entries) => {
          if (signal.aborted) return;
          const allowed = entries.filter((item) => item.target.type === provider.type &&
            provider.canOpen?.(item.target) !== false).slice(0, 30);
          setResults((current) => new Map(current).set(provider, allowed));
        }).catch(() => {
          if (!signal.aborted) setResults((current) => new Map(current).set(provider, []));
        });
      }
    }, query ? 100 : 0);
    const timeout = setTimeout(() => {
      controller.abort();
      setResults((current) => new Map(providers.map((provider) => [provider, current.get(provider) ?? []])));
    }, 4000);
    return () => { clearTimeout(timeout); clearTimeout(timer); controller.abort(); };
  }, [active, providers, query]);
  return { results, loading: providers.some((provider) => provider.search && !results.has(provider)) };
}

export function NewTab({ workbench, providers, active }: {
  workbench: WorkbenchStore;
  providers: readonly ResourceProvider[];
  active: boolean;
}) {
  const [input, setInput] = useState("");
  const [index, setIndex] = useState(0);
  const [error, setError] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const listId = useId();
  const query = input.trim();
  const { results, loading } = useSearch(providers, query, active);
  const shortcuts: WorkbenchEntry[] = [];
  const entries = new Map<string, WorkbenchEntry>();
  for (const provider of providers) {
    try {
      const exact = query && provider.matchInput?.(query);
      if (exact && exact.target.type === provider.type && provider.canOpen?.(exact.target) !== false) {
        entries.set(identity(exact), exact);
      }
      for (const item of provider.shortcuts ?? []) {
        if (item.target.type !== provider.type || provider.canOpen?.(item.target) === false) continue;
        shortcuts.push(item);
        if (query && (item.title + " " + (item.detail ?? "")).toLowerCase().includes(query.toLowerCase())) {
          entries.set(identity(item), item);
        }
      }
      for (const item of results.get(provider) ?? []) entries.set(identity(item), item);
    } catch {
      // A broken matcher or permission check cannot disable the other sources.
      continue;
    }
  }
  const matches = [...entries.values()];
  const selected = Math.min(index, Math.max(matches.length - 1, 0));

  useEffect(() => {
    if (active) field.current?.focus({ preventScroll: true });
  }, [active]);

  function open(item: WorkbenchEntry) {
    try {
      workbench.open(item.target, { source: item.source });
    } catch {
      setError("该资源已不可用，请重新搜索。");
    }
  }

  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape" && input) {
      event.preventDefault();
      event.stopPropagation();
      setInput("");
      setIndex(0);
      setError("");
    } else if (event.key === "Enter" && matches[selected]) {
      event.preventDefault();
      open(matches[selected]);
    } else if (matches.length && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      const next = (selected + (event.key === "ArrowUp" ? -1 : 1) + matches.length) % matches.length;
      setIndex(next);
      document.getElementById(`${listId}-${next}`)?.scrollIntoView?.({ block: "nearest" });
    }
  }

  const hint = providers.find((item) => item.inputHint)?.inputHint;
  return <div className={styles.start}>
    <div className={styles.search}>
      <Icon name="search" size={19} />
      <input ref={field} role="combobox" aria-label="搜索工作台资源" aria-controls={listId}
        aria-expanded={!!matches.length} aria-autocomplete="list" autoComplete="off" maxLength={2048}
        aria-activedescendant={matches.length ? `${listId}-${selected}` : undefined}
        placeholder={hint ?? "搜索资源"} value={input} onKeyDown={keyDown}
        onChange={(event) => { setInput(event.target.value); setIndex(0); setError(""); }}/>
      {!!input && <button type="button" aria-label="清空搜索" onClick={() => { setInput(""); setIndex(0); field.current?.focus(); }}>
        <Icon name="close" />
      </button>}
    </div>
    {error && <p role="alert">{error}</p>}
    {!query && !!shortcuts.length && <>
      <h3>打开</h3>
      <div className={styles.shortcuts}>
        {shortcuts.map((item) => <button key={identity(item)} type="button" onClick={() => open(item)}
          title={item.detail ?? item.title}>
          <Icon name={item.icon ?? "document"} size={20} />
          <span>{item.title}</span>
        </button>)}
      </div>
    </>}
    {!!matches.length && <h3>{query ? "搜索结果" : "推荐"}</h3>}
    <div id={listId} role="listbox" aria-label="工作台资源">
      {matches.map((item, i) => <button type="button" key={identity(item)} id={`${listId}-${i}`}
        role="option" aria-selected={i === selected} className={styles.match} onClick={() => open(item)}>
        <Icon name={item.icon ?? "document"} size={19} />
        <span><strong>{item.title}</strong>{item.detail && <small>{item.detail}</small>}</span>
        <Icon name="next" size={14} />
      </button>)}
    </div>
    {!matches.length && (query || !shortcuts.length) &&
      <p className={styles.muted} role="status">{loading ? "正在搜索…" : query ? "没有找到匹配的资源" : "暂无可用资源"}</p>}
  </div>;
}
