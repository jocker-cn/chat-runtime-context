import { useEffect, useState } from "react";
import { z } from "zod";
import { workspaceRequest } from "../../workspaceApi";
import type { CommandBinding, Json, PickerProps, PluginManifest, Resource } from "../contract";
import styles from "./Pickers.module.css";

const tool = z.object({ name: z.string(), title: z.string(), description: z.string() });
export const mcpHead = z.object({
  id: z.string(), revision: z.number().int().positive(), name: z.string(), description: z.string(),
  url: z.string(), tools: z.array(tool), enabled: z.boolean(), system: z.boolean(),
});
export type McpTool = z.infer<typeof tool>;
export type McpService = z.infer<typeof mcpHead>;
export type McpDraft = Pick<McpService, "id" | "revision" | "name" | "description" | "url"> & { tools: string[] };

export const services: PluginManifest = {
  id: "services", name: "工作区服务", description: "从已连接的 MCP 服务选择工具。", revision: 2, icon: "服",
  resources: { tools: { type: "mcp", target: "workspace-tools", revision: 1 } },
  commands: [{
    id: "choose", name: "选择服务工具", description: "选择工具，发送时向模型提供调用能力", aliases: ["mcp"],
    resource: "tools", select: "picker", submit: "prepare", editable: true,
  }],
};

export function mcpPlugin(service: McpService): PluginManifest {
  return {
    id: `mcp:${service.id}`, name: service.name, description: service.description, revision: service.revision,
    resources: { tools: { type: "mcp", target: service.id, revision: service.revision } },
    commands: [{ id: "choose", name: service.name, description: "选择服务工具", resource: "tools",
      select: "picker", submit: "prepare", editable: true }],
  };
}

export async function testMcp(url: string, signal: AbortSignal) {
  return z.array(tool).parse(await workspaceRequest("/mcp/test", "POST", { url }, signal));
}

export async function listMcpTools(resource: Resource, signal: AbortSignal) {
  const endpoint = `/mcp/${encodeURIComponent(resource.target)}/tools?revision=${resource.revision}`;
  return z.array(tool).parse(await workspaceRequest(endpoint, "GET", undefined, signal));
}

function validTool(value?: Readonly<Json>): value is { toolName: string } {
  return !!value && typeof value === "object" && "toolName" in value && Object.keys(value).length === 1
    && typeof value.toolName === "string" && /^[\w.-]{1,128}$/.test(value.toolName);
}

function ToolPicker({ resource, prepare, initial, signal, confirm, cancel }: PickerProps & { resource: Resource; prepare: boolean }) {
  const [attempt, setAttempt] = useState(0);
  const [tools, setTools] = useState<McpTool[]>();
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const request = AbortSignal.any([controller.signal, signal]);
    void listMcpTools(resource, request).then(
      (list) => { if (!request.aborted) setTools(list); },
      (reason) => { if (!request.aborted) setError(reason instanceof Error ? reason.message : "读取工具失败。"); },
    );
    return () => controller.abort();
  }, [attempt, signal, resource]);

  const visible = tools?.filter((item) => [item.name, item.description, item.title].some((v) =>
    v.toLowerCase().includes(query.trim().toLowerCase())));
  return (
    <div className={styles.picker}>
      <small>{prepare ? "发送后模型可调用选中的工具。开启对比时，仅 Agent A 可调用。" : "只插入工具名称，不授予调用权限。"}</small>
      {error ? (
        <p role="alert">{error}<button type="button" onClick={() => { setError(""); setAttempt(attempt + 1); }}>重试</button></p>
      ) : !tools ? <p role="status">正在读取工具…</p> : !tools.length ? <p role="status">暂无可用工具。</p> : (
        <>
          <input type="search" aria-label="搜索 MCP 工具" placeholder="搜索工具名称或说明" value={query}
            onChange={(e) => setQuery(e.target.value)}/>
          <div role="group" aria-label="模型可用的 MCP 工具">
            {visible?.map((item) => (
              <button key={item.name} type="button" title={item.description}
                aria-pressed={validTool(initial) && initial.toolName === item.name}
                onClick={() => confirm({ label: item.title || item.name, value: { toolName: item.name } })}>
                {item.title || item.name}{item.title !== item.name && <small>{item.name}</small>}
              </button>
            ))}
            {!visible?.length && <p role="status">没有匹配的工具。</p>}
          </div>
        </>
      )}
      <footer><button type="button" onClick={cancel}>取消</button></footer>
    </div>
  );
}

export function toolBinding(resource: Resource, prepare: boolean): CommandBinding {
  return {
    Picker: (props) => <ToolPicker {...props} resource={resource} prepare={prepare}/>,
    validate: validTool,
    ...(prepare ? {
      prepareSubmit: ({ value }) => validTool(value) ? { kind: "intent", args: { toolName: value.toolName } }
        : { kind: "error", message: "工具无效，请重新选择。" },
    } satisfies CommandBinding : {}),
  };
}
