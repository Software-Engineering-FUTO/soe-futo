/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Phase 4 portal HTTP layer tests: handlers driven directly with
 * Fetch Requests, a stub PortalService, and an injected principal.
 * No Next server, no database, no storage provider. Fixtures are
 * obviously fake.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  handlePortalHome,
  handlePortalNoticeRead,
  handlePortalNotices,
  handlePortalProfileGet,
  handlePortalProfileUpdate,
  handlePortalResourceApprove,
  handlePortalResourceDownloadLink,
  handlePortalSearch,
  handlePortalTimetableApprove,
  handlePortalTimetableDraftCreate,
  type PortalHttpDeps,
} from "../lib/portal-data/http.ts";
import type {
  PortalHome,
  PortalPaged,
  PortalProfile,
  PortalResource,
  PortalResult,
  PortalService,
  PortalTimetableEntry,
} from "../lib/portal-data/types.ts";
import { CSRF_COOKIE, CSRF_HEADER } from "../lib/security/csrf.ts";
import { FixedWindowRateLimiter } from "../lib/security/rate-limit.ts";
import type { Principal } from "../lib/security/roles.ts";

const CSRF_TOKEN = "c".repeat(43);
const PRINCIPAL: Principal = { id: "user-fixture-1", role: "student", status: "active", level: "200L" };

class StubService implements PortalService {
  calls: { method: string; args: unknown[] }[] = [];
  results = new Map<string, PortalResult<unknown>>();
  throwOn: string | null = null;

  private record<T>(method: string, args: unknown[], fallback: T): Promise<PortalResult<T>> {
    this.calls.push({ method, args });
    if (this.throwOn === method) {
      return Promise.reject(new Error("postgres://user:hunter2@db.internal exploded"));
    }
    const preset = this.results.get(method);
    if (preset) return Promise.resolve(preset as PortalResult<T>);
    return Promise.resolve({ ok: true, value: fallback } as PortalResult<T>);
  }

  getHome = (p: Principal | null) => this.record("getHome", [p], { date: "2027-01-04", weekday: "Monday", notices: [], timetable: [] } as PortalHome);
  listNotices = (p: Principal | null, q?: unknown) => this.record("listNotices", [p, q], { source: "database", items: [], total: 0, page: 1, pageSize: 20, totalPages: 0 } as PortalPaged<import("../lib/portal-data/types.ts").PortalNotice>);
  markNoticeRead = (p: Principal | null, id: string) => this.record("markNoticeRead", [p, id], { noticeId: id, read: true as const, alreadyRead: false });
  getProfile = (p: Principal | null) => this.record("getProfile", [p], { userId: "user-fixture-1", displayName: "FAKE", level: "200L", email: "fake@example.com", phone: null, bio: null, skills: [], links: [], displayPreferences: {} } as PortalProfile);
  updateProfile = (p: Principal | null, patch: unknown) => this.record("updateProfile", [p, patch], { userId: "user-fixture-1", displayName: "FAKE", level: "200L", email: "fake@example.com", phone: null, bio: "new bio", skills: [], links: [], displayPreferences: {} } as PortalProfile);
  listTimetable = (p: Principal | null, q?: unknown) => this.record("listTimetable", [p, q], { source: "database", items: [], total: 0, page: 1, pageSize: 20, totalPages: 0 } as PortalPaged<PortalTimetableEntry>);
  listTimetableDrafts = (p: Principal | null, q?: unknown) => this.record("listTimetableDrafts", [p, q], { source: "database", items: [], total: 0, page: 1, pageSize: 20, totalPages: 0 } as PortalPaged<PortalTimetableEntry>);
  createTimetableDraft = (p: Principal | null, input: unknown) => this.record("createTimetableDraft", [p, input], { id: "entry-fixture" } as PortalTimetableEntry);
  updateTimetableDraft = (p: Principal | null, id: string, patch: unknown) => this.record("updateTimetableDraft", [p, id, patch], { id } as PortalTimetableEntry);
  approveTimetableEntry = (p: Principal | null, id: string) => this.record("approveTimetableEntry", [p, id], { id, status: "approved" } as PortalTimetableEntry);
  revertTimetableEntry = (p: Principal | null, id: string) => this.record("revertTimetableEntry", [p, id], { id, status: "reverted" } as PortalTimetableEntry);
  listResources = (p: Principal | null, q?: unknown) => this.record("listResources", [p, q], { source: "database", items: [], total: 0, page: 1, pageSize: 20, totalPages: 0 } as PortalPaged<PortalResource>);
  getResource = (p: Principal | null, id: string) => this.record("getResource", [p, id], { id } as PortalResource);
  createResource = (p: Principal | null, input: unknown) => this.record("createResource", [p, input], { id: "resource-fixture", approvalStatus: "pending" } as PortalResource);
  approveResource = (p: Principal | null, id: string) => this.record("approveResource", [p, id], { id, approvalStatus: "approved" } as PortalResource);
  rejectResource = (p: Principal | null, id: string, reason: string) => this.record("rejectResource", [p, id, reason], { id, approvalStatus: "rejected" } as PortalResource);
  getResourceDownloadLink = (p: Principal | null, id: string) => this.record("getResourceDownloadLink", [p, id], { resourceId: id, url: "https://storage.invalid/fixture-signed", expiresAt: "2027-01-04T09:05:00.000Z" });
  search = (p: Principal | null, q: unknown) => this.record("search", [p, q], { source: "database", items: [], total: 0, page: 1, pageSize: 20, totalPages: 0 } as PortalPaged<import("../lib/portal-data/types.ts").PortalSearchItem>);
}

