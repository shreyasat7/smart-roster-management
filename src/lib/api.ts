/**
 * Browser-side API client.
 *
 * Every endpoint answers with `{ ok, data }` or `{ ok, error }`, so unwrapping
 * happens once here and the pages deal in plain data or a thrown `ApiError`
 * carrying the field-level detail a form needs.
 */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** `{ fieldName: message }` when the failure was request validation. */
  get fields(): Record<string, string> {
    return this.details && typeof this.details === "object" && !Array.isArray(this.details)
      ? (this.details as Record<string, string>)
      : {};
  }
}

type Envelope<T> = { ok: true; data: T } | { ok: false; error: { message: string; details?: unknown } };

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: init?.body ? { "content-type": "application/json", ...init?.headers } : init?.headers,
    cache: "no-store",
  });

  let body: Envelope<T>;
  try {
    body = (await res.json()) as Envelope<T>;
  } catch {
    throw new ApiError(res.status, `The server returned an unreadable response (${res.status}).`);
  }

  if (!body.ok) throw new ApiError(res.status, body.error.message, body.error.details);
  return body.data;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, payload?: unknown) =>
    request<T>(path, { method: "POST", body: JSON.stringify(payload ?? {}) }),
  patch: <T>(path: string, payload: unknown) =>
    request<T>(path, { method: "PATCH", body: JSON.stringify(payload) }),
  del: <T>(path: string) => request<T>(path, { method: "DELETE" }),
};

/** Build a query string, dropping empty values. */
export function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") continue;
    sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}
