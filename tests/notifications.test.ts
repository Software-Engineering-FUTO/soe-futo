/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Phase 9 notification tests: templates, canonical/WhatsApp share
 * helper, preference-gated enqueue, retry/backoff/dead-letter worker,
 * fail-closed behaviour without a provider, and the settings HTTP
 * handlers. In-memory store fake; no database or network.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  enqueueNotification,
  processDueJobs,
  retryDelayMs,
} from "../lib/notifications/queue.ts";
import {
  canonicalUrl,
  escapeHtml,
  renderNotificationEmail,
  whatsappShare,
} from "../lib/notifications/templates.ts";
import type { NotificationStore } from "../lib/notifications/store.ts";
import {
  DEFAULT_PREFERENCES,
  type NewNotificationJob,
  type NotificationJob,
  type NotificationPreferences,
  type RenderedEmail,
} from "../lib/notifications/types.ts";
import {
  handleAccountDelete,
  handlePreferencesGet,
  handlePreferencesUpdate,
} from "../lib/notifications/http.ts";

const ORIGIN = "https://myases.example.edu";

class FakeStore implements NotificationStore {
  jobs = new Map<string, NotificationJob>();
  prefs = new Map<string, NotificationPreferences>();
  seq = 0;

  async enqueue(job: NewNotificationJob) {
    for (const existing of this.jobs.values()) {
      if (existing.dedupeKey === job.dedupeKey) {
        return { job: existing, created: false };
      }
    }
    const stored: NotificationJob = {
      id: `job-${++this.seq}`,
      userId: job.userId,
      recipientEmail: job.recipientEmail,
      kind: job.kind,
      payload: job.payload,
      dedupeKey: job.dedupeKey,
      status: "queued",
      attempts: 0,
      maxAttempts: job.maxAttempts ?? 5,
      nextAttemptAt: job.notBefore ?? new Date(0),
      lockedAt: null,
      lastError: null,
      sentAt: null,
      createdAt: new Date(0),
    };
    this.jobs.set(stored.id, stored);
    return { job: stored, created: true };
  }
  async getPreferences(userId: string) {
    return { ...(this.prefs.get(userId) ?? DEFAULT_PREFERENCES) };
  }
  async setPreferences(userId: string, prefs: NotificationPreferences) {
    this.prefs.set(userId, { ...prefs });
    return { ...prefs };
  }
  async claimDue({ now, limit, staleBefore }: { now: Date; limit: number; staleBefore: Date }) {
    const due = [...this.jobs.values()]
      .filter(
        (j) =>
          (j.status === "queued" && j.nextAttemptAt <= now) ||
          (j.status === "sending" && j.lockedAt !== null && j.lockedAt < staleBefore),
      )
      .slice(0, limit);
    for (const job of due) {
      job.status = "sending";
      job.lockedAt = now;
    }
    return due;
  }
  async markSent(id: string, sentAt: Date) {
    const job = this.jobs.get(id)!;
    job.status = "sent";
    job.sentAt = sentAt;
    job.attempts += 1;
    job.lockedAt = null;
  }
  async markFailed({ id, error, nextAttemptAt }: { id: string; error: string; nextAttemptAt: Date | null; at: Date }) {
    const job = this.jobs.get(id)!;
    job.attempts += 1;
    job.lastError = error;
    job.lockedAt = null;
    if (nextAttemptAt) {
      job.status = "queued";
      job.nextAttemptAt = nextAttemptAt;
    } else {
      job.status = "dead";
    }
  }
  async counts() {
    const out: Record<string, number> = {};
    for (const job of this.jobs.values()) out[job.status] = (out[job.status] ?? 0) + 1;
    return out;
  }
}

function noticeJob(overrides: Partial<NewNotificationJob> = {}): NewNotificationJob {
  return {
    userId: "user-1",
    recipientEmail: "student@example.com",
    kind: "level_notice",
    payload: { title: "Lectures resume Monday", level: "200L", path: "/announcements/abc" },
    dedupeKey: "notice:abc:user-1",
    ...overrides,
  };
}

/* ---------------- templates + share helper ---------------- */

test("canonicalUrl needs APP_ORIGIN and a safe path", () => {
  assert.equal(canonicalUrl("/announcements/abc", ORIGIN), `${ORIGIN}/announcements/abc`);
  assert.equal(canonicalUrl("/announcements/abc", undefined), null);
  assert.equal(canonicalUrl("//evil.example/x", ORIGIN), null);
  assert.equal(canonicalUrl("https://evil.example/x", ORIGIN), null);
  assert.equal(canonicalUrl("/ok path", ORIGIN), null);
});

test("whatsappShare carries the canonical source link", () => {
  const share = whatsappShare({ title: "Lectures resume", path: "/announcements/abc", originValue: ORIGIN });
  assert.equal(share.hasAbsoluteLink, true);
  assert.match(share.text, /Read it on MyASES: https:\/\/myases\.example\.edu\/announcements\/abc/);
  assert.match(share.url, /^https:\/\/wa\.me\/\?text=/);
  const noOrigin = whatsappShare({ title: "Lectures resume", path: "/announcements/abc", originValue: undefined });
  assert.equal(noOrigin.hasAbsoluteLink, false);
});

