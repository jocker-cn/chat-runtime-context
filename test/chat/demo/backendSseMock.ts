import type { RunAgentInput } from "@ag-ui/client";

type ChatStreamBody = Pick<RunAgentInput, "threadId" | "runId" | "tools"> & {
  turnId: string;
  message: string;
  context: Record<string, unknown>;
  submissionId?: string;
  parts?: unknown[];
};

export class FakeSse {
  static requests: FakeSse[] = [];
  private controller!: ReadableStreamDefaultController<Uint8Array>;
  private readonly encoder = new TextEncoder();
  readonly body = new ReadableStream<Uint8Array>({
    start: (controller) => { this.controller = controller; },
  });

  constructor(readonly url: string, readonly input: ChatStreamBody, readonly signal?: AbortSignal | null) {}

  message(message: { event: string } & Record<string, unknown>) {
    this.frame(message.event, JSON.stringify(message));
  }

  frame(event: string, data: string) {
    this.controller.enqueue(this.encoder.encode(`event: ${event}\ndata: ${data}\n\n`));
  }

  end() {
    this.controller.close();
  }

  static fetch(onRequest?: (request: FakeSse) => void): typeof fetch {
    return async (url, init) => {
      const request = new FakeSse(String(url), JSON.parse(String(init?.body)), init?.signal);
      FakeSse.requests.push(request);
      onRequest?.(request);
      return new Response(request.body, { headers: { "Content-Type": "text/event-stream" } });
    };
  }
}
