import { createReference } from "../src/features/plugin-command/catalog";
import { reply } from "./reply";
import { seedResources } from "./resources";
import { TaskChats } from "./taskChat";
import { TaskBook } from "./schedule";
import { chatData } from "../src/chat/demo/extension-poc/chatHistory";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { pocResources } from "../src/chat/demo/extension-poc/plugins/resources";
import { CommandCatalog, prepareSubmission } from "../src/features/plugin-command";
import { PluginWorkspace } from "../src/features/plugin-management/settings/pluginWorkspace";
import { stockCommands } from "../src/features/stocks/commands";
import { seedHistory } from "./history";
import { createDemoFetch } from "./transport";

const network = vi.fn<typeof fetch>();
const request = (path: string, body?: unknown) => fetch("/__demo/workspace/" + path,
  body ? { method: "PUT", body: JSON.stringify(body) } : undefined);

beforeEach(() => {
  vi.stubGlobal("location", new URL("file:///D:/demo/index.html"));
  vi.stubEnv("VITE_APP_BASE_API", "/__demo");
  vi.stubGlobal("fetch", createDemoFetch(network));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  expect(network).not.toHaveBeenCalled();
});

it("resolves every history chip through the real registry and prepares the original message", async () => {
  const workspace = new PluginWorkspace(pocResources);
  await workspace.start();
  expect(workspace.getSnapshot().error).toBeUndefined();
  const catalog = new CommandCatalog();
  catalog.register(stockCommands.manifest, stockCommands.bindings);
  const disconnect = workspace.connect(catalog);
  for (const { messages } of seedHistory()) {
    for (const message of messages.filter(m => m.commandDraft)) {
      const result = await prepareSubmission(catalog, message.commandDraft!, new AbortController().signal);
      expect(result.text).toBe(message.content);
    }
  }
  await workspace.setEnabled("plugins", { id: "services", revision: 1 }, false);
  expect(catalog.find({ pluginId: "services", commandId: "metrics", revision: 1 })).toBeUndefined();
  disconnect();
});

it("selects tools and skills within the referenced scope and preserves manual selection", async () => {
  const workspace = new PluginWorkspace(pocResources);
  await workspace.start();
  const catalog = new CommandCatalog();
  const disconnect = workspace.connect(catalog);
  const store = seedResources();
  const ask = async (query: string, text: string) => {
    const entry = catalog.search({ trigger: "@", query })[0]!;
    const draft = [{ kind: "ref" as const, ...createReference(entry, "r1") }, { kind: "text" as const, text }];
    const { parts, text: message } = await prepareSubmission(catalog, draft, new AbortController().signal);
    return reply({ runId: "auto", threadId: "main", message, parts }, store);
  };
  expect((await ask("经营分析", "整理订单月报")).content).toContain("经营月报");
  expect((await ask("经营分析", "查询工单")).calls.map(t => t.name)).toEqual(["ticket_stats"]);
  expect((await ask("经营分析", "基金")).calls).toEqual([]);
  expect((await ask("投研助手", "对比股票成交量和基金净值")).calls).toHaveLength(2);
  const support = await ask("服务质量助手", "整理客服周报和经营月报");
  expect(support.content).toContain("客服周报");
  expect(support.content).not.toContain("经营月报");
  expect(support.calls.map(t => t.name)).toEqual(["ticket_stats"]);
  const auto = catalog.search({ trigger: "@" }).filter(e => e.pluginId.startsWith("auto:"));
  expect(auto.length).toBeGreaterThan(0);
  expect(auto.every(e => e.pluginId.startsWith("auto:plugin:"))).toBe(true);
  expect(catalog.search({ trigger: "@", query: "行情数据" }).some(e => e.command.select === "picker")).toBe(true);
  expect(catalog.search({ trigger: "/", query: "全部" })).toEqual([]);
  await workspace.setEnabled("plugins", { id: "services", revision: 1 }, false);
  expect(catalog.search({ trigger: "@", query: "经营分析" })).toEqual([]);
  disconnect();
});

it("keeps versioned Skill packages and discovers MCP tools without contacting their URLs", async () => {
  const workspace = new PluginWorkspace(pocResources);
  const skill = { id: "channel-review", revision: 1 };
  const model = await workspace.loadSkill(skill);
  expect(model.bundle.files.map(f => f.path)).toContain("references/guide.md");
  const head = await workspace.publishSkill(skill, { ...model, displayName: "新版月报" });
  expect((await workspace.loadSkill(head)).displayName).toBe("新版月报");
  expect((await workspace.loadSkill(skill)).displayName).toBe("经营月报");
  const published = await (await request("mcp/markets/tools?revision=1")).json();
  const tested = await fetch("/__demo/workspace/mcp/test", {
    method: "POST", body: JSON.stringify({ url: "https://markets.example.invalid/mcp" }),
  });
  expect(await tested.json()).toEqual(published);
  expect(published).toContainEqual(expect.objectContaining({ name: "stock_volume" }));
});

it("isolates sessions, rejects stale saves and starts each page with fresh data", async () => {
  const sessions = await (await request("sessions")).json();
  const body = { revision: 1, messages: [] };
  expect((await request("sessions/sales/messages", body)).ok).toBe(true);
  expect((await request("sessions/sales/messages", body)).status).toBe(409);
  expect((await (await request("sessions/funds/messages")).json()).messages).toHaveLength(2);
  vi.stubGlobal("fetch", createDemoFetch(network));
  expect(await (await request("sessions")).json()).toEqual(sessions);
  expect((await (await request("sessions/sales/messages")).json()).messages).toHaveLength(4);
});

it("streams the selected tool and stops when the chat is cancelled", async () => {
  const controller = new AbortController();
  const result = await fetch("/__demo/chat", {
    method: "POST", signal: controller.signal,
    body: JSON.stringify({ runId: "test", threadId: "sales:agent-a", message: "Analyze",
      parts: [{ kind: "intent", args: { toolName: "ticket_stats" } }] }),
  });
  const reader = result.body!.pipeThrough(new TextDecoderStream()).getReader();
  const frames = [];
  for (let i = 0; i < 4; i++) { frames.push((await reader.read()).value); }
  controller.abort();
  expect(frames.join("")).toContain("工单统计");
  expect((await reader.read()).done).toBe(true);
});

it("reopens a task in one normal session, preserving follow-ups and each run", async () => {
  const chats = new TaskChats();
  const book = new TaskBook();
  const task = book.add({ title: "汇总订单", time: "09:00" });
  const { id } = await chats.open(task);
  const first = await chatData.getHistory(id);
  await chatData.saveHistory(id, [...first, { id: "follow", role: "user", content: "再展开" }]);
  book.change(task.id, "run");
  const latest = book.snapshot()[0];
  expect(await chats.open(latest)).toEqual({ id, reload: true });
  expect(await chats.open(latest)).toEqual({ id, reload: false });
  const history = await chatData.getHistory(id);
  expect(history.map(m => m.id)).toContain("follow");
  expect(history.filter(m => String(m.content).includes("1,240"))).toHaveLength(1);
  expect((await chatData.listSessions()).filter(s => s.title === task.title)).toHaveLength(1);
});
