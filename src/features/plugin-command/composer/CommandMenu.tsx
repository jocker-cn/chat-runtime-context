import { PureComponent, Suspense, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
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
  matches: RegisteredCommand[];
  showToolSearch: boolean;
  onChoose(entry: RegisteredCommand): void;
  onClose(): void;
  ref: Ref<MenuApi>;
}

// Isolate a failed or lazy plugin icon so the rest of the menu stays interactive.
class CommandIcon extends PureComponent<{ entry: RegisteredCommand }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }

  render() {
    const { command, pluginName, pluginIcon, binding: { MenuIcon } } = this.props.entry;
    const fallback = <span className={styles.icon} aria-hidden="true">{command.icon || pluginIcon || pluginName.slice(0, 1)}</span>;
    if (!MenuIcon || this.state.failed) { return fallback; }
    return (
      <Suspense fallback={fallback}>
        <span className={styles.icon} data-menu-icon="" aria-hidden="true"><MenuIcon/></span>
      </Suspense>
    );
  }
}

export function CommandMenu({ id, input, catalog, query, matches, showToolSearch, onChoose, onClose, ref }: MenuProps) {
  const optionId = useId();
  const search = useRef<HTMLInputElement>(null);
  const selected = useRef<HTMLButtonElement>(null);
  const manual = query.from === query.to;
  const title = query.trigger === "/" ? "Internal tools" : "All tools";
  const [filter, setFilter] = useState(query.query);
  const entries = manual && filter ? catalog.search({ trigger: query.trigger, query: filter }) : matches;
  const [key, setKey] = useState(() => entries[0] && keyOf(entries[0]));
  // Enter must not choose a replacement if the highlighted entry disappears.
  const index = entries.findIndex((entry) => keyOf(entry) === key);

  useLayoutEffect(() => { search.current?.focus({ preventScroll: true }); }, [showToolSearch, manual]);
  useLayoutEffect(() => {
    const owner = search.current ?? input;
    selected.current?.scrollIntoView?.({ block: "nearest" });
    if (index >= 0) { owner.setAttribute("aria-activedescendant", `${optionId}-${index}`); }
    return () => owner.removeAttribute("aria-activedescendant");
  }, [input, optionId, index, manual, showToolSearch]);

  function changeFilter(value: string) {
    const first = catalog.search({ trigger: query.trigger, query: value })[0];
    if (!first) { onClose(); return; }
    setFilter(value);
    setKey(keyOf(first));
  }

  function chooseFromClick(option: HTMLElement, entry: RegisteredCommand) {
    const selection = option.ownerDocument.getSelection();
    if (selection?.rangeCount && !selection.isCollapsed && selection.getRangeAt(0).intersectsNode(option)) { return; }
    onChoose(entry);
  }

  function handleKey(value: string) {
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

  useImperativeHandle(ref, () => ({ handleKey }));

  return (
    <div className={styles.menu} onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onMouseDown={(event) => {
        event.stopPropagation();
        const selection = event.currentTarget.ownerDocument.getSelection();
        if (event.button === 0 && !event.shiftKey && selection?.anchorNode && event.currentTarget.contains(selection.anchorNode)) {
          selection.removeAllRanges();
        }
      }}>
      {!manual && <header><strong>{title}{filter && ` · ${filter}`}</strong></header>}
      {manual && showToolSearch && (
        <header>
          <input type="search" ref={search} aria-label="Search tools" placeholder={title}
            aria-controls={id} aria-autocomplete="list" value={filter}
            onChange={(event) => changeFilter(event.target.value)}
            onKeyDown={(event) => {
              if (!event.nativeEvent.isComposing && event.keyCode !== 229 && handleKey(event.key)) {
                event.preventDefault();
              }
            }}/>
        </header>
      )}
      <div role="listbox" aria-label={title} id={id} className={styles.options}>
        {entries.map((entry, i) => {
          const { command, pluginName } = entry;
          return <button key={keyOf(entry)} id={`${optionId}-${i}`} type="button" role="option" aria-selected={i === index}
            aria-label={`${command.name} ${pluginName}`} aria-description={command.description} ref={i === index ? selected : undefined}
            tabIndex={-1}
            onMouseMove={(event) => { if (!event.buttons) { setKey(keyOf(entry)); } }}
            onClick={(event) => chooseFromClick(event.currentTarget, entry)}>
            <CommandIcon entry={entry}/>
            <span className={styles.summary}>
              <strong>{command.name}</strong>
              <small>{pluginName}{command.description && ` · ${command.description}`}</small>
            </span>
          </button>;
        })}
      </div>
    </div>
  );
}
