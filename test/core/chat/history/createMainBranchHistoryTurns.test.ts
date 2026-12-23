import type { Message } from "@ag-ui/client";
import { describe, expect, it } from "vitest";
import { createMainBranchHistoryTurns, createMultiBranchHistoryTurns } from "../../../../src/core";

describe("createMainBranchHistoryTurns", () => {
  it("keeps a history turn that contains only a user message", () => {
    const userMessage: Message = {
      id: "user-only",
      role: "user",
      content: "No answer was generated",
    };

    const turns = createMainBranchHistoryTurns({ messages: [userMessage] });

    expect(turns).toEqual([
      expect.objectContaining({
        id: "history-user-only",
        inputMessage: userMessage,
        messageIds: [],
      }),
    ]);
  });

  it("creates an input-less turn for AI-only history", () => {
    const messages: Message[] = [
      { id: "thinking", role: "reasoning", content: "Working" },
      { id: "answer", role: "assistant", content: "Done" },
    ];

    const turns = createMainBranchHistoryTurns({ messages });

    expect(turns).toHaveLength(1);
    expect(turns[0]).toMatchObject({
      id: "history-thinking",
      inputMessage: undefined,
      messageIds: ["thinking", "answer"],
    });
  });

  it("keeps a leading AI-only fragment separate from following user turns", () => {
    const messages: Message[] = [
      { id: "orphan-answer", role: "assistant", content: "Earlier answer" },
      { id: "later-user", role: "user", content: "Later question" },
    ];

    const turns = createMainBranchHistoryTurns({ messages });

    expect(turns).toHaveLength(2);
    expect(turns[0]).toMatchObject({
      id: "history-orphan-answer",
      inputMessage: undefined,
      messageIds: ["orphan-answer"],
    });
    expect(turns[1]).toMatchObject({
      inputMessage: messages[1],
      messageIds: [],
    });
  });
});

describe("createMultiBranchHistoryTurns", () => {
  type Item = Message & { clientTurnId?: string };
  const ask = (id: string, clientTurnId = id): Item => ({ id, clientTurnId, role: "user", content: "Same prompt" });
  const answer = (id: string, content = "Done"): Item => ({ id, role: "assistant", content });
  const event = (id: string, activityType = "progress"): Item => ({ id, role: "activity", activityType, content: {} });
  const createTurnId = (m: Item) => m.clientTurnId ?? m.id;

  it("joins by clientTurnId across distinct BE IDs and preserves unequal event counts and source order", () => {
    const a = ask("a-question", "pair");
    const turns = createMultiBranchHistoryTurns([
      { sourceBranchId: "a", messages: [
        ask("first"), answer("first-a"), a, event("1"), event("2"), event("3"), event("4"), answer("reply"),
      ] },
      { sourceBranchId: "b", messages: [
        ask("b-question", "pair"), event("1"), event("2"), answer("reply"), ask("extra"), answer("extra-b"),
      ] },
      { sourceBranchId: "c", messages: [ask("c-question", "pair"), answer("c")] },
    ], { createTurnId });

    expect(turns).toMatchObject([
      { id: "first", sourceBranchId: "a", messageIds: ["first-a"] },
      { id: "pair", inputMessage: a, branches: [
        { sourceBranchId: "a", messageIds: ["1", "2", "3", "4", "reply"] },
        { sourceBranchId: "b", messageIds: ["1", "2", "reply"] },
        { sourceBranchId: "c", messageIds: ["c"] },
      ] },
    ]);
  });

  it("skips secondary turns with no answer without shifting the next reply", () => {
    const messages = ["missing", "empty", "events", "error", "blank", "tool", "ok"]
      .flatMap((id) => [ask(id), answer("a-" + id)]);
    const main = { sourceBranchId: "a", messages };
    const turns = createMultiBranchHistoryTurns([main, {
      sourceBranchId: "b", messages: [
        ask("empty"), ask("events"), event("progress"),
        ask("error"), event("failure", "error"), ask("blank"), answer("placeholder", "   "),
        ask("tool"), { id: "call", role: "assistant", toolCalls: [
          { id: "tool-1", type: "function", function: { name: "search", arguments: "{}" } },
        ] },
        ask("ok"), answer("b-ok"),
      ],
    }]);
    expect(turns.slice(0, -1)).toEqual(createMainBranchHistoryTurns(main).slice(0, -1));
    expect(turns.at(-1)).toMatchObject({
      id: "history-ok", branches: [{ messageIds: ["a-ok"] }, { messageIds: ["b-ok"] }],
    });
    expect(createMultiBranchHistoryTurns([main])).toEqual(createMainBranchHistoryTurns(main));
  });

  it("allows a custom answer format without filtering its supporting events", () => {
    const turns = createMultiBranchHistoryTurns([
      { sourceBranchId: "a", messages: [ask("q"), answer("a")] },
      { sourceBranchId: "b", messages: [ask("q"), event("progress"), event("card", "result")] },
    ], { isAnswerMessage: (m) => m.role === "activity" && m.activityType === "result" });
    expect(turns[0].branches?.[1].messageIds).toEqual(["progress", "card"]);
  });
});
