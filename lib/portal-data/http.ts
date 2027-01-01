/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * HTTP layer for the Phase 4 portal API (app/api/portal/...).
 *
 * Framework-agnostic handlers over Fetch Request/Response, mirroring
 * lib/auth/http.ts: thin route files delegate here and tests drive
 * the handlers directly. Transport rules live only here:
 * - Fail closed: when getPortalService() returns null (no DATABASE_URL
 *   or no wired driver — always today) every endpoint answers a
 *   generic 503. There is no demo/sample portal data, ever.
 * - Identity comes from the verified session cookie only (parsed and
 *   verified exactly like handleMe), or an injected getPrincipal in
 *   tests. Body/query role, level-for-writes, status, and actor
 *   fields are rejected as unknown fields.
 * - Mutations (all POST) require same-origin + the CSRF double-submit
 *   token, like cookie-authenticated auth endpoints.
 * - Fixed-window rate limiting per endpoint (read/write/search/
 *   download ceilings), keyed by hashed IP + principal id.
 * - Every response is Cache-Control: no-store; signed URLs appear
 *   only in the download-link success body and are never logged.
 *
 * Error mapping: unauthenticated 401, forbidden 403, not_found 404
 * (generic; used where existence must not leak), validation 400 with
 * field messages, conflict 409, storage_unavailable 503, service
 * exceptions a generic 500 with no internal detail.
 */

import {
  CSRF_COOKIE,
  CSRF_HEADER,
  isSameOriginRequest,
  verifyCsrfToken,
} from "../security/csrf.ts";
import { readAuthEnv } from "../security/env.ts";
import { base64UrlEncode } from "../security/crypto-utils.ts";
import {
  FixedWindowRateLimiter,
  type RateLimiter,
} from "../security/rate-limit.ts";
import type { Principal } from "../security/roles.ts";
import {
  SESSION_COOKIE,
  isSessionSecretConfigured,
  verifySessionToken,
} from "../security/session.ts";
import { getPortalService } from "./factory.ts";
import { isLevel, type Level, type PortalResult, type PortalService } from "./types.ts";
import { RESOURCE_TYPES, type ResourceType } from "./types.ts";

/* ------------------------------------------------------------------ */
/* Dependencies                                                        */
/* ------------------------------------------------------------------ */

export interface PortalHttpDeps {
  /** Defaults to the fail-closed factory. */
  getService?: () => PortalService | null;
  /** Defaults to session-cookie verification against AUTH_SESSION_SECRET. */
  getPrincipal?: (request: Request) => Promise<Principal | null> | Principal | null;
  rateLimiter?: RateLimiter;
  allowedOrigin?: string | null;
  sessionSecret?: string | null;
  nowSeconds?: () => number;
}

function allowedOrigin(deps: PortalHttpDeps): string | null {
  return deps.allowedOrigin !== undefined ? deps.allowedOrigin : (readAuthEnv().APP_ORIGIN ?? null);
}

function resolveService(deps: PortalHttpDeps): PortalService | null {
  try {
    return (deps.getService ?? getPortalService)();
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Generic responses                                                   */
/* ------------------------------------------------------------------ */

const UNAVAILABLE_BODY = {
  error: "service_unavailable",
  message: "This service is not available yet.",
} as const;
const FORBIDDEN_BODY = {
  error: "forbidden",
  message: "Request could not be verified.",
} as const;
const NOT_FOUND_BODY = { error: "not_found", message: "Not found." } as const;
const UNAUTHENTICATED_BODY = {
  error: "unauthenticated",
  message: "Your session has expired. Log in again.",
} as const;
const INTERNAL_ERROR_BODY = {
  error: "internal_error",
  message: "Something went wrong. Try again.",
} as const;
const RATE_LIMITED_BODY = {
  error: "rate_limited",
  message: "Too many attempts. Wait a little, then try again.",
} as const;

function jsonResponse(
  status: number,
  body: Record<string, unknown>,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
      ...extraHeaders,
    },
  });
}

function unavailable(): Response {
  return jsonResponse(503, { ...UNAVAILABLE_BODY });
}

