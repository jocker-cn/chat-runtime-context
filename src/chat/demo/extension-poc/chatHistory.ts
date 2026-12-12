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
    return job.finally(() => { if (pending.get(id) === job) pending.delete(id); });
  };
  return {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    listSessions: () => workspaceRequest<PocChatSession[]>("/sessions"),
    async getSession(id: string) {
      await pending.get(id)?.catch(() => {});
      return workspaceRequest<PocChatSession>(path(id));
    },
    async createSession() {
      const session = await workspaceRequest<PocChatSession>("/sessions", "POST");
      changed();
      return session;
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
      versions.set(id, Math.max(result.revision, versions.get(id) ?? 0));
      return result.messages;
    },
    saveHistory(id: string, messages: DemoMessage[]) {
      const snapshot = structuredClone(messages);
      return write(id, async () => {
        const revision = versions.get(id);
        if (revision === undefined) throw new Error("请先加载会话。");
        const saved = await workspaceRequest<{ revision: number }>(`${path(id)}/messages`, "PUT", { revision, messages: snapshot });
        versions.set(id, saved.revision);
        changed();
      });
    },
  };
}

export const chatData = createChatData();
