import { useEffect, useMemo } from "react";
import { z } from "zod";
import { skillEditorView, type SkillEditorModel } from "../../ai-config/skill";
import { workspaceRequest } from "../../workspaceApi";
import { CommandCatalog, manifestSchema, type CatalogOptions, type PluginManifest } from "../../plugin-command";
import { automaticCommands } from "../plugins/automatic";
import { mcpHead, mcpPlugin, type McpDraft, type McpService } from "../plugins/mcp";
import { bindingsFor, resourceOptions, skillPlugin, validateConfiguration, type ResourcePreset } from "../plugins/providers";

const pluginHead = z.object({ manifest: manifestSchema, enabled: z.boolean(), system: z.boolean() });
const skillHead = z.object({
  id: z.string(), revision: z.number().int().positive(), name: z.string(), description: z.string(),
  slug: z.string(), tags: z.array(z.string()), enabled: z.boolean(), system: z.boolean(),
});
const directory = z.object({ plugins: z.array(pluginHead), skills: z.array(skillHead), mcp: z.array(mcpHead) });
export type PublishedSkill = z.infer<typeof skillHead>;
export type InstalledPlugin = z.infer<typeof pluginHead> & { unavailable?: string };
export type Directory = { plugins: InstalledPlugin[]; skills: PublishedSkill[]; mcp: McpService[]; loading: boolean; error?: string };
export type Kind = "plugins" | "skills" | "mcp";
export type Target = { id: string; revision: number };
type Package = Target & { name: string; slug: string; tags: string[]; files: { path: string; data: string }[] };

function encodeFile(bytes: Uint8Array) {
  let result = "";
  for (let i = 0; i < bytes.length; i += 8192) result += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(result);
}

/** Only the server owns published resources. A snapshot never contains full Skill packages. */
export class PluginWorkspace {
  private snapshot: Directory = { plugins: [], skills: [], mcp: [], loading: true };
  private readonly listeners = new Set<() => void>();
  private request = 0;
  private initial?: Promise<void>;
  constructor(private readonly presets: readonly ResourcePreset[] = []) {}

  getSnapshot = () => this.snapshot;
  subscribe = (notify: () => void) => {
    this.listeners.add(notify);
    return () => { this.listeners.delete(notify); };
  };

  private set(snapshot: Directory) {
    this.snapshot = snapshot;
    this.listeners.forEach((listener) => listener());
  }

  private install(data: z.infer<typeof directory>) {
    const options = resourceOptions(data.skills, data.mcp, this.presets);
    const plugins = data.plugins.map(({ manifest, enabled, system }) => {
      try {
        validateConfiguration(manifest, options, this.presets, system);
        return { manifest, enabled, system };
      } catch (error) {
        const unavailable = error instanceof Error ? error.message : "Resource unavailable.";
        return { manifest, enabled, system, unavailable };
      }
    });
    this.set({ plugins, skills: data.skills, mcp: data.mcp, loading: false });
  }

  options() {
    return resourceOptions(this.snapshot.skills, this.snapshot.mcp, this.presets);
  }

  private candidate(draft: PluginManifest) {
    return validateConfiguration({ ...draft, revision: draft.revision + 1 }, this.options(), this.presets);
  }

  trial(plugin: PluginManifest, draft = false) {
    const manifest = draft ? this.candidate(plugin) : plugin;
    const catalog = new CommandCatalog();
    catalog.register(manifest, bindingsFor(manifest, this.presets));
    return catalog;
  }

  start() {
    return this.initial ??= this.refresh();
  }

  async refresh() {
    const request = ++this.request;
    this.set({ ...this.snapshot, loading: true, error: undefined });
    try {
      const data = directory.parse(await workspaceRequest("/catalog"));
      if (request === this.request) { this.install(data); }
    } catch (error) {
      if (request === this.request) { this.set({ ...this.snapshot, loading: false,
        error: error instanceof z.ZodError ? "The server returned an invalid plugin catalog." :
          error instanceof Error ? error.message : "Could not load the plugin catalog." }); }
    }
  }

  async publish(draft: PluginManifest) {
    if (!draft.name.trim()) { throw new Error("Enter a plugin name."); }
    if (!Object.keys(draft.resources).length) { throw new Error("Add at least one resource."); }
    const candidate = this.candidate(draft);
    const head = pluginHead.parse(await workspaceRequest("/plugins", "POST", { ...candidate, revision: draft.revision }));
    this.replace("plugins", draft.id, head);
    return head.manifest;
  }

  async loadSkill({ id, revision }: Target, signal?: AbortSignal): Promise<SkillEditorModel> {
    const data = await workspaceRequest<Package>(`/skills/${encodeURIComponent(id)}/versions/${revision}`, "GET", undefined, signal);
    if (data.id !== id || data.revision !== revision) { throw new Error("Skill version mismatch. Refresh the catalog and reopen the Skill."); }
    return { displayName: data.name, tags: data.tags.join(", "), bundle: {
      rootDirectory: data.slug, files: data.files.map(({ path, data }) => ({
        path, bytes: Uint8Array.from(atob(data), (char) => char.charCodeAt(0)),
      })),
    } };
  }

