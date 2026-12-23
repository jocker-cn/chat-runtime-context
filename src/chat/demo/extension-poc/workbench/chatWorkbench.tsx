import { useEffect, useEffectEvent, useMemo, useRef, type RefObject } from "react";
import {
  ResourceVersions, WorkbenchStore, useWorkbenchLifetime, type ActionContext, type ResourceView, registerLocalFiles, registerWebPages, type WorkbenchEntry,
  type WorkbenchTarget, type WorkbenchViewProps,
} from "../../../../features/workbench";
import {
  ChartBlock, ChartDetail, chartDetailTask, createChartWorker, describePoint, readChartColumns, tableChart,
  type ChartData, type ChartSample,
} from "../../../../features/message-chart";
import type { ComposerApi } from "../../../../features/plugin-command";
import { stockCommands } from "../../../../features/stocks/commands";
import { stockChoices } from "../../../../features/stocks";
import { MarkdownMessage, type MarkdownBlock } from "../../MarkdownMessage";
import type { MessageWorkbench, ReplySource } from "../../demoRenderer";
import type { McpAppPayload } from "../../mcpAppActivity";
import { DashboardPreview } from "../McpAppCard";
import type { ExtensionPocRuntimeController } from "../extensionPocRuntime";
import { recentReplies, Replies, RunLog, Stocks } from "./SessionViews";
import styles from "./SessionViews.module.css";

type Origin = Omit<ReplySource, "content">;
type RecordData =
  | { type: "reply"; source: ReplySource }
  | { type: "attachment"; source: Origin; name: string; content: string }
  | { type: "chart"; source?: ReplySource; chart: ChartData; large?: { code: string; sample: ChartSample } }
  | { type: "dashboard"; source: Origin; payload: McpAppPayload };

export interface WorkbenchDock {
  show(): void;
  revealChat(): void;
}

const sample: ChartData = {
  title: "季度订单量（示例）", type: "line", unit: "单", labels: ["一季度", "二季度", "三季度", "四季度"],
  series: [{ name: "线上", data: [380, 510, 460, 720] }, { name: "门店", data: [290, 330, 470, 490] }],
};

function point(index: number) {
  return { kind: "point", ids: [String(index)] };
}

interface ChartProps extends WorkbenchViewProps {
  data: ChartData;
  sample?: ChartSample;
  reply?: () => WorkbenchTarget;
}

function usePointLocation({ setSelection, active, target, data, sample }: ChartProps) {
  const locate = useEffectEvent((index: number) => setSelection(point(index)));
  const last = useRef<WorkbenchTarget>(undefined);
  const count = sample?.count ?? data.labels.length;
  useEffect(() => {
    if (!active || target === last.current) { return; }
    last.current = target;
    const index = target.at?.point;
    if (typeof index === "number" && Number.isInteger(index) && index >= 0 && index < count) { locate(index); }
  }, [target, count, active]);
}

function ChartPage(props: ChartProps) {
  const { data, sample, output, reply, selection, setSelection, requestOpen } = props;
  const full = useMemo(() => readChartColumns(output, sample), [output, sample]);
  usePointLocation(props);
  return <ChartDetail chart={data} sample={sample} full={full}
    selected={selection ? Number(selection.ids[0]) : undefined}
    onSelect={(index) => setSelection(index === undefined ? null : point(index))}
    onRead={reply && (() => requestOpen(reply()))}/>;
}

function locateMessage(viewport: HTMLElement | null, source: Origin | undefined, dock: WorkbenchDock | null) {
  if (!source) { throw new Error("Original message not found."); }
  const branch = Array.from(viewport?.querySelectorAll<HTMLElement>("[data-branch-id]") ?? [])
    .find((element) => element.dataset.branchId === source.branchId);
  const message = Array.from(branch?.querySelectorAll<HTMLElement>("[data-message-id]") ?? [])
    .find((element) => element.dataset.messageId === source.messageId);
  if (!message) { throw new Error("The original message was deleted or is hidden in this branch."); }
  dock?.revealChat();
  requestAnimationFrame(() => {
    if (!message.isConnected) { return; }
    message.scrollIntoView?.({ behavior: "smooth", block: "center", inline: "nearest" });
    message.focus({ preventScroll: true });
  });
}