function depsFor(service: PortalService | null, extra: Partial<PortalHttpDeps> = {}): PortalHttpDeps {
  return {
    getService: () => service,
    getPrincipal: () => PRINCIPAL,
    allowedOrigin: null,
    rateLimiter: new FixedWindowRateLimiter({ limit: 1000, windowMs: 60_000 }),
    ...extra,
  };
}

interface ReqOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  cookies?: Record<string, string>;
  origin?: string | null;
  csrf?: boolean;
}

function makeReq(path: string, opts: ReqOptions = {}): Request {
  const headers = new Headers();
  const origin = opts.origin === undefined ? "https://soe.example" : opts.origin;
  if (origin !== null) headers.set("origin", origin);
  headers.set("host", "soe.example");
  const cookies: Record<string, string> = { ...(opts.cookies ?? {}) };
  if (opts.method === "POST" && opts.csrf !== false) {
    cookies[CSRF_COOKIE] = CSRF_TOKEN;
    headers.set(CSRF_HEADER, CSRF_TOKEN);
  }
  if (Object.keys(cookies).length > 0) {
    headers.set("cookie", Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; "));
  }
  for (const [k, v] of Object.entries(opts.headers ?? {})) headers.set(k, v);
  const hasBody = opts.body !== undefined;
  if (hasBody) headers.set("content-type", "application/json");
  return new Request(`http://soe.example${path}`, {
    method: opts.method ?? "GET",
    headers,
    ...(hasBody ? { body: JSON.stringify(opts.body) } : {}),
  });
}

test("default wiring fails closed: generic 503, no-store, no env names leaked", async () => {
  const res = await handlePortalHome(makeReq("/api/portal/home"));
  // No injected principal and no session secret in this env: 503.
  assert.equal(res.status, 503);
  assert.equal(res.headers.get("cache-control"), "no-store");
  const body = await res.text();
  assert.ok(!body.includes("DATABASE_URL") && !body.includes("AUTH_SESSION_SECRET"));

  // Injected principal but closed service: still an honest 503.
  const res2 = await handlePortalProfileGet(
    makeReq("/api/portal/profile"),
    depsFor(null),
  );
  assert.equal(res2.status, 503);
  assert.equal(((await res2.json()) as { error: string }).error, "service_unavailable");
});

test("unauthenticated requests get a generic 401 and never reach the service", async () => {
  const service = new StubService();
  const deps = depsFor(service, { getPrincipal: () => null });
  const res = await handlePortalHome(makeReq("/api/portal/home"), deps);
  assert.equal(res.status, 401);
  assert.equal(service.calls.length, 0);
});

test("mutations require same-origin and CSRF; failures are generic 403s", async () => {
  const service = new StubService();
  const deps = depsFor(service);

  const noCsrf = await handlePortalNoticeRead(
    makeReq("/api/portal/notices/read", { method: "POST", body: { noticeId: "n1" }, csrf: false }),
    deps,
  );
  assert.equal(noCsrf.status, 403);

  const crossOrigin = await handlePortalNoticeRead(
    makeReq("/api/portal/notices/read", { method: "POST", body: { noticeId: "n1" }, origin: "https://evil.example" }),
    deps,
  );
  assert.equal(crossOrigin.status, 403);
  assert.equal(service.calls.length, 0);

  const ok = await handlePortalNoticeRead(
    makeReq("/api/portal/notices/read", { method: "POST", body: { noticeId: "n1" } }),
    deps,
  );
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("cache-control"), "no-store");
  assert.equal(service.calls[0].method, "markNoticeRead");
  assert.deepEqual(service.calls[0].args, [PRINCIPAL, "n1"]);
});