function mapResult<T>(
  result: PortalResult<T>,
  okStatus = 200,
  wrap: (value: T) => Record<string, unknown> = (value) => ({ value: value as unknown }),
): Response {
  if (result.ok) return jsonResponse(okStatus, wrap(result.value));
  switch (result.error) {
    case "unauthenticated":
      return jsonResponse(401, { ...UNAUTHENTICATED_BODY });
    case "forbidden":
      return jsonResponse(403, { ...FORBIDDEN_BODY });
    case "not_found":
      return jsonResponse(404, { ...NOT_FOUND_BODY });
    case "conflict":
      return jsonResponse(409, { error: "conflict", message: result.message });
    case "storage_unavailable":
      return jsonResponse(503, {
        error: "service_unavailable",
        message: result.message,
      });
    case "validation":
      return jsonResponse(400, {
        error: "invalid_input",
        message: result.message,
        fields: result.fields ?? {},
      });
  }
}

/* ------------------------------------------------------------------ */
/* Request plumbing (mirrors lib/auth/http.ts)                         */
/* ------------------------------------------------------------------ */

function parseCookies(request: Request): Map<string, string> {
  const cookies = new Map<string, string>();
  const header = request.headers.get("cookie");
  if (!header) return cookies;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const name = part.slice(0, eq).trim();
    const raw = part.slice(eq + 1).trim();
    if (!name) continue;
    try {
      cookies.set(name, decodeURIComponent(raw));
    } catch {
      cookies.set(name, raw);
    }
  }
  return cookies;
}

function clientIp(request: Request): string {
  return (
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown"
  );
}

async function hashKeyPart(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return base64UrlEncode(new Uint8Array(digest)).slice(0, 32);
}

const RATE_WINDOW_MS = 60_000;
const RATE_LIMITS: Record<string, number> = {
  read: 120,
  write: 30,
  search: 60,
  download: 30,
};
const defaultLimiters = new Map<string, FixedWindowRateLimiter>();
function defaultLimiter(kind: string): FixedWindowRateLimiter {
  let limiter = defaultLimiters.get(kind);
  if (!limiter) {
    limiter = new FixedWindowRateLimiter({
      limit: RATE_LIMITS[kind] ?? 60,
      windowMs: RATE_WINDOW_MS,
    });
    defaultLimiters.set(kind, limiter);
  }
  return limiter;
}

async function enforceRateLimit(
  request: Request,
  deps: PortalHttpDeps,
  endpoint: string,
  kind: keyof typeof RATE_LIMITS,
  principalId: string | null,
): Promise<Response | null> {
  const limiter = deps.rateLimiter ?? defaultLimiter(kind);
  const ipHash = await hashKeyPart(clientIp(request));
  const key = `${endpoint}:${kind}:${ipHash}:${principalId ?? "anon"}`;
  const result = limiter.check(key);
  if (!result.allowed) {
    return jsonResponse(429, { ...RATE_LIMITED_BODY }, {
      "retry-after": String(Math.ceil(result.retryAfterMs / 1000)),
    });
  }
  return null;
}

const MAX_BODY_BYTES = 16_384;

type BodyParseResult =
  | { ok: true; body: Record<string, unknown> }
  | { ok: false; response: Response };

async function parseJsonBody(request: Request): Promise<BodyParseResult> {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return {
      ok: false,
      response: jsonResponse(413, {
        error: "payload_too_large",
        message: "Request was too large.",
      }),
    };
  }
  let text: string;
  try {
    text = await request.text();
  } catch {
    return {
      ok: false,
      response: jsonResponse(400, {
        error: "invalid_json",
        message: "Check the details and try again.",
      }),
    };
  }
  const contentType = request.headers.get("content-type")?.split(";")[0]?.trim();
  if (contentType !== "application/json") {
    return {
      ok: false,
      response: jsonResponse(415, {
        error: "unsupported_media_type",
        message: "Expected a JSON request body.",
      }),
    };
  }
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    return {
      ok: false,
      response: jsonResponse(413, {
        error: "payload_too_large",
        message: "Request was too large.",
      }),
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {
      ok: false,
      response: jsonResponse(400, {
        error: "invalid_json",
        message: "Check the details and try again.",
      }),
    };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return {
      ok: false,
      response: jsonResponse(400, {
        error: "invalid_input",
        message: "Check the details and try again.",
      }),
    };
  }
  return { ok: true, body: parsed as Record<string, unknown> };
}

type FieldErrors = Map<string, string>;

function validationError(errors: FieldErrors): Response {
  const first = errors.values().next().value as string;
  return jsonResponse(400, {
    error: "invalid_input",
    message: first,
    fields: Object.fromEntries(errors),
  });
}

