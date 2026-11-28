/** @vitest-environment jsdom */

import { EventType } from "@ag-ui/client";
import type { BaseEvent, RunAgentInput } from "@ag-ui/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BackendTransportAgent,
  type BackendTransportDisconnectEvent,
} from "../../../src/chat/demo/adapters/backendTransportAgent";
import { createBackendMessageEventConverter } from "../../../src/chat/demo/adapters/backendMessage";
import { SocketAdapterAgent } from "../../../src/chat/demo/adapters/socketAdapter";
import { WebSocketBackendTransport } from "../../../src/chat/demo/adapters/webSocketBackendTransport";
import { AgUiAgentSource, SingleAgentRuntime } from "../../../src/core";

describe("WebSocketBackendTransport disconnects", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    FakeWebSocket.instances = [];
  });

  it("sends one cancel per run and retains the Socket for the next run", () => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    const agent = new SocketAdapterAgent("ws://localhost/test");
    const first = agent.run(runInput("first")).subscribe();
    const socket = FakeWebSocket.instances[0]!;
    socket.emitOpen();

    agent.abortRun();
    agent.abortRun();

    expect(first.closed).toBe(true);
    expect(socket.sent.map((payload) => JSON.parse(payload))).toEqual([
      { event: "run", input: runInput("first") },
      { event: "cancel", threadId: "thread", runId: "first" },
    ]);
    expect(socket.closeCalls).toEqual([]);

    const second = agent.run(runInput("second")).subscribe();
    agent.abortRun();
    agent.abortRun();

    expect(second.closed).toBe(true);
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(JSON.parse(socket.sent.at(-1)!)).toEqual({
      event: "cancel", threadId: "thread", runId: "second",
    });
    expect(socket.sent).toHaveLength(4);
  });

  it("discards an unsent run when cancelled before the Socket opens", () => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    const agent = new SocketAdapterAgent("ws://localhost/test");
    agent.run(runInput("queued")).subscribe();
    const socket = FakeWebSocket.instances[0]!;

    agent.abortRun();
    socket.emitOpen();

    expect(socket.sent).toEqual([]);
    expect(socket.closeCalls).toEqual([]);
    const next = agent.run(runInput("next")).subscribe();
    expect(socket.sent.map((payload) => JSON.parse(payload))).toEqual([
      { event: "run", input: runInput("next") },
    ]);
    next.unsubscribe();
  });

  it.each(["completed", "error"])("does not cancel after a normal %s event", (event) => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    const agent = new SocketAdapterAgent("ws://localhost/test");
    const subscription = agent.run(runInput("finished")).subscribe();
    const socket = FakeWebSocket.instances[0]!;
    socket.emitOpen();
    socket.emitMessage(JSON.stringify({ event }));

    agent.abortRun();

    expect(subscription.closed).toBe(true);
    expect(socket.sent).toHaveLength(1);
  });

  it("does not send cancellation on ordinary subscription teardown", () => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    const agent = new SocketAdapterAgent("ws://localhost/test");
    const subscription = agent.run(runInput("detached")).subscribe();
    const socket = FakeWebSocket.instances[0]!;
    socket.emitOpen();
    subscription.unsubscribe();
    agent.abortRun();
    expect(socket.sent).toHaveLength(1);
  });

  it("stops locally and reports a failed cancellation through the subscription error channel", () => {
    const cancel = vi.fn(() => { throw new Error("cancel send failed"); });
    const disconnect = vi.fn();
    const agent = new BackendTransportAgent({ run: () => disconnect, cancel });
    const onError = vi.fn();
    const subscription = agent.run(runInput("failed")).subscribe({ error: onError });

    agent.abortRun();
    agent.abortRun();

    expect(cancel).toHaveBeenCalledOnce();
    expect(disconnect).toHaveBeenCalledOnce();
    expect(subscription.closed).toBe(true);
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "cancel send failed" }));
  });

  it("marks cancellation before notifying the transport to prevent reentrant cancellation", () => {
    const disconnect = vi.fn();
    const cancel = vi.fn(() => agent.abortRun());
    const agent = new BackendTransportAgent({ run: () => disconnect, cancel });
    const subscription = agent.run(runInput("reentrant")).subscribe();

    agent.abortRun();

    expect(cancel).toHaveBeenCalledOnce();
    expect(disconnect).toHaveBeenCalledOnce();
    expect(subscription.closed).toBe(true);
  });

  it("coalesces both Runtime cancellation paths and settles the Agent without a success event", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    const agent = new SocketAdapterAgent("ws://localhost/test");
    const onFinished = vi.fn();
    agent.subscribe({ onRunFinishedEvent: onFinished });
    const abort = vi.spyOn(agent, "abortRun");
    const runtime = new SingleAgentRuntime<string>({
      source: new AgUiAgentSource({ agent }),
      createInputMessage: (content, id) => ({ id, role: "user", content }),
    });
    try {
      const handle = await runtime.send("Question");
      await vi.waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1));
      const socket = FakeWebSocket.instances[0]!;
      socket.emitOpen();

      await runtime.cancel();
      await vi.waitFor(() => expect(agent.isRunning).toBe(false));

      expect(abort).toHaveBeenCalledTimes(2);
      const packets = socket.sent.map((payload) => JSON.parse(payload));
      expect(packets.filter((packet) => packet.event === "cancel")).toEqual([{
        event: "cancel",
        threadId: packets[0].input.threadId,
        runId: packets[0].input.runId,
      }]);
      expect(runtime.getSnapshot().branchesById[handle.branchIds[0]!]!.status).toBe("cancelled");
      expect(onFinished).not.toHaveBeenCalled();
      expect(socket.closeCalls).toEqual([]);

      const next = await runtime.send("Next question");
      await vi.waitFor(() => expect(socket.sent).toHaveLength(3));
      const nextInput = JSON.parse(socket.sent[2]!).input;
      socket.emitMessage(JSON.stringify({ event: "completed", runId: nextInput.runId }));
      await vi.waitFor(() => expect(runtime.getSnapshot().status).toBe("idle"));
      expect(runtime.getSnapshot().branchesById[next.branchIds[0]!]!.status).toBe("completed");
      expect(FakeWebSocket.instances).toHaveLength(1);
      expect(onFinished).toHaveBeenCalledOnce();
    } finally {
      await runtime.dispose();
    }
  });

  it("closes the underlying Socket and reports its close event once", () => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    const transport = new WebSocketBackendTransport("ws://localhost/test");
    const onError = vi.fn();
    const onDisconnected = vi.fn<(event: BackendTransportDisconnectEvent) => void>();
    transport.onDisconnected = onDisconnected;
    transport.run({} as RunAgentInput, {
      onMessage: vi.fn(),
      onError,
    });
    const socket = FakeWebSocket.instances[0]!;

    transport.close();

    expect(socket.closeCalls).toEqual([
      { code: 4000, reason: "Manual socket disconnect" },
    ]);
    expect(onDisconnected).not.toHaveBeenCalled();

    socket.emitClose({
      code: 4000,
      reason: "Manual socket disconnect",
      wasClean: true,
    });
    socket.emitClose({
      code: 4000,
      reason: "Manual socket disconnect",
      wasClean: true,
    });

    expect(onError).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Manual socket disconnect" }),
    );
    expect(onDisconnected).toHaveBeenCalledOnce();
    expect(onDisconnected).toHaveBeenCalledWith({
      error: expect.objectContaining({
        message: "Manual socket disconnect",
      }),
      code: 4000,
      reason: "Manual socket disconnect",
      wasClean: true,
    });
  });

  it("coalesces the Socket error and following close callback", () => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    const transport = new WebSocketBackendTransport("ws://localhost/test");
    const onError = vi.fn();
    const onDisconnected = vi.fn<(event: BackendTransportDisconnectEvent) => void>();
    transport.onDisconnected = onDisconnected;
    transport.run({} as RunAgentInput, {
      onMessage: vi.fn(),
      onError,
    });
    const socket = FakeWebSocket.instances[0]!;

    socket.emitError();
    socket.emitClose({ code: 1006, reason: "", wasClean: false });

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onDisconnected).toHaveBeenCalledTimes(1);
    expect(socket.closeCalls).toEqual([{ code: undefined, reason: undefined }]);
  });

  it("ignores messages from a stale Socket after reconnecting", () => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    const transport = new WebSocketBackendTransport("ws://localhost/test");
    transport.run({} as RunAgentInput, {
      onMessage: vi.fn(),
      onError: vi.fn(),
    });
    const staleSocket = FakeWebSocket.instances[0]!;
    staleSocket.emitError();

    const onMessage = vi.fn();
    transport.run({} as RunAgentInput, {
      onMessage,
      onError: vi.fn(),
    });
    expect(FakeWebSocket.instances).toHaveLength(2);

    staleSocket.emitMessage('{"event":"completed"}');

    expect(onMessage).not.toHaveBeenCalled();
  });

  it("forwards disconnects to the optional Agent callback", () => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    const onDisconnected = vi.fn<(event: BackendTransportDisconnectEvent) => void>();
    const agent = new BackendTransportAgent(
      new WebSocketBackendTransport("ws://localhost/test"),
      { onDisconnected },
    );
    const subscription = agent.run({} as RunAgentInput).subscribe({
      error: () => undefined,
    });
    const socket = FakeWebSocket.instances[0]!;

    socket.emitClose({
      code: 1006,
      reason: "Backend connection lost",
      wasClean: false,
    });

    expect(onDisconnected).toHaveBeenCalledOnce();
    expect(onDisconnected).toHaveBeenCalledWith({
      error: expect.objectContaining({ message: "Backend connection lost" }),
      code: 1006,
      reason: "Backend connection lost",
      wasClean: false,
    });
    subscription.unsubscribe();
  });

  it("does not report an explicit Agent shutdown as a disconnect Error", () => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    const onDisconnected = vi.fn<(event: BackendTransportDisconnectEvent) => void>();
    const agent = new BackendTransportAgent(
      new WebSocketBackendTransport("ws://localhost/test"),
      { onDisconnected },
    );
    const subscription = agent.run({} as RunAgentInput).subscribe({
      error: () => undefined,
    });
    const socket = FakeWebSocket.instances[0]!;

    agent.close();
    socket.emitClose({
      code: 4000,
      reason: "Manual socket disconnect",
      wasClean: true,
    });

    expect(onDisconnected).not.toHaveBeenCalled();
    subscription.unsubscribe();
  });

  it("maps backend Message snapshots to the standard AG-UI event", () => {
    let onMessage: ((message: {
      event: "messages_snapshot";
      messages: Array<{ id: string; role: "assistant"; content: string }>;
    }) => void) | undefined;
    const agent = new BackendTransportAgent({
      run: (_input, handlers) => {
        onMessage = handlers.onMessage;
        return () => undefined;
      },
    });
    const events: BaseEvent[] = [];
    agent.run(runInput("snapshot")).subscribe((event) => events.push(event));

    onMessage?.({
      event: "messages_snapshot",
      messages: [
        { id: "snapshot-message", role: "assistant", content: "merged" },
      ],
    });

    expect(events.at(-1)).toEqual({
      type: EventType.MESSAGES_SNAPSHOT,
      messages: [
        { id: "snapshot-message", role: "assistant", content: "merged" },
      ],
    });
  });
});

class FakeWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static instances: FakeWebSocket[] = [];
  readonly sent: string[] = [];

  readonly closeCalls: Array<{
    code: number | undefined;
    reason: string | undefined;
  }> = [];
  readyState = FakeWebSocket.CONNECTING;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose:
    | ((event: { code: number; reason: string; wasClean: boolean }) => void)
    | null = null;

  constructor(readonly url: string) {
    FakeWebSocket.instances.push(this);
  }

  send(payload: string) { this.sent.push(payload); }

  emitOpen() {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.();
  }

  close(code?: number, reason?: string) {
    this.closeCalls.push({ code, reason });
    this.readyState = FakeWebSocket.CLOSING;
  }

  emitError() {
    this.onerror?.();
  }

  emitMessage(data: unknown) {
    this.onmessage?.({ data });
  }

  emitClose(event: {
    code: number;
    reason: string;
    wasClean: boolean;
  }) {
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.(event);
  }
}

function runInput(runId: string): RunAgentInput {
  return { threadId: "thread", runId, messages: [], tools: [], context: [], state: {}, forwardedProps: {} };
}

describe("MCP App messages", () => {
  const input = { threadId: "thread", runId: "run" } as RunAgentInput;
  const payload = {
    resourceUri: "ui://record-picker/index.html",
    toolInput: {},
    result: { content: [{ type: "text", text: "Ready" }], structuredContent: {} },
  };
  const message = { event: "mcp_app" as const, message: { id: "call-1", arguments: payload } };

  it("maps the custom BE payload to one activity", () => {
    expect(createBackendMessageEventConverter(input).convert(message)).toEqual({
      terminal: false,
      events: [{
        type: EventType.ACTIVITY_SNAPSHOT,
        messageId: "mcp-app:call-1",
        activityType: "mcp_app",
        content: payload,
        replace: true,
      }],
    });
  });

  it("forwards unknown UI resources and their metadata for the card renderer to decide", () => {
    const argumentsForUnknownApp = { ...payload, resourceUri: "ui://other/index.html", presentation: "custom" };
    const unknown = { ...message, message: { id: "call-2", arguments: argumentsForUnknownApp } };
    expect(createBackendMessageEventConverter(input).convert(unknown).events).toEqual([
      expect.objectContaining({ messageId: "mcp-app:call-2", content: argumentsForUnknownApp }),
    ]);
  });
});

