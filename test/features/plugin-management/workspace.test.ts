// @vitest-environment jsdom
import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockCatalog } from "./workspaceFixture";
import {
  CommandCatalog, prepareSubmission, toCommandRequest, type CommandDraft, type PluginManifest,
} from "../../../src/features/plugin-command";
import { PluginWorkspace, getPluginWorkspace } from "../../../src/features/plugin-management";
import { research, fundBinding } from "../../../src/chat/demo/extension-poc/plugins/research";
import { pocResources } from "../../../src/chat/demo/extension-poc/plugins/resources";
import { bindingsFor } from "../../../src/features/plugin-management/plugins/providers";

beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  localStorage.clear();
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

async function setup() {
  const server = mockCatalog();
  const workspace = new PluginWorkspace(pocResources);
  const catalog = new CommandCatalog();
  const disconnect = workspace.connect(catalog);
  await workspace.start();
  return { workspace, catalog, server, disconnect };
}

const local: PluginManifest = {
  id: "plugin:sample", name: "工作组", revision: 0,
  resources: { risk: research.resources.risk!, funds: research.resources.funds! },
  commands: [
    { id: "local1", resource: "risk", name: "我的检查", aliases: ["myrisk"], select: "reference", submit: "reference" },
    { id: "local2", resource: "funds", name: "我的基金", select: "picker", editable: true, submit: "prepare" },
  ],
};

