/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Unit tests for the Phase 2 auth HTTP layer (lib/auth/http.ts).
 * Handlers are driven directly with Fetch Requests and a stub
 * AuthService: no Next server, no database, no network.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  handleLogin,
  handleLogout,
  handleLogoutAll,
  handleMe,
  handleRefresh,
  handleResend,
  handleSignup,
  handleVerify,
  type AuthHttpDeps,
} from "../lib/auth/http.ts";
import type {
  AuthContext,
  AuthService,
  IssuedSession,
  LoginResult,
  RefreshInput,
  SignupResult,
  VerifyEmailResult,
} from "../lib/auth/types.ts";
import { CSRF_COOKIE, CSRF_HEADER } from "../lib/security/csrf.ts";
import { FixedWindowRateLimiter } from "../lib/security/rate-limit.ts";
import {
  REFRESH_COOKIE,
  SESSION_COOKIE,
  createSessionToken,
} from "../lib/security/session.ts";

const SECRET = "test-secret-that-is-at-least-32-characters-long";
const NOW = 1_800_000_000;
const CSRF_TOKEN = "c".repeat(43);

interface RecordedCall {
  method: string;
  input: unknown;
  ctx?: AuthContext;
}

class StubService implements AuthService {
  calls: RecordedCall[] = [];
  throwOn: string | null = null;
  signupResult: SignupResult = {
    ok: true,
    outcome: "accepted",
    message: "If these details are on the class list, a verification code is on its way to the email provided.",
  };
  loginResult: LoginResult = { ok: true, ...this.issued("stub") };
  verifyResult: VerifyEmailResult = { ok: true, ...this.issued("verify") };
  refreshCounter = 0;

  issued(tag: string): IssuedSession {
    return {
      user: {
        id: "user-1",
        email: "ada@example.com",
        displayName: "ADA STUDENT",
        level: "200L",
        role: "student",
      },
      sessionToken: `${tag}-session-token`,
      refreshToken: `${tag}-refresh-token`,
      sessionExpiresInSeconds: 900,
      refreshExpiresAt: new Date(NOW * 1000 + 30 * 24 * 60 * 60 * 1000),
    };
  }

  private record(method: string, input: unknown, ctx?: AuthContext) {
    this.calls.push({ method, input, ctx });
    if (this.throwOn === method) {
      throw new Error("postgres://user:hunter2@db.internal exploded");
    }
  }

  async signup(input: Parameters<AuthService["signup"]>[0], ctx?: AuthContext) {
    this.record("signup", input, ctx);
    return this.signupResult;
  }
  async verifyEmail(input: Parameters<AuthService["verifyEmail"]>[0], ctx?: AuthContext) {
    this.record("verifyEmail", input, ctx);
    return this.verifyResult;
  }
  async resendCode(input: Parameters<AuthService["resendCode"]>[0], ctx?: AuthContext) {
    this.record("resendCode", input, ctx);
    return {
      ok: true as const,
      outcome: "accepted" as const,
      message: "If an unverified account exists for that email, a new verification code is on its way.",
    };
  }
  async login(input: Parameters<AuthService["login"]>[0], ctx?: AuthContext) {
    this.record("login", input, ctx);
    return this.loginResult;
  }
  async refresh(input: RefreshInput, ctx?: AuthContext) {
    this.record("refresh", input, ctx);
    return { ok: true as const, ...this.issued(`rotated-${++this.refreshCounter}`) };
  }
  async logout(input: Parameters<AuthService["logout"]>[0], ctx?: AuthContext) {
    this.record("logout", input, ctx);
    return { ok: true as const };
  }
  async logoutAll(input: Parameters<AuthService["logoutAll"]>[0], ctx?: AuthContext) {
    this.record("logoutAll", input, ctx);
    return { ok: true as const };
  }
}

function depsFor(
  service: AuthService | null,
  extra: Partial<AuthHttpDeps> = {},
): AuthHttpDeps {
  return {
    getService: () => service,
    isProduction: false,
    allowedOrigin: null,
    sessionSecret: SECRET,
    nowSeconds: () => NOW + 60,
    rateLimiter: new FixedWindowRateLimiter({ limit: 1000, windowMs: 60_000 }),
    ...extra,
  };
}