function registerSessionTools(store: WorkbenchStore, controller: ExtensionPocRuntimeController) {
  store.registerView("log", ({ active }) => <RunLog runtime={controller.runtime} active={active}/>);
  store.registerView("stock-list", Stocks);
  store.registerProvider({
    type: "stocks", views: ["stock-list"], canOpen: ({ id }) => id === "list",
    shortcuts: [{ title: "股票列表", detail: "选择 A 股", icon: "list", target: { type: "stocks", id: "list" } }],
    resolve: () => ({ title: "股票列表", icon: "list", view: "stock-list" }),
  });
  store.registerProvider({
    type: "activity", views: ["log"], canOpen: ({ id }) => id === "current",
    shortcuts: [{ title: "运行日志", icon: "activity", target: { type: "activity", id: "current" } }],
    resolve: () => ({ title: "运行日志", icon: "activity", view: "log" }),
  });
}

type Navigate = (target: WorkbenchTarget, source: ReplySource) => void;
type DockRef = RefObject<WorkbenchDock | null>;
type ComposerRef = RefObject<ComposerApi | null>;

/** Maps this session's messages to opaque targets. It owns no tab state or Worker scheduling. */
class ChatResources {
  readonly store = new WorkbenchStore();
  private readonly versions = new ResourceVersions<RecordData>();
  private readonly example = this.capture({ type: "chart", chart: sample }, "sample");
  private readonly controller: ExtensionPocRuntimeController;

  constructor(controller: ExtensionPocRuntimeController, register?: (store: WorkbenchStore) => void) {
    this.controller = controller;
    register?.(this.store);
    this.registerReplies();
    this.registerCharts();
    this.registerDashboard();
    registerLocalFiles(this.store);
    registerSessionTools(this.store, controller);
    registerWebPages(this.store, import.meta.env.VITE_WORKBENCH_EMBED_ORIGINS?.split(","));
  }

  private capture(data: RecordData, signature: string, block = 0) {
    const identity = JSON.stringify([data.source?.branchId, data.source?.messageId, block]);
    return this.versions.capture(identity, signature, data);
  }

  private get(target: WorkbenchTarget) {
    const value = this.versions.lookup(target);
    if (!value) { throw new Error("This version is no longer available."); }
    return value;
  }

