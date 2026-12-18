import { useState } from "react";
import type { CommandBinding, PickerProps, ReferenceContentProps } from "../../plugin-command";
import { stocks, StockSelector, stockChoices, stockLabel } from "..";
import styles from "./Stocks.module.css";

function StockList({ initial, confirm, cancel }: PickerProps) {
  const [selected, setSelected] = useState<string[]>(() =>
    typeof initial === "string" && stocks.has(initial) ? [initial] : []);

  return (
    <div className={`${styles.picker} ${styles.list}`}>
      <StockSelector selected={selected} onChange={setSelected}/>
      <footer>
        <small role="status">已选 {selected.length} 只 / 共 {stocks.size} 只</small>
        <button type="button" disabled={!selected.length} onClick={() => setSelected([])}>清空</button>
        <button type="button" onClick={cancel}>取消</button>
        <button type="button" className={styles.confirm} disabled={!selected.length}
          onClick={() => confirm(stockChoices(selected))}>确认</button>
      </footer>
    </div>
  );
}

function StockReference({ label }: ReferenceContentProps) {
  return (
    <>
      <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"
        strokeLinecap="round" strokeLinejoin="round">
        <path d="M2 12l4-5 3 2 5-6m-4 0h4v4"/>
      </svg>
      {label}
    </>
  );
}

export const stockList: CommandBinding = {
  referenceClassName: styles.stockReference,
  ReferenceContent: StockReference,
  Picker: StockList,
  pickerPresentation: {
    mode: "popover", width: "var(--picker-anchor-width)",
    placement: ({ above, below }) => above < 360 && below > above ? "below" : "above",
  },
  validate: (code, text) => typeof code === "string" && stocks.has(code) && stockLabel(code) === text,
  formatText: (code) => `[stock:${code}]`,
};
