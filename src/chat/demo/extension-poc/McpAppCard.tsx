import { AppBridge, PostMessageTransport } from "@modelcontextprotocol/ext-apps/app-bridge";
import { McpUiToolResultNotificationSchema } from "@modelcontextprotocol/ext-apps";
import { useEffect, useEffectEvent, useId, useMemo, useRef, useState, type RefObject } from "react";
import { z } from "zod";
import type { DemoMessage } from "../demoMessage";
import { withMcpAppsClient } from "./plugins/mcpAppsClient";
import {
  readMcpAppPayload,
  type McpAppPayload,
} from "../mcpAppActivity";
import styles from "./ExtensionPocPage.module.css";

const recordPickerUri = "ui://record-picker/index.html";
const analyticsDashboardUri = "ui://analytics-dashboard/index.html";

// The embedded dashboard expects the server's analyticsDataset. A partial snapshot
// would crash its chart before the iframe could report a useful error.
const dashboardLabel = z.string().trim().min(1).max(40);
const orderGroup = z.object({ name: dashboardLabel, orders: z.number().int().nonnegative() });
const dashboardOutput = z.strictObject({
  dataset: z.object({
    trend: z.array(z.object({ period: dashboardLabel, revenue: z.number().nonnegative() })).min(2).max(24),
    regions: z.array(orderGroup).min(1).max(12),
    channels: z.array(orderGroup).min(1).max(8),
  }).optional(),
});

const selectionParams = z.object({
  appId: z.literal("record-picker"),
  selectedRecords: z.array(z.object({
    id: z.string(),
    customer: z.string(),
    status: z.enum(["pending", "processing", "completed"]),
    amount: z.number(),
  })),
});

interface AppCardProps {
  message: DemoMessage;
  onOpenDashboard?: (payload: McpAppPayload) => void;
}

export function McpAppCard({ message, onOpenDashboard }: AppCardProps) {
  const payload = useMemo(() => readMcpAppPayload(message.content), [message.content]);
  if (!payload) { return null; }
  if (payload.resourceUri !== analyticsDashboardUri) { return <EmbeddedApp payload={payload}/>; }
  if (!onOpenDashboard) { return <AnalyticsDashboardCard payload={payload}/>; }
  return (
    <article className="message-card" aria-label="经营分析看板消息" data-message-id={message.id} tabIndex={0}>
      <button className={styles.mcpOpenButton} type="button" onClick={() => onOpenDashboard(payload)}>
        在工作台查看经营看板
      </button>
    </article>
  );
}

function EmbeddedApp({ payload }: { payload: McpAppPayload }) {
  const [selectedCount, setSelectedCount] = useState<number>();
  const isRecordPicker = payload.resourceUri === recordPickerUri;
  const title = isRecordPicker ? "订单记录选择器" : payload.resourceUri.slice("ui://".length).split("/")[0] || "MCP App";
  return (
    <article className={`message-card ${styles.mcpCard}`} aria-label={`${title}消息`}>
      <McpAppFrame payload={payload} title={title} onSelectionCount={isRecordPicker ? setSelectedCount : undefined} />
      {selectedCount !== undefined && (
        <p className={styles.mcpSelection} role="status">宿主收到 {selectedCount} 条选中记录</p>
      )}
    </article>
  );
}

function AnalyticsDashboardCard({ payload }: { payload: McpAppPayload }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const show = () => {
    dialog.current?.showModal();
    setOpen(true);
  };
  return (
    <article className="message-card" aria-label="经营分析看板消息">
      <button type="button" className={styles.mcpOpenButton} aria-haspopup="dialog" onClick={show}>查看经营看板</button>
      <DashboardDialog dialog={dialog} payload={open ? payload : undefined} onClose={() => setOpen(false)}/>
    </article>
  );
}

interface DialogProps {
  dialog: RefObject<HTMLDialogElement | null>;
  payload?: McpAppPayload;
  onClose(): void;
}

