import { useEffect, useRef, useState } from "react";
import { listMcpTools, testMcp, type McpDraft, type McpTool } from "../plugins/mcp";
import styles from "./PluginSettings.module.css";

export type McpEditorState = McpDraft & { available?: McpTool[] };

export function McpEditor({ value, update, system, onTesting }: {
  value: McpEditorState;
  update?(value: McpEditorState): void;
  system: boolean;
  onTesting(active: boolean): void;
}) {
  const [error, setError] = useState("");
  const [tested, setTested] = useState<McpTool[]>();
  const [query, setQuery] = useState("");
  const [testing, setTesting] = useState(false);
  const request = useRef<AbortController>(undefined);
  useEffect(() => () => request.current?.abort(), []);
  const available = tested ?? value.available ?? [];
  const visible = available.filter((tool) => [tool.name, tool.title, tool.description].some((s) =>
    s.toLowerCase().includes(query.trim().toLowerCase())));

  async function discover() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setError("");
    setQuery("");
    setTesting(true);
    onTesting(true);
    try {
      const tools = system
        ? await listMcpTools({ type: "mcp", target: value.id, revision: value.revision }, controller.signal)
        : await testMcp(value.url.trim(), controller.signal);
      if (controller.signal.aborted) return;
      setTested(tools);
      update?.({ ...value, available: tools, tools: value.tools.filter((name) => tools.some((tool) => tool.name === name)) });
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "连接失败，请重试。");
    } finally {
      request.current = undefined;
      if (!controller.signal.aborted) { setTesting(false); onTesting(false); }
    }
  }

  return (
    <fieldset className={styles.content} disabled={testing}>
      {update && <>
        <label>服务名称<input value={value.name} maxLength={140} placeholder="例如，项目管理"
          onChange={(e) => update({ ...value, name: e.target.value })}/></label>
        <label>服务说明<input value={value.description} maxLength={500} placeholder="可选，描述服务提供的能力"
          onChange={(e) => update({ ...value, description: e.target.value })}/></label>
        <label>服务地址<input type="url" placeholder="https://example.com/mcp" value={value.url} autoComplete="off"
          onChange={(e) => {
            setTested(undefined);
            setError("");
            setQuery("");
            update({ ...value, url: e.target.value, available: undefined, tools: [] });
          }}/></label>
        <p className={styles.hint}>支持免认证的 Streamable HTTP。请使用完整的 MCP 地址，不要填写密钥。内网地址需由后端允许。</p>
      </>}
      {!update && !system && <p className={styles.hint}>{value.url}</p>}
      <div className={styles.row}>
        <strong>{update ? `已选 ${value.tools.length} 个工具` : "服务工具"}</strong>
        <button type="button" disabled={!system && !value.url.trim()} onClick={() => void discover()}>
          {testing ? "正在连接…" : "测试连接"}
        </button>
      </div>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {tested && !error && <p role="status" className={styles.hint}>
        连接成功，发现 {tested.length} 个模型可见工具。{update && "勾选后才会加入服务。"}
      </p>}
      {!update && !available.length && !tested && <p className={styles.hint}>点击「测试连接」查看此服务提供的工具。</p>}
      {update && !available.length && !tested && <p className={styles.hint}>测试连接后，在这里选择需要的工具。</p>}
      {available.length > 5 && <input type="search" aria-label="筛选服务工具" placeholder="搜索名称或说明"
        value={query} onChange={(e) => setQuery(e.target.value)}/>}
      {!!available.length && <div className={styles.serviceTools} role="group" aria-label="服务工具列表">
        {visible.map((tool) => {
          const checked = value.tools.includes(tool.name);
          return (
            <label key={tool.name} className={styles.check}>
              {update && <input type="checkbox" aria-label={tool.name} checked={checked} onChange={() =>
                update({ ...value, tools: checked ? value.tools.filter((item) => item !== tool.name) : [...value.tools, tool.name] })}/>}
              <span>
                <strong>{tool.title || tool.name}</strong>
                {tool.title && tool.title !== tool.name && <small>{tool.name}</small>}
                {tool.description && <small>{tool.description}</small>}
                {!update && !system && !checked && <small>未发布</small>}
              </span>
            </label>
          );
        })}
        {!visible.length && <p className={styles.hint}>没有匹配的工具。</p>}
      </div>}
    </fieldset>
  );
}
