import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { parseJson, type ResponseTraceEntry, type ResponseTraceRecord } from "./responseTrace";
import styles from "./ResponseTraceDialog.module.css";

export interface ResponseTraceDialogProps {
  open: boolean;
  trace?: ResponseTraceRecord;
  onClose(): void;
}

function cycleFocus(event: KeyboardEvent, panel: HTMLElement) {
  const targets = Array.from(panel.querySelectorAll<HTMLElement>('button:not([disabled]), summary, [tabindex="0"]'))
    .filter((element) => !element.closest("details:not([open])") || element.tagName === "SUMMARY");
  const first = targets[0];
  const last = targets.at(-1);
  const active = document.activeElement;
  const boundary = event.shiftKey ? first : last;
  if (active !== boundary && active !== panel && active !== panel.querySelector("section[tabindex='-1']")) { return; }
  event.preventDefault();
  (event.shiftKey ? last : first)?.focus();
}

function handleDialogKey(event: KeyboardEvent, panel: HTMLElement, close: () => void) {
  if (event.key === "Tab") { cycleFocus(event, panel); }
  if (event.key !== "Escape") { return; }
  event.preventDefault();
  event.stopPropagation();
  close();
}

function trapFocus(panel: HTMLElement, close: () => void) {
  const handleKey = (event: KeyboardEvent) => handleDialogKey(event, panel, close);
  const handleFocus = (event: FocusEvent) => {
    if (event.target instanceof Node && !panel.contains(event.target)) { panel.focus(); }
  };
  const controller = new AbortController();
  document.addEventListener("keydown", handleKey, { capture: true, signal: controller.signal });
  document.addEventListener("focusin", handleFocus, { signal: controller.signal });
  return () => controller.abort();
}

function focusDialog(panel: HTMLElement, close: () => void) {
  const previous = document.activeElement;
  const overflow = document.body.style.overflow;
  document.body.style.overflow = "hidden";
  panel.focus();
  const release = trapFocus(panel, close);
  return () => {
    document.body.style.overflow = overflow;
    release();
    if (previous instanceof HTMLElement && previous.isConnected) { previous.focus({ preventScroll: true }); }
  };
}

interface OverviewProps {
  trace?: ResponseTraceRecord;
  selectEntry(id: string): void;
}

function timing(trace: ResponseTraceRecord, entry: ResponseTraceEntry) {
  const total = Math.max(1, trace.durationMs);
  const start = Math.min(100, Math.max(0, (entry.startedAt - trace.startedAt) / total * 100));
  const duration = entry.endedAt === undefined ? undefined : Math.max(0, entry.endedAt - entry.startedAt);
  const width = Math.min(100 - start, (duration ?? 0) / total * 100);
  return { duration, style: { left: `${start}%`, width: `${width}%` } };
}

interface DurationProps extends OverviewProps {
  trace: ResponseTraceRecord;
  entry: ResponseTraceEntry;
  index: number;
}

function DurationBar({ trace, entry, index, selectEntry }: DurationProps) {
  const { duration, style } = timing(trace, entry);
  const name = entry.name ?? entry.type;
  const elapsed = duration === undefined ? undefined : `${duration} ms`;
  return <div className={styles.chartRow}>
    <span className={styles.eventName} title={name}>{name}</span>
    <div className={styles.track}>
      <button type="button" className={`${styles.bar} ${styles[`color${index % 4}`]}`} style={style}
        aria-label={`${name} · ${elapsed ?? "耗时未上报"}`} onClick={() => selectEntry(entry.id)} />
    </div>
    <span className={styles.duration}>{elapsed ?? "—"}</span>
  </div>;
}

function Timeline({ trace, selectEntry }: OverviewProps) {
  return <section className={styles.chart} aria-label="事件耗时图">
    <div className={styles.chartTitle}>总耗时 <strong>{trace ? `${trace.durationMs} ms` : "—"}</strong></div>
    <div className={styles.axis}><span>0 ms</span><span>{trace?.durationMs ?? 0} ms</span></div>
    {trace?.entries.map((entry, index) =>
      <DurationBar key={entry.id} trace={trace} entry={entry} index={index} selectEntry={selectEntry}/>)}
  </section>;
}

