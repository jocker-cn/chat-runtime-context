import { research } from "../src/chat/demo/extension-poc/plugins/research";
import { createSkillSource, parseSkillDocument } from "../src/features/ai-config/adapters/skillDocument";
import type { PluginManifest } from "../src/features/plugin-command";
import type { McpDraft, McpService } from "../src/features/plugin-management/plugins/mcp";
import type { InstalledPlugin, PublishedSkill } from "../src/features/plugin-management/settings/pluginWorkspace";

export type SkillPackage = Pick<PublishedSkill, "id" | "revision" | "name" | "slug" | "tags"> & {
  files: { path: string; data: string }[];
};

function file(path: string, text: string) {
  return { path, data: btoa(String.fromCharCode(...new TextEncoder().encode(text))) };
}

function skill(slug: string, name: string, description: string, tags: string[], steps: string[], guide: string, revision = 1): SkillPackage {
  const body = ["## 工作流程", steps.map((s, i) => `${i + 1}. ${s}`).join("\n"),
    "## 输出要求", "先给结论，再附数据依据、行动清单与待核验项。",
    "具体口径见 [指标说明](references/guide.md)。"].join("\n\n");
  return { id: slug, slug, name, tags, revision, files: [
    file("SKILL.md", createSkillSource(slug, description, body)), file("references/guide.md", guide),
  ] };
}

export function skillHead(item: SkillPackage, system = false): PublishedSkill {
  const { id, name, slug, revision, tags, files } = item;
  const source = files.find(f => f.path === "SKILL.md")!.data;
  const text = new TextDecoder().decode(Uint8Array.from(atob(source), c => c.charCodeAt(0)));
  const description = parseSkillDocument(text).metadata?.description ?? name;
  return { id, name, slug, revision, tags, description, system, enabled: true };
}

const packages = [
  skill("channel-review", "经营月报", "对比渠道订单趋势，拆分增长贡献。", ["Sales", "Monthly"],
    ["统一统计周期，排除已取消订单。", "按月汇总线上和门店订单。", "比较渠道增量并生成趋势图。"],
    "# 订单统计口径\n\n按支付月份统计去重订单。\n\n- 净增量 = 当月订单 − 上月订单\n- 渠道占比 = 渠道订单 / 全部订单"),
  skill("risk-check", "组合风险复核", "核对基金类别、波动区间和数据缺口。", ["Research", "Risk"],
    ["检查样本区间是否相同。", "比较峰值后的回撤。", "列出缺失的权重和持仓信息。"],
    "# 复核说明\n\n示例净值归一到 100，缺少权重时只列各样本。", 3),
  skill("service-review", "客服周报", "整理本周工单变化与下周行动清单。", ["Support", "Weekly"],
    ["汇总新增与解决工单。", "比较工作日内的缺口。", "给出排班建议。"],
    "# 工单说明\n\n当日净变化 = 新增量 − 解决量。解决量包含此前积压。"),
  skill("task-planning", "任务规划", "把自然语言指令转为定时任务。", ["Productivity"],
    ["识别任务内容。", "解析重复周期和本地时间。", "确认下次运行时间。"],
    "# 本地时间\n\n演示页面打开时，每天按本地时间模拟运行。"),
];

export const tools = [
  { name: "channel_orders", title: "渠道订单", description: "汇总线上和门店的月度订单" },
  { name: "ticket_stats", title: "工单统计", description: "按日汇总新增和已解决工单" },
  { name: "fund_series", title: "基金净值对比", description: "对比基金归一化净值" },
  { name: "stock_volume", title: "个股成交量", description: "按股票代码对比模拟成交量" },
];

export function service(draft: McpDraft, available = tools): McpService {
  return { ...draft, revision: draft.revision + 1, system: false, enabled: true,
    tools: available.filter(item => draft.tools.includes(item.name)) };
}

const mcp: McpService[] = [
  { ...service({ id: "operations", name: "经营数据", url: "", revision: 0, description: "渠道订单与服务工单",
    tools: ["channel_orders", "ticket_stats"] }), system: true },
  service({ id: "markets", name: "行情数据", url: "https://markets.example.invalid/mcp", revision: 0,
    description: "模拟成交量、基金走势", tools: ["fund_series", "stock_volume"] }),
  service({ id: "support", name: "客服中心", url: "https://support.example.invalid/mcp", revision: 0,
    description: "查询每日工单处理进度", tools: ["ticket_stats"] }),
];

const schedule: PluginManifest = {
  id: "schedule", name: "定时任务", revision: 1, icon: "◷",
  description: "通过聊天创建提醒和周期报告。",
  resources: { plan: { type: "skill", target: "task-planning", revision: 1 } },
  commands: [{ id: "create", name: "Schedule", aliases: ["schedule", "task", "reminder"],
    description: "例如“每天早上 9 点汇总订单”", resource: "plan", select: "reference", submit: "reference" }],
};

const services: PluginManifest = {
  id: "services", name: "经营分析", revision: 1, icon: "B", description: "选择经营指标，结合月报生成复盘。",
  resources: { metrics: { type: "mcp", target: "operations", revision: 1 },
    review: { type: "skill", target: "channel-review", revision: 1 } },
  commands: [
    { id: "metrics", name: "查询经营指标", aliases: ["mcp", "metrics", "orders"], description: "选择订单或工单数据",
      resource: "metrics", select: "picker", submit: "prepare", editable: true },
    { id: "review", name: "渠道复盘", aliases: ["review"], resource: "review", select: "reference", submit: "reference" },
  ],
};

const support: PluginManifest = {
  id: "support-review", name: "服务质量助手", revision: 1, icon: "S", description: "把工单数据整理成客服周报。",
  resources: { tickets: { type: "mcp", target: "support", revision: 1 },
    weekly: { type: "skill", target: "service-review", revision: 1 } },
  commands: [
    { id: "tickets", name: "查询工单", resource: "tickets", select: "picker", submit: "prepare", editable: true },
    { id: "report", name: "服务质量复盘", resource: "weekly", select: "reference", submit: "reference" },
  ],
};

// Use the same versioned service in the catalog, picker and history.
const analysis: PluginManifest = {
  ...research,
  resources: { ...research.resources, quotes: { type: "mcp", target: "markets", revision: 1 } },
  commands: [...research.commands, { id: "quotes", name: "查询行情", resource: "quotes", select: "picker",
    description: "查看基金走势或个股成交量", submit: "prepare", editable: true }],
};

export function seedResources() {
  const plugins: InstalledPlugin[] = [schedule, services, analysis, support].map(manifest => ({
    manifest: structuredClone(manifest), enabled: true, system: manifest !== support,
  }));
  const skills = packages.map(item => skillHead(item, item.id === "risk-check"));
  const versions = new Map(packages.map(item => [`${item.id}/${item.revision}`, structuredClone(item)]));
  return { plugins, skills, mcp: structuredClone(mcp), versions };
}