function DashboardDialog({ dialog, payload, onClose }: DialogProps) {
  const titleId = useId();
  return <dialog ref={dialog} className={styles.mcpDialog} aria-labelledby={titleId}
    onClose={(event) => { if (!event.currentTarget.open) { onClose(); } }}
    onClick={(event) => { if (event.target === event.currentTarget) { event.currentTarget.close(); } }}>
    <header className={styles.mcpDialogHeader}>
      <h2 id={titleId}>经营分析看板</h2>
      <button type="button" aria-label="关闭经营分析看板" onClick={() => dialog.current?.close()}>×</button>
    </header>
    {payload && <div className={styles.mcpDialogContent}>
      <McpAppFrame payload={payload} title="经营分析看板" />
    </div>}
  </dialog>;
}

/** The workbench offers only a read-only, already computed dashboard result. */
export function DashboardPreview({ payload, onFailure }: { payload: McpAppPayload; onFailure(error: Error): void }) {
  if (payload.resourceUri !== analyticsDashboardUri) { throw new Error("Unsupported dashboard resource."); }
  return <McpAppFrame title="经营分析看板" payload={payload} onFailure={onFailure} readOnly/>;
}

interface FrameProps {
  readOnly?: boolean;
  onFailure?(error: Error): void;
  payload: McpAppPayload;
  title: string;
  onSelectionCount?: (count: number) => void;
}

const toolResult = McpUiToolResultNotificationSchema.shape.params;
type ToolResult = z.infer<typeof toolResult>;
type FrameState = "loading" | "ready" | "error";

function validatedResult({ result }: McpAppPayload, readOnly: boolean) {
  const parsed = toolResult.safeParse(result);
  if (!parsed.success) { return; }
  if (readOnly && (parsed.data.isError || !dashboardOutput.safeParse(parsed.data.structuredContent).success)) { return; }
  return parsed.data;
}

function frameBridge(readOnly: boolean, signal: AbortSignal) {
  const info = { name: "Chat Runtime", version: "0.1.0" };
  if (readOnly) { return new AppBridge(null, info, {}); }
  const bridge = new AppBridge(null, info, { serverTools: {}, serverResources: {} });
  bridge.oncalltool = (params, { mcpReq }) => withMcpAppsClient(signal, (client) =>
    client.callTool(params, { signal: mcpReq.signal }));
  bridge.onreadresource = (params, { mcpReq }) => withMcpAppsClient(signal, (client) =>
    client.readResource(params, { signal: mcpReq.signal }));
  return bridge;
}

function listenToFrame(bridge: AppBridge, updateHeight: (height: number) => void, onSelectionCount?: FrameProps["onSelectionCount"]) {
  if (onSelectionCount) {
    bridge.setNotificationHandler(
      "notifications/mcp-component-server/selection-changed",
      { params: selectionParams },
      ({ selectedRecords }) => onSelectionCount(selectedRecords.length),
    );
  }
  bridge.onsizechange = ({ height }) => {
    if (typeof height === "number" && Number.isFinite(height) && height > 0) {
      updateHeight(Math.min(onSelectionCount ? 520 : 720, Math.max(200, Math.ceil(height))));
    }
  };
}

class EmbeddedAppSession {
  private readonly controller = new AbortController();
  private readonly bridge: AppBridge;
  private readonly timeout?: ReturnType<typeof setTimeout>;

  constructor(private readonly readOnly: boolean, private readonly fail: () => void) {
    this.bridge = frameBridge(readOnly, this.controller.signal);
    if (readOnly) { this.timeout = setTimeout(this.failed, 15000); }
  }

  private failed = () => {
    if (this.controller.signal.aborted) { return; }
    this.dispose();
    this.fail();
  };

