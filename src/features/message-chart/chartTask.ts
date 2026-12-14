import {
  chartScale, INLINE_ROWS, parseDataset, type ChartColumns, type ChartData, type ChartSample,
} from "./chartData";

export interface ChartTask {
  code: string;
  detail?: boolean;
  colors?: string[];
}

// Choose complete rows so all series stay aligned. Keep both ends and every series’
// extrema in each bucket, including narrow spikes an evenly spaced sample would miss.
export function sampleChart(data: ChartData): ChartSample {
  const count = data.labels.length;
  if (count <= INLINE_ROWS) { return { chart: data, count, indices: data.labels.map((_, i) => i) }; }
  const indices = sampleIndices(data, count);
  return {
    count, indices,
    chart: {
      ...data, labels: indices.map((i) => data.labels[i]!),
      series: data.series.map(({ name, data: values }) => ({ name, data: indices.map((i) => values[i]!) })),
    },
  };
}

function sampleIndices(data: ChartData, count: number) {
  const positions = new Set([0, count - 1]);
  const buckets = Math.floor((INLINE_ROWS - 2) / (2 * data.series.length));
  for (let b = 0; b < buckets; b++) {
    const from = 1 + Math.floor(b * (count - 2) / buckets);
    const end = 1 + Math.floor((b + 1) * (count - 2) / buckets);
    for (const { data: values } of data.series) {
      const [low, high] = extrema(values, from, end);
      positions.add(low);
      positions.add(high);
    }
  }
  return [...positions].sort((a, b) => a - b);
}

function extrema(values: number[], from: number, end: number) {
  let low = from, high = from;
  for (let i = from + 1; i < end; i++) {
    if (values[i]! < values[low]!) { low = i; }
    if (values[i]! > values[high]!) { high = i; }
  }
  return [low, high] as const;
}

// Encode labels once. Browsing a page or selecting a point decodes only the requested labels.
function pack(chart: ChartData): ChartColumns {
  const offsets = new Uint32Array(chart.labels.length + 1);
  for (let i = 0; i < chart.labels.length; i++) offsets[i + 1] = offsets[i]! + chart.labels[i]!.length;
  const labels = new Uint16Array(offsets[chart.labels.length]!);
  chart.labels.forEach((label, row) => {
    for (let i = 0; i < label.length; i++) labels[offsets[row]! + i] = label.charCodeAt(i);
  });
  return { offsets, labels, columns: chart.series.map(({ data }) => Float64Array.from(data)) };
}

const width = 1800, height = 720;

function rasterScale(chart: ChartData, type: ChartData["type"], { high, low }: ReturnType<typeof chartScale>) {
  const total = chart.labels.length;
  const buckets = Math.min(total, type === "line" ? width : Math.floor(width / (chart.series.length * 3)));
  const column = width / buckets / chart.series.length;
  const y = (value: number) => (high - value) / (high - low) * height;
  const x = (i: number) => (i + .5) * width / total;
  return { type, total, x, y, column, buckets };
}

type Scale = ReturnType<typeof rasterScale>;
type Context = OffscreenCanvasRenderingContext2D;

function drawBucket(ctx: Context, scale: Scale, data: number[], b: number, j: number) {
  const { x, y, total, buckets, column } = scale;
  const start = Math.floor(b * total / buckets);
  const end = Math.floor((b + 1) * total / buckets);
  const [min, max] = extrema(data, start, end);
  if (scale.type === "line") {
    const first = Math.min(min, max), last = Math.max(min, max);
    ctx.lineTo(x(first), y(data[first]!));
    if (first !== last) { ctx.lineTo(x(last), y(data[last]!)); }
  } else {
    const top = y(Math.max(0, data[max]!)), bottom = y(Math.min(0, data[min]!));
    ctx.fillRect(b * width / buckets + (j + .09) * column, top, column * .82, bottom - top);
  }
}

function drawSeries(ctx: Context, scale: Scale, data: number[], j: number, color: string) {
  const { x, y, total, buckets } = scale;
  ctx.strokeStyle = ctx.fillStyle = color;
  ctx.lineWidth = 4;
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(x(0), y(data[0]!));
  for (let b = 0; b < buckets; b++) { drawBucket(ctx, scale, data, b, j); }
  if (scale.type === "line") {
    ctx.lineTo(x(total - 1), y(data[total - 1]!));
    ctx.stroke();
  }
}

/** Rasterise the data only. Text, axes, focus and the exact data cursor stay accessible in the host. */
async function paint(chart: ChartData, colors: string[]) {
  if (typeof OffscreenCanvas === "undefined" || colors.length < chart.series.length) { return; }
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d");
  if (!ctx || typeof canvas.convertToBlob !== "function") { return; }
  const bounds = chartScale(chart);
  const draw = (type: ChartData["type"]) => {
    ctx.clearRect(0, 0, width, height);
    const scale = rasterScale(chart, type, bounds);
    chart.series.forEach(({ data }, j) => drawSeries(ctx, scale, data, j, colors[j]!));
    return canvas.convertToBlob({ type: "image/png" });
  };
  return { line: await draw("line"), bar: await draw("bar") };
}

export async function processChart(input: ChartTask, canvas: boolean) {
  const data = parseDataset(input.code);
  if (!data) { throw new Error("Invalid chart format or size."); }
  if (!input.detail) { return { output: sampleChart(data), transfer: [] }; }
  const output = pack(data);
  if (canvas && input.colors) {
    // Some browsers expose OffscreenCanvas but cannot create a 2D context or encode PNG.
    // The caller already has a bounded SVG preview. Keep exact columns in either case.
    output.images = await paint(data, input.colors).catch(() => undefined);
  }
  return { output, transfer: [output.offsets, output.labels, ...output.columns].map((item) => item.buffer as ArrayBuffer) };
}
