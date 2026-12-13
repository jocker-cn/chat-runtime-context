import { useState } from "react";
import type { CommandBinding, PickerProps } from "../../contract";
import { stocks, StockSelector, stockChoices, stockLabel } from "../../../stocks";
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

export const stockList: CommandBinding = {
  Picker: StockList,
  pickerSize: "wide",
  validate: (code, text) => typeof code === "string" && stocks.has(code) && stockLabel(code) === text,
  formatText: (code) => `[stock:${code}]`,
};
