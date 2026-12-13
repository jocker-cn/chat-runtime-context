import { useEffect, useEffectEvent, useMemo, useRef, type RefObject } from "react";
import {
  WorkbenchStore, registerLocalFiles, registerWebPages, type WorkbenchEntry,
  type WorkbenchTarget, type WorkbenchViewProps,
} from "../../../../features/workbench";
import {
  ChartBlock, ChartDetail, chartDetailTask, createChartWorker, describePoint, readChartColumns, tableChart,
  type ChartData, type ChartSample,
} from "../../../../features/message-chart";
import { stockCommands, type ComposerApi } from "../../../../features/plugin-command";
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

function ChartPage({ data, sample, output, reply, target, selection, setSelection, requestOpen, active }: WorkbenchViewProps & {
  data: ChartData;
  sample?: ChartSample;
  reply?: () => WorkbenchTarget;
}) {
  const full = useMemo(() => readChartColumns(output, sample), [output, sample]);
  const locate = useEffectEvent((index: number) => setSelection(point(index)));
  const last = useRef<WorkbenchTarget>(undefined);
  useEffect(() => {
    if (!active || target === last.current) return;
    last.current = target;
    const index = target.at?.point;
    if (typeof index === "number" && Number.isInteger(index) && index >= 0 && index < (sample?.count ?? data.labels.length)) locate(index);
  }, [target, data, active, sample]);
  return <ChartDetail chart={data} sample={sample} full={full}
    selected={selection ? Number(selection.ids[0]) : undefined}
    onSelect={(index) => setSelection(index === undefined ? null : point(index))}
    onRead={reply && (() => requestOpen(reply()))}/>;
}

