// These event names and state shapes belong to this demo, not the reusable SDK.
type ChatAnalyticsEvent =
  | { name: "chat_session_created"; properties: Record<string, never> }
  | { name: "chat_submitted"; properties: Record<string, never> }
  | { name: "agent_run_finished"; properties: { agent: string; outcome: string; duration_ms: number } };
type Track = (event: ChatAnalyticsEvent) => void;

// Structural, read-only ports: no dependency on concrete controllers or agents.
export interface ObservableRuntime {
  subscribe(listener: () => void): () => void;
  getSnapshot(): { branchesById: Readonly<Record<string, { status: string; sourceId?: string }>> };
}
export interface ObservableQueue {
  subscribe(listener: () => void): () => void;
  getSnapshot(): { items: readonly { id: string }[] };
}
export interface ObservableSessions {
  subscribe(listener: () => void): () => void;
  listSessions(): Promise<readonly { id: string }[]>;
}

/** All failures, including a broken analytics sink, stay outside business code. */
function isolated(action: () => void) {
  try { action(); } catch { /* Read-only observation is optional. */ }
}

type Branch = ReturnType<ObservableRuntime["getSnapshot"]>["branchesById"][string];
type Run = { status: string; startedAt?: number };

// IDs, messages, tool arguments and errors never cross the analytics port.
function reportRun(branch: Branch, elapsed: number, track: Track) {
  const agent = branch.sourceId === "agent-a" || branch.sourceId === "agent-b" ? branch.sourceId : "other";
  isolated(() => track({
    name: "agent_run_finished",
    properties: { agent, outcome: branch.status, duration_ms: Math.max(0, elapsed) },
  }));
}

function observeRun(branch: Branch, previous: Run | undefined, track: Track, now: () => number): Run {
  const { status } = branch;
  if (previous?.status === status) { return previous; }
  if (status === "running") { return { status, startedAt: now() }; }
  if (previous?.startedAt === undefined) { return { status }; }
  if (!["completed", "error", "cancelled"].includes(status)) { return { status, startedAt: previous.startedAt }; }
  reportRun(branch, now() - previous.startedAt, track);
  return { status };
}

export function observeRuntime(runtime: ObservableRuntime, track: Track, now = Date.now) {
  const branches = new Map<string, Run>();
  const inspect = () => isolated(() => {
    const current = runtime.getSnapshot().branchesById;
    for (const id of branches.keys()) {
      if (!current[id]) { branches.delete(id); }
    }
    for (const [id, branch] of Object.entries(current)) {
      branches.set(id, observeRun(branch, branches.get(id), track, now));
    }
  });
  inspect();
  return runtime.subscribe(inspect);
}

export function observeQueue(queue: ObservableQueue, track: Track) {
  const seen = new Set(queue.getSnapshot().items.map((item) => item.id));
  return queue.subscribe(() => isolated(() => {
    for (const item of queue.getSnapshot().items) {
      if (seen.has(item.id)) { continue; }
      seen.add(item.id);
      isolated(() => track({ name: "chat_submitted", properties: {} }));
    }
    // Retain only items in this queue; removed payloads are never retained.
    const current = new Set(queue.getSnapshot().items.map((item) => item.id));
    for (const id of seen) {
      if (!current.has(id)) { seen.delete(id); }
    }
  }));
}

function reportCreated(current: Set<string>, previous: Set<string>, track: Track) {
  for (const id of current) {
    if (!previous.has(id)) { isolated(() => track({ name: "chat_session_created", properties: {} })); }
  }
}

// Capture the baseline before a same-tick create. Serialize refreshes so slow responses cannot invent events.
export function observeSessions(sessions: ObservableSessions, track: Track) {
  let active = true;
  let seen: Set<string> | undefined;
  const refresh = async () => {
    if (!active) { return; }
    const current = new Set((await sessions.listSessions()).map((session) => session.id));
    if (!active) { return; }
    if (seen) { reportCreated(current, seen, track); }
    seen = current;
  };
  let pending = refresh().catch(() => {});
  const unsubscribe = sessions.subscribe(() => { pending = pending.then(refresh).catch(() => {}); });
  return () => { active = false; unsubscribe(); };
}
