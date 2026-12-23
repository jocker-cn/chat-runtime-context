import { choose } from "./automatic";
import { weeklyBrief } from "./taskChat";
import type { SubmissionPart } from "../src/features/plugin-command";
import { contribution, funds, orders, ticketQuery, tickets, volumes } from "./samples";
import { tools, type seedResources } from "./resources";

export type ChatRequest = { taskTitle?: string; submissionId?: string; turnId?: string; threadId: string; runId: string; message: string; parts?: SubmissionPart[] };
type Directory = ReturnType<typeof seedResources>;
type Reference = Exclude<SubmissionPart, { kind: "text" }>;

function label(store: Directory, ref: Reference) {
  const tool = ref.kind === "intent" && tools.find(t => t.name === ref.args.toolName);
  if (tool) { return tool.title; }
  const skill = store.skills.find(item => `skill:${item.id}` === ref.pluginId);
  const plugin = store.plugins.find(item => item.manifest.id === ref.pluginId);
  return skill?.name ?? plugin?.manifest.commands.find(item => item.id === ref.commandId)?.name ?? ref.commandId;
}

function pointSummary(text: string) {
  const point = text.match(/.* · ([^（(\n]+?)\s*[（(]([^）)\n]+)[）)]/);
  if (!point) { return; }
  const values = [...point[2].matchAll(/(?:^|，|, )(.+?) ([\d.]+)\s*(单|点|万手|orders|pts|M shares)/g)];
  if (!values.length) { return; }
  const total = values.reduce((sum, item) => sum + Number(item[2]), 0);
  const first = values.toSorted((a, b) => Number(b[2]) - Number(a[2]))[0];
  const extra = ["单", "orders"].includes(first[3]) ? `，合计 **${total.toLocaleString("en-US")} 单**` : "";
  return `**${point[1]}** · ${point[2]}${extra}。\n\n其中 **${first[1]}** 最高，为 ${first[2]} ${first[3]}。`;
}

function scenario(input: ChatRequest, tool?: string) {
  const { message, parts = [], threadId } = input;
  const codes = Array.from(message.matchAll(/\[stock:(\d{6})\]/g), match => match[1]);
  const ids = parts.flatMap(p => p.kind === "intent" && Array.isArray(p.args.fundIds) ? p.args.fundIds.map(String) : []);
  const detail = threadId.startsWith("side-") || threadId.endsWith(":agent-b") || /table|breakdown|detail|表格|拆分|明细/i.test(message);
  const text = [message, input.taskTitle, ...parts.map(p => p.kind === "text" ? p.text : `${p.pluginId}/${p.commandId}`)].join(" ");
  const key = tool ?? (codes.length || /stock|volume|share|股票|成交量|选股|A股/i.test(text) ? "stock_volume"
    : ids.length || /fund|risk|portfolio|基金|风险|research\//i.test(text) ? "fund_series"
    : /support|ticket|客服|工单|service-review|support-review|sql/i.test(text) ? "ticket_stats"
    : /sale|order|channel|经营|订单|渠道|channel-review|services\//i.test(text) ? "channel_orders" : threadId.split(":")[0]);
  return { key, codes, ids, detail };
}

function report(input: ChatRequest, tool?: string) {
  if (input.taskTitle?.includes("架构周报") && !tool) {
    return input.threadId.endsWith(":agent-b") ? weeklyBrief
      : "建议先验证三件事。\n\n1. 重放相同的消息事件，检查是否重复渲染。\n2. 模拟 MCP 超时，确认已有回复仍可阅读。\n3. 侧聊生成时切换标签，确认主窗口草稿保持不变。";
  }
  const point = pointSummary(input.message);
  if (point && !tool) { return point; }
  const { key, codes, ids, detail } = scenario(input, tool);
  switch (key) {
    case "funds": case "fund_series": return funds(ids, detail);
    case "stocks": case "stock_volume": return volumes(codes, detail);
    case "tickets": case "ticket_stats": return detail || /sql/i.test(input.message) ? ticketQuery : tickets;
    default: return detail ? contribution : orders;
  }
}

export function reply(input: ChatRequest, store: Directory) {
  if (input.message.trim().toLowerCase() === "返回文件".toLowerCase()) {
    const file = { name: "客服周报.md", content: tickets };
    return { calls: [], content: "客服周报已生成，点击文件可在工作台查看。\n\n```file\n" + JSON.stringify(file) + "\n```" };
  }
  const refs = (input.parts ?? []).filter(p => p.kind !== "text");
  const direct = refs.filter(p => !p.pluginId?.startsWith("auto:"));
  const automatic = direct.length !== refs.length;
  const { tools: matched, skills, agent } = choose(store, input.parts ?? []);
  const manual = direct.flatMap(p => p.kind === "intent" ? tools.filter(t => t.name === p.args.toolName) : []);
  const calls = input.threadId.endsWith(":agent-b") ? []
    : [...new Map([...manual, ...matched].map(tool => [tool.name, tool])).values()];
  const selected = [...direct.map(p => label(store, p)), ...skills.map(s => s.name), ...matched.map(t => t.title)];
  if (agent) { selected.push("投研分析师"); }
  if (automatic && !selected.length) {
    return { calls, content: "所选范围内没有匹配的能力。请补充问题，或换一个插件再试。\n\n*Offline demo*" };
  }
  if (automatic && !calls.length && !direct.length) {
    const samples: Record<string, string> = {
      "channel-review": contribution, "service-review": tickets, "risk-check": funds([], true),
      "task-planning": "请用 @Schedule 指定任务内容和执行时间，例如每天 9 点汇总订单。",
    };
    const steps = skills.map(s => `### ${s.name}\n\n${samples[s.id] ?? s.description}`);
    if (agent) { steps.push("### 投研分析师\n\n请提供投资目标、比较区间和风险偏好。"); }
    return { calls, content: `${steps.join("\n\n")}\n\n*自动选择 · Offline demo*` };
  }
  const note = selected.length ? ` · ${selected.join(" / ")}` : "";
  const reports = [...new Set(calls.map(tool => tool.name))];
  const content = reports.length > 1
    ? reports.map(name => `### ${tools.find(tool => tool.name === name)?.title}\n\n${report(input, name)}`).join("\n\n")
    : report(input, reports[0]);
  return { content: `${content}\n\n*模拟数据 · Offline demo${note}*`, calls };
}
