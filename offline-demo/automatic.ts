import { automaticResources } from "../src/features/plugin-management/plugins/automatic";
import type { Resource, SubmissionPart } from "../src/features/plugin-command";
import type { seedResources } from "./resources";

type Directory = ReturnType<typeof seedResources>;
type Ref = Extract<SubmissionPart, { kind: "reference" }>;

function candidates(store: Directory, ref: Ref): Resource[] {
  const { pluginId: id, revision } = ref;
  if (ref.commandId !== "use") { return []; }
  const plugin = store.plugins.find(p => p.enabled && id === `auto:plugin:${p.manifest.id}` && revision === p.manifest.revision);
  return plugin ? automaticResources(plugin.manifest) : [];
}

// Local simulation only. Match the question, never the display labels of selected references.
const matches: Record<string, RegExp> = {
  channel_orders: /渠道|门店|订单|销量|销售|经营|order|channel|sale/i,
  ticket_stats: /客服|服务质量|工单|ticket|support/i,
  fund_series: /基金|净值|组合|fund|portfolio/i,
  stock_volume: /股票|个股|成交量|stock|volume/i,
  "channel-review": /渠道|门店|经营|订单|销售|月报|order|channel|sale/i,
  "service-review": /客服|工单|服务质量|support|ticket/i,
  "risk-check": /风险|回撤|波动|risk|drawdown/i,
  "task-planning": /定时|计划|提醒|remind|schedule/i,
};

export function choose(store: Directory, parts: SubmissionPart[]) {
  const query = parts.map(p => p.kind === "text" ? p.text : "").join(" ");
  const pool = parts.flatMap(p => p.kind === "reference" ? candidates(store, p) : []);
  const allowed = (type: string, id: string, version: number) =>
    pool.some(r => r.type === type && r.target === id && r.revision === version);
  const tools = store.mcp.filter(s => s.enabled && allowed("mcp", s.id, s.revision))
    .flatMap(s => s.tools).filter(t => matches[t.name]?.test(query));
  const skills = store.skills.filter(s => s.enabled && allowed("skill", s.id, s.revision)
    && (matches[s.id]?.test(query) || query.includes(s.name)));
  const agent = pool.some(r => r.type === "agent") && /投研|分析师|analyst/i.test(query);
  return { tools, skills, agent };
}