function checkUnknown(
  body: Record<string, unknown>,
  allowed: readonly string[],
  errors: FieldErrors,
): void {
  const set = new Set(allowed);
  if (Object.keys(body).some((k) => !set.has(k))) {
    errors.set("_body", "Unexpected field in request.");
  }
}

/** Verified principal, or a ready-to-return error response. */
async function resolvePrincipal(
  request: Request,
  deps: PortalHttpDeps,
): Promise<{ ok: true; principal: Principal } | { ok: false; response: Response }> {
  if (deps.getPrincipal) {
    const principal = await deps.getPrincipal(request);
    if (!principal) return { ok: false, response: jsonResponse(401, { ...UNAUTHENTICATED_BODY }) };
    return { ok: true, principal };
  }
  const secret = deps.sessionSecret !== undefined ? deps.sessionSecret : readAuthEnv().AUTH_SESSION_SECRET;
  if (!isSessionSecretConfigured(secret)) {
    return { ok: false, response: unavailable() };
  }
  const cookies = parseCookies(request);
  const principal = await verifySessionToken(
    cookies.get(SESSION_COOKIE),
    secret,
    deps.nowSeconds?.(),
  );
  if (!principal) {
    return { ok: false, response: jsonResponse(401, { ...UNAUTHENTICATED_BODY }) };
  }
  return { ok: true, principal };
}

interface MutationPreflight {
  body: Record<string, unknown>;
  principal: Principal;
}

/** Method + same-origin + CSRF + body + principal. Null = response ready. */
async function mutationPreflight(
  request: Request,
  deps: PortalHttpDeps,
  endpoint: string,
): Promise<{ ok: true; value: MutationPreflight } | { ok: false; response: Response }> {
  if (request.method !== "POST") {
    return {
      ok: false,
      response: jsonResponse(405, {
        error: "method_not_allowed",
        message: "Method not allowed.",
      }),
    };
  }
  const sameOrigin = isSameOriginRequest({
    origin: request.headers.get("origin"),
    referer: request.headers.get("referer"),
    host: request.headers.get("host"),
    allowedOrigin: allowedOrigin(deps),
  });
  if (!sameOrigin) return { ok: false, response: jsonResponse(403, { ...FORBIDDEN_BODY }) };
  const cookies = parseCookies(request);
  const csrfOk = verifyCsrfToken(cookies.get(CSRF_COOKIE), request.headers.get(CSRF_HEADER));
  if (!csrfOk) return { ok: false, response: jsonResponse(403, { ...FORBIDDEN_BODY }) };

  const principalResolved = await resolvePrincipal(request, deps);
  if (!principalResolved.ok) return principalResolved;
  const limited = await enforceRateLimit(
    request,
    deps,
    endpoint,
    "write",
    principalResolved.principal.id,
  );
  if (limited) return { ok: false, response: limited };

  const parsed = await parseJsonBody(request);
  if (!parsed.ok) return parsed;
  return {
    ok: true,
    value: { body: parsed.body, principal: principalResolved.principal },
  };
}

async function readPreflight(
  request: Request,
  deps: PortalHttpDeps,
  endpoint: string,
  kind: keyof typeof RATE_LIMITS,
): Promise<{ ok: true; principal: Principal } | { ok: false; response: Response }> {
  if (request.method !== "GET") {
    return {
      ok: false,
      response: jsonResponse(405, {
        error: "method_not_allowed",
        message: "Method not allowed.",
      }),
    };
  }
  const principalResolved = await resolvePrincipal(request, deps);
  if (!principalResolved.ok) return principalResolved;
  const limited = await enforceRateLimit(
    request,
    deps,
    endpoint,
    kind,
    principalResolved.principal.id,
  );
  if (limited) return { ok: false, response: limited };
  return { ok: true, principal: principalResolved.principal };
}

function queryParams(request: Request): URLSearchParams {
  try {
    return new URL(request.url).searchParams;
  } catch {
    return new URLSearchParams();
  }
}

/** Strict integer query param; records an error instead of coercing junk. */
function readIntParam(
  params: URLSearchParams,
  name: string,
  errors: FieldErrors,
): number | undefined {
  const raw = params.get(name);
  if (raw === null) return undefined;
  if (!/^\d+$/.test(raw)) {
    errors.set(name, "Check the page details.");
    return undefined;
  }
  const value = Number(raw);
  return Number.isSafeInteger(value) ? value : undefined;
}

