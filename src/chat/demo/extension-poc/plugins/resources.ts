import type { ResourcePreset } from "../../../../features/plugin-management";
import { fundBinding, research } from "./research";

/** Only these host-owned resources can be bound by the example workspace. */
export const pocResources: readonly ResourcePreset[] = [
  {
    name: "风险检查 · Skill", resource: research.resources.risk!,
    template: { select: "reference", submit: "reference" },
  },
  {
    name: "基金目录 · 筛选组件", resource: research.resources.funds!, binding: fundBinding,
    template: { name: "基金筛选", select: "picker", submit: "prepare", editable: true },
  },
  {
    name: "投研分析师 · Agent", resource: research.resources.analyst!,
    template: { select: "reference", submit: "reference", exclusiveGroup: "agent" },
  },
  {
    name: "当前时间 · 本地操作", resource: { type: "clock", target: "local-time" },
    template: { select: "action" }, binding: { run: () => `当前时间 ${new Date().toLocaleTimeString()}` },
  },
];

export const pocPluginIcons = { [research.id]: "chart", services: "service" } as const;
