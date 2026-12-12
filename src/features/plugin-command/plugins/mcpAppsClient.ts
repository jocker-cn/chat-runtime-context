import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

export async function withMcpAppsClient<T>(
  signal: AbortSignal,
  use: (client: Client) => Promise<T>,
): Promise<T> {
  const client = new Client({ name: "chat-runtime-mcp-apps", version: "0.1.0" });
  const transport = new StreamableHTTPClientTransport(new URL("/mcp-apps", window.location.origin), {
    fetch: (input, init) => fetch(input, {
      ...init,
      signal: init?.signal ? AbortSignal.any([signal, init.signal]) : signal,
    }),
  });
  try {
    await client.connect(transport);
    return await use(client);
  } finally {
    await client.close();
  }
}

export interface McpToolChoice {
  name: string;
  title: string;
  description?: string;
}

export function discoverModelTools(signal: AbortSignal): Promise<McpToolChoice[]> {
  return withMcpAppsClient(signal, async (client) => {
    const discovered: McpToolChoice[] = [];
    let cursor: string | undefined;
    do {
      const page = await client.listTools({ cursor }, { signal });
      for (const tool of page.tools) {
        const ui = tool._meta?.ui as { visibility?: unknown } | undefined;
        if (Array.isArray(ui?.visibility) && !ui.visibility.includes("model")) continue;
        discovered.push({
          name: tool.name,
          title: tool.title || tool.name,
          description: tool.description,
        });
      }
      cursor = page.nextCursor;
    } while (cursor);
    return discovered;
  });
}
