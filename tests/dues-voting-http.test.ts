/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Phase 7/8 HTTP layer tests: handlers driven directly with Fetch
 * Requests, a stub service, and an injected principal. No Next
 * server, no database. Fixtures are obviously fake.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  handleBallotCast,
  handleDuesPaymentSubmit,
  handleDuesReconciliationExport,
  handleDuesSummary,
  handleElectionResultsExport,
  type DuesVotingHttpDeps,
} from "../lib/dues-voting/http.ts";
import type {
  DuesVotingService,
  ModuleResult,
} from "../lib/dues-voting/types.ts";
import { CSRF_COOKIE, CSRF_HEADER } from "../lib/security/csrf.ts";
import { FixedWindowRateLimiter } from "../lib/security/rate-limit.ts";
import type { Principal } from "../lib/security/roles.ts";

const CSRF_TOKEN = "fake-csrf-token-that-is-long-enough-123456";
const PRINCIPAL: Principal = {
  id: "fake-user-1",
  role: "student",
  status: "active",
  level: "200L",
};

class StubService {
  calls: { method: string; args: unknown[] }[] = [];
  private record<T>(method: string, args: unknown[], fallback: T) {
    this.calls.push({ method, args });
    return Promise.resolve({ ok: true, value: fallback } as ModuleResult<T>);
  }
  getDuesSummary = (p: Principal | null) =>
    this.record("getDuesSummary", [p], { source: "database", items: [] });
  submitPayment = (p: Principal | null, input: unknown) =>
    this.record("submitPayment", [p, input], { id: "fake-payment", status: "pending" });
  castBallot = (p: Principal | null, input: unknown) =>
    this.record("castBallot", [p, input], {
      electionId: "fake-election",
      officesCast: 1,
      alreadyRecorded: false,
    });
  exportReconciliationCsv = (p: Principal | null) =>
    this.record("exportReconciliationCsv", [p], {
      filename: "myases-dues-reconciliation.csv",
      csv: "a,b\r\n1,2\r\n",
    });
  exportResultsCsv = (p: Principal | null, id: string) =>
    this.record("exportResultsCsv", [p, id], {
      filename: "myases-election-results.csv",
      csv: "office,candidate,votes\r\n",
    });
}

function depsFor(
  service: StubService | null,
  extra: Partial<DuesVotingHttpDeps> = {},
): DuesVotingHttpDeps {
  return {
    getService: () => service as unknown as DuesVotingService | null,
    getPrincipal: () => PRINCIPAL,
    allowedOrigin: null,
    rateLimiter: new FixedWindowRateLimiter({ limit: 1000, windowMs: 60_000 }),
    ...extra,
  };
}

interface ReqOptions {
  method?: string;
  body?: unknown;
  csrf?: boolean;
  origin?: string | null;
}

function makeReq(path: string, opts: ReqOptions = {}): Request {
  const headers = new Headers();
  const origin = opts.origin === undefined ? "https://soe.example" : opts.origin;
  if (origin !== null) headers.set("origin", origin);
  headers.set("host", "soe.example");
  if (opts.method === "POST" && opts.csrf !== false) {
    headers.set("cookie", `${CSRF_COOKIE}=${CSRF_TOKEN}`);
    headers.set(CSRF_HEADER, CSRF_TOKEN);
  }
  const hasBody = opts.body !== undefined;
  if (hasBody) headers.set("content-type", "application/json");
  return new Request(`http://soe.example${path}`, {
    method: opts.method ?? "GET",
    headers,
    ...(hasBody ? { body: JSON.stringify(opts.body) } : {}),
  });
}

const ELECTION_ID = "00000000-0000-4000-8000-000000000101";
const OFFICE_ID = "00000000-0000-4000-8000-000000000102";
const CANDIDATE_ID = "00000000-0000-4000-8000-000000000103";
const ITEM_ID = "00000000-0000-4000-8000-000000000104";

