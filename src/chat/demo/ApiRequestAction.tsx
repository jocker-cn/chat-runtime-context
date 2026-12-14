import { useEffect, useState } from "react";

const DEFAULT_ENDPOINT = "https://jsonplaceholder.typicode.com/todos/1";

type ApiRequestState =
  | { status: "loading" }
  | { status: "success"; result: string }
  | { status: "error"; message: string };

export interface ApiRequestActionProps {
  endpoint?: string;
  fetcher?: typeof fetch;
}

async function requestResult(endpoint: string, fetcher: typeof fetch, signal: AbortSignal): Promise<ApiRequestState> {
  const response = await fetcher(endpoint, { headers: { Accept: "application/json" }, signal });
  if (!response.ok) {
    return { status: "error", message: `Request failed with status ${response.status}` };
  }
  const contentType = response.headers.get("content-type") ?? "";
  const result = contentType.includes("application/json")
    ? JSON.stringify(await response.json(), null, 2)
    : await response.text();
  return { status: "success", result };
}

export function ApiRequestAction({ endpoint = DEFAULT_ENDPOINT, fetcher = fetch }: ApiRequestActionProps) {
  const [state, setState] = useState<ApiRequestState>({ status: "loading" });
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setState({ status: "loading" });
    void requestResult(endpoint, fetcher, signal).then((result) => {
      if (!signal.aborted) { setState(result); }
    }).catch((error: unknown) => {
      if (!signal.aborted) { setState({ status: "error", message: error instanceof Error ? error.message : String(error) }); }
    });
    return () => controller.abort();
  }, [endpoint, fetcher]);

  return (
    <div className="api-request-action">
      {state.status === "loading" ? (
        <span className="api-request-status" role="status">
          Loading API response...
        </span>
      ) : null}

      {state.status === "success" ? (
        <pre className="api-request-result" aria-label="API response">
          <code>{state.result}</code>
        </pre>
      ) : null}

      {state.status === "error" ? (
        <p className="api-request-error" role="alert">
          {state.message}
        </p>
      ) : null}
    </div>
  );
}
