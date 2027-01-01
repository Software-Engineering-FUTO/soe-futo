-- | Copyright       | Association of Software Engineering Students (ASES) |
-- | Author          | Aboyisalive                                           |
-- | Last changed by | Aboyisalive                                           |
-- Portal core data (Phase 4 slice A / FR-3, FR-4, FR-5 data layer):
-- notice read state, editable profiles, timetable revision history,
-- moderated resources, and search indexes. New migration only; 0001-0003
-- and the students seed are untouched.
--
-- Visibility rule, enforced again in lib/portal-data queries: portal
-- reads see only approved + not soft-deleted rows (timetable: status
-- 'approved'). Pending/rejected/draft/reverted rows are reachable only
-- through the role-gated workflow operations that manage them.
-- Timestamps are UTC (TIMESTAMPTZ); "today" for the portal home is the
-- Africa/Lagos calendar date derived server-side (see service.ts).
-- Object keys must never embed reg numbers or emails: keys are opaque,
-- server-generated identifiers (validated again in signed-links.ts).

-- ---------------------------------------------------------------------
-- Notice read state: one row per (user, notice); marking read twice is
-- a no-op (ON CONFLICT DO NOTHING in the repository).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notice_reads (
  user_id   UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  notice_id UUID NOT NULL REFERENCES notices (id) ON DELETE CASCADE,
  read_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, notice_id)
);

CREATE INDEX IF NOT EXISTS notice_reads_notice_idx
  ON notice_reads (notice_id, read_at);

