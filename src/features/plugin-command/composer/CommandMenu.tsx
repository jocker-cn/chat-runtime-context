import { useId, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import { keyOf } from "../contract";
import type { CommandCatalog, RegisteredCommand } from "../catalog";
import type { Query } from "./document";
import styles from "./Composer.module.css";

export interface MenuApi {
  handleKey(key: string): boolean;
}

interface MenuProps {
  id: string;
  input: HTMLElement;
  catalog: CommandCatalog;
  query: Query;
  onChoose(entry: RegisteredCommand): void;
  onClose(): void;
  ref: Ref<MenuApi>;
}

function useHighlight(input: HTMLElement, index: number) {
  const optionId = useId();
  const search = useRef<HTMLInputElement>(null);
  const selected = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => { search.current?.focus({ preventScroll: true }); }, []);
  useLayoutEffect(() => {
    const owner = search.current ?? input;
    selected.current?.scrollIntoView?.({ block: "nearest" });
    if (index >= 0) { owner.setAttribute("aria-activedescendant", `${optionId}-${index}`); }
    return () => owner.removeAttribute("aria-activedescendant");
  }, [input, optionId, index]);

  return { optionId, search, selected };
}

function useFilter({ catalog, query }: MenuProps) {
  const [filter, setFilter] = useState(query.query);
  const entries = catalog.search({ trigger: query.trigger, query: filter });
  const [key, setKey] = useState(() => entries[0] && keyOf(entries[0]));
  // Enter must not choose a replacement if the highlighted entry disappears.
  const index = entries.findIndex((entry) => keyOf(entry) === key);
  function change(value: string) {
    const first = catalog.search({ trigger: query.trigger, query: value })[0];
    setFilter(value);
    setKey(first && keyOf(first));
  }
  return { filter, entries, index, setKey, change };
}

function menuKey(value: string, { onClose, onChoose }: MenuProps, { entries, index, setKey }: ReturnType<typeof useFilter>) {
  if (value === "Escape") { onClose(); }
  else if (value === "Enter") {
    if (index >= 0) { onChoose(entries[index]!); }
  } else if (value === "ArrowDown" || value === "ArrowUp") {
    const n = entries.length;
    if (!n) { return true; }
    const next = value === "ArrowDown" ? (index + 1) % n : index <= 0 ? n - 1 : index - 1;
    setKey(keyOf(entries[next]!));
  } else { return false; }
  return true;
}

function useMenu(props: MenuProps) {
  const filter = useFilter(props);
  const highlight = useHighlight(props.input, filter.index);
  const handleKey = (value: string) => menuKey(value, props, filter);
  useImperativeHandle(props.ref, () => ({ handleKey }));
  const title = props.query.trigger === "/" ? "内部功能" : "全部工具";
  const manual = props.query.from === props.query.to;
  return { ...filter, ...highlight, title, handleKey, manual };
}

type Menu = ReturnType<typeof useMenu>;

function MenuHeader({ menu, id }: { menu: Menu; id: string }) {
  const { title, manual, search, filter, change, handleKey } = menu;
  return <header>
    {manual ? (
      <input type="search" ref={search} aria-label={`搜索${title}`} placeholder={`搜索${title}`}
        aria-controls={id} aria-autocomplete="list" value={filter}
        onChange={(event) => change(event.target.value)}
        onKeyDown={(event) => {
          if (!event.nativeEvent.isComposing && event.keyCode !== 229 && handleKey(event.key)) { event.preventDefault(); }
        }}/>
    ) : <strong>{title}{filter && ` · ${filter}`}</strong>}
    <span>↑ ↓ 选择　↵ 确认　Esc 关闭</span>
  </header>;
}

function OptionLabel({ command, pluginName, pluginIcon }: RegisteredCommand) {
  return <>
    <span className={styles.icon} aria-hidden="true">{command.icon || pluginIcon || pluginName.slice(0, 1)}</span>
    <span className={styles.summary}>
      <strong>{command.name}</strong>
      <small>{pluginName}{command.description && ` · ${command.description}`}</small>
    </span>
  </>;
}

function Option({ menu, i, onChoose }: Pick<MenuProps, "onChoose"> & { menu: Menu; i: number }) {
  const { optionId, entries, index, selected, setKey } = menu;
  const entry = entries[i]!;
  const { command, pluginName } = entry;
  const outcome = command.select === "reference" ? "插入引用" : command.select === "picker" ? "选择…" : "立即执行";
  return <button id={`${optionId}-${i}`} type="button" role="option" aria-selected={i === index}
    aria-label={`${command.name} ${pluginName} ${outcome}`} ref={i === index ? selected : undefined}
    tabIndex={-1} onMouseDown={(event) => event.preventDefault()}
    onMouseMove={() => setKey(keyOf(entry))} onClick={() => onChoose(entry)}>
    <OptionLabel {...entry}/>
    <span className={styles.outcome}>{outcome}</span>
  </button>;
}

export function CommandMenu(props: MenuProps) {
  const menu = useMenu(props);
  const { title, entries } = menu;
  return <div className={styles.menu}>
    <MenuHeader menu={menu} id={props.id}/>
    <div role="listbox" aria-label={title} id={props.id} className={styles.options}>
      {entries.map((entry, i) => <Option key={keyOf(entry)} menu={menu} i={i} onChoose={props.onChoose}/>)}
    </div>
    {!entries.length && <p role="status">没有匹配的{title}，按 Esc 继续输入。</p>}
  </div>;
}
