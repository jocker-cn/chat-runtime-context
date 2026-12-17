import { vi } from "vitest";
import * as api from "../../../src/features/workspaceApi";
import type { McpService, McpDraft } from "../../../src/features/plugin-management/plugins/mcp";
import { research } from "../../../src/chat/demo/extension-poc/plugins/research";
import type { InstalledPlugin, PublishedSkill } from "../../../src/features/plugin-management/settings/pluginWorkspace";
import type { PluginManifest } from "../../../src/features/plugin-command";
import { createSkillSource, parseSkillDocument } from "../../../src/features/ai-config";

const services: PluginManifest = {
  id: "services", name: "工作区服务", description: "从已连接的 MCP 服务选择工具。", revision: 2, icon: "服",
  resources: { tools: { type: "mcp", target: "workspace-tools", revision: 1 } },
  commands: [{
    id: "choose", name: "选择服务工具", description: "选择工具，发送时向模型提供调用能力", aliases: ["mcp"],
    resource: "tools", select: "picker", submit: "prepare", editable: true,
  }],
};

type Package = { id: string; revision: number; name: string; slug: string; tags: string[]; files: { path: string; data: string }[] };

export function mockCatalog() {
  const plugins: InstalledPlugin[] = [research, services].map((manifest) => ({ manifest, system: true, enabled: true }));
  const skills: PublishedSkill[] = [];
  const mcp: McpService[] = [{ id: "workspace-tools", revision: 1, name: "工作区工具", description: "工作区 MCP",
    url: "", tools: [], enabled: true, system: true }];
  const tools = [
    { name: "get_server_time", title: "Server Clock", description: "Read the time" },
    { name: "show_quote_calculator", title: "Quote Calculator", description: "Calculate a quote" },
  ];
  const versions = new Map<string, Package>();
  function publishSkill(input: Package, system = false) {
    const previous = skills.find((s) => s.id === input.id);
    if ((previous?.revision ?? 0) !== input.revision) throw new Error("版本已变化");
    const data = { ...input, revision: input.revision + 1 };
    versions.set(`/skills/${data.id}/versions/${data.revision}`, structuredClone(data));
    const text = Buffer.from(data.files.find((f) => f.path === "SKILL.md")!.data, "base64").toString();
    const head = { id: data.id, name: data.name, slug: data.slug, tags: data.tags,
      description: parseSkillDocument(text).metadata!.description, revision: data.revision, enabled: previous?.enabled ?? true, system };
    if (previous) skills.splice(skills.indexOf(previous), 1);
    skills.push(head);
    return head;
  }
  publishSkill({ id: "release-skill", revision: 0, name: "发布风险检查", slug: "release-risk-review", tags: [],
    files: [{ path: "SKILL.md", data: Buffer.from(createSkillSource("release-risk-review", "整理发布风险。", "## 风险清单\n\n- **P0**")).toString("base64") }] }, true);

  const request = vi.spyOn(api, "workspaceRequest").mockImplementation(async (path, method = "GET", body) => {
    if (path === "/catalog") return structuredClone({ plugins, skills, mcp });
    if (path === "/mcp/test") return tools;
    if (path.startsWith("/mcp/") && path.includes("/tools?")) {
      const service = mcp.find((s) => s.id === path.split("/")[2]);
      return service?.system ? tools : service?.tools;
    }
    if (path === "/mcp" && method === "POST") {
      const draft = body as McpDraft;
      const old = mcp.find((item) => item.id === draft.id);
      if ((old?.revision ?? 0) !== draft.revision) throw new Error("版本已变化");
      const head = { ...draft, revision: draft.revision + 1, tools: tools.filter((tool) => draft.tools.includes(tool.name)),
        enabled: old?.enabled ?? true, system: false };
      if (old) mcp.splice(mcp.indexOf(old), 1);
      mcp.push(head);
      return structuredClone(head);
    }
    if (path === "/skills" && method === "POST") return structuredClone(publishSkill(body as Package));
    if (path === "/plugins" && method === "POST") {
      const draft = body as PluginManifest;
      const old = plugins.find((p) => p.manifest.id === draft.id);
      if ((old?.manifest.revision ?? 0) !== draft.revision) throw new Error("版本已变化");
      const head = { manifest: { ...draft, revision: draft.revision + 1 }, enabled: old?.enabled ?? true, system: false };
      if (old) plugins.splice(plugins.indexOf(old), 1);
      plugins.push(head);
      return structuredClone(head);
    }
    if (versions.has(path)) return structuredClone(versions.get(path));
    const [, kind, id] = decodeURIComponent(path.split("?")[0]!).split("/");
    const list = kind === "skills" ? skills : kind === "mcp" ? mcp : plugins;
    const index = list.findIndex((entry) => ("manifest" in entry ? entry.manifest.id : entry.id) === id);
    if (index < 0) throw new Error(`Unknown resource: ${path}`);
    if (method === "DELETE") list.splice(index, 1);
    else if (method === "PUT") list[index]!.enabled = (body as { enabled: boolean }).enabled;
    else throw new Error(`Unexpected request: ${path}`);
  });
  return { request, plugins, skills, mcp, versions };
}