function readLevelParam(params: URLSearchParams, errors: FieldErrors): Level | undefined {
  const raw = params.get("level");
  if (raw === null) return undefined;
  if (!isLevel(raw)) {
    errors.set("level", "Select a valid level.");
    return undefined;
  }
  return raw;
}

function pageParams(
  params: URLSearchParams,
  errors: FieldErrors,
): { page?: number; pageSize?: number } {
  const page = readIntParam(params, "page", errors);
  const pageSize = readIntParam(params, "pageSize", errors);
  return {
    ...(page !== undefined ? { page } : {}),
    ...(pageSize !== undefined ? { pageSize } : {}),
  };
}

function runService<T>(
  call: () => Promise<PortalResult<T>>,
  okStatus: number,
  wrap: (value: T) => Record<string, unknown>,
): Promise<Response> {
  return call()
    .then((result) => mapResult(result, okStatus, wrap))
    .catch(() => jsonResponse(500, { ...INTERNAL_ERROR_BODY }));
}

/* ------------------------------------------------------------------ */
/* Handlers                                                            */
/* ------------------------------------------------------------------ */

export async function handlePortalHome(request: Request, deps: PortalHttpDeps = {}): Promise<Response> {
  const pre = await readPreflight(request, deps, "home", "read");
  if (!pre.ok) return pre.response;
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(
    () => service.getHome(pre.principal),
    200,
    (value) => ({ home: value as unknown }),
  );
}

export async function handlePortalNotices(request: Request, deps: PortalHttpDeps = {}): Promise<Response> {
  const pre = await readPreflight(request, deps, "notices", "read");
  if (!pre.ok) return pre.response;
  const params = queryParams(request);
  const errors: FieldErrors = new Map();
  const level = readLevelParam(params, errors);
  const page = pageParams(params, errors);
  if (errors.size > 0) return validationError(errors);
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(
    () => service.listNotices(pre.principal, { ...(level ? { level } : {}), ...page }),
    200,
    (value) => ({ notices: value as unknown }),
  );
}

export async function handlePortalNoticeRead(request: Request, deps: PortalHttpDeps = {}): Promise<Response> {
  const pre = await mutationPreflight(request, deps, "notice-read");
  if (!pre.ok) return pre.response;
  const errors: FieldErrors = new Map();
  checkUnknown(pre.value.body, ["noticeId"], errors);
  const noticeId = pre.value.body.noticeId;
  if (typeof noticeId !== "string" || noticeId.trim() === "") {
    errors.set("noticeId", "Which notice did you read?");
  }
  if (errors.size > 0) return validationError(errors);
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(
    () => service.markNoticeRead(pre.value.principal, (noticeId as string).trim()),
    200,
    (value) => ({ ...value }),
  );
}

export async function handlePortalProfileGet(request: Request, deps: PortalHttpDeps = {}): Promise<Response> {
  const pre = await readPreflight(request, deps, "profile", "read");
  if (!pre.ok) return pre.response;
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(
    () => service.getProfile(pre.principal),
    200,
    (value) => ({ profile: value as unknown }),
  );
}

export async function handlePortalProfileUpdate(request: Request, deps: PortalHttpDeps = {}): Promise<Response> {
  const pre = await mutationPreflight(request, deps, "profile-update");
  if (!pre.ok) return pre.response;
  const service = resolveService(deps);
  if (!service) return unavailable();
  // Service validation owns field rules (links/skills/caps); unknown
  // fields are rejected there as well as here for a stable shape.
  const errors: FieldErrors = new Map();
  checkUnknown(pre.value.body, ["phone", "bio", "skills", "links", "displayPreferences"], errors);
  if (errors.size > 0) return validationError(errors);
  return runService(
    () => service.updateProfile(pre.value.principal, pre.value.body as never),
    200,
    (value) => ({ profile: value as unknown }),
  );
}

export async function handlePortalTimetableList(request: Request, deps: PortalHttpDeps = {}): Promise<Response> {
  const pre = await readPreflight(request, deps, "timetable", "read");
  if (!pre.ok) return pre.response;
  const params = queryParams(request);
  const errors: FieldErrors = new Map();
  const level = readLevelParam(params, errors);
  const dayOfWeek = readIntParam(params, "day", errors);
  if (dayOfWeek !== undefined && (dayOfWeek < 1 || dayOfWeek > 5)) {
    errors.set("day", "Select a weekday, Monday to Friday.");
  }
  const page = pageParams(params, errors);
  if (errors.size > 0) return validationError(errors);
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(
    () =>
      service.listTimetable(pre.principal, {
        ...(level ? { level } : {}),
        ...(dayOfWeek !== undefined ? { dayOfWeek } : {}),
        ...page,
      }),
    200,
    (value) => ({ timetable: value as unknown }),
  );
}