describe("installed plugins", () => {
  it("retains trusted presentation when a command switches to text without forwarding its submit handler", () => {
    const display = { referenceClassName: "fund", ReferenceContent: () => null };
    const manifest: PluginManifest = {
      ...local, revision: 1,
      commands: [
        { id: "risk", name: "风险", resource: "risk", select: "reference", submit: "text" },
        { id: "fund", name: "基金", resource: "funds", select: "picker", submit: "text" },
      ],
    };
    const bindings = bindingsFor(manifest, [
      { name: "检查", resource: local.resources.risk!, template: { select: "reference", submit: "reference" }, binding: display },
      { name: "基金", resource: local.resources.funds!, template: { select: "picker", submit: "prepare" },
        binding: { ...fundBinding, ...display } },
    ]);
    expect(bindings.risk).toEqual(display);
    expect(bindings.fund).toMatchObject({ ...display, Picker: fundBinding.Picker, pickerPresentation: fundBinding.pickerPresentation });
    expect(bindings.fund?.prepareSubmit).toBeUndefined();
    expect(() => new CommandCatalog().register(manifest, bindings)).not.toThrow();
  });

  it("isolates trusted action bindings even when two hosts use the same resource ID", () => {
    const resource = { type: "action", target: "example" };
    const plugin: PluginManifest = {
      id: "example", name: "Example", revision: 1, resources: { item: resource },
      commands: [{ id: "run", name: "Run", resource: "item", select: "action" }],
    };
    const presets = (name: string) => [{ name, resource, template: { select: "action" as const }, binding: { run: () => name } }];
    const first = presets("one");
    const handlers = (items: typeof first) => getPluginWorkspace(items).trial(plugin).search({ trigger: "@" })[0]!.binding;
    expect(getPluginWorkspace(first)).toBe(getPluginWorkspace(first));
    expect(getPluginWorkspace().options()).toEqual([]);
    expect(() => getPluginWorkspace().trial(plugin)).toThrow(/does not support/);
    expect(handlers(first).run).toBe(first[0]!.binding.run);
    expect(handlers(presets("two")).run).not.toBe(first[0]!.binding.run);
  });

  it("publishes, pins, reloads and disables only the relevant plugin across independent hosts", async () => {
    const { workspace, catalog, disconnect } = await setup();
    const skill = catalog.search({ trigger: "@", query: "发布风险检查" })[0]!;
    const first = await workspace.publish(local);
    expect(first.revision).toBe(1);
    const custom = catalog.search({ trigger: "@", query: "myrisk" })[0]!;
    expect(custom).toMatchObject({ pluginId: local.id, revision: 1 });
    const other = new CommandCatalog();
    const nextWorkspace = new PluginWorkspace(pocResources);
    const end = nextWorkspace.connect(other);
    await nextWorkspace.start();
    expect(other.require(custom).pluginName).toBe("工作组");
    end();
    expect(other.find(custom)).toBeUndefined();
    expect(catalog.find(skill)).toBe(skill);
    await expect(workspace.publish({ ...first, commands: [{ ...first.commands[0]!, resource: "missing" }] })).rejects.toThrow();
    expect(catalog.find(custom)).toBe(custom);
    const next = await workspace.publish({ ...first, name: "更新" });
    await expect(workspace.publish(first)).rejects.toThrow(/版本/);
    expect(catalog.find(custom)).toBeUndefined();
    const key = { ...custom, revision: next.revision };
    expect(catalog.find(key)?.pluginName).toBe("更新");
    await workspace.setEnabled("plugins", next, false);
    expect(catalog.find(key)).toBeUndefined();
    await workspace.setEnabled("plugins", next, true);
    expect(catalog.require(key).pluginName).toBe("更新");
    await workspace.remove("plugins", next);
    expect(catalog.find(key)).toBeUndefined();
    expect(catalog.find(skill)).toBe(skill);
    disconnect();
    expect(catalog.search({ trigger: "@" })).toEqual([]);
  });

  it("keeps alias identity in the draft and resolves only explicit resources for the service", async () => {
    const { workspace, catalog } = await setup();
    const { id, revision } = await workspace.publish(local);
    const draft: CommandDraft = [
      { kind: "ref", refId: "a", pluginId: id, revision, commandId: "local1", label: "我的检查", value: null },
      { kind: "text", text: "对比" },
      { kind: "ref", refId: "b", pluginId: id, revision, commandId: "local2", label: "基金 C", value: { ids: ["F03"] } },
    ];
    const prepared = await prepareSubmission(catalog, draft, new AbortController().signal);
    const request = toCommandRequest(catalog, prepared);
    expect(request?.parts).toMatchObject([
      { kind: "reference", refId: "a", pluginId: id, commandId: "local1", revision },
      { kind: "text", text: "对比" },
      { kind: "intent", refId: "b", pluginId: id, commandId: "local2", revision, args: { fundIds: ["F03"] } },
    ]);
    expect(prepared.parts[0]).toMatchObject({ pluginId: id, commandId: "local1" });
    expect(toCommandRequest(catalog, { ...prepared, parts: [{ kind: "text", text: "对比" }] })).toBeUndefined();
  });

  it("uses server metadata and sends only a Skill identity without loading the file package", async () => {
    const { server, catalog } = await setup();
    const entry = catalog.search({ trigger: "@", query: "发布风险检查" })[0]!;
    const draft: CommandDraft = [
      { kind: "ref", refId: "a", pluginId: entry.pluginId, revision: entry.revision, commandId: entry.commandId, label: entry.command.name, value: null },
      { kind: "text", text: "分析" },
    ];
    const data = await prepareSubmission(catalog, draft, new AbortController().signal);
    expect(server.request.mock.calls).toEqual([["/catalog"]]);
    expect(data.parts[0]).toMatchObject({ pluginId: "skill:release-skill", commandId: "use", revision: 1 });
    expect(JSON.stringify(data)).not.toContain("风险清单");
    expect(localStorage.length).toBe(0);
  });

  it("does not activate a malformed publication or trust arbitrary network addresses", async () => {
    const unsupported = {
      ...local, revision: 1, resources: { funds: { type: "mcp", target: "https://untrusted.invalid" } },
      commands: [local.commands[1]!],
    };
    expect(() => bindingsFor(unsupported)).toThrow();
    const { workspace, catalog, server } = await setup();
    server.plugins.push({ manifest: unsupported, enabled: true, system: false });
    await workspace.refresh();
    expect(workspace.getSnapshot().plugins.at(-1)?.unavailable).toBeTruthy();
    expect(catalog.search({ trigger: "@", query: "我的基金" })).toEqual([]);
  });

  it("preserves newer publication results if a stale catalog refresh finishes later", async () => {
    const { workspace, server } = await setup();
    let done!: (data: unknown) => void;
    server.request.mockImplementationOnce(() => new Promise((resolve) => { done = resolve; }));
    const pending = workspace.refresh();
    await workspace.publish(local);
    done({ plugins: [], skills: [] });
    await pending;
    expect(workspace.getSnapshot().plugins.some((item) => item.manifest.id === local.id)).toBe(true);
  });
});
