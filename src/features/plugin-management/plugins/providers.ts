import type { SkillSummary } from "../../ai-config/skill";
import {
  createId, validatePlugin, type Command, type CommandBinding, type PluginBindings, type PluginManifest, type Resource,
} from "../../plugin-command";
import { toolBinding, type McpService } from "./mcp";

type Template =
  | { select: "action" }
  | { select: "reference"; submit: "reference" | "prepare"; exclusiveGroup?: string }
  | { select: "picker"; submit: "prepare" | "text"; editable?: boolean };

export interface ResourceOption {
  name: string;
  resource: Resource;
  template?: Template & { name?: string };
}

/** Trusted host configuration. Bindings stay in memory and never enter a published manifest. */
export interface ResourcePreset extends ResourceOption {
  template: Template & { name?: string };
  binding?: CommandBinding;
}

export function mcpOption(item: McpService): ResourceOption {
  return { name: `${item.name} · MCP v${item.revision}`, resource: { type: "mcp", target: item.id, revision: item.revision } };
}

export function resourceOptions(skills: readonly SkillSummary[], mcp: readonly McpService[],
  presets: readonly ResourcePreset[]): ResourceOption[] {
  return [
    ...presets,
    ...mcp.filter((item) => item.enabled).map(mcpOption),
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
  if (option.template) { return { ...common, ...option.template }; }
  if (option.resource.type === "mcp") { return { ...common, select: "picker", submit: "prepare", editable: true }; }
  return { ...common, select: "reference", submit: "reference" };
}

export function sameResource(a: Resource, b: Resource) {
  return a.type === b.type && a.target === b.target && a.revision === b.revision;
}

function presetBinding(command: Command, preset: ResourcePreset) {
  const { template, binding } = preset;
  if (command.select !== template.select) { return; }
  if (template.select === "reference" && command.select === "reference" &&
      template.exclusiveGroup !== command.exclusiveGroup) { return; }
  if (template.select === "picker" && command.select === "picker" && command.submit === "text") {
    const { prepareSubmit: _prepare, ...textBinding } = binding ?? {};
    return textBinding;
  }
  return binding ?? {};
}

function bindingFor(command: Command, resource: Resource, presets: readonly ResourcePreset[]) {
  const preset = presets.find((item) => sameResource(item.resource, resource));
  if (command.select === "reference" && command.submit === "text") {
    if (preset?.template.select !== "reference" || !preset.binding) { return {}; }
    const { ReferenceContent, referenceClassName } = preset.binding;
    return { ReferenceContent, referenceClassName };
  }
  if (preset) { return presetBinding(command, preset); }
  if (resource.type === "mcp" && /^[\w.-]{1,128}$/.test(resource.target) && resource.revision && command.select === "picker") {
    return toolBinding(resource, command.submit === "prepare");
  }
  if (resource.type === "skill" && command.select === "reference" && resource.revision) { return {}; }
}

/** Configuration selects known providers. Resource addresses and executable code never come from storage. */
export function bindingsFor(plugin: PluginManifest, presets: readonly ResourcePreset[] = []): PluginBindings {
  const bindings: PluginBindings = Object.create(null);
  for (const command of plugin.commands) {
    const resource = command.resource && plugin.resources[command.resource];
    if (!resource) { throw new Error(`Select a resource for "${command.name}".`); }
    const binding = bindingFor(command, resource, presets);
    if (!binding) { throw new Error(`The selected resource does not support this action for "${command.name}".`); }
    if (Object.keys(binding).length) { bindings[command.id] = binding; }
  }
  return bindings;
}

function supports(option: ResourceOption, resource: Resource) {
  if (sameResource(option.resource, resource)) { return true; }
  // Only directory Skills retain addressable historical versions.
  return !option.template && option.resource.type === "skill" && resource.type === "skill" &&
    option.resource.target === resource.target && resource.revision !== undefined && option.resource.revision! >= resource.revision;
}

export function validateConfiguration(plugin: PluginManifest, options: ResourceOption[],
  presets: readonly ResourcePreset[], system = false) {
  const result = validatePlugin(plugin, bindingsFor(plugin, presets));
  for (const [id, resource] of Object.entries(result.resources)) {
    if (system && !result.commands.some((command) => command.resource === id)) { continue; }
    if (!options.some((option) => supports(option, resource))) {
      throw new Error(`Resource "${resource.target}" has changed. Select it again.`);
    }
  }
  return result;
}
