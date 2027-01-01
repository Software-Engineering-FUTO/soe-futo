/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Right-to-delete flow (Phase 10; NDPA 2023 right to erasure).
 *
 * Deletion anonymises the account in place in ONE transaction:
 * - users row: email replaced with a non-deliverable tombstone, phone
 *   and signup name cleared, password hash replaced with an unusable
 *   marker, status suspended, deleted_at stamped. The row itself stays
 *   because content tables reference it (resources.uploader_id is
 *   ON DELETE RESTRICT) and the audit trail must remain attributable
 *   to a stable id that no longer identifies a person.
 * - Hard-deleted: refresh tokens (all sessions die), email codes,
 *   profile, notice read states, notification preferences and every
 *   queued/sent notification job (they hold an email snapshot).
 * - Kept, deliberately: the class-list `students` row (a department
 *   record, not account data — removing it is a department decision),
 *   content the user published for the department (notices/resources,
 *   now attributed to a deleted account), and audit_log entries (actor
 *   is the opaque user id; metadata is already PII-sanitized).
 * - Future tables (dues, ballots, submissions — Phases 6-8) MUST add
 *   their rows to this transaction when they land; ballots are
 *   anonymous by design and stay, participation rows must be deleted.
 *   See docs/pilot-hardening.md.
 *
 * The user must confirm with their password (checked by the caller via
 * the auth core before invoking this) — a stolen session alone cannot
 * delete an account. Deleting twice is an idempotent no-op.
 */

import { recordAudit, type AuditSink } from "../security/audit.ts";
import type { SqlExecutor } from "../auth/postgres-store.ts";

export interface AccountDeletionStore {
  /** True when the account exists and is not already deleted. */
  isDeletable(userId: string): Promise<boolean>;
  /** Run the anonymisation transaction. Throws => nothing changed. */
  anonymise(userId: string, at: Date): Promise<void>;
}

export type DeleteAccountResult =
  | { ok: true; alreadyDeleted: boolean }
  | { ok: false; error: "not_found" };

export async function deleteAccount(input: {
  store: AccountDeletionStore;
  userId: string;
  auditSink?: AuditSink;
  now?: () => Date;
}): Promise<DeleteAccountResult> {
  if (!input.userId) return { ok: false, error: "not_found" };
  const deletable = await input.store.isDeletable(input.userId);
  if (!deletable) {
    // Unknown id and already-deleted look the same to the caller:
    // deletion must not become an account-existence oracle.
    return { ok: true, alreadyDeleted: true };
  }
  const at = input.now?.() ?? new Date();
  await input.store.anonymise(input.userId, at);
  if (input.auditSink) {
    await recordAudit(input.auditSink, {
      actor: input.userId,
      action: "account.deleted",
      targetType: "user",
      targetId: input.userId,
      metadata: {},
      at,
    });
  }
  return { ok: true, alreadyDeleted: false };
}

/** Tombstone email: unique per user, non-deliverable, carries no PII. */
export function tombstoneEmail(userId: string): string {
  return `deleted+${userId}@invalid.myases.local`;
}

export function createPostgresAccountDeletionStore(
  db: SqlExecutor,
): AccountDeletionStore {
  return {
    async isDeletable(userId: string) {
      const rows = await db.query<Record<string, unknown>>(
        `SELECT id FROM users WHERE id = $1 AND deleted_at IS NULL`,
        [userId],
      );
      return rows.length > 0;
    },

    async anonymise(userId: string, at: Date) {
      await db.transaction(async (tx) => {
        // Sessions and codes first: even if a later step fails and the
        // transaction rolls back, nothing here commits partially.
        await tx.query(`DELETE FROM refresh_tokens WHERE user_id = $1`, [userId]);
        await tx.query(`DELETE FROM email_codes WHERE user_id = $1`, [userId]);
        await tx.query(`DELETE FROM user_profiles WHERE user_id = $1`, [userId]);
        await tx.query(`DELETE FROM notice_reads WHERE user_id = $1`, [userId]);
        await tx.query(
          `DELETE FROM notification_preferences WHERE user_id = $1`,
          [userId],
        );
        await tx.query(`DELETE FROM notification_jobs WHERE user_id = $1`, [
          userId,
        ]);
        await tx.query(
          `UPDATE users SET
             email = $2,
             phone = NULL,
             signup_name = 'Deleted user',
             password_hash = 'deleted-account-no-login',
             status = 'suspended',
             deleted_at = $3,
             updated_at = $3
           WHERE id = $1 AND deleted_at IS NULL`,
          [userId, tombstoneEmail(userId), at],
        );
      });
    },
  };
}
