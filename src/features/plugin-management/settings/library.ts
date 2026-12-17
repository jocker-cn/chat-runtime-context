import { newSkillEditor, skillEditorView, type SkillEditorModel } from "../../ai-config/skill";
import { createId, type PluginManifest } from "../../plugin-command";
import type { Directory, Kind, Target } from "./pluginWorkspace";
import type { McpEditorState } from "./McpEditor";

export type Draft = { kind: "plugins"; plugin: PluginManifest } | { kind: "skills"; model: SkillEditorModel }
  | { kind: "mcp"; mcp: McpEditorState };
export interface LibraryItem extends Target {
  kind: Kind;
  name: string;
  description: string;
  keywords?: string;
  icon?: string;
  enabled: boolean;
  system: boolean;
  unavailable?: string;
  temporary?: boolean;
  draft?: Draft;
}

export function newMcpItem(): LibraryItem {
  const id = createId();
  const mcp = { id, revision: 0, name: "", description: "", url: "", tools: [] };
  return { ...mcp, kind: "mcp", system: false, enabled: false, draft: { kind: "mcp", mcp } };
}

export function newItem(kind: Kind): LibraryItem {
  if (kind === "mcp") { return newMcpItem(); }
  const id = kind === "plugins" ? `plugin:${createId()}` : createId();
  const draft: Draft = kind === "plugins"
    ? { kind, plugin: { id, revision: 0, name: "", resources: {}, commands: [] } }
    : { kind, model: newSkillEditor() };
  return { kind, id, draft, name: "", description: "", revision: 0, system: false, enabled: false };
}

export function savedDraft(item: LibraryItem, draft: Draft): LibraryItem {
  if (draft.kind === "mcp") { return { ...item, draft, name: draft.mcp.name || "未命名服务",
    description: draft.mcp.description || "继续编辑", temporary: true }; }
  const skill = draft.kind === "skills" ? skillEditorView(draft.model, "SKILL.md") : undefined;
  const name = draft.kind === "plugins" ? draft.plugin.name : draft.model.displayName;
  const icon = draft.kind === "plugins" ? draft.plugin.icon : undefined;
  const description = draft.kind === "plugins" ? draft.plugin.description : skill?.details.summary;
  return { ...item, draft, icon, name: name || "未命名草稿", description: description || "继续编辑", temporary: true };
}

export function publishedItems(state: Directory, kind: Kind): LibraryItem[] {
  return kind === "plugins"
    ? state.plugins.map(({ manifest, enabled, system, unavailable }) => ({
      kind, id: manifest.id, revision: manifest.revision, name: manifest.name, icon: manifest.icon,
      description: manifest.description || `${manifest.commands.length} 个命令`,
      keywords: manifest.commands.flatMap((c) => [c.name, ...c.aliases ?? []]).join(" "),
      enabled, system, unavailable, draft: { kind, plugin: manifest },
    }))
    : kind === "skills" ? state.skills.map((item) => ({ ...item, kind, keywords: [item.slug, ...item.tags].join(" ") }))
    : state.mcp.map(({ id, name, revision, description, tools, url, enabled, system }) => ({
      kind, id, revision, name, enabled, system, description: description || `${tools.length} 个工具`,
      keywords: tools.map((tool) => `${tool.title} ${tool.name}`).join(" "),
      draft: { kind, mcp: { id, name, description, url, revision, tools: tools.map((tool) => tool.name), available: tools } },
    }));
}

export function matchesItem(item: LibraryItem, query: string) {
  const term = query.trim().toLowerCase();
  return [item.name, item.description, item.keywords].some((text) => text?.toLowerCase().includes(term));
}
