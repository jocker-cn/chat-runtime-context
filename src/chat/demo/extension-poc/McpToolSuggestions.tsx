import { useEffect, useId, useState } from "react";
import { discoverModelTools, type McpToolChoice } from "./mcpAppsClient";
import styles from "./ExtensionPocPage.module.css";

export function McpToolSuggestions({ disabled, onSelect }: {
  disabled: boolean;
  onSelect(prompt: string): void;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  return (
    <section>
      <button
        type="button"
        className={styles.mcpOpenButton}
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen(!open)}
      >
        MCP 工具
      </button>
      <div id={listId} hidden={!open}>
        {open && <McpToolList disabled={disabled} onSelect={onSelect} />}
      </div>
    </section>
  );
}

function McpToolList({ disabled, onSelect }: {
  disabled: boolean;
  onSelect(prompt: string): void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ tools: McpToolChoice[] } | { error: true }>();
  useEffect(() => {
    const controller = new AbortController();
    void discoverModelTools(controller.signal).then(
      (tools) => { if (!controller.signal.aborted) setResult({ tools }); },
      () => { if (!controller.signal.aborted) setResult({ error: true }); },
    );
    return () => controller.abort();
  }, [attempt]);

  if (!result) return <p className={styles.mcpSelection} role="status">正在读取 MCP 工具…</p>;
  if ("error" in result) {
    return (
      <div className={styles.mcpExamples}>
        <span role="alert">读取 MCP 工具失败。</span>
        <button type="button" onClick={() => { setResult(undefined); setAttempt(attempt + 1); }}>重试</button>
      </div>
    );
  }
  if (!result.tools.length) return <p className={styles.mcpSelection} role="status">暂无可用的 MCP 工具。</p>;
  return (
    <div className={styles.mcpExamples} role="group" aria-label="模型可用的 MCP 工具">
      {result.tools.map((tool) => (
        <button
          key={tool.name}
          type="button"
          disabled={disabled}
          title={tool.description}
          onClick={() => onSelect(`请调用 ${tool.name}。如需参数，请使用合理的示例值。若工具返回交互界面，请展示它。`)}
        >
          {tool.title}{tool.title !== tool.name && <small>{tool.name}</small>}
        </button>
      ))}
    </div>
  );
}
