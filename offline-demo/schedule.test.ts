import { expect, it } from "vitest";
import { nextRun, parseTask, TaskBook } from "./schedule";

const now = new Date(2026, 11, 21, 10).getTime();

it.each([
  ["每天早上 9 点汇总订单", "09:00", "汇总订单"],
  ["每天下午三点半 复核基金", "15:30", "复核基金"],
  ["Summarize channel orders every day at 9 AM", "09:00", "Summarize channel orders"],
  ["Review support tickets every Friday at 4 PM", "16:00", "Review support tickets"],
  ["every day at 6:45 pm review tickets", "18:45", "review tickets"],
  ["每天 15:30 分析基金走势", "15:30", "分析基金走势"],
])("parses %s", (text, time, title) => {
  expect(parseTask(text, now)).toMatchObject({ title, time });
});

it("uses local calendar days, respects pause and advances the schedule after running", () => {
  const book = new TaskBook();
  const item = book.add(parseTask("每天 9:30 汇总订单", now)!, now);
  expect(item.next).toBe(new Date(2026, 11, 22, 9, 30).getTime());
  book.change(item.id, "pause", now);
  book.tick(item.next);
  expect(book.snapshot()[0].last).toBeUndefined();
  book.change(item.id, "resume", item.next - 1);
  book.tick(item.next);
  expect(book.snapshot()[0].result).toContain("1,240");
  expect(book.snapshot()[0].next).toBe(new Date(2026, 11, 23, 9, 30).getTime());
  const friday = parseTask("每周五 16:00 整理客服工单", now)!;
  expect(nextRun(friday, now)).toBe(new Date(2026, 11, 25, 16).getTime());
});

it("creates once across both agents, including a one-shot demo that completes", () => {
  const book = new TaskBook();
  const chat = { threadId: "sales:agent-a", runId: "a", message: "[Schedule] 10 秒后提醒我开会",
    submissionId: "shared", parts: [{ kind: "reference" as const, pluginId: "schedule", commandId: "create", revision: 1, refId: "1" }] };
  const receipt = book.submit(chat);
  expect(receipt).toContain("已创建");
  expect(book.submit({ ...chat, threadId: "sales:agent-b", runId: "b" })).toBe(receipt);
  expect(book.snapshot()).toHaveLength(1);
  book.tick(book.snapshot()[0].next);
  expect(book.snapshot()[0].status).toBe("completed");
  expect(book.submit({ ...chat, parts: [], message: "日常提醒" })).toBeUndefined();
  expect(book.submit(chat, false)).toBeUndefined();
});

it("schedules only with the explicit task plugin, never through the general skill library", () => {
  const book = new TaskBook();
  const chat = { threadId: "main", runId: "r", message: "[定时任务] 每天早上 9 点汇总订单" };
  const ref = { kind: "reference" as const, pluginId: "auto:plugin:schedule", commandId: "use", revision: 1, refId: "1" };
  expect(book.submit({ ...chat, parts: [{ ...ref, pluginId: "auto:skills" }] })).toBeUndefined();
  expect(book.submit({ ...chat, parts: [ref] })).toContain("已创建");
  expect(book.snapshot()[0].title).not.toContain("定时任务");
});
