import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

function mcpTransport(signal: AbortSignal) {
  return new StreamableHTTPClientTransport(new URL("/mcp-apps", window.location.origin), {
    fetch: (input, init) => fetch(input, {
      ...init,
      signal: init?.signal ? AbortSignal.any([signal, init.signal]) : signal,
    }),
  });
}

export async function withMcpAppsClient<T>(
  signal: AbortSignal,
  use: (client: Client) => Promise<T>,
): Promise<T> {
  const client = new Client({ name: "chat-runtime-mcp-apps", version: "0.1.0" });
  try {
    await client.connect(mcpTransport(signal));
    return await use(client);
  } finally {
    await client.close();
  }
}
