import type { SkillSummary } from "../../ai-config";
import { validatePlugin, type CommandCatalog } from "../catalog";
import { createId, type Command, type CommandSubmission, type PluginBindings, type PluginManifest, type Resource } from "../contract";
import { services, toolBinding, type McpService } from "./mcp";
import { fundBinding, research } from "./research";

export { research, services };

export interface ResourceOption {
  name: string;
  resource: Resource;
}

export function mcpOption(item: McpService): ResourceOption {
  return { name: `${item.name} · MCP v${item.revision}`, resource: { type: "mcp", target: item.id, revision: item.revision } };
}

export function resourceOptions(skills: readonly SkillSummary[], mcp: readonly McpService[] = []): ResourceOption[] {
  return [
    { name: "风险检查 · Skill", resource: research.resources.risk! },
    { name: "基金目录 · 筛选组件", resource: research.resources.funds! },
    { name: "投研分析师 · Agent", resource: research.resources.analyst! },
    ...mcp.filter((item) => item.enabled).map(mcpOption),
    { name: "当前时间 · 本地操作", resource: { type: "clock", target: "local-time" } },
    ...skills.filter((skill) => skill.enabled).map((skill) => ({
      name: `${skill.name} · Skill v${skill.revision}`,
      resource: { type: "skill", target: skill.id, revision: skill.revision },
    })),
  ];
}

export function skillPlugin(skill: SkillSummary): PluginManifest {
  return {
    id: `skill:${skill.id}`, revision: skill.revision, name: skill.name, description: skill.description.slice(0, 500),
    resources: { skill: { type: "skill", target: skill.id, revision: skill.revision } },
    commands: [{ id: "use", name: skill.name, resource: "skill", select: "reference", submit: "reference" }],
  };
}

export function commandFor(resourceId: string, option: ResourceOption, id = createId()): Command {
  const common = { id, resource: resourceId, name: option.name.split(" · ")[0]! };
  switch (option.resource.type) {
    case "clock": return { ...common, select: "action" };
    case "fund.directory": return { ...common, name: "基金筛选", select: "picker", submit: "prepare", editable: true };
    case "mcp": return { ...common, select: "picker", submit: "prepare", editable: true };
    case "agent": return { ...common, select: "reference", submit: "reference", exclusiveGroup: "agent" };
    default: return { ...common, select: "reference", submit: "reference" };
  }
}

/** Configuration selects known providers. Resource addresses and executable code never come from storage. */
export function bindingsFor(plugin: PluginManifest): PluginBindings {
  const bindings: PluginBindings = Object.create(null);
  for (const command of plugin.commands) {
    const resource = command.resource && plugin.resources[command.resource];
    if (!resource) throw new Error(`「${command.name}」请选择资源。`);
    if (command.select === "reference" && command.submit === "text") continue;
    switch (resource.type) {
      case "fund.directory":
        if (resource.target !== "fund-catalog" || command.select !== "picker") break;
        bindings[command.id] = command.submit === "prepare" ? fundBinding
          : { Picker: fundBinding.Picker, validate: fundBinding.validate };
        continue;
      case "mcp":
        if (!/^[\w.-]{1,128}$/.test(resource.target) || !resource.revision || command.select !== "picker") break;
        bindings[command.id] = toolBinding(resource, command.submit === "prepare");
        continue;
      case "clock":
        if (resource.target !== "local-time" || command.select !== "action") break;
        bindings[command.id] = { run: () => `当前时间 ${new Date().toLocaleTimeString()}` };
        continue;
      case "agent":
        if (resource.target !== "research-analyst" || resource.revision !== 2
          || command.select !== "reference" || command.exclusiveGroup !== "agent") break;
        continue;
      case "skill":
        if (command.select !== "reference" || !resource.revision) break;
        continue;
    }
    throw new Error(`「${command.name}」不支持所选资源与操作的组合。`);
  }
  return bindings;
}

export function validateConfiguration(plugin: PluginManifest, skills: readonly SkillSummary[], mcp: readonly McpService[] = []) {
  const result = validatePlugin(plugin, bindingsFor(plugin));
  const options = resourceOptions(skills, mcp);
  for (const resource of Object.values(result.resources)) {
    if (!options.some(({ resource: item }) => item.type === resource.type && item.target === resource.target
      && (item.revision === resource.revision || item.type === "skill" && item.target !== "risk-check"
        && resource.revision !== undefined && item.revision! >= resource.revision))) throw new Error(`资源 ${resource.target} 已变化，请重新选择。`);
  }
  return result;
}

/** Keep the exact identity validated by the server, including user-published plugins. */
export function toCommandRequest(catalog: CommandCatalog, submission: CommandSubmission) {
  if (!submission.parts.some((part) => part.kind !== "text")) return undefined;
  for (const part of submission.parts) if (part.kind !== "text") catalog.require(part);
  return { submissionId: submission.submissionId, parts: submission.parts };
}
