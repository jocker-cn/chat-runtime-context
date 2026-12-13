import type { WorkerExecution, WorkerReply, WorkerRequest } from "./contract";

interface Job {
  type: string;
  tabId?: string;
  execution: WorkerExecution;
  input: unknown;
  remaining: number;
  finish(value: unknown, failed?: boolean): void;
}

interface Running {
  job: Job;
  worker: Worker;
  started: number;
  timer: ReturnType<typeof setTimeout>;
}

const cancelled = () => new DOMException("资源任务已取消。", "AbortError");
const expired = () => new Error("资源计算超时，请重试。");

/** A single CPU slot per workbench. Hidden tabs park, and an active tab preempts a preview. */
export class ResourceScheduler {
  private queue: Job[] = [];
  private active?: string;
  private running?: Running;
  private timer?: ReturnType<typeof setTimeout>;
  private nextId = 0;
  private closed = false;

  activate(tabId?: string) {
    if (this.active === tabId) return;
    this.active = tabId;
    this.schedule();
  }

  run(type: string, execution: WorkerExecution, input: unknown, signal: AbortSignal, tabId?: string): Promise<unknown> {
    if (this.closed || signal.aborted) return Promise.reject(cancelled());
    if (this.queue.length >= 32 || (!tabId && this.queue.filter((job) => !job.tabId).length >= 16)) {
      return Promise.reject(new Error("等待处理的资源过多，请稍后重试。"));
    }
    return new Promise((resolve, reject) => {
      const abort = () => job.finish(cancelled(), true);
      const job: Job = {
        type, tabId, input, execution, remaining: execution.timeoutMs ?? 10000,
        finish: (value, failed = false) => {
          const index = this.queue.indexOf(job);
          if (index < 0) return;
          this.queue.splice(index, 1);
          signal.removeEventListener("abort", abort);
          if (this.running?.job === job) this.stop();
          if (failed) reject(value);
          else resolve(value);
          this.schedule();
        },
      };
      signal.addEventListener("abort", abort, { once: true });
      this.queue.push(job);
      this.schedule();
    });
  }

  cancel(type: string) {
    for (const job of [...this.queue]) if (job.type === type) job.finish(cancelled(), true);
  }

  dispose() {
    this.closed = true;
    clearTimeout(this.timer);
    for (const job of [...this.queue]) job.finish(cancelled(), true);
  }

  private next() {
    return this.queue.find((job) => !!job.tabId && job.tabId === this.active)
      ?? this.queue.find((job) => !job.tabId);
  }

  private schedule() {
    if (this.closed) return;
    const next = this.next();
    if (this.running) {
      if (this.running.job === next) return;
      // A busy worker cannot service a cancellation message. Restart from immutable input on resume.
      this.stop();
    }
    clearTimeout(this.timer);
    if (!next) return;
    // Let the browser paint the tab and process input before copying a payload.
    this.timer = setTimeout(() => this.start(next), next.tabId ? 0 : 32);
  }

  private stop() {
    const task = this.running;
    if (!task) return;
    this.running = undefined;
    clearTimeout(task.timer);
    task.job.remaining -= Math.max(0, performance.now() - task.started);
    task.worker.onmessage = task.worker.onerror = task.worker.onmessageerror = null;
    task.worker.terminate();
  }

  private start(job: Job) {
    if (this.closed || this.next() !== job) return;
    if (job.remaining <= 0) return job.finish(expired(), true);
    const id = ++this.nextId;
    try {
      const worker = job.execution.createWorker();
      const current = () => this.running?.worker === worker;
      this.running = {
        job, worker, started: performance.now(),
        timer: setTimeout(() => { if (current()) job.finish(expired(), true); }, job.remaining),
      };
      worker.onerror = (event) => {
        event.preventDefault();
        if (current()) job.finish(new Error("资源计算失败，请重试。"), true);
      };
      worker.onmessageerror = () => {
        if (current()) job.finish(new Error("无法读取资源计算结果。"), true);
      };
      worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
        if (!current() || data?.id !== id) return;
        if (data.ok === true) job.finish(data.output);
        else job.finish(new Error(typeof data.error === "string" ? data.error.slice(0, 200) : "资源计算结果无效。"), true);
      };
      worker.postMessage({ id, mode: job.tabId ? job.execution.mode : "worker", input: job.input } satisfies WorkerRequest);
    } catch {
      job.finish(new Error("无法启动资源计算，请检查浏览器的 Worker 支持和站点权限。"), true);
    }
  }
}
