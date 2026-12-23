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

function decode(code: string): unknown {
  try { return JSON.parse(code); } catch { return; }
}

function validate(value: unknown, limit: number): ChartData | undefined {
  const data = value as Partial<ChartData> | undefined;
  const labels = data?.labels;
  // Stop before zod builds an error for each invalid cell of a large dataset.
  if (!Array.isArray(labels) || !labels.length || labels.length > limit ||
      !Array.isArray(data?.series) || !data.series.length || data.series.length > 6 ||
      !data.series.every((item) => Array.isArray(item?.data) && item.data.length === labels.length)) { return; }
  if (labels.length > INLINE_ROWS && (labels.some((name) => typeof name !== "string" || !name.trim() || name.trim().length > 80)
    || data.series.some((item) => item.data.some((n) => !Number.isFinite(n) || Math.abs(n) > 1e15)))) { return; }
  return schema.safeParse(value).data;
}

export function parseChart(code: string) {
  if (code.length <= 65536) { return validate(decode(code), INLINE_ROWS); }
}

/** Worker entry only. The host accepts only a bounded sample and transferable columns. */
export function parseDataset(code: string) {
  if (code.length <= MAX_CHART_TEXT) { return validate(decode(code), MAX_ROWS); }
}

export function inspectChart(code: string) {
  if (code.length > MAX_CHART_TEXT) { return; }
  if (code.length > 8192) { return "worker" as const; }
  const value = decode(code);
  const labels = (value as Partial<ChartData> | undefined)?.labels;
  if (Array.isArray(labels) && labels.length > INLINE_ROWS) { return "worker" as const; }
  return validate(value, INLINE_ROWS);
}

function tableSeries(data: string[][], name: string, i: number) {
  const values = data.map((row) => row[i + 1]!.trim());
  const percent = values.every((value) => value.endsWith("%"));
  return {
    name: percent && !name.includes("%") ? `${name} (%)` : name,
    data: values.map((value) => {
      const raw = percent ? value.slice(0, -1) : value;
      return /^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(raw) ? Number(raw.replaceAll(",", "")) : NaN;
    }),
  };
}

/** A GFM table can opt into the same detail page. Never guess at units or incomplete values. */
export function tableChart(rows: string[][]): ChartData | undefined {
  const [head, ...data] = rows;
  if (!head || head.length < 2 || head.length > 7 || data.length < 2 || data.length > INLINE_ROWS ||
      data.some((row) => row.length !== head.length)) { return; }
  const series = head.slice(1).map((name, i) => tableSeries(data, name, i));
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

export function readChartSample(value: unknown): ChartSample {
  const { count, indices, chart } = (value ?? {}) as Partial<ChartSample>;
  const data = validate(chart, INLINE_ROWS);
  if (!data || !count || !Number.isInteger(count) || count < data.labels.length || count > MAX_ROWS ||
      !Array.isArray(indices) || indices.length !== data.labels.length || indices[0] !== 0 ||
      indices.at(-1) !== count - 1 || indices.some((n, i) => !Number.isInteger(n) || (i > 0 && n <= indices[i - 1]!))) {
    throw new Error("Invalid chart preview.");
  }
  return { chart: data, count, indices };
}

// Check the envelope once without scanning all rows on the main thread.
export function readChartColumns(value: unknown, sample?: ChartSample): ChartColumns | undefined {
  if (!sample) { return; }
  const { offsets, labels, columns, images } = (value ?? {}) as Partial<ChartColumns>;
  if (!(offsets instanceof Uint32Array) || offsets.length !== sample.count + 1 || offsets[0] !== 0 ||
      !(labels instanceof Uint16Array) || labels.length !== offsets[sample.count] || labels.length > sample.count * 80 ||
      !Array.isArray(columns) || columns.length !== sample.chart.series.length ||
      !columns.every((col) => col instanceof Float64Array && col.length === sample.count) ||
      (images && (!(images.line instanceof Blob) || !(images.bar instanceof Blob)))) {
    throw new Error("Invalid chart details.");
  }
  return { offsets, labels, columns, images };
}

export function chartPoint(chart: ChartData, index: number, full?: ChartColumns) {
  if (!Number.isInteger(index) || index < 0 || index >= (full ? full.offsets.length - 1 : chart.labels.length)) {
    throw new Error("This data point is unavailable.");
  }
  let label = chart.labels[index]!;
  if (full) {
    const start = full.offsets[index]!, end = full.offsets[index + 1]!;
    if (end <= start || end > full.labels.length || end - start > 80) { throw new Error("Invalid data point label."); }
    label = String.fromCharCode(...full.labels.subarray(start, end));
  }
  const values = chart.series.map((item, j) => (full ? full.columns[j]! : item.data)[index]!);
  if (!values.every(Number.isFinite)) { throw new Error("Invalid data point value."); }
  return { label, values };
}

export function formatChartValue(value: number, unit: string) {
  return value + (/^[a-z]/i.test(unit) ? " " : "") + unit;
}

export function describePoint(chart: ChartData, index: number, full?: ChartColumns) {
  const point = chartPoint(chart, index, full);
  const values = chart.series.map(({ name }, j) => `${name} ${formatChartValue(point.values[j]!, chart.unit)}`);
  return `${chart.title} · ${point.label}（${values.join("，")}）`;
}

function bounds(chart: ChartData) {
  let min = 0, max = 0;
  for (const { data } of chart.series) {
    for (const value of data) {
      if (value < min) { min = value; }
      if (value > max) { max = value; }
    }
  }
  return { min, max };
}

/** The preview, worker images and interactive axes share the same data domain. */
export function chartScale(chart: ChartData) {
  const { min, max } = bounds(chart);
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
