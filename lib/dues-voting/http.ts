/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * HTTP layer for the Phase 7/8 dues + voting API
 * (app/api/portal/dues/..., app/api/portal/voting/...).
 *
 * Framework-agnostic handlers over Fetch Request/Response, mirroring
 * lib/portal-data/http.ts: thin route files delegate here and tests
 * drive the handlers directly. Transport rules live only here:
 * - Fail closed: when getDuesVotingService() returns null (no
 *   DATABASE_URL, no wired driver, or no ballot secret — always
 *   today) every endpoint answers a generic 503. No demo data, ever.
 * - Identity comes from the verified session cookie only, or an
 *   injected getPrincipal in tests. Body/query role, level, status,
 *   and actor fields are rejected as unknown fields.
 * - Mutations (all POST) require same-origin + the CSRF double-submit
 *   token. Ballot casting and exports get stricter rate limits.
 * - Every response is Cache-Control: no-store. CSV exports are
 *   attachments with a fixed filename (never user input).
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
import { getDuesVotingService } from "./factory.ts";
import type {
  DuesItemInput,
  DuesPaymentInput,
  DuesVotingService,
  ElectionInput,
  ModuleResult,
} from "./types.ts";

export interface DuesVotingHttpDeps {
  getService?: () => DuesVotingService | null;
  getPrincipal?: (request: Request) => Promise<Principal | null> | Principal | null;
  rateLimiter?: RateLimiter;
  allowedOrigin?: string | null;
  sessionSecret?: string | null;
  nowSeconds?: () => number;
}

function allowedOrigin(deps: DuesVotingHttpDeps): string | null {
  return deps.allowedOrigin !== undefined
    ? deps.allowedOrigin
    : (readAuthEnv().APP_ORIGIN ?? null);
}

function resolveService(deps: DuesVotingHttpDeps): DuesVotingService | null {
  try {
    return (deps.getService ?? getDuesVotingService)();
  } catch {
    return null;
  }
}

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
  result: ModuleResult<T>,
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
  cast: 10,
  export: 10,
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
  deps: DuesVotingHttpDeps,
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

const MAX_BODY_BYTES = 65_536;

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

