/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * HTTP layer for notification preferences + account deletion
 * (app/api/portal/notification-preferences, app/api/portal/account/delete).
 * Framework-agnostic handlers over Fetch Request/Response, mirroring
 * lib/portal-data/http.ts:
 * - Fail closed: with no wired store (always today — no DB driver or
 *   email provider in this repo yet) every endpoint answers a generic
 *   503. The settings UI shows that honestly; nothing is faked.
 * - Identity from the verified session cookie only; body userId/role
 *   fields are rejected as unknown fields.
 * - Mutations require same-origin + the CSRF double-submit token.
 * - Deletion additionally requires the account password, verified by
 *   an injected checker from the auth core, plus an explicit
 *   confirm: "DELETE". A stolen session alone cannot delete.
 * - Every response is Cache-Control: no-store.
 */

import {
  deleteAccount,
  type AccountDeletionStore,
} from "../account/delete.ts";
import {
  CSRF_COOKIE,
  CSRF_HEADER,
  isSameOriginRequest,
  verifyCsrfToken,
} from "../security/csrf.ts";
import { readAuthEnv } from "../security/env.ts";
import { FixedWindowRateLimiter } from "../security/rate-limit.ts";
import { authorize, PORTAL_ROLES, type Principal } from "../security/roles.ts";
import { SESSION_COOKIE, verifySessionToken } from "../security/session.ts";
import type { NotificationStore } from "./store.ts";
import { DEFAULT_PREFERENCES, type NotificationPreferences } from "./types.ts";

export interface SettingsHttpDeps {
  /** Null (default) = not wired yet; endpoints answer 503. */
  store?: NotificationStore | null;
  deletionStore?: AccountDeletionStore | null;
  /** Password re-check from the auth core; required for deletion. */
  verifyPassword?: (userId: string, password: string) => Promise<boolean>;
  getPrincipal?: (
    request: Request,
  ) => Promise<Principal | null> | Principal | null;
  allowedOrigin?: string | null;
}

const PREF_KEYS = [
  "levelNotices",
  "duesDeadlines",
  "ballotUpdates",
  "submissionUpdates",
] as const;

const limiter = new FixedWindowRateLimiter({ limit: 30, windowMs: 60_000 });

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}
const unavailable = () =>
  json(503, {
    error: "service_unavailable",
    message: "This service is not available yet.",
  });
const unauthenticated = () =>
  json(401, {
    error: "unauthenticated",
    message: "Your session has expired. Log in again.",
  });
const forbidden = () =>
  json(403, { error: "forbidden", message: "Request could not be verified." });
const invalid = (message: string) =>
  json(400, { error: "invalid_input", message });

function parseCookies(request: Request): Map<string, string> {
  const cookies = new Map<string, string>();
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const name = part.slice(0, eq).trim();
    const raw = part.slice(eq + 1).trim();
    try {
      cookies.set(name, decodeURIComponent(raw));
    } catch {
      cookies.set(name, raw);
    }
  }
  return cookies;
}

async function principal(
  request: Request,
  deps: SettingsHttpDeps,
): Promise<Principal | null> {
  const resolved = deps.getPrincipal
    ? await deps.getPrincipal(request)
    : await verifySessionToken(
        parseCookies(request).get(SESSION_COOKIE),
        readAuthEnv().AUTH_SESSION_SECRET,
      );
  const decision = authorize(resolved, PORTAL_ROLES);
  return decision.allowed ? decision.principal : null;
}

function checkMutation(request: Request, deps: SettingsHttpDeps): boolean {
  const sameOrigin = isSameOriginRequest({
    origin: request.headers.get("origin"),
    referer: request.headers.get("referer"),
    host: request.headers.get("host"),
    allowedOrigin:
      deps.allowedOrigin !== undefined
        ? deps.allowedOrigin
        : (readAuthEnv().APP_ORIGIN ?? null),
  });
  if (!sameOrigin) return false;
  return verifyCsrfToken(
    parseCookies(request).get(CSRF_COOKIE),
    request.headers.get(CSRF_HEADER),
  );
}

async function parseBody(
  request: Request,
): Promise<Record<string, unknown> | null> {
  try {
    const parsed: unknown = await request.json();
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function rateLimited(request: Request, who: string): boolean {
  const ip =
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown";
  return !limiter.check(`settings:${ip}:${who}`).allowed;
}

export async function handlePreferencesGet(
  request: Request,
  deps: SettingsHttpDeps = {},
): Promise<Response> {
  if (!deps.store) return unavailable();
  const who = await principal(request, deps);
  if (!who) return unauthenticated();
  const preferences = await deps.store.getPreferences(who.id);
  return json(200, { preferences });
}

export async function handlePreferencesUpdate(
  request: Request,
  deps: SettingsHttpDeps = {},
): Promise<Response> {
  if (!deps.store) return unavailable();
  const who = await principal(request, deps);
  if (!who) return unauthenticated();
  if (!checkMutation(request, deps)) return forbidden();
  if (rateLimited(request, who.id)) {
    return json(429, {
      error: "rate_limited",
      message: "Too many attempts. Wait a little, then try again.",
    });
  }
  const body = await parseBody(request);
  if (!body) return invalid("Check the details and try again.");
  if (Object.keys(body).some((k) => !(PREF_KEYS as readonly string[]).includes(k))) {
    return invalid("Check the details and try again.");
  }
  const next: NotificationPreferences = { ...DEFAULT_PREFERENCES };
  for (const key of PREF_KEYS) {
    if (typeof body[key] !== "boolean") {
      return invalid("Each notification switch must be on or off.");
    }
    next[key] = body[key] as boolean;
  }
  const preferences = await deps.store.setPreferences(who.id, next);
  return json(200, { preferences });
}

export async function handleAccountDelete(
  request: Request,
  deps: SettingsHttpDeps = {},
): Promise<Response> {
  if (!deps.deletionStore || !deps.verifyPassword) return unavailable();
  const who = await principal(request, deps);
  if (!who) return unauthenticated();
  if (!checkMutation(request, deps)) return forbidden();
  if (rateLimited(request, who.id)) {
    return json(429, {
      error: "rate_limited",
      message: "Too many attempts. Wait a little, then try again.",
    });
  }
  const body = await parseBody(request);
  if (!body) return invalid("Check the details and try again.");
  if (Object.keys(body).some((k) => k !== "confirm" && k !== "password")) {
    return invalid("Check the details and try again.");
  }
  if (body.confirm !== "DELETE" || typeof body.password !== "string" || !body.password) {
    return invalid('Type DELETE and enter your password to confirm.');
  }
  const passwordOk = await deps.verifyPassword(who.id, body.password);
  if (!passwordOk) {
    // Generic on purpose; also covers already-deleted accounts.
    return json(403, {
      error: "forbidden",
      message: "That password did not match. Account not deleted.",
    });
  }
  const result = await deleteAccount({ store: deps.deletionStore, userId: who.id });
  if (!result.ok) return unavailable();
  return json(200, { deleted: true });
}