  async publishSkill(target: Target, model: SkillEditorModel) {
    const { diagnostics, details, body } = skillEditorView(model, "SKILL.md");
    if (!model.displayName.trim()) { throw new Error("Enter a Skill name."); }
    const invalid = diagnostics.find((issue) => issue.severity === "error");
    if (invalid) { throw new Error(`${invalid.path} · ${invalid.message}`); }
    if (!body.trim()) { throw new Error("Enter workflow instructions for the Skill."); }
    const data: Package = {
      id: target.id, revision: target.revision, name: model.displayName.trim(), slug: details.slug, tags: details.tags,
      files: model.bundle.files.map(({ path, bytes }) => ({ path, data: encodeFile(bytes) })),
    };
    const head = skillHead.parse(await workspaceRequest("/skills", "POST", data));
    this.replace("skills", target.id, head);
    return head;
  }

  async publishMcp(draft: McpDraft) {
    const head = mcpHead.parse(await workspaceRequest("/mcp", "POST", draft));
    this.replace("mcp", head.id, head);
    return head;
  }

  async setEnabled(kind: Kind, target: Target, enabled: boolean) {
    await workspaceRequest(`/${kind}/${encodeURIComponent(target.id)}`, "PUT", { revision: target.revision, enabled });
    const current = kind === "plugins" ? this.snapshot.plugins.find((p) => p.manifest.id === target.id)
      : this.snapshot[kind].find((s) => s.id === target.id);
    if (current) { this.replace(kind, target.id, { ...current, enabled }); }
  }

  async remove(kind: Kind, target: Target) {
    await workspaceRequest(`/${kind}/${encodeURIComponent(target.id)}?revision=${target.revision}`, "DELETE");
    this.replace(kind, target.id);
  }

  private replace(kind: Kind, id: string, head?: InstalledPlugin | PublishedSkill | McpService) {
    ++this.request; // A slower GET must not revert a completed publication.
    const plugins = this.snapshot.plugins.filter((p) => kind !== "plugins" || p.manifest.id !== id);
    const skills = this.snapshot.skills.filter((s) => kind !== "skills" || s.id !== id);
    const mcp = this.snapshot.mcp.filter((s) => kind !== "mcp" || s.id !== id);
    if (head && "manifest" in head) { plugins.unshift(head); }
    else if (head && "tools" in head) { mcp.unshift(head); }
    else if (head) { skills.unshift(head); }
    this.install({ plugins, skills, mcp });
  }

  private enabledPlugins() {
    const { plugins, skills, mcp } = this.snapshot;
    const installed = plugins.filter(p => p.enabled && !p.unavailable).map(p => p.manifest);
    const services = mcp.filter(service => service.enabled);
    const activeSkills = skills.filter(skill => skill.enabled);
    return [
      ...automaticCommands(installed),
      ...installed, ...activeSkills.map(skillPlugin), ...services.filter(service => !service.system).map(mcpPlugin),
    ];
  }

  /** Keep unaffected registrations stable while settings change in a hidden chat. */
  connect(catalog: CommandCatalog) {
    const active = new Map<string, Registration>();
    const sync = () => {
      const updates = reconcile(active, this.enabledPlugins());
      for (const [id, { manifest, version }] of updates) {
        const unregister = catalog.register(manifest, id.startsWith("auto:") ? {} : bindingsFor(manifest, this.presets));
        active.set(id, { version, unregister });
      }
    };
    sync();
    const unsubscribe = this.subscribe(sync);
    void this.start();
    return () => { unsubscribe(); active.forEach((item) => item.unregister()); };
  }
}

interface Registration { version: string; unregister(): void }

function reconcile(active: Map<string, Registration>, manifests: PluginManifest[]) {
  const pending = new Map(manifests.map((manifest) => [manifest.id, { manifest, version: JSON.stringify(manifest) }]));
  for (const [id, old] of active) {
    if (pending.get(id)?.version === old.version) {
      pending.delete(id);
      continue;
    }
    old.unregister();
    active.delete(id);
  }
  return pending;
}

// The directory is shared across views of one host. No session, editor or chat state is shared.
const defaults: readonly ResourcePreset[] = [];
const workspaces = new WeakMap<readonly ResourcePreset[], PluginWorkspace>();

export function getPluginWorkspace(presets: readonly ResourcePreset[] = defaults) {
  const existing = workspaces.get(presets);
  if (existing) { return existing; }
  const workspace = new PluginWorkspace(presets);
  workspaces.set(presets, workspace);
  return workspace;
}

export function usePluginCatalog(workspace: PluginWorkspace, internal?: CatalogOptions["internal"]) {
  const catalog = useMemo(() => new CommandCatalog({ internal }), [internal]);
  useEffect(() => workspace.connect(catalog), [workspace, catalog]);
  return catalog;
}
