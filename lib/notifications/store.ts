/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Storage contract for the notification queue (migration 0009).
 * The PostgreSQL adapter is postgres-store.ts; tests use an in-memory
 * fake. Claim semantics matter: `claimDue` must atomically move jobs
 * queued -> sending so two workers (cron + manual run) can never send
 * the same job twice.
 */

import type {
  NewNotificationJob,
  NotificationJob,
  NotificationPreferences,
} from "./types.ts";

export interface NotificationStore {
  /** Insert, or return the existing job when dedupeKey already exists. */
  enqueue(job: NewNotificationJob): Promise<{ job: NotificationJob; created: boolean }>;
  /** Preferences for a user; defaults when no row exists yet. */
  getPreferences(userId: string): Promise<NotificationPreferences>;
  setPreferences(
    userId: string,
    prefs: NotificationPreferences,
  ): Promise<NotificationPreferences>;
  /**
   * Atomically claim up to `limit` due jobs (status queued,
   * next_attempt_at <= now), oldest first, marking them sending with
   * locked_at = now. Also reclaims jobs stuck in sending since before
   * `staleBefore` (a worker died mid-send) back into the claim.
   */
  claimDue(input: {
    now: Date;
    limit: number;
    staleBefore: Date;
  }): Promise<NotificationJob[]>;
  markSent(id: string, sentAt: Date): Promise<void>;
  /** Back to queued with a future next_attempt_at, or dead when exhausted. */
  markFailed(input: {
    id: string;
    error: string;
    nextAttemptAt: Date | null; // null = dead, no further retries
    at: Date;
  }): Promise<void>;
  /** Counts by status, for the admin/pilot health view. */
  counts(): Promise<Record<string, number>>;
}
