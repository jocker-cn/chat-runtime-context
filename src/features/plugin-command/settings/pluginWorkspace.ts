import { useEffect, useMemo } from "react";
import { z } from "zod";
import { createIndexedDbAiRepository, type PublishedRef, SkillWorkspace } from "../../ai-config";
import { CommandCatalog, validatePlugin, type CatalogOptions } from "../catalog";
import { manifestSchema, type PluginManifest } from "../contract";
import { bindingsFor, research, services, skillPlugin, validateConfiguration } from "../plugins/providers";

const storageKey = "chat-runtime.plugin-command.v1";
const savedConfig = z.strictObject({
  plugins: z.array(manifestSchema),
  disabled: z.array(z.string()),
});
type Config = z.output<typeof savedConfig>;

export interface InstalledPlugin {
  manifest: PluginManifest;
  enabled: boolean;
  source: "example" | "local" | "skill";
  unavailable?: string;
}

function load(storage?: Storage): Config {
  const saved = storage?.getItem(storageKey);
  if (!saved) return { plugins: [], disabled: [] };
  const config = savedConfig.parse(JSON.parse(saved));
  const ids = new Set<string>();
  for (const plugin of config.plugins) {
    if (!plugin.id.startsWith("local:") || ids.has(plugin.id)) throw new Error("插件 ID 无效。");
    validatePlugin(plugin, bindingsFor(plugin));
    ids.add(plugin.id);
  }
  return config;
}

/** Installed definitions live at workspace scope. Each chat owns its catalog and its local actions. */
export class PluginWorkspace {
  private config: Config;
  private readonly listeners = new Set<() => void>();
  private installed: InstalledPlugin[] = [];
  readonly loadError?: string;
  readonly legacySkills: { id: string; name: string; description: string; instructions: string }[] = [];

  constructor(readonly skills: SkillWorkspace, private readonly storage?: Storage) {
    try { this.config = load(storage); }
    catch {
      this.config = { plugins: [], disabled: [] };
      this.loadError = "本地插件配置读取失败。请先备份并修复本地配置。";
    }
    try {
      const previous = storage?.getItem("chat-runtime.extension-poc.v1");
      if (previous) {
        const legacy = z.object({ items: z.array(z.unknown()) }).parse(JSON.parse(previous));
        for (const item of legacy.items) {
          const result = z.object({
            kind: z.literal("skill"), id: z.string(), name: z.string(), description: z.string(), instructions: z.string(),
          }).safeParse(item);
          if (result.success) this.legacySkills.push(result.data);
        }
      }
    } catch { /* Legacy items are optional and never overwrite a published definition. */ }
    this.refresh();
    skills.subscribe(() => this.refresh());
  }

  getSnapshot = () => this.installed;
  subscribe = (notify: () => void) => {
    this.listeners.add(notify);
    return () => { this.listeners.delete(notify); };
  };

  private refresh() {
    const skills = this.skills.getSnapshot().published;
    const item = (manifest: PluginManifest, source: InstalledPlugin["source"]): InstalledPlugin => {
      let unavailable: string | undefined;
      if (source === "local") {
        try { validateConfiguration(manifest, skills); }
        catch (error) { unavailable = error instanceof Error ? error.message : "资源不可用。"; }
      }
      return { manifest, source, enabled: !this.config.disabled.includes(manifest.id), unavailable };
    };
    this.installed = [
      item(research, "example"), item(services, "example"),
      ...this.config.plugins.map((plugin) => item(plugin, "local")),
      ...skills.map((skill) => item(skillPlugin(skill), "skill")),
    ];
    this.listeners.forEach((listener) => listener());
  }

  private commit(config: Config) {
    if (this.loadError) throw new Error(this.loadError);
    this.storage?.setItem(storageKey, JSON.stringify(config));
    this.config = config;
    this.refresh();
  }

  publish(draft: PluginManifest) {
    const old = this.config.plugins.find((plugin) => plugin.id === draft.id);
    if (!draft.id.startsWith("local:") || (old?.revision ?? 0) !== draft.revision) {
      throw new Error("插件版本已变化，请重新打开。");
    }
    const manifest = validateConfiguration({ ...draft, revision: draft.revision + 1 }, this.skills.getSnapshot().published);
    this.commit({
      ...this.config,
      plugins: old ? this.config.plugins.map((p) => p === old ? manifest : p) : [...this.config.plugins, manifest],
    });
    return manifest;
  }

  /** Only an explicit settings action can share this revision with the current same-origin server session. */
  async registerSkill(ref: PublishedRef, signal: AbortSignal) {
    const instructions = await this.skills.publishedSource(ref);
    signal.throwIfAborted();
    if (!instructions.trim()) throw new Error("此版本没有工作流指令，请填写后重新发布。");
    if (instructions.length > 65536) throw new Error("工作流指令超出当前服务支持的长度。");
    const result = await fetch("/api/deepseek/commands/skills", {
      method: "POST", headers: { "Content-Type": "application/json" }, signal,
      credentials: "same-origin", redirect: "error",
      body: JSON.stringify({ id: ref.id, revision: ref.revision, instructions }),
    });
    if (result.status === 409) throw new Error("此版本已存在冲突或当前服务会话已满。");
    if (result.status !== 204) throw new Error("登记失败，请检查当前服务是否支持 Skill 登记。");
  }

  setEnabled(id: string, enabled: boolean) {
    const disabled = new Set(this.config.disabled);
    if (enabled) disabled.delete(id);
    else disabled.add(id);
    this.commit({ ...this.config, disabled: [...disabled] });
  }

  remove(id: string) {
    this.commit({
      plugins: this.config.plugins.filter((plugin) => plugin.id !== id),
      disabled: this.config.disabled.filter((item) => item !== id),
    });
  }

  /** Keep unaffected registrations stable while settings change in a hidden chat. */
  connect(catalog: CommandCatalog) {
    const active = new Map<string, { version: string; unregister(): void }>();
    const sync = () => {
      const pending = new Map(this.installed.filter((item) => item.enabled && !item.unavailable)
        .map(({ manifest }) => [manifest.id, { manifest, version: JSON.stringify(manifest) }]));
      for (const [id, old] of active) {
        if (pending.get(id)?.version === old.version) {
          pending.delete(id);
          continue;
        }
        old.unregister();
        active.delete(id);
      }
      for (const [id, { manifest, version }] of pending) {
        const unregister = catalog.register(manifest, bindingsFor(manifest));
        active.set(id, { version, unregister });
      }
    };
    sync();
    const unsubscribe = this.subscribe(sync);
    void this.skills.start();
    return () => {
      unsubscribe();
      active.forEach((item) => item.unregister());
    };
  }
}

let workspace: PluginWorkspace | undefined;
export function getPluginWorkspace() {
  if (!workspace) {
    let storage: Storage | undefined;
    try { storage = window.localStorage; } catch { /* In-memory only in restricted browser contexts. */ }
    workspace = new PluginWorkspace(new SkillWorkspace(createIndexedDbAiRepository()), storage);
  }
  return workspace;
}

export function usePluginCatalog(workspace: PluginWorkspace, internal?: CatalogOptions["internal"]) {
  const catalog = useMemo(() => new CommandCatalog({ internal }), [internal]);
  useEffect(() => workspace.connect(catalog), [workspace, catalog]);
  return catalog;
}