  private replyEntry = (source: ReplySource): WorkbenchEntry => {
    const branch = this.controller.runtime.getSnapshot().branchesById[source.branchId];
    const label = branch?.sourceId === "agent-b" ? "Agent B" : "Agent A";
    const firstLine = source.content.trimStart().split("\n", 1)[0]!;
    const title = /^(`{3,}|~{3,})chart\b/.test(firstLine) ? "图表回复"
      : firstLine.replace(/[#*`>~|_\s]+/g, " ").trim().slice(0, 72);
    return {
      title: title || "查看回复", detail: label + " · 会话回复", icon: "document",
      target: this.capture({ type: "reply", source }, source.content),
    };
  };

  // A completed chart can be opened before the rest of its reply has streamed in.
  // Extend a prefix only, never replace a locally edited copy with unrelated model text.
  private fullReply(source: ReplySource) {
    const branch = this.controller.runtime.getSnapshot().branchesById[source.branchId];
    const original = branch?.messageReader.getMessages().find((message) => message.id === source.messageId);
    const text = original && this.controller.readText(original);
    return this.replyEntry(text?.startsWith(source.content) ? { ...source, content: text } : source).target;
  }

  private prepare = (code: string, signal: AbortSignal) => this.store.preparePreview("chart", { code }, signal);

  private fileButton(block: Extract<MarkdownBlock, { kind: "code" }>, readSource: () => ReplySource, navigate: Navigate) {
    let file: unknown;
    try { file = JSON.parse(block.text); } catch { return; }
    if (!file || typeof file !== "object" || !("name" in file) || !("content" in file)) return;
    const { name, content } = file;
    if (typeof name !== "string" || !name.trim() || typeof content !== "string") return;
    const open = () => {
      const source = readSource();
      const target = this.capture({ type: "attachment", source, name, content }, block.text, block.offset);
      navigate(target, source);
    };
    return <button type="button" className={styles.attachment} onClick={open} aria-label={`在工作台打开文件：${name}`}>
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4"
           strokeLinejoin="round" aria-hidden="true"><path d="M4 2h7l5 5v11H4zM11 2v5h5M7 10h6M7 13h5"/></svg>
      <strong>{name}</strong><span>在工作台打开</span>
    </button>;
  }

  private renderBlock(readSource: () => ReplySource, block: MarkdownBlock, navigate: Navigate) {
    const view = (chart: ChartData, index?: number, sample?: ChartSample) => {
      const source = readSource();
      const large = sample && block.kind === "code" ? { code: block.text, sample } : undefined;
      const target = this.capture({ type: "chart", source, chart, large }, large?.code ?? JSON.stringify(chart), block.offset);
      navigate(index === undefined ? target : { ...target, at: { point: index } }, source);
    };
    if (block.kind === "code") {
      if (block.language.toLowerCase() === "file") { return this.fileButton(block, readSource, navigate); }
      if (block.language.toLowerCase() === "chart") { return <ChartBlock code={block.text} prepare={this.prepare} onOpen={view}/>; }
      return;
    }
    const chart = tableChart(block.rows);
    if (chart) { return <button type="button" className={styles.draw} onClick={() => view(chart)}>在工作台绘图</button>; }
  }

  private registerReplyViews() {
    const { runtime, readText } = this.controller;
    this.store.registerView("attachment", ({ target }) => {
      const file = this.get(target);
      if (file.type !== "attachment") { throw new Error("File unavailable."); }
      return <article className={styles.page}>
        <h2>{file.name}</h2>
        <pre className={styles.fileText}>{file.content || "空文件"}</pre>
      </article>;
    });
    this.store.registerProvider({
      type: "attachment", views: ["attachment"],
      canOpen: (target) => this.versions.lookup(target)?.type === "attachment",
      resolve: (target) => {
        const file = this.get(target);
        if (file.type !== "attachment") { throw new Error("File unavailable."); }
        return { title: file.name, icon: "document", view: "attachment" };
      },
    });
    this.store.registerView("replies", ({ requestOpen, active }) =>
      <Replies runtime={runtime} readText={readText} active={active} entry={this.replyEntry} requestOpen={requestOpen}/>);
    this.store.registerView("reader", ({ target, requestOpen }) => {
      const record = this.get(target);
      if (record.type !== "reply") { throw new Error("Reply unavailable."); }
      return <article className={styles.reader}>
        <MarkdownMessage content={record.source.content} onOpenLink={(id) => requestOpen({ type: "web", id })}
          renderBlock={(block) => this.renderBlock(() => record.source, block, requestOpen)}/>
      </article>;
    });
  }

  private registerReplies() {
    this.registerReplyViews();
    const { runtime, readText } = this.controller;
    this.store.registerProvider({
      type: "reply", views: ["reader", "replies"],
      shortcuts: [{ title: "会话回复", icon: "document", target: { type: "reply", id: "list" } }],
      search: (query) => recentReplies(runtime, query, query ? 25 : 3, readText).map(this.replyEntry),
      canOpen: (target) => target.id === "list" || !!this.versions.lookup(target),
      resolve: (target) => this.resolveReply(target),
    });
  }

  private resolveReply(target: WorkbenchTarget): ResourceView {
    if (target.id === "list") { return { title: "会话回复", icon: "document", view: "replies" }; }
    const record = this.get(target);
    if (record.type !== "reply") { throw new Error("This reply is no longer available."); }
    return { title: this.replyEntry(record.source).title, icon: "document", view: "reader" };
  }

  private registerDashboard() {
    this.store.registerSandboxView("dashboard", ({ target, fail }) => {
      const record = this.get(target);
      if (record.type !== "dashboard") { throw new Error("Dashboard unavailable."); }
      return <DashboardPreview payload={record.payload} onFailure={fail}/>;
    });
    this.store.registerProvider({
      type: "dashboard", views: ["dashboard"], execution: { mode: "sandbox" },
      canOpen: (target) => !!this.versions.lookup(target),
      resolve: () => ({ title: "经营分析看板", icon: "grid", view: "dashboard" }),
    });
  }

  private chart(target: WorkbenchTarget) {
    const record = this.get(target);
    if (record.type !== "chart") { throw new Error("This chart is no longer available."); }
    return record;
  }

  private searchCharts(query: string) {
    const entries: WorkbenchEntry[] = [];
    for (const { target, data } of this.versions.latest()) {
      if (data.type !== "chart" || !data.chart.title.toLowerCase().includes(query.toLowerCase())) { continue; }
      entries.unshift({ target, title: data.chart.title, icon: "chart",
        detail: target === this.example ? "示例数据 · 体验图表交互" : "会话图表" });
    }
    return entries.slice(0, query ? 20 : 3);
  }

  private chartInput(target: WorkbenchTarget) {
    const { large } = this.chart(target);
    if (large) { return chartDetailTask(large.code); }
  }

  private registerCharts() {
    this.store.registerView("chart", (props) => {
      const { chart, source, large } = this.chart(props.target);
      return <ChartPage {...props} data={chart} sample={large?.sample} reply={source && (() => this.fullReply(source))}/>;
    });
    this.store.registerProvider({
      type: "chart", views: ["chart"],
      execution: { mode: "worker-canvas", createWorker: createChartWorker, input: (target) => this.chartInput(target) },
      search: (query) => this.searchCharts(query),
      canOpen: (target) => !!this.versions.lookup(target),
      resolve: (target) => ({ title: this.chart(target).chart.title, view: "chart", icon: "chart" }),
    });
  }

  private insert(api: ComposerApi | null, { target, selection, output }: ActionContext) {
    if (!api || !selection) { throw new Error("The composer is not ready."); }
    if (target.type === "stocks" && selection.kind === "stocks") {
      const { id: pluginId, revision } = stockCommands.manifest;
      api.insertReferences({ pluginId, revision, commandId: "list" }, stockChoices(selection.ids));
    } else if (target.type === "chart" && selection.kind === "point" && selection.ids.length === 1) {
      const record = this.chart(target);
      api.insertText(describePoint(record.chart, Number(selection.ids[0]), readChartColumns(output, record.large?.sample)));
    } else {
      throw new Error("Select valid content.");
    }
  }

  registerActions(dock: DockRef, composer: ComposerRef, viewport: RefObject<HTMLElement | null>) {
    this.store.registerAction({
      id: "locate", label: "定位原消息",
      when: ({ target }) => !!this.versions.lookup(target)?.source,
      run: ({ target }) => locateMessage(viewport.current, this.get(target).source, dock.current),
    });
    this.store.registerAction({
      id: "insert", label: "加入输入框", primary: true, clearSelection: true,
      when: ({ target }) => target.type === "stocks" || target.type === "chart",
      enabled: ({ selection }) => !!selection?.ids.length,
      run: (context) => this.insertAndFocus(context, dock, composer),
    });
  }

  private insertAndFocus(context: ActionContext, dock: DockRef, composer: ComposerRef) {
    this.insert(composer.current, context);
    dock.current?.revealChat();
    const currentDock = dock.current;
    requestAnimationFrame(() => {
      if (currentDock && currentDock === dock.current) { composer.current?.focus(); }
    });
  }

  messages(open: (target: WorkbenchTarget, source: Origin) => void): MessageWorkbench {
    return {
      openReply: (source) => open(this.replyEntry(source).target, source),
      restoreChart: this.controller.restoreChart,
      renderBlock: (readSource, block) => this.renderBlock(readSource, block, open),
      openDashboard: (source, payload) => {
        if (payload.resourceUri !== "ui://analytics-dashboard/index.html") { return; }
        open(this.capture({ type: "dashboard", source, payload }, JSON.stringify(payload)), source);
      },
    };
  }
}

function bindMessages(resources: ChatResources, dock: DockRef, onError: (message: string) => void) {
  return resources.messages((target, origin) => {
    const source = { type: "chat-message", id: JSON.stringify([origin.branchId, origin.messageId]) };
    try {
      resources.store.open(target, { source });
      dock.current?.show();
    } catch {
      onError("Could not open this content in Workbench.");
    }
  });
}

export function useChatWorkbench(controller: ExtensionPocRuntimeController, composer: ComposerRef,
  viewport: RefObject<HTMLElement | null>, onError: (message: string) => void, register?: (store: WorkbenchStore) => void) {
  const dock = useRef<WorkbenchDock>(null);
  const session = useMemo(() => {
    const resources = new ChatResources(controller, register);
    resources.registerActions(dock, composer, viewport);
    return { store: resources.store, messages: bindMessages(resources, dock, onError) };
  }, [controller, composer, viewport, onError, register]);
  useWorkbenchLifetime(session.store);
  return { ...session, dock };
}
