/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Unit tests for the Phase 0/1 security primitives. Run with `bun run test`
 * (node --test; Node >= 22 strips types). No database or network involved.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createAuditEvent,
  InMemoryAuditSink,
  recordAudit,
  sanitizeAuditMetadata,
} from "../lib/security/audit.ts";
import {
  createCsrfToken,
  isSameOriginRequest,
  isStateChangingMethod,
  verifyCsrfToken,
} from "../lib/security/csrf.ts";
import { authAvailability } from "../lib/security/env.ts";
import { securityHeaders } from "../lib/security/headers.ts";
import { FixedWindowRateLimiter } from "../lib/security/rate-limit.ts";
import {
  ADMIN_ROLES,
  authorize,
  canAccessLevelContent,
  filterLevelContent,
  PORTAL_ROLES,
  type Principal,
} from "../lib/security/roles.ts";
import {
  createSessionToken,
  verifySessionToken,
} from "../lib/security/session.ts";

const SECRET = "test-secret-that-is-at-least-32-characters-long";
const NOW = 1_800_000_000;

test("authorize fails closed for missing, disabled, and wrong-role principals", () => {
  assert.equal(authorize(null, PORTAL_ROLES).allowed, false);
  assert.equal(authorize(undefined, ADMIN_ROLES).allowed, false);
  assert.equal(
    authorize({ id: "1", role: "admin", status: "disabled" }, ADMIN_ROLES)
      .allowed,
    false,
  );
  // A student must not reach admin even though they may enter the portal.
  const student = { id: "2", role: "student", status: "active" } as const;
  assert.equal(authorize(student, ADMIN_ROLES).allowed, false);
  assert.equal(authorize(student, PORTAL_ROLES).allowed, true);
  assert.equal(
    authorize({ id: "3", role: "admin", status: "active" }, ADMIN_ROLES)
      .allowed,
    true,
  );
});

test("session token round-trips and rejects forgery, expiry, and bad secrets", async () => {
  const token = await createSessionToken(
    { id: "user-1", role: "class_rep", status: "active", level: "200L" },
    SECRET,
    NOW,
  );
  const principal = await verifySessionToken(token, SECRET, NOW + 60);
  assert.equal(principal?.id, "user-1");
  assert.equal(principal?.role, "class_rep");
  assert.equal(principal?.level, "200L");

  // Tampered payload (role escalation attempt) breaks the signature.
  const [body, signature] = token.split(".");
  const forgedBody = Buffer.from(
    JSON.stringify({
      sub: "user-1",
      role: "admin",
      status: "active",
      iat: NOW,
      exp: NOW + 900,
    }),
  ).toString("base64url");
  assert.equal(
    await verifySessionToken(`${forgedBody}.${signature}`, SECRET, NOW),
    null,
  );
  assert.equal(await verifySessionToken(`${body}.AAAA`, SECRET, NOW), null);
  assert.equal(await verifySessionToken(token, "wrong-secret-wrong-secret-wrong", NOW), null);
  // Expired (default TTL 15 minutes) and unconfigured/short secret.
  assert.equal(await verifySessionToken(token, SECRET, NOW + 901), null);
  assert.equal(await verifySessionToken(token, undefined, NOW), null);
  assert.equal(await verifySessionToken(token, "short", NOW), null);
  assert.equal(await verifySessionToken(null, SECRET, NOW), null);
  assert.equal(await verifySessionToken("not-a-token", SECRET, NOW), null);
  await assert.rejects(() =>
    createSessionToken({ id: "1", role: "admin", status: "active" }, "short"),
  );
});

test("rate limiter allows up to the limit, then blocks until the window resets", () => {
  let now = 1_000;
  const limiter = new FixedWindowRateLimiter({
    limit: 3,
    windowMs: 60_000,
    now: () => now,
  });
  assert.equal(limiter.check("login:1.2.3.4").allowed, true);
  assert.equal(limiter.check("login:1.2.3.4").remaining, 1);
  assert.equal(limiter.check("login:1.2.3.4").allowed, true);
  const blocked = limiter.check("login:1.2.3.4");
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterMs, 60_000);
  // A different key has its own window.
  assert.equal(limiter.check("login:5.6.7.8").allowed, true);
  now += 60_000;
  assert.equal(limiter.check("login:1.2.3.4").allowed, true);
});

