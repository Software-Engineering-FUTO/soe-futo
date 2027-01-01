-- | Copyright       | Association of Software Engineering Students (ASES) |
-- | Author          | Aboyisalive                                           |
-- | Last changed by | Aboyisalive                                           |
-- Auth core tables (spec/auth.md section 7; build plan Phase 2).
-- New migration only; 0001 and the students seed are untouched.
-- Email is TEXT + lower() unique index + lowercase CHECK instead of the
-- spec's citext: equivalent given the service normalizes to lowercase,
-- and it avoids requiring CREATE EXTENSION privilege on the target DB.
-- gen_random_uuid() is built into PostgreSQL 13+ (no pgcrypto needed).

CREATE TABLE IF NOT EXISTS users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id    INTEGER NOT NULL UNIQUE REFERENCES students (id) ON DELETE RESTRICT,
  email         TEXT NOT NULL CHECK (email = lower(email)),
  phone         TEXT,
  signup_name   TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'email_unverified'
                CHECK (status IN ('email_unverified', 'active', 'suspended')),
  role          TEXT NOT NULL DEFAULT 'student'
                CHECK (role IN ('student', 'class_rep', 'lecturer', 'dues_officer', 'admin')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  verified_at   TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_unique
  ON users (lower(email));

CREATE TABLE IF NOT EXISTS email_codes (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  purpose        TEXT NOT NULL CHECK (purpose IN ('signup_verify')),
  code_hash      TEXT NOT NULL,
  code_salt      TEXT NOT NULL,
  expires_at     TIMESTAMPTZ NOT NULL,
  attempts       INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts   INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  used_at        TIMESTAMPTZ,
  invalidated_at TIMESTAMPTZ
);

-- At most one live code per user and purpose; resend invalidates first.
CREATE UNIQUE INDEX IF NOT EXISTS email_codes_one_live_per_user
  ON email_codes (user_id, purpose)
  WHERE used_at IS NULL AND invalidated_at IS NULL;

CREATE INDEX IF NOT EXISTS email_codes_user_created_idx
  ON email_codes (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  family_id      UUID NOT NULL,
  token_hash     TEXT NOT NULL UNIQUE,
  superseded_by  UUID REFERENCES refresh_tokens (id) ON DELETE SET NULL,
  revoked_at     TIMESTAMPTZ,
  expires_at     TIMESTAMPTZ NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at   TIMESTAMPTZ,
  ip_hash        TEXT,
  user_agent_hash TEXT
);

CREATE INDEX IF NOT EXISTS refresh_tokens_user_idx
  ON refresh_tokens (user_id);
CREATE INDEX IF NOT EXISTS refresh_tokens_family_idx
  ON refresh_tokens (family_id);

CREATE TABLE IF NOT EXISTS audit_log (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor       TEXT NOT NULL,
  action      TEXT NOT NULL,
  target_type TEXT,
  target_id   TEXT,
  metadata    JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS audit_log_created_idx
  ON audit_log (created_at DESC);
CREATE INDEX IF NOT EXISTS audit_log_actor_idx
  ON audit_log (actor, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_log_action_idx
  ON audit_log (action, created_at DESC);

-- Append-only for non-owner roles; the owning role is a deployment call.
REVOKE UPDATE, DELETE ON audit_log FROM PUBLIC;

-- Class-list gate lookup: (level, reg_number).
CREATE INDEX IF NOT EXISTS students_level_reg_number_idx
  ON students (level, reg_number);
