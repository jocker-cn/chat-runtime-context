import type { ChatRequest } from "./reply";

export type Status = "active" | "paused" | "completed";
type Plan = { title: string; time: string; weekday?: number; once?: number };
export type Task = Plan & { id: string; status: Status; next: number; runs: { at: number; result: string }[]; last?: number; result?: string };

const days = "日一二三四五六";
const weekdays = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const pad = (n: number) => String(n).padStart(2, "0");
export const stamp = (ms: number) => new Date(ms).toLocaleString("zh-CN", {
  month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
});

export function cadence(plan: Plan) {
  if (plan.once) { return "仅一次 · " + stamp(plan.once); }
  if (import.meta.env.MODE === "english" && plan.weekday !== undefined) {
    const day = weekdays[plan.weekday]!;
    return "Every " + day[0]!.toUpperCase() + day.slice(1) + " at " + plan.time;
  }
  return (plan.weekday === undefined ? "每天" : "每周" + days[plan.weekday]) + " " + plan.time;
}

export function nextRun(plan: Plan, now: number) {
  if (plan.once) { return plan.once; }
  const date = new Date(now);
  const [hours, minutes] = plan.time.split(":").map(Number);
  date.setHours(hours, minutes, 0, 0);
  if (plan.weekday !== undefined) { date.setDate(date.getDate() + (plan.weekday - date.getDay() + 7) % 7); }
  if (date.getTime() <= now) { date.setDate(date.getDate() + (plan.weekday === undefined ? 1 : 7)); }
  return date.getTime();
}

function parseTime(match: RegExpMatchArray | null) {
  if (!match) { return "09:00"; }
  let hour = Number(match[2]);
  const minute = match[3] === "半" ? 30 : Number(match[3] ?? 0);
  if (hour > 23 || minute > 59 || (match[4] && (hour < 1 || hour > 12))) { return; }
  if (/下午|晚上|pm/i.test(match[0]) && hour < 12) { hour += 12; }
  if (/中午/.test(match[0]) && hour < 11) { hour += 12; }
  if (/凌晨|am/i.test(match[0]) && hour === 12) { hour = 0; }
  return `${pad(hour)}:${pad(minute)}`;
}

function chineseHour(digits: string) {
  const value = digits.replace("两", "二");
  if (value === "十") { return "10"; }
  const unit = "零一二三四五六七八九".indexOf(value.at(-1)!);
  return String(value.startsWith("十") ? 10 + unit : unit);
}

export function parseTask(text: string, now: number): Plan | undefined {
  const delay = text.match(/(?:in\s+)?(\d+)\s*(秒后|分钟后|seconds?\b|minutes?\b)/i);
  const weekly = text.match(/每(?:周|星期)([一二三四五六日天])|every\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)/i);
  const weekday = weekly && (weekly[1] ? days.indexOf(weekly[1].replace("天", "日")) : weekdays.indexOf(weekly[2].toLowerCase()));
  const normalized = text.replace(/(十[一二]?|[一二三四五六七八九两])(?=\s*点)/g,
    digits => chineseHour(digits));
  const clock = normalized.match(/(早上|上午|下午|晚上|凌晨|中午|\bat\s+)?\s*(\d{1,2})\s*(?:[:：点时]\s*(半|\d{1,2})?分?|(?=(?:am|pm)\b))\s*(am|pm)?/i);
  const time = parseTime(clock);
  const title = normalized.replace(delay?.[0] ?? "", "").replace(weekly?.[0] ?? "", "").replace(clock?.[0] ?? "", " ")
    .replace(/每天|每日|明天|every\s+(day|morning)|\bdaily\b|\btomorrow\b/gi, "").replace(/^[\s,，、:：-]+|[\s,，、:：-]+$/g, "");
  if (!title || !time || /每月|每小时|monthly|hourly/i.test(text)) { return; }
  if (delay) { return { title, time, once: now + Number(delay[1]) * (/秒|second/i.test(delay[2]) ? 1000 : 60000) }; }
  if (/明天|tomorrow/i.test(text)) {
    const date = new Date(now);
    date.setDate(date.getDate() + 1);
    date.setHours(Number(time.slice(0, 2)), Number(time.slice(3)), 0, 0);
    return { title, time, once: date.getTime() };
  }
  return { title, time, weekday: weekday ?? undefined };
}

function run(task: Task, now: number): Task {
  const title = task.title;
  const result = /架构周报|architecture review/i.test(title) ? "本周重点：流式消息、MCP 工具调用与工作台状态恢复。"
    : /订单|经营|sales|orders/i.test(title) ? "渠道订单共 1,240 单，线上 780 单，门店 460 单。"
    : /工单|客服|tickets?|support/i.test(title) ? "新增 450 件，解决 470 件，积压净减少 20 件。"
    : /基金|fund/i.test(title) ? "基金 A 收于 109 点，基金 B 收于 104 点。"
    : `提醒：${title}`;
  return { ...task, status: task.once ? "completed" : "active", next: nextRun(task, now), runs: [...task.runs, { at: now, result }], last: now, result };
}

export class TaskBook {
  private tasks: Task[] = [];
  private readonly listeners = new Set<() => void>();
  private readonly receipts = new Map<string, string>();
  snapshot = () => this.tasks;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private update(tasks: Task[]) {
    this.tasks = tasks;
    this.listeners.forEach(fn => fn());
  }

  add(plan: Plan, now = Date.now()) {
    const task: Task = { ...plan, id: crypto.randomUUID(), runs: [], next: nextRun(plan, now), status: "active" };
    this.update([task, ...this.tasks]);
    return task;
  }

  change(id: string, action: "pause" | "resume" | "run" | "delete", now = Date.now()) {
    const task = this.tasks.find(t => t.id === id);
    if (!task) { return; }
    if (action === "delete") { this.update(this.tasks.filter(t => t !== task)); return; }
    const next: Task = action === "run" ? run(task, now)
      : { ...task, status: action === "pause" ? "paused" : "active", next: nextRun(task, now) };
    this.update(this.tasks.map(t => t === task ? next : t));
  }

  tick(now = Date.now()) {
    const due = (t: Task) => t.status === "active" && t.next <= now;
    if (this.tasks.some(due)) { this.update(this.tasks.map(t => due(t) ? run(t, now) : t)); }
  }

  // Both comparison agents receive the same submission. Only create one task.
  submit(input: ChatRequest, enabled = true) {
    const formal = input.parts?.some(p => p.kind === "reference" &&
      ((p.pluginId === "schedule" && p.commandId === "create") ||
       (p.pluginId === "auto:plugin:schedule" && p.commandId === "use")));
    const literal = /^\s*@schedule(?=\s|$)/i;
    if (!enabled || (!formal && !literal.test(input.message))) { return; }
    const key = input.submissionId ?? input.turnId ?? input.runId;
    const previous = this.receipts.get(key);
    if (previous) { return previous; }
    const plan = parseTask(input.message.replace(literal, "").replace("[Schedule]", "").replace("[定时任务]", "").trim(), Date.now());
    if (!plan) { return "请给出任务内容和时间，例如「每天早上 9 点汇总订单」或「每周五 17:00 整理工单」。"; }
    const task = this.add(plan);
    const title = task.title.replace(/[^\p{L}\p{N}\p{Zs}，。！？、.-]/gu, " ");
    const message = `### 已创建定时任务 · Scheduled\n\n**${title}**\n\n- 频率：${cadence(task)}\n- 下次运行：${stamp(task.next)}（本地时间）\n\n在左侧「定时任务」管理或立即试运行。仅在演示页面打开时模拟执行。`;
    this.receipts.set(key, message);
    return message;
  }
}
