import { useRef } from "react";
import type { CommandBinding, LivePickerProps, ReferenceContentProps } from "../../plugin-command";
import { stocks, StockSelector, stockLabel } from "..";
import styles from "./Stocks.module.css";

function StockList({ choices, syncChoices, close }: LivePickerProps) {
  const confirmButton = useRef<HTMLButtonElement>(null);
  const selected = choices.map(({ key }) => key);

  function clear() {
    syncChoices([]);
    confirmButton.current?.focus({ preventScroll: true });
  }

  function select(codes: string[]) {
    const next = codes.map((code) => ({ key: code, value: code, label: stockLabel(code) }));
    syncChoices(next, { suffix: " " });
  }

  return (
    <div className={`${styles.picker} ${styles.list}`}>
      <StockSelector selected={selected} onChange={select}/>
      <footer>
        <small role="status">已选 {selected.length} 只 / 共 {stocks.size} 只</small>
        <button type="button" disabled={!selected.length} onClick={clear}>清空</button>
        <button ref={confirmButton} type="button" className={styles.confirm} onClick={close}>确认</button>
      </footer>
    </div>
  );
}

function StockTrendIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" width="18" height="18" fill="none" stroke="currentColor"
      strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 12l4-5 3 2 5-6m-4 0h4v4"/>
    </svg>
  );
}

function StockReference({ label }: ReferenceContentProps) {
  return <><StockTrendIcon/>{label}</>;
}

export const stockList: CommandBinding = {
  MenuIcon: StockTrendIcon,
  referenceClassName: styles.stockReference,
  ReferenceContent: StockReference,
  Picker: StockList,
  pickerInteraction: "live",
  pickerPresentation: {
    mode: "popover", width: "var(--picker-anchor-width)",
    placement: ({ above, below }) => above < 360 && below > above ? "below" : "above",
  },
  validate: (code, text) => typeof code === "string" && stocks.has(code) && stockLabel(code) === text,
  formatText: (code) => `[stock:${code}]`,
};
