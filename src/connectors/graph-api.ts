export const GRAPH_HOST = "graph.microsoft.com";
export const GRAPH_ME = `https://${GRAPH_HOST}/v1.0/me/`;

export class GraphApiError extends Error {
  readonly status: number;
  readonly retryAfterSeconds: number;
  readonly code: string | undefined;

  constructor(path: string, status: number, retryAfterSeconds: number, detail: string, code?: string) {
    super(`Outlook ${path.split("?")[0]} returned ${status}: ${detail}`);
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
    this.code = code;
  }
}

export function graphCall(fetchImpl: typeof fetch, token: string, timeoutMs = 30000) {
  return (method: string, path: string, body?: unknown, prefer?: string) =>
    fetchImpl(`${path.startsWith("?") ? GRAPH_ME.slice(0, -1) : GRAPH_ME}${path}`, {
      method,
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        ...(prefer ? { prefer } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
}

export async function readGraphJson(res: Response): Promise<{ value: Record<string, unknown> } | { text: string }> {
  const text = await res.text();
  try {
    return { value: JSON.parse(text) as Record<string, unknown> };
  } catch {
    return { text };
  }
}

function errorCode(text: string): string | undefined {
  try {
    const code = (JSON.parse(text) as { error?: { code?: unknown } } | null)?.error?.code;
    return typeof code === "string" ? code.slice(0, 100) : undefined;
  } catch {
    return undefined;
  }
}

export async function graphRead<T>(
  fetchImpl: typeof fetch,
  token: string,
  path: string,
  { prefer, timeoutMs }: { prefer?: string; timeoutMs?: number } = {},
): Promise<T> {
  const res = await graphCall(fetchImpl, token, timeoutMs)("GET", path, undefined, prefer);
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new GraphApiError(
      path,
      res.status,
      Number(res.headers.get("retry-after")),
      text.slice(0, 300),
      errorCode(text),
    );
  }
  const body = await readGraphJson(res);
  if (!("value" in body)) {
    throw new GraphApiError(path, res.status, 0, `the answer is not JSON: ${body.text.slice(0, 300)}`);
  }
  return body.value as T;
}

export async function graphOwnAddresses(read: <T>(path: string) => Promise<T>): Promise<string[]> {
  const me = await read<{ mail?: unknown; userPrincipalName?: unknown }>("?$select=mail,userPrincipalName");
  return [...new Set([me.mail, me.userPrincipalName].filter((v): v is string => typeof v === "string" && v !== ""))];
}
