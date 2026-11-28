/** Typed fetch helper for the app's JSON API. Errors carry the server's user-facing message. */
export class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
  }
}

export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const res = await fetch(path, {
    method: options.method ?? (options.body === undefined ? "GET" : "POST"),
    headers: options.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal,
    credentials: "same-origin",
  });
  if (!res.ok) {
    let code = "error";
    let message = "Something went wrong. Please try again.";
    try {
      const data = (await res.json()) as { error?: { code?: string; message?: string } };
      code = data.error?.code ?? code;
      message = data.error?.message ?? message;
    } catch {
      // Non-JSON error body.
    }
    if (res.status === 401 && typeof window !== "undefined") {
      // A lab opened with a room code goes back to the code page, not to sign-in.
      const guest = document.querySelector("[data-room-guest]") !== null;
      window.location.assign(guest ? "/join?expired=1" : "/sign-in");
    }
    throw new ApiRequestError(message, res.status, code);
  }
  return (await res.json()) as T;
}

export const keys = {
  locker: (folderId: string | null) => ["locker", folderId ?? "root"] as const,
  tree: ["tree"] as const,
  lab: (labId: string) => ["lab", labId] as const,
  allowance: ["allowance"] as const,
  trash: ["trash"] as const,
  apiKey: ["api-key"] as const,
  search: (q: string) => ["search", q] as const,
};

export function errorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) return error.message;
  if (error instanceof Error && error.name === "TypeError") {
    return "Couldn't reach Stepwise. Check your connection and try again.";
  }
  return "Something went wrong. Please try again.";
}
