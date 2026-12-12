import { useEffect, useState } from "react";
import type { CommandBinding, PickerProps, PluginManifest } from "../contract";
import type { McpToolChoice } from "./mcpAppsClient";
import styles from "./Pickers.module.css";

export const services: PluginManifest = {
  id: "services", name: "工作区服务", description: "从已连接的 MCP 服务选择工具。", revision: 1, icon: "服",
  resources: { tools: { type: "mcp", target: "workspace-tools" } },
  commands: [{
    id: "choose", name: "选择服务工具", description: "插入工具调用提示词", aliases: ["mcp"],
    resource: "tools", select: "picker", submit: "text",
  }],
};

function ToolPicker({ signal, confirm, cancel }: PickerProps) {
  const [attempt, setAttempt] = useState(0);
  const [tools, setTools] = useState<McpToolChoice[]>();
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const request = AbortSignal.any([controller.signal, signal]);
    void import("./mcpAppsClient").then(({ discoverModelTools }) => discoverModelTools(request)).then(
      (list) => { if (!request.aborted) setTools(list); },
      () => { if (!request.aborted) setError(true); },
    );
    return () => controller.abort();
  }, [attempt, signal]);

  return (
    <div className={styles.picker}>
      <small>选择后仅加入提示词，发送时由模型决定是否调用工具。</small>
      {error ? (
        <p role="alert">读取工具失败。<button type="button" onClick={() => { setError(false); setAttempt(attempt + 1); }}>重试</button></p>
      ) : !tools ? <p role="status">正在读取工具…</p> : !tools.length ? <p role="status">暂无可用工具。</p> : (
        <div role="group" aria-label="模型可用的 MCP 工具">
          {tools.map((tool) => (
            <button key={tool.name} type="button" title={tool.description}
              onClick={() => confirm({ label: `请调用 ${tool.name}。如需参数，请先向我确认。若工具返回交互界面，请展示它。`, value: null })}>
              {tool.title}{tool.title !== tool.name && <small>{tool.name}</small>}
            </button>
          ))}
        </div>
      )}
      <footer><button type="button" onClick={cancel}>取消</button></footer>
    </div>
  );
}

export const toolBinding: CommandBinding = { Picker: ToolPicker, validate: (value) => value === null };