function createChatWorkbench(controller: ExtensionPocRuntimeController, dock: RefObject<WorkbenchDock | null>,
  composer: RefObject<ComposerApi | null>, viewport: RefObject<HTMLElement | null>, onError: (message: string) => void) {
  const { runtime } = controller;
  const store = new WorkbenchStore();
  // Only the session adapter can turn opaque targets into data. Copies remain readable after a UI edit.
  type Version = { target: WorkbenchTarget; signature: string; data: RecordData };
  const identities = new Map<string, string>();
  const records = new Map<string, Version[]>();

  function capture(data: RecordData, signature: string, block = 0): WorkbenchTarget {
    const key = JSON.stringify([data.type, data.source?.branchId, data.source?.messageId, block]);
    let id = identities.get(key);
    if (!id) {
      id = String(identities.size + 1);
      identities.set(key, id);
      records.set(id, []);
    }
    const versions = records.get(id)!;
    const previous = versions.find((item) => item.signature === signature);
    if (previous) return previous.target;
    const target = { type: data.type, id, revision: String(versions.length + 1) };
    versions.push({ target, signature, data });
    return target;
  }

  function lookup(target: WorkbenchTarget) {
    const version = records.get(target.id)?.[Number(target.revision) - 1];
    if (version && version.target.revision === target.revision && version.data.type === target.type) return version.data;
  }

  function get(target: WorkbenchTarget) {
    const value = lookup(target);
    if (!value) throw new Error("该版本的内容已不可用。");
    return value;
  }

  function replyEntry(source: ReplySource): WorkbenchEntry {
    const branch = runtime.getSnapshot().branchesById[source.branchId];
    const label = branch?.sourceId === "agent-b" ? "Agent B" : "Agent A";
    const firstLine = source.content.trimStart().split("\n", 1)[0]!;
    const title = /^(`{3,}|~{3,})chart\b/.test(firstLine) ? "图表回复"
      : firstLine.replace(/[#*`>~|_\s]+/g, " ").trim().slice(0, 72);
    return {
      title: title || "查看回复", detail: label + " · 会话回复", icon: "document",
      target: capture({ type: "reply", source }, source.content),
    };
  }

  // A completed chart can be opened before the rest of its reply has streamed in.
  // Extend a prefix only, never replace a locally edited copy with unrelated model text.
  function fullReply(source: ReplySource) {
    const branch = runtime.getSnapshot().branchesById[source.branchId];
    const original = branch?.messageReader.getMessages().find((message) => message.id === source.messageId);
    const text = original && controller.readText(original);
    return replyEntry(text?.startsWith(source.content) ? { ...source, content: text } : source).target;
  }

  const example = capture({ type: "chart", chart: sample }, "sample");
  const messageTarget = (source: Origin) => ({ type: "chat-message", id: JSON.stringify([source.branchId, source.messageId]) });

  function open(target: WorkbenchTarget, origin: Origin) {
    try {
      store.open(target, { source: messageTarget(origin) });
      dock.current?.show();
    } catch {
      onError("暂时无法在工作台中打开该内容。");
    }
  }

  const prepare = (code: string, signal: AbortSignal) => store.preparePreview("chart", { code }, signal);

  function renderBlock(readSource: () => ReplySource, block: MarkdownBlock,
    navigate: (target: WorkbenchTarget, source: ReplySource) => void) {
    const view = (chart: ChartData, index?: number, sample?: ChartSample) => {
      const source = readSource();
      const large = sample && block.kind === "code" ? { code: block.text, sample } : undefined;
      const target = capture({ type: "chart", source, chart, large }, large?.code ?? JSON.stringify(chart), block.offset);
      navigate(index === undefined ? target : { ...target, at: { point: index } }, source);
    };
    if (block.kind === "code") {
      if (block.language.toLowerCase() === "chart") return <ChartBlock code={block.text} prepare={prepare} onOpen={view}/>;
      return;
    }
    const chart = tableChart(block.rows);
    if (chart) return <button type="button" className={styles.draw} onClick={() => view(chart)}>在工作台绘图</button>;
  }

  store.registerView("replies", ({ requestOpen, active }) => <Replies runtime={runtime} readText={controller.readText} active={active} entry={replyEntry} requestOpen={requestOpen}/>);
  store.registerView("reader", ({ target, requestOpen }) => {
    const record = get(target);
    if (record.type !== "reply") throw new Error("回复不可用。");
    return <article className={styles.reader}>
      <MarkdownMessage content={record.source.content} onOpenLink={(id) => requestOpen({ type: "web", id })}
        renderBlock={(block) => renderBlock(() => record.source, block, requestOpen)}/>
    </article>;
  });
  store.registerView("chart", (props) => {
    const record = get(props.target);
    if (record.type !== "chart") throw new Error("图表不可用。");
    const { source } = record;
    return <ChartPage {...props} data={record.chart} sample={record.large?.sample} reply={source && (() => fullReply(source))}/>;
  });
  store.registerSandboxView("dashboard", ({ target, fail }) => {
    const record = get(target);
    if (record.type !== "dashboard") throw new Error("看板不可用。");
    return <DashboardPreview payload={record.payload} onFailure={fail}/>;
  });
  store.registerView("log", ({ active }) => <RunLog runtime={runtime} active={active}/>);
  store.registerView("stock-list", Stocks);

  store.registerProvider({
    type: "reply", views: ["reader", "replies"],
    shortcuts: [{ title: "会话回复", icon: "document", target: { type: "reply", id: "list" } }],
    search: (query) => recentReplies(runtime, query, query ? 25 : 3, controller.readText).map(replyEntry),
    canOpen: (target) => target.id === "list" || !!lookup(target),
    resolve(target) {
      if (target.id === "list") return { title: "会话回复", icon: "document", view: "replies" };
      const record = get(target);
      if (record.type !== "reply") throw new Error("回复已失效。");
      return { title: replyEntry(record.source).title, icon: "document", view: "reader" };
    },
  });
  store.registerProvider({
    type: "chart", views: ["chart"],
    execution: {
      mode: "worker-canvas", createWorker: createChartWorker,
      input(target) {
        const record = get(target);
        if (record.type === "chart" && record.large) return chartDetailTask(record.large.code);
      },
    },
    search(query) {
      const entries: WorkbenchEntry[] = [];
      for (const versions of records.values()) {
        const { target, data: record } = versions.at(-1)!;
        if (record.type !== "chart" || !record.chart.title.toLowerCase().includes(query.toLowerCase())) continue;
        entries.unshift({ target, title: record.chart.title, icon: "chart",
          detail: target === example ? "示例数据 · 体验图表交互" : "会话图表" });
      }
      return entries.slice(0, query ? 20 : 3);
    },
    canOpen: (target) => !!lookup(target),
    resolve(target) {
      const record = get(target);
      if (record.type !== "chart") throw new Error("图表已失效。");
      return { title: record.chart.title, view: "chart", icon: "chart" };
    },
  });
  store.registerProvider({
    type: "dashboard", views: ["dashboard"], execution: { mode: "sandbox" },
    canOpen: (target) => !!lookup(target),
    resolve: () => ({ title: "经营分析看板", icon: "grid", view: "dashboard" }),
  });
  registerLocalFiles(store);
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
  registerWebPages(store, import.meta.env.VITE_WORKBENCH_EMBED_ORIGINS?.split(","));

  store.registerAction({
    id: "locate", label: "定位原消息",
    when: ({ target }) => !!lookup(target)?.source,
    run({ target }) {
      const source = get(target).source;
      if (!source) throw new Error("找不到原消息。");
      const branch = Array.from(viewport.current?.querySelectorAll<HTMLElement>("[data-branch-id]") ?? [])
        .find((element) => element.dataset.branchId === source.branchId);
      const message = Array.from(branch?.querySelectorAll<HTMLElement>("[data-message-id]") ?? [])
        .find((element) => element.dataset.messageId === source.messageId);
      if (!message) throw new Error("原消息已删除或当前分支不可见。");
      dock.current?.revealChat();
      requestAnimationFrame(() => {
        if (!message.isConnected) return;
        message.scrollIntoView?.({ behavior: "smooth", block: "center", inline: "nearest" });
        message.focus({ preventScroll: true });
      });
    },
  });
  store.registerAction({
    id: "insert", label: "加入输入框", primary: true, clearSelection: true,
    when: ({ target }) => target.type === "stocks" || target.type === "chart",
    enabled: ({ selection }) => !!selection?.ids.length,
    run({ target, selection, output }) {
      const api = composer.current;
      if (!api || !selection) throw new Error("输入框尚未就绪。");
      if (target.type === "stocks" && selection.kind === "stocks") {
        const { id: pluginId, revision } = stockCommands.manifest;
        api.insertReferences({ pluginId, revision, commandId: "list" }, stockChoices(selection.ids));
      } else if (target.type === "chart" && selection.kind === "point" && selection.ids.length === 1) {
        const record = get(target);
        if (record.type !== "chart") throw new Error("请选择有效的数据点。");
        api.insertText(describePoint(record.chart, Number(selection.ids[0]), readChartColumns(output, record.large?.sample)));
      } else throw new Error("请选择有效的内容。");
      dock.current?.revealChat();
      const currentDock = dock.current;
      requestAnimationFrame(() => { if (currentDock && currentDock === dock.current) composer.current?.focus(); });
    },
  });

  const messages: MessageWorkbench = {
    openReply: (source) => open(replyEntry(source).target, source),
    restoreChart: controller.restoreChart,
    renderBlock: (readSource, block) => renderBlock(readSource, block, open),
    openDashboard(source, payload) {
      if (payload.resourceUri !== "ui://analytics-dashboard/index.html") return;
      open(capture({ type: "dashboard", source, payload }, JSON.stringify(payload)), source);
    },
  };
  return { store, messages };
}

export function useChatWorkbench(controller: ExtensionPocRuntimeController, composer: RefObject<ComposerApi | null>,
  viewport: RefObject<HTMLElement | null>, onError: (message: string) => void) {
  const dock = useRef<WorkbenchDock>(null);
  const session = useMemo(() => createChatWorkbench(controller, dock, composer, viewport, onError),
    [controller, composer, viewport, onError]);
  const current = useRef<typeof session | null>(null);
  useEffect(() => {
    current.current = session;
    return () => {
      current.current = null;
      // StrictMode immediately reattaches the same instance. A real scope change releases every view.
      queueMicrotask(() => { if (current.current !== session) session.store.dispose(); });
    };
  }, [session]);
  return { ...session, dock };
}
