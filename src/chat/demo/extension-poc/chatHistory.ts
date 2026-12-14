import { workspaceRequest } from "../../../features/workspaceApi";
import type { DemoMessage } from "../demoMessage";

export interface PocChatSession {
  id: string;
  title: string;
}

function sessionPath(id: string) {
  return `/sessions/${encodeURIComponent(id)}`;
}

async function listSessions() {
  const items = await workspaceRequest<PocChatSession[] | null>("/sessions");
  return Array.isArray(items) ? items.filter((item) => typeof item?.id === "string" && item.id) : [];
}

/** Serialize writes within one chat. Switching sessions never waits on an unrelated transcript. */
class SessionHistory {
  private readonly listeners = new Set<() => void>();
  private readonly pending = new Map<string, Promise<void>>();
  private readonly versions = new Map<string, number>();

  private changed() {
    this.listeners.forEach((listener) => listener());
  }

  private write(id: string, operation: () => Promise<void>) {
    const previous = this.pending.get(id);
    const job = previous ? previous.catch(() => {}).then(operation) : operation();
    this.pending.set(id, job);
    return job.finally(() => {
      if (this.pending.get(id) === job) { this.pending.delete(id); }
    });
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getSession = async (id: string) => {
    await this.pending.get(id)?.catch(() => {});
    const session = await workspaceRequest<PocChatSession | null>(sessionPath(id));
    return { id, title: session?.title || "新对话" };
  };

  createSession = async () => {
    const session = await workspaceRequest<PocChatSession>("/sessions", "POST");
    if (!session?.id) { throw new Error("Could not create the chat. Try again later."); }
    this.changed();
    return { id: session.id, title: session.title || "新对话" };
  };

  renameSession = (id: string, title: string) => this.write(id, async () => {
    await workspaceRequest(`${sessionPath(id)}/title`, "PUT", { title });
    this.changed();
  });

  getHistory = async (id: string) => {
    await this.pending.get(id)?.catch(() => {});
    const result = await workspaceRequest<{ revision: number; messages: DemoMessage[] }>(`${sessionPath(id)}/messages`);
    // Display an empty transcript on an empty response. Never invent a write revision.
    if (!Number.isSafeInteger(result?.revision)) {
      this.versions.delete(id);
      if (result == null || (Array.isArray(result) && !result.length)) { return []; }
      throw new Error("Chat history has no revision. Try again.");
    }
    if (result.messages != null && !Array.isArray(result.messages)) { throw new Error("Invalid chat history format. Try again."); }
    this.versions.set(id, Math.max(result.revision, this.versions.get(id) ?? 0));
    return result.messages ?? [];
  };

  saveHistory = (id: string, messages: DemoMessage[]) => {
    const snapshot = structuredClone(messages);
    return this.write(id, async () => {
      const revision = this.versions.get(id);
      if (revision === undefined) { throw new Error("Load the chat before saving."); }
      // Yield after capturing this turn, before encoding a multi-MB history in the write queue.
      if (snapshot.some(({ content }) => typeof content === "string" && content.length > 65536)) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
      const body = { revision, messages: snapshot };
      const saved = await workspaceRequest<{ revision: number }>(`${sessionPath(id)}/messages`, "PUT", body);
      this.versions.set(id, saved.revision);
      this.changed();
    });
  };
}

export function createChatData() {
  const { subscribe, getSession, createSession, renameSession, getHistory, saveHistory } = new SessionHistory();
  return { subscribe, listSessions, getSession, createSession, renameSession, getHistory, saveHistory };
}

export const chatData = createChatData();