test("csrf double-submit and same-origin checks fail closed", () => {
  const token = createCsrfToken();
  assert.equal(verifyCsrfToken(token, token), true);
  assert.equal(verifyCsrfToken(token, createCsrfToken()), false);
  assert.equal(verifyCsrfToken(token, null), false);
  assert.equal(verifyCsrfToken(null, token), false);
  assert.equal(verifyCsrfToken("short", "short"), false);

  assert.equal(isStateChangingMethod("POST"), true);
  assert.equal(isStateChangingMethod("get"), false);

  const base = { referer: null, host: "soe.example" };
  assert.equal(
    isSameOriginRequest({ ...base, origin: "https://soe.example" }),
    true,
  );
  assert.equal(
    isSameOriginRequest({ ...base, origin: "https://evil.example" }),
    false,
  );
  assert.equal(isSameOriginRequest({ ...base, origin: null }), false);
  assert.equal(
    isSameOriginRequest({
      origin: null,
      referer: "https://soe.example/portal",
      host: "soe.example",
    }),
    true,
  );
  // Configured APP_ORIGIN wins over a spoofed Host header.
  assert.equal(
    isSameOriginRequest({
      origin: "https://evil.example",
      referer: null,
      host: "evil.example",
      allowedOrigin: "https://soe.example",
    }),
    false,
  );
});

test("audit metadata redacts sensitive keys and drops non-primitives", async () => {
  const clean = sanitizeAuditMetadata({
    password: "hunter2",
    verificationCode: "123456",
    email: "student@example.com",
    level: "200L",
    count: 3,
    nested: { token: "x" },
  });
  assert.equal(clean.password, "[redacted]");
  assert.equal(clean.verificationCode, "[redacted]");
  assert.equal(clean.email, "[redacted]");
  assert.equal(clean.level, "200L");
  assert.equal(clean.count, 3);
  assert.equal("nested" in clean, false);

  const sink = new InMemoryAuditSink();
  const event = await recordAudit(sink, {
    actor: "user-1",
    action: "auth.login_failed",
    metadata: { reason: "bad_password" },
  });
  assert.equal(sink.events.length, 1);
  assert.equal(event.actor, "user-1");
  assert.ok(!Number.isNaN(Date.parse(event.at)));
  assert.equal(createAuditEvent({ actor: "", action: "x" }).actor, "anonymous");

  // Sink failure propagates unless explicitly best-effort.
  const broken = {
    write() {
      throw new Error("db down");
    },
  };
  await assert.rejects(() => recordAudit(broken, { actor: "1", action: "x" }));
  await recordAudit(broken, { actor: "1", action: "x" }, { bestEffort: true });
});

test("auth availability names missing config without leaking values", () => {
  const none = authAvailability({});
  assert.equal(none.configured, false);
  assert.equal(none.signupEnabled, false);
  assert.deepEqual(none.missing, [
    "DATABASE_URL",
    "AUTH_SESSION_SECRET",
    "EMAIL_PROVIDER_API_KEY",
    "EMAIL_FROM",
  ]);

  const full = {
    DATABASE_URL: "postgres://example",
    AUTH_SESSION_SECRET: SECRET,
    EMAIL_PROVIDER_API_KEY: "key",
    EMAIL_FROM: "no-reply@example.com",
  };
  assert.equal(authAvailability(full).configured, true);
  // Configured is not open: signup needs the explicit opt-in too.
  assert.equal(authAvailability(full).signupEnabled, false);
  assert.equal(
    authAvailability({ ...full, AUTH_SIGNUP_ENABLED: "true" }).signupEnabled,
    true,
  );
  assert.equal(
    authAvailability({ ...full, AUTH_SESSION_SECRET: "short" }).configured,
    false,
  );
});

test("security headers lock down framing, sniffing, and origins", () => {
  const prod = Object.fromEntries(
    securityHeaders(true).map((h) => [h.key, h.value]),
  );
  assert.match(prod["Content-Security-Policy"], /default-src 'self'/);
  assert.match(prod["Content-Security-Policy"], /frame-ancestors 'none'/);
  assert.match(prod["Content-Security-Policy"], /object-src 'none'/);
  assert.doesNotMatch(prod["Content-Security-Policy"], /unsafe-eval/);
  assert.equal(prod["X-Content-Type-Options"], "nosniff");
  assert.equal(prod["X-Frame-Options"], "DENY");
  assert.match(prod["Strict-Transport-Security"], /max-age=63072000/);

  const dev = Object.fromEntries(
    securityHeaders(false).map((h) => [h.key, h.value]),
  );
  assert.equal(dev["Strict-Transport-Security"], undefined);
  assert.match(dev["Content-Security-Policy"], /unsafe-eval/);
});

