import type { WorkerExecution, WorkerReply, WorkerRequest } from "./contract";

interface Job {
  type: string;
  tab?: { id: string; allowed(): boolean };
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

const cancelled = () => new DOMException("Resource task cancelled.", "AbortError");
const expired = () => new Error("Resource processing timed out. Try again.");

/** A single CPU slot per workbench. Hidden tabs park, and an active tab preempts a preview. */
export class ResourceScheduler {
  private queue: Job[] = [];
  private active?: string;
  private running?: Running;
  private pending?: { job: Job; timer: ReturnType<typeof setTimeout> };
  private nextId = 0;
  private closed = false;

  activate(tabId?: string) {
    if (this.active === tabId) { return; }
    this.active = tabId;
    this.schedule();
  }

  run(type: string, execution: WorkerExecution, input: unknown, signal: AbortSignal, tab?: Job["tab"]): Promise<unknown> {
    if (this.closed || signal.aborted) { return Promise.reject(cancelled()); }
    if (this.queue.length >= 32 || (!tab && this.queue.filter((job) => !job.tab).length >= 16)) {
      return Promise.reject(new Error("Too many resources are queued. Try again later."));
    }
    return this.enqueue({ type, tab, input, execution, remaining: execution.timeoutMs ?? 10000 }, signal);
  }

  private enqueue(request: Omit<Job, "finish">, signal: AbortSignal) {
    return new Promise<unknown>((resolve, reject) => {
      const abort = () => job.finish(cancelled(), true);
      const job: Job = { ...request, finish: (value, failed) => {
        if (!this.dequeue(job)) { return; }
        signal.removeEventListener("abort", abort);
        if (failed) { reject(value); } else { resolve(value); }
        this.schedule();
      } };
      signal.addEventListener("abort", abort, { once: true });
      this.queue.push(job);
      this.schedule();
    });
  }

  private dequeue(job: Job) {
    const index = this.queue.indexOf(job);
    if (index < 0) { return false; }
    this.queue.splice(index, 1);
    if (this.running?.job === job) { this.stop(); }
    return true;
  }

  cancel(type: string) {
    for (const job of [...this.queue]) {
      if (job.type === type) { job.finish(cancelled(), true); }
    }
  }

  dispose() {
    this.closed = true;
    clearTimeout(this.pending?.timer);
    this.pending = undefined;
    for (const job of [...this.queue]) job.finish(cancelled(), true);
  }

  private next() {
    return this.queue.find((job) => job.tab && job.tab.id === this.active)
      ?? this.queue.find((job) => !job.tab);
  }

  private schedule() {
    if (this.closed) { return; }
    const next = this.next();
    if (this.running && this.running.job === next) { return; }
    // A busy worker cannot service a cancellation message. Restart from immutable input on resume.
    this.stop();
    // Later previews must not keep postponing the first one in the queue.
    if (this.pending?.job === next) { return; }
    clearTimeout(this.pending?.timer);
    this.pending = undefined;
    if (next) { this.defer(next); }
  }

  private defer(next: Job) {
    const timer = setTimeout(() => {
      this.pending = undefined;
      this.start(next);
    }, next.tab ? 0 : 32);
    this.pending = { job: next, timer };
  }

  private stop() {
    const task = this.running;
    if (!task) { return; }
    this.running = undefined;
    clearTimeout(task.timer);
    task.job.remaining -= Math.max(0, performance.now() - task.started);
    task.worker.onmessage = task.worker.onerror = task.worker.onmessageerror = null;
    task.worker.terminate();
  }

  private listen(job: Job, worker: Worker, id: number) {
    const current = () => this.running?.worker === worker;
    this.running = {
      job, worker, started: performance.now(),
      timer: setTimeout(() => { if (current()) { job.finish(expired(), true); } }, job.remaining),
    };
    worker.onerror = (event) => {
      event.preventDefault();
      if (current()) { job.finish(new Error("Resource processing failed. Try again."), true); }
    };
    worker.onmessageerror = () => this.onReadError(job, worker);
    worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
      if (current() && data?.id === id) { this.complete(job, data); }
    };
  }

  private onReadError(job: Job, worker: Worker) {
    if (this.running?.worker === worker) { job.finish(new Error("Could not read the worker result."), true); }
  }

  private complete(job: Job, data: WorkerReply) {
    if (data.ok === true) { job.finish(data.output); return; }
    const message = typeof data.error === "string" ? data.error.slice(0, 200) : "Invalid worker result.";
    job.finish(new Error(message), true);
  }

  private start(job: Job) {
    if (this.closed || this.next() !== job) { return; }
    if (job.remaining <= 0) { return job.finish(expired(), true); }
    const id = ++this.nextId;
    try {
      if (job.tab && !job.tab.allowed()) { return job.finish(new Error("Resource unavailable or access denied."), true); }
      const worker = job.execution.createWorker();
      this.listen(job, worker, id);
      worker.postMessage({ id, mode: job.tab ? job.execution.mode : "worker", input: job.input } satisfies WorkerRequest);
    } catch {
      job.finish(new Error("Could not start the worker. Check browser support and site permissions."), true);
    }
  }
}
