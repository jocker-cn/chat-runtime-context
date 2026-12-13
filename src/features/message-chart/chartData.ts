import { z } from "zod";

// Data only: no chart-library option objects, callbacks, HTML or external URLs.
const label = z.string().trim().min(1).max(80);
export const INLINE_ROWS = 120;
export const MAX_CHART_TEXT = 8 * 1024 * 1024;
const MAX_ROWS = 100_000;

const schema = z.strictObject({
  title: z.string().trim().min(1).max(120),
  type: z.enum(["line", "bar"]).default("line"),
  unit: z.string().trim().max(16).default(""),
  labels: z.array(label).min(1).max(MAX_ROWS),
  series: z.array(z.strictObject({
    name: label, data: z.array(z.number().finite().min(-1e15).max(1e15)).min(1).max(MAX_ROWS),
  })).min(1).max(6),
}).refine(({ labels, series }) => series.every((item) => item.data.length === labels.length));

export type ChartData = z.output<typeof schema>;

function parse(code: string, limit: number, deferLarge = false) {
  try {
    const value = JSON.parse(code);
    if (deferLarge && Array.isArray(value?.labels) && value.labels.length > INLINE_ROWS) return "worker" as const;
    // Reject oversized dimensions before producing per-cell validation errors.
    if (!Array.isArray(value?.labels) || !value.labels.length || value.labels.length > limit ||
        !Array.isArray(value.series) || !value.series.length || value.series.length > 6 ||
        !value.series.every((item: { data?: unknown }) => Array.isArray(item?.data) && item.data.length === value.labels.length)) return;
    return schema.safeParse(value).data;
  } catch {
    return;
  }
}

export function parseChart(code: string) {
  if (code.length > 65536) return;
  const data = parse(code, INLINE_ROWS);
  return data === "worker" ? undefined : data;
}

/** Worker entry only. The host accepts only a bounded sample and transferable columns. */
export function parseDataset(code: string) {
  if (code.length > MAX_CHART_TEXT) return;
  const data = parse(code, MAX_ROWS);
  return data === "worker" ? undefined : data;
}

export function inspectChart(code: string) {
  if (code.length > MAX_CHART_TEXT) return;
  if (code.length > 8192) return "worker" as const;
  return parse(code, INLINE_ROWS, true);
}

/** A GFM table can opt into the same detail page. Never guess at units or incomplete values. */
export function tableChart(rows: string[][]): ChartData | undefined {
  const [head, ...data] = rows;
  if (!head || head.length < 2 || head.length > 7 || data.length < 2 || data.length > INLINE_ROWS ||
      data.some((row) => row.length !== head.length)) return;
  const series = head.slice(1).map((name, i) => {
    const values = data.map((row) => row[i + 1]!.trim());
    const percent = values.every((value) => value.endsWith("%"));
    return {
      name: percent && !name.includes("%") ? `${name} (%)` : name,
      data: values.map((value) => {
        const raw = percent ? value.slice(0, -1) : value;
        return /^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(raw) ? Number(raw.replaceAll(",", "")) : NaN;
      }),
    };
  });
  return schema.safeParse({
    title: head.slice(1).join(" / "), type: "bar", labels: data.map((row) => row[0]), series,
  }).data;
}

export interface ChartSample {
  chart: ChartData;
  /** Positions in the original dataset, never the rank within the sample. */
  indices: number[];
  count: number;
}

export interface ChartColumns {
  offsets: Uint32Array;
  labels: Uint16Array;
  columns: Float64Array[];
  images?: Record<ChartData["type"], Blob>;
}

export function chartPoint(chart: ChartData, index: number, full?: ChartColumns) {
  if (!Number.isInteger(index) || index < 0 || index >= (full ? full.offsets.length - 1 : chart.labels.length)) {
    throw new Error("该数据点不可用。");
  }
  const label = full ? String.fromCharCode(...full.labels.subarray(full.offsets[index], full.offsets[index + 1]))
    : chart.labels[index]!;
  return { label, values: chart.series.map((item, j) => (full ? full.columns[j]! : item.data)[index]!) };
}

export function describePoint(chart: ChartData, index: number, full?: ChartColumns) {
  const point = chartPoint(chart, index, full);
  const values = chart.series.map(({ name }, j) => `${name} ${point.values[j]}${chart.unit}`);
  return `${chart.title} · ${point.label}（${values.join("，")}）`;
}

/** The preview, worker images and interactive axes share the same data domain. */
export function chartScale(chart: ChartData) {
  let min = 0, max = 0;
  for (const { data } of chart.series) {
    for (const value of data) {
      if (value < min) min = value;
      if (value > max) max = value;
    }
  }
  const span = Math.max(1e-15, max - min || 1);
  const base = 10 ** Math.floor(Math.log10(span / 4));
  const interval = [1, 2, 2.5, 5, 10].map((factor) => factor * base)
    .find((number) => number >= span / 4) ?? base * 10;
  const low = Math.floor(min / interval) * interval;
  const high = Math.ceil((max || (min < 0 ? 0 : 1)) / interval) * interval;
  const grid = Array.from({ length: 1 + Math.round((high - low) / interval) }, (_, i) =>
    (Math.round(low / interval) + i) * interval);
  return { low, high, grid };
}
