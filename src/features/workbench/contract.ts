import type { ComponentType } from "react";

/** Canonical within one host scope. The reading position never identifies a new resource. */
export interface WorkbenchTarget {
  type: string;
  id: string;
  revision?: string;
  at?: Readonly<Record<string, string | number>>;
}

export interface WorkbenchSelection {
  kind: string;
  ids: readonly string[];
}

export type WorkbenchIcon = "chat" | "document" | "chart" | "globe" | "list" | "activity" | "grid" | "folder";

export interface WorkbenchEntry {
  title: string;
  detail?: string;
  icon?: WorkbenchIcon;
  target: WorkbenchTarget;
  source?: WorkbenchTarget;
}

export interface ResourceView {
  title: string;
  icon?: WorkbenchIcon;
  view: string;
  /** Native providers can resolve read-only data for this tab, without a separate cache. */
  output?: unknown;
}

/** Registered by trusted host code. Messages and URLs may never pick a worker or its runtime. */
export interface WorkerExecution {
  mode: "worker" | "worker-canvas";
  /** A fresh, host-bundled module worker per job. Only output buffers are transferred. */
  createWorker(): Worker;
  /** Supply a cheap, replayable input. Undefined skips computation for a prevalidated small result. */
  input(target: WorkbenchTarget): unknown;
  /** Running time only. Parked tabs do not consume this budget. */
  timeoutMs?: number;
}

export type ResourceExecution = { mode: "native" } | { mode: "sandbox" } | WorkerExecution;

export interface WorkerRequest<Input = unknown> {
  id: number;
  mode: WorkerExecution["mode"];
  input: Input;
}

export type WorkerReply<Output = unknown> =
  | { id: number; ok: true; output: Output }
  | { id: number; ok: false; error: string };

export interface ResourceProvider {
  type: string;
  /** Only host-installed renderers are eligible. A result cannot name arbitrary code. */
  views: readonly string[];
  /** Omitted for a lightweight native view. Sandbox views require explicit host approval. */
  execution?: ResourceExecution;
  shortcuts?: readonly WorkbenchEntry[];
  /** Synchronous recognition for direct addresses, without issuing a request. */
  matchInput?(value: string): WorkbenchEntry | undefined;
  inputHint?: string;
  /** An empty query requests suggestions. */
  search?(query: string, signal: AbortSignal): readonly WorkbenchEntry[] | Promise<readonly WorkbenchEntry[]>;
  /** Also checked when reusing an existing tab and before running an action. */
  canOpen?(target: WorkbenchTarget): boolean;
  resolve(target: WorkbenchTarget, signal: AbortSignal): ResourceView | Promise<ResourceView>;
}

export interface WorkbenchViewProps {
  target: WorkbenchTarget;
  /** Scoped to this tab generation. The adapter interprets the native or worker result. */
  output?: unknown;
  active: boolean;
  signal: AbortSignal;
  selection: WorkbenchSelection | null;
  setSelection(value: WorkbenchSelection | null): void;
  requestOpen(next: WorkbenchTarget): void;
  fail(reason: unknown): void;
}

/** A trusted component owns the entire area below the workbench controls. */
export type WorkbenchView = ComponentType<WorkbenchViewProps>;

export interface ActionContext {
  target: WorkbenchTarget;
  output?: unknown;
  source?: WorkbenchTarget;
  selection: WorkbenchSelection | null;
}

export interface WorkbenchAction {
  id: string;
  label: string;
  primary?: boolean;
  /** Return false to hide an unrelated action. */
  when(context: ActionContext): boolean;
  enabled?(context: ActionContext): boolean;
  run(context: ActionContext, signal: AbortSignal): void | Promise<void>;
  clearSelection?: boolean;
}

export interface OpenOptions {
  source?: WorkbenchTarget;
  mode?: "reuse" | "new";
  focus?: boolean;
}
