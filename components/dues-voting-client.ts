/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Client fetch helpers for the Phase 7/8 dues + voting API.
 *
 * The API fails closed (503) until a database driver is wired; the
 * pages treat 503 as "show the clearly-labelled sample preview",
 * never as empty real data. Mutations echo the CSRF double-submit
 * cookie set at login. No tokens or choices are stored client-side.
 */

export type ApiOutcome<T> =
  | { kind: "ok"; value: T }
  | { kind: "unavailable" }
  | { kind: "error"; status: number; message: string; fields?: Record<string, string> };

function csrfToken(): string | null {
  if (typeof document === "undefined") return null;
  for (const part of document.cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === "myases-csrf") return decodeURIComponent(rest.join("="));
  }
  return null;
}

async function parseOutcome<T>(
  res: Response,
  pick: (body: Record<string, unknown>) => T,
): Promise<ApiOutcome<T>> {
  let body: Record<string, unknown> = {};
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    /* Non-JSON: generic handling below. */
  }
  if (res.status === 503) return { kind: "unavailable" };
  if (res.ok) return { kind: "ok", value: pick(body) };
  return {
    kind: "error",
    status: res.status,
    message:
      typeof body.message === "string"
        ? body.message
        : "Something went wrong. Try again.",
    fields:
      body.fields && typeof body.fields === "object"
        ? (body.fields as Record<string, string>)
        : undefined,
  };
}

export async function apiGet<T>(
  path: string,
  pick: (body: Record<string, unknown>) => T,
): Promise<ApiOutcome<T>> {
  try {
    const res = await fetch(path, { credentials: "same-origin" });
    return parseOutcome(res, pick);
  } catch {
    return { kind: "unavailable" };
  }
}

export async function apiPost<T>(
  path: string,
  payload: Record<string, unknown>,
  pick: (body: Record<string, unknown>) => T,
): Promise<ApiOutcome<T>> {
  const token = csrfToken();
  try {
    const res = await fetch(path, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { "x-myases-csrf": token } : {}),
      },
      body: JSON.stringify(payload),
    });
    return parseOutcome(res, pick);
  } catch {
    return {
      kind: "error",
      status: 0,
      message: "Could not reach the server. Check your connection and try again.",
    };
  }
}

/** Africa/Lagos display for UTC ISO timestamps. */
export function formatLagos(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-NG", {
    timeZone: "Africa/Lagos",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}
