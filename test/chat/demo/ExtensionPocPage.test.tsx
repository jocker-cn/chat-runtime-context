// @vitest-environment jsdom
import type { Editor } from "@tiptap/core";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/client";
import { ExtensionPocLayout } from "../../../src/chat/demo/extension-poc/ExtensionPocLayout";
import {ExtensionPocPage} from "../../../src/chat/demo/extension-poc/ExtensionPocPage";
import { McpAppCard } from "../../../src/chat/demo/extension-poc/McpAppCard";
import { MCP_APP_ACTIVITY_TYPE } from "../../../src/chat/demo/mcpAppActivity";
import { webcrypto } from "node:crypto";
import * as workspaceApi from "../../../src/features/workspaceApi";
import { mockCatalog } from "../../features/plugin-management/workspaceFixture";
import { StrictMode } from "react";
import * as pocRuntime from "../../../src/chat/demo/extension-poc/extensionPocRuntime";
import { WorkbenchStore, type WorkerRequest } from "../../../src/features/workbench";
import { processChart, type ChartTask } from "../../../src/features/message-chart/chartTask";
import { chatData } from "../../../src/chat/demo/extension-poc/chatHistory";
import { createReleaseRiskHistory } from "../../../src/chat/demo/releaseRiskHistory";
import { createMockChatData as createMemoryChatSessionRepository } from "./chatHistoryFixture";
import { pocResources } from "../../../src/chat/demo/extension-poc/plugins/resources";
import * as config from "../../../src/features/plugin-management/settings/pluginWorkspace";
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
  vi.spyOn(config, "getPluginWorkspace").mockReturnValue(new config.PluginWorkspace(pocResources));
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
  await screen.findByRole("textbox", { name: "Message" });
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
    fireEvent.click(screen.getByRole("button", { name: /All tools/ }));
    expect(list).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("option", { name: /^选择服务工具/ }));
    const quote = await screen.findByRole("button", { name: /Quote Calculator/ });
    expect(screen.getByRole("button", { name: /Server Clock/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "app_only" })).toBeNull();
    expect(list).toHaveBeenLastCalledWith("/mcp/workspace-tools/tools?revision=1", "GET", undefined, expect.anything());
    fireEvent.click(quote);
    const editor = screen.getByRole("textbox", { name: "Message" });
    await waitFor(() => expect(editor.textContent).toContain("Quote Calculator"));
    expect(FakeSse.requests).toHaveLength(0);
    const question = document.createTextNode(" 计算报价");
    editor.querySelector("[data-command-atom]")!.after(question);
    window.getSelection()?.collapse(question, question.length);
    fireEvent.input(editor);
    await waitFor(() => expect(editor.textContent).toContain("计算报价"));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(FakeSse.requests).toHaveLength(2));
    expect(FakeSse.requests[0]?.input).toMatchObject({ parts: [
      { kind: "intent", pluginId: "services", revision: 2, commandId: "choose", args: { toolName: "show_quote_calculator" } },
      { kind: "text", text: " 计算报价" },
    ] });
    const sent = (await screen.findByRole("button", { name: "重新编辑" })).closest("article")!;
    expect(sent.querySelector("[data-command-ref]")?.textContent).toBe("Quote Calculator");
    expect(sent.textContent).toContain("Quote Calculator 计算报价");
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
    const editor = screen.getByRole("textbox", { name: "Message" });
    fireEvent.click(screen.getByRole("button", { name: /All tools/ }));
    fireEvent.click(screen.getByRole("option", { name: /^风险检查/ }));
    const token = editor.querySelector("[data-command-atom]")!;
    const question = document.createTextNode(" 对比 ");
    token.after(question);
    window.getSelection()?.collapse(question, question.length);
    fireEvent.input(editor);
    await waitFor(() => expect(editor.textContent).toContain("对比"));
    fireEvent.click(screen.getByRole("button", { name: /All tools/ }));
    fireEvent.click(screen.getByRole("option", { name: /^基金筛选/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /基金 A/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /基金 B/ }));
    fireEvent.click(screen.getByRole("button", { name: "加入输入框" }));
    expect(FakeSse.requests).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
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
      expect(JSON.stringify(input)).not.toMatch(/"value"|"commandDraft"|risk-check|fund-catalog|prepareSubmit|groupId/);
    }
    expect(FakeSse.requests[0]!.input).toMatchObject({
      submissionId: FakeSse.requests[1]!.input.submissionId, parts: FakeSse.requests[1]!.input.parts,
    });
    expect(editor.querySelectorAll("[data-command-ref]")).toHaveLength(0);
    const edit = await screen.findByRole("button", { name: "重新编辑" });
    const card = edit.closest("article")!;
    expect(Array.from(card.querySelectorAll("[data-command-ref]"), (chip) => chip.textContent))
      .toEqual(["风险检查", "基金 A、基金 B"]);
    expect(card.textContent).toContain("风险检查 对比 基金 A、基金 B");
    expect(card.querySelector("[data-edit-ref], [data-remove-ref]")).toBeNull();
    fireEvent.click(edit);
    await waitFor(() => expect(editor.querySelectorAll("[data-command-ref]")).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: /Edit 基金 A/ }));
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
    fireEvent.click(screen.getByRole("button", { name: /All tools/ }));
    expect(screen.getByRole("option", { name: /合规检查 我的组合/ })).toBeTruthy();
    expect(screen.getAllByRole("option", { name: /^基金筛选/ })).toHaveLength(2);
    fireEvent.click(screen.getByRole("option", { name: /合规检查 我的组合/ }));
    expect(await screen.findByText("合规检查")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "插件管理" }));
    fireEvent.click(screen.getByRole("button", { name: "停用 我的组合" }));
    await screen.findByRole("button", { name: "启用 我的组合" });
    fireEvent.click(screen.getByRole("button", { name: "发布风险讨论" }));
    fireEvent.click(screen.getByRole("button", { name: /All tools/ }));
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

  it("appends screened text from the tools menu and sends stock chips as literal codes to both agents", async () => {
    vi.stubGlobal("fetch", FakeSse.fetch((stream) => {
      stream.message({ event: "completed" });
      stream.end();
    }));
    await renderPage();
    const editor = screen.getByRole("textbox", { name: "Message" });
    const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
    fireEvent.input(editor, { target: { textContent: "选股" } });
    await waitFor(() => expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(false));
    click(/All tools/);
    fireEvent.click(screen.getByRole("option", { name: /^Stock Screener/ }));
    click("均线");
    const option = screen.getByRole("button", { name: "股价站上5日线" });
    expect(option.closest("[data-picker-overlay]")).toBeTruthy();
    expect(option.closest("[data-conditions]")).toBeNull();
    fireEvent.keyDown(option, { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "均线" }));
    click("均线");
    click("股价站上5日线");
    click("量比");
    click("1~3");
    const preview = screen.getByLabelText("选股问句预览") as HTMLTextAreaElement;
    expect(preview.value).toBe("股价站上5日线，量比大于等于1小于等于3");
    expect(editor.textContent).toBe("选股");
    fireEvent.change(preview, { target: { value: preview.value + "，非ST" } });
    click("量比");
    click("大于5");
    click("确认");
    const prompt = "选股 股价站上5日线，量比大于5，非ST";
    expect(editor.textContent).toBe(prompt);
    expect(editor.querySelector("[data-command-ref]")).toBeNull();
    click(/All tools/);
    fireEvent.click(screen.getByRole("option", { name: /^Stock list/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /平安银行/ }));
    await waitFor(() => expect(editor.textContent).toBe(prompt + "[平安银行....000001] "));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "600519" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /贵州茅台/ }));
    await waitFor(() => expect(editor.textContent).toBe(prompt + "[平安银行....000001] [贵州茅台....600519] "));
    expect(screen.getByRole("dialog")).toBeTruthy();
    click("确认");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(editor.querySelectorAll("[data-command-ref] svg")).toHaveLength(2);
    expect(FakeSse.requests).toHaveLength(0);
    click("Send");
    await waitFor(() => expect(FakeSse.requests).toHaveLength(2));
    for (const { input } of FakeSse.requests) {
      expect(input.message).toBe(prompt + "[stock:000001] [stock:600519]");
      expect(input.parts).toBeUndefined();
      expect(JSON.stringify(input)).not.toMatch(/平安银行|贵州茅台|commandDraft|suffixOf/);
    }
    const edit = await screen.findByRole("button", { name: "重新编辑" });
    const card = edit.closest("article")!;
    expect(card.textContent).toContain(prompt + "[平安银行....000001] [贵州茅台....600519]");
    expect(card.textContent).not.toContain("[stock:");
    expect(card.querySelectorAll("[data-command-ref] svg")).toHaveLength(2);
    expect(card.querySelector("[data-edit-ref], [data-remove-ref]")).toBeNull();
    fireEvent.click(edit);
    await waitFor(() => expect(editor.querySelectorAll("[data-command-ref]")).toHaveLength(2));
    const { editor: instance } = editor as HTMLElement & { editor: Editor };
    act(() => { instance.commands.setTextSelection(prompt.length + 2); });
    fireEvent.keyDown(editor, { key: "Backspace", code: "Backspace", keyCode: 8 });
    expect(editor.textContent).toBe(prompt + "[贵州茅台....600519] ");
    expect(editor.textContent).not.toContain("000001");
    expect(card.textContent).toContain("[平安银行....000001]");
    fireEvent.click(await screen.findByRole("button", { name: /Edit .*600519/ }));
    expect(screen.getByRole("checkbox", { name: /600519/, checked: true })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: /000001/, checked: false })).toBeTruthy();
  });

  it("replays saved reference labels and line breaks without resolving plugins or parsing plain text", async () => {
    const data = createMemoryChatSessionRepository();
    await data.saveHistory("extension-poc", [
      { id: "plain", role: "user", content: "手写 [stock:600519]" },
      { id: "saved", role: "user", content: "原文 [stock:000001] [旧工具]", commandDraft: [
        { kind: "text", text: "原文\n" },
        { kind: "ref", refId: "one", pluginId: "stocks", revision: 1, commandId: "list",
          label: "[平安银行....000001]", value: "000001" },
        { kind: "text", text: "  " },
        { kind: "ref", refId: "two", pluginId: "retired", revision: 1, commandId: "tool",
          label: "旧工具", value: null },
      ] },
    ]);
    await renderPage(data);
    const plain = (await screen.findByText("手写 [stock:600519]")).closest("article")!;
    expect(plain.querySelector("[data-command-ref]")).toBeNull();
    const saved = screen.getByText("旧工具").closest("article")!;
    expect(saved.textContent).toContain("原文\n[平安银行....000001]  旧工具");
    expect(saved.querySelectorAll("[data-command-ref]")).toHaveLength(2);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(FakeSse.requests).toHaveLength(0);
  });

  it("uses menu icons for File and both stock tools in the internal command menu", async () => {
    await renderPage();
    const input = screen.getByRole("textbox", { name: "Message" }) as HTMLElement & { editor: Editor };
    act(() => { input.editor.commands.insertContent("/"); });
    for (const name of [/^File /, /^Stock Screener /, /^Stock list /]) {
      const option = screen.getByRole("option", { name });
      expect(option.querySelector('[aria-hidden="true"] svg')).toBeTruthy();
    }
  });

  it("opens the local File tool from @ and + and keeps the previews out of both agents' requests", async () => {
    vi.stubGlobal("fetch", FakeSse.fetch(stream => {
      stream.message({ event: "completed" });
      stream.end();
    }));
    await renderPage();
    const editor = screen.getByRole("textbox", { name: "Message" }) as HTMLElement & { editor: Editor };
    const input = screen.getByLabelText("Choose local files") as HTMLInputElement;
    const open = vi.spyOn(input, "click");
    const send = screen.getByRole("button", { name: "Send" }) as HTMLButtonElement;
    expect(input.type).toBe("file");
    expect(input.multiple).toBe(true);
    expect((screen.getByRole("button", { name: "Voice input" }) as HTMLButtonElement).disabled).toBe(true);
    act(() => { editor.editor.commands.insertContent("@file"); });
    expect(screen.getByRole("option", { name: /^File / }).querySelector("svg")).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole("option", { name: /^File / })); });
    expect(open).toHaveBeenCalledOnce();
    expect(editor.textContent).toBe("");
    const attachment = new File(["private content"], "notes.txt", { type: "text/plain" });
    fireEvent.change(input, { target: { files: [attachment] } });
    expect(screen.getByText("notes.txt").closest('[data-composer-slot="editorTop"]')).toBeTruthy();
    expect(send.disabled).toBe(true);
    expect(FakeSse.requests).toHaveLength(0);
    act(() => { editor.editor.commands.insertContent("Text only"); });
    fireEvent.click(screen.getByRole("button", { name: /All tools/ }));
    await act(async () => { fireEvent.click(screen.getByRole("option", { name: /^File / })); });
    expect(open).toHaveBeenCalledTimes(2);
    fireEvent.change(input, { target: { files: [new File(["pdf"], "report.pdf")] } });
    fireEvent.click(screen.getByRole("button", { name: "Remove notes.txt" }));
    expect(screen.queryByText("notes.txt")).toBeNull();
    expect(screen.getByText("report.pdf")).toBeTruthy();
    expect(screen.queryByText("Executed File")).toBeNull();
    expect(editor.textContent).toBe("Text only");
    fireEvent.click(send);
    await waitFor(() => expect(FakeSse.requests).toHaveLength(2));
    for (const request of FakeSse.requests) {
      expect(request.input.message).toBe("Text only");
      expect(JSON.stringify(request.input)).not.toMatch(/notes\.txt|private content|report\.pdf|chat\.files|blob:/);
    }
    expect(screen.queryByRole("group", { name: "File previews" })).toBeNull();
  });

  it("releases image previews on removal, decode failure and session change", async () => {
    const create = vi.fn((file: File) => `blob:${file.name}`);
    const revoke = vi.fn();
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = create;
      static revokeObjectURL = revoke;
    });
    await renderPage();
    const input = screen.getByLabelText("Choose local files");
    const files = ["one.png", "broken.png", "two.png"].map(name => new File(["img"], name, { type: "image/png" }));
    fireEvent.change(input, { target: { files } });
    expect(screen.getByRole("img", { name: "one.png" }).getAttribute("src")).toBe("blob:one.png");
    expect(create).toHaveBeenCalledTimes(3);
    fireEvent.click(screen.getByRole("button", { name: "Remove one.png" }));
    expect(revoke).toHaveBeenCalledWith("blob:one.png");
    fireEvent.error(screen.getByRole("img", { name: "broken.png" }));
    expect(screen.getByText("broken.png")).toBeTruthy();
    expect(revoke).toHaveBeenCalledWith("blob:broken.png");
    expect(revoke).not.toHaveBeenCalledWith("blob:two.png");
    fireEvent.click(screen.getByRole("button", { name: "图表示例" }));
    expect(revoke).toHaveBeenCalledWith("blob:two.png");
    expect(screen.queryByRole("group", { name: "File previews" })).toBeNull();
    expect(FakeSse.requests).toHaveLength(0);
  });

  it("invokes the same host action via / and @ without changing the draft", async () => {
    await renderPage();
    const region = screen.getByRole("region", { name: "聊天：发布风险讨论" });
    const editor = screen.getByRole("textbox", { name: "Message" });
    fireEvent.input(editor, { target: { textContent: "继续 " } });
    await waitFor(() => expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(false));
    const { editor: instance } = editor as HTMLElement & { editor: Editor };
    act(() => { instance.chain().setTextSelection(instance.state.doc.content.size - 1).insertContent("/").run(); });
    expect(screen.getByRole("listbox", { name: "Internal tools" })).toBeTruthy();
    fireEvent.click(screen.getByRole("option", { name: /Compact mode/ }));
    await screen.findByText("Compact mode on");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss notification" }));
    expect(screen.queryByText("Compact mode on")).toBeNull();
    expect(region.dataset.compact).toBe("true");
    expect(editor.textContent).toBe("继续 ");
    expect(document.activeElement).toBe(editor);
    fireEvent.click(screen.getByRole("button", { name: /All tools/ }));
    fireEvent.click(screen.getByRole("option", { name: /Compact mode/ }));
    await screen.findByText("Compact mode off");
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
    await screen.findByText(/Enter workflow instructions for the Skill/);
    fireEvent.change(screen.getByLabelText("Skill 工作流指令"), { target: { value: "请列出问题。" } });
    fireEvent.click(screen.getByRole("button", { name: "发布" }));
    await screen.findByText(/已发布.*v1/);
    fireEvent.click(screen.getByRole("button", { name: "发布风险讨论" }));
    fireEvent.click(screen.getByRole("button", { name: /All tools/ }));
    fireEvent.click(screen.getByRole("option", { name: /检查清单/ }));
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Message" }).textContent).toContain("检查清单"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("collapses to named icons without disposing the active chat, losing the draft or refetching history", async () => {
    const create = vi.spyOn(pocRuntime, "createExtensionPocRuntime");
    await renderPage();
    const sidebar = within(screen.getByRole("complementary", { name: "工作台导航" }));
    const button = (name: string) => sidebar.getByRole("button", { name });
    const history = sidebar.getByRole("region", { name: "聊天历史" });
    const toggle = button("收起侧边栏");
    expect(toggle.getAttribute("aria-controls")).toBe(history.id);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const count = create.mock.calls.length;
    const editor = screen.getByRole("textbox", { name: "Message" });
    fireEvent.input(editor, { target: { textContent: "保留草稿" } });
    fireEvent.click(toggle);
    expect(button("展开侧边栏")).toBe(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(sidebar.queryByRole("region", { name: "聊天历史" })).toBeNull();
    expect(sidebar.queryByRole("button", { name: "发布风险讨论" })).toBeNull();
    for (const name of ["新建对话", "插件管理", "图表示例", "两轮对话示例"]) {
      expect(button(name).textContent).toBe("");
      expect(button(name).title).toBe(name);
      expect(button(name).querySelector("svg")).toBeTruthy();
    }
    fireEvent.click(button("插件管理"));
    expect(button("插件管理").getAttribute("aria-current")).toBe("page");
    fireEvent.click(button("展开侧边栏"));
    expect(sidebar.getByRole("region", { name: "聊天历史" })).toBe(history);
    fireEvent.click(button("发布风险讨论"));
    expect(screen.getByRole("textbox", { name: "Message" })).toBe(editor);
    expect(editor.textContent).toBe("保留草稿");
    expect(create).toHaveBeenCalledTimes(count);
    expect(chatData.listSessions).toHaveBeenCalledOnce();
    expect(chatData.getHistory).toHaveBeenCalledOnce();
  });

  it("preserves selection across inline Workbench setup changes and cleans up once in StrictMode", async () => {
    const install = vi.fn();
    const uninstall = vi.fn();
    const page = () => <StrictMode><ExtensionPocPage example="chart" registerWorkbench={store => {
      install(store);
      return uninstall;
    }}/></StrictMode>;
    const view = render(page());
    fireEvent.click(await screen.findByRole("button", { name: "在工作台打开图表：月度渠道订单量" }));
    const row = await screen.findByRole("button", { name: "11月" });
    fireEvent.click(row);
    view.rerender(page());
    expect(screen.getByRole("button", { name: "11月" })).toBe(row);
    expect(row.getAttribute("aria-pressed")).toBe("true");
    expect(install).toHaveBeenCalledOnce();
    expect(uninstall).not.toHaveBeenCalled();
    view.unmount();
    await Promise.resolve();
    expect(uninstall).toHaveBeenCalledOnce();
    expect(install.mock.calls[0]![0].getSnapshot().tabs).toHaveLength(0);
  });

  it("starts narrow with usable icons and keeps the open Workbench tab and selection across toggles", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({matches: query === "(max-width: 700px)"}));
    await renderPage();
    const sidebar = within(screen.getByRole("complementary", { name: "工作台导航" }));
    const click = (name: string) => fireEvent.click(sidebar.getByRole("button", { name }));
    expect(sidebar.getByRole("button", { name: "展开侧边栏" })).toBeTruthy();
    click("图表示例");
    fireEvent.click(await screen.findByRole("button", { name: "在工作台打开图表：月度渠道订单量" }));
    const row = await screen.findByRole("button", { name: "11月" });
    fireEvent.click(row);
    const tab = screen.getByRole("tab", { name: "月度渠道订单量" });
    click("展开侧边栏");
    click("收起侧边栏");
    expect(screen.getByRole("tab", { name: "月度渠道订单量" })).toBe(tab);
    expect(row.getAttribute("aria-pressed")).toBe("true");
    click("新建对话");
    await screen.findByRole("heading", { name: "新对话" });
    expect(chatData.createSession).toHaveBeenCalledOnce();
    click("展开侧边栏");
    expect(await sidebar.findByRole("button", { name: "新对话" })).toBeTruthy();
  });

  it("keeps navigation fixed while feature pages replace the right-hand chat view", async () => {
    await renderPage();
    const navigation = screen.getByRole("complementary", { name: "工作台导航" });
    fireEvent.click(within(navigation).getByRole("button", { name: "插件管理" }));
    expect(screen.getByRole("heading", { name: "插件管理" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /All tools/ })).toBeNull();
    expect(screen.getByRole("region", { name: "聊天历史" })).toBeTruthy();
    expect(within(navigation).queryByRole("button", { name: /自定义/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "发布风险讨论" }));
    expect(screen.queryByRole("region", { name: "插件管理页面" })).toBeNull();
    expect(screen.getByRole("button", { name: /All tools/ })).toBeTruthy();
  });

  it("preserves the current input and Agent B setting when visiting a feature page", async () => {
    const createRuntime = vi.spyOn(pocRuntime, "createExtensionPocRuntime");
    await renderPage();
    const runtimeCount = createRuntime.mock.calls.length;
    const secondary = within(openChatSettings()).getByRole("checkbox", { name: /Agent B/ });
    fireEvent.click(secondary);
    fireEvent.click(screen.getByRole("button", { name: "聊天设置" }));
    fireEvent.click(screen.getByRole("button", { name: /All tools/ }));
    fireEvent.click(screen.getByRole("option", { name: /发布风险检查/ }));
    const token = await screen.findByText("发布风险检查");
    fireEvent.click(screen.getByRole("button", { name: "插件管理" }));
    fireEvent.click(screen.getByRole("button", { name: "发布风险讨论" }));
    expect(await screen.findByText("发布风险检查")).toBe(token);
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
    await screen.findByRole("textbox", {name: "Message"});
    expect(createRuntime.mock.results.at(-1)?.value.runtime.getSnapshot().turnIds).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: /All tools/ }));
    fireEvent.click(screen.getByRole("option", { name: /^投研分析师/ }));
    expect(await screen.findByText("投研分析师")).toBeTruthy();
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
      .getByRole("textbox", { name: "Message" });
    fireEvent.input(editor, { target: { textContent: "帮我检查发布风险" } });
    await waitFor(() => expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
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
    fireEvent.click(screen.getByRole("button", { name: "关闭标签：发布风险检查" }));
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

describe("empty chat and local controls", () => {
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
  const editor = () => screen.findByRole("textbox", { name: "Message" });
  const send = () => screen.getByRole("button", { name: "Send" }) as HTMLButtonElement;

  it("renders the composer despite unavailable APIs, retries the directory and keeps an unsent draft", async () => {
    vi.mocked(chatData.listSessions).mockRejectedValueOnce(new Error("工作区请求失败，请稍后重试。"));
    vi.mocked(workspaceApi.workspaceRequest).mockRejectedValueOnce(new Error("插件目录不可用"));
    vi.mocked(chatData.createSession).mockRejectedValueOnce(new Error("无法创建对话"));
    render(<ExtensionPocLayout/>);
    const input = await editor();
    expect(screen.getByRole("heading", { name: "新对话" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("暂无对话")).toBeTruthy();
    expect(chatData.getHistory).not.toHaveBeenCalled();
    expect(chatData.createSession).not.toHaveBeenCalled();
    fireEvent.input(input, { target: { textContent: "保留输入" } });
    await waitFor(() => expect(send().disabled).toBe(false));
    fireEvent.click(send());
    await screen.findByText("无法创建对话");
    expect(input.textContent).toBe("保留输入");
    expect(chatData.saveHistory).not.toHaveBeenCalled();
    click("刷新聊天历史");
    await screen.findByRole("button", { name: "发布风险讨论" });
    expect(input.textContent).toBe("保留输入");
    expect(FakeSse.requests).toHaveLength(0);
  });

  it("shows all local release risk answers in two turns without sending or saving", async () => {
    vi.mocked(chatData.listSessions).mockResolvedValue([]);
    const network = vi.fn();
    vi.stubGlobal("fetch", network);
    render(<ExtensionPocLayout/>);
    await editor();
    click("图表示例");
    click("两轮对话示例");
    const chat = await screen.findByRole("region", { name: "聊天：发布风险讨论" });
    const { agentA, agentB = [] } = createReleaseRiskHistory();
    const answers = new Set([...agentA, ...agentB].filter((m) => m.role === "assistant").map((m) => m.id));
    const cards = Array.from(chat.querySelectorAll<HTMLElement>("[data-message-id]"));
    expect(cards.map((card) => card.dataset.messageId).sort()).toEqual([...answers].sort());
    expect(chat.querySelectorAll("[data-turn-id]")).toHaveLength(2);
    const openFile = "在工作台打开文件：发布检查单.txt";
    expect(screen.queryByText(/验证回滚脚本并记录演练结果/)).toBeNull();
    click(openFile);
    await screen.findByRole("tab", { name: "发布检查单.txt" });
    expect(screen.getByText(/验证回滚脚本并记录演练结果/).tagName).toBe("PRE");
    expect(screen.queryByRole("button", { name: "加入输入框" })).toBeNull();
    click(openFile);
    expect(screen.getAllByRole("tab", { name: "发布检查单.txt" })).toHaveLength(1);
    expect(network).not.toHaveBeenCalled();
    expect(send().disabled).toBe(true);
    click("图表示例");
    expect(screen.getByRole("region", { name: "聊天：图表示例" })).toBeTruthy();
    expect(chat.isConnected).toBe(false);
    for (const method of [chatData.getHistory, chatData.getSession, chatData.createSession,
      chatData.renameSession, chatData.saveHistory]) expect(method).not.toHaveBeenCalled();
  });

  it("opens the chart sample independently of history, writes its exact selection to a local draft and keeps both workbenches", async () => {
    vi.mocked(chatData.listSessions).mockResolvedValue([]);
    const network = vi.fn();
    vi.stubGlobal("fetch", network);
    render(<ExtensionPocLayout/>);
    await editor();
    click("图表示例");
    const input = await editor();
    const history = within(screen.getByRole("region", { name: "聊天历史" }));
    expect(history.queryByRole("button", { name: "图表示例" })).toBeNull();
    expect(history.getByText("暂无对话")).toBeTruthy();
    click("在工作台打开图表：月度渠道订单量");
    fireEvent.click(await screen.findByRole("button", { name: "11月" }));
    click("加入输入框");
    await waitFor(() => expect(input.textContent).toContain("11月（线上 928单，门店 602单）"));
    expect(send().disabled).toBe(true);
    fireEvent.keyDown(input, { key: "Enter" });
    click("插件管理");
    click("Skill 资源库");
    click("发布风险检查");
    await screen.findByRole("heading", { name: "风险清单" });
    expect(screen.getAllByRole("tab")).toHaveLength(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    click("图表示例");
    expect(screen.getByRole("tab", { name: "月度渠道订单量" })).toBeTruthy();
    expect((await editor()).textContent).toContain("11月");
    click("插件管理");
    expect(screen.getByRole("tab", { name: "发布风险检查" })).toBeTruthy();
    expect(network).not.toHaveBeenCalled();
    for (const method of [chatData.getHistory, chatData.getSession, chatData.createSession,
      chatData.renameSession, chatData.saveHistory]) expect(method).not.toHaveBeenCalled();
  });

  it("keeps preview tools and mode local, then sends the first prompt once per agent with a real session ID", async () => {
    vi.mocked(chatData.listSessions).mockResolvedValueOnce([]);
    vi.stubGlobal("fetch", FakeSse.fetch((stream) => { stream.message({ event: "completed" }); stream.end(); }));
    render(<ExtensionPocLayout/>);
    const input = await editor();
    fireEvent.input(input, {target: {textContent: "第一条问题"}});
    await waitFor(() => expect(send().disabled).toBe(false));
    click("Model and tools, DeepSeek Fast");
    const slider = screen.getByRole("slider", { name: "Thinking mode" });
    const tools = within(screen.getByRole("group", { name: "Tools" }));
    expect(tools.getAllByRole("switch")).toHaveLength(3);
    fireEvent.click(tools.getByRole("switch", { name: "Web search" }));
    fireEvent.change(slider, { target: { value: "1" } });
    expect(slider.getAttribute("aria-valuetext")).toBe("DeepThink");
    fireEvent.keyDown(slider, { key: "Escape" });
    expect(screen.queryByRole("region", { name: "Model and tools" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Model and tools, DeepSeek DeepThink" }));
    click("Model and tools, DeepSeek DeepThink");
    expect(screen.getByRole("switch", { name: "Web search" }).getAttribute("aria-checked")).toBe("false");
    click("Fast");
    click("DeepThink");
    fireEvent.pointerDown(input);
    expect(screen.queryByRole("slider")).toBeNull();
    expect(chatData.createSession).not.toHaveBeenCalled();
    expect(FakeSse.requests).toHaveLength(0);
    fireEvent.click(send());
    await screen.findByRole("heading", { name: "第一条问题" });
    expect(chatData.createSession).toHaveBeenCalledOnce();
    const { id } = await vi.mocked(chatData.createSession).mock.results[0]!.value;
    expect(chatData.getHistory).toHaveBeenCalledTimes(1);
    expect(chatData.getHistory).toHaveBeenCalledWith(id);
    expect(chatData.renameSession).toHaveBeenCalledWith(id, "第一条问题");
    await waitFor(() => expect(FakeSse.requests).toHaveLength(2));
    for (const { input: request } of FakeSse.requests) {
      expect(request.threadId.startsWith(id + ":")).toBe(true);
      expect(request.message).toBe("第一条问题");
      expect(JSON.stringify(request)).not.toMatch(/DeepSeek|DeepThink|Web search|Data analysis|File search|empty-draft/);
    }
    await waitFor(() => expect(chatData.saveHistory).toHaveBeenCalledWith(id, expect.any(Array)));
  });

  it.each([true, false])("keeps the selected page when a sidebar create settles late (success %s)", async (success) => {
    let finish!: () => void;
    vi.mocked(chatData.createSession).mockReturnValueOnce(new Promise((resolve, reject) => {
      finish = () => success ? resolve({ id: "late", title: "新对话" }) : reject(new Error("offline"));
    }));
    await renderPage();
    click("新建对话");
    click("插件管理");
    await act(async () => finish());
    expect(screen.getByRole("region", { name: "插件管理页面" })).toBeTruthy();
    expect(chatData.getHistory).not.toHaveBeenCalledWith("late");
  });

  it("allows drafting while the first session loads without creating a second one", async () => {
    vi.mocked(chatData.listSessions).mockResolvedValueOnce([]);
    let finish!: (messages: []) => void;
    vi.mocked(chatData.getHistory).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    vi.stubGlobal("fetch", FakeSse.fetch((stream) => { stream.message({ event: "completed" }); stream.end(); }));
    render(<ExtensionPocLayout/>);
    const input = await editor();
    fireEvent.input(input, { target: { textContent: "提交的问题" } });
    await waitFor(() => expect(send().disabled).toBe(false));
    fireEvent.click(send());
    await waitFor(() => expect(chatData.getHistory).toHaveBeenCalledOnce());
    fireEvent.input(input, { target: { textContent: "下一条草稿" } });
    await waitFor(() => expect(send().disabled).toBe(true));
    fireEvent.keyDown(input, { key: "Enter" });
    await act(async () => finish([]));
    await waitFor(() => expect(send().disabled).toBe(false));
    expect(input.textContent).toBe("下一条草稿");
    expect(chatData.createSession).toHaveBeenCalledOnce();
    expect(chatData.getHistory).toHaveBeenCalledOnce();
    await waitFor(() => expect(FakeSse.requests.map((stream) => stream.input.message)).toEqual(["提交的问题", "提交的问题"]));
  });

  it("ignores a late create after switching to the sample", async () => {
    vi.mocked(chatData.listSessions).mockResolvedValue([]);
    let finish!: (session: {id: string; title: string}) => void;
    vi.mocked(chatData.createSession).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    render(<ExtensionPocLayout/>);
    fireEvent.input(await editor(), { target: { textContent: "旧会话" } });
    await waitFor(() => expect(send().disabled).toBe(false));
    fireEvent.click(send());
    await waitFor(() => expect(chatData.createSession).toHaveBeenCalledOnce());
    click("图表示例");
    await act(async () => finish({id: "late", title: "新对话"}));
    expect(screen.getByRole("heading", { name: "图表示例" })).toBeTruthy();
    expect(chatData.getHistory).not.toHaveBeenCalled();
    expect(FakeSse.requests).toHaveLength(0);
  });
});

describe("workbench integration", () => {
  const chart = JSON.stringify({
    title: "订单趋势", labels: ["一月", "二月"], series: [{ name: "订单", data: [25, 42] }],
  });
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
  const panel = () => within(screen.getByRole("complementary", { name: "工作台" }));

  it("opens an inline chart in its own layout, keeps its point and source, and never reruns the model", async () => {
    vi.stubGlobal("fetch", FakeSse.fetch());
    const messages = await chatData.getHistory("extension-poc");
    messages[3]!.content = "## 本月情况\n\n```chart\n" + chart + "\n```\n\n[说明](https://example.org/chart)";
    vi.spyOn(chatData, "getHistory").mockResolvedValue(messages);
    render(<StrictMode><ExtensionPocPage sessionId="extension-poc"/></StrictMode>);
    const editor = await screen.findByRole("textbox", { name: "Message" });
    const source = (await screen.findByRole("slider")).closest("article")!;
    source.scrollIntoView = vi.fn();
    fireEvent.keyDown(screen.getByRole("slider"), { key: "Home" });
    click("在工作台打开图表：订单趋势");
    const selection = await panel().findByRole("button", { name: "一月" });
    await waitFor(() => expect(selection.getAttribute("aria-pressed")).toBe("true"));
    click("柱状");
    click("在工作台打开图表：订单趋势");
    expect(panel().getAllByRole("tab")).toHaveLength(1);
    expect(panel().getByRole("button", { name: "柱状" }).getAttribute("aria-pressed")).toBe("true");
    click("二月");
    click("展开工作台");
    click("还原工作台");
    click("聊天设置");
    expect(screen.queryByRole("complementary", { name: "工作台" })).toBeNull();
    click("聊天设置");
    expect(panel().getByRole("button", { name: "二月" }).getAttribute("aria-pressed")).toBe("true");
    expect(editor.textContent).toBe("");
    click("加入输入框");
    expect(editor.textContent).toContain("订单趋势 · 二月（订单 42）");
    await waitFor(() => expect((panel().getByRole("button", { name: "加入输入框" }) as HTMLButtonElement).disabled).toBe(true));
    click(/在工作台阅读完整回复/);
    fireEvent.click(await panel().findByRole("link", { name: "说明" }));
    await panel().findByRole("link", { name: "外部打开" });
    click("返回");
    click("返回");
    expect(panel().getByRole("table", { name: "订单趋势数据明细" })).toBeTruthy();
    click("定位原消息");
    await waitFor(() => expect(source.scrollIntoView).toHaveBeenCalledOnce());
    expect(screen.getByRole("textbox", { name: "Message" })).toBe(editor);
    expect(FakeSse.requests).toHaveLength(0);
  });

  it("opens only sampled data inline, then selects and inserts an exact unsampled row without a model call", async () => {
    vi.stubGlobal("fetch", FakeSse.fetch());
    const modes: string[] = [];
    vi.stubGlobal("Worker", class {
      onmessage: ((event: MessageEvent) => void) | null = null;
      terminate() { this.onmessage = null; }
      async postMessage({ id, mode, input }: WorkerRequest<ChartTask>) {
        modes.push(mode);
        const { output } = await processChart(input, false);
        this.onmessage?.({ data: { id, ok: true, output } } as MessageEvent);
      }
    });
    const messages = await chatData.getHistory("extension-poc");
    const labels = Array.from({ length: 4000 }, (_, i) => `T${i + 1}`);
    messages[3]!.content = "```chart\n" + JSON.stringify({
      title: "指标趋势", labels, series: [{ name: "读数", data: labels.map((_, i) => i * 2) }],
    }) + "\n```";
    vi.spyOn(chatData, "getHistory").mockResolvedValue(messages);
    render(<StrictMode><ExtensionPocPage sessionId="extension-poc"/></StrictMode>);
    const editor = await screen.findByRole("textbox", { name: "Message" });
    const slider = await screen.findByRole("slider");
    expect(Number(slider.getAttribute("aria-valuemax"))).toBeLessThanOrEqual(120);
    expect(modes).toEqual(["worker"]);
    fireEvent.keyDown(slider, { key: "End" });
    click("在工作台打开图表：指标趋势");
    const table = await panel().findByRole("table", { name: "指标趋势数据明细" });
    expect((await panel().findByRole("button", { name: "T4000" })).getAttribute("aria-pressed")).toBe("true");
    expect(table.querySelectorAll("tbody tr")).toHaveLength(40);
    expect(panel().getByText(/当前显示采样图/)).toBeTruthy();
    const page = panel().getByRole("spinbutton", { name: "明细页码" });
    fireEvent.change(page, { target: { value: "32" } });
    fireEvent.blur(page);
    fireEvent.click(panel().getByRole("button", { name: "T1250" }));
    click("加入输入框");
    expect(editor.textContent).toContain("指标趋势 · T1250（读数 2498）");
    expect(modes).toEqual(["worker", "worker-canvas"]);
    expect(FakeSse.requests).toHaveLength(0);
  });

  it("offers a numeric message table as a chart but leaves invalid code and mixed tables alone", async () => {
    const history = await chatData.getHistory("extension-poc");
    history[1]!.content = "| 月份 | 笔数 |\n| --- | --- |\n| 一月 | 12 |\n| 二月 | 43 |\n\n```chart\n{}\n```";
    vi.spyOn(chatData, "getHistory").mockResolvedValue(history);
    render(<ExtensionPocPage sessionId="extension-poc"/>);
    await screen.findByRole("button", { name: "在工作台绘图" });
    expect(screen.getByText("{}").tagName).toBe("CODE");
    click("在工作台绘图");
    expect(await panel().findByRole("table", { name: "笔数数据明细" })).toBeTruthy();
    expect(panel().getByRole("cell", { name: "43" })).toBeTruthy();
    click("收起工作台");
    expect(screen.getByRole("cell", { name: "43" })).toBeTruthy();
  });

  it("shares the stock command without sending, restores workbench state through settings, releases it on session change", async () => {
    vi.stubGlobal("fetch", FakeSse.fetch((stream) => {
      stream.message({ event: "completed" });
      stream.end();
    }));
    await renderPage();
    const editor = screen.getByRole("textbox", { name: "Message" });
    click("工作台");
    click("股票列表");
    fireEvent.click(await panel().findByRole("checkbox", { name: /平安银行/ }));
    fireEvent.click(panel().getByRole("checkbox", { name: /贵州茅台/ }));
    click("收起工作台");
    click("插件管理");
    click("发布风险讨论");
    click("工作台");
    expect((panel().getByRole("checkbox", { name: /平安银行/ }) as HTMLInputElement).checked).toBe(true);
    expect(editor.textContent).toBe("");
    click("加入输入框");
    await waitFor(() => expect((panel().getByRole("checkbox", { name: /平安银行/ }) as HTMLInputElement).checked).toBe(false));
    await waitFor(() => expect(editor.querySelectorAll("[data-command-ref]")).toHaveLength(2));
    expect(FakeSse.requests).toHaveLength(0);
    click("Send");
    await waitFor(() => expect(FakeSse.requests).toHaveLength(2));
    expect(FakeSse.requests.map(({ input }) => input.message)).toEqual(Array(2).fill("[stock:000001][stock:600519]"));
    click("新建对话");
    await screen.findByText("从下方输入框开始对话。");
    expect(screen.queryByRole("complementary", { name: "工作台" })).toBeNull();
    click("工作台");
    expect(panel().queryByRole("tab", { name: "股票列表" })).toBeNull();
    expect(panel().getByRole("tab", { name: "新标签页" })).toBeTruthy();
  });

  it("rejects a partial dashboard from history before loading the app and keeps the other tabs usable", async () => {
    const connect = vi.spyOn(Client.prototype, "connect").mockRejectedValue(new Error("unexpected MCP request"));
    const messages = await chatData.getHistory("extension-poc");
    messages.push({
      id: "partial-dashboard", role: "activity", activityType: MCP_APP_ACTIVITY_TYPE,
      content: {
        resourceUri: "ui://analytics-dashboard/index.html", toolInput: {},
        result: { content: [], structuredContent: { dataset: { trend: [] } } },
      },
    });
    vi.spyOn(chatData, "getHistory").mockResolvedValue(messages);
    render(<ExtensionPocPage sessionId="extension-poc"/>);
    await screen.findByRole("button", { name: "在工作台查看经营看板" });
    click("工作台");
    click("股票列表");
    await panel().findByRole("tab", { name: "股票列表" });
    click("在工作台查看经营看板");
    await panel().findByText(/Incomplete dashboard data/);
    expect(panel().getByRole("tabpanel", { name: "经营分析看板" }).querySelector("iframe")).toBeNull();
    expect(connect).not.toHaveBeenCalled();
    click("关闭标签");
    expect(panel().getByRole("tab", { name: "股票列表", selected: true })).toBeTruthy();
  });

  it("keeps a running response and unsent draft when a read-only MCP dashboard fails and retries", async () => {
    vi.stubGlobal("fetch", FakeSse.fetch());
    vi.spyOn(Client.prototype, "connect").mockResolvedValue(undefined);
    vi.spyOn(Client.prototype, "close").mockResolvedValue(undefined);
    const read = vi.spyOn(Client.prototype, "readResource").mockRejectedValue(new Error("offline"));
    const spy = vi.spyOn(pocRuntime, "createExtensionPocRuntime");
    render(<ExtensionPocPage sessionId="extension-poc"/>);
    const editor = await screen.findByRole("textbox", { name: "Message" });
    const controller = spy.mock.results.at(-1)!.value as pocRuntime.ExtensionPocRuntimeController;
    controller.setSecondaryAgentEnabled(false);
    act(() => { controller.queue.enqueue({ text: "看板" }); });
    await waitFor(() => expect(FakeSse.requests).toHaveLength(1));
    const stream = FakeSse.requests[0]!;
    const emit = (event: string, message?: object) => stream.message({ event, runId: stream.input.runId, message });
    await act(async () => {
      emit("mcp_app", { id: "dashboard-1", name: "show_analytics_dashboard", arguments: {
        resourceUri: "ui://analytics-dashboard/index.html", toolInput: {},
        result: { content: [{ type: "text", text: "ready" }], structuredContent: {} },
      } });
    });
    fireEvent.input(editor, { target: { textContent: "保留的草稿" } });
    await waitFor(() => expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(false));
    expect(read).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "在工作台查看经营看板" }));
    await panel().findByText("Cannot display this resource.");
    click("重试");
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    expect(controller.runtime.getSnapshot().status).toBe("running");
    await act(async () => {
      emit("streaming_started", { id: "tail" });
      emit("streaming", { id: "tail", content: "仍然收到回复" });
      emit("streaming_completed", { id: "tail" });
      emit("completed");
    });
    expect(await screen.findByText("仍然收到回复")).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Message" })).toBe(editor);
    expect(editor.textContent).toBe("保留的草稿");
    expect(FakeSse.requests).toHaveLength(1);
    click("收起工作台");
    click("Send");
    await waitFor(() => expect(FakeSse.requests[1]?.input.message).toBe("保留的草稿"));
  });

  it("can discard and recover a failed workbench root without replacing the chat", async () => {
    const registration = vi.spyOn(WorkbenchStore.prototype, "registerProvider");
    render(<ExtensionPocPage sessionId="extension-poc"/>);
    const editor = await screen.findByRole("textbox", { name: "Message" });
    fireEvent.input(editor, { target: { textContent: "草稿文字" } });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const current = registration.mock.contexts.at(-1);
    if (!(current instanceof WorkbenchStore)) throw new Error("Session workbench not created");
    const snapshot = vi.spyOn(current, "getSnapshot").mockImplementation(() => { throw new Error("broken shell"); });
    click("工作台");
    await screen.findByText("Workbench is temporarily unavailable.");
    expect(screen.getByRole("textbox", { name: "Message" })).toBe(editor);
    expect(editor.textContent).toContain("草稿文字");
    snapshot.mockRestore();
    click("重新载入工作台");
    await panel().findByRole("combobox");
    expect(screen.getByRole("textbox", { name: "Message" })).toBe(editor);
    error.mockRestore();
  });

  it("displays current activity without arguments or tool data, and never executes commands", async () => {
    vi.stubGlobal("fetch", FakeSse.fetch());
    const spy = vi.spyOn(pocRuntime, "createExtensionPocRuntime");
    render(<ExtensionPocPage sessionId="extension-poc"/>);
    await screen.findByRole("textbox", { name: "Message" });
    click("工作台");
    click("运行日志");
    await panel().findByRole("combobox", { name: "按 Agent 筛选" });
    const controller = spy.mock.results.at(-1)!.value as pocRuntime.ExtensionPocRuntimeController;
    controller.setSecondaryAgentEnabled(false);
    act(() => { controller.queue.enqueue({ text: "hidden question" }); });
    await waitFor(() => expect(FakeSse.requests).toHaveLength(1));
    const stream = FakeSse.requests[0]!;
    await act(async () => {
      stream.message({ event: "tool_started", message: { name: "report", id: "r1", arguments: { detail: "private text" } } });
    });
    await panel().findByText("report");
    expect(panel().queryByText(/private text|hidden question/)).toBeNull();
    await act(async () => {
      stream.message({ event: "tool_result", message: { name: "report", id: "r1", content: "private answer" } });
      stream.message({ event: "completed" });
      stream.end();
    });
    await waitFor(() => expect(panel().getByText("report").parentElement?.textContent).toContain("已完成"));
    expect(panel().queryByText(/private answer/)).toBeNull();
    expect(FakeSse.requests).toHaveLength(1);
  });

  it("isolates two live chart origins and lets a completed chart open before its containing reply finishes", async () => {
    vi.stubGlobal("fetch", FakeSse.fetch());
    const spy = vi.spyOn(pocRuntime, "createExtensionPocRuntime");
    render(<ExtensionPocPage sessionId="extension-poc"/>);
    await screen.findByRole("textbox", { name: "Message" });
    const controller = spy.mock.results.at(-1)!.value as pocRuntime.ExtensionPocRuntimeController;
    act(() => { controller.queue.enqueue({ text: "compare" }); });
    await waitFor(() => expect(FakeSse.requests).toHaveLength(2));
    const emit = (stream: FakeSse, event: string, content = "") => {
      stream.message({ event, runId: stream.input.runId, message: { id: "same-in-both", content } });
    };
    for (const stream of FakeSse.requests) {
      await act(async () => {
        emit(stream, "streaming_started");
        emit(stream, "streaming", "```chart\n" + chart + "\n");
      });
    }
    expect(screen.queryByRole("button", { name: /在工作台打开图表/ })).toBeNull();
    await act(async () => { FakeSse.requests.forEach((stream) => emit(stream, "streaming", "```\n\n")); });
    await waitFor(() => expect(screen.getAllByRole("button", { name: /在工作台打开图表/ })).toHaveLength(2));
    const [first, second] = screen.getAllByRole("button", { name: /在工作台打开图表/ });
    const article = second!.closest("article")!;
    article.scrollIntoView = vi.fn();
    fireEvent.click(first!);
    await panel().findByRole("table");
    fireEvent.click(second!);
    await waitFor(() => expect(panel().getAllByRole("tab", { name: "订单趋势" })).toHaveLength(2));
    await act(async () => {
      FakeSse.requests.forEach((stream, i) => {
        emit(stream, "streaming", "后续文字 " + i);
        emit(stream, "streaming_completed");
        emit(stream, "completed");
        stream.end();
      });
    });
    await screen.findByText("后续文字 1");
    click("定位原消息");
    await waitFor(() => expect(article.scrollIntoView).toHaveBeenCalledOnce());
    click(/在工作台阅读完整回复/);
    expect(await panel().findByText(/后续文字/)).toBeTruthy();
    expect(FakeSse.requests).toHaveLength(2);
  });
});
