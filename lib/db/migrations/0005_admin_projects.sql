-- | Copyright       | Association of Software Engineering Students (ASES) |
-- | Author          | Aboyisalive                                           |
-- | Last changed by | Aboyisalive                                           |
-- Admin/moderation + projects/SIWES/events (build plan Phase 5 FR-9 and
-- Phase 6 FR-8). New migration only; 0001-0004 and the students seed are
-- untouched. Voting (Phase 8) and dues payments (Phase 7) are NOT built
-- here: elections/dues_items are admin-managed shells only, with no
-- ballots and no payment rows.
--
-- Provisioning: staff/rep/admin accounts are created by an admin outside
-- student signup (plan decision 6), so users.student_id becomes nullable.
-- Student signup still always links a class-list row (service-enforced);
-- the unique index still guarantees one account per class-list row.
-- Soft-delete (deleted_at) on accounts/content gives the Phase 5 restore
-- path. Timestamps are UTC (TIMESTAMPTZ), displayed in Africa/Lagos.

ALTER TABLE users ALTER COLUMN student_id DROP NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS display_name TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS provisioned_by UUID
  REFERENCES users (id) ON DELETE SET NULL;
-- Level for provisioned class reps (students read level from students row).
ALTER TABLE users ADD COLUMN IF NOT EXISTS level TEXT
  CHECK (level IS NULL OR level IN ('100L', '200L', '300L', '400L', '500L'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS users_role_status_idx
  ON users (role, status) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS users_last_active_idx
  ON users (last_active_at DESC) WHERE deleted_at IS NULL;

-- Rejection stamps for moderated content that lacked them (0003/0004
-- pattern: a rejected row always records who/when/why).
ALTER TABLE courses ADD COLUMN IF NOT EXISTS rejected_by UUID REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE courses ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ;
ALTER TABLE courses ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
ALTER TABLE notices ADD COLUMN IF NOT EXISTS rejected_by UUID REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE notices ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ;
ALTER TABLE notices ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
ALTER TABLE staff ADD COLUMN IF NOT EXISTS rejected_by UUID REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE staff ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ;
ALTER TABLE staff ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS rejected_by UUID REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS level TEXT
  CHECK (level IS NULL OR level IN ('100L', '200L', '300L', '400L', '500L'));
ALTER TABLE events ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE events ADD COLUMN IF NOT EXISTS rejected_by UUID REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE events ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ;
ALTER TABLE events ADD COLUMN IF NOT EXISTS rejection_reason TEXT;

CREATE INDEX IF NOT EXISTS projects_pending_idx
  ON projects (created_at, id) WHERE approval_status = 'pending' AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS projects_submitter_idx
  ON projects (submitted_by, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS events_pending_idx
  ON events (created_at, id) WHERE approval_status = 'pending' AND deleted_at IS NULL;

-- Dues items shell (FR-9 manage; FR-7 payments are Phase 7). Amount is
-- kobo (integer minor units) so balances never use floats. No university
-- or School fees: departmental dues only (plan section 9).
CREATE TABLE IF NOT EXISTS dues_items (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name                 TEXT NOT NULL CHECK (btrim(name) <> '' AND char_length(name) <= 200),
  amount_kobo          BIGINT NOT NULL CHECK (amount_kobo > 0),
  applicable_levels    TEXT[] NOT NULL DEFAULT '{}'
                       CHECK (applicable_levels <@ ARRAY['100L','200L','300L','400L','500L']::TEXT[]),
  deadline             TIMESTAMPTZ,
  payment_instructions TEXT NOT NULL DEFAULT '' CHECK (char_length(payment_instructions) <= 2000),
  status               TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_by           UUID REFERENCES users (id) ON DELETE SET NULL,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at           TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS dues_items_live_idx
  ON dues_items (status, deadline, id) WHERE deleted_at IS NULL;

-- Elections shell (FR-9 manage; FR-6 voting is Phase 8 — no ballot or
-- participation tables here, deliberately).
CREATE TABLE IF NOT EXISTS elections (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title           TEXT NOT NULL CHECK (btrim(title) <> '' AND char_length(title) <= 200),
  description     TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  published_rules TEXT NOT NULL DEFAULT '' CHECK (char_length(published_rules) <= 4000),
  opens_at        TIMESTAMPTZ NOT NULL,
  closes_at       TIMESTAMPTZ NOT NULL,
  status          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'closed')),
  created_by      UUID REFERENCES users (id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at      TIMESTAMPTZ,
  CHECK (closes_at > opens_at)
);
CREATE TABLE IF NOT EXISTS election_offices (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  election_id UUID NOT NULL REFERENCES elections (id) ON DELETE CASCADE,
  title       TEXT NOT NULL CHECK (btrim(title) <> '' AND char_length(title) <= 120),
  rule        TEXT NOT NULL DEFAULT 'all' CHECK (rule IN ('all', 'level')),
  level       TEXT CHECK (level IS NULL OR level IN ('100L', '200L', '300L', '400L', '500L')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at  TIMESTAMPTZ,
  CHECK ((rule = 'all' AND level IS NULL) OR (rule = 'level' AND level IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS election_candidates (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  office_id   UUID NOT NULL REFERENCES election_offices (id) ON DELETE CASCADE,
  full_name   TEXT NOT NULL CHECK (btrim(full_name) <> '' AND char_length(full_name) <= 160),
  level       TEXT CHECK (level IS NULL OR level IN ('100L', '200L', '300L', '400L', '500L')),
  manifesto   TEXT NOT NULL DEFAULT '' CHECK (char_length(manifesto) <= 2000),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS election_offices_election_idx
  ON election_offices (election_id, created_at, id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS election_candidates_office_idx
  ON election_candidates (office_id, created_at, id) WHERE deleted_at IS NULL;

-- SIWES / final-year project submissions (FR-8): four-state flow
-- submitted -> under_review -> approved | needs_changes (-> submitted on
-- resubmission). document_key is an opaque private-bucket key (never a
-- reg number/email); downloads stay fail-closed until R2 is wired.
CREATE TABLE IF NOT EXISTS submissions (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type                  TEXT NOT NULL CHECK (type IN ('siwes', 'fyp')),
  title                 TEXT NOT NULL CHECK (btrim(title) <> '' AND char_length(title) <= 200),
  summary               TEXT NOT NULL DEFAULT '' CHECK (char_length(summary) <= 4000),
  supervisor_or_company TEXT NOT NULL CHECK (btrim(supervisor_or_company) <> '' AND char_length(supervisor_or_company) <= 200),
  repo_url              TEXT CHECK (repo_url IS NULL OR repo_url ~ '^https://'),
  document_key          TEXT CHECK (document_key IS NULL OR char_length(document_key) <= 512),
  owner_id              UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  level                 TEXT CHECK (level IS NULL OR level IN ('100L', '200L', '300L', '400L', '500L')),
  status                TEXT NOT NULL DEFAULT 'submitted'
                        CHECK (status IN ('submitted', 'under_review', 'approved', 'needs_changes')),
  reviewer_id           UUID REFERENCES users (id) ON DELETE SET NULL,
  reviewed_at           TIMESTAMPTZ,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at            TIMESTAMPTZ,
  CHECK (status NOT IN ('approved', 'needs_changes') OR reviewed_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS submissions_owner_idx
  ON submissions (owner_id, created_at DESC, id DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS submissions_review_queue_idx
  ON submissions (status, created_at, id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS submission_comments (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES submissions (id) ON DELETE CASCADE,
  author_id     UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  body          TEXT NOT NULL CHECK (btrim(body) <> '' AND char_length(body) <= 2000),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS submission_comments_submission_idx
  ON submission_comments (submission_id, created_at, id) WHERE deleted_at IS NULL;

-- Audit viewer filters (actor/action already indexed in 0002) + recovery
-- lookups for soft-deleted rows across moderated tables.
CREATE INDEX IF NOT EXISTS audit_log_target_idx
  ON audit_log (target_type, target_id, created_at DESC);
CREATE INDEX IF NOT EXISTS courses_deleted_idx ON courses (deleted_at DESC) WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS notices_deleted_idx ON notices (deleted_at DESC) WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS projects_deleted_idx ON projects (deleted_at DESC) WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS events_deleted_idx ON events (deleted_at DESC) WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS staff_deleted_idx ON staff (deleted_at DESC) WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS timetable_deleted_idx ON timetable_entries (deleted_at DESC) WHERE deleted_at IS NOT NULL;
