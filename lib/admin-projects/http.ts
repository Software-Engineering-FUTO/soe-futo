/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * HTTP layer for Phase 5/6 (app/api/admin/..., app/api/portal/
 * projects|submissions|events). Mirrors lib/portal-data/http.ts:
 * - Fail closed: no wired database service -> generic 503, no demo data.
 * - Identity from the verified session cookie only; body/query role,
 *   level-for-writes, status, and actor fields are unknown fields.
 *   (Admin account/content writes name their target role/status in
 *   explicitly allowlisted fields — the service re-checks admin.)
 * - Mutations require same-origin + CSRF double-submit; fixed-window
 *   rate limits; Cache-Control: no-store on every response.
 */

import {
  CSRF_COOKIE,
  CSRF_HEADER,
  isSameOriginRequest,
  verifyCsrfToken,
} from "../security/csrf.ts";
import { readAuthEnv } from "../security/env.ts";
import { base64UrlEncode } from "../security/crypto-utils.ts";
import { FixedWindowRateLimiter, type RateLimiter } from "../security/rate-limit.ts";
import { isLevel, isRole, type Principal } from "../security/roles.ts";
import {
  SESSION_COOKIE,
  isSessionSecretConfigured,
  verifySessionToken,
} from "../security/session.ts";
import { getAdminProjectsService } from "./factory.ts";
import {
  isContentKind,
  type AdminProjectsService,
  type AdminResult,
  type ContentAction,
} from "./types.ts";

export interface AdminHttpDeps {
  getService?: () => AdminProjectsService | null;
  getPrincipal?: (request: Request) => Promise<Principal | null> | Principal | null;
  rateLimiter?: RateLimiter;
  allowedOrigin?: string | null;
  sessionSecret?: string | null;
  nowSeconds?: () => number;
}

const BODIES = {
  unavailable: { error: "service_unavailable", message: "This service is not available yet." },
  forbidden: { error: "forbidden", message: "Request could not be verified." },
  notFound: { error: "not_found", message: "Not found." },
  unauthenticated: { error: "unauthenticated", message: "Your session has expired. Log in again." },
  internal: { error: "internal_error", message: "Something went wrong. Try again." },
  rateLimited: { error: "rate_limited", message: "Too many attempts. Wait a little, then try again." },
} as const;

function json(status: number, body: Record<string, unknown>, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
  });
}

function mapResult<T>(result: AdminResult<T>, okStatus = 200): Response {
  if (result.ok) return json(okStatus, { value: result.value as unknown });
  switch (result.error) {
    case "unauthenticated": return json(401, { ...BODIES.unauthenticated });
    case "forbidden": return json(403, { ...BODIES.forbidden });
    case "not_found": return json(404, { ...BODIES.notFound });
    case "conflict": return json(409, { error: "conflict", message: result.message });
    case "storage_unavailable": return json(503, { error: "service_unavailable", message: result.message });
    case "validation":
      return json(400, { error: "invalid_input", message: result.message, fields: result.fields ?? {} });
  }
}

function parseCookies(request: Request): Map<string, string> {
  const cookies = new Map<string, string>();
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const name = part.slice(0, eq).trim();
    const raw = part.slice(eq + 1).trim();
    try { cookies.set(name, decodeURIComponent(raw)); } catch { cookies.set(name, raw); }
  }
  return cookies;
}

const RATE_WINDOW_MS = 60_000;
const defaultLimiters = new Map<string, FixedWindowRateLimiter>();
function limiterFor(deps: AdminHttpDeps, kind: "read" | "write"): RateLimiter {
  if (deps.rateLimiter) return deps.rateLimiter;
  let limiter = defaultLimiters.get(kind);
  if (!limiter) {
    limiter = new FixedWindowRateLimiter({ limit: kind === "read" ? 120 : 30, windowMs: RATE_WINDOW_MS });
    defaultLimiters.set(kind, limiter);
  }
  return limiter;
}

async function rateLimit(request: Request, deps: AdminHttpDeps, endpoint: string, kind: "read" | "write", principalId: string): Promise<Response | null> {
  const ip = request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip));
  const key = `${endpoint}:${kind}:${base64UrlEncode(new Uint8Array(digest)).slice(0, 32)}:${principalId}`;
  const result = limiterFor(deps, kind).check(key);
  return result.allowed
    ? null
    : json(429, { ...BODIES.rateLimited }, { "retry-after": String(Math.ceil(result.retryAfterMs / 1000)) });
}

