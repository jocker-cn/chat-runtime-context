import { EventType, type BaseEvent, type MessagesSnapshotEvent, type MiddlewareFunction, type TextMessageContentEvent, type TextMessageEndEvent } from "@ag-ui/client";
import { filter, map } from "rxjs";
import { ChartText } from "../../../../features/message-chart";
import { getDemoMessageText, type DemoMessage } from "../../demoMessage";

type Encoders = Map<string, ReturnType<ChartText["encoder"]>>;

function transform(message: DemoMessage, apply: (text: string) => string): DemoMessage {
  if (message.role !== "assistant" || typeof message.content !== "string") { return message; }
  const content = apply(message.content);
  return content === message.content ? message : { ...message, content };
}

function compactChunk(chunk: TextMessageContentEvent, encoders: Encoders, text: ChartText) {
  const encode = encoders.get(chunk.messageId) ?? text.encoder();
  encoders.set(chunk.messageId, encode);
  const delta = encode(chunk.delta);
  return !delta ? undefined : delta === chunk.delta ? chunk : { ...chunk, delta } as TextMessageContentEvent;
}

function projectEvent(event: BaseEvent, encoders: Encoders, text: ChartText): BaseEvent | undefined {
  if (event.type === EventType.MESSAGES_SNAPSHOT) {
    const snapshot = event as MessagesSnapshotEvent;
    encoders.clear();
    const messages = snapshot.messages.map((message) => transform(message, (content) => text.compact(content)));
    return { ...snapshot, messages } as MessagesSnapshotEvent;
  }
  if (event.type === EventType.TEXT_MESSAGE_END) {
    encoders.delete((event as TextMessageEndEvent).messageId);
  }
  if (event.type !== EventType.TEXT_MESSAGE_CONTENT) { return event; }
  return compactChunk(event as TextMessageContentEvent, encoders, text);
}

// Keep chart bodies out of repeated AG-UI reducer copies. Protocol events and persisted history stay intact.
export function createChartTranscript() {
  const text = new ChartText();
  const restore = (message: DemoMessage) => transform(message, (content) => text.expand(content));
  const compact = (message: DemoMessage) => transform(message, (content) => text.compact(content));
  const middleware: MiddlewareFunction = (input, next) => {
    const encoders: Encoders = new Map();
    return next.run(input).pipe(
      map((event) => projectEvent(event, encoders, text)), filter((event) => event !== undefined),
    );
  };
  return {
    middleware, compact, restore, restoreChart: text.restoreChart, dispose: text.dispose,
    readText: (message: DemoMessage) => getDemoMessageText(restore(message)),
  };
}