export async function handlePortalTimetableDraftsList(request: Request, deps: PortalHttpDeps = {}): Promise<Response> {
  const pre = await readPreflight(request, deps, "timetable-drafts", "read");
  if (!pre.ok) return pre.response;
  const params = queryParams(request);
  const errors: FieldErrors = new Map();
  const level = readLevelParam(params, errors);
  const page = pageParams(params, errors);
  if (errors.size > 0) return validationError(errors);
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(
    () => service.listTimetableDrafts(pre.principal, { ...(level ? { level } : {}), ...page }),
    200,
    (value) => ({ timetable: value as unknown }),
  );
}

export async function handlePortalTimetableDraftCreate(request: Request, deps: PortalHttpDeps = {}): Promise<Response> {
  const pre = await mutationPreflight(request, deps, "timetable-draft-create");
  if (!pre.ok) return pre.response;
  const errors: FieldErrors = new Map();
  checkUnknown(
    pre.value.body,
    ["dayOfWeek", "start", "end", "courseId", "courseCode", "courseTitle", "venue"],
    errors,
  );
  if (errors.size > 0) return validationError(errors);
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(
    () => service.createTimetableDraft(pre.value.principal, pre.value.body as never),
    201,
    (value) => ({ entry: value as unknown }),
  );
}

export async function handlePortalTimetableDraftUpdate(request: Request, deps: PortalHttpDeps = {}): Promise<Response> {
  const pre = await mutationPreflight(request, deps, "timetable-draft-update");
  if (!pre.ok) return pre.response;
  const errors: FieldErrors = new Map();
  checkUnknown(
    pre.value.body,
    ["entryId", "dayOfWeek", "start", "end", "courseId", "courseCode", "courseTitle", "venue"],
    errors,
  );
  const entryId = pre.value.body.entryId;
  if (typeof entryId !== "string" || entryId.trim() === "") {
    errors.set("entryId", "Which timetable entry?");
  }
  if (errors.size > 0) return validationError(errors);
  const patch: Record<string, unknown> = { ...pre.value.body };
  delete patch.entryId;
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(
    () => service.updateTimetableDraft(pre.value.principal, (entryId as string).trim(), patch as never),
    200,
    (value) => ({ entry: value as unknown }),
  );
}

async function entryIdMutation(
  request: Request,
  deps: PortalHttpDeps,
  endpoint: string,
  run: (service: PortalService, principal: Principal, entryId: string) => Promise<PortalResult<unknown>>,
  okStatus = 200,
): Promise<Response> {
  const pre = await mutationPreflight(request, deps, endpoint);
  if (!pre.ok) return pre.response;
  const errors: FieldErrors = new Map();
  checkUnknown(pre.value.body, ["entryId"], errors);
  const entryId = pre.value.body.entryId;
  if (typeof entryId !== "string" || entryId.trim() === "") {
    errors.set("entryId", "Which timetable entry?");
  }
  if (errors.size > 0) return validationError(errors);
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(() => run(service, pre.value.principal, (entryId as string).trim()), okStatus, (value) => ({
    entry: value as unknown,
  }));
}

export function handlePortalTimetableApprove(request: Request, deps: PortalHttpDeps = {}): Promise<Response> {
  return entryIdMutation(request, deps, "timetable-approve", (s, p, id) =>
    s.approveTimetableEntry(p, id),
  );
}

export function handlePortalTimetableRevert(request: Request, deps: PortalHttpDeps = {}): Promise<Response> {
  return entryIdMutation(request, deps, "timetable-revert", (s, p, id) =>
    s.revertTimetableEntry(p, id),
  );
}