test("level content gate: own level and All levels only, admin moderates all", () => {
  const student: Principal = { id: "1", role: "student", status: "active", level: "200L" };
  assert.equal(canAccessLevelContent(student, "200L"), true);
  assert.equal(canAccessLevelContent(student, "300L"), false);
  assert.equal(canAccessLevelContent(student, "All levels"), true);
  // Unknown/missing/malformed tags fail closed, never widen.
  for (const tag of ["900L", "200l", "", null, undefined, 200, { level: "200L" }]) {
    assert.equal(canAccessLevelContent(student, tag), false, String(tag));
  }
  // Anonymous, disabled, and forged-role principals see nothing.
  assert.equal(canAccessLevelContent(null, "All levels"), false);
  assert.equal(
    canAccessLevelContent({ ...student, status: "disabled" }, "200L"),
    false,
  );
  const forgedRole = { id: "2", role: "superadmin", status: "active", level: "200L" } as unknown as Principal;
  assert.equal(canAccessLevelContent(forgedRole, "200L"), false);
  assert.equal(authorize(forgedRole, PORTAL_ROLES).allowed, false);
  assert.equal(authorize(forgedRole, ADMIN_ROLES).allowed, false);
  // A forged level on an otherwise valid principal matches nothing.
  const forgedLevel: Principal = { id: "3", role: "student", status: "active", level: "900L" };
  assert.equal(canAccessLevelContent(forgedLevel, "200L"), false);
  assert.equal(canAccessLevelContent(forgedLevel, "900L"), false);
  // Staff without a seeded level get All-levels content only (admin aside).
  const lecturer: Principal = { id: "4", role: "lecturer", status: "active" };
  assert.equal(canAccessLevelContent(lecturer, "All levels"), true);
  assert.equal(canAccessLevelContent(lecturer, "200L"), false);
  const admin: Principal = { id: "5", role: "admin", status: "active" };
  assert.equal(canAccessLevelContent(admin, "400L"), true);
  assert.equal(canAccessLevelContent(admin, "900L"), false);
  // Class rep is still bound to their own level.
  const rep: Principal = { id: "6", role: "class_rep", status: "active", level: "300L" };
  assert.equal(canAccessLevelContent(rep, "300L"), true);
  assert.equal(canAccessLevelContent(rep, "200L"), false);

  const items = [
    { id: "a", level: "200L" },
    { id: "b", level: "300L" },
    { id: "c", level: "All levels" },
    { id: "d", level: "bogus" },
  ];
  assert.deepEqual(
    filterLevelContent(student, items).map((i) => i.id),
    ["a", "c"],
  );
  assert.deepEqual(filterLevelContent(null, items), []);
});

test("session tokens with forged role or level claims are rejected", async () => {
  // Even a correctly signed token (minted before a role/level existed,
  // or by a buggy issuer) must not produce a widened principal.
  const { hmacSha256, base64UrlEncode } = await import(
    "../lib/security/crypto-utils.ts"
  );
  async function signed(payload: Record<string, unknown>): Promise<string> {
    const body = base64UrlEncode(
      new TextEncoder().encode(JSON.stringify(payload)),
    );
    return `${body}.${await hmacSha256(SECRET, body)}`;
  }
  const base = { sub: "user-1", status: "active", iat: NOW, exp: NOW + 900 };
  assert.equal(
    await verifySessionToken(await signed({ ...base, role: "superadmin" }), SECRET, NOW),
    null,
  );
  assert.equal(
    await verifySessionToken(
      await signed({ ...base, role: "student", level: "900L" }),
      SECRET,
      NOW,
    ),
    null,
  );
  assert.equal(
    await verifySessionToken(
      await signed({ ...base, role: "student", level: 200 }),
      SECRET,
      NOW,
    ),
    null,
  );
  const ok = await verifySessionToken(
    await signed({ ...base, role: "student", level: "200L" }),
    SECRET,
    NOW,
  );
  assert.equal(ok?.level, "200L");
  // Portal/admin gates on the verified principal, not on claims.
  assert.equal(authorize(ok, PORTAL_ROLES).allowed, true);
  assert.equal(authorize(ok, ADMIN_ROLES).allowed, false);
});
