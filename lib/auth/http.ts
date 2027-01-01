/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * HTTP layer for the Phase 2 auth API (spec/auth.md sections 2-5).
 *
 * Framework-agnostic handlers over the Fetch `Request`/`Response` types:
 * the `app/api/auth/<route>/route.ts` files are thin delegations, and unit
 * tests drive these handlers directly with `new Request(...)` — no Next
 * server needed. Transport concerns live here and only here: strict JSON
 * parsing, field validation, same-origin + CSRF checks, rate limiting,
 * cookie setting/clearing, and status mapping. Account logic stays in
 * the auth service (./service.ts), reached only through the fail-closed
 * factory (./factory.ts).
 *
 * Fail-closed contract:
 * - When `getAuthService()` returns null (no wired DB store/mailer or
 *   incomplete config — always the case until wiring lands), every
 *   endpoint answers an honest 503 with one generic message. No success
 *   is ever faked, and no missing-secret names or values are returned.
 * - Tokens never appear in a JSON body. Session and refresh tokens travel
 *   only in HttpOnly, SameSite=Lax cookies (`Secure` in production);
 *   the CSRF cookie is the one deliberate exception (JS-readable by
 *   design, see lib/security/csrf.ts).
 *
 * CSRF (spec/auth.md section 5): all state-changing endpoints require a
 * same-origin Origin/Referer (the same primitive proxy.ts applies at the
 * edge). Cookie-authenticated endpoints (refresh, logout, logout-all)
 * additionally require the double-submit token: login/verify/refresh set
 * `myases-csrf`, and callers must echo it in the `x-myases-csrf` header.
 * Pre-auth endpoints (login, signup, verify, resend) cannot require it —
 * no cookie exists yet — and are protected by the same-origin check plus
 * rate limits.
 *
 * Logout is never trapped by a backend outage: logout/logout-all clear
 * the local cookies on every response after the CSRF check passes
 * (including 503/500), while still reporting failure honestly. `me`
 * never clears cookies on 401, so an expired session can still refresh.
 */

import {
  CSRF_COOKIE,
  CSRF_HEADER,
  createCsrfToken,
  isSameOriginRequest,
  verifyCsrfToken,
} from "../security/csrf.ts";
import { base64UrlEncode } from "../security/crypto-utils.ts";
import { readAuthEnv } from "../security/env.ts";
import {
  FixedWindowRateLimiter,
  type RateLimiter,
} from "../security/rate-limit.ts";
import {
  REFRESH_COOKIE,
  REFRESH_TTL_SECONDS,
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  isSessionSecretConfigured,
  verifySessionToken,
} from "../security/session.ts";
import { getAuthService } from "./factory.ts";
import { validatePassword } from "./password.ts";
import { GENERIC_REFRESH_MESSAGE } from "./service.ts";
import type { AuthContext, AuthService, IssuedSession } from "./types.ts";

/* ------------------------------------------------------------------ */
/* Dependencies (injectable for tests; defaults are the real wiring)   */
/* ------------------------------------------------------------------ */

export interface AuthHttpDeps {
  /** Defaults to the fail-closed factory: `getAuthService()` with no wired deps. */
  getService?: () => AuthService | null;
  /** Shared limiter for tests; defaults to per-endpoint in-memory limiters. */
  rateLimiter?: RateLimiter;
  /** Defaults to `NODE_ENV === "production"`. Drives the `Secure` cookie flag. */
  isProduction?: boolean;
  /** Defaults to `APP_ORIGIN` from the environment; null trusts Host. */
  allowedOrigin?: string | null;
  /** Session secret for verifying tokens (`me`, `logout-all`). Defaults to env. */
  sessionSecret?: string | null;
  /** Clock override for session-token verification in tests. */
  nowSeconds?: () => number;
}

function resolveIsProduction(deps: AuthHttpDeps): boolean {
  return deps.isProduction ?? (process.env.NODE_ENV === "production");
}

