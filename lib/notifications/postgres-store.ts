/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * PostgreSQL adapter for the notification queue (migration 0009).
 * Driver-agnostic like lib/auth/postgres-store.ts: the caller supplies
 * a SqlExecutor from whichever driver the deployment settles on. Every
 * statement is parameterized. Nothing here opens a connection or reads
 * DATABASE_URL — factory.ts stays fail-closed until a real executor
 * and email sender are wired in.
 */

import type { SqlExecutor } from "../auth/postgres-store.ts";
import type { NotificationStore } from "./store.ts";
import {
  DEFAULT_PREFERENCES,
  type NewNotificationJob,
  type NotificationJob,
  type NotificationKind,
  type NotificationPayload,
  type NotificationPreferences,
} from "./types.ts";

type Row = Record<string, unknown>;

function asDate(value: unknown): Date {
  return value instanceof Date ? value : new Date(String(value));
}
function asNullableDate(value: unknown): Date | null {
  return value === null || value === undefined ? null : asDate(value);
}

function mapJob(row: Row): NotificationJob {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    recipientEmail: String(row.recipient_email),
    kind: String(row.kind) as NotificationKind,
    payload: (typeof row.payload === "string"
      ? JSON.parse(row.payload)
      : row.payload) as NotificationPayload,
    dedupeKey: String(row.dedupe_key),
    status: String(row.status) as NotificationJob["status"],
    attempts: Number(row.attempts),
    maxAttempts: Number(row.max_attempts),
    nextAttemptAt: asDate(row.next_attempt_at),
    lockedAt: asNullableDate(row.locked_at),
    lastError: row.last_error == null ? null : String(row.last_error),
    sentAt: asNullableDate(row.sent_at),
    createdAt: asDate(row.created_at),
  };
}

const JOB_COLUMNS =
  "id, user_id, recipient_email, kind, payload, dedupe_key, status, attempts, max_attempts, next_attempt_at, locked_at, last_error, sent_at, created_at";

export function createPostgresNotificationStore(
  db: SqlExecutor,
): NotificationStore {
  return {
    async enqueue(job: NewNotificationJob) {
      const inserted = await db.query<Row>(
        `INSERT INTO notification_jobs
           (user_id, recipient_email, kind, payload, dedupe_key, max_attempts, next_attempt_at)
         VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7)
         ON CONFLICT (dedupe_key) DO NOTHING
         RETURNING ${JOB_COLUMNS}`,
        [
          job.userId,
          job.recipientEmail,
          job.kind,
          JSON.stringify(job.payload),
          job.dedupeKey,
          job.maxAttempts ?? 5,
          job.notBefore ?? new Date(),
        ],
      );
      if (inserted[0]) return { job: mapJob(inserted[0]), created: true };
      const existing = await db.query<Row>(
        `SELECT ${JOB_COLUMNS} FROM notification_jobs WHERE dedupe_key = $1`,
        [job.dedupeKey],
      );
      if (!existing[0]) throw new Error("notification enqueue conflict vanished");
      return { job: mapJob(existing[0]), created: false };
    },

    async getPreferences(userId: string) {
      const rows = await db.query<Row>(
        `SELECT level_notices, dues_deadlines, ballot_updates, submission_updates
           FROM notification_preferences WHERE user_id = $1`,
        [userId],
      );
      if (!rows[0]) return { ...DEFAULT_PREFERENCES };
      return {
        levelNotices: Boolean(rows[0].level_notices),
        duesDeadlines: Boolean(rows[0].dues_deadlines),
        ballotUpdates: Boolean(rows[0].ballot_updates),
        submissionUpdates: Boolean(rows[0].submission_updates),
      };
    },

    async setPreferences(userId: string, prefs: NotificationPreferences) {
      await db.query(
        `INSERT INTO notification_preferences
           (user_id, level_notices, dues_deadlines, ballot_updates, submission_updates)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (user_id) DO UPDATE SET
           level_notices = EXCLUDED.level_notices,
           dues_deadlines = EXCLUDED.dues_deadlines,
           ballot_updates = EXCLUDED.ballot_updates,
           submission_updates = EXCLUDED.submission_updates,
           updated_at = NOW()`,
        [
          userId,
          prefs.levelNotices,
          prefs.duesDeadlines,
          prefs.ballotUpdates,
          prefs.submissionUpdates,
        ],
      );
      return { ...prefs };
    },

    async claimDue({ now, limit, staleBefore }) {
      // One statement, SKIP LOCKED: concurrent workers claim disjoint
      // sets. Stale sending rows (worker died) re-enter the claim;
      // their attempt count is untouched until the retry resolves.
      const rows = await db.query<Row>(
        `UPDATE notification_jobs SET status = 'sending', locked_at = $1, updated_at = $1
          WHERE id IN (
            SELECT id FROM notification_jobs
             WHERE (status = 'queued' AND next_attempt_at <= $1)
                OR (status = 'sending' AND locked_at < $2)
             ORDER BY next_attempt_at, created_at, id
             LIMIT $3
             FOR UPDATE SKIP LOCKED
          )
          RETURNING ${JOB_COLUMNS}`,
        [now, staleBefore, limit],
      );
      return rows.map(mapJob);
    },

    async markSent(id: string, sentAt: Date) {
      await db.query(
        `UPDATE notification_jobs
            SET status = 'sent', sent_at = $2, locked_at = NULL,
                attempts = attempts + 1, last_error = NULL, updated_at = $2
          WHERE id = $1 AND status = 'sending'`,
        [id, sentAt],
      );
    },

    async markFailed({ id, error, nextAttemptAt, at }) {
      await db.query(
        `UPDATE notification_jobs
            SET status = $3, attempts = attempts + 1, last_error = $4,
                next_attempt_at = COALESCE($5, next_attempt_at),
                locked_at = NULL, updated_at = $2
          WHERE id = $1 AND status = 'sending'`,
        [id, at, nextAttemptAt ? "queued" : "dead", error, nextAttemptAt],
      );
    },

    async counts() {
      const rows = await db.query<Row>(
        `SELECT status, COUNT(*)::int AS n FROM notification_jobs GROUP BY status`,
        [],
      );
      const out: Record<string, number> = {
        queued: 0,
        sending: 0,
        sent: 0,
        dead: 0,
      };
      for (const row of rows) out[String(row.status)] = Number(row.n);
      return out;
    },
  };
}