describe("workflow status activities", () => {
  it("keeps result-first calls complete and uses one row for interleaved tool and MCP updates", () => {
    const converter = createBackendMessageEventConverter(runInput("workflow"), true);
    expect(converter.start().at(-1)).toMatchObject({
      messageId: "workflow-row:workflow",
      content: { items: [] },
    });
    const first = converter.convert({
      event: "mcp_result",
      message: { id: "mcp-1", parentToolCallId: "tool-1", content: "ready" },
    }).events;
    expect(first[0]).toMatchObject({ content: { workflowStarted: true } });
    converter.convert({ event: "tool_started", message: { id: "tool-1", name: "Search", source: "mcp" } });
    const lateStart = converter.convert({
      event: "mcp_started",
      message: { id: "mcp-1", name: "Gmail", parentToolCallId: "tool-1" },
    }).events;

    expect(lateStart).toEqual([expect.objectContaining({
      messageId: "workflow-row:workflow",
      content: expect.objectContaining({
        items: [
          expect.objectContaining({ id: "mcp:mcp-1", name: "Gmail", status: "completed", detail: "ready" }),
          expect.objectContaining({ id: "tool:tool-1", name: "Search", status: "running" }),
        ],
      }),
    })]);
  });

  it("uses activity messages for server tools and leaves frontend execution events intact", () => {
    const converter = createBackendMessageEventConverter(runInput("workflow"), true);
    const call = { event: "function_call" as const, message: { id: "call-1", name: "Search" } };
    const server = converter.convert({ ...call, message: { ...call.message, source: "backend" } });
    expect(server.events.every((event) => event.type === EventType.ACTIVITY_SNAPSHOT)).toBe(true);
    const frontend = converter.convert({ ...call, message: { ...call.message, id: "call-2", source: "frontend" } });
    expect(frontend.events.map((event) => event.type)).toContain(EventType.TOOL_CALL_END);
  });
});
