import { type KeyboardEvent, useId, useLayoutEffect, useRef, useState } from "react";
import type { PickerProps } from "../../plugin-command";
import { groups, toggleCondition, type Indicator } from "./conditions";
import styles from "./Stocks.module.css";

interface ConditionProps {
  indicator: Indicator;
  selected: Set<string>;
  choose(text: string): void;
}

function positionOptions(menu: HTMLDivElement, trigger: HTMLButtonElement) {
  const at = trigger.getBoundingClientRect();
  const viewport = menu.closest("[data-conditions]")!.getBoundingClientRect();
  const below = viewport.bottom - at.bottom;
  const above = at.top - viewport.top;
  const up = below < menu.offsetHeight + 8 && above > below;
  menu.dataset.up = String(up);
  menu.style.maxHeight = `${Math.max(72, Math.max(above, below) - 8)}px`;
  if (menu.getBoundingClientRect().right > viewport.right) { menu.style.right = "0"; }
}

function useConditionMenu() {
  const menuId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const options = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    if (open && options.current && trigger.current) { positionOptions(options.current, trigger.current); }
  }, [open]);
  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }
  return { menuId, trigger, options, open, setOpen, close };
}

type Menu = ReturnType<typeof useConditionMenu>;

function menuKey(event: KeyboardEvent, { open, close, options }: Menu) {
  if (!open) { return; }
  if (event.key === "Escape") {
    event.stopPropagation();
    event.preventDefault();
    close();
  } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    const items = Array.from(options.current!.querySelectorAll("button"));
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "ArrowDown" ? index + 1 : (index < 0 ? items.length : index) - 1;
    items[(next + items.length) % items.length]?.focus();
  }
}

function Options({ menu, indicator, selected, choose }: ConditionProps & { menu: Menu }) {
  return <div id={menu.menuId} ref={menu.options} role="group" aria-label={indicator.name} className={styles.options}>
    {indicator.options.map(({ text, label }) => (
      <button type="button" key={text} aria-pressed={selected.has(text)}
        onClick={() => { choose(text); menu.close(); }}>{label}</button>
    ))}
  </div>;
}

function ConditionMenu(props: ConditionProps) {
  const menu = useConditionMenu();
  const { open, setOpen, menuId, trigger } = menu;
  const active = props.indicator.options.filter(({ text }) => props.selected.has(text));
  return <div className={styles.indicator} onKeyDown={(event) => menuKey(event, menu)}
    onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) { setOpen(false); } }}>
    <button type="button" ref={trigger} aria-expanded={open} aria-controls={open ? menuId : undefined}
      title={active.length ? active.map((item) => item.text).join("，") : props.indicator.name}
      data-active={!!active.length} onClick={() => setOpen(!open)}>
      <span>{props.indicator.name}</span>
    </button>
    {open && <Options menu={menu} {...props}/>}
  </div>;
}

function useConditions() {
  const [preview, setPreview] = useState("");
  const selected = new Set(preview.split(/[，,；;\n]/).map((part) => part.trim()).filter(Boolean));
  const field = useRef<HTMLTextAreaElement>(null);

  function choose(indicator: Indicator, text: string) {
    setPreview((current) => toggleCondition(current, indicator, text));
    requestAnimationFrame(() => {
      const input = field.current;
      if (input) { input.scrollTop = input.scrollHeight; }
    });
  }
  return { preview, setPreview, field, selected, choose };
}

type Conditions = ReturnType<typeof useConditions>;

function Preview({ field, preview, setPreview, selected }: Conditions) {
  return <div className={styles.preview}>
    <textarea ref={field} rows={3} aria-label="选股问句预览" placeholder="选择下方条件，或直接输入选股问句"
      value={preview} onChange={(event) => setPreview(event.target.value)}/>
    <div>
      <small role="status">已选 {selected.size} 项</small>
      <button type="button" disabled={!preview} onClick={() => setPreview("")}>清空</button>
    </div>
  </div>;
}

function ConditionGroups({ selected, choose }: Conditions) {
  return <div className={styles.groups} data-conditions="">
    {groups.map((group) => (
      <section key={group.name} aria-label={group.name}>
        <h4>{group.name}</h4>
        {group.indicators.map((indicator) => (
          <ConditionMenu key={indicator.name} indicator={indicator} selected={selected}
            choose={(text) => choose(indicator, text)}/>
        ))}
      </section>
    ))}
  </div>;
}

export function StockScreener({ confirm, cancel }: PickerProps) {
  const conditions = useConditions();
  const text = conditions.preview.trim();
  return <div className={styles.picker}>
    <Preview {...conditions}/>
    <strong>条件选股</strong>
    <ConditionGroups {...conditions}/>
    <footer>
      <small>确认后追加到输入框</small>
      <button type="button" onClick={cancel}>取消</button>
      <button type="button" className={styles.confirm} disabled={!text} onClick={() => confirm({ kind: "text", text })}>确认</button>
    </footer>
  </div>;
}
