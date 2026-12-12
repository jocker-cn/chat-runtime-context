import type { SkillSummary } from "../../ai-config";
import { validatePlugin, type CommandCatalog } from "../catalog";
import { createId, type Command, type CommandSubmission, type PluginBindings, type PluginManifest, type Resource } from "../contract";
import { services, toolBinding } from "./mcp";
import { fundBinding, research } from "./research";

export { research, services };

export interface ResourceOption {
  name: string;
  resource: Resource;
}

export function resourceOptions(skills: readonly SkillSummary[]): ResourceOption[] {
  return [
    { name: "风险检查 · Skill", resource: research.resources.risk! },
    { name: "基金目录 · 筛选组件", resource: research.resources.funds! },
    { name: "投研分析师 · Agent", resource: research.resources.analyst! },
    { name: "工作区工具 · MCP", resource: services.resources.tools! },
    { name: "当前时间 · 本地操作", resource: { type: "clock", target: "local-time" } },
    ...skills.map((skill) => ({
      name: `${skill.name} · Skill v${skill.revision}`,
      resource: { type: "skill", target: skill.id, revision: skill.revision },
    })),
  ];
}

export function skillPlugin(skill: SkillSummary): PluginManifest {
  return {
    id: `skill:${skill.id}`, revision: skill.revision, name: skill.name, description: skill.description,
    resources: { skill: { type: "skill", target: skill.id, revision: skill.revision } },
    commands: [{ id: "use", name: skill.name, resource: "skill", select: "reference", submit: "reference" }],
  };
}

export function commandFor(resourceId: string, option: ResourceOption, id = createId()): Command {
  const common = { id, resource: resourceId, name: option.name.split(" · ")[0]! };
  switch (option.resource.type) {
    case "clock": return { ...common, select: "action" };
    case "fund.directory": return { ...common, name: "基金筛选", select: "picker", submit: "prepare", editable: true };
    case "mcp": return { ...common, name: "选择服务工具", select: "picker", submit: "text" };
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
        if (resource.target !== "workspace-tools" || command.select !== "picker" || command.submit !== "text") break;
        bindings[command.id] = toolBinding;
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

export function validateConfiguration(plugin: PluginManifest, skills: readonly SkillSummary[]) {
  const result = validatePlugin(plugin, bindingsFor(plugin));
  const options = resourceOptions(skills);
  for (const resource of Object.values(result.resources)) {
    if (!options.some(({ resource: item }) => item.type === resource.type && item.target === resource.target
      && item.revision === resource.revision)) throw new Error(`资源 ${resource.target} 已变化，请重新选择。`);
  }
  return result;
}

/** A locally published alias stays in the draft. Only its registered resource key is understood by the server. */
export function toCommandRequest(catalog: CommandCatalog, submission: CommandSubmission) {
  if (!submission.parts.some((part) => part.kind !== "text")) return undefined;
  const parts = submission.parts.map((part) => {
    if (part.kind === "text" || !part.pluginId.startsWith("local:")) return part;
    const { resource } = catalog.require(part);
    if (!resource) throw new Error("未绑定服务端资源。");
    const target = research.commands.find((item) => {
      if (!item.resource) return false;
      const registered = research.resources[item.resource]!;
      return resource.type === registered.type && resource.target === registered.target && resource.revision === registered.revision;
    });
    if (target) return { ...part, pluginId: research.id, revision: research.revision, commandId: target.id };
    if (resource.type === "skill" && resource.revision) {
      return { ...part, pluginId: `skill:${resource.target}`, revision: resource.revision, commandId: "use" };
    }
    throw new Error("该资源没有登记可用的服务端命令。");
  });
  return { submissionId: submission.submissionId, parts };
}