interface ReqOptions {
  method?: string;
  body?: unknown;
  rawBody?: string;
  headers?: Record<string, string>;
  cookies?: Record<string, string>;
  origin?: string | null;
  contentType?: string | null;
}

function makeReq(path: string, opts: ReqOptions = {}): Request {
  const headers = new Headers();
  const origin = opts.origin === undefined ? "https://soe.example" : opts.origin;
  if (origin !== null) headers.set("origin", origin);
  headers.set("host", "soe.example");
  const rawBody = opts.rawBody ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined);
  if (rawBody !== undefined) {
    const contentType = opts.contentType === undefined ? "application/json" : opts.contentType;
    if (contentType !== null) headers.set("content-type", contentType);
  }
  if (opts.cookies) {
    headers.set(
      "cookie",
      Object.entries(opts.cookies)
        .map(([k, v]) => `${k}=${v}`)
        .join("; "),
    );
  }
  for (const [k, v] of Object.entries(opts.headers ?? {})) headers.set(k, v);
  return new Request(`http://soe.example${path}`, {
    method: opts.method ?? "POST",
    headers,
    ...(rawBody !== undefined ? { body: rawBody } : {}),
  });
}

function csrfCookies(extra: Record<string, string> = {}): Record<string, string> {
  return { [CSRF_COOKIE]: CSRF_TOKEN, ...extra };
}

function csrfHeaders(): Record<string, string> {
  return { [CSRF_HEADER]: CSRF_TOKEN };
}

function setCookies(res: Response): string[] {
  const h = res.headers as Headers & { getSetCookie?: () => string[] };
  return h.getSetCookie?.() ?? [];
}

function findCookie(res: Response, name: string): string {
  const cookie = setCookies(res).find((c) => c.startsWith(`${name}=`));
  assert.ok(cookie, `expected a ${name} Set-Cookie header`);
  return cookie;
}

async function sessionToken(): Promise<string> {
  return createSessionToken(
    { id: "user-1", role: "student", status: "active", name: "ADA STUDENT", level: "200L" },
    SECRET,
    NOW,
  );
}

const validLogin = { email: "ada@example.com", password: "correct horse battery" };

test("closed service: every endpoint fails closed with an honest generic 503", async () => {
  const deps = depsFor(null);
  const token = await sessionToken();
  const cases: [string, () => Promise<Response>][] = [
    ["login", () => handleLogin(makeReq("/api/auth/login", { body: validLogin }), deps)],
    ["signup", () => handleSignup(makeReq("/api/auth/signup", {
      body: { level: "200L", regNumber: "20251498992", fullName: "Ada Student", email: "ada@example.com", password: "correct horse battery" },
    }), deps)],
    ["verify", () => handleVerify(makeReq("/api/auth/verify", { body: { email: "ada@example.com", code: "123456" } }), deps)],
    ["resend", () => handleResend(makeReq("/api/auth/resend", { body: { email: "ada@example.com" } }), deps)],
    ["refresh", () => handleRefresh(makeReq("/api/auth/refresh", {
      cookies: csrfCookies({ [REFRESH_COOKIE]: "some-refresh-token" }),
      headers: csrfHeaders(),
    }), deps)],
    ["logout", () => handleLogout(makeReq("/api/auth/logout", {
      cookies: csrfCookies({ [REFRESH_COOKIE]: "some-refresh-token" }),
      headers: csrfHeaders(),
    }), deps)],
    ["logout-all", () => handleLogoutAll(makeReq("/api/auth/logout-all", {
      cookies: csrfCookies({ [SESSION_COOKIE]: token }),
      headers: csrfHeaders(),
    }), deps)],
  ];
  for (const [name, run] of cases) {
    const res = await run();
    assert.equal(res.status, 503, name);
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(body.error, "service_unavailable", name);
    assert.equal(body.message, "Accounts are not open yet.", name);
    const serialized = JSON.stringify(body);
    assert.ok(!serialized.includes("AUTH_SESSION_SECRET"), name);
    assert.ok(!serialized.includes("DATABASE_URL"), name);
    assert.ok(!serialized.includes("EMAIL_"), name);
  }

  // Logout still drops the local cookies while closed; login sets none.
  const logoutRes = await handleLogout(makeReq("/api/auth/logout", {
    cookies: csrfCookies({ [REFRESH_COOKIE]: "some-refresh-token" }),
    headers: csrfHeaders(),
  }), deps);
  assert.match(findCookie(logoutRes, REFRESH_COOKIE), /Max-Age=0/);
  const loginRes = await handleLogin(makeReq("/api/auth/login", { body: validLogin }), deps);
  assert.equal(setCookies(loginRes).length, 0);

  // The real default wiring (factory, nothing wired) is closed too.
  const realDefault = await handleLogin(makeReq("/api/auth/login", { body: validLogin }));
  assert.equal(realDefault.status, 503);
});

