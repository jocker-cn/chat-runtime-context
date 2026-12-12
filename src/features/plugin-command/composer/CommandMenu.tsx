import { useId, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import { keyOf } from "../contract";
import type { CommandCatalog, RegisteredCommand } from "../catalog";
import type { Query } from "./document";
import styles from "./Composer.module.css";

export interface MenuApi {
  handleKey(key: string): boolean;
}

export function CommandMenu({ id, input, catalog, query, onChoose, onClose, ref }: {
  id: string;
  input: HTMLElement;
  catalog: CommandCatalog;
  query: Query;
  onChoose(entry: RegisteredCommand): void;
  onClose(): void;
  ref: Ref<MenuApi>;
}) {
  const optionId = useId();
  const search = useRef<HTMLInputElement>(null);
  const selected = useRef<HTMLButtonElement>(null);
  const manual = query.from === query.to;
  const [filter, setFilter] = useState(query.query);
  const entries = catalog.search({ trigger: query.trigger, query: filter });
  const [key, setKey] = useState(() => entries[0] && keyOf(entries[0]));
  // If the highlighted command disappears, Enter must not choose a different command in its row.
  const index = entries.findIndex((entry) => keyOf(entry) === key);
  useLayoutEffect(() => { search.current?.focus({ preventScroll: true }); }, []);
  useLayoutEffect(() => {
    const owner = search.current ?? input;
    selected.current?.scrollIntoView?.({ block: "nearest" });
    if (index >= 0) owner.setAttribute("aria-activedescendant", `${optionId}-${index}`);
    return () => owner.removeAttribute("aria-activedescendant");
  }, [input, optionId, index]);

  function handleKey(value: string) {
    if (value === "Escape") onClose();
    else if (value === "Enter") {
      if (index >= 0) onChoose(entries[index]!);
    } else if (value === "ArrowDown" || value === "ArrowUp") {
      const n = entries.length;
      if (!n) return true;
      const next = value === "ArrowDown" ? (index + 1) % n : index <= 0 ? n - 1 : index - 1;
      setKey(keyOf(entries[next]!));
    } else return false;
    return true;
  }

  useImperativeHandle(ref, () => ({ handleKey }));
  const title = query.trigger === "/" ? "内部功能" : "全部工具";
  return (
    <div className={styles.menu}>
      <header>
        {manual ? (
          <input type="search" ref={search} aria-label={`搜索${title}`} placeholder={`搜索${title}`}
            aria-controls={id} aria-autocomplete="list" value={filter}
            onChange={(event) => {
              const value = event.target.value;
              const first = catalog.search({ trigger: query.trigger, query: value })[0];
              setFilter(value);
              setKey(first && keyOf(first));
            }}
            onKeyDown={(event) => {
              if (!event.nativeEvent.isComposing && event.keyCode !== 229 && handleKey(event.key)) event.preventDefault();
            }}/>
        ) : <strong>{title}{filter && ` · ${filter}`}</strong>}
        <span>↑ ↓ 选择　↵ 确认　Esc 关闭</span>
      </header>
      <div role="listbox" aria-label={title} id={id} className={styles.options}>
        {entries.map((entry, i) => {
          const { command, pluginName } = entry;
          const outcome = command.select === "reference" ? "插入引用" : command.select === "picker" ? "选择…" : "立即执行";
          return (
            <button id={`${optionId}-${i}`} type="button" role="option" aria-selected={i === index}
              aria-label={`${command.name} ${pluginName} ${outcome}`}
              key={keyOf(entry)} ref={i === index ? selected : undefined}
              tabIndex={-1} onMouseDown={(event) => event.preventDefault()}
              onMouseMove={() => setKey(keyOf(entry))} onClick={() => onChoose(entry)}>
              <span className={styles.icon} aria-hidden="true">{command.icon || entry.pluginIcon || pluginName.slice(0, 1)}</span>
              <span className={styles.summary}>
                <strong>{command.name}</strong>
                <small>{pluginName}{command.description && ` · ${command.description}`}</small>
              </span>
              <span className={styles.outcome}>{outcome}</span>
            </button>
          );
        })}
      </div>
      {!entries.length && <p role="status">没有匹配的{title}，按 Esc 继续输入。</p>}
    </div>
  );
}
