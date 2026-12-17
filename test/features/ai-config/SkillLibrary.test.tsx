// @vitest-environment jsdom
import { webcrypto } from "node:crypto";
import { StrictMode } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exportSkillZip } from "../../../src/features/ai-config";
import { PluginSettings, PluginWorkspace } from "../../../src/features/plugin-management";
import { mockCatalog } from "../plugin-management/workspaceFixture";
import { bundle } from "./fixtures";

beforeEach(() => { vi.stubGlobal("crypto", webcrypto); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const fill = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const value = (name: string) => (screen.getByLabelText(name) as HTMLInputElement).value;
async function setup() {
  const server = mockCatalog();
  const workspace = new PluginWorkspace();
  await workspace.start();
  render(<StrictMode><PluginSettings workspace={workspace}/></StrictMode>);
  click("Skill 资源库");
  return { workspace, ...server };
}
function start() {
  click("新建 Skill");
  fill("Skill 名称", "上线流程");
  fill("描述", "评估上线风险");
  fill("Skill 工作流指令", "## 检查\n\n- **优先级**\n- `回滚`");
}
function upload(name: string, bytes: Uint8Array) {
  const file = new File([new Uint8Array(bytes)], name);
  Object.defineProperty(file, "arrayBuffer", { value: async () => new Uint8Array(bytes).buffer });
  fireEvent.change(screen.getByLabelText("选择 Skill 文件"), { target: { files: [file] } });
}

describe("Skill directory and package dialog", () => {
  it("opens rendered Markdown only on demand, without displaying the YAML frontmatter", async () => {
    const { request } = await setup();
    expect(screen.queryByRole("dialog")).toBeNull();
    fill("搜索 Skill", "release-risk");
    expect(button("发布风险检查")).toBeTruthy();
    expect(request).toHaveBeenCalledTimes(1);
    click("发布风险检查");
    await screen.findByRole("heading", { name: "风险清单" });
    click("发布风险检查");
    expect(screen.getAllByRole("tab")).toHaveLength(1);
    expect(request.mock.calls.map(([path]) => path)).toEqual(["/catalog", "/skills/release-skill/versions/1"]);
    expect(screen.getByText("P0").tagName).toBe("STRONG");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("tabpanel", { name: "发布风险检查" }).textContent).not.toContain("description:");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText("编辑")).toBeNull();
  });

  it("cancels a pending read on tab close and retries failed reads only in the affected tab", async () => {
    const { workspace } = await setup();
    const read = vi.spyOn(workspace, "loadSkill")
      .mockReturnValueOnce(new Promise(() => {}))
      .mockRejectedValueOnce(new Error("内容不可用"));
    click("发布风险检查");
    expect(read.mock.calls[0]![1]?.aborted).toBe(false);
    click("关闭标签：正在打开…");
    expect(read.mock.calls[0]![1]?.aborted).toBe(true);
    click("发布风险检查");
    await screen.findByText("内容不可用");
    expect(button("新建 Skill")).toBeTruthy();
    click("重试");
    await screen.findByRole("heading", { name: "风险清单" });
    expect(read).toHaveBeenCalledTimes(3);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("creates references/guide.md, previews it, and publishes assets without rewriting their data", async () => {
    const { versions, request } = await setup();
    start();
    click(/新建文档/);
    fill("参考文档文件名", "guide");
    click("创建文档");
    fill("references/guide.md", "## 审核依据\n\n**逐条检查**");
    click(/返回正文/);
    expect(value("Skill 工作流指令")).toContain("[guide](references/guide.md)");
    click(/添加附件/);
    upload("data.bin", new Uint8Array([0, 255, 23]));
    await screen.findByText("assets/data.bin");
    click("预览");
    expect(screen.getByText("回滚").tagName).toBe("CODE");
    click("guide");
    expect(screen.getByRole("heading", { name: "审核依据" })).toBeTruthy();
    expect(request.mock.calls).toEqual([["/catalog"]]);
    click("发布");
    await screen.findByText(/已发布.*v1/);
    const data = [...versions.values()].at(-1)!;
    expect(data.files.map((f) => f.path)).toEqual(["SKILL.md", "references/guide.md", "assets/data.bin"]);
    expect(data.files.at(-1)?.data).toBe("AP8X");
    expect(screen.queryByRole("dialog")).toBeNull();
    click("上线流程");
    await screen.findByRole("heading", { name: "检查" });
    click("guide");
    expect(screen.getByText("逐条检查").tagName).toBe("STRONG");
  });

  it("rejects invalid reference names, routes Markdown uploads and removes generated links", async () => {
    await setup();
    start();
    click(/新建文档/);
    fill("参考文档文件名", "../escape");
    click("创建文档");
    expect(screen.getByRole("alert").textContent).toMatch(/Enter a file name/);
    click("上传文档");
    upload("说明 文档.md", new TextEncoder().encode("## 说明"));
    await screen.findByLabelText("references/说明 文档.md");
    click(/返回正文/);
    expect(value("Skill 工作流指令")).toContain("references/%E8%AF%B4%E6%98%8E%20%E6%96%87%E6%A1%A3.md");
    click("references/说明 文档.md");
    vi.spyOn(window, "confirm").mockReturnValue(true);
    click("移除文件");
    expect(value("Skill 工作流指令")).not.toContain("references/");
  });

  it("retains invalid source in temporary drafts without making a request", async () => {
    const { request } = await setup();
    start();
    click("源码");
    fill("SKILL.md 源码", "broken source");
    click("发布");
    expect((await screen.findByRole("alert")).textContent).toContain("frontmatter");
    click("保存草稿");
    expect(screen.getByRole("region", { name: "临时草稿" })).toBeTruthy();
    click("上线流程");
    click("源码");
    expect(value("SKILL.md 源码")).toBe("broken source");
    expect(request.mock.calls).toEqual([["/catalog"]]);
  });

  it("retains edits on BE errors, publishes immutable versions and reads old versions in preview", async () => {
    const { request } = await setup();
    start();
    request.mockRejectedValueOnce(new Error("服务不可用"));
    click("发布");
    await screen.findByText("服务不可用");
    expect(value("描述")).toBe("评估上线风险");
    click("发布");
    await screen.findByText(/已发布.*v1/);
    click("上线流程");
    await screen.findByRole("heading", { name: "检查" });
    click("编辑");
    fill("Skill 工作流指令", "## 新版检查");
    click("发布");
    await screen.findByText(/已发布.*v2/);
    click("上线流程");
    await screen.findByRole("heading", { name: "新版检查" });
    fireEvent.change(screen.getByRole("combobox", { name: "查看 Skill 版本" }), { target: { value: "1" } });
    await screen.findByRole("heading", { name: "检查" });
    expect(button("以此版本编辑")).toBeTruthy();
  });

  it("imports a ZIP as a new unpublished draft, keeping binary attachments", async () => {
    const { request } = await setup();
    const source = bundle("imported-skill");
    source.files.push({ path: "assets/one.bin", bytes: new Uint8Array([0, 255, 23]) });
    click("新建 Skill");
    click("导入 SKILL.md 或 ZIP");
    upload("example.zip", exportSkillZip(source));
    await screen.findByText("assets/one.bin");
    expect(value("Skill 名称")).toBe("imported-skill");
    click("assets/one.bin");
    expect(screen.getByText(/3 字节 · 二进制附件/)).toBeTruthy();
    click("保存草稿");
    expect(request.mock.calls).toEqual([["/catalog"]]);
  });

  it("exports the full package and switches availability through the server", async () => {
    const { workspace, skills } = await setup();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:export") });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    const download = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    click("发布风险检查");
    await screen.findByRole("heading", { name: "风险清单" });
    click("导出 ZIP");
    expect(download).toHaveBeenCalledOnce();
    const toggle = within(screen.getByRole("tabpanel", { name: "发布风险检查" })).getByRole("switch");
    await waitFor(() => expect((toggle as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(toggle);
    await waitFor(() => expect(workspace.getSnapshot().skills[0]?.enabled).toBe(false));
    expect(skills[0]?.enabled).toBe(false);
    click("关闭标签：发布风险检查");
    click("启用 发布风险检查");
    await waitFor(() => expect(skills[0]?.enabled).toBe(true));
  });
});
