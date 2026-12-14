import type { ChartTask } from "./chartTask";

export { parseChart, tableChart, describePoint, readChartColumns, type ChartData, type ChartSample, type ChartColumns } from "./chartData";
export { ChartDetail, ChartPreview } from "./Chart";
export { ChartText } from "./chartText";
export { foldCharts, originalOffset, type MarkdownSource } from "./chartMarkdown";
export { ChartBlock } from "./ChartBlock";

export function createChartWorker() {
  return new Worker(new URL("./chart.worker.ts", import.meta.url), { type: "module", name: "message-chart" });
}

export function chartDetailTask(code: string): ChartTask {
  const theme = getComputedStyle(document.documentElement);
  const colors = Array.from({ length: 6 }, (_, i) => theme.getPropertyValue(`--ui-chart-${i + 1}`).trim());
  return { code, detail: true, colors };
}