const MAX_BODY_BYTES = 16_384;

async function parseBody(request: Request): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; response: Response }> {
  if (request.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") {
    return { ok: false, response: json(415, { error: "unsupported_media_type", message: "Expected a JSON request body." }) };
  }
  const text = await request.text().catch(() => "");
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    return { ok: false, response: json(413, { error: "payload_too_large", message: "Request was too large." }) };
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("bad");
    return { ok: true, body: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, response: json(400, { error: "invalid_json", message: "Check the details and try again." }) };
  }
}

type Preflight =
  | { ok: true; service: AdminProjectsService; principal: Principal; body: Record<string, unknown> }
  | { ok: false; response: Response };

async function preflight(request: Request, deps: AdminHttpDeps, endpoint: string, method: "GET" | "POST"): Promise<Preflight> {
  if (request.method !== method) {
    return { ok: false, response: json(405, { error: "method_not_allowed", message: "Method not allowed." }) };
  }
  let service: AdminProjectsService | null;
  try {
    service = (deps.getService ?? getAdminProjectsService)();
  } catch {
    service = null;
  }
  if (!service) return { ok: false, response: json(503, { ...BODIES.unavailable }) };

  let body: Record<string, unknown> = {};
  if (method === "POST") {
    const origin = deps.allowedOrigin !== undefined ? deps.allowedOrigin : (readAuthEnv().APP_ORIGIN ?? null);
    const sameOrigin = isSameOriginRequest({
      origin: request.headers.get("origin"),
      referer: request.headers.get("referer"),
      host: request.headers.get("host"),
      allowedOrigin: origin,
    });
    const cookies = parseCookies(request);
    if (!sameOrigin || !verifyCsrfToken(cookies.get(CSRF_COOKIE), request.headers.get(CSRF_HEADER))) {
      return { ok: false, response: json(403, { ...BODIES.forbidden }) };
    }
  }

  let principal: Principal | null;
  if (deps.getPrincipal) {
    principal = await deps.getPrincipal(request);
  } else {
    const secret = deps.sessionSecret !== undefined ? deps.sessionSecret : readAuthEnv().AUTH_SESSION_SECRET;
    if (!isSessionSecretConfigured(secret)) return { ok: false, response: json(503, { ...BODIES.unavailable }) };
    principal = await verifySessionToken(parseCookies(request).get(SESSION_COOKIE), secret, deps.nowSeconds?.());
  }
  if (!principal) return { ok: false, response: json(401, { ...BODIES.unauthenticated }) };

  const limited = await rateLimit(request, deps, endpoint, method === "GET" ? "read" : "write", principal.id);
  if (limited) return { ok: false, response: limited };

  if (method === "POST") {
    const parsed = await parseBody(request);
    if (!parsed.ok) return parsed;
    body = parsed.body;
  }
  return { ok: true, service, principal, body };
}

function checkUnknown(body: Record<string, unknown>, allowed: readonly string[]): Response | null {
  const set = new Set(allowed);
  return Object.keys(body).some((k) => !set.has(k))
    ? json(400, { error: "invalid_input", message: "Unexpected field in request.", fields: { _body: "Unexpected field in request." } })
    : null;
}

function params(request: Request): URLSearchParams {
  try { return new URL(request.url).searchParams; } catch { return new URLSearchParams(); }
}

function pageParams(p: URLSearchParams): { page?: number; pageSize?: number } | null {
  const out: { page?: number; pageSize?: number } = {};
  for (const key of ["page", "pageSize"] as const) {
    const raw = p.get(key);
    if (raw === null) continue;
    if (!/^\d+$/.test(raw)) return null;
    out[key] = Number(raw);
  }
  return out;
}

const invalid = (message: string) => json(400, { error: "invalid_input", message, fields: {} });