function Events({ trace, selectEntry }: OverviewProps) {
  return <table className={styles.events}>
    <thead><tr><th scope="col">event</th><th scope="col">content</th></tr></thead>
    <tbody>{trace?.entries.map((entry) => <tr key={entry.id}>
      <td><span className={styles.eventName}>{entry.name ?? entry.type}</span></td>
      <td><button type="button" className={styles.content} data-entry-id={entry.id}
        aria-label={`查看 ${entry.name ?? entry.type} 内容`} onClick={() => selectEntry(entry.id)}>
        {preview(entry.content)}
      </button></td>
    </tr>)}</tbody>
  </table>;
}

function EntryDetails({ entry, onBack }: { entry: ResponseTraceEntry; onBack(): void }) {
  const detail = useRef<HTMLElement>(null);
  useEffect(() => { detail.current?.focus(); }, []);
  return <section ref={detail} className={styles.details} aria-label="事件详情" tabIndex={-1}>
    <button type="button" onClick={onBack}>← 返回列表</button>
    <h3>{entry.name ?? entry.type}</h3>
    <Data value={entry.content} />
    {entry.details !== undefined && <details className={styles.rawDetails}>
      <summary>完整数据</summary><Data value={entry.details} />
    </details>}
  </section>;
}

function restoreScroll(overview: HTMLElement | null, id: string | undefined, top: number) {
  if (!overview || id === undefined) { return; }
  overview.scrollTop = top;
  Array.from(overview.querySelectorAll<HTMLElement>("[data-entry-id]"))
    .find((button) => button.dataset.entryId === id)?.focus({ preventScroll: true });
}

function TraceInspector({ trace }: { trace?: ResponseTraceRecord }) {
  const overview = useRef<HTMLDivElement>(null);
  const [selection, setSelection] = useState<{ id?: string; top: number; open: boolean }>({ top: 0, open: false });
  const entry = selection.open && trace?.entries.find((item) => item.id === selection.id);
  useEffect(() => {
    if (!entry) { restoreScroll(overview.current, selection.id, selection.top); }
  }, [entry, selection]);
  const selectEntry = (id: string) => setSelection({ id, top: overview.current?.scrollTop ?? 0, open: true });
  if (entry) { return <EntryDetails entry={entry} onBack={() => setSelection({ ...selection, open: false })}/>; }
  return <div className={styles.overview} ref={overview}>
    <Timeline trace={trace} selectEntry={selectEntry}/>
    <Events trace={trace} selectEntry={selectEntry}/>
    {!trace?.entries.length && <p className={styles.empty}>暂无事件记录</p>}
  </div>;
}

function useDialogFocus(open: boolean, onClose: () => void) {
  const panel = useRef<HTMLDivElement>(null);
  const close = useEffectEvent(onClose);
  useEffect(() => {
    if (open && panel.current) { return focusDialog(panel.current, close); }
  }, [open]);
  return panel;
}

/** Event names, contents and intervals are supplied by the integration. */
export function ResponseTraceDialog({ open, trace, onClose }: ResponseTraceDialogProps) {
  const titleId = useId();
  const panelRef = useDialogFocus(open, onClose);
  if (!open || typeof document === "undefined") { return null; }
  return createPortal(<div className={styles.backdrop} onClick={(event) => { if (event.target === event.currentTarget) { onClose(); } }}>
    <div className={styles.dialog} ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
      <header className={styles.header}>
        <h2 id={titleId}>AI 响应过程</h2>
        <button type="button" onClick={onClose} aria-label="关闭响应过程">×</button>
      </header>
      <TraceInspector trace={trace} key={trace?.id}/>
    </div>
  </div>, document.body);
}

function Data({ value }: { value: unknown }) {
  const parsed = typeof value === "string" ? parseJson(value) : value;
  const formatted = typeof parsed === "string" ? parsed : JSON.stringify(parsed, null, 2);
  return <pre className={styles.data}>{formatted ?? String(parsed)}</pre>;
}

function preview(value: unknown): string {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text || "—";
}
