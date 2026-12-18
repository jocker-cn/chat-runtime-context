import { useEffect, useState } from "react";
import { z } from "zod";
import { workspaceRequest } from "../../workspaceApi";
import type { CommandBinding, Json, PickerProps, PluginManifest, Resource } from "../../plugin-command";
import styles from "./Pickers.module.css";

const tool = z.object({ name: z.string(), title: z.string(), description: z.string() });
export const mcpHead = z.object({
  id: z.string(), revision: z.number().int().positive(), name: z.string(), description: z.string(),
  url: z.string(), tools: z.array(tool), enabled: z.boolean(), system: z.boolean(),
});
export type McpTool = z.infer<typeof tool>;
export type McpService = z.infer<typeof mcpHead>;
export type McpDraft = Pick<McpService, "id" | "revision" | "name" | "description" | "url"> & { tools: string[] };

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

function useTools(resource: Resource, signal: AbortSignal) {
  const [attempt, setAttempt] = useState(0);
  const [tools, setTools] = useState<McpTool[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const request = AbortSignal.any([controller.signal, signal]);
    void listMcpTools(resource, request).then(
      (list) => { if (!request.aborted) { setTools(list); } },
      (reason) => { if (!request.aborted) { setError(reason instanceof Error ? reason.message : "Could not load tools."); } },
    );
    return () => controller.abort();
  }, [attempt, signal, resource]);
  return { tools, error, retry: () => { setError(""); setAttempt(attempt + 1); } };
}

export function filterTools(tools: readonly McpTool[], query: string) {
  const keyword = query.trim().toLowerCase();
  return tools.filter((tool) => [tool.name, tool.description, tool.title].some((v) => v.toLowerCase().includes(keyword)));
}

type ToolChoices = Pick<PickerProps, "initial" | "confirm"> & { tools: McpTool[] };

function ToolOptions({ tools, initial, confirm }: ToolChoices) {
  return <div role="group" aria-label="模型可用的 MCP 工具">
    {tools.map((item) => (
      <button key={item.name} type="button" title={item.description}
        aria-pressed={validTool(initial) && initial.toolName === item.name}
        onClick={() => confirm({ label: item.title || item.name, value: { toolName: item.name } })}>
        {item.title || item.name}{item.title !== item.name && <small>{item.name}</small>}
      </button>
    ))}
    {!tools.length && <p role="status">没有匹配的工具。</p>}
  </div>;
}

function ToolSearch({ tools, initial, confirm }: ToolChoices) {
  const [query, setQuery] = useState("");
  if (!tools.length) { return <p role="status">暂无可用工具。</p>; }
  return <>
    <input type="search" aria-label="搜索 MCP 工具" placeholder="搜索工具名称或说明" value={query}
      onChange={(e) => setQuery(e.target.value)}/>
    <ToolOptions tools={filterTools(tools, query)} initial={initial} confirm={confirm}/>
  </>;
}

function ToolPicker({ resource, prepare, initial, signal, confirm, cancel }: PickerProps & { resource: Resource; prepare: boolean }) {
  const { tools, error, retry } = useTools(resource, signal);
  return <div className={styles.picker}>
    <small>{prepare ? "发送后模型可调用选中的工具。开启对比时，仅 Agent A 可调用。" : "只插入工具名称，不授予调用权限。"}</small>
    {error ? (
      <p role="alert">{error}<button type="button" onClick={retry}>重试</button></p>
    ) : tools ? <ToolSearch tools={tools} initial={initial} confirm={confirm}/> : <p role="status">正在读取工具…</p>}
    <footer><button type="button" onClick={cancel}>取消</button></footer>
  </div>;
}

export function toolBinding(resource: Resource, prepare: boolean): CommandBinding {
  return {
    Picker: (props) => <ToolPicker {...props} resource={resource} prepare={prepare}/>,
    pickerPresentation: { mode: "dialog", width: 440 },
    validate: validTool,
    ...(prepare ? {
      prepareSubmit: ({ value }) => validTool(value) ? { kind: "intent", args: { toolName: value.toolName } }
        : { kind: "error", message: "Invalid tool. Select another tool." },
    } satisfies CommandBinding : {}),
  };
}