export async function handlePortalResourcesList(request: Request, deps: PortalHttpDeps = {}): Promise<Response> {
  const pre = await readPreflight(request, deps, "resources", "read");
  if (!pre.ok) return pre.response;
  const params = queryParams(request);
  const errors: FieldErrors = new Map();
  const level = readLevelParam(params, errors);
  const page = pageParams(params, errors);
  const courseId = params.get("courseId") ?? undefined;
  const typeRaw = params.get("type");
  let type: ResourceType | undefined;
  if (typeRaw !== null) {
    if ((RESOURCE_TYPES as readonly string[]).includes(typeRaw)) type = typeRaw as ResourceType;
    else errors.set("type", "Select a valid resource type.");
  }
  if (errors.size > 0) return validationError(errors);
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(
    () =>
      service.listResources(pre.principal, {
        ...(courseId ? { courseId } : {}),
        ...(level ? { level } : {}),
        ...(type ? { type } : {}),
        ...page,
      }),
    200,
    (value) => ({ resources: value as unknown }),
  );
}

export async function handlePortalResourceGet(request: Request, deps: PortalHttpDeps = {}): Promise<Response> {
  const pre = await readPreflight(request, deps, "resource", "read");
  if (!pre.ok) return pre.response;
  const params = queryParams(request);
  const resourceId = params.get("id");
  if (!resourceId) {
    const errors: FieldErrors = new Map([["id", "Which resource?"]]);
    return validationError(errors);
  }
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(
    () => service.getResource(pre.principal, resourceId),
    200,
    (value) => ({ resource: value as unknown }),
  );
}

export async function handlePortalResourceCreate(request: Request, deps: PortalHttpDeps = {}): Promise<Response> {
  const pre = await mutationPreflight(request, deps, "resource-create");
  if (!pre.ok) return pre.response;
  const errors: FieldErrors = new Map();
  checkUnknown(
    pre.value.body,
    ["courseId", "level", "type", "title", "description", "bucket", "objectKey", "contentType", "sizeBytes", "checksum"],
    errors,
  );
  if (errors.size > 0) return validationError(errors);
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(
    () => service.createResource(pre.value.principal, pre.value.body as never),
    201,
    (value) => ({ resource: value as unknown }),
  );
}

async function resourceIdMutation(
  request: Request,
  deps: PortalHttpDeps,
  endpoint: string,
  allowed: readonly string[],
  run: (service: PortalService, principal: Principal, body: Record<string, unknown>) => Promise<PortalResult<unknown>>,
  wrap: (value: unknown) => Record<string, unknown>,
): Promise<Response> {
  const pre = await mutationPreflight(request, deps, endpoint);
  if (!pre.ok) return pre.response;
  const errors: FieldErrors = new Map();
  checkUnknown(pre.value.body, allowed, errors);
  const resourceId = pre.value.body.resourceId;
  if (typeof resourceId !== "string" || resourceId.trim() === "") {
    errors.set("resourceId", "Which resource?");
  }
  if (errors.size > 0) return validationError(errors);
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(
    () => run(service, pre.value.principal, pre.value.body),
    200,
    wrap,
  );
}

export function handlePortalResourceApprove(request: Request, deps: PortalHttpDeps = {}): Promise<Response> {
  return resourceIdMutation(
    request,
    deps,
    "resource-approve",
    ["resourceId"],
    (s, p, body) => s.approveResource(p, (body.resourceId as string).trim()),
    (value) => ({ resource: value as unknown }),
  );
}

export function handlePortalResourceReject(request: Request, deps: PortalHttpDeps = {}): Promise<Response> {
  return resourceIdMutation(
    request,
    deps,
    "resource-reject",
    ["resourceId", "reason"],
    (s, p, body) =>
      s.rejectResource(p, (body.resourceId as string).trim(), String(body.reason ?? "")),
    (value) => ({ resource: value as unknown }),
  );
}

export function handlePortalResourceDownloadLink(request: Request, deps: PortalHttpDeps = {}): Promise<Response> {
  return resourceIdMutation(
    request,
    deps,
    "resource-download",
    ["resourceId"],
    (s, p, body) => s.getResourceDownloadLink(p, (body.resourceId as string).trim()),
    (value) => ({ download: value as unknown }),
  );
}

export async function handlePortalSearch(request: Request, deps: PortalHttpDeps = {}): Promise<Response> {
  const pre = await readPreflight(request, deps, "search", "search");
  if (!pre.ok) return pre.response;
  const params = queryParams(request);
  const errors: FieldErrors = new Map();
  const level = readLevelParam(params, errors);
  const page = pageParams(params, errors);
  const q = params.get("q") ?? "";
  if (errors.size > 0) return validationError(errors);
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(
    () => service.search(pre.principal, { q, ...(level ? { level } : {}), ...page }),
    200,
    (value) => ({ results: value as unknown }),
  );
}