test("malformed JSON, wrong content type, oversize, and non-object bodies are rejected before the service", async () => {
  const service = new StubService();
  const deps = depsFor(service);

  const malformed = await handleLogin(makeReq("/api/auth/login", { rawBody: "{not-json" }), deps);
  assert.equal(malformed.status, 400);
  assert.equal(((await malformed.json()) as { error: string }).error, "invalid_json");

  const wrongType = await handleLogin(makeReq("/api/auth/login", {
    body: validLogin,
    contentType: "text/plain",
  }), deps);
  assert.equal(wrongType.status, 415);

  const oversize = await handleLogin(makeReq("/api/auth/login", {
    rawBody: JSON.stringify({ email: "a@b.example", password: "x".repeat(9000) }),
  }), deps);
  assert.equal(oversize.status, 413);

  const arrayBody = await handleLogin(makeReq("/api/auth/login", { rawBody: "[1,2]" }), deps);
  assert.equal(arrayBody.status, 400);

  assert.equal(service.calls.length, 0, "service never called for transport errors");
});

test("field validation runs before the service and reports stable field errors", async () => {
  const service = new StubService();
  const deps = depsFor(service);

  const missingPassword = await handleLogin(makeReq("/api/auth/login", {
    body: { email: "ada@example.com" },
  }), deps);
  assert.equal(missingPassword.status, 400);
  const missingBody = (await missingPassword.json()) as { fields: Record<string, string> };
  assert.match(missingBody.fields.password ?? "", /password/i);

  const badEmail = await handleLogin(makeReq("/api/auth/login", {
    body: { email: "not-an-email", password: "whatever-pass" },
  }), deps);
  assert.equal(badEmail.status, 400);

  const wrongType = await handleLogin(makeReq("/api/auth/login", {
    body: { email: "ada@example.com", password: 42 },
  }), deps);
  assert.equal(wrongType.status, 400);

  const weak = await handleSignup(makeReq("/api/auth/signup", {
    body: { level: "200L", regNumber: "20251498992", fullName: "Ada Student", email: "ada@example.com", password: "short" },
  }), deps);
  assert.equal(weak.status, 400);
  assert.match(((await weak.json()) as { fields: Record<string, string> }).fields.password ?? "", /at least 10/);

  const smuggledRole = await handleSignup(makeReq("/api/auth/signup", {
    body: { level: "200L", regNumber: "20251498992", fullName: "Ada Student", email: "ada@example.com", password: "correct horse battery", role: "admin" },
  }), deps);
  assert.equal(smuggledRole.status, 400, "unknown fields (mass assignment) rejected");

  // Client level is ignored downstream (reg number selects the record),
  // so an unrecognised level string is dropped, not rejected; a
  // non-string level is still malformed.
  const badLevel = await handleSignup(makeReq("/api/auth/signup", {
    body: { level: "900L", regNumber: "20251498992", fullName: "Ada Student", email: "ada@example.com", password: "correct horse battery" },
  }), deps);
  assert.equal(badLevel.status, 200, "unrecognised client level is ignored, not trusted");
  assert.equal(
    (service.calls[service.calls.length - 1].input as Record<string, unknown>).level,
    undefined,
    "ignored level never reaches the service as authority",
  );
  const numericLevel = await handleSignup(makeReq("/api/auth/signup", {
    body: { level: 200, regNumber: "20251498992", fullName: "Ada Student", email: "ada@example.com", password: "correct horse battery" },
  }), deps);
  assert.equal(numericLevel.status, 400);

  const badCode = await handleVerify(makeReq("/api/auth/verify", {
    body: { email: "ada@example.com", code: "12345" },
  }), deps);
  assert.equal(badCode.status, 400);

  // Only the ignored-level signup reached the service; every other
  // malformed request above was rejected before it.
  assert.equal(service.calls.length, 1);
});

