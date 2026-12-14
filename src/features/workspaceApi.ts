function requestOptions(path: string, method: string, body: unknown, signal?: AbortSignal): RequestInit {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const history = path.endsWith("/messages");
  // For large transcripts hand fetch an encoded body instead of another large JS string.
  const dataBody = history && payload && payload.length >= 65536
    ? new Blob([payload], { type: "application/json" }) : payload;
  return {
    method, body: dataBody, signal, cache: "no-store", redirect: "error",
    headers: payload ? { "Content-Type": "application/json" } : undefined,
    keepalive: history && !!payload && payload.length < 60000 && new TextEncoder().encode(payload).length < 60000,
  };
}

async function send(path: string, options: RequestInit) {
  try {
    return await fetch(`${import.meta.env.VITE_APP_BASE_API || "/api"}/workspace${path}`, options);
  } catch (error) {
    if (options.signal?.aborted) { throw error; }
    throw new Error("Cannot connect to the workspace. Check your network and try again.");
  }
}

/** Shared HTTP boundary for the workspace directory and chat transcripts. */
export async function workspaceRequest<T>(path: string, method = "GET", body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await send(path, requestOptions(path, method, body, signal));
  if (response.status === 204) { return undefined as T; }
  const data = await response.json().catch(() => undefined);
  if (!response.ok || data === undefined) {
    const fallback = response.status === 409 ? "The version has changed. Refresh and try again." :
      response.status === 413 ? "The package is too large. Reduce its size and try again." : "Workspace request failed. Try again later.";
    throw new Error(typeof data?.message === "string" ? data.message : fallback);
  }
  return data;
}