-- ---------------------------------------------------------------------
-- Profiles: a separate 1-1 table rather than extending `users`.
-- Justification: `users` is the auth core (0002) bound to the class
-- list; profile fields are optional, user-editable, and clearable
-- without touching account identity, credentials, or role. Phone is
-- deliberately NOT duplicated here: it already lives on `users`
-- (contact/recovery), and the profile update transaction updates
-- that column in place. Name and level are never stored here: they
-- stay sourced from the linked `students` row (display name / level),
-- so a profile edit can never rewrite class-list identity.
-- skills: bounded text[] (service caps count/length; DB caps count).
-- links: jsonb array of {"label": string, "url": string} objects
--   (service enforces scheme allowlist http/https, length/count caps,
--   and no embedded credentials; DB enforces array shape + length).
-- display_preferences: small jsonb object with caller-defined keys
--   (service enforces key/value allowlists; documented in types.ts).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_profiles (
  user_id             UUID PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  bio                 TEXT CHECK (bio IS NULL OR char_length(bio) <= 500),
  skills              TEXT[] NOT NULL DEFAULT '{}'
                      CHECK (cardinality(skills) <= 30),
  links               JSONB NOT NULL DEFAULT '[]'::jsonb
                      CHECK (jsonb_typeof(links) = 'array'
                             AND jsonb_array_length(links) <= 10),
  display_preferences JSONB NOT NULL DEFAULT '{}'::jsonb
                      CHECK (jsonb_typeof(display_preferences) = 'object'),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------
-- Timetable workflow provenance + revision history.
-- created_by/updated_by record the last actor for each transition;
-- reverted_by/reverted_at stamp a revert (status 'reverted' keeps the
-- original approved_by/approved_at for history). `revision` counts
-- transitions of the entry (draft_created = 0; each update/approve/
-- revert increments by 1) and is mirrored into every snapshot.
-- ---------------------------------------------------------------------
ALTER TABLE timetable_entries
  ADD COLUMN IF NOT EXISTS created_by  UUID REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE timetable_entries
  ADD COLUMN IF NOT EXISTS updated_by  UUID REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE timetable_entries
  ADD COLUMN IF NOT EXISTS reverted_by UUID REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE timetable_entries
  ADD COLUMN IF NOT EXISTS reverted_at TIMESTAMPTZ;
ALTER TABLE timetable_entries
  ADD COLUMN IF NOT EXISTS revision    INTEGER NOT NULL DEFAULT 0
  CHECK (revision >= 0);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'timetable_reverted_stamp_check'
  ) THEN
    ALTER TABLE timetable_entries
      ADD CONSTRAINT timetable_reverted_stamp_check
      CHECK (status <> 'reverted' OR reverted_at IS NOT NULL);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS timetable_revisions (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id           UUID NOT NULL REFERENCES timetable_entries (id) ON DELETE CASCADE,
  actor_id           UUID REFERENCES users (id) ON DELETE SET NULL,
  action             TEXT NOT NULL
                     CHECK (action IN ('draft_created', 'draft_updated', 'approved', 'reverted')),
  -- Snapshots are the entry fields as shown to students (level, day,
  -- times, course code/title, venue, status, revision, course_id course
  -- link omitted from display but retained here for audit fidelity).
  before_snapshot    JSONB,
  after_snapshot     JSONB NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (action <> 'draft_created' OR before_snapshot IS NULL),
  CHECK (action = 'draft_created' OR before_snapshot IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS timetable_revisions_entry_idx
  ON timetable_revisions (entry_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS timetable_revisions_actor_idx
  ON timetable_revisions (actor_id, created_at DESC);

-- Draft queue lookups (role-gated in the service; never public).
CREATE INDEX IF NOT EXISTS timetable_drafts_idx
  ON timetable_entries (level, day_of_week, start_time, course_code, id)
  WHERE status = 'draft' AND deleted_at IS NULL;

-- ---------------------------------------------------------------------
-- Resources: moderated uploads. Files live in a private bucket; this
-- table holds metadata only. Nobody self-approves: rows are created
-- 'pending' and only an admin other than the uploader may approve or
-- reject. approved/rejected stamps are required by CHECK (like 0003).
-- `level` NULL means all levels; when course_id is set the service
-- defaults level from the course row. object_key is globally unique
-- and must be opaque (no reg numbers, emails, or usernames).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS resources (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id       UUID REFERENCES courses (id) ON DELETE SET NULL,
  level           TEXT CHECK (level IS NULL OR level IN ('100L', '200L', '300L', '400L', '500L')),
  type            TEXT NOT NULL
                  CHECK (type IN ('handout', 'note', 'reading_list', 'past_question')),
  title           TEXT NOT NULL CHECK (btrim(title) <> '' AND char_length(title) <= 200),
  description     TEXT NOT NULL DEFAULT ''
                  CHECK (char_length(description) <= 2000),
  approval_status TEXT NOT NULL DEFAULT 'pending'
                  CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  approved_by     UUID REFERENCES users (id) ON DELETE SET NULL,
  approved_at     TIMESTAMPTZ,
  rejected_by     UUID REFERENCES users (id) ON DELETE SET NULL,
  rejected_at     TIMESTAMPTZ,
  rejection_reason TEXT,
  uploader_id     UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  bucket          TEXT NOT NULL CHECK (btrim(bucket) <> ''),
  object_key      TEXT NOT NULL CHECK (btrim(object_key) <> '' AND char_length(object_key) <= 512),
  content_type    TEXT NOT NULL CHECK (btrim(content_type) <> ''),
  size_bytes      BIGINT NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
  checksum        TEXT CHECK (checksum IS NULL OR checksum ~ '^[0-9a-fA-F]{64}$'),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at      TIMESTAMPTZ,
  CHECK (approval_status <> 'approved' OR approved_at IS NOT NULL),
  CHECK (approval_status <> 'rejected'
         OR (rejected_at IS NOT NULL
             AND rejection_reason IS NOT NULL AND btrim(rejection_reason) <> ''))
);

CREATE UNIQUE INDEX IF NOT EXISTS resources_object_key_unique
  ON resources (object_key);
CREATE INDEX IF NOT EXISTS resources_public_idx
  ON resources (level, type, created_at DESC, id DESC)
  WHERE approval_status = 'approved' AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS resources_course_idx
  ON resources (course_id, created_at DESC, id DESC)
  WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS resources_uploader_idx
  ON resources (uploader_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS resources_pending_idx
  ON resources (created_at, id)
  WHERE approval_status = 'pending' AND deleted_at IS NULL;

-- ---------------------------------------------------------------------
-- Search: full-text tsvector generated columns + GIN indexes, and
-- pg_trgm indexes for fuzzy course-code/title matching.
-- Privilege caveat (same note as the citext decision in 0002):
-- CREATE EXTENSION pg_trgm may require elevated privileges on some
-- managed databases; if it fails, re-run this section as a privileged
-- role. The FTS GIN indexes need no extension privilege, and without
-- pg_trgm the trigram predicates in the search query fail closed
-- (the API answers unavailable rather than guessing).
-- Vectors use the 'simple' text search configuration: deterministic,
-- language-neutral tokenisation; queries use websearch_to_tsquery
-- with the same configuration, always as bound parameters.
-- ---------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pg_trgm;

ALTER TABLE courses
  ADD COLUMN IF NOT EXISTS search_tsv TSVECTOR
  GENERATED ALWAYS AS (
    setweight(to_tsvector('simple', coalesce(code, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(description, '')), 'B')
  ) STORED;
CREATE INDEX IF NOT EXISTS courses_search_tsv_idx
  ON courses USING GIN (search_tsv)
  WHERE approval_status = 'approved' AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS courses_code_trgm_idx
  ON courses USING GIN (code gin_trgm_ops)
  WHERE approval_status = 'approved' AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS courses_title_trgm_idx
  ON courses USING GIN (title gin_trgm_ops)
  WHERE approval_status = 'approved' AND deleted_at IS NULL;

ALTER TABLE notices
  ADD COLUMN IF NOT EXISTS search_tsv TSVECTOR
  GENERATED ALWAYS AS (
    setweight(to_tsvector('simple', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(body, '')), 'B')
  ) STORED;
CREATE INDEX IF NOT EXISTS notices_search_tsv_idx
  ON notices USING GIN (search_tsv)
  WHERE approval_status = 'approved' AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS notices_title_trgm_idx
  ON notices USING GIN (title gin_trgm_ops)
  WHERE approval_status = 'approved' AND deleted_at IS NULL;

ALTER TABLE resources
  ADD COLUMN IF NOT EXISTS search_tsv TSVECTOR
  GENERATED ALWAYS AS (
    setweight(to_tsvector('simple', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(description, '')), 'B')
  ) STORED;
CREATE INDEX IF NOT EXISTS resources_search_tsv_idx
  ON resources USING GIN (search_tsv)
  WHERE approval_status = 'approved' AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS resources_title_trgm_idx
  ON resources USING GIN (title gin_trgm_ops)
  WHERE approval_status = 'approved' AND deleted_at IS NULL;

-- ---------------------------------------------------------------------
-- Signup fix support (reg -> record, level from the record): lookup
-- candidates by reg_number alone. 0001 already indexes reg_number;
-- this partial index serves the not-null equality lookup directly.
-- Duplicate reg numbers across rows are disambiguated in the service
-- by exact normalized full-name match (see lib/auth/service.ts).
-- ---------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS students_reg_number_only_idx
  ON students (reg_number) WHERE reg_number IS NOT NULL;