function resolveAllowedOrigin(deps: AuthHttpDeps): string | null {
  if (deps.allowedOrigin !== undefined) return deps.allowedOrigin;
  return readAuthEnv().APP_ORIGIN ?? null;
}

function resolveSessionSecret(deps: AuthHttpDeps): string | null {
  if (deps.sessionSecret !== undefined) return deps.sessionSecret;
  return readAuthEnv().AUTH_SESSION_SECRET ?? null;
}

function resolveService(deps: AuthHttpDeps): AuthService | null {
  try {
    return (deps.getService ?? getAuthService)();
  } catch {
    // A factory that throws on bad config is still "unavailable", not a 500.
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Generic responses                                                   */
/* ------------------------------------------------------------------ */

const UNAVAILABLE_BODY = {
  error: "service_unavailable",
  message: "Accounts are not open yet.",
} as const;
const FORBIDDEN_BODY = {
  error: "forbidden",
  message: "Request could not be verified.",
} as const;
const RATE_LIMITED_BODY = {
  error: "rate_limited",
  message: "Too many attempts. Wait a little, then try again.",
} as const;
const EXPIRED_BODY = {
  error: "invalid_refresh_token",
  message: GENERIC_REFRESH_MESSAGE,
} as const;
const UNAUTHENTICATED_BODY = {
  error: "unauthenticated",
  message: GENERIC_REFRESH_MESSAGE,
} as const;
const INTERNAL_ERROR_BODY = {
  error: "internal_error",
  message: "Something went wrong. Try again.",
} as const;

function jsonResponse(
  status: number,
  body: Record<string, unknown>,
  setCookies: string[] = [],
  extraHeaders: Record<string, string> = {},
): Response {
  const headers: [string, string][] = [
    ["content-type", "application/json"],
    ...Object.entries(extraHeaders),
    ...setCookies.map((c): [string, string] => ["set-cookie", c]),
  ];
  return new Response(JSON.stringify(body), { status, headers });
}

function unavailableResponse(setCookies: string[] = []): Response {
  return jsonResponse(503, { ...UNAVAILABLE_BODY }, setCookies);
}

function forbiddenResponse(): Response {
  return jsonResponse(403, { ...FORBIDDEN_BODY });
}

/* ------------------------------------------------------------------ */
/* Cookies                                                             */
/* ------------------------------------------------------------------ */

interface CookieSpec {
  name: string;
  value: string;
  maxAge: number;
  httpOnly: boolean;
}

function serializeCookie(spec: CookieSpec, isProduction: boolean): string {
  const parts = [
    `${spec.name}=${spec.value}`,
    "Path=/",
    `Max-Age=${spec.maxAge}`,
    "SameSite=Lax",
  ];
  if (spec.httpOnly) parts.push("HttpOnly");
  if (isProduction) parts.push("Secure");
  return parts.join("; ");
}

function sessionCookies(issued: IssuedSession, isProduction: boolean): string[] {
  const sessionMaxAge =
    Number.isInteger(issued.sessionExpiresInSeconds) &&
    issued.sessionExpiresInSeconds > 0
      ? issued.sessionExpiresInSeconds
      : SESSION_TTL_SECONDS;
  const specs: CookieSpec[] = [
    {
      name: SESSION_COOKIE,
      value: issued.sessionToken,
      maxAge: sessionMaxAge,
      httpOnly: true,
    },
    {
      name: REFRESH_COOKIE,
      value: issued.refreshToken,
      // REFRESH_TTL_SECONDS mirrors the service's 30-day refresh lifetime.
      maxAge: REFRESH_TTL_SECONDS,
      httpOnly: true,
    },
    {
      name: CSRF_COOKIE,
      value: createCsrfToken(),
      maxAge: REFRESH_TTL_SECONDS,
      httpOnly: false,
    },
  ];
  return specs.map((s) => serializeCookie(s, isProduction));
}

function clearCookies(isProduction: boolean): string[] {
  const specs: CookieSpec[] = [
    { name: SESSION_COOKIE, value: "", maxAge: 0, httpOnly: true },
    { name: REFRESH_COOKIE, value: "", maxAge: 0, httpOnly: true },
    { name: CSRF_COOKIE, value: "", maxAge: 0, httpOnly: false },
  ];
  return specs.map((s) => serializeCookie(s, isProduction));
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

/* ------------------------------------------------------------------ */
/* Request context, origin, and body parsing                           */
/* ------------------------------------------------------------------ */

/**
 * Client IP exactly as proxy.ts derives it: `cf-connecting-ip`, else the
 * first `x-forwarded-for` hop. No additional proxy trust is invented here.
 */
function clientIp(request: Request): string {
  return (
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown"
  );
}

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

function authContext(request: Request): AuthContext {
  const headerRequestId = request.headers.get("x-request-id");
  return {
    ip: clientIp(request).slice(0, 128),
    userAgent: request.headers.get("user-agent")?.slice(0, 512) ?? null,
    requestId:
      headerRequestId && REQUEST_ID_PATTERN.test(headerRequestId)
        ? headerRequestId
        : crypto.randomUUID(),
  };
}

const MAX_BODY_BYTES = 8192;

type BodyParseResult =
  | { ok: true; body: Record<string, unknown> }
  | { ok: false; response: Response };

async function parseJsonBody(
  request: Request,
  allowEmpty: boolean,
): Promise<BodyParseResult> {
  const contentLength = Number(request.headers.get("content-length"));
  if (
    Number.isFinite(contentLength) &&
    contentLength > MAX_BODY_BYTES
  ) {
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

  if (allowEmpty && text.trim() === "") {
    return { ok: true, body: {} };
  }

  const contentType = request.headers
    .get("content-type")
    ?.split(";")[0]
    ?.trim()
    .toLowerCase();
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

interface PreflightOk {
  body: Record<string, unknown>;
  cookies: Map<string, string>;
  ctx: AuthContext;
}

type PreflightResult =
  | { ok: true; value: PreflightOk }
  | { ok: false; response: Response };

async function preflight(
  request: Request,
  deps: AuthHttpDeps,
  options: { requireBody: boolean; requireCsrf: boolean },
): Promise<PreflightResult> {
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
    allowedOrigin: resolveAllowedOrigin(deps),
  });
  if (!sameOrigin) return { ok: false, response: forbiddenResponse() };

  const cookies = parseCookies(request);
  if (options.requireCsrf) {
    const ok = verifyCsrfToken(
      cookies.get(CSRF_COOKIE),
      request.headers.get(CSRF_HEADER),
    );
    if (!ok) return { ok: false, response: forbiddenResponse() };
  }

  const parsed = await parseJsonBody(request, !options.requireBody);
  if (!parsed.ok) return { ok: false, response: parsed.response };

  return {
    ok: true,
    value: { body: parsed.body, cookies, ctx: authContext(request) },
  };
}

/* ------------------------------------------------------------------ */
/* Field validation (before any service call)                          */
/* ------------------------------------------------------------------ */

type FieldErrors = Map<string, string>;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LEVELS = new Set(["100L", "200L", "300L", "400L", "500L"]);

function hasUnknownFields(
  body: Record<string, unknown>,
  allowed: readonly string[],
): boolean {
  const allowedSet = new Set(allowed);
  return Object.keys(body).some((key) => !allowedSet.has(key));
}

function validationResponse(errors: FieldErrors): Response {
  const fields = Object.fromEntries(errors);
  const first = errors.values().next().value as string;
  return jsonResponse(400, {
    error: "invalid_input",
    message: first,
    fields,
  });
}

function checkUnknown(
  body: Record<string, unknown>,
  allowed: readonly string[],
  errors: FieldErrors,
): void {
  if (hasUnknownFields(body, allowed)) {
    errors.set("_body", "Unexpected field in request.");
  }
}

/** Returns the trimmed email, or records a field error and returns null. */
function readEmail(body: Record<string, unknown>, errors: FieldErrors): string | null {
  const value = body.email;
  if (typeof value !== "string" || value.trim().length === 0) {
    errors.set("email", "Enter your email address.");
    return null;
  }
  const email = value.trim();
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    errors.set("email", "Enter a valid email address, like name@example.com.");
    return null;
  }
  return email;
}

function readRequiredString(
  body: Record<string, unknown>,
  field: string,
  message: string,
  errors: FieldErrors,
): string | null {
  const value = body[field];
  if (typeof value !== "string" || value.trim().length === 0) {
    errors.set(field, message);
    return null;
  }
  return value;
}

/* ------------------------------------------------------------------ */
/* Rate limiting                                                       */
/* ------------------------------------------------------------------ */

interface EndpointRateLimit {
  windowMs: number;
  /** Per-IP ceiling: blunts endpoint-wide floods (shared NATs get headroom). */
  ipLimit: number;
  /** Per-IP+email ceiling when an email is in play; omit for cookie-only routes. */
  ipEmailLimit?: number;
}

const RATE_LIMITS: Record<string, EndpointRateLimit> = {
  login: { windowMs: 15 * 60_000, ipLimit: 30, ipEmailLimit: 5 },
  signup: { windowMs: 60 * 60_000, ipLimit: 20, ipEmailLimit: 5 },
  verify: { windowMs: 15 * 60_000, ipLimit: 30, ipEmailLimit: 10 },
  resend: { windowMs: 60 * 60_000, ipLimit: 20, ipEmailLimit: 3 },
  refresh: { windowMs: 15 * 60_000, ipLimit: 60 },
  logout: { windowMs: 15 * 60_000, ipLimit: 60 },
  "logout-all": { windowMs: 15 * 60_000, ipLimit: 30 },
  me: { windowMs: 60_000, ipLimit: 120 },
};

const defaultLimiters = new Map<string, FixedWindowRateLimiter>();

function defaultLimiter(endpoint: string, kind: string): FixedWindowRateLimiter {
  const key = `${endpoint}:${kind}`;
  let limiter = defaultLimiters.get(key);
  if (!limiter) {
    const config = RATE_LIMITS[endpoint];
    const limit = kind === "ip-email" ? config.ipEmailLimit ?? config.ipLimit : config.ipLimit;
    limiter = new FixedWindowRateLimiter({ limit, windowMs: config.windowMs });
    defaultLimiters.set(key, limiter);
  }
  return limiter;
}

/** SHA-256 (base64url, truncated) so raw IPs/emails never become limiter keys. */
async function hashKeyPart(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return base64UrlEncode(new Uint8Array(digest)).slice(0, 32);
}

/**
 * Returns a 429 response when limited, else null. `extraCookies` lets
 * logout endpoints clear cookies even when rate-limited (the caller has
 * already passed origin + CSRF, so clearing is safe).
 */
async function enforceRateLimit(
  request: Request,
  deps: AuthHttpDeps,
  endpoint: keyof typeof RATE_LIMITS,
  email: string | null,
  extraCookies: string[] = [],
): Promise<Response | null> {
  const config = RATE_LIMITS[endpoint];
  const ipHash = await hashKeyPart(clientIp(request));
  const checks: { limiter: RateLimiter; key: string }[] = [
    {
      limiter: deps.rateLimiter ?? defaultLimiter(endpoint, "ip"),
      key: `${endpoint}:ip:${ipHash}`,
    },
  ];
  if (email !== null && config.ipEmailLimit !== undefined) {
    checks.push({
      limiter: deps.rateLimiter ?? defaultLimiter(endpoint, "ip-email"),
      key: `${endpoint}:ip-email:${ipHash}:${await hashKeyPart(email.toLowerCase())}`,
    });
  }
  for (const { limiter, key } of checks) {
    const result = limiter.check(key);
    if (!result.allowed) {
      return jsonResponse(429, { ...RATE_LIMITED_BODY }, extraCookies, {
        "Retry-After": String(Math.ceil(result.retryAfterMs / 1000)),
      });
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Handlers                                                            */
/* ------------------------------------------------------------------ */

export async function handleLogin(
  request: Request,
  deps: AuthHttpDeps = {},
): Promise<Response> {
  const pre = await preflight(request, deps, {
    requireBody: true,
    requireCsrf: false,
  });
  if (!pre.ok) return pre.response;
  const { body, ctx } = pre.value;

  const errors: FieldErrors = new Map();
  checkUnknown(body, ["email", "password"], errors);
  const email = readEmail(body, errors);
  const password = readRequiredString(body, "password", "Enter your password.", errors);
  if (password !== null && password.length > 1024) {
    errors.set("password", "Enter your password.");
  }
  if (errors.size > 0) return validationResponse(errors);

  const limited = await enforceRateLimit(request, deps, "login", email);
  if (limited) return limited;

  const service = resolveService(deps);
  if (!service) return unavailableResponse();

  let result;
  try {
    result = await service.login({ email: email as string, password: password as string }, ctx);
  } catch {
    return jsonResponse(500, { ...INTERNAL_ERROR_BODY });
  }
  if (!result.ok) {
    return jsonResponse(401, { error: result.error, message: result.message });
  }
  return jsonResponse(
    200,
    { message: "Logged in.", redirectTo: "/portal", user: result.user },
    sessionCookies(result, resolveIsProduction(deps)),
  );
}

export async function handleSignup(
  request: Request,
  deps: AuthHttpDeps = {},
): Promise<Response> {
  const pre = await preflight(request, deps, {
    requireBody: true,
    requireCsrf: false,
  });
  if (!pre.ok) return pre.response;
  const { body, ctx } = pre.value;

  const errors: FieldErrors = new Map();
  checkUnknown(body, ["level", "regNumber", "fullName", "email", "phone", "password"], errors);

  // `level` stays accepted for API compatibility with older clients
  // but is optional and ignored downstream: the reg number selects
  // the class-list record and its level wins (see service.ts). A
  // non-string level is still a malformed request; an unrecognised
  // level string is simply dropped rather than rejected, because it
  // carries no authority either way.
  let level: string | undefined;
  if (body.level !== undefined && body.level !== null) {
    if (typeof body.level !== "string") {
      errors.set("level", "Select your level.");
    } else {
      const candidate = body.level.trim().toUpperCase();
      level = LEVELS.has(candidate) ? candidate : undefined;
    }
  }

  const rawReg = readRequiredString(
    body,
    "regNumber",
    "Enter your registration number.",
    errors,
  );
  const regNumber = rawReg?.trim() ?? null;
  if (regNumber !== null) {
    const normalized = regNumber.replace(/[\s-]/g, "");
    if (normalized.length < 4 || normalized.length > 32) {
      errors.set("regNumber", "Enter your registration number.");
    }
  }

  const rawName = readRequiredString(body, "fullName", "Enter your full name.", errors);
  const fullName = rawName?.trim() ?? null;
  if (fullName !== null && (fullName.length < 2 || fullName.length > 120)) {
    errors.set("fullName", "Enter your full name.");
  }

  const email = readEmail(body, errors);

  let phone: string | null = null;
  const rawPhone = body.phone;
  if (rawPhone !== undefined && rawPhone !== null) {
    if (typeof rawPhone !== "string" || rawPhone.trim().length > 32) {
      errors.set("phone", "Enter a valid phone number.");
    } else if (rawPhone.trim().length > 0) {
      phone = rawPhone.trim();
    }
  }

  const password = readRequiredString(body, "password", "Enter your password.", errors);
  if (password !== null) {
    const policy = validatePassword(password);
    if (!policy.ok) errors.set("password", policy.message);
  }

  if (errors.size > 0) return validationResponse(errors);

  const limited = await enforceRateLimit(request, deps, "signup", email);
  if (limited) return limited;

  const service = resolveService(deps);
  if (!service) return unavailableResponse();

  let result;
  try {
    result = await service.signup(
      {
        ...(level !== undefined ? { level } : {}),
        regNumber: regNumber as string,
        fullName: fullName as string,
        email: email as string,
        phone,
        password: password as string,
      },
      ctx,
    );
  } catch {
    return jsonResponse(500, { ...INTERNAL_ERROR_BODY });
  }
  if (!result.ok) {
    return jsonResponse(400, { error: result.error, message: result.message });
  }
  return jsonResponse(200, { message: result.message });
}

export async function handleVerify(
  request: Request,
  deps: AuthHttpDeps = {},
): Promise<Response> {
  const pre = await preflight(request, deps, {
    requireBody: true,
    requireCsrf: false,
  });
  if (!pre.ok) return pre.response;
  const { body, ctx } = pre.value;

  const errors: FieldErrors = new Map();
  checkUnknown(body, ["email", "code"], errors);
  const email = readEmail(body, errors);
  const rawCode = readRequiredString(
    body,
    "code",
    "Enter the 6-digit code from your email.",
    errors,
  );
  const code = rawCode?.trim() ?? null;
  if (code !== null && !/^\d{6}$/.test(code)) {
    errors.set("code", "Enter the 6-digit code from your email.");
  }
  if (errors.size > 0) return validationResponse(errors);

  const limited = await enforceRateLimit(request, deps, "verify", email);
  if (limited) return limited;

  const service = resolveService(deps);
  if (!service) return unavailableResponse();

  let result;
  try {
    result = await service.verifyEmail({ email: email as string, code: code as string }, ctx);
  } catch {
    return jsonResponse(500, { ...INTERNAL_ERROR_BODY });
  }
  if (!result.ok) {
    return jsonResponse(401, { error: result.error, message: result.message });
  }
  return jsonResponse(
    200,
    { message: "Your email has been verified.", user: result.user },
    sessionCookies(result, resolveIsProduction(deps)),
  );
}

export async function handleResend(
  request: Request,
  deps: AuthHttpDeps = {},
): Promise<Response> {
  const pre = await preflight(request, deps, {
    requireBody: true,
    requireCsrf: false,
  });
  if (!pre.ok) return pre.response;
  const { body, ctx } = pre.value;

  const errors: FieldErrors = new Map();
  checkUnknown(body, ["email"], errors);
  const email = readEmail(body, errors);
  if (errors.size > 0) return validationResponse(errors);

  const limited = await enforceRateLimit(request, deps, "resend", email);
  if (limited) return limited;

  const service = resolveService(deps);
  if (!service) return unavailableResponse();

  let result;
  try {
    result = await service.resendCode({ email: email as string }, ctx);
  } catch {
    return jsonResponse(500, { ...INTERNAL_ERROR_BODY });
  }
  return jsonResponse(200, { message: result.message });
}

export async function handleRefresh(
  request: Request,
  deps: AuthHttpDeps = {},
): Promise<Response> {
  const isProduction = resolveIsProduction(deps);
  const pre = await preflight(request, deps, {
    requireBody: false,
    requireCsrf: true,
  });
  if (!pre.ok) return pre.response;
  const { body, cookies, ctx } = pre.value;

  const errors: FieldErrors = new Map();
  checkUnknown(body, [], errors);
  if (errors.size > 0) return validationResponse(errors);

  const limited = await enforceRateLimit(request, deps, "refresh", null);
  if (limited) return limited;

  const refreshToken = cookies.get(REFRESH_COOKIE);
  if (!refreshToken) {
    return jsonResponse(401, { ...EXPIRED_BODY }, clearCookies(isProduction));
  }

  const service = resolveService(deps);
  if (!service) return unavailableResponse();

  let result;
  try {
    result = await service.refresh({ refreshToken }, ctx);
  } catch {
    return jsonResponse(500, { ...INTERNAL_ERROR_BODY });
  }
  if (!result.ok) {
    return jsonResponse(401, { error: result.error, message: result.message }, clearCookies(isProduction));
  }
  return jsonResponse(
    200,
    { message: "Session refreshed.", user: result.user },
    sessionCookies(result, isProduction),
  );
}

export async function handleLogout(
  request: Request,
  deps: AuthHttpDeps = {},
): Promise<Response> {
  const isProduction = resolveIsProduction(deps);
  const pre = await preflight(request, deps, {
    requireBody: false,
    requireCsrf: true,
  });
  if (!pre.ok) return pre.response;
  const { body, cookies, ctx } = pre.value;

  const errors: FieldErrors = new Map();
  checkUnknown(body, [], errors);
  if (errors.size > 0) return validationResponse(errors);

  const limited = await enforceRateLimit(
    request,
    deps,
    "logout",
    null,
    clearCookies(isProduction),
  );
  if (limited) return limited;

  const service = resolveService(deps);
  if (!service) return unavailableResponse(clearCookies(isProduction));

  try {
    // Idempotent: a missing/unknown refresh token is a successful logout,
    // with the cookies cleared either way.
    await service.logout({ refreshToken: cookies.get(REFRESH_COOKIE) ?? "" }, ctx);
  } catch {
    return jsonResponse(500, { ...INTERNAL_ERROR_BODY }, clearCookies(isProduction));
  }
  return jsonResponse(200, { message: "Logged out." }, clearCookies(isProduction));
}

export async function handleLogoutAll(
  request: Request,
  deps: AuthHttpDeps = {},
): Promise<Response> {
  const isProduction = resolveIsProduction(deps);
  const pre = await preflight(request, deps, {
    requireBody: false,
    requireCsrf: true,
  });
  if (!pre.ok) return pre.response;
  const { body, cookies, ctx } = pre.value;

  const errors: FieldErrors = new Map();
  checkUnknown(body, [], errors);
  if (errors.size > 0) return validationResponse(errors);

  const limited = await enforceRateLimit(
    request,
    deps,
    "logout-all",
    null,
    clearCookies(isProduction),
  );
  if (limited) return limited;

  // Identity comes from the verified session only — never from the body,
  // so one user cannot revoke another user's sessions by naming them.
  const secret = resolveSessionSecret(deps);
  if (!isSessionSecretConfigured(secret)) {
    return unavailableResponse(clearCookies(isProduction));
  }
  const principal = await verifySessionToken(
    cookies.get(SESSION_COOKIE),
    secret,
    deps.nowSeconds?.(),
  );
  if (!principal) {
    return jsonResponse(401, { ...UNAUTHENTICATED_BODY });
  }

  const service = resolveService(deps);
  if (!service) return unavailableResponse(clearCookies(isProduction));

  try {
    await service.logoutAll({ userId: principal.id }, ctx);
  } catch {
    return jsonResponse(500, { ...INTERNAL_ERROR_BODY }, clearCookies(isProduction));
  }
  return jsonResponse(
    200,
    { message: "Logged out everywhere." },
    clearCookies(isProduction),
  );
}

export async function handleMe(
  request: Request,
  deps: AuthHttpDeps = {},
): Promise<Response> {
  if (request.method !== "GET") {
    return jsonResponse(405, {
      error: "method_not_allowed",
      message: "Method not allowed.",
    });
  }

  const limited = await enforceRateLimit(request, deps, "me", null);
  if (limited) return limited;

  const secret = resolveSessionSecret(deps);
  if (!isSessionSecretConfigured(secret)) return unavailableResponse();

  const cookies = parseCookies(request);
  const principal = await verifySessionToken(
    cookies.get(SESSION_COOKIE),
    secret,
    deps.nowSeconds?.(),
  );
  if (!principal) {
    return jsonResponse(401, { ...UNAUTHENTICATED_BODY });
  }

  const user: Record<string, unknown> = {
    id: principal.id,
    role: principal.role,
    status: principal.status,
    ...(principal.name ? { displayName: principal.name } : {}),
    ...(principal.level ? { level: principal.level } : {}),
  };
  return jsonResponse(200, { user });
}
