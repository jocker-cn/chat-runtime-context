import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { chartPoint, chartScale, describePoint, type ChartColumns, type ChartData, type ChartSample } from "./chartData";
import styles from "./Chart.module.css";

const colors = ["var(--ui-chart-1)", "var(--ui-chart-2)", "var(--ui-chart-3)",
  "var(--ui-chart-4)", "var(--ui-chart-5)", "var(--ui-chart-6)"];
const tick = new Intl.NumberFormat("zh-CN", { notation: "compact", maximumSignificantDigits: 3 });

interface PlotProps {
  chart: ChartData;
  type: ChartData["type"];
  selected?: number;
  onSelect(index: number): void;
  compact?: boolean;
  sample?: ChartSample;
  full?: ChartColumns;
}

function useImages(images: ChartColumns["images"]) {
  const [urls, setUrls] = useState<Record<ChartData["type"], string>>();
  useEffect(() => {
    if (!images || typeof URL.createObjectURL !== "function") return;
    const line = URL.createObjectURL(images.line);
    const bar = URL.createObjectURL(images.bar);
    setUrls({ line, bar });
    return () => { URL.revokeObjectURL(line); URL.revokeObjectURL(bar); };
  }, [images]);
  return urls;
}

const Plot = memo(function Plot({ chart, type, selected, onSelect, compact, sample, full }: PlotProps) {
  const { labels, series, unit } = chart;
  const holder = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(440);
  const [hover, setHover] = useState<number>();
  const layer = useImages(full?.images)?.[type];
  useLayoutEffect(() => {
    const element = holder.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const resize = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width > 0) setWidth(Math.max(230, Math.floor(entry.contentRect.width)));
    });
    resize.observe(element);
    return () => resize.disconnect();
  }, []);

  const height = compact ? 164 : Math.max(224, Math.min(360, width * 0.53));
  const { low, high, grid } = useMemo(() => chartScale(chart), [chart]);
  const count = sample?.count ?? labels.length;
  const accessible = full ? count : labels.length;
  const original = (rank: number) => sample?.indices[rank] ?? rank;
  const left = 58, right = width - 13, top = 14, bottom = height - 31;
  const step = (right - left) / count;
  const x = (i: number) => left + (i + .5) * step;
  const y = (n: number) => top + (high - n) / (high - low) * (bottom - top);
  const column = Math.min(step * .72, 68) / series.length;
  const every = Math.max(1, Math.ceil(65 / step));
  const ticks = Array.from({ length: Math.ceil(count / every) }, (_, i) => i * every);
  const nearest = (i: number) => {
    if (!sample || full) return i;
    const at = sample.indices.findIndex((value) => value >= i);
    if (at < 0) return labels.length - 1;
    return at > 0 && i - sample.indices[at - 1]! < sample.indices[at]! - i ? at - 1 : at;
  };
  const index = hover ?? selected;
  const shown = index !== undefined && index >= 0 && index < accessible ? index : accessible - 1;
  const cursor = full ? shown : original(shown);
  const point = chartPoint(chart, shown, full);
  const pointAt = (mouseX: number) => {
    const rect = holder.current!.getBoundingClientRect();
    const location = (mouseX - rect.left) * width / Math.max(1, rect.width);
    return nearest(Math.max(0, Math.min(count - 1, Math.floor((location - left) / step))));
  };

  return <div className={styles.plot}>
    <div className={styles.legend}>
      <strong>{point.label}</strong>
      {series.map((item, j) => <span key={j}>
        <i style={{ background: colors[j] }}/>{item.name} <b>{point.values[j]}{unit}</b>
      </span>)}
    </div>
    <div ref={holder} className={styles.canvas} role="slider" tabIndex={0}
      aria-label={`${chart.title}，选择数据点`} aria-valuemin={1} aria-valuemax={accessible}
      aria-valuenow={shown + 1} aria-valuetext={describePoint(chart, shown, full)}
      onPointerMove={(event) => { if (event.pointerType !== "touch") setHover(pointAt(event.clientX)); }}
      onPointerLeave={() => setHover(undefined)}
      onClick={(event) => { setHover(undefined); onSelect(pointAt(event.clientX)); }}
      onKeyDown={(event) => {
        let next = shown;
        if (event.key === "ArrowLeft" || event.key === "ArrowDown") next--;
        else if (event.key === "ArrowRight" || event.key === "ArrowUp") next++;
        else if (event.key === "Home") next = 0;
        else if (event.key === "End") next = accessible - 1;
        else if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        event.stopPropagation();
        setHover(undefined);
        onSelect(Math.max(0, Math.min(accessible - 1, next)));
      }}>
      <svg width="100%" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
        {grid.map((value, n) => {
          return <g key={n}>
            <line x1={left} x2={right} y1={y(value)} y2={y(value)} stroke="var(--ui-border)" strokeDasharray={n ? "3 4" : undefined} />
            <text x={left - 9} y={y(value) + 4} textAnchor="end">{tick.format(value)}</text>
          </g>;
        })}
        {ticks.map((i) => {
          const row = nearest(i);
          const text = full ? chartPoint(chart, row, full).label : labels[row]!;
          return <text key={i} x={Math.min(width - 27, x(i))} y={height - 7} textAnchor="middle">
            {text.length > 7 ? text.slice(0, 6) + "…" : text}
          </text>;
        })}
        {layer ? <image href={layer} x={left} y={top} width={right - left} height={bottom - top} preserveAspectRatio="none"/>
          : series.map(({ data }, j) => <g key={j} fill={colors[j]}>
            {type === "line" ? <>
              <polyline fill="none" stroke={colors[j]} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round"
                points={data.map((value, i) => `${x(original(i))},${y(value)}`).join(" ")} />
              {step > 16 && data.map((value, i) => original(i) !== cursor &&
                <circle key={i} cx={x(original(i))} cy={y(value)} r={3} stroke="var(--ui-surface)" strokeWidth={1.5} />)}
            </> : data.map((value, i) => {
              const size = sample ? Math.max(1, column) : column;
              return <rect key={i} x={x(original(i)) + size * (j - series.length / 2)} y={Math.min(y(value), y(0))}
                width={size * .91} height={Math.abs(y(0) - y(value))} rx={Math.min(3, size / 6)}
                opacity={index === undefined || cursor === original(i) ? 1 : .55} />;
            })}
          </g>)}
        {index !== undefined && <line x1={x(cursor)} x2={x(cursor)} y1={top} y2={bottom}
          stroke="var(--ui-text-muted)" strokeDasharray="3 3"/>}
        {(type === "line" || sample && index !== undefined) && point.values.map((value, j) =>
          <circle key={j} cx={x(cursor)} cy={y(value)} r={4.5} fill={colors[j]} stroke="var(--ui-surface)" strokeWidth={1.5} />)}
      </svg>
    </div>
  </div>;
});

