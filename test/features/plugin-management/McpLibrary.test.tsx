// @vitest-environment jsdom
import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { CommandCatalog } from "../../../src/features/plugin-command";
import { PluginSettings, PluginWorkspace } from "../../../src/features/plugin-management";
import { mockCatalog } from "./workspaceFixture";

beforeEach(() => vi.stubGlobal("crypto", webcrypto));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
async function setup() {
  const server = mockCatalog();
  const workspace = new PluginWorkspace();
  await workspace.start();
  render(<PluginSettings workspace={workspace}/>);
  return { server, workspace };
}
async function connect() {
  fill("服务名称", "时钟服务");
  fill("服务地址", "https://clock.example.com/mcp");
  click("测试连接");
  await screen.findByRole("checkbox", { name: "get_server_time" });
  fireEvent.click(screen.getByRole("checkbox", { name: "get_server_time" }));
}

describe("MCP 服务", () => {
  it("publishes a service from a plugin dialog without losing the plugin, and registers only the selected service", async () => {
    const { server, workspace } = await setup();
    click("新建插件");
    fill("插件名称", "日期工具");
    click("MCP");
    expect(screen.queryByRole("button", { name: /添加 风险检查/ })).toBeNull();
    click("新增 MCP 服务");
    await connect();
    expect(server.mcp).toHaveLength(1);
    click("发布并添加");
    await waitFor(() => expect(screen.getAllByRole("dialog")).toHaveLength(1));
    expect((screen.getByLabelText("插件名称") as HTMLInputElement).value).toBe("日期工具");
    expect(server.mcp[1]?.tools.map((tool) => tool.name)).toEqual(["get_server_time"]);
    click("发布");
    await screen.findByText(/已发布.*日期工具/);
    const plugin = server.plugins.at(-1)!.manifest;
    expect(Object.values(plugin.resources)).toEqual([{ type: "mcp", target: server.mcp[1]!.id, revision: 1 }]);
    expect(JSON.stringify(plugin)).not.toContain("example.com");
    expect(plugin.commands[0]).toMatchObject({ name: "时钟服务", select: "picker", submit: "prepare" });
    const catalog = new CommandCatalog();
    const disconnect = workspace.connect(catalog);
    const matches = catalog.search({ trigger: "@", query: "时钟服务" });
    expect(matches.map(item => item.pluginId).sort()).toEqual([
      `mcp:${server.mcp[1]!.id}`, plugin.id,
    ].sort());
    expect(matches.every(item => item.command.select === "picker")).toBe(true);
    expect(catalog.search({ trigger: "@", query: "日期工具" })[0]?.pluginId).toBe(`auto:plugin:${plugin.id}`);
    click("MCP 服务");
    click("停用 时钟服务");
    await waitFor(() => expect(catalog.search({ trigger: "@", query: "时钟服务" })).toHaveLength(0));
    disconnect();
  });

  it("invalidates the tested tool list after an endpoint edit and keeps drafts off the server", async () => {
    const { server } = await setup();
    click("MCP 服务");
    click("新建 MCP 服务");
    await connect();
    fill("服务地址", "https://other.example.com/mcp");
    expect(screen.queryByRole("checkbox")).toBeNull();
    click("发布");
    await screen.findByText(/Test the connection and select/);
    click("保存草稿");
    expect(server.request.mock.calls.map(([path]) => path)).toEqual(["/catalog", "/mcp/test"]);
    expect(within(screen.getByRole("region", { name: "临时草稿" })).getByText("时钟服务")).toBeTruthy();
    click("时钟服务");
    expect((screen.getByLabelText("服务地址") as HTMLInputElement).value).toBe("https://other.example.com/mcp");
  });

  it("opens the plugin and its linked Skill and MCP in separate tabs, with back and directory navigation", async () => {
    const { server } = await setup();
    click("新建插件");
    fill("插件名称", "发布助手");
    click(/添加 发布风险检查/);
    click("MCP");
    click(/添加 工作区工具/);
    click("发布");
    await screen.findByText(/已发布.*发布助手/);
    server.request.mockClear();
    click("发布助手");
    await screen.findByRole("tabpanel", { name: "发布助手" });
    expect(screen.queryByRole("dialog")).toBeNull();
    click(/查看详情 发布风险检查/);
    await screen.findByRole("heading", { name: "风险清单" });
    click("返回");
    expect(screen.getByRole("tab", { name: "发布助手", selected: true })).toBeTruthy();
    click(/查看详情 工作区工具/);
    await screen.findByRole("tabpanel", { name: "工作区工具" });
    expect(server.request.mock.calls.map(([path]) => path)).toEqual(["/skills/release-skill/versions/1"]);
    expect(screen.getAllByRole("tab")).toHaveLength(3);
    click("测试连接");
    await screen.findByText("Server Clock");
    click("MCP 服务");
    click("工作区工具");
    expect(screen.getAllByRole("tab")).toHaveLength(3);
    expect(screen.getByText("Server Clock")).toBeTruthy();
    click("插件");
    click("定位到目录");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "工作区工具" })));
    server.mcp.splice(0);
    click("刷新目录");
    await waitFor(() => expect(screen.queryByRole("tab", { name: "工作区工具" })).toBeNull());
    expect(screen.getAllByRole("tab")).toHaveLength(2);
  });

  it("keeps a failed connection editable and supports the full service lifecycle", async () => {
    const { server } = await setup();
    click("MCP 服务");
    click("新建 MCP 服务");
    fill("服务地址", "http://localhost/mcp");
    server.request.mockRejectedValueOnce(new Error("地址未获允许"));
    click("测试连接");
    await screen.findByText("地址未获允许");
    await connect();
    click("发布");
    await screen.findByText(/已发布.*时钟服务/);
    click("时钟服务");
    await screen.findByRole("button", { name: "编辑" });
    click("编辑");
    fill("服务名称", "更新时钟");
    click("发布");
    await screen.findByText(/更新时钟.*v2/);
    click("更新时钟");
    await screen.findByRole("button", { name: "删除" });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    click("删除");
    await screen.findByText(/已删除.*更新时钟/);
    expect(server.mcp).toHaveLength(1);
  });
});