test("cross-origin and missing-origin POSTs are rejected with 403", async () => {
  const service = new StubService();
  const deps = depsFor(service);

  const crossOrigin = await handleLogin(makeReq("/api/auth/login", {
    body: validLogin,
    origin: "https://evil.example",
  }), deps);
  assert.equal(crossOrigin.status, 403);

  const noOrigin = await handleLogin(makeReq("/api/auth/login", {
    body: validLogin,
    origin: null,
  }), deps);
  assert.equal(noOrigin.status, 403);

  assert.equal(service.calls.length, 0);
});

test("cookie-authenticated endpoints require the CSRF double-submit token", async () => {
  const service = new StubService();
  const deps = depsFor(service);
  const cookies = csrfCookies({ [REFRESH_COOKIE]: "stub-refresh-token" });

  const noHeader = await handleRefresh(makeReq("/api/auth/refresh", { cookies }), deps);
  assert.equal(noHeader.status, 403);

  const mismatch = await handleRefresh(makeReq("/api/auth/refresh", {
    cookies,
    headers: { [CSRF_HEADER]: "d".repeat(43) },
  }), deps);
  assert.equal(mismatch.status, 403);

  const logoutNoCsrf = await handleLogout(makeReq("/api/auth/logout", {
    cookies: { [REFRESH_COOKIE]: "stub-refresh-token" },
  }), deps);
  assert.equal(logoutNoCsrf.status, 403);

  assert.equal(service.calls.length, 0);
});