async function resolvePrincipal(
  request: Request,
  deps: DuesVotingHttpDeps,
): Promise<{ ok: true; principal: Principal } | { ok: false; response: Response }> {
  if (deps.getPrincipal) {
    const principal = await deps.getPrincipal(request);
    if (!principal) {
      return { ok: false, response: jsonResponse(401, { ...UNAUTHENTICATED_BODY }) };
    }
    return { ok: true, principal };
  }
  const secret =
    deps.sessionSecret !== undefined ? deps.sessionSecret : readAuthEnv().AUTH_SESSION_SECRET;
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

async function mutationPreflight(
  request: Request,
  deps: DuesVotingHttpDeps,
  endpoint: string,
  kind: keyof typeof RATE_LIMITS = "write",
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
    kind,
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
  deps: DuesVotingHttpDeps,
  endpoint: string,
  kind: keyof typeof RATE_LIMITS = "read",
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

function runService<T>(
  call: () => Promise<ModuleResult<T>>,
  okStatus: number,
  wrap: (value: T) => Record<string, unknown>,
): Promise<Response> {
  return call()
    .then((result) => mapResult(result, okStatus, wrap))
    .catch(() => jsonResponse(500, { ...INTERNAL_ERROR_BODY }));
}

function runCsv(
  call: () => Promise<ModuleResult<{ filename: string; csv: string }>>,
): Promise<Response> {
  return call()
    .then((result) => {
      if (!result.ok) return mapResult(result);
      return new Response(result.value.csv, {
        status: 200,
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="${result.value.filename}"`,
          "cache-control": "no-store",
        },
      });
    })
    .catch(() => jsonResponse(500, { ...INTERNAL_ERROR_BODY }));
}

function requiredId(
  body: Record<string, unknown>,
  field: string,
  errors: FieldErrors,
): string {
  const value = body[field];
  if (typeof value !== "string" || value.trim() === "") {
    errors.set(field, "Check the details and try again.");
    return "";
  }
  return value.trim();
}

/* ------------------------------------------------------------------ */
/* Dues handlers                                                       */
/* ------------------------------------------------------------------ */

export async function handleDuesSummary(
  request: Request,
  deps: DuesVotingHttpDeps = {},
): Promise<Response> {
  const pre = await readPreflight(request, deps, "dues-summary");
  if (!pre.ok) return pre.response;
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(() => service.getDuesSummary(pre.principal), 200, (value) => ({
    summary: value as unknown,
  }));
}

export async function handleDuesItemsList(
  request: Request,
  deps: DuesVotingHttpDeps = {},
): Promise<Response> {
  const pre = await readPreflight(request, deps, "dues-items");
  if (!pre.ok) return pre.response;
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(() => service.listDuesItems(pre.principal), 200, (value) => ({
    items: value as unknown,
  }));
}

const DUES_ITEM_FIELDS = [
  "name",
  "description",
  "amountKobo",
  "applicableLevels",
  "deadline",
  "paymentInstructions",
  "isActive",
] as const;

export async function handleDuesItemCreate(
  request: Request,
  deps: DuesVotingHttpDeps = {},
): Promise<Response> {
  const pre = await mutationPreflight(request, deps, "dues-item-create");
  if (!pre.ok) return pre.response;
  const errors: FieldErrors = new Map();
  checkUnknown(pre.value.body, DUES_ITEM_FIELDS, errors);
  if (errors.size > 0) return validationError(errors);
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(
    () => service.createDuesItem(pre.value.principal, pre.value.body as unknown as DuesItemInput),
    201,
    (value) => ({ item: value as unknown }),
  );
}

export async function handleDuesItemUpdate(
  request: Request,
  deps: DuesVotingHttpDeps = {},
): Promise<Response> {
  const pre = await mutationPreflight(request, deps, "dues-item-update");
  if (!pre.ok) return pre.response;
  const errors: FieldErrors = new Map();
  checkUnknown(pre.value.body, ["itemId", ...DUES_ITEM_FIELDS], errors);
  const itemId = requiredId(pre.value.body, "itemId", errors);
  if (errors.size > 0) return validationError(errors);
  const { itemId: _ignored, ...patch } = pre.value.body;
  void _ignored;
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(
    () => service.updateDuesItem(pre.value.principal, itemId, patch as never),
    200,
    (value) => ({ item: value as unknown }),
  );
}

export async function handleDuesPaymentSubmit(
  request: Request,
  deps: DuesVotingHttpDeps = {},
): Promise<Response> {
  const pre = await mutationPreflight(request, deps, "dues-payment-submit");
  if (!pre.ok) return pre.response;
  const errors: FieldErrors = new Map();
  checkUnknown(
    pre.value.body,
    ["duesItemId", "amountKobo", "reference", "note", "evidence"],
    errors,
  );
  const evidence = pre.value.body.evidence;
  if (
    evidence !== undefined &&
    evidence !== null &&
    (typeof evidence !== "object" || Array.isArray(evidence))
  ) {
    errors.set("evidence", "Evidence storage is not valid.");
  } else if (evidence && typeof evidence === "object") {
    checkUnknown(
      evidence as Record<string, unknown>,
      ["bucket", "objectKey", "contentType", "sizeBytes", "checksum"],
      errors,
    );
  }
  if (errors.size > 0) return validationError(errors);
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(
    () =>
      service.submitPayment(
        pre.value.principal,
        pre.value.body as unknown as DuesPaymentInput,
      ),
    201,
    (value) => ({ payment: value as unknown }),
  );
}

export async function handleDuesPendingList(
  request: Request,
  deps: DuesVotingHttpDeps = {},
): Promise<Response> {
  const pre = await readPreflight(request, deps, "dues-pending");
  if (!pre.ok) return pre.response;
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(() => service.listPendingPayments(pre.principal), 200, (value) => ({
    payments: value as unknown,
  }));
}

export async function handleDuesPaymentConfirm(
  request: Request,
  deps: DuesVotingHttpDeps = {},
): Promise<Response> {
  const pre = await mutationPreflight(request, deps, "dues-payment-confirm");
  if (!pre.ok) return pre.response;
  const errors: FieldErrors = new Map();
  checkUnknown(pre.value.body, ["paymentId"], errors);
  const paymentId = requiredId(pre.value.body, "paymentId", errors);
  if (errors.size > 0) return validationError(errors);
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(
    () => service.confirmPayment(pre.value.principal, paymentId),
    200,
    (value) => ({ payment: value.payment as unknown, receipt: value.receipt as unknown }),
  );
}

export async function handleDuesPaymentReject(
  request: Request,
  deps: DuesVotingHttpDeps = {},
): Promise<Response> {
  const pre = await mutationPreflight(request, deps, "dues-payment-reject");
  if (!pre.ok) return pre.response;
  const errors: FieldErrors = new Map();
  checkUnknown(pre.value.body, ["paymentId", "reason"], errors);
  const paymentId = requiredId(pre.value.body, "paymentId", errors);
  const reason = pre.value.body.reason;
  if (typeof reason !== "string" || reason.trim() === "") {
    errors.set("reason", "Give a reason the student can act on.");
  }
  if (errors.size > 0) return validationError(errors);
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(
    () => service.rejectPayment(pre.value.principal, paymentId, reason as string),
    200,
    (value) => ({ payment: value as unknown }),
  );
}

export async function handleDuesReceiptGet(
  request: Request,
  deps: DuesVotingHttpDeps = {},
): Promise<Response> {
  const pre = await readPreflight(request, deps, "dues-receipt");
  if (!pre.ok) return pre.response;
  const paymentId = queryParams(request).get("paymentId") ?? "";
  if (!paymentId) {
    return validationError(new Map([["paymentId", "Which payment receipt?"]]));
  }
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(
    () => service.getReceipt(pre.principal, paymentId),
    200,
    (value) => ({ receipt: value as unknown }),
  );
}

export async function handleDuesReceiptsMine(
  request: Request,
  deps: DuesVotingHttpDeps = {},
): Promise<Response> {
  const pre = await readPreflight(request, deps, "dues-receipts-mine");
  if (!pre.ok) return pre.response;
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(() => service.listMyReceipts(pre.principal), 200, (value) => ({
    receipts: value as unknown,
  }));
}

export async function handleDuesReconciliation(
  request: Request,
  deps: DuesVotingHttpDeps = {},
): Promise<Response> {
  const pre = await readPreflight(request, deps, "dues-reconciliation");
  if (!pre.ok) return pre.response;
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(() => service.getReconciliation(pre.principal), 200, (value) => ({
    reconciliation: value as unknown,
  }));
}

export async function handleDuesReconciliationExport(
  request: Request,
  deps: DuesVotingHttpDeps = {},
): Promise<Response> {
  const pre = await readPreflight(request, deps, "dues-reconciliation-export", "export");
  if (!pre.ok) return pre.response;
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runCsv(() => service.exportReconciliationCsv(pre.principal));
}

/* ------------------------------------------------------------------ */
/* Voting handlers                                                     */
/* ------------------------------------------------------------------ */

export async function handleElectionsList(
  request: Request,
  deps: DuesVotingHttpDeps = {},
): Promise<Response> {
  const pre = await readPreflight(request, deps, "elections-list");
  if (!pre.ok) return pre.response;
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(() => service.listElections(pre.principal), 200, (value) => ({
    elections: value as unknown,
  }));
}

export async function handleElectionGet(
  request: Request,
  deps: DuesVotingHttpDeps = {},
): Promise<Response> {
  const pre = await readPreflight(request, deps, "election-get");
  if (!pre.ok) return pre.response;
  const electionId = queryParams(request).get("id") ?? "";
  if (!electionId) {
    return validationError(new Map([["id", "Which election?"]]));
  }
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(
    () => service.getElection(pre.principal, electionId),
    200,
    (value) => ({ election: value as unknown }),
  );
}

function sanitizeOffices(raw: unknown, errors: FieldErrors): unknown {
  if (!Array.isArray(raw)) return raw;
  return raw.map((office) => {
    if (typeof office !== "object" || office === null || Array.isArray(office)) {
      errors.set("offices", "Check the offices and candidates.");
      return office;
    }
    const record = office as Record<string, unknown>;
    checkUnknown(record, ["title", "eligibilityLevel", "candidates"], errors);
    const candidates = Array.isArray(record.candidates)
      ? record.candidates.map((candidate) => {
          if (
            typeof candidate !== "object" ||
            candidate === null ||
            Array.isArray(candidate)
          ) {
            errors.set("offices", "Check the offices and candidates.");
            return candidate;
          }
          const candidateRecord = candidate as Record<string, unknown>;
          checkUnknown(candidateRecord, ["name", "manifesto"], errors);
          return { name: candidateRecord.name, manifesto: candidateRecord.manifesto };
        })
      : record.candidates;
    return {
      title: record.title,
      eligibilityLevel: record.eligibilityLevel,
      candidates,
    };
  });
}

export async function handleElectionCreate(
  request: Request,
  deps: DuesVotingHttpDeps = {},
): Promise<Response> {
  const pre = await mutationPreflight(request, deps, "election-create");
  if (!pre.ok) return pre.response;
  const errors: FieldErrors = new Map();
  checkUnknown(
    pre.value.body,
    ["title", "description", "rules", "status", "opensAt", "closesAt", "offices"],
    errors,
  );
  const offices = sanitizeOffices(pre.value.body.offices, errors);
  if (errors.size > 0) return validationError(errors);
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(
    () =>
      service.createElection(pre.value.principal, {
        ...pre.value.body,
        offices,
      } as unknown as ElectionInput),
    201,
    (value) => ({ election: value as unknown }),
  );
}

export async function handleElectionUpdate(
  request: Request,
  deps: DuesVotingHttpDeps = {},
): Promise<Response> {
  const pre = await mutationPreflight(request, deps, "election-update");
  if (!pre.ok) return pre.response;
  const errors: FieldErrors = new Map();
  checkUnknown(
    pre.value.body,
    ["electionId", "title", "description", "rules", "opensAt", "closesAt"],
    errors,
  );
  const electionId = requiredId(pre.value.body, "electionId", errors);
  if (errors.size > 0) return validationError(errors);
  const { electionId: _ignored, ...patch } = pre.value.body;
  void _ignored;
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(
    () => service.updateElection(pre.value.principal, electionId, patch as never),
    200,
    (value) => ({ election: value as unknown }),
  );
}

function electionAction(
  endpoint: string,
  action: (
    service: DuesVotingService,
    principal: Principal,
    electionId: string,
    body: Record<string, unknown>,
  ) => Promise<ModuleResult<unknown>>,
  allowedFields: readonly string[],
  validate?: (body: Record<string, unknown>, errors: FieldErrors) => void,
) {
  return async (
    request: Request,
    deps: DuesVotingHttpDeps = {},
  ): Promise<Response> => {
    const pre = await mutationPreflight(request, deps, endpoint);
    if (!pre.ok) return pre.response;
    const errors: FieldErrors = new Map();
    checkUnknown(pre.value.body, allowedFields, errors);
    const electionId = requiredId(pre.value.body, "electionId", errors);
    validate?.(pre.value.body, errors);
    if (errors.size > 0) return validationError(errors);
    const service = resolveService(deps);
    if (!service) return unavailable();
    return runService(
      () => action(service, pre.value.principal, electionId, pre.value.body),
      200,
      (value) => ({ election: value as unknown }),
    );
  };
}

export const handleElectionPublish = electionAction(
  "election-publish",
  (service, principal, electionId) => service.publishElection(principal, electionId),
  ["electionId"],
);

export const handleElectionVoid = electionAction(
  "election-void",
  (service, principal, electionId, body) =>
    service.voidElection(principal, electionId, body.reason as string),
  ["electionId", "reason"],
  (body, errors) => {
    if (typeof body.reason !== "string" || body.reason.trim() === "") {
      errors.set("reason", "Give a reason for voiding this election.");
    }
  },
);

export const handleElectionPublishResults = electionAction(
  "election-publish-results",
  (service, principal, electionId) => service.publishResults(principal, electionId),
  ["electionId"],
);

export async function handleElectionOfficeAdd(
  request: Request,
  deps: DuesVotingHttpDeps = {},
): Promise<Response> {
  const pre = await mutationPreflight(request, deps, "election-office-add");
  if (!pre.ok) return pre.response;
  const errors: FieldErrors = new Map();
  checkUnknown(pre.value.body, ["electionId", "office"], errors);
  const electionId = requiredId(pre.value.body, "electionId", errors);
  const offices = sanitizeOffices([pre.value.body.office], errors);
  if (errors.size > 0) return validationError(errors);
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(
    () =>
      service.addOffice(
        pre.value.principal,
        electionId,
        (offices as unknown[])[0] as never,
      ),
    200,
    (value) => ({ election: value as unknown }),
  );
}

export async function handleElectionCandidateAdd(
  request: Request,
  deps: DuesVotingHttpDeps = {},
): Promise<Response> {
  const pre = await mutationPreflight(request, deps, "election-candidate-add");
  if (!pre.ok) return pre.response;
  const errors: FieldErrors = new Map();
  checkUnknown(pre.value.body, ["electionId", "officeId", "name", "manifesto"], errors);
  const electionId = requiredId(pre.value.body, "electionId", errors);
  const officeId = requiredId(pre.value.body, "officeId", errors);
  if (errors.size > 0) return validationError(errors);
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(
    () =>
      service.addCandidate(pre.value.principal, electionId, officeId, {
        name: pre.value.body.name as string,
        manifesto: pre.value.body.manifesto as string | undefined,
      }),
    200,
    (value) => ({ election: value as unknown }),
  );
}

export async function handleElectionCandidateWithdraw(
  request: Request,
  deps: DuesVotingHttpDeps = {},
): Promise<Response> {
  const pre = await mutationPreflight(request, deps, "election-candidate-withdraw");
  if (!pre.ok) return pre.response;
  const errors: FieldErrors = new Map();
  checkUnknown(pre.value.body, ["electionId", "candidateId"], errors);
  const electionId = requiredId(pre.value.body, "electionId", errors);
  const candidateId = requiredId(pre.value.body, "candidateId", errors);
  if (errors.size > 0) return validationError(errors);
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(
    () => service.withdrawCandidate(pre.value.principal, electionId, candidateId),
    200,
    (value) => ({ election: value as unknown }),
  );
}

export async function handleBallotCast(
  request: Request,
  deps: DuesVotingHttpDeps = {},
): Promise<Response> {
  const pre = await mutationPreflight(request, deps, "ballot-cast", "cast");
  if (!pre.ok) return pre.response;
  const errors: FieldErrors = new Map();
  checkUnknown(pre.value.body, ["electionId", "choices", "idempotencyKey"], errors);
  const electionId = requiredId(pre.value.body, "electionId", errors);
  const rawChoices = pre.value.body.choices;
  const choices: { officeId: unknown; candidateId: unknown }[] = [];
  if (Array.isArray(rawChoices)) {
    for (const choice of rawChoices) {
      if (typeof choice !== "object" || choice === null || Array.isArray(choice)) {
        errors.set("choices", "One of those choices is not valid.");
        break;
      }
      const record = choice as Record<string, unknown>;
      checkUnknown(record, ["officeId", "candidateId"], errors);
      choices.push({ officeId: record.officeId, candidateId: record.candidateId });
    }
  }
  if (errors.size > 0) return validationError(errors);
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runService(
    () =>
      service.castBallot(pre.value.principal, {
        electionId,
        choices: choices as never,
        idempotencyKey: pre.value.body.idempotencyKey as string,
      }),
    201,
    (value) => ({ ballot: value as unknown }),
  );
}

export async function handleElectionResultsExport(
  request: Request,
  deps: DuesVotingHttpDeps = {},
): Promise<Response> {
  const pre = await readPreflight(request, deps, "election-results-export", "export");
  if (!pre.ok) return pre.response;
  const electionId = queryParams(request).get("id") ?? "";
  if (!electionId) {
    return validationError(new Map([["id", "Which election?"]]));
  }
  const service = resolveService(deps);
  if (!service) return unavailable();
  return runCsv(() => service.exportResultsCsv(pre.principal, electionId));
}
