import { chatData } from "../src/chat/demo/extension-poc/chatHistory";
import type { DemoMessage } from "../src/chat/demo/demoMessage";
import { cadence, stamp, type Task } from "./schedule";
import { orders, tickets, funds } from "./samples";

export const weeklyBrief = [
  "这期重点是 **流式消息渲染、工具调用和工作台状态恢复**。",
  "### 1. 流式消息\n按 `turnId` 归类事件，按消息 ID 合并增量。断线恢复时先排除已处理的事件，防止消息重复。",
  "### 2. MCP 工具调用\n把工具的请求、进度和结果关联到同一次调用。工具出错时保留已生成的回答，单独展示失败原因。",
  "### 3. Workbench\n工作台标签各自保留选区和草稿。关闭侧聊后释放对应的消息流，主聊天继续工作。",
].join("\n\n");

function report(task: Task, result: string) {
  if (/架构周报|architecture review/i.test(task.title)) { return weeklyBrief; }
  if (/订单|经营|sales|orders/i.test(task.title)) { return orders; }
  if (/工单|客服|tickets?|support/i.test(task.title)) { return tickets; }
  if (/基金|fund/i.test(task.title)) { return funds([]); }
  return result;
}

export function taskMessages(task: Task, offset = 0): DemoMessage[] {
  if (!task.runs.length) {
    return [
      { id: task.id + "-request", role: "user", content: `${cadence(task)} · ${task.title}` },
      { id: task.id + "-scheduled", role: "assistant", content: "已创建定时任务。首次运行后，结果会保存在这个对话中。" },
    ];
  }
  return task.runs.slice(offset).flatMap(({ at, result }, i): DemoMessage[] => {
    const id = `${task.id}-${offset + i}`;
    const date = new Date(at).toLocaleDateString("zh-CN", { year: "numeric", month: "long", day: "numeric" });
    const title = task.title.replace(/[^\p{L}\p{N}\p{Zs}，。！？、.-]/gu, " ");
    return [
      { id: id + "-request", role: "user", content: `定时任务 · ${stamp(at)}\n${task.title}` },
      { id: id + "-report", role: "assistant",
        content: `## ${title} · ${date}\n\n${report(task, result)}\n\n*模拟结果 · Offline demo*` },
    ];
  });
}

// One ordinary session per task. Append missing runs without replacing any follow-up turns.
export class TaskChats {
  private readonly sessions = new Map<string, { id: string; runs: number; title: string }>();

  titleFor(threadId: string) {
    const id = threadId.split(":")[0];
    return [...this.sessions.values()].find(item => item.id === id)?.title;
  }

  async open(task: Task) {
    let session = this.sessions.get(task.id);
    if (!session) {
      const { id } = await chatData.createSession();
      session = { id, runs: -1, title: task.title };
      this.sessions.set(task.id, session);
      await chatData.renameSession(id, task.title);
    }
    const { id, runs } = session;
    if (runs === task.runs.length) { return { id, reload: false }; }
    const messages = await chatData.getHistory(id);
    await chatData.saveHistory(id, [...messages, ...taskMessages(task, Math.max(runs, 0))]);
    session.runs = task.runs.length;
    return { id, reload: runs >= 0 };
  }
}
