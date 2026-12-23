// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ChartPreview, describePoint, parseChart, tableChart } from "../../../src/features/message-chart";
import { createChartTranscript } from "../../../src/chat/demo/extension-poc/workbench/chartTranscript";
import { MarkdownMessage, type MarkdownBlock } from "../../../src/chat/demo/MarkdownMessage";

afterEach(cleanup);
const sample = { title: "访问量", labels: ["一月", "二月"], series: [{ name: "浏览", data: [0, -2] }] };
const block = "```chart\n" + JSON.stringify(sample) + "\n```";

describe("declarative message charts", () => {
  it("renders only closed, validated fences and keeps the point when a later paragraph streams", () => {
    const onOpen = vi.fn();
    const renderBlock = (item: MarkdownBlock) => {
      const chart = item.kind === "code" && item.language === "chart" && parseChart(item.text);
      return chart ? <ChartPreview chart={chart} onOpen={onOpen}/> : null;
    };
    const { rerender, container } = render(<MarkdownMessage content={block.slice(0, -3)} renderBlock={renderBlock}/>);
    expect(screen.queryByRole("slider")).toBeNull();
    expect(container.querySelector("pre code")).toBeTruthy();
    rerender(<MarkdownMessage content={block} renderBlock={renderBlock}/>);
    const slider = screen.getByRole("slider");
    fireEvent.keyDown(slider, { key: "Home" });
    rerender(<MarkdownMessage content={block + "\n\n后续正文\n\n```json\n{}\n```"} renderBlock={renderBlock}/>);
    expect(screen.getByRole("slider")).toBe(slider);
    expect(container.querySelectorAll("pre code")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /在工作台打开图表/ }));
    expect(onOpen).toHaveBeenCalledWith(0);
    expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
  });

  it("keeps original block offsets when folding long streamed charts and skips fenced examples", () => {
    const code = "x".repeat(9500);
    const prefix = "````md\n```chart\n" + code + "\n```\n````\n\n";
    const chart = "~~~chart\n" + code + "\n~~~";
    const calls: MarkdownBlock[] = [];
    const renderBlock = (block: MarkdownBlock) => { calls.push(block); return null; };
    const { rerender, container } = render(<MarkdownMessage content={chart.slice(0, -3)} renderBlock={renderBlock}/>);
    expect(container.textContent).toContain("正在接收图表数据");
    expect(container.textContent).not.toContain(code);
    expect(calls).toHaveLength(0);
    const content = prefix + chart + "\n\n" + chart + "\n\n" + block + "\n\n| 名 | 值 |\n|----|----|\n|甲|1|";
    rerender(<MarkdownMessage content={content} renderBlock={renderBlock}/>);
    expect(calls.map(({ offset }) => offset)).toEqual([0, prefix.length, prefix.length + chart.length + 2,
      content.lastIndexOf("```chart"), content.indexOf("| 名")]);
    expect(calls[1]).toMatchObject({ kind: "code", text: code + "\n", language: "chart" });
    expect(calls[0]).toMatchObject({ kind: "code", language: "md" });
  });

  it("expands only completed compact blocks, preserves source offsets and never displays the private key", () => {
    const transcript = createChartTranscript();
    const big = "~~~ chart\r\n" + "x".repeat(14000) + "\r\n~~~\r\n\r\n";
    const raw = big + block + "\n\n" + big + block;
    const compact = (content: string) =>
      transcript.compact({ role: "assistant", id: "m", content }).content as string;
    const calls: MarkdownBlock[] = [];
    const renderBlock = (item: MarkdownBlock) => { calls.push(item); return <span>图表</span>; };
    const view = (content: string) => <MarkdownMessage content={compact(content)}
      renderBlock={renderBlock} restoreChart={transcript.restoreChart}/>;
    const { rerender, container } = render(view(big.slice(0, -10)));
    expect(container.textContent).toContain("正在接收图表数据");
    expect(container.textContent).not.toContain("\uE000");
    rerender(view(raw));
    expect(calls.map(({ offset }) => offset)).toEqual([0, big.length, big.length + block.length + 2, raw.lastIndexOf(block)]);
    expect(calls[0]).toMatchObject({ kind: "code", text: "x".repeat(14000) + "\r\n" });
    expect(container.textContent).not.toContain("\uE000");
    transcript.dispose();
  });

  it.each([["orders", "-2 orders"], ["单", "-2单"], ["%", "-2%"]])("formats %s consistently in the legend and chat", (unit, value) => {
    const chart = parseChart(JSON.stringify({ ...sample, unit }))!;
    render(<ChartPreview chart={chart} onOpen={vi.fn()}/>);
    expect(screen.getByText(value)).toBeTruthy();
    expect(describePoint(chart, 1)).toContain(value);
  });

  it("rejects malformed dimensions, arbitrary options, huge or non-finite data", () => {
    expect(describePoint(parseChart(JSON.stringify(sample))!, 1)).toContain("二月（浏览 -2）");
    for (const text of [
      "{", " ".repeat(66000), JSON.stringify({ ...sample, labels: ["a"] }),
      JSON.stringify({ ...sample, formatter: "<div>" }), JSON.stringify(sample).replace("-2", "1e309"),
      JSON.stringify({ ...sample, labels: Array(121).fill("a") }),
    ]) expect(parseChart(text)).toBeUndefined();
    expect(() => describePoint(parseChart(JSON.stringify(sample))!, -1)).toThrow();
  });

  it("plots complete numeric tables, preserving thousands and consistent percentages", () => {
    const head = ["月份", "收入", "增长"];
    const jan = ["一月", "2,300", "-3.5%"];
    const feb = ["二月", "1100", "2.7%"];
    const chart = tableChart([head, jan, feb])!;
    expect(chart.series).toEqual([{ name: "收入", data: [2300, 1100] }, { name: "增长 (%)", data: [-3.5, 2.7] }]);
    expect(tableChart([head, jan, ["三月", "", "12%"]])).toBeUndefined();
    expect(tableChart([head, jan, ["三月", "10", "4"]])).toBeUndefined();
    expect(tableChart([head, jan, ["三月", "11"]])).toBeUndefined();
  });
});
