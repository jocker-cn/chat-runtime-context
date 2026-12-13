import { workspaceRequest } from "../../../features/workspaceApi";
import type { DemoMessage } from "../demoMessage";

export interface PocChatSession {
  id: string;
  title: string;
}

/** Serialize writes within one chat. Switching sessions never waits on an unrelated transcript. */
export function createChatData() {
  const listeners = new Set<() => void>();
  const pending = new Map<string, Promise<void>>();
  const versions = new Map<string, number>();
  const changed = () => listeners.forEach((listener) => listener());
  const path = (id: string) => `/sessions/${encodeURIComponent(id)}`;
  const write = (id: string, operation: () => Promise<void>) => {
    const previous = pending.get(id);
    const job = previous ? previous.catch(() => {}).then(operation) : operation();
    pending.set(id, job);
    return job.finally(() => { if (pending.get(id) === job) { pending.delete(id); } });
  };
  return {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    async listSessions() {
      const items = await workspaceRequest<PocChatSession[] | null>("/sessions");
      return Array.isArray(items) ? items.filter((item) => typeof item?.id === "string" && item.id) : [];
    },
    async getSession(id: string) {
      await pending.get(id)?.catch(() => {});
      const session = await workspaceRequest<PocChatSession | null>(path(id));
      return { id, title: session?.title || "新对话" };
    },
    async createSession() {
      const session = await workspaceRequest<PocChatSession>("/sessions", "POST");
      if (!session?.id) { throw new Error("暂时无法创建对话，请稍后重试。"); }
      changed();
      return { id: session.id, title: session.title || "新对话" };
    },
    renameSession(id: string, title: string) {
      return write(id, async () => {
        await workspaceRequest(`${path(id)}/title`, "PUT", { title });
        changed();
      });
    },
    async getHistory(id: string) {
      await pending.get(id)?.catch(() => {});
      const result = await workspaceRequest<{ revision: number; messages: DemoMessage[] }>(`${path(id)}/messages`);
      // Display an empty transcript on an empty response. Never invent a write revision.
      if (!Number.isSafeInteger(result?.revision)) {
        versions.delete(id);
        if (result == null || (Array.isArray(result) && !result.length)) { return []; }
        throw new Error("聊天记录缺少版本，请重试。");
      }
      if (result.messages != null && !Array.isArray(result.messages)) { throw new Error("聊天记录格式错误，请重试。"); }
      versions.set(id, Math.max(result.revision, versions.get(id) ?? 0));
      return result.messages ?? [];
    },
    saveHistory(id: string, messages: DemoMessage[]) {
      const snapshot = structuredClone(messages);
      return write(id, async () => {
        const revision = versions.get(id);
        if (revision === undefined) { throw new Error("请先加载会话。"); }
        // Yield after capturing this turn, before encoding a multi-MB history in the write queue.
        if (snapshot.some(({ content }) => typeof content === "string" && content.length > 65536)) {
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
        }
        const saved = await workspaceRequest<{ revision: number }>(`${path(id)}/messages`, "PUT", { revision, messages: snapshot });
        versions.set(id, saved.revision);
        changed();
      });
    },
  };
}

export const chatData = createChatData();