  private async initialize(input: McpAppPayload["toolInput"], result: ToolResult, ready: () => void) {
    const { signal } = this.controller;
    if (signal.aborted) { return; }
    await this.bridge.sendToolInput({ arguments: input });
    if (signal.aborted) { return; }
    await this.bridge.sendToolResult(result);
    clearTimeout(this.timeout);
    if (!signal.aborted) { ready(); }
  }

  private async load(frame: HTMLIFrameElement, uri: string) {
    const target = frame.contentWindow;
    if (!target) { return; }
    const { signal } = this.controller;
    const html = await readAppHtml(uri, signal);
    if (signal.aborted) { return; }
    if (this.readOnly && html.length > 4_000_000) { throw new Error("Dashboard resource too large."); }
    await this.bridge.connect(new PostMessageTransport(target, target));
    if (!signal.aborted) { frame.srcdoc = sandboxDocument(html); }
  }

  mount(frame: HTMLIFrameElement, payload: McpAppPayload, result: ToolResult, ready: () => void,
    resize: (height: number) => void, selection?: FrameProps["onSelectionCount"]) {
    listenToFrame(this.bridge, resize, selection);
    this.bridge.oninitialized = () => {
      void this.initialize(payload.toolInput, result, ready).catch(this.failed);
    };
    void this.load(frame, payload.resourceUri).catch(this.failed);
    return this.dispose;
  }

  dispose = () => {
    if (this.controller.signal.aborted) { return; }
    clearTimeout(this.timeout);
    this.controller.abort();
    void this.bridge.close().catch(() => {});
  };
}

function useFrameStatus(onFailure: FrameProps["onFailure"]) {
  const [state, setState] = useState<FrameState>("loading");
  const fail = useEffectEvent((message = "Could not load the dashboard. Check the MCP service.") => {
    setState("error");
    onFailure?.(new Error(message));
  });
  return { state, setState, fail };
}

function useAppFrame({ payload, onSelectionCount, readOnly = false, onFailure }: FrameProps) {
  const iframe = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(420);
  const { state, setState, fail } = useFrameStatus(onFailure);
  useEffect(() => {
    if (!iframe.current?.contentWindow) { return; }
    const result = validatedResult(payload, readOnly);
    if (!result) { return fail("Incomplete dashboard data. Check the revenue trend, regions and channels returned by the tool."); }
    setState("loading");
    const app = new EmbeddedAppSession(readOnly, fail);
    return app.mount(iframe.current, payload, result, () => setState("ready"), setHeight, onSelectionCount);
  }, [payload, onSelectionCount, readOnly, setState]);
  return { iframe, state, height };
}

function McpAppFrame(props: FrameProps) {
  const { title } = props;
  const { iframe, state, height } = useAppFrame(props);
  return <>
    {state === "loading" && <p className={styles.mcpSelection} role="status">正在加载{title}…</p>}
    {state === "error" && <p className={styles.formError} role="alert">Could not load {title}. Check that the MCP service is running.</p>}
    <iframe ref={iframe} title={title} className={styles.mcpFrame} style={{ height }} hidden={state !== "ready"}
            tabIndex={0} sandbox="allow-scripts" referrerPolicy="no-referrer"/>
  </>;
}

async function readAppHtml(uri: string, signal: AbortSignal) {
  return withMcpAppsClient(signal, async (client) => {
    const { contents } = await client.readResource({ uri }, { signal });
    const resource = contents.find((entry) => entry.uri === uri && entry.mimeType === "text/html;profile=mcp-app");
    if (!resource || !("text" in resource)) { throw new Error("MCP app HTML was not returned."); }
    return resource.text;
  });
}

function sandboxDocument(html: string) {
  const head = html.match(/^\s*<!doctype html>\s*<html\b[^>]*>\s*<head\b[^>]*>/i)?.[0];
  if (!head) { throw new Error("Expected a bundled MCP Apps HTML document."); }
  const policy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";
  return `${head}<meta http-equiv="Content-Security-Policy" content="${policy}">${html.slice(head.length)}`;
}
