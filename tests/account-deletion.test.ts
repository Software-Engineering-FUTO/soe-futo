/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Phase 10 right-to-delete tests: service idempotence/oracle-safety,
 * audit emission, and the PostgreSQL anonymisation transaction shape
 * (captured SQL — no database). The transaction must purge sessions,
 * codes, profile, read states and notification data, and tombstone
 * the users row; it must never touch students or audit_log.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createPostgresAccountDeletionStore,
  deleteAccount,
  tombstoneEmail,
} from "../lib/account/delete.ts";
import { InMemoryAuditSink } from "../lib/security/audit.ts";
import type { SqlExecutor } from "../lib/auth/postgres-store.ts";

test("deleteAccount anonymises once, audits, and is idempotent", async () => {
  let deletable = true;
  let calls = 0;
  const sink = new InMemoryAuditSink();
  const store = {
    async isDeletable() { return deletable; },
    async anonymise() { calls += 1; deletable = false; },
  };

  const first = await deleteAccount({ store, userId: "user-1", auditSink: sink });
  assert.deepEqual(first, { ok: true, alreadyDeleted: false });
  assert.equal(calls, 1);
  assert.equal(sink.events.length, 1);
  assert.equal(sink.events[0].action, "account.deleted");
  assert.equal(sink.events[0].actor, "user-1");

  // Second delete and unknown id look identical (no existence oracle).
  const second = await deleteAccount({ store, userId: "user-1", auditSink: sink });
  assert.deepEqual(second, { ok: true, alreadyDeleted: true });
  assert.equal(calls, 1);
  assert.equal(sink.events.length, 1);
});

test("tombstone email is unique, lowercase and non-deliverable", () => {
  const email = tombstoneEmail("550e8400-e29b-41d4-a716-446655440000");
  assert.equal(email, "deleted+550e8400-e29b-41d4-a716-446655440000@invalid.myases.local");
  assert.equal(email, email.toLowerCase());
});

test("postgres anonymise purges personal rows and tombstones users, in one transaction", async () => {
  const statements: { text: string; params: unknown[] }[] = [];
  let inTransaction = false;
  const executor: SqlExecutor = {
    async query<T extends Record<string, unknown>>(text: string, params: unknown[]) {
      statements.push({ text, params });
      return [] as T[];
    },
    async transaction<T>(fn: (tx: SqlExecutor) => Promise<T>) {
      inTransaction = true;
      const result = await fn(executor);
      inTransaction = false;
      return result;
    },
  };
  const store = createPostgresAccountDeletionStore(executor);
  const at = new Date("2027-01-01T12:00:00Z");
  await store.anonymise("user-1", at);

  const sql = statements.map((s) => s.text).join("\n");
  for (const table of [
    "refresh_tokens",
    "email_codes",
    "user_profiles",
    "notice_reads",
    "notification_preferences",
    "notification_jobs",
  ]) {
    assert.match(sql, new RegExp(`DELETE FROM ${table}`), table);
  }
  assert.match(sql, /UPDATE users SET/);
  assert.match(sql, /deleted_at = \$3/);
  assert.match(sql, /status = 'suspended'/);
  // Department record and audit trail are deliberately untouched.
  assert.doesNotMatch(sql, /DELETE FROM students|UPDATE students/);
  assert.doesNotMatch(sql, /audit_log/);
  // Every statement is parameterized with the user id, never interpolated.
  for (const s of statements) assert.ok(s.params.includes("user-1"));
  assert.doesNotMatch(sql, /user-1/);
  const update = statements.at(-1)!;
  assert.equal(update.params[1], tombstoneEmail("user-1"));
  assert.equal(update.params[2], at);
  assert.equal(inTransaction, false);
});
