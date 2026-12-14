import { afterEach, describe, expect, it, vi } from "vitest";
import {
  chartPoint, describePoint, inspectChart, INLINE_ROWS, MAX_CHART_TEXT, readChartColumns, readChartSample,
} from "../../../src/features/message-chart/chartData";
import { processChart } from "../../../src/features/message-chart/chartTask";

function dataset(rows: number) {
  const labels = Array.from({ length: rows }, (_, i) => `点${i}`);
  const revenue = labels.map((_, i) => i);
  const orders = labels.map((_, i) => i / 2);
  return { title: "成交额", labels, unit: "元", series: [{ name: "线上", data: revenue }, { name: "门店", data: orders }] };
}
afterEach(() => vi.unstubAllGlobals());

describe("message chart worker contract", () => {
  it("hands off large or dense blocks before full validation, and rejects unsupported datasets", async () => {
    expect(inspectChart(JSON.stringify(dataset(120)))).toMatchObject({ title: "成交额" });
    expect(inspectChart(JSON.stringify(dataset(121)))).toBe("worker");
    expect(inspectChart(" ".repeat(8193) + "{")).toBe("worker");
    expect(inspectChart(" ".repeat(MAX_CHART_TEXT + 1))).toBeUndefined();
    const invalid = dataset(800);
    invalid.series[0]!.data.fill(NaN);
    for (const code of ["{", JSON.stringify(invalid), JSON.stringify(dataset(100001)),
      JSON.stringify({ ...dataset(121), formatter: "script" })]) {
      await expect(processChart({ code }, false)).rejects.toThrow("format or size");
    }
  });

  it("keeps aligned peaks from every series and transfers exact values for unsampled rows", async () => {
    const raw = dataset(100000);
    raw.series[0]!.data[86419] = 345678;
    raw.series[1]!.data[41341] = -1002;
    raw.labels[190] = "原始点📈";
    const code = JSON.stringify(raw);
    const preview = await processChart({ code }, false);
    const sample = readChartSample(preview.output);
    expect(sample.count).toBe(100000);
    expect(sample.indices.length).toBeLessThanOrEqual(INLINE_ROWS);
    expect(sample.indices).toEqual(expect.arrayContaining([0, 86419, 41341, 99999]));
    expect(sample.indices).not.toContain(190);
    expect(sample.chart.series[1]?.data[sample.indices.indexOf(86419)]).toBe(43209.5);
    expect(preview.transfer).toEqual([]);

    vi.stubGlobal("OffscreenCanvas", undefined);
    const { output, transfer } = await processChart({ code, detail: true, colors: ["red", "green"] }, true);
    expect(transfer).toHaveLength(4);
    const columns = readChartColumns(structuredClone(output, { transfer }), sample)!;
    expect(transfer.every((buffer) => !buffer.byteLength)).toBe(true);
    expect(columns.images).toBeUndefined();
    expect(chartPoint(sample.chart, 190, columns)).toEqual({ label: "原始点📈", values: [190, 95] });
    expect(describePoint(sample.chart, 86419, columns)).toBe("成交额 · 点86419（线上 345678元，门店 43209.5元）");
    expect(() => chartPoint(sample.chart, sample.count, columns)).toThrow();
  });

  it("degrades an encoder failure to exact columns and bounds malformed worker replies", async () => {
    vi.stubGlobal("OffscreenCanvas", class { getContext() { throw new Error("unavailable"); } });
    const code = JSON.stringify(dataset(700));
    const sample = readChartSample((await processChart({ code }, false)).output);
    expect(() => readChartSample({ ...sample, indices: [0, 699] })).toThrow("preview");
    expect(() => readChartSample({ ...sample, count: 100001 })).toThrow("preview");
    expect(() => readChartColumns({}, sample)).toThrow("details");
    const { output } = await processChart({ code, detail: true, colors: ["red", "blue"] }, true);
    const columns = readChartColumns(output, sample)!;
    expect(columns.images).toBeUndefined();
    expect(() => readChartColumns({ ...columns, columns: [new Float64Array(2)] }, sample)).toThrow("details");
    columns.offsets[1] = 99;
    expect(() => chartPoint(sample.chart, 0, columns)).toThrow("label");
  });
});
