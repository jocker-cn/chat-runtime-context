// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ChartPreview, describePoint, parseChart, tableChart } from "../../../src/features/message-chart";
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
