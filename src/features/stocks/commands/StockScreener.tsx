import { useId, useLayoutEffect, useRef, useState } from "react";
import type { PickerProps } from "../../plugin-command";
import { groups, toggleCondition, type Indicator } from "./conditions";
import styles from "./Stocks.module.css";

function ConditionMenu({ indicator, selected, choose }: {
  indicator: Indicator;
  selected: Set<string>;
  choose(text: string): void;
}) {
  const menuId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const options = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const active = indicator.options.filter(({ text }) => selected.has(text));

  useLayoutEffect(() => {
    if (!open || !options.current || !trigger.current) { return; }
    const menu = options.current;
    const at = trigger.current.getBoundingClientRect();
    const viewport = menu.closest("[data-conditions]")!.getBoundingClientRect();
    const below = viewport.bottom - at.bottom;
    const above = at.top - viewport.top;
    const up = below < menu.offsetHeight + 8 && above > below;
    menu.dataset.up = String(up);
    menu.style.maxHeight = `${Math.max(72, Math.max(above, below) - 8)}px`;
    if (menu.getBoundingClientRect().right > viewport.right) { menu.style.right = "0"; }
  }, [open]);

  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  return (
    <div className={styles.indicator}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) { setOpen(false); } }}
      onKeyDown={(event) => {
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
      }}>
      <button type="button" ref={trigger} aria-expanded={open} aria-controls={open ? menuId : undefined}
        title={active.length ? active.map((item) => item.text).join("，") : indicator.name}
        data-active={!!active.length} onClick={() => setOpen(!open)}>
        <span>{indicator.name}</span>
      </button>
      {open && (
        <div id={menuId} ref={options} role="group" aria-label={indicator.name} className={styles.options}>
          {indicator.options.map(({ text, label }) => (
            <button type="button" key={text} aria-pressed={selected.has(text)}
              onClick={() => { choose(text); close(); }}>{label}</button>
          ))}
        </div>
      )}
    </div>
  );
}

export function StockScreener({ confirm, cancel }: PickerProps) {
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

  return (
    <div className={styles.picker}>
      <div className={styles.preview}>
        <textarea ref={field} rows={3} aria-label="选股问句预览" placeholder="选择下方条件，或直接输入选股问句"
          value={preview} onChange={(event) => setPreview(event.target.value)}/>
        <div>
          <small role="status">已选 {selected.size} 项</small>
          <button type="button" disabled={!preview} onClick={() => setPreview("")}>清空</button>
        </div>
      </div>
      <strong>条件选股</strong>
      <div className={styles.groups} data-conditions="">
        {groups.map((group) => (
          <section key={group.name} aria-label={group.name}>
            <h4>{group.name}</h4>
            {group.indicators.map((indicator) => (
              <ConditionMenu key={indicator.name} indicator={indicator} selected={selected}
                choose={(text) => choose(indicator, text)}/>
            ))}
          </section>
        ))}
      </div>
      <footer>
        <small>确认后追加到输入框</small>
        <button type="button" onClick={cancel}>取消</button>
        <button type="button" className={styles.confirm} disabled={!preview.trim()}
          onClick={() => confirm({ kind: "text", text: preview.trim() })}>确认</button>
      </footer>
    </div>
  );
}