test("unknown fields (role/level/status smuggling) are rejected before the service", async () => {
  const service = new StubService();
  const deps = depsFor(service);

  const smuggled = await handlePortalProfileUpdate(
    makeReq("/api/portal/profile", { method: "POST", body: { bio: "x", role: "admin", level: "500L" } }),
    deps,
  );
  assert.equal(smuggled.status, 400);

  const smuggledDraft = await handlePortalTimetableDraftCreate(
    makeReq("/api/portal/timetable/drafts", {
      method: "POST",
      body: { dayOfWeek: 1, start: "08:00", end: "09:00", courseCode: "SEN201", courseTitle: "x", venue: "y", status: "approved", createdBy: "victim" },
    }),
    deps,
  );
  assert.equal(smuggledDraft.status, 400);
  assert.equal(service.calls.length, 0);
});

test("service error kinds map to generic statuses without internal detail", async () => {
  const service = new StubService();
  const deps = depsFor(service);

  service.results.set("getProfile", { ok: false, error: "forbidden", message: "Request could not be verified." });
  assert.equal((await handlePortalProfileGet(makeReq("/api/portal/profile"), deps)).status, 403);

  service.results.set("getProfile", { ok: false, error: "not_found", message: "Not found." });
  assert.equal((await handlePortalProfileGet(makeReq("/api/portal/profile"), deps)).status, 404);

  service.results.set("approveTimetableEntry", { ok: false, error: "conflict", message: "That timetable slot is already taken." });
  const conflictRes = await handlePortalTimetableApprove(
    makeReq("/api/portal/timetable/approve", { method: "POST", body: { entryId: "e1" } }),
    deps,
  );
  assert.equal(conflictRes.status, 409);

  service.results.set("getResourceDownloadLink", { ok: false, error: "storage_unavailable", message: "Downloads are not available yet." });
  const dlRes = await handlePortalResourceDownloadLink(
    makeReq("/api/portal/resources/download-link", { method: "POST", body: { resourceId: "r1" } }),
    deps,
  );
  assert.equal(dlRes.status, 503);
  const dlBody = await dlRes.text();
  assert.ok(!dlBody.includes("storage.invalid"), "no signed URL material in failures");

  service.results.set("approveResource", { ok: false, error: "validation", message: "Enter a reason.", fields: { reason: "Enter a reason." } });
  const valRes = await handlePortalResourceApprove(
    makeReq("/api/portal/resources/approve", { method: "POST", body: { resourceId: "r1" } }),
    deps,
  );
  assert.equal(valRes.status, 400);

  service.throwOn = "getHome";
  const boom = await handlePortalHome(makeReq("/api/portal/home"), deps);
  assert.equal(boom.status, 500);
  const boomBody = await boom.text();
  assert.ok(!boomBody.includes("hunter2") && !boomBody.includes("postgres"));
});

test("query validation, method handling, and happy-path reads", async () => {
  const service = new StubService();
  const deps = depsFor(service);

  const badLevel = await handlePortalNotices(makeReq("/api/portal/notices?level=900L"), deps);
  assert.equal(badLevel.status, 400);

  const wrongMethod = await handlePortalHome(makeReq("/api/portal/home", { method: "POST", body: {} }), deps);
  assert.equal(wrongMethod.status, 405);

  const home = await handlePortalHome(makeReq("/api/portal/home"), deps);
  assert.equal(home.status, 200);
  assert.equal(home.headers.get("cache-control"), "no-store");
  const homeBody = (await home.json()) as { home: { weekday: string } };
  assert.equal(homeBody.home.weekday, "Monday");

  const search = await handlePortalSearch(makeReq("/api/portal/search?q=data&level=300L&page=2"), deps);
  assert.equal(search.status, 200);
  const searchCall = service.calls.find((c) => c.method === "search");
  assert.deepEqual(searchCall?.args[1], { q: "data", level: "300L", page: 2 });

  const created = await handlePortalTimetableDraftCreate(
    makeReq("/api/portal/timetable/drafts", {
      method: "POST",
      body: { dayOfWeek: 1, start: "08:00", end: "09:00", courseCode: "SEN201", courseTitle: "x", venue: "y" },
    }),
    deps,
  );
  assert.equal(created.status, 201);
});

test("rate limiting returns a generic 429 with Retry-After", async () => {
  const service = new StubService();
  const deps = depsFor(service, {
    rateLimiter: new FixedWindowRateLimiter({ limit: 1, windowMs: 60_000 }),
  });
  assert.equal((await handlePortalHome(makeReq("/api/portal/home"), deps)).status, 200);
  const second = await handlePortalHome(makeReq("/api/portal/home"), deps);
  assert.equal(second.status, 429);
  assert.ok(Number(second.headers.get("retry-after")) > 0);
  assert.equal(service.calls.length, 1);
});
