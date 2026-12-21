import type { DemoMessage } from "../src/chat/demo/demoMessage";
import type { CommandReference, Json } from "../src/features/plugin-command";
import { research } from "../src/chat/demo/extension-poc/plugins/research";
import { stockLabel } from "../src/features/stocks";
import { contribution, funds, orders, ticketQuery, tickets, volumes } from "./samples";

type Session = { id: string; title: string; revision: number; messages: DemoMessage[] };

function ref(pluginId: string, commandId: string, label: string, value: Json = null, revision = 1, key?: string): CommandReference {
  const live = key ? { groupId: `demo-${pluginId}-${commandId}`, key } : undefined;
  return { pluginId, commandId, revision, label, value, live, refId: key ?? `${pluginId}-${commandId}` };
}

function turn(id: string, text: string, reply: string, ...refs: CommandReference[]): DemoMessage[] {
  const tokens = refs.map(item => item.pluginId === "stocks" ? `[stock:${item.value}]` : `[${item.label}]`);
  const commandDraft = refs.flatMap(item => [
    { kind: "ref" as const, ...item }, { kind: "text" as const, text: " " },
  ]);
  return [
    { id: id + "-user", role: "user", content: [...tokens, text].join(" "),
      commandDraft: refs.length ? [...commandDraft, { kind: "text", text }] : undefined },
    { id: id + "-answer", role: "assistant", content: reply + "\n\n*模拟数据 · Offline demo*" },
  ];
}

export function seedHistory(): Session[] {
  const command = (id: string) => research.commands.find(c => c.id === id)!.name;
  const codes = ["600519", "300750"];
  return [
    { id: "sales", title: "经营月报 · 渠道增长", revision: 1, messages: [
      ...turn("sales-table", "6 月订单增长主要来自哪个渠道？", contribution, ref("services", "review", "渠道复盘")),
      ...turn("sales-trend", "画出上半年趋势，给出下一步建议。", orders, ref("skill:channel-review", "use", "经营月报"),
        ref("services", "metrics", "渠道订单", { toolName: "channel_orders" })),
    ] },
    { id: "funds", title: "基金对比 · 组合复核", revision: 1, messages: turn("compare",
      "比较这两只基金的净值走势。", funds(["F01", "F02"]),
      ref("research", "screen", "基金 A、基金 B", { ids: ["F01", "F02"] }, 7, "funds"),
      ref("research", "check", command("check"), null, 7), ref("research", "ask", command("ask"), null, 7)) },
    { id: "stocks", title: "个股观察 · 成交量", revision: 1, messages: turn("stocks",
      "对比这两只股票过去一周的成交量。", volumes(codes),
      ...codes.map(code => ref("stocks", "list", stockLabel(code), code, 1, code)),
      ref("mcp:markets", "choose", "个股成交量", { toolName: "stock_volume" })) },
    { id: "tickets", title: "客服周报 · 工单分析", revision: 1, messages: [
      ...turn("query", "写一段按日统计工单的 SQL。", ticketQuery),
      ...turn("report", "整理本周工单，列出下周的行动清单。", tickets, ref("support-review", "report", "服务质量复盘"),
        ref("support-review", "tickets", "工单统计", { toolName: "ticket_stats" })),
    ] },
  ];
}