test("templates render all five kinds with escaped HTML and one-line subjects", () => {
  const kinds = ["level_notice", "dues_deadline", "ballot_open", "ballot_close", "submission_status"] as const;
  for (const kind of kinds) {
    const email = renderNotificationEmail({
      kind,
      recipientEmail: "student@example.com",
      originValue: ORIGIN,
      payload: {
        title: '<script>alert(1)</script>\nInjected: header',
        level: "200L",
        whenText: "Friday 5pm",
        statusText: "Needs changes",
        path: "/portal",
      },
    });
    assert.ok(email, kind);
    assert.doesNotMatch(email.subject, /[\r\n]/);
    assert.doesNotMatch(email.html, /<script>/);
    assert.match(email.html, /&lt;script&gt;/);
    assert.match(email.text, /https:\/\/myases\.example\.edu\/portal/);
  }
  assert.equal(escapeHtml(`<a href="x">'`), "&lt;a href=&quot;x&quot;&gt;&#39;");
});

test("render fails closed without APP_ORIGIN", () => {
  const email = renderNotificationEmail({
    kind: "level_notice",
    recipientEmail: "student@example.com",
    originValue: undefined,
    payload: { title: "Hi", path: "/announcements/abc" },
  });
  assert.equal(email, null);
});

/* ---------------- enqueue ---------------- */

test("enqueue respects opt-outs and dedupe keys", async () => {
  const store = new FakeStore();
  const first = await enqueueNotification(store, noticeJob());
  assert.deepEqual(first.ok && first.created, true);
  const again = await enqueueNotification(store, noticeJob());
  assert.deepEqual(again.ok && again.created, false);
  assert.equal(store.jobs.size, 1);

  await store.setPreferences("user-1", { ...DEFAULT_PREFERENCES, levelNotices: false });
  const optedOut = await enqueueNotification(
    store,
    noticeJob({ dedupeKey: "notice:def:user-1" }),
  );
  assert.deepEqual(optedOut, { ok: false, reason: "opted_out" });

  // Ballot kinds share the ballotUpdates switch.
  await store.setPreferences("user-1", { ...DEFAULT_PREFERENCES, ballotUpdates: false });
  const ballot = await enqueueNotification(
    store,
    noticeJob({ kind: "ballot_close", dedupeKey: "ballot:1:close:user-1" }),
  );
  assert.deepEqual(ballot, { ok: false, reason: "opted_out" });
});

test("enqueue rejects invalid jobs instead of queueing them", async () => {
  const store = new FakeStore();
  for (const bad of [
    noticeJob({ recipientEmail: "Not An Email" }),
    noticeJob({ recipientEmail: "UPPER@example.com" }),
    noticeJob({ payload: { title: "x", path: "//evil.example" } }),
    noticeJob({ payload: { title: "  ", path: "/portal" } }),
    noticeJob({ dedupeKey: "" }),
  ]) {
    assert.deepEqual(await enqueueNotification(store, bad), {
      ok: false,
      reason: "invalid",
    });
  }
  assert.equal(store.jobs.size, 0);
});

/* ---------------- worker: retry / dead / fail-closed ---------------- */

test("backoff grows x5 and caps at 12h", () => {
  assert.ok(retryDelayMs(1) >= 60_000 && retryDelayMs(1) <= 72_000);
  assert.ok(retryDelayMs(2) > retryDelayMs(1));
  assert.ok(retryDelayMs(3) > retryDelayMs(2));
  assert.ok(retryDelayMs(20) <= 12 * 60 * 60_000 * 1.2);
});

test("worker sends, retries with backoff, then dead-letters", async () => {
  const store = new FakeStore();
  await enqueueNotification(store, noticeJob({ maxAttempts: 2 }));
  const sent: RenderedEmail[] = [];
  let fail = true;
  const sender = {
    async send(email: RenderedEmail) {
      if (fail) throw new Error("provider 503");
      sent.push(email);
    },
  };
  const t0 = new Date("2027-01-01T10:00:00Z");

  const r1 = await processDueJobs({ store, sender, originValue: ORIGIN, now: () => t0 });
  assert.deepEqual(r1, { configured: true, claimed: 1, sent: 0, retried: 1, dead: 0 });
  const job = [...store.jobs.values()][0];
  assert.equal(job.status, "queued");
  assert.equal(job.attempts, 1);
  assert.ok(job.nextAttemptAt.getTime() > t0.getTime());
  assert.match(job.lastError ?? "", /provider 503/);

  // Not due yet: a run before next_attempt_at claims nothing.
  const early = await processDueJobs({ store, sender, originValue: ORIGIN, now: () => t0 });
  assert.equal(early.claimed, 0);

  // Due again, still failing, attempts exhausted -> dead.
  const t1 = new Date(job.nextAttemptAt.getTime() + 1000);
  const r2 = await processDueJobs({ store, sender, originValue: ORIGIN, now: () => t1 });
  assert.deepEqual(r2, { configured: true, claimed: 1, sent: 0, retried: 0, dead: 1 });
  assert.equal(job.status, "dead");

  // A fresh job sends cleanly once the provider recovers.
  fail = false;
  await enqueueNotification(store, noticeJob({ dedupeKey: "notice:xyz:user-1" }));
  const r3 = await processDueJobs({ store, sender, originValue: ORIGIN, now: () => t1 });
  assert.equal(r3.sent, 1);
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /200L notice/);
});

