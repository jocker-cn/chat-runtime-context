import { stocks } from "../src/features/stocks";

type Series = { name: string; data: number[] };
const months = ["1月", "2月", "3月", "4月", "5月", "6月"];
const days = ["周一", "周二", "周三", "周四", "周五"];

function chart(type: "bar" | "line", title: string, unit: string, labels: string[], series: Series[]) {
  return "```chart\n" + JSON.stringify({ type, title, unit, labels, series }) + "\n```";
}

export const orders = [
  "6 月共 **1,240 单**，比 5 月多 220 单。线上贡献了其中的 **180 单（82%）**。",
  chart("line", "上半年渠道订单量", "单", months, [
    { name: "线上", data: [320, 285, 410, 520, 600, 780] },
    { name: "门店", data: [240, 260, 320, 365, 420, 460] },
  ]),
  "建议核对线上活动的新增客户数，再对照门店复购率，区分拉新和复购带来的增长。",
].join("\n\n");

export const contribution = [
  "### 6 月增长拆分",
  "| 渠道 | 5月 | 6月 | 增量 |\n| --- | ---: | ---: | ---: |\n| 线上 | 600 | 780 | 180 |\n| 门店 | 420 | 460 | 40 |",
  "**线上**环比增长 30%，**门店**环比增长 9.5%。增量主要来自线上。",
].join("\n\n");

export const tickets = [
  "本周新增 **450** 件，解决 **470** 件，积压净减少 **20** 件。周四和周五合计消化了 45 件积压。",
  "| 日期 | 新增 | 解决 |\n| --- | ---: | ---: |\n| 周一 | 96 | 80 |\n| 周二 | 104 | 93 |\n| 周三 | 90 | 92 |\n| 周四 | 85 | 105 |\n| 周五 | 75 | 100 |",
  "### 下周安排\n\n1. 周一、周二为高峰时段预留排班。\n2. 按问题类型拆解重复工单，优先更新高频问题的帮助文档。",
  "> 解决量包含此前积压的工单，不能直接用来计算当日新工单的解决率。",
].join("\n\n");

export const ticketQuery = [
  "下面按事件发生日汇总，工单创建和解决各计一次。",
  "```sql\nSELECT event_day,\n       SUM(CASE WHEN event_type = 'opened' THEN 1 ELSE 0 END) AS opened,\n       SUM(CASE WHEN event_type = 'closed' THEN 1 ELSE 0 END) AS resolved\nFROM ticket_events\nGROUP BY event_day\nORDER BY event_day;\n```",
  "核验时请确认 `event_day` 所用时区一致，并排除重复事件。",
].join("\n\n");

const fundSeries: Record<string, Series> = {
  F01: { name: "基金 A", data: [100, 102, 105, 101, 107, 109] },
  F02: { name: "基金 B", data: [100, 101, 102, 103, 103, 104] },
  F03: { name: "基金 C", data: [100, 104, 101, 106, 105, 108] },
};

export function funds(ids: string[], detail = false) {
  const selected = ids.filter(id => Object.hasOwn(fundSeries, id));
  const series = (selected.length ? selected : ["F01", "F02"]).map(id => fundSeries[id]!);
  const rows = series.map(({ name, data }) => `| ${name} | ${Math.min(...data)} | ${Math.max(...data)} | ${data.at(-1)} |`);
  const visual = detail ? ["| 基金 | 最低 | 最高 | 6月 |", "| --- | ---: | ---: | ---: |", ...rows].join("\n")
    : chart("line", "基金净值对比", "点", months, series);
  const values = series.map(s => `**${s.name}** 为 ${s.data.at(-1)}`).join("，");
  return [`以 1 月为 100，6 月末${values} 点。`, visual,
    "> 缺少各基金持仓权重，不能据此计算整个组合的回撤。"].join("\n\n");
}

export function volumes(codes: string[], detail = false) {
  const sample = codes.length ? codes : ["600519", "300750"];
  const series = sample.slice(0, 5).map(code => {
    const offset = Number(code) % 31;
    return { name: stocks.get(code) ?? code, data: [24, 32, 29, 45, 38].map(n => n + offset) };
  });
  const summary = series.map(s => `- **${s.name}** 的成交量峰值为 ${Math.max(...s.data)} 万手，出现在周四。`);
  return [sample.length > series.length ? "仅展示前五只股票。" : "所选股票的模拟成交量如下。",
    detail ? summary.join("\n") : chart("bar", "一周成交量", " 万手", days, series),
    "成交量反映交易活跃程度，示例没有接入实时行情。"].join("\n\n");
}
