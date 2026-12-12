// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/client";
import { ExtensionPocLayout } from "../../../src/chat/demo/extension-poc/ExtensionPocLayout";
import {ExtensionPocPage} from "../../../src/chat/demo/extension-poc/ExtensionPocPage";
import { McpAppCard } from "../../../src/chat/demo/extension-poc/McpAppCard";
import { MCP_APP_ACTIVITY_TYPE } from "../../../src/chat/demo/mcpAppActivity";
import { webcrypto } from "node:crypto";
import * as workspaceApi from "../../../src/features/workspaceApi";
import { mockCatalog } from "../../features/plugin-command/workspaceFixture";
import { StrictMode } from "react";
import * as pocRuntime from "../../../src/chat/demo/extension-poc/extensionPocRuntime";
import { chatData } from "../../../src/chat/demo/extension-poc/chatHistory";
import { createMockChatData as createMemoryChatSessionRepository } from "./chatHistoryFixture";
import * as config from "../../../src/features/plugin-command/settings/pluginWorkspace";
type ChatSessionRepository = ReturnType<typeof createMemoryChatSessionRepository>;
function useChatData(data: ChatSessionRepository) {
  for (const key of Object.keys(data) as (keyof ChatSessionRepository)[]) {
    vi.spyOn(chatData, key).mockImplementation(data[key] as never);
  }
}
import { FakeSse } from "./backendSseMock";

beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  window.localStorage.clear();
  useChatData(createMemoryChatSessionRepository());
  mockCatalog();
  vi.spyOn(config, "getPluginWorkspace").mockReturnValue(new config.PluginWorkspace());
  // jsdom has no layout measurements; Tiptap asynchronously scrolls selections.
  const createRange = document.createRange.bind(document);
  vi.spyOn(document, "createRange").mockImplementation(() => {
    const range = createRange();
    range.getClientRects = () => [] as unknown as DOMRectList;
    range.getBoundingClientRect = () => new DOMRect();
    return range;
  });
});
async function renderPage(chatRepository?: ChatSessionRepository) {
  if (chatRepository) useChatData(chatRepository);
  render(<ExtensionPocLayout />);
  await config.getPluginWorkspace().start();
  await screen.findByRole("heading", { name: "发布风险讨论" });
}

function openChatSettings() {
  fireEvent.click(screen.getByRole("button", { name: "聊天设置" }));
  return screen.getByRole("region", { name: "聊天设置" });
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  FakeSse.requests = [];
});