test("login success sets HttpOnly session+refresh cookies and never returns tokens in JSON", async () => {
  const service = new StubService();
  const res = await handleLogin(makeReq("/api/auth/login", {
    body: validLogin,
    headers: {
      "cf-connecting-ip": "203.0.113.9",
      "x-forwarded-for": "198.51.100.1",
      "user-agent": "TestAgent/1.0",
      "x-request-id": "req-abc-123",
    },
  }), depsFor(service));

  assert.equal(res.status, 200);
  const body = (await res.json()) as Record<string, unknown>;
  assert.equal(body.redirectTo, "/portal");
  assert.equal((body.user as { email: string }).email, "ada@example.com");
  const serialized = JSON.stringify(body);
  assert.ok(!serialized.includes("stub-session-token"), "no session token in body");
  assert.ok(!serialized.includes("stub-refresh-token"), "no refresh token in body");

  const session = findCookie(res, SESSION_COOKIE);
  assert.match(session, /HttpOnly/);
  assert.match(session, /SameSite=Lax/);
  assert.match(session, /Path=\//);
  assert.match(session, /Max-Age=900/);
  assert.doesNotMatch(session, /Secure/, "no Secure outside production");

  const refresh = findCookie(res, REFRESH_COOKIE);
  assert.match(refresh, /HttpOnly/);
  assert.match(refresh, /Max-Age=2592000/);

  const csrf = findCookie(res, CSRF_COOKIE);
  assert.doesNotMatch(csrf, /HttpOnly/, "CSRF cookie is JS-readable by design");

  // Auth context: cf-connecting-ip wins (proxy.ts behaviour), UA + request id pass through.
  assert.equal(service.calls.length, 1);
  assert.equal(service.calls[0].ctx?.ip, "203.0.113.9");
  assert.equal(service.calls[0].ctx?.userAgent, "TestAgent/1.0");
  assert.equal(service.calls[0].ctx?.requestId, "req-abc-123");
});

test("cookies are Secure in production", async () => {
  const service = new StubService();
  const res = await handleLogin(
    makeReq("/api/auth/login", { body: validLogin }),
    depsFor(service, { isProduction: true }),
  );
  assert.match(findCookie(res, SESSION_COOKIE), /Secure/);
  assert.match(findCookie(res, REFRESH_COOKIE), /Secure/);
  assert.match(findCookie(res, CSRF_COOKIE), /Secure/);
});

test("login failure is a generic 401 with no cookies set", async () => {
  const service = new StubService();
  service.loginResult = {
    ok: false,
    error: "invalid_credentials",
    message: "Invalid email or password.",
  };
  const res = await handleLogin(makeReq("/api/auth/login", { body: validLogin }), depsFor(service));
  assert.equal(res.status, 401);
  assert.equal(((await res.json()) as { message: string }).message, "Invalid email or password.");
  assert.equal(setCookies(res).length, 0);
});

test("signup and resend return the service's generic accepted message", async () => {
  const service = new StubService();
  const deps = depsFor(service);

  const signup = await handleSignup(makeReq("/api/auth/signup", {
    body: {
      level: "200l",
      regNumber: " 20251498992 ",
      fullName: " Ada Student ",
      email: " ada@example.com ",
      phone: " 08030000000 ",
      password: "correct horse battery",
    },
  }), deps);
  assert.equal(signup.status, 200);
  assert.match(
    ((await signup.json()) as { message: string }).message,
    /If these details are on the class list/,
  );
  const input = service.calls[0].input as Record<string, unknown>;
  assert.equal(input.level, "200L", "level normalized before the service");
  assert.equal(input.phone, "08030000000");
  assert.equal(setCookies(signup).length, 0);

  const resend = await handleResend(makeReq("/api/auth/resend", {
    body: { email: "ada@example.com" },
  }), deps);
  assert.equal(resend.status, 200);
  assert.match(
    ((await resend.json()) as { message: string }).message,
    /If an unverified account/,
  );
});

test("verify success sets cookies; failure is a generic 401 with none", async () => {
  const service = new StubService();
  const deps = depsFor(service);

  const ok = await handleVerify(makeReq("/api/auth/verify", {
    body: { email: "ada@example.com", code: "123456" },
  }), deps);
  assert.equal(ok.status, 200);
  assert.match(findCookie(ok, SESSION_COOKIE), /verify-session-token/);
  assert.match(findCookie(ok, REFRESH_COOKIE), /verify-refresh-token/);
  assert.ok(!JSON.stringify(await ok.clone().json()).includes("verify-session-token"));

  service.verifyResult = {
    ok: false,
    error: "invalid_code",
    message: "That code is invalid or has expired. Request a new code.",
  };
  const bad = await handleVerify(makeReq("/api/auth/verify", {
    body: { email: "ada@example.com", code: "000000" },
  }), deps);
  assert.equal(bad.status, 401);
  assert.equal(setCookies(bad).length, 0);
});

test("refresh rotates cookies from the refresh cookie; failures clear them", async () => {
  const service = new StubService();
  const deps = depsFor(service);

  const ok = await handleRefresh(makeReq("/api/auth/refresh", {
    cookies: csrfCookies({ [REFRESH_COOKIE]: "stub-refresh-token" }),
    headers: csrfHeaders(),
  }), deps);
  assert.equal(ok.status, 200);
  assert.equal(
    (service.calls[0].input as RefreshInput).refreshToken,
    "stub-refresh-token",
    "token comes from the cookie, never the body",
  );
  assert.match(findCookie(ok, REFRESH_COOKIE), /rotated-1-refresh-token/);
  assert.ok(!JSON.stringify(await ok.clone().json()).includes("rotated-1-refresh-token"));

  const missing = await handleRefresh(makeReq("/api/auth/refresh", {
    cookies: csrfCookies(),
    headers: csrfHeaders(),
  }), deps);
  assert.equal(missing.status, 401);
  assert.match(findCookie(missing, REFRESH_COOKIE), /Max-Age=0/);
  assert.match(findCookie(missing, SESSION_COOKIE), /Max-Age=0/);
});

test("logout revokes the cookie's family and clears all cookies; idempotent without one", async () => {
  const service = new StubService();
  const deps = depsFor(service);

  const res = await handleLogout(makeReq("/api/auth/logout", {
    cookies: csrfCookies({ [REFRESH_COOKIE]: "stub-refresh-token" }),
    headers: csrfHeaders(),
  }), deps);
  assert.equal(res.status, 200);
  assert.equal(service.calls[0].method, "logout");
  assert.equal((service.calls[0].input as { refreshToken: string }).refreshToken, "stub-refresh-token");
  for (const name of [SESSION_COOKIE, REFRESH_COOKIE, CSRF_COOKIE]) {
    assert.match(findCookie(res, name), /Max-Age=0/, name);
  }

  const bare = await handleLogout(makeReq("/api/auth/logout", {
    cookies: csrfCookies(),
    headers: csrfHeaders(),
  }), deps);
  assert.equal(bare.status, 200);
  assert.equal((service.calls[1].input as { refreshToken: string }).refreshToken, "");
});

test("logout-all derives the user from the verified session, never the body", async () => {
  const service = new StubService();
  const deps = depsFor(service);
  const token = await sessionToken();

  const smuggled = await handleLogoutAll(makeReq("/api/auth/logout-all", {
    body: { userId: "victim-user-id" },
    cookies: csrfCookies({ [SESSION_COOKIE]: token }),
    headers: csrfHeaders(),
  }), deps);
  assert.equal(smuggled.status, 400, "a body naming another user is rejected outright");
  assert.equal(service.calls.length, 0);

  const ok = await handleLogoutAll(makeReq("/api/auth/logout-all", {
    cookies: csrfCookies({ [SESSION_COOKIE]: token }),
    headers: csrfHeaders(),
  }), deps);
  assert.equal(ok.status, 200);
  assert.equal(service.calls[0].method, "logoutAll");
  assert.equal((service.calls[0].input as { userId: string }).userId, "user-1");
  assert.match(findCookie(ok, SESSION_COOKIE), /Max-Age=0/);

  const unauthenticated = await handleLogoutAll(makeReq("/api/auth/logout-all", {
    cookies: csrfCookies({ [SESSION_COOKIE]: "forged.token" }),
    headers: csrfHeaders(),
  }), deps);
  assert.equal(unauthenticated.status, 401);
  assert.equal(service.calls.length, 1, "forged session revokes nobody");
});

test("me returns the session principal, 401s without one, 503s without a secret", async () => {
  const service = new StubService();
  const deps = depsFor(service);
  const token = await sessionToken();

  const ok = await handleMe(makeReq("/api/auth/me", {
    method: "GET",
    cookies: { [SESSION_COOKIE]: token },
  }), deps);
  assert.equal(ok.status, 200);
  const body = (await ok.json()) as { user: Record<string, unknown> };
  assert.equal(body.user.id, "user-1");
  assert.equal(body.user.role, "student");
  assert.equal(body.user.displayName, "ADA STUDENT");
  assert.equal(body.user.level, "200L");
  assert.equal(service.calls.length, 0, "me needs no service call");

  const anonymous = await handleMe(makeReq("/api/auth/me", { method: "GET" }), deps);
  assert.equal(anonymous.status, 401);
  // No cookie clearing on 401: an expired session must still be refreshable.
  assert.equal(setCookies(anonymous).length, 0);

  const forged = await handleMe(makeReq("/api/auth/me", {
    method: "GET",
    cookies: { [SESSION_COOKIE]: `${token}x` },
  }), deps);
  assert.equal(forged.status, 401);

  const noSecret = await handleMe(makeReq("/api/auth/me", {
    method: "GET",
    cookies: { [SESSION_COOKIE]: token },
  }), depsFor(service, { sessionSecret: null }));
  assert.equal(noSecret.status, 503);
});

test("rate limiting returns a generic 429 with Retry-After", async () => {
  const service = new StubService();
  const deps = depsFor(service, {
    rateLimiter: new FixedWindowRateLimiter({ limit: 2, windowMs: 60_000 }),
  });

  assert.equal((await handleLogin(makeReq("/api/auth/login", { body: validLogin }), deps)).status, 200);
  assert.equal((await handleLogin(makeReq("/api/auth/login", { body: validLogin }), deps)).status, 200);
  const third = await handleLogin(makeReq("/api/auth/login", { body: validLogin }), deps);
  assert.equal(third.status, 429);
  assert.equal(((await third.json()) as { message: string }).message, "Too many attempts. Wait a little, then try again.");
  assert.ok(Number(third.headers.get("retry-after")) > 0);
  assert.equal(service.calls.length, 2, "limited requests never reach the service");
});

test("service failures surface as a generic 500 without leaking internals", async () => {
  const service = new StubService();
  service.throwOn = "login";
  const res = await handleLogin(makeReq("/api/auth/login", { body: validLogin }), depsFor(service));
  assert.equal(res.status, 500);
  const serialized = JSON.stringify(await res.json());
  assert.ok(!serialized.includes("hunter2"), "internal error text never leaks");
  assert.ok(!serialized.includes("postgres"));
});

test("non-POST requests to POST handlers are rejected", async () => {
  const service = new StubService();
  const res = await handleLogin(makeReq("/api/auth/login", { method: "GET" }), depsFor(service));
  assert.equal(res.status, 405);
  assert.equal(service.calls.length, 0);
});
