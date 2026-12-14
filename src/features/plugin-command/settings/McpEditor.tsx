import { useEffect, useRef, useState } from "react";
import { filterTools, listMcpTools, testMcp, type McpDraft, type McpTool } from "../plugins/mcp";
import styles from "./PluginSettings.module.css";

export type McpEditorState = McpDraft & { available?: McpTool[] };

interface McpEditorProps {
  value: McpEditorState;
  update?(value: McpEditorState): void;
  system: boolean;
  onTesting(active: boolean): void;
}

function discover({ value, system }: McpEditorProps, signal: AbortSignal) {
  return system
    ? listMcpTools({ type: "mcp", target: value.id, revision: value.revision }, signal)
    : testMcp(value.url.trim(), signal);
}

function retainTools({ value, update }: McpEditorProps, available: McpTool[]) {
  const tools = value.tools.filter((name) => available.some((tool) => tool.name === name));
  update?.({ ...value, available, tools });
}

function useConnectionState({ onTesting }: McpEditorProps) {
  const [error, setError] = useState("");
  const [tested, setTested] = useState<McpTool[]>();
  const [query, setQuery] = useState("");
  const [testing, setTesting] = useState(false);
  const request = useRef<AbortController>(undefined);
  useEffect(() => () => request.current?.abort(), []);
  function reset() {
    setError("");
    setQuery("");
  }
  function busy(active: boolean) { setTesting(active); onTesting(active); }
  return { error, setError, tested, setTested, query, setQuery, testing, busy, request, reset };
}

type Connection = ReturnType<typeof useConnectionState>;

async function testConnection(props: McpEditorProps, state: Connection) {
  if (state.request.current) { return; }
  const controller = new AbortController();
  state.request.current = controller;
  state.reset();
  state.busy(true);
  try {
    await readTools(props, controller.signal, state);
  } catch (reason) {
    if (!controller.signal.aborted) { state.setError(reason instanceof Error ? reason.message : "Connection failed. Try again."); }
  } finally {
    state.request.current = undefined;
    if (!controller.signal.aborted) { state.busy(false); }
  }
}

async function readTools(props: McpEditorProps, signal: AbortSignal, state: Connection) {
  const tools = await discover(props, signal);
  if (signal.aborted) { return; }
  state.setTested(tools);
  retainTools(props, tools);
}

type EditorProps = McpEditorProps & { state: Connection };

function ServiceFields({ value, update, state }: EditorProps & Required<Pick<McpEditorProps, "update">>) {
  return <>
    <label>服务名称<input value={value.name} maxLength={140} placeholder="例如，项目管理"
      onChange={(e) => update({ ...value, name: e.target.value })}/></label>
    <label>服务说明<input value={value.description} maxLength={500} placeholder="可选，描述服务提供的能力"
      onChange={(e) => update({ ...value, description: e.target.value })}/></label>
    <label>服务地址<input type="url" placeholder="https://example.com/mcp" value={value.url} autoComplete="off"
      onChange={(e) => {
        state.setTested(undefined);
        state.reset();
        update({ ...value, url: e.target.value, available: undefined, tools: [] });
      }}/></label>
    <p className={styles.hint}>支持免认证的 Streamable HTTP。请使用完整的 MCP 地址，不要填写密钥。内网地址需由后端允许。</p>
  </>;
}

function DiscoveryResult({ update, value, system, state: { error, tested } }: EditorProps) {
  return <>
    {!update && !system && <p className={styles.hint}>{value.url}</p>}
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {tested && !error && <p role="status" className={styles.hint}>
      连接成功，发现 {tested.length} 个模型可见工具。{update && "勾选后才会加入服务。"}
    </p>}
    {!tested && !value.available?.length && <p className={styles.hint}>
      {update ? "测试连接后，在这里选择需要的工具。" : "点击「测试连接」查看此服务提供的工具。"}
    </p>}
  </>;
}

function ServiceTool({ value, update, system, tool }: McpEditorProps & { tool: McpTool }) {
  const checked = value.tools.includes(tool.name);
  return <label className={styles.check}>
    {update && <input type="checkbox" aria-label={tool.name} checked={checked} onChange={() =>
      update({ ...value, tools: checked ? value.tools.filter((item) => item !== tool.name) : [...value.tools, tool.name] })}/>}
    <span>
      <strong>{tool.title || tool.name}</strong>
      {tool.title && tool.title !== tool.name && <small>{tool.name}</small>}
      {tool.description && <small>{tool.description}</small>}
      {!update && !system && !checked && <small>未发布</small>}
    </span>
  </label>;
}

function ServiceTools({ state, ...props }: EditorProps) {
  const available = state.tested ?? props.value.available ?? [];
  const visible = filterTools(available, state.query);
  if (!available.length) { return null; }
  return <>
    {available.length > 5 && <input type="search" aria-label="筛选服务工具" placeholder="搜索名称或说明"
      value={state.query} onChange={(e) => state.setQuery(e.target.value)}/>}
    <div className={styles.serviceTools} role="group" aria-label="服务工具列表">
      {visible.map((tool) => <ServiceTool key={tool.name} {...props} tool={tool}/>)}
      {!visible.length && <p className={styles.hint}>没有匹配的工具。</p>}
    </div>
  </>;
}

export function McpEditor(props: McpEditorProps) {
  const state = useConnectionState(props);
  const { update, system, value } = props;
  return <fieldset className={styles.content} disabled={state.testing}>
    {update && <ServiceFields {...props} update={update} state={state}/>}
    <div className={styles.row}>
      <strong>{update ? `已选 ${value.tools.length} 个工具` : "服务工具"}</strong>
      <button type="button" disabled={!system && !value.url.trim()} onClick={() => void testConnection(props, state)}>
        {state.testing ? "正在连接…" : "测试连接"}
      </button>
    </div>
    <DiscoveryResult {...props} state={state}/>
    <ServiceTools {...props} state={state}/>
  </fieldset>;
}
