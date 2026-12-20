import { useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PickerProps } from "../../plugin-command";
import { groups, toggleCondition, type Indicator } from "./conditions";
import styles from "./Stocks.module.css";

export function StockScreenerIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 5h4m4 0h10M3 12h10m4 0h4M3 19h4m4 0h10"/>
      <circle cx="9" cy="5" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="9" cy="19" r="2"/>
    </svg>
  );
}

function alignOptions(button: HTMLElement, menu: HTMLElement) {
  const at = button.getBoundingClientRect();
  const view = window.visualViewport;
  const top = (view?.offsetTop ?? 0) + 8;
  const left = (view?.offsetLeft ?? 0) + 8;
  const right = left + (view?.width ?? window.innerWidth) - 16;
  const below = top + (view?.height ?? window.innerHeight) - 16 - at.bottom - 4;
  const above = at.top - top - 4;
  const up = below < menu.scrollHeight + 2 && above > below;
  menu.style.maxHeight = `${Math.max(0, up ? above : below)}px`;
  menu.style.minWidth = `${Math.min(at.width, right - left)}px`;
  menu.style.maxWidth = `${right - left}px`;
  menu.style.left = `${Math.max(left, Math.min(at.left, right - menu.offsetWidth))}px`;
  menu.style.top = `${up ? at.top - menu.offsetHeight - 4 : at.bottom + 4}px`;
}

function followOptions(button: HTMLElement, menu: HTMLElement, hide: () => void) {
  const area = button.closest("[data-conditions]")!;
  const update = () => alignOptions(button, menu);
  const controller = new AbortController();
  const { signal } = controller;
  update();
  area.addEventListener("scroll", hide, { signal });
  button.closest("dialog")?.addEventListener("scroll", hide, { signal });
  window.addEventListener("resize", update, { signal });
  window.visualViewport?.addEventListener("resize", update, { signal });
  window.visualViewport?.addEventListener("scroll", update, { signal });
  return () => controller.abort();
}

function ConditionMenu({ indicator, selected, choose, getPopupContainer }: {
  getPopupContainer: PickerProps["getPopupContainer"];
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
    return followOptions(trigger.current, options.current, () => setOpen(false));
  }, [open]);

  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  return (
    <div className={styles.indicator}
      onBlur={({ currentTarget, relatedTarget }) => {
        if (!currentTarget.contains(relatedTarget) && !options.current?.contains(relatedTarget)) { setOpen(false); }
      }}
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
      {open && createPortal(
        <div id={menuId} ref={options} role="group" aria-label={indicator.name} className={styles.options}>
          {indicator.options.map(({ text, label }) => (
            <button type="button" key={text} aria-pressed={selected.has(text)}
              onClick={() => { choose(text); close(); }}>{label}</button>
          ))}
        </div>,
        getPopupContainer(),
      )}
    </div>
  );
}

export function StockScreener({ confirm, cancel, getPopupContainer }: PickerProps) {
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
              <ConditionMenu key={indicator.name} indicator={indicator} selected={selected} getPopupContainer={getPopupContainer}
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
