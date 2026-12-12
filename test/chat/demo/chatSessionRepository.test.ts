import { afterEach, describe, expect, it, vi } from "vitest";
import { createChatData } from "../../../src/chat/demo/extension-poc/chatHistory";
import * as api from "../../../src/features/workspaceApi";
import { createMockChatData as createMemoryChatSessionRepository } from "./chatHistoryFixture";

describe("session data repository", () => {
  it("queries history by ID without session UI flags or Runtime objects", async () => {
    const repository = createMemoryChatSessionRepository();
    expect(await repository.listSessions()).toEqual([{ id: "extension-poc", title: "发布风险讨论" }]);
    const first = await repository.createSession();
    const second = await repository.createSession();
    expect(first.id).not.toBe(second.id);
    expect(first).toEqual({ id: expect.any(String), title: "新对话" });
    expect(await repository.getHistory(first.id)).toEqual([]);
    const history = await repository.getHistory("extension-poc");
    expect(history).toHaveLength(4);
    await repository.saveHistory(first.id, history);
    history.length = 0;
    expect(await repository.getHistory(first.id)).toHaveLength(4);
    expect(await repository.getHistory(second.id)).toHaveLength(0);
    const loaded = await repository.getHistory(first.id);
    loaded.length = 0;
    expect(await repository.getHistory(first.id)).toHaveLength(4);
  });

  it("persists titles independently and rejects unknown sessions", async () => {
    const repository = createMemoryChatSessionRepository();
    const session = await repository.createSession();
    await repository.renameSession(session.id, "发布检查");
    expect((await repository.listSessions())[0]).toEqual({ id: session.id, title: "发布检查" });
    await expect(repository.getHistory("unknown")).rejects.toThrow("Unknown chat session");
    await expect(repository.saveHistory("unknown", [])).rejects.toThrow("Unknown chat session");
  });
});

describe("workspace session transport", () => {
  afterEach(() => vi.restoreAllMocks());

  it("serializes writes for a session and reloads its latest revision without blocking other sessions", async () => {
    const client = createChatData();
    const messages = [{ id: "one", role: "user" as const, content: "hello" }];
    let finish!: (saved: { revision: number }) => void;
    const first = new Promise<{ revision: number }>((resolve) => { finish = resolve; });
    const request = vi.spyOn(api, "workspaceRequest").mockImplementation(async (path, method, body) => {
      if (path === "/sessions/b/messages") return { revision: 2, messages: [] };
      if (method === "PUT") return (body as { revision: number }).revision === 3 ? first : { revision: 5 };
      return { revision: 3, messages };
    });
    await client.getHistory("a");
    const a1 = client.saveHistory("a", messages);
    const a2 = client.saveHistory("a", [...messages, { id: "two", role: "assistant", content: "world" }]);
    const reload = client.getHistory("a");
    await client.getHistory("b");
    expect(request.mock.calls.map(([path, method]) => [path, method])).toEqual([
      ["/sessions/a/messages", undefined], ["/sessions/a/messages", "PUT"], ["/sessions/b/messages", undefined],
    ]);
    finish({ revision: 4 });
    await Promise.all([a1, a2, reload]);
    expect(request.mock.calls[3]?.[2]).toMatchObject({ revision: 4, messages: [{ id: "one" }, { id: "two" }] });
    expect(request.mock.calls[4]).toEqual(["/sessions/a/messages"]);
  });

  it("does not write before hydration or advance the revision on a failed save", async () => {
    const client = createChatData();
    const request = vi.spyOn(api, "workspaceRequest")
      .mockResolvedValueOnce({ revision: 10, messages: [] })
      .mockRejectedValueOnce(new Error("version conflict"))
      .mockResolvedValueOnce({ revision: 11 });
    await expect(client.saveHistory("a", [])).rejects.toThrow(/加载/);
    expect(request).not.toHaveBeenCalled();
    await client.getHistory("a");
    await expect(client.saveHistory("a", [])).rejects.toThrow("version conflict");
    await client.saveHistory("a", []);
    expect(request.mock.calls[2]?.[2]).toEqual({ revision: 10, messages: [] });
  });
});