export function ChartPreview({ chart, onOpen, sample }: { chart: ChartData; sample?: ChartSample; onOpen(index?: number): void }) {
  const [selected, setSelected] = useState<number>();
  return <figure className={styles.preview}>
    <figcaption>
      <strong>{chart.title}</strong>
      {sample && <span className={styles.note}>采样预览 · 共 {sample.count.toLocaleString()} 项</span>}
      <button type="button" onClick={() => onOpen(selected === undefined ? undefined : sample?.indices[selected] ?? selected)} aria-label={`在工作台打开图表：${chart.title}`}>
        在工作台打开
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
          <path d="M2 10v4h4m4-12h4v4M2 14l4-4m4-4 4-4"/>
        </svg>
      </button>
    </figcaption>
    <Plot compact chart={chart} sample={sample} type={chart.type} selected={selected} onSelect={setSelected}/>
  </figure>;
}

const PAGE_SIZE = 40;

export function ChartDetail({ chart, selected, onSelect, onRead, sample, full }: {
  chart: ChartData;
  sample?: ChartSample;
  full?: ChartColumns;
  selected?: number;
  onSelect(index?: number): void;
  onRead?(): void;
}) {
  const [type, setType] = useState(chart.type);
  const rows = useRef<HTMLTableSectionElement>(null);
  const count = full ? full.offsets.length - 1 : chart.labels.length;
  const [page, setPage] = useState(0);
  const pages = full ? Math.ceil(count / PAGE_SIZE) : 1;
  const start = page * PAGE_SIZE;
  const data = useMemo(() => Array.from({ length: full ? Math.min(PAGE_SIZE, count - start) : count },
    (_, index) => chartPoint(chart, start + index, full)), [chart, full, count, start]);
  useLayoutEffect(() => {
    if (full && selected !== undefined) setPage(Math.floor(selected / PAGE_SIZE));
  }, [full, selected]);
  useLayoutEffect(() => {
    const scroller = rows.current?.closest("div");
    if (scroller) scroller.scrollTop = 0;
  }, [page]);
  useLayoutEffect(() => {
    const row = selected !== undefined && rows.current?.rows[selected - start];
    const panel = rows.current?.closest("div");
    if (row && panel && panel.clientHeight) {
      const header = rows.current?.previousElementSibling?.clientHeight ?? 0;
      if (row.offsetTop - header < panel.scrollTop) panel.scrollTop = row.offsetTop - header;
      else if (row.offsetTop + row.offsetHeight > panel.scrollTop + panel.clientHeight) {
        panel.scrollTop = row.offsetTop + row.offsetHeight - panel.clientHeight;
      }
    }
  }, [selected, start]);

  return <article className={styles.detail}>
    <header>
      <h2>{chart.title}</h2>
      <div role="group" aria-label="图表类型">
        <button type="button" aria-pressed={type === "line"} onClick={() => setType("line")}>折线</button>
        <button type="button" aria-pressed={type === "bar"} onClick={() => setType("bar")}>柱状</button>
      </div>
    </header>
    <Plot type={type} chart={chart} sample={sample} full={full} selected={selected} onSelect={onSelect} />
    {full && <p className={styles.note}>
      {full.images ? type === "line" ? "折线保留区间高低点" : "柱状图显示区间极值" : "当前显示采样图"}
      {" · 选点和明细均使用原始数据"}
    </p>}
    <div className={styles.subhead}>
      <strong>数据明细</strong>
      <span>{full && `${start + 1}–${start + data.length} / `}{count.toLocaleString()} 项</span>
      {selected === undefined
        ? <span className={styles.hint}>点选图表或明细行</span>
        : <button type="button" onClick={() => onSelect()}>取消选择</button>}
    </div>
    <div className={styles.rows}>
      <table aria-label={`${chart.title}数据明细`}>
        <thead><tr><th scope="col">类别</th>
          {chart.series.map(({ name }, i) => <th key={i} scope="col">{name}{chart.unit && `（${chart.unit}）`}</th>)}
        </tr></thead>
        <tbody ref={rows}>{data.map(({ label, values }, row) => {
          const i = start + row;
          return <tr key={i} data-selected={selected === i} onClick={() => onSelect(i === selected ? undefined : i)}>
            <th scope="row"><button type="button" aria-pressed={selected === i}>{label}</button></th>
            {values.map((value, j) => <td key={j}>{value}</td>)}
          </tr>;
        })}</tbody>
      </table>
    </div>
    {pages > 1 && <nav className={styles.pages} aria-label="数据明细分页">
      <button type="button" disabled={!page} onClick={() => setPage(page - 1)}>上一页</button>
      <label>第 <input key={page} aria-label="明细页码" type="number" min={1} max={pages} defaultValue={page + 1}
        onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
        onBlur={({ currentTarget }) => {
          const value = currentTarget.valueAsNumber;
          if (Number.isInteger(value) && value >= 1 && value <= pages) setPage(value - 1);
          else currentTarget.value = String(page + 1);
        }}/> / {pages} 页</label>
      <button type="button" disabled={page + 1 === pages} onClick={() => setPage(page + 1)}>下一页</button>
    </nav>}
    {onRead && <button type="button" className={styles.read} onClick={onRead}>在工作台阅读完整回复 ↗</button>}
  </article>;
}