describe("ExtensionPocPage", () => {
  it("discovers MCP tools on demand and sends a structured tool reference", async () => {
    vi.stubGlobal("fetch", FakeSse.fetch((stream) => { stream.message({ event: "completed" }); stream.end(); }));
    await renderPage();
    const list = vi.mocked(workspaceApi.workspaceRequest);
    list.mockClear();
    expect(list).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /全部工具/ }));
    expect(list).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("option", { name: /^选择服务工具/ }));
    const quote = await screen.findByRole("button", { name: /Quote Calculator/ });
    expect(screen.getByRole("button", { name: /Server Clock/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "app_only" })).toBeNull();
    expect(list).toHaveBeenLastCalledWith("/mcp/workspace-tools/tools?revision=1", "GET", undefined, expect.anything());
    fireEvent.click(quote);
    const editor = screen.getByLabelText(/消息输入/);
    expect(editor.textContent).toContain("Quote Calculator");
    expect(FakeSse.requests).toHaveLength(0);
    const question = document.createTextNode(" 计算报价");
    editor.querySelector("[data-command-ref]")!.after(question);
    window.getSelection()?.collapse(question, question.length);
    fireEvent.input(editor);
    await waitFor(() => expect(editor.textContent).toContain("计算报价"));
    fireEvent.click(screen.getByRole("button", { name: "发送 ↑" }));
    await waitFor(() => expect(FakeSse.requests).toHaveLength(2));
    expect(FakeSse.requests[0]?.input).toMatchObject({ parts: [
      { kind: "intent", pluginId: "services", revision: 2, commandId: "choose", args: { toolName: "show_quote_calculator" } },
      { kind: "text", text: " 计算报价" },
    ] });
  });

  it("switches all three views over the same live workflow and folds Think when a tool arrives", async () => {
    vi.stubGlobal("fetch", FakeSse.fetch());
    const runtime = vi.spyOn(pocRuntime, "createExtensionPocRuntime");
    render(<ExtensionPocPage sessionId="extension-poc" />);
    await screen.findByRole("button", { name: "聊天设置" });
    openChatSettings();
    const controller = runtime.mock.results.at(-1)!.value as pocRuntime.ExtensionPocRuntimeController;
    controller.setSecondaryAgentEnabled(false);
    act(() => { controller.queue.enqueue({ text: "Look for updates" }); });
    await waitFor(() => expect(FakeSse.requests).toHaveLength(1));
    const stream = FakeSse.requests[0]!;
    expect(stream.url).toBe("/api/deepseek/chat/stream");
    expect(stream.input).toMatchObject({ message: "Look for updates", context: {}, tools: [] });
    const send = async (event: string, message?: Record<string, unknown>) => {
      await act(async () => stream.message({ event, message, runId: stream.input.runId }));
    };
    await send("thinking_delta", { id: "think-1", content: "Checking the inbox" });
    const think = await screen.findByRole("button", { name: "Thought" });
    expect(think.getAttribute("aria-expanded")).toBe("true");
    await send("mcp_started", { id: "mcp-1", name: "get_server_time", parentToolCallId: "tool-1", arguments: {} });
    const row = await screen.findByRole("list", { name: "Execution status" });
    const firstIcon = within(row).getByRole("listitem");
    expect(firstIcon.textContent).toContain("get_server_timeRunning");
    await send("tool_started", { id: "tool-1", name: "get_server_time", source: "mcp" });
    await waitFor(() => {
      expect(think.getAttribute("aria-expanded")).toBe("false");
      expect(within(row).getAllByRole("listitem")).toEqual([firstIcon]);
    });
    fireEvent.click(screen.getByRole("button", { name: "Single line" }));
    expect(screen.queryByRole("button", { name: "Thought" })).toBeNull();
    expect(within(screen.getByLabelText("Current activity")).getByText("get_server_time")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Expandable list" }));
    const details = screen.getByLabelText("Execution details");
    const call = details.querySelector("details")!;
    expect(details.querySelectorAll("details")).toHaveLength(1);
    call.open = true;
    await send("mcp_result", { id: "mcp-1", parentToolCallId: "tool-1", content: "UTC time", status: "completed" });
    await waitFor(() => expect(within(call).getByText("UTC time")).toBeTruthy());
    expect(within(call).getByText("{}")).toBeTruthy();
    await send("tool_result", { id: "tool-1", content: "UTC time", status: "completed" });
    await send("mcp_app", { id: "tool-1", name: "get_server_time", arguments: {} });
    await waitFor(() => {
      expect(call.querySelector("summary")?.textContent).toContain("get_server_timeCompleted");
      expect(details.querySelectorAll("details")).toHaveLength(1);
      expect(within(details).getAllByText("UTC time")).toHaveLength(1);
    });
    expect(call.open).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Status icons" }));
    const statuses = () => within(screen.getByRole("list", { name: "Execution status" })).getAllByRole("listitem");
    const currentIcon = statuses()[0];
    expect(statuses()).toEqual([currentIcon]);
    expect(currentIcon.textContent).toContain("get_server_timeCompleted");
    await send("tool_started", { id: "tool-2", name: "get_server_time", source: "mcp" });
    await waitFor(() => expect(statuses().map((item) => item.textContent)).toEqual([
      expect.stringContaining("get_server_timeCompleted"), expect.stringContaining("get_server_timeRunning"),
    ]));
    fireEvent.click(screen.getByRole("button", { name: "Expandable list" }));
    expect(screen.getByLabelText("Execution details").querySelectorAll("details")).toHaveLength(2);
    await send("completed");
  });

  it("loads an MCP App resource for a tool outside the old two-app list", async () => {
    vi.stubGlobal("fetch", FakeSse.fetch());
    vi.spyOn(Client.prototype, "connect").mockResolvedValue(undefined);
    vi.spyOn(Client.prototype, "close").mockResolvedValue(undefined);
    const uri = "ui://quote-calculator/index.html";
    const read = vi.spyOn(Client.prototype, "readResource").mockResolvedValue({ contents: [
      { uri, mimeType: "text/html;profile=mcp-app", text: "<!doctype html><html><head></head><body>Quote</body></html>" },
    ] });
    const runtime = vi.spyOn(pocRuntime, "createExtensionPocRuntime");
    render(<ExtensionPocPage sessionId="extension-poc" />);
    await screen.findByRole("button", { name: "聊天设置" });
    const controller = runtime.mock.results.at(-1)!.value as pocRuntime.ExtensionPocRuntimeController;
    controller.setSecondaryAgentEnabled(false);
    act(() => { controller.queue.enqueue({ text: "Open the quote calculator" }); });
    await waitFor(() => expect(FakeSse.requests).toHaveLength(1));
    const stream = FakeSse.requests[0]!;
    await act(async () => {
      stream.message({
        event: "mcp_app",
        runId: stream.input.runId,
        message: {
          id: "quote-1",
          name: "show_quote_calculator",
          arguments: { resourceUri: uri, toolInput: {}, result: { content: [{ type: "text", text: "Ready" }] } },
        },
      });
      stream.message({ event: "completed", runId: stream.input.runId });
    });
    await waitFor(() => expect(read).toHaveBeenCalledWith({ uri }, expect.anything()));
    expect(screen.getByTitle("quote-calculator")).toBeTruthy();
  });

  it("opens and unloads the analytics app from its message card", async () => {
    vi.spyOn(Client.prototype, "connect").mockResolvedValue(undefined);
    vi.spyOn(Client.prototype, "close").mockResolvedValue(undefined);
    const uri = "ui://analytics-dashboard/index.html";
    const read = vi.spyOn(Client.prototype, "readResource").mockResolvedValue({ contents: [
      { uri, mimeType: "text/html;profile=mcp-app", text: "<!doctype html><html><head></head><body>Dashboard</body></html>" },
    ] });
    const { container } = render(<McpAppCard message={{
      id: "analytics-1",
      role: "activity",
      activityType: MCP_APP_ACTIVITY_TYPE,
      content: { resourceUri: uri, toolInput: {}, result: { content: [{ type: "text", text: "Ready" }] } },
    }} />);

    // jsdom exposes the dialog element without its native modal methods.
    const dialog = container.querySelector("dialog")!;
    dialog.showModal = () => { dialog.open = true; };
    dialog.close = () => {
      dialog.open = false;
      fireEvent(dialog, new Event("close"));
    };

    expect(read).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "查看经营看板" }));
    const modal = screen.getByRole("dialog", { name: "经营分析看板" });
    expect(within(modal).getByTitle("经营分析看板")).toBeTruthy();
    await waitFor(() => expect(read).toHaveBeenCalledWith({ uri }, expect.anything()));

    fireEvent.click(within(modal).getByRole("button", { name: "关闭经营分析看板" }));
    expect(screen.queryByRole("dialog", { name: "经营分析看板" })).toBeNull();
    expect(screen.queryByTitle("经营分析看板")).toBeNull();
  });

  it("works with only a sessionId and does not copy old history into a new session on prop changes", async () => {
    const next = await chatData.createSession();
    const view = render(<ExtensionPocPage sessionId="extension-poc"/>);
    await screen.findByRole("heading", {name: "发布风险讨论"});
    view.rerender(<ExtensionPocPage sessionId={next.id}/>);
    await screen.findByText("从下方输入框开始对话。");
    expect(await chatData.getHistory(next.id)).toEqual([]);
    view.rerender(<ExtensionPocPage sessionId="extension-poc"/>);
    await screen.findByRole("heading", {name: "发布风险讨论"});
    expect(await chatData.getHistory("extension-poc")).toHaveLength(4);
    expect(document.querySelectorAll('[aria-label^="聊天："]')).toHaveLength(1);
  });

  it("locates special-character reference IDs only inside its own viewport", async () => {
    const messages = await chatData.getHistory("extension-poc");
    const id = 'assistant:"special]\\id';
    messages[3]!.id = id;
    vi.spyOn(chatData, "getHistory").mockResolvedValue(messages);
    const outside = document.createElement("article");
    outside.dataset.messageId = id;
    outside.scrollIntoView = vi.fn();
    document.body.append(outside);
    try {
      render(<ExtensionPocPage sessionId="extension-poc"/>);
      const region = await screen.findByRole("region", {name: "聊天：发布风险讨论"});
      const target = Array.from(region.querySelectorAll<HTMLElement>("[data-message-id]"))
        .find((element) => element.dataset.messageId === id)!;
      target.scrollIntoView = vi.fn();
      fireEvent.click(within(target).getByRole("button", {name: "Chat from here"}));
      fireEvent.click(screen.getByRole("button", {name: "定位引用的原消息"}));
      expect(target.scrollIntoView).toHaveBeenCalledOnce();
      expect(outside.scrollIntoView).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(target);
    } finally { outside.remove(); }
  });

  it("locates a draft reference inside this chat without sending a request", async () => {
    await renderPage();
    const target = screen.getByRole("region", { name: "聊天：发布风险讨论" })
      .querySelector<HTMLElement>('[data-message-id="history-a-2:assistant"]')!;
    const scrollIntoView = vi.fn();
    target.scrollIntoView = scrollIntoView;
    fireEvent.click(within(target).getByRole("button", { name: "Chat from here" }));
    fireEvent.click(screen.getByRole("button", { name: "定位引用的原消息" }));
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "center", inline: "nearest" });
    expect(document.activeElement).toBe(target);
  });

  it("previews turns and navigates only within the active chat's viewport", async () => {
    const scrollIntoView = vi.fn();
    await renderPage();
    const target = screen.getByRole("region", { name: "聊天：发布风险讨论" })
      .querySelector<HTMLElement>("[data-turn-id]")!;
    target.scrollIntoView = scrollIntoView;
    const rail = screen.getByRole("navigation", { name: "对话轮次导航" });
    const markers = within(rail).getAllByRole("button");
    expect(markers).toHaveLength(2);
    fireEvent.mouseEnter(markers[0]);
    const preview = screen.getByRole("tooltip");
    expect(preview.textContent).toContain("帮我总结一下发布 ID 2131 的风险。");
    expect(preview.textContent).toContain("已确认发布 ID 2131。");
    fireEvent.click(markers[0]);
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "start", inline: "nearest" });
    expect(scrollIntoView.mock.instances[0]).toBe(target);
    fireEvent.mouseLeave(rail);
    expect(screen.queryByRole("tooltip")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "新建对话" }));
    await screen.findByRole("heading", { name: "新对话" });
    expect(screen.queryByRole("navigation", { name: "对话轮次导航" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "发布风险讨论" }));
    await screen.findByRole("heading", { name: "发布风险讨论" });
    expect(await screen.findByRole("navigation", { name: "对话轮次导航" })).toBeTruthy();
  });

  it("carries a versioned skill and fund intent through both queued SSE runs, then restores the exact draft", async () => {
    vi.stubGlobal("fetch", FakeSse.fetch((stream) => {
      stream.message({ event: "completed" });
      stream.end();
    }));
    await renderPage();
    const editor = screen.getByLabelText(/消息输入框/);
    fireEvent.click(screen.getByRole("button", { name: /全部工具/ }));
    fireEvent.click(screen.getByRole("option", { name: /^风险检查/ }));
    const token = editor.querySelector("[data-command-ref]")!;
    const question = document.createTextNode(" 对比 ");
    token.after(question);
    window.getSelection()?.collapse(question, question.length);
    fireEvent.input(editor);
    await waitFor(() => expect(editor.textContent).toContain("对比"));
    fireEvent.click(screen.getByRole("button", { name: /全部工具/ }));
    fireEvent.click(screen.getByRole("option", { name: /^基金筛选/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /基金 A/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /基金 B/ }));
    fireEvent.click(screen.getByRole("button", { name: "加入输入框" }));
    expect(FakeSse.requests).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "发送 ↑" }));
    await waitFor(() => expect(FakeSse.requests).toHaveLength(2));
    for (const { input } of FakeSse.requests) {
      expect(input).toMatchObject({
        submissionId: expect.any(String),
        parts: [
          { kind: "reference", pluginId: "research", revision: 7, commandId: "check", refId: expect.any(String) },
          { kind: "text", text: " 对比 " },
          { kind: "intent", pluginId: "research", revision: 7, commandId: "screen", refId: expect.any(String),
            args: { fundIds: ["F01", "F02"] } },
        ],
      });
      expect(JSON.stringify(input)).not.toMatch(/"value"|"commandDraft"|risk-check|fund-catalog|prepareSubmit/);
    }
    expect(FakeSse.requests[0]!.input).toMatchObject({
      submissionId: FakeSse.requests[1]!.input.submissionId, parts: FakeSse.requests[1]!.input.parts,
    });
    expect(editor.querySelectorAll("[data-command-ref]")).toHaveLength(0);
    fireEvent.click(await screen.findByRole("button", { name: "重新编辑" }));
    expect(editor.querySelectorAll("[data-command-ref]")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: /编辑基金 A/ }));
    expect((screen.getByRole("checkbox", { name: /基金 B/ }) as HTMLInputElement).checked).toBe(true);
    expect(FakeSse.requests).toHaveLength(2);
  });

  it("publishes commands by category and refreshes the current chat", async () => {
    await renderPage();
    fireEvent.click(screen.getByRole("button", { name: "插件管理" }));
    fireEvent.click(screen.getByRole("button", { name: /新建插件/ }));
    fireEvent.change(screen.getByLabelText("插件名称"), { target: { value: "我的组合" } });
    fireEvent.click(screen.getByRole("button", { name: /添加 风险检查/ }));
    fireEvent.click(screen.getByText("风险检查"));
    fireEvent.change(screen.getByLabelText("命令名称"), { target: { value: "合规检查" } });
    fireEvent.change(screen.getByLabelText("搜索别名"), { target: { value: "review, audit" } });
    fireEvent.click(screen.getByRole("button", { name: "其他" }));
    fireEvent.click(screen.getByRole("button", { name: /添加 基金目录/ }));
    fireEvent.click(screen.getByRole("button", { name: "发布" }));
    expect(await screen.findByText(/已发布.*v1/)).toBeTruthy();
    expect(window.localStorage.getItem("chat-runtime.plugin-command.v1")).toBeNull();
    const directory = screen.getByRole("region", { name: "插件管理页面" });
    fireEvent.change(screen.getByRole("searchbox", { name: "搜索插件" }), { target: { value: "合规检查" } });
    expect(within(directory).getByRole("button", { name: "我的组合" })).toBeTruthy();
    expect(within(directory).queryByRole("button", { name: "投研助手" })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "发布风险讨论" }));
    fireEvent.click(screen.getByRole("button", { name: /全部工具/ }));
    expect(screen.getByRole("option", { name: /合规检查 我的组合/ })).toBeTruthy();
    expect(screen.getAllByRole("option", { name: /^基金筛选/ })).toHaveLength(2);
    fireEvent.click(screen.getByRole("option", { name: /合规检查 我的组合/ }));
    expect(screen.getByText("合规检查")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "插件管理" }));
    fireEvent.click(screen.getByRole("button", { name: "停用 我的组合" }));
    await screen.findByRole("button", { name: "启用 我的组合" });
    fireEvent.click(screen.getByRole("button", { name: "发布风险讨论" }));
    fireEvent.click(screen.getByRole("button", { name: /全部工具/ }));
    expect(screen.queryByRole("option", { name: /合规检查/ })).toBeNull();
    expect(document.querySelector("[data-command-ref]")?.hasAttribute("data-invalid")).toBe(true);
  });

  it("protects unpublished plugin changes on navigation", async () => {
    await renderPage();
    fireEvent.click(screen.getByRole("button", { name: "插件管理" }));
    fireEvent.click(screen.getByRole("button", { name: /新建插件/ }));
    fireEvent.change(screen.getByLabelText("插件名称"), { target: { value: "未保存的插件" } });
    expect(screen.getByRole("dialog", { name: "新建插件" })).toBeTruthy();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    for (const name of ["关闭", "发布风险讨论", "新建对话"]) fireEvent.click(screen.getByRole("button", { name }));
    expect((screen.getByLabelText("插件名称") as HTMLInputElement).value).toBe("未保存的插件");
    expect(within(screen.getByRole("region", { name: "聊天历史" })).queryByRole("button", { name: "新对话" })).toBeNull();
    expect(confirm).toHaveBeenCalledTimes(3);
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "发布风险讨论" }));
    expect(screen.getByRole("heading", { name: "发布风险讨论" })).toBeTruthy();
  });

  it("toggles the second Compare agent", async () => {
    await renderPage();
    expect(screen.getByRole("heading", { name: "发布风险讨论" })).toBeTruthy();
    const trigger = screen.getByRole("button", { name: "聊天设置" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    const settings = openChatSettings();
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const secondAgent = within(settings).getByRole("checkbox", { name: /Agent B/ });
    expect((secondAgent as HTMLInputElement).checked).toBe(true);
    fireEvent.click(secondAgent);
    expect((secondAgent as HTMLInputElement).checked).toBe(false);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(trigger);
    expect(screen.queryByRole("region", { name: "聊天设置" })).toBeNull();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

  });

  it("invokes the same host action via / and @ without changing the draft", async () => {
    await renderPage();
    const region = screen.getByRole("region", { name: "聊天：发布风险讨论" });
    const editor = screen.getByLabelText(/消息输入框/);
    fireEvent.input(editor, { target: { textContent: "继续 " } });
    await waitFor(() => expect((screen.getByRole("button", { name: "发送 ↑" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: /内部功能/ }));
    fireEvent.click(screen.getByRole("option", { name: /紧凑模式/ }));
    await screen.findByText("已开启紧凑模式");
    expect(region.dataset.compact).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: /全部工具/ }));
    fireEvent.click(screen.getByRole("option", { name: /紧凑模式/ }));
    await screen.findByText("已关闭紧凑模式");
    expect(region.dataset.compact).toBe("false");
    expect(editor.textContent).toBe("继续 ");
    expect(FakeSse.requests).toHaveLength(0);
  });

  it("keeps an incomplete Skill editable and activates it immediately after publication", async () => {
    await renderPage();
    fireEvent.click(screen.getByRole("button", { name: "插件管理" }));
    fireEvent.click(screen.getByRole("button", { name: "Skill 资源库" }));
    fireEvent.click(screen.getByRole("button", { name: "新建 Skill" }));
    fireEvent.change(screen.getByLabelText("Skill 名称"), { target: { value: "检查清单" } });
    fireEvent.change(screen.getByLabelText("描述"), { target: { value: "列出问题" } });
    fireEvent.click(screen.getByRole("button", { name: "发布" }));
    await screen.findByText(/请填写 Skill 的工作流指令/);
    fireEvent.change(screen.getByLabelText("Skill 工作流指令"), { target: { value: "请列出问题。" } });
    fireEvent.click(screen.getByRole("button", { name: "发布" }));
    await screen.findByText(/已发布.*v1/);
    fireEvent.click(screen.getByRole("button", { name: "发布风险讨论" }));
    fireEvent.click(screen.getByRole("button", { name: /全部工具/ }));
    fireEvent.click(screen.getByRole("option", { name: /检查清单/ }));
    expect(screen.getByLabelText(/消息输入框/).textContent).toContain("检查清单");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps navigation fixed while feature pages replace the right-hand chat view", async () => {
    await renderPage();
    const navigation = screen.getByRole("complementary", { name: "工作台导航" });
    fireEvent.click(within(navigation).getByRole("button", { name: "插件管理" }));
    expect(screen.getByRole("heading", { name: "插件管理" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /全部工具/ })).toBeNull();
    expect(screen.getByRole("region", { name: "聊天历史" })).toBeTruthy();
    expect(within(navigation).queryByRole("button", { name: /自定义/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "发布风险讨论" }));
    expect(screen.queryByRole("region", { name: "插件管理页面" })).toBeNull();
    expect(screen.getByRole("button", { name: /全部工具/ })).toBeTruthy();
  });

  it("preserves the current input and Agent B setting when visiting a feature page", async () => {
    const createRuntime = vi.spyOn(pocRuntime, "createExtensionPocRuntime");
    await renderPage();
    const runtimeCount = createRuntime.mock.calls.length;
    const secondary = within(openChatSettings()).getByRole("checkbox", { name: /Agent B/ });
    fireEvent.click(secondary);
    fireEvent.click(screen.getByRole("button", { name: "聊天设置" }));
    fireEvent.click(screen.getByRole("button", { name: /全部工具/ }));
    fireEvent.click(screen.getByRole("option", { name: /发布风险检查/ }));
    const token = screen.getByText("发布风险检查");
    fireEvent.click(screen.getByRole("button", { name: "插件管理" }));
    fireEvent.click(screen.getByRole("button", { name: "发布风险讨论" }));
    expect(screen.getByText("发布风险检查")).toBe(token);
    expect((within(openChatSettings()).getByRole("checkbox", { name: /Agent B/ }) as HTMLInputElement).checked).toBe(false);
    expect(createRuntime).toHaveBeenCalledTimes(runtimeCount);
  });

  it("loads one conversation by session ID instead of retaining hidden runtimes and drafts", async () => {
    const createRuntime = vi.spyOn(pocRuntime, "createExtensionPocRuntime");
    const repository = createMemoryChatSessionRepository();
    const getHistory = vi.spyOn(repository, "getHistory");
    await renderPage(repository);
    fireEvent.click(screen.getByRole("button", { name: "新建对话" }));
    await screen.findByRole("heading", { name: "新对话" });
    expect(screen.getByText("从下方输入框开始对话。")).toBeTruthy();
    expect(createRuntime.mock.calls.at(-1)?.[0]?.history).toEqual([]);
    const newSessionId = createRuntime.mock.calls.at(-1)?.[0]?.threadId;
    expect(newSessionId).not.toBe("extension-poc");
    expect(createRuntime.mock.results.at(-1)?.value.runtime.getSnapshot().turnIds).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: /全部工具/ }));
    fireEvent.click(screen.getByRole("option", { name: /^投研分析师/ }));
    expect(screen.getByText("投研分析师")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "发布风险讨论" }));
    await screen.findByRole("heading", { name: "发布风险讨论" });
    expect(within(screen.getByRole("region", { name: "聊天：发布风险讨论" }))
      .queryByText("投研分析师")).toBeNull();
    expect(screen.getByRole("heading", { name: "发布风险讨论" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "新对话" }));
    await screen.findByRole("heading", { name: "新对话" });
    expect(screen.queryByText("投研分析师")).toBeNull();
    expect(createRuntime.mock.calls.filter(([options]) => options?.history !== undefined)).toHaveLength(4);
    expect(getHistory.mock.calls.map(([id]) => id)).toEqual([
      "extension-poc", expect.any(String), "extension-poc", newSessionId,
    ]);
    expect(document.querySelectorAll('[aria-label^="聊天："]')).toHaveLength(1);
    expect(createRuntime.mock.results[0]?.value.runtime.getSnapshot().status).toBe("closed");
  });

  it("names a chat after sending and retains its messages when switching histories", async () => {
    // Offline sources verify the UI flow without calling the user's LLM API.
    vi.stubGlobal("fetch", FakeSse.fetch((stream) => {
        const { input } = stream;
        const prefix = input.threadId.endsWith("agent-a") ? "A" : "B";
        const text = input.message;
        const id = `${prefix}-${input.runId}`;
        stream.message({ event: "streaming_started", message: { id } });
        stream.message({ event: "streaming", message: { id, content: `${prefix} answer: ${text}` } });
        stream.message({ event: "streaming_completed", message: { id } });
        stream.message({ event: "completed" });
        stream.end();
    }));
    await renderPage();
    fireEvent.click(screen.getByRole("button", { name: "新建对话" }));
    await screen.findByRole("heading", { name: "新对话" });
    const editor = within(screen.getByRole("region", { name: "聊天：新对话" }))
      .getByLabelText(/消息输入框/);
    fireEvent.input(editor, { target: { textContent: "帮我检查发布风险" } });
    await waitFor(() => expect((screen.getByRole("button", { name: "发送 ↑" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "发送 ↑" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "帮我检查发布风险" })).toBeTruthy());
    await waitFor(() => expect(screen.getByText("A answer: 帮我检查发布风险")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "发布风险讨论" }));
    await screen.findByRole("heading", { name: "发布风险讨论" });
    expect(within(screen.getByRole("region", { name: "聊天：发布风险讨论" }))
      .queryByText("A answer: 帮我检查发布风险")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "帮我检查发布风险" }));
    await screen.findByText("A answer: 帮我检查发布风险");
    expect(screen.queryByText("B answer: 帮我检查发布风险")).toBeNull();
    expect(document.querySelectorAll("article[data-turn-id]")).toHaveLength(1);
  });
  it("loads Skill content under StrictMode and keeps unsaved edits across feature navigation", async () => {
    const createRuntime = vi.spyOn(pocRuntime, "createExtensionPocRuntime");
    render(<StrictMode><ExtensionPocLayout /></StrictMode>);
    await config.getPluginWorkspace().start();
    await screen.findByRole("heading", { name: "发布风险讨论" });
    fireEvent.click(screen.getByRole("button", { name: "插件管理" }));
    fireEvent.click(screen.getByRole("button", { name: "Skill 资源库" }));
    fireEvent.click(screen.getByRole("button", { name: "发布风险检查" }));
    await screen.findByRole("heading", { name: "风险清单" });
    fireEvent.click(screen.getByRole("button", { name: "关闭" }));
    fireEvent.click(screen.getByRole("button", { name: "新建 Skill" }));
    fireEvent.change(screen.getByLabelText("Skill 名称"), { target: { value: "未保存的名称" } });
    fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
    fireEvent.click(screen.getByRole("button", { name: "发布风险讨论" }));
    fireEvent.click(screen.getByRole("button", { name: "插件管理" }));
    fireEvent.click(screen.getByRole("button", { name: "未保存的名称" }));
    expect((screen.getByLabelText("Skill 名称") as HTMLInputElement).value).toBe("未保存的名称");
    expect(createRuntime.mock.results.at(-1)?.value.runtime.getSnapshot().status).not.toBe("closed");
  });

  it("ignores a stale history response without hydrating the wrong session", async () => {
    const repository = createMemoryChatSessionRepository();
    const getHistory = repository.getHistory;
    const originalHistory = await getHistory("extension-poc");
    let resolve!: (history: typeof originalHistory) => void;
    const delayed = new Promise<typeof originalHistory>((done) => { resolve = done; });
    vi.spyOn(repository, "getHistory").mockImplementation((id) => id === "extension-poc" ? delayed : getHistory(id));
    const create = vi.spyOn(pocRuntime, "createExtensionPocRuntime");
    useChatData(repository);
    render(<ExtensionPocLayout />);
    await screen.findByRole("button", { name: "发布风险讨论" });
    expect(create.mock.calls.filter(([options]) => options?.history !== undefined)).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "新建对话" }));
    await screen.findByRole("heading", { name: "新对话" });
    await act(async () => resolve(originalHistory));
    expect(screen.getByRole("heading", { name: "新对话" })).toBeTruthy();
    expect(create.mock.calls.filter(([options]) => options?.history !== undefined)).toHaveLength(1);
    expect(document.querySelectorAll('[aria-label^="聊天："]')).toHaveLength(1);
  });

  it("reports history loading errors without overwriting stored data and retries", async () => {
    const repository = createMemoryChatSessionRepository();
    vi.spyOn(repository, "getHistory").mockRejectedValueOnce(new Error("Offline"));
    const create = vi.spyOn(pocRuntime, "createExtensionPocRuntime");
    useChatData(repository);
    render(<ExtensionPocLayout />);
    await screen.findByRole("alert");
    expect(screen.getByRole("alert").textContent).toContain("Offline");
    expect(create.mock.calls.filter(([options]) => options?.history !== undefined)).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "重试加载" }));
    await screen.findByRole("heading", { name: "发布风险讨论" });
    expect(create.mock.calls.filter(([options]) => options?.history !== undefined)).toHaveLength(1);
  });
});
