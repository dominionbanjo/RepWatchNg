import { apiBase } from "@/lib/api";

/**
 * Client-side staff API access for the Stage 10 admin surfaces.
 *
 * There is no staff login page in the public web app yet, so moderators
 * paste the bearer token returned by POST /auth/login (plus MFA verify
 * for privileged accounts) into the token gate. The token lives only
 * in sessionStorage for this tab, is sent as an Authorization header,
 * and is never written to a URL, a cookie or localStorage. Server-side
 * pages cannot read it, which is why admin pages are client pages.
 */

export const ADMIN_TOKEN_KEY = "repwatch-admin-token";

export function getAdminToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage.getItem(ADMIN_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAdminToken(token: string): void {
  try {
    window.sessionStorage.setItem(ADMIN_TOKEN_KEY, token.trim());
  } catch {
    // sessionStorage unavailable: the gate re-prompts next load.
  }
}

export function clearAdminToken(): void {
  try {
    window.sessionStorage.removeItem(ADMIN_TOKEN_KEY);
  } catch {
    // Nothing to clear.
  }
}

export interface AdminApiError {
  status: number;
  message: string;
  /** Field path (dot joined) to message, from the shared Zod pipe. */
  fieldErrors: Record<string, string>;
}

function parseError(payload: unknown, status: number): AdminApiError {
  const fallback = "The request could not be completed. Your entries are still in the form: fix the problem and submit again.";
  if (!payload || typeof payload !== "object") return { status, message: fallback, fieldErrors: {} };
  const record = payload as Record<string, unknown>;
  const message = typeof record.message === "string" ? record.message : fallback;
  const fieldErrors: Record<string, string> = {};
  if (Array.isArray(record.issues)) {
    for (const issue of record.issues) {
      if (issue && typeof issue === "object") {
        const entry = issue as Record<string, unknown>;
        const path = typeof entry.path === "string" ? entry.path : "";
        const text = typeof entry.message === "string" ? entry.message : "Check this field.";
        if (path) fieldErrors[path] = text;
      }
    }
  }
  if (typeof record.message === "object" && record.message !== null) {
    // Nest sometimes nests the validation body under message.
    const nested = parseError(record.message, status);
    return { status, message: nested.message, fieldErrors: nested.fieldErrors };
  }
  return { status, message, fieldErrors };
}

export async function adminFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getAdminToken();
  const headers = new Headers(init?.headers ?? {});
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init?.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(`${apiBase()}${path}`, { ...init, headers, cache: "no-store" });
  const payload = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    throw parseError(payload, response.status);
  }
  return payload as T;
}

export async function adminPost<T>(path: string, body: unknown): Promise<T> {
  return adminFetch<T>(path, { method: "POST", body: JSON.stringify(body) });
}

export async function adminPatch<T>(path: string, body: unknown): Promise<T> {
  return adminFetch<T>(path, { method: "PATCH", body: JSON.stringify(body) });
}

export function isAdminApiError(value: unknown): value is AdminApiError {
  return typeof value === "object" && value !== null && "status" in value && "fieldErrors" in value;
}

/** Human message out of any thrown admin fetch failure. */
export function adminErrorMessage(error: unknown): string {
  if (isAdminApiError(error)) return error.message;
  if (error instanceof Error) return error.message;
  return "The request could not be completed. Your entries are still in the form.";
}
