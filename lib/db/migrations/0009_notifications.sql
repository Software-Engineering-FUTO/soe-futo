-- | Copyright       | Association of Software Engineering Students (ASES) |
-- | Author          | Aboyisalive                                           |
-- | Last changed by | Aboyisalive                                           |
-- Notifications (Phase 9 / FR-10) + right-to-delete support (Phase 10).
-- New migration only; 0001-0004 untouched. Numbering: 0005/0006 are the
-- Phase 5/6 slice and 0007/0008 the Phase 7/8 slice, built in parallel
-- worktrees; this slice owns 0009 so the branches merge without renumbering.
--
-- Queue rules, enforced again in lib/notifications:
-- - A job is one email to one user. Fan-out (e.g. a level notice) inserts
--   one row per recipient so preferences, retries and deletion stay per-user.
-- - dedupe_key is unique: enqueueing the same event for the same user
--   twice is a no-op (ON CONFLICT DO NOTHING), never a duplicate email.
-- - payload holds template variables only (titles, dates, canonical path).
--   Never passwords, codes, tokens, reg numbers or evidence file keys.
-- - recipient_email is a snapshot taken at enqueue time so an address
--   change mid-queue cannot redirect an already-queued notice; the
--   right-to-delete flow purges queued rows, so the snapshot cannot
--   outlive the account.
-- - status flow: queued -> sending -> sent | queued (retry, backoff in
--   next_attempt_at) -> dead (attempts exhausted; kept for admin review,
--   never auto-retried). Workers claim with FOR UPDATE SKIP LOCKED.
-- Timestamps are UTC (TIMESTAMPTZ); display converts to Africa/Lagos.

CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id            UUID PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  level_notices      BOOLEAN NOT NULL DEFAULT TRUE,
  dues_deadlines     BOOLEAN NOT NULL DEFAULT TRUE,
  ballot_updates     BOOLEAN NOT NULL DEFAULT TRUE,
  submission_updates BOOLEAN NOT NULL DEFAULT TRUE,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notification_jobs (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  recipient_email TEXT NOT NULL CHECK (recipient_email = lower(recipient_email)
                                       AND char_length(recipient_email) <= 320),
  kind            TEXT NOT NULL
                  CHECK (kind IN ('level_notice', 'dues_deadline',
                                  'ballot_open', 'ballot_close',
                                  'submission_status')),
  payload         JSONB NOT NULL DEFAULT '{}'::jsonb
                  CHECK (jsonb_typeof(payload) = 'object'),
  dedupe_key      TEXT NOT NULL CHECK (btrim(dedupe_key) <> ''
                                      AND char_length(dedupe_key) <= 200),
  status          TEXT NOT NULL DEFAULT 'queued'
                  CHECK (status IN ('queued', 'sending', 'sent', 'dead')),
  attempts        INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts    INTEGER NOT NULL DEFAULT 5
                  CHECK (max_attempts BETWEEN 1 AND 10),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_at       TIMESTAMPTZ,
  last_error      TEXT CHECK (last_error IS NULL
                              OR char_length(last_error) <= 500),
  sent_at         TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (status <> 'sent' OR sent_at IS NOT NULL),
  CHECK (status <> 'sending' OR locked_at IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS notification_jobs_dedupe_unique
  ON notification_jobs (dedupe_key);
-- Worker claim scan: due queued jobs, oldest first.
CREATE INDEX IF NOT EXISTS notification_jobs_due_idx
  ON notification_jobs (next_attempt_at, created_at, id)
  WHERE status = 'queued';
-- Stale-lock recovery scan (worker died mid-send).
CREATE INDEX IF NOT EXISTS notification_jobs_sending_idx
  ON notification_jobs (locked_at)
  WHERE status = 'sending';
CREATE INDEX IF NOT EXISTS notification_jobs_user_idx
  ON notification_jobs (user_id, created_at DESC);

-- Right-to-delete (Phase 10): deletion anonymises the users row in place
-- (see lib/account/delete.ts) because content tables reference it with
-- ON DELETE RESTRICT/SET NULL and the audit trail must stay attributable
-- to a stable, non-identifying id. deleted_at is the tombstone stamp;
-- a second delete request is an idempotent no-op.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS users_deleted_idx
  ON users (deleted_at) WHERE deleted_at IS NOT NULL;
