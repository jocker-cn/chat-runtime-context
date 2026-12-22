import type { PluginManifest } from "../../plugin-command";

/** Only commands with a server-side implementation can participate in automatic selection. */
export function automaticResources(plugin: PluginManifest) {
  return plugin.commands.flatMap(command => {
    if (command.select === "action") { return []; }
    const resource = plugin.resources[command.resource];
    if (command.submit === "reference" && ["skill", "agent"].includes(resource.type)) { return [resource]; }
    return command.submit === "prepare" && resource.type === "mcp" ? [resource] : [];
  });
}

/** One reference grants only the server commands of this installed plugin. */
export function automaticCommands(plugins: PluginManifest[]): PluginManifest[] {
  return plugins.filter(plugin => automaticResources(plugin).length).map(plugin => ({
    id: `auto:plugin:${plugin.id}`, revision: plugin.revision, name: "Plugin", icon: plugin.icon,
    resources: { scope: { type: "auto", target: plugin.id } },
    commands: [{
      id: "use", name: plugin.name, resource: "scope", select: "reference", submit: "reference",
      instanceMode: "single", description: "整个插件 · 自动选择能力", aliases: ["auto", "自动选择"],
    }],
  }));
}