async function run<T>(fn: () => Promise<AdminResult<T>>, okStatus = 200): Promise<Response> {
  try {
    return mapResult(await fn(), okStatus);
  } catch {
    return json(500, { ...BODIES.internal });
  }
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");

/* ------------------------------------------------------------------ */
/* Phase 5 handlers                                                    */
/* ------------------------------------------------------------------ */

export async function handleAdminOverview(request: Request, deps: AdminHttpDeps = {}): Promise<Response> {
  const pre = await preflight(request, deps, "admin-overview", "GET");
  if (!pre.ok) return pre.response;
  return run(() => pre.service.getUsage(pre.principal));
}

export async function handleAdminAccountsList(request: Request, deps: AdminHttpDeps = {}): Promise<Response> {
  const pre = await preflight(request, deps, "admin-accounts", "GET");
  if (!pre.ok) return pre.response;
  const p = params(request);
  const page = pageParams(p);
  if (!page) return invalid("Check the page details.");
  const role = p.get("role") ?? undefined;
  const level = p.get("level") ?? undefined;
  if (role !== undefined && !isRole(role)) return invalid("Check the role filter.");
  if (level !== undefined && !isLevel(level)) return invalid("Check the level filter.");
  return run(() => pre.service.listAccounts(pre.principal, {
    ...page,
    role,
    level,
    status: (p.get("status") as "active" | "suspended" | "email_unverified" | null) ?? undefined,
    q: p.get("q") ?? undefined,
    includeDeleted: p.get("includeDeleted") === "1",
  }));
}

export async function handleAdminAccountProvision(request: Request, deps: AdminHttpDeps = {}): Promise<Response> {
  const pre = await preflight(request, deps, "admin-accounts-provision", "POST");
  if (!pre.ok) return pre.response;
  const unknown = checkUnknown(pre.body, ["email", "displayName", "role", "level", "temporaryPassword"]);
  if (unknown) return unknown;
  return run(() => pre.service.provisionAccount(pre.principal, {
    email: str(pre.body.email),
    displayName: str(pre.body.displayName),
    role: pre.body.role as never,
    level: isLevel(pre.body.level) ? pre.body.level : null,
    temporaryPassword: str(pre.body.temporaryPassword),
  }), 201);
}

export async function handleAdminAccountUpdate(request: Request, deps: AdminHttpDeps = {}): Promise<Response> {
  const pre = await preflight(request, deps, "admin-accounts-update", "POST");
  if (!pre.ok) return pre.response;
  const unknown = checkUnknown(pre.body, ["id", "action", "role", "status"]);
  if (unknown) return unknown;
  const id = str(pre.body.id);
  switch (pre.body.action) {
    case "role":
      return run(() => pre.service.changeAccountRole(pre.principal, id, pre.body.role as never));
    case "status":
      return run(() => pre.service.setAccountStatus(pre.principal, id, pre.body.status as "active" | "suspended"));
    case "delete":
      return run(() => pre.service.setAccountDeleted(pre.principal, id, true));
    case "restore":
      return run(() => pre.service.setAccountDeleted(pre.principal, id, false));
    default:
      return invalid("Check the action.");
  }
}

export async function handleAdminContentList(request: Request, deps: AdminHttpDeps = {}): Promise<Response> {
  const pre = await preflight(request, deps, "admin-content", "GET");
  if (!pre.ok) return pre.response;
  const p = params(request);
  const kind = p.get("kind");
  if (!isContentKind(kind)) return invalid("Check the content type.");
  const page = pageParams(p);
  if (!page) return invalid("Check the page details.");
  const level = p.get("level") ?? undefined;
  if (level !== undefined && !isLevel(level)) return invalid("Check the level filter.");
  return run(() => pre.service.listContent(pre.principal, kind, {
    ...page,
    status: p.get("status") ?? undefined,
    level,
    q: p.get("q") ?? undefined,
    deletedOnly: p.get("deletedOnly") === "1",
  }));
}

export async function handleAdminContentCreate(request: Request, deps: AdminHttpDeps = {}): Promise<Response> {
  const pre = await preflight(request, deps, "admin-content-create", "POST");
  if (!pre.ok) return pre.response;
  const { kind, fields, ...rest } = pre.body;
  if (Object.keys(rest).length) return invalid("Unexpected field in request.");
  if (!isContentKind(kind) || typeof fields !== "object" || fields === null || Array.isArray(fields)) {
    return invalid("Check the content type and fields.");
  }
  return run(() => pre.service.createContent(pre.principal, kind, fields as Record<string, unknown>), 201);
}

export async function handleAdminContentUpdate(request: Request, deps: AdminHttpDeps = {}): Promise<Response> {
  const pre = await preflight(request, deps, "admin-content-update", "POST");
  if (!pre.ok) return pre.response;
  const { kind, id, fields, ...rest } = pre.body;
  if (Object.keys(rest).length) return invalid("Unexpected field in request.");
  if (!isContentKind(kind) || typeof fields !== "object" || fields === null || Array.isArray(fields)) {
    return invalid("Check the content type and fields.");
  }
  return run(() => pre.service.updateContent(pre.principal, kind, str(id), fields as Record<string, unknown>));
}

export async function handleAdminContentDecide(request: Request, deps: AdminHttpDeps = {}): Promise<Response> {
  const pre = await preflight(request, deps, "admin-content-decide", "POST");
  if (!pre.ok) return pre.response;
  const unknown = checkUnknown(pre.body, ["kind", "id", "action", "reason"]);
  if (unknown) return unknown;
  const kind = pre.body.kind;
  if (!isContentKind(kind)) return invalid("Check the content type.");
  return run(() => pre.service.decideContent(
    pre.principal, kind, str(pre.body.id),
    pre.body.action as ContentAction, typeof pre.body.reason === "string" ? pre.body.reason : null,
  ));
}

export async function handleAdminContentDelete(request: Request, deps: AdminHttpDeps = {}): Promise<Response> {
  return contentDeleted(request, deps, true);
}
export async function handleAdminContentRestore(request: Request, deps: AdminHttpDeps = {}): Promise<Response> {
  return contentDeleted(request, deps, false);
}
async function contentDeleted(request: Request, deps: AdminHttpDeps, deleted: boolean): Promise<Response> {
  const pre = await preflight(request, deps, deleted ? "admin-content-delete" : "admin-content-restore", "POST");
  if (!pre.ok) return pre.response;
  const unknown = checkUnknown(pre.body, ["kind", "id"]);
  if (unknown) return unknown;
  if (!isContentKind(pre.body.kind)) return invalid("Check the content type.");
  return run(() => pre.service.setContentDeleted(pre.principal, pre.body.kind as never, str(pre.body.id), deleted));
}

export async function handleAdminAuditList(request: Request, deps: AdminHttpDeps = {}): Promise<Response> {
  const pre = await preflight(request, deps, "admin-audit", "GET");
  if (!pre.ok) return pre.response;
  const p = params(request);
  const page = pageParams(p);
  if (!page) return invalid("Check the page details.");
  return run(() => pre.service.listAudit(pre.principal, {
    ...page,
    actor: p.get("actor") ?? undefined,
    action: p.get("action") ?? undefined,
    targetType: p.get("targetType") ?? undefined,
    from: p.get("from") ?? undefined,
    to: p.get("to") ?? undefined,
  }));
}

/* ------------------------------------------------------------------ */
/* Phase 6 handlers                                                    */
/* ------------------------------------------------------------------ */

export async function handlePortalProjectsList(request: Request, deps: AdminHttpDeps = {}): Promise<Response> {
  const pre = await preflight(request, deps, "portal-projects", "GET");
  if (!pre.ok) return pre.response;
  const page = pageParams(params(request));
  if (!page) return invalid("Check the page details.");
  return run(() => pre.service.listMyProjects(pre.principal, page));
}

export async function handlePortalProjectSubmit(request: Request, deps: AdminHttpDeps = {}): Promise<Response> {
  const pre = await preflight(request, deps, "portal-projects-submit", "POST");
  if (!pre.ok) return pre.response;
  const unknown = checkUnknown(pre.body, ["title", "description", "stack", "builders", "repoUrl"]);
  if (unknown) return unknown;
  return run(() => pre.service.submitProject(pre.principal, {
    title: str(pre.body.title),
    description: str(pre.body.description),
    stack: Array.isArray(pre.body.stack) ? (pre.body.stack as string[]) : [],
    builders: str(pre.body.builders),
    repoUrl: typeof pre.body.repoUrl === "string" ? pre.body.repoUrl : null,
  }), 201);
}

export async function handlePortalSubmissionsList(request: Request, deps: AdminHttpDeps = {}): Promise<Response> {
  const pre = await preflight(request, deps, "portal-submissions", "GET");
  if (!pre.ok) return pre.response;
  const p = params(request);
  const page = pageParams(p);
  if (!page) return invalid("Check the page details.");
  const status = p.get("status") ?? undefined;
  const type = p.get("type") ?? undefined;
  if (status !== undefined && !["submitted", "under_review", "approved", "needs_changes"].includes(status)) return invalid("Check the status filter.");
  if (type !== undefined && type !== "siwes" && type !== "fyp") return invalid("Check the type filter.");
  return run(() => pre.service.listSubmissions(pre.principal, {
    ...page,
    status: status as never,
    type: type as never,
    queue: p.get("queue") === "1",
  }));
}

export async function handlePortalSubmissionCreate(request: Request, deps: AdminHttpDeps = {}): Promise<Response> {
  const pre = await preflight(request, deps, "portal-submissions-create", "POST");
  if (!pre.ok) return pre.response;
  const unknown = checkUnknown(pre.body, ["type", "title", "summary", "supervisorOrCompany", "repoUrl"]);
  if (unknown) return unknown;
  return run(() => pre.service.createSubmission(pre.principal, {
    type: pre.body.type as never,
    title: str(pre.body.title),
    summary: str(pre.body.summary),
    supervisorOrCompany: str(pre.body.supervisorOrCompany),
    repoUrl: typeof pre.body.repoUrl === "string" ? pre.body.repoUrl : null,
  }), 201);
}

export async function handlePortalSubmissionDetail(request: Request, deps: AdminHttpDeps = {}): Promise<Response> {
  const pre = await preflight(request, deps, "portal-submissions-detail", "GET");
  if (!pre.ok) return pre.response;
  const id = params(request).get("id");
  if (!id) return invalid("Check the submission.");
  return run(() => pre.service.getSubmission(pre.principal, id));
}

export async function handlePortalSubmissionComment(request: Request, deps: AdminHttpDeps = {}): Promise<Response> {
  const pre = await preflight(request, deps, "portal-submissions-comment", "POST");
  if (!pre.ok) return pre.response;
  const unknown = checkUnknown(pre.body, ["id", "body"]);
  if (unknown) return unknown;
  return run(() => pre.service.commentOnSubmission(pre.principal, str(pre.body.id), str(pre.body.body)), 201);
}

export async function handlePortalSubmissionReview(request: Request, deps: AdminHttpDeps = {}): Promise<Response> {
  const pre = await preflight(request, deps, "portal-submissions-review", "POST");
  if (!pre.ok) return pre.response;
  const unknown = checkUnknown(pre.body, ["id", "action", "comment"]);
  if (unknown) return unknown;
  return run(() => pre.service.reviewSubmission(
    pre.principal, str(pre.body.id), pre.body.action as never,
    typeof pre.body.comment === "string" ? pre.body.comment : null,
  ));
}

export async function handlePortalSubmissionResubmit(request: Request, deps: AdminHttpDeps = {}): Promise<Response> {
  const pre = await preflight(request, deps, "portal-submissions-resubmit", "POST");
  if (!pre.ok) return pre.response;
  const unknown = checkUnknown(pre.body, ["id", "summary"]);
  if (unknown) return unknown;
  return run(() => pre.service.resubmitSubmission(
    pre.principal, str(pre.body.id),
    typeof pre.body.summary === "string" ? pre.body.summary : undefined,
  ));
}

export async function handlePortalEventsList(request: Request, deps: AdminHttpDeps = {}): Promise<Response> {
  const pre = await preflight(request, deps, "portal-events", "GET");
  if (!pre.ok) return pre.response;
  const page = pageParams(params(request));
  if (!page) return invalid("Check the page details.");
  return run(() => pre.service.listEvents(pre.principal, page));
}

export async function handlePortalEventPropose(request: Request, deps: AdminHttpDeps = {}): Promise<Response> {
  const pre = await preflight(request, deps, "portal-events-propose", "POST");
  if (!pre.ok) return pre.response;
  const unknown = checkUnknown(pre.body, ["title", "kind", "description", "venue", "startsAt", "endsAt"]);
  if (unknown) return unknown;
  return run(() => pre.service.proposeEvent(pre.principal, {
    title: str(pre.body.title),
    kind: pre.body.kind as never,
    description: str(pre.body.description),
    venue: typeof pre.body.venue === "string" ? pre.body.venue : null,
    startsAt: str(pre.body.startsAt),
    endsAt: typeof pre.body.endsAt === "string" ? pre.body.endsAt : null,
  }), 201);
}
