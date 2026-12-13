import { EventType, type BaseEvent, type MessagesSnapshotEvent, type MiddlewareFunction, type TextMessageContentEvent, type TextMessageEndEvent } from "@ag-ui/client";
import { filter, map } from "rxjs";
import { getDemoMessageText, type DemoMessage } from "../../demoMessage";

interface Segment { text: string }

// The AG-UI reducer and the chat snapshotter copy a live message for every delta.
// Keep only the large part of a chart outside these copies, scoped to this session.
// Raw protocol events, markdown shown to the user and persisted history stay intact.
export function createChartTranscript() {
  const session = crypto.getRandomValues(new Uint32Array(4)).join("-");
  const prefix = `\uE000${session}/`;
  const key = new RegExp(prefix + "(\\d+)\\uE001", "g");
  const parts: Segment[] = [];
  const closedCharts = new Map<string, string>();

  function expand(content: string) {
    return content.replace(key, (token, n: string) => parts[Number(n)]?.text ?? token);
  }

  // The compact body stays identical while successive paragraphs stream in. Expand a
  // closed block once, independently of the rest of the containing message.
  function restoreChart(body: string) {
    if (!body.includes(prefix)) return body;
    const cached = closedCharts.get(body);
    if (cached !== undefined) return cached;
    const code = expand(body);
    closedCharts.set(body, code);
    return code;
  }

  function restore(message: DemoMessage) {
    if (message.role !== "assistant" || typeof message.content !== "string" || !message.content.includes(prefix)) return message;
    return { ...message, content: expand(message.content) };
  }

  function encoder() {
    let line = "";
    let fence = "";
    let chart = false;
    let length = 0;
    let part: Segment | undefined;

    function append(value: string) {
      if (!chart || !value.length) return value;
      length += value.length;
      if (length <= 8192) return value;
      if (part) {
        part.text += value;
        return "";
      }
      part = { text: value };
      parts.push(part);
      return prefix + (parts.length - 1) + "\uE001";
    }

    return (delta: string) => {
      // Preserve incomplete fence markers across SSE boundaries. Never buffer ordinary prose.
      const previous = line.length;
      const source = line + delta;
      const markers = /^ {0,3}(`{3,}|~{3,})([^\n]*)/gm;
      let result = "", cursor = previous, closedAtEnd = false;
      for (let match; (match = markers.exec(source));) {
        const marker = match[1]!, info = match[2]!.trim();
        if (fence) {
          if (!marker.startsWith(fence) || info) continue;
          result += append(source.slice(cursor, match.index));
          if (part) {
            // Keep the newline and a split closing fence visible to Markdown. The
            // previous chunk may have stored the first one or two backticks.
            let cut = part.text.length - Math.max(0, cursor - match.index);
            if (part.text[cut - 1] === "\n") cut--;
            if (part.text[cut - 1] === "\r") cut--;
            result += part.text.slice(cut);
            part.text = part.text.slice(0, cut);
          }
          cursor = Math.max(cursor, match.index);
          fence = "";
          chart = false;
          part = undefined;
          closedAtEnd = markers.lastIndex === source.length;
        } else {
          if (markers.lastIndex === source.length || (marker[0] === "`" && info.includes("`"))) continue;
          result += source.slice(cursor, markers.lastIndex + 1);
          cursor = markers.lastIndex + 1;
          fence = marker;
          chart = /^chart(?:\s|$)/i.test(info);
          length = 0;
        }
      }
      const start = source.lastIndexOf("\n") + 1;
      // Only the prefix of a possible marker is needed. Do not copy a multi-MB JSON line.
      line = !closedAtEnd && source.length - start <= 256 ? source.slice(start) : "x";
      return result + append(source.slice(cursor));
    };
  }

  function compact(message: DemoMessage): DemoMessage {
    if (message.role !== "assistant" || typeof message.content !== "string" ||
        message.content.length <= 8192 || message.content.includes(prefix)) return message;
    return { ...message, content: encoder()(message.content) };
  }

  const middleware: MiddlewareFunction = (input, next) => {
    const encoders = new Map<string, ReturnType<typeof encoder>>();
    return next.run(input).pipe(map((event): BaseEvent | undefined => {
      if (event.type === EventType.MESSAGES_SNAPSHOT) {
        const snapshot = event as MessagesSnapshotEvent;
        encoders.clear();
        return { ...snapshot, messages: snapshot.messages.map(compact) } as MessagesSnapshotEvent;
      }
      if (event.type === EventType.TEXT_MESSAGE_END) {
        encoders.delete((event as TextMessageEndEvent).messageId);
      }
      if (event.type !== EventType.TEXT_MESSAGE_CONTENT) return event;
      const chunk = event as TextMessageContentEvent;
      let encode = encoders.get(chunk.messageId);
      if (!encode) {
        encode = encoder();
        encoders.set(chunk.messageId, encode);
      }
      const delta = encode(chunk.delta);
      return !delta ? undefined : delta === chunk.delta ? event : { ...chunk, delta } as TextMessageContentEvent;
    }), filter((event) => event !== undefined));
  };

  return {
    middleware, compact, restore, restoreChart,
    readText: (message: DemoMessage) => getDemoMessageText(restore(message)),
    dispose: () => { parts.length = 0; closedCharts.clear(); },
  };
}
