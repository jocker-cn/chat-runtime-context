import { useState } from "react";
import styles from "./StockSelector.module.css";

// Sample A shares only. Codes are identifiers, so leading zeroes are significant.
export const stocks: ReadonlyMap<string, string> = new Map<string, string>([
  ["600519", "贵州茅台"], ["000001", "平安银行"], ["300750", "宁德时代"], ["002594", "比亚迪"],
  ["600036", "招商银行"], ["601318", "中国平安"], ["000858", "五粮液"], ["000333", "美的集团"],
  ["600276", "恒瑞医药"], ["000651", "格力电器"], ["300059", "东方财富"], ["601166", "兴业银行"],
  ["601888", "中国中免"], ["603259", "药明康德"], ["600900", "长江电力"], ["002475", "立讯精密"],
  ["600887", "伊利股份"], ["000725", "京东方A"], ["600030", "中信证券"], ["300015", "爱尔眼科"],
  ["601398", "工商银行"], ["000568", "泸州老窖"], ["600031", "三一重工"], ["600309", "万华化学"],
  ["603288", "海天味业"], ["002714", "牧原股份"], ["600809", "山西汾酒"], ["300122", "智飞生物"],
  ["601919", "中远海控"], ["002142", "宁波银行"], ["600436", "片仔癀"], ["601328", "交通银行"],
  ["601899", "紫金矿业"], ["002304", "洋河股份"], ["002352", "顺丰控股"], ["002812", "恩捷股份"],
  ["002230", "科大讯飞"], ["300014", "亿纬锂能"], ["300274", "阳光电源"], ["600000", "浦发银行"],
  ["600438", "通威股份"], ["300124", "汇川技术"], ["000661", "长春高新"], ["000100", "TCL科技"],
  ["601816", "京沪高铁"], ["000063", "中兴通讯"], ["002241", "歌尔股份"], ["300347", "泰格医药"],
  ["603986", "兆易创新"], ["002271", "东方雨虹"], ["002460", "赣锋锂业"], ["600585", "海螺水泥"],
  ["600690", "海尔智家"], ["601601", "中国太保"], ["601668", "中国建筑"], ["002027", "分众传媒"],
  ["688981", "中芯国际"], ["688256", "寒武纪"], ["688041", "海光信息"], ["688012", "中微公司"],
]);

export function stockLabel(code: string) {
  return `[${stocks.get(code)}....${code}]`;
}

function board(code: string) {
  if (code.startsWith("688")) { return "科创板"; }
  if (code.startsWith("3")) { return "创业板"; }
  return code.startsWith("6") ? "沪市主板" : "深市主板";
}

export function stockChoices(codes: readonly string[]) {
  if (!codes.length || new Set(codes).size !== codes.length || codes.some((code) => !stocks.has(code))) {
    throw new Error("Select a valid stock.");
  }
  return codes.map((code) => ({ value: code, label: stockLabel(code) }));
}

interface SelectorProps {
  selected: readonly string[];
  onChange(codes: string[]): void;
}

function useStockFilter() {
  const [query, setQuery] = useState("");
  const [market, setMarket] = useState("全部");
  const search = query.trim().toLowerCase();
  const visible = Array.from(stocks).filter(([code, name]) =>
    (market === "全部" || market === board(code)) && (code.includes(search) || name.toLowerCase().includes(search)));
  return { visible, query, market, setQuery, setMarket };
}

function StockFilter({ query, market, setQuery, setMarket }: ReturnType<typeof useStockFilter>) {
  return <div className={styles.tools}>
    <input type="search" aria-label="搜索股票" placeholder="搜索股票名称或代码"
      value={query} onChange={(event) => setQuery(event.target.value)}/>
    <div className={styles.markets} role="group" aria-label="市场">
      {["全部", "沪市主板", "深市主板", "创业板", "科创板"].map((item) =>
        <button key={item} type="button" aria-pressed={item === market} onClick={() => setMarket(item)}>{item}</button>)}
    </div>
  </div>;
}

interface Toggle {
  selected: readonly string[];
  toggle(code: string): void;
}

function StockRows({ visible, selected, toggle }: Toggle & { visible: [string, string][] }) {
  return <div className={styles.rows} role="group" aria-label="A 股列表">
    {visible.map(([code, name]) => (
      <label key={code}>
        <input type="checkbox" checked={selected.includes(code)} onChange={() => toggle(code)}/>
        <span>{name}</span><small>{code}</small>
      </label>
    ))}
    {!visible.length && <p role="status">没有找到匹配的股票</p>}
  </div>;
}

function Selection({ selected, toggle }: Toggle) {
  return <div className={styles.selection} role="group" aria-label="已选股票">
    {selected.map((code) => (
      <button type="button" key={code} aria-label={`取消选择${stocks.get(code)}`} onClick={() => toggle(code)}>
        {stocks.get(code)} <span aria-hidden="true">×</span>
      </button>
    ))}
  </div>;
}

export function StockSelector({ selected, onChange }: SelectorProps) {
  const filter = useStockFilter();
  function toggle(code: string) {
    onChange(selected.includes(code) ? selected.filter((item) => item !== code) : [...selected, code]);
  }
  return <div className={styles.selector}>
    <StockFilter {...filter}/>
    <StockRows visible={filter.visible} selected={selected} toggle={toggle}/>
    {!!selected.length && <Selection selected={selected} toggle={toggle}/>}
  </div>;
}
