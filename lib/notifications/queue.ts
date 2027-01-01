/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Notification queue logic (Phase 9 / FR-10): preference-gated enqueue
 * plus a retrying worker step driven by Cron Triggers.
 *
 * Fail-closed rules:
 * - No sender wired (no email provider) => processDueJobs sends nothing
 *   and claims nothing; jobs stay queued and visible in counts(). It
 *   never marks a job sent that was not handed to a provider.
 * - No APP_ORIGIN => render returns null => the job is rescheduled
 *   without burning an attempt? No: it counts as a failed attempt with
 *   a clear last_error, so a permanently misconfigured deployment ends
 *   in dead-letter review instead of retrying forever in silence. The
 *   backoff is long enough (hours by attempt 4) to fix config first.
 * - A recipient who opted out of the kind is never enqueued.
 *
 * Retry policy: exponential backoff 1m, 5m, 25m, ~2h, ~10h (x5, capped
 * at 12h) with deterministic jitter from the job id, so a provider
 * outage does not make every job retry in the same second. Default
 * maxAttempts is 5 (migration default); after that the job is dead.
 */

import { recordAudit, type AuditSink } from "../security/audit.ts";
import { renderNotificationEmail, isSafeCanonicalPath } from "./templates.ts";
import type { NotificationStore } from "./store.ts";
import {
  PREFERENCE_FOR_KIND,
  isNotificationKind,
  type NewNotificationJob,
  type NotificationJob,
  type NotificationSender,
} from "./types.ts";

export const DEFAULT_MAX_ATTEMPTS = 5;
const BASE_DELAY_MS = 60_000;
const MAX_DELAY_MS = 12 * 60 * 60_000;
/** A sending lock older than this is assumed abandoned and reclaimed. */
export const STALE_LOCK_MS = 15 * 60_000;

/** Delay before retry number `attempt` (1-based: after the 1st failure). */
export function retryDelayMs(attempt: number, jobId = ""): number {
  const exp = BASE_DELAY_MS * 5 ** Math.max(0, attempt - 1);
  const capped = Math.min(exp, MAX_DELAY_MS);
  // Deterministic jitter 0-20% from the job id: stable in tests,
  // spread out in production.
  let hash = 0;
  for (const ch of jobId) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const jitter = capped * ((hash % 21) / 100);
  return Math.round(capped + jitter);
}

export type EnqueueResult =
  | { ok: true; created: boolean; jobId: string }
  | { ok: false; reason: "opted_out" | "invalid" };

function isValidNewJob(job: NewNotificationJob): boolean {
  return (
    Boolean(job.userId) &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(job.recipientEmail) &&
    job.recipientEmail === job.recipientEmail.toLowerCase() &&
    isNotificationKind(job.kind) &&
    Boolean(job.dedupeKey?.trim()) &&
    job.dedupeKey.length <= 200 &&
    Boolean(job.payload?.title?.trim()) &&
    isSafeCanonicalPath(job.payload?.path)
  );
}

/**
 * Enqueue one notification if the recipient wants this kind.
 * Invalid input is rejected, never queued half-formed. Producers call
 * this per recipient; a level-notice fan-out is the producer's loop.
 */
export async function enqueueNotification(
  store: NotificationStore,
  job: NewNotificationJob,
): Promise<EnqueueResult> {
  if (!isValidNewJob(job)) return { ok: false, reason: "invalid" };
  const prefs = await store.getPreferences(job.userId);
  if (!prefs[PREFERENCE_FOR_KIND[job.kind]]) {
    return { ok: false, reason: "opted_out" };
  }
  const { job: stored, created } = await store.enqueue({
    ...job,
    maxAttempts: job.maxAttempts ?? DEFAULT_MAX_ATTEMPTS,
  });
  return { ok: true, created, jobId: stored.id };
}

export interface ProcessResult {
  /** false when no sender is wired: nothing was claimed or sent. */
  configured: boolean;
  claimed: number;
  sent: number;
  retried: number;
  dead: number;
}

export interface ProcessDeps {
  store: NotificationStore;
  /** Null = no email provider wired yet (fail closed, see header). */
  sender: NotificationSender | null;
  originValue?: string;
  auditSink?: AuditSink;
  now?: () => Date;
  /** Jobs per run; cron runs every 15 minutes, keep batches modest. */
  batchSize?: number;
}

/**
 * One worker step: claim due jobs and try to send each. A failure on
 * one job never blocks the rest of the batch. Safe to run concurrently
 * (claim is atomic in the store) and safe to run with no provider.
 */
export async function processDueJobs(deps: ProcessDeps): Promise<ProcessResult> {
  if (!deps.sender) {
    return { configured: false, claimed: 0, sent: 0, retried: 0, dead: 0 };
  }
  const now = deps.now?.() ?? new Date();
  const jobs = await deps.store.claimDue({
    now,
    limit: deps.batchSize ?? 50,
    staleBefore: new Date(now.getTime() - STALE_LOCK_MS),
  });

  let sent = 0;
  let retried = 0;
  let dead = 0;
  for (const job of jobs) {
    const outcome = await attemptSend(deps, job, now);
    if (outcome === "sent") sent += 1;
    else if (outcome === "dead") dead += 1;
    else retried += 1;
  }
  return { configured: true, claimed: jobs.length, sent, retried, dead };
}

async function attemptSend(
  deps: ProcessDeps,
  job: NotificationJob,
  now: Date,
): Promise<"sent" | "retried" | "dead"> {
  const attempt = job.attempts + 1;
  try {
    const email = renderNotificationEmail({
      kind: job.kind,
      payload: job.payload,
      recipientEmail: job.recipientEmail,
      originValue: deps.originValue,
    });
    if (!email) {
      throw new Error("APP_ORIGIN is not configured; cannot build canonical link");
    }
    await (deps.sender as NotificationSender).send(email);
    await deps.store.markSent(job.id, now);
    if (deps.auditSink) {
      await recordAudit(
        deps.auditSink,
        {
          actor: "system",
          action: "notification.sent",
          targetType: "notification_job",
          targetId: job.id,
          metadata: { kind: job.kind, attempts: attempt },
        },
        { bestEffort: true },
      );
    }
    return "sent";
  } catch (error) {
    const message = (error instanceof Error ? error.message : "send failed").slice(0, 500);
    const exhausted = attempt >= job.maxAttempts;
    await deps.store.markFailed({
      id: job.id,
      error: message,
      nextAttemptAt: exhausted
        ? null
        : new Date(now.getTime() + retryDelayMs(attempt, job.id)),
      at: now,
    });
    if (deps.auditSink) {
      await recordAudit(
        deps.auditSink,
        {
          actor: "system",
          action: exhausted ? "notification.dead" : "notification.retry",
          targetType: "notification_job",
          targetId: job.id,
          metadata: { kind: job.kind, attempts: attempt },
        },
        { bestEffort: true },
      );
    }
    return exhausted ? "dead" : "retried";
  }
}