test("worker without a provider claims and sends nothing (fail closed)", async () => {
  const store = new FakeStore();
  await enqueueNotification(store, noticeJob());
  const result = await processDueJobs({ store, sender: null, originValue: ORIGIN });
  assert.deepEqual(result, { configured: false, claimed: 0, sent: 0, retried: 0, dead: 0 });
  const job = [...store.jobs.values()][0];
  assert.equal(job.status, "queued");
  assert.equal(job.attempts, 0);
});

test("missing APP_ORIGIN retries then dead-letters, never sends link-less mail", async () => {
  const store = new FakeStore();
  await enqueueNotification(store, noticeJob({ maxAttempts: 1 }));
  let sends = 0;
  const sender = { async send() { sends += 1; } };
  const result = await processDueJobs({
    store,
    sender,
    originValue: undefined,
    now: () => new Date("2027-01-01T10:00:00Z"),
  });
  assert.equal(result.dead, 1);
  assert.equal(sends, 0);
  assert.match([...store.jobs.values()][0].lastError ?? "", /APP_ORIGIN/);
});

/* ---------------- settings HTTP ---------------- */

const principal = { id: "user-1", role: "student" as const, status: "active" as const };
const CSRF = "x".repeat(40);

function mutationRequest(body: unknown): Request {
  return new Request("https://myases.example.edu/api/portal/notification-preferences", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: ORIGIN,
      host: "myases.example.edu",
      cookie: `myases-csrf=${CSRF}`,
      "x-myases-csrf": CSRF,
    },
    body: JSON.stringify(body),
  });
}

test("preferences HTTP is fail-closed 503 until wired", async () => {
  const res = await handlePreferencesGet(new Request("https://x.example/"));
  assert.equal(res.status, 503);
  const del = await handleAccountDelete(mutationRequest({ confirm: "DELETE", password: "pw" }));
  assert.equal(del.status, 503);
});

test("preferences HTTP round-trips for the session user only", async () => {
  const store = new FakeStore();
  const deps = { store, getPrincipal: () => principal, allowedOrigin: ORIGIN };

  const get = await handlePreferencesGet(new Request(`${ORIGIN}/api/portal/notification-preferences`), deps);
  assert.equal(get.status, 200);
  assert.deepEqual((await get.json()).preferences, DEFAULT_PREFERENCES);

  const next = { ...DEFAULT_PREFERENCES, duesDeadlines: false };
  const post = await handlePreferencesUpdate(mutationRequest(next), deps);
  assert.equal(post.status, 200);
  assert.equal((await store.getPreferences("user-1")).duesDeadlines, false);

  // Forged identity fields are rejected, never honoured.
  const forged = await handlePreferencesUpdate(
    mutationRequest({ ...next, userId: "user-2", role: "admin" }),
    deps,
  );
  assert.equal(forged.status, 400);

  // No CSRF token -> forbidden.
  const noCsrf = new Request(`${ORIGIN}/api/portal/notification-preferences`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, host: "myases.example.edu" },
    body: JSON.stringify(next),
  });
  assert.equal((await handlePreferencesUpdate(noCsrf, deps)).status, 403);

  // Anonymous -> 401.
  const anon = await handlePreferencesGet(new Request(`${ORIGIN}/x`), {
    store,
    getPrincipal: () => null,
    allowedOrigin: ORIGIN,
  });
  assert.equal(anon.status, 401);
});

test("delete HTTP requires confirm + correct password", async () => {
  let anonymised = "";
  const deps = {
    deletionStore: {
      async isDeletable() { return true; },
      async anonymise(userId: string) { anonymised = userId; },
    },
    verifyPassword: async (_id: string, pw: string) => pw === "correct horse",
    getPrincipal: () => principal,
    allowedOrigin: ORIGIN,
  };

  const wrongConfirm = await handleAccountDelete(
    mutationRequest({ confirm: "delete", password: "correct horse" }),
    deps,
  );
  assert.equal(wrongConfirm.status, 400);
  assert.equal(anonymised, "");

  const wrongPassword = await handleAccountDelete(
    mutationRequest({ confirm: "DELETE", password: "nope" }),
    deps,
  );
  assert.equal(wrongPassword.status, 403);
  assert.equal(anonymised, "");

  const ok = await handleAccountDelete(
    mutationRequest({ confirm: "DELETE", password: "correct horse" }),
    deps,
  );
  assert.equal(ok.status, 200);
  assert.equal(anonymised, "user-1");
});
