/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/** Phase 5/6 HTTP tests: fail-closed 503, CSRF, unknown fields, mapping. */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  handleAdminAccountProvision,
  handleAdminContentDecide,
  handleAdminOverview,
  handlePortalProjectSubmit,
  handlePortalSubmissionReview,
  type AdminHttpDeps,
} from "../lib/admin-projects/http.ts";
import type { AdminProjectsService, AdminResult } from "../lib/admin-projects/types.ts";
import { CSRF_COOKIE, CSRF_HEADER } from "../lib/security/csrf.ts";
import { FixedWindowRateLimiter } from "../lib/security/rate-limit.ts";
import type { Principal } from "../lib/security/roles.ts";

const TOKEN = "fixture-csrf-token-0123456789abcdef";
const ADMIN: Principal = { id: "admin-fixture", role: "admin", status: "active" };

function stubService(overrides: Partial<AdminProjectsService> = {}): AdminProjectsService {
  const ok = async <T,>(value: T): Promise<AdminResult<T>> => ({ ok: true, value });
  return {
    getUsage: () => ok({ totalRegistered: 0 }),
    provisionAccount: (_p: unknown, input: unknown) => ok({ id: "new", ...(input as object) }),
    decideContent: () => ok({ id: "c1", status: "approved" }),
    submitProject: () => ok({ id: "p1", status: "pending" }),
    reviewSubmission: () => ok({ id: "s1", status: "under_review" }),
    ...overrides,
  } as unknown as AdminProjectsService;
}

function deps(service: AdminProjectsService | null): AdminHttpDeps {
  return {
    getService: () => service,
    getPrincipal: () => ADMIN,
    allowedOrigin: null,
    rateLimiter: new FixedWindowRateLimiter({ limit: 1000, windowMs: 60_000 }),
  };
}

function post(path: string, body: unknown, csrf = true): Request {
  return new Request(`https://example.com${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://example.com",
      host: "example.com",
      cookie: `${CSRF_COOKIE}=${TOKEN}`,
      ...(csrf ? { [CSRF_HEADER]: TOKEN } : {}),
    },
    body: JSON.stringify(body),
  });
}

test("unwired service fails closed with 503 on admin and portal routes", async () => {
  const overview = await handleAdminOverview(new Request("https://example.com/api/admin/overview"), deps(null));
  assert.equal(overview.status, 503);
  assert.equal(overview.headers.get("cache-control"), "no-store");
  const submit = await handlePortalProjectSubmit(post("/api/portal/projects/submit", { title: "x" }), deps(null));
  assert.equal(submit.status, 503);
});

test("mutations require CSRF and reject forged role/status fields", async () => {
  const noCsrf = await handleAdminAccountProvision(
    post("/api/admin/accounts/provision", { email: "a@example.com" }, false), deps(stubService()),
  );
  assert.equal(noCsrf.status, 403);
  const forged = await handlePortalProjectSubmit(
    post("/api/portal/projects/submit", { title: "x", role: "admin", status: "approved" }), deps(stubService()),
  );
  assert.equal(forged.status, 400);
});

test("provision and decide happy paths map to 201/200", async () => {
  const provision = await handleAdminAccountProvision(
    post("/api/admin/accounts/provision", {
      email: "rep@example.com", displayName: "FAKE", role: "class_rep",
      level: "200L", temporaryPassword: "temporary-pass-1",
    }),
    deps(stubService()),
  );
  assert.equal(provision.status, 201);
  const decide = await handleAdminContentDecide(
    post("/api/admin/content/decide", { kind: "showcase", id: "p1", action: "approve" }),
    deps(stubService()),
  );
  assert.equal(decide.status, 200);
  const badKind = await handleAdminContentDecide(
    post("/api/admin/content/decide", { kind: "ballots", id: "p1", action: "approve" }),
    deps(stubService()),
  );
  assert.equal(badKind.status, 400);
});

test("service errors map without leaking internals", async () => {
  const service = stubService({
    reviewSubmission: async () => ({ ok: false, error: "conflict", message: "That change is not allowed from the current state." }),
  });
  const res = await handlePortalSubmissionReview(
    post("/api/portal/submissions/review", { id: "s1", action: "approve" }), deps(service),
  );
  assert.equal(res.status, 409);
  const body = await res.text();
  assert.ok(!body.includes("postgres"));
});