test("http: unavailable service answers generic 503 (fail closed)", async () => {
  const res = await handleDuesSummary(
    makeReq("/api/portal/dues/summary"),
    depsFor(null),
  );
  assert.equal(res.status, 503);
  const body = (await res.json()) as { error: string };
  assert.equal(body.error, "service_unavailable");
  assert.equal(res.headers.get("cache-control"), "no-store");
});

test("http: unauthenticated answers 401", async () => {
  const res = await handleDuesSummary(
    makeReq("/api/portal/dues/summary"),
    depsFor(new StubService(), { getPrincipal: () => null }),
  );
  assert.equal(res.status, 401);
});

test("http: mutations require same-origin and CSRF", async () => {
  const service = new StubService();
  const noCsrf = await handleDuesPaymentSubmit(
    makeReq("/api/portal/dues/payments/submit", {
      method: "POST",
      csrf: false,
      body: { duesItemId: ITEM_ID, amountKobo: 100, reference: "FAKE-REF-1" },
    }),
    depsFor(service),
  );
  assert.equal(noCsrf.status, 403);

  const crossOrigin = await handleDuesPaymentSubmit(
    makeReq("/api/portal/dues/payments/submit", {
      method: "POST",
      origin: "https://evil.example",
      body: { duesItemId: ITEM_ID, amountKobo: 100, reference: "FAKE-REF-1" },
    }),
    depsFor(service),
  );
  assert.equal(crossOrigin.status, 403);
  assert.equal(service.calls.length, 0);
});

test("http: forged role/level/status fields are rejected as unknown", async () => {
  const service = new StubService();
  const res = await handleDuesPaymentSubmit(
    makeReq("/api/portal/dues/payments/submit", {
      method: "POST",
      body: {
        duesItemId: ITEM_ID,
        amountKobo: 100,
        reference: "FAKE-REF-1",
        role: "admin",
        status: "confirmed",
      },
    }),
    depsFor(service),
  );
  assert.equal(res.status, 400);
  assert.equal(service.calls.length, 0);
});

test("http: ballot cast passes choices and idempotency key only", async () => {
  const service = new StubService();
  const res = await handleBallotCast(
    makeReq("/api/portal/voting/cast", {
      method: "POST",
      body: {
        electionId: ELECTION_ID,
        choices: [{ officeId: OFFICE_ID, candidateId: CANDIDATE_ID }],
        idempotencyKey: "fake-idempotency-key-0001",
      },
    }),
    depsFor(service),
  );
  assert.equal(res.status, 201);
  const body = (await res.json()) as { ballot: { officesCast: number } };
  assert.equal(body.ballot.officesCast, 1);
  assert.equal(service.calls[0].method, "castBallot");

  const smuggled = await handleBallotCast(
    makeReq("/api/portal/voting/cast", {
      method: "POST",
      body: {
        electionId: ELECTION_ID,
        choices: [
          { officeId: OFFICE_ID, candidateId: CANDIDATE_ID, voterId: "fake-user-2" },
        ],
        idempotencyKey: "fake-idempotency-key-0001",
      },
    }),
    depsFor(service),
  );
  assert.equal(smuggled.status, 400);
});

test("http: CSV exports are attachments with no-store", async () => {
  const service = new StubService();
  const recon = await handleDuesReconciliationExport(
    makeReq("/api/portal/dues/reconciliation/export"),
    depsFor(service),
  );
  assert.equal(recon.status, 200);
  assert.match(recon.headers.get("content-type") ?? "", /text\/csv/);
  assert.match(
    recon.headers.get("content-disposition") ?? "",
    /myases-dues-reconciliation\.csv/,
  );
  assert.equal(recon.headers.get("cache-control"), "no-store");

  const results = await handleElectionResultsExport(
    makeReq(`/api/portal/voting/results/export?id=${ELECTION_ID}`),
    depsFor(service),
  );
  assert.equal(results.status, 200);
  assert.match(
    results.headers.get("content-disposition") ?? "",
    /myases-election-results\.csv/,
  );
});
