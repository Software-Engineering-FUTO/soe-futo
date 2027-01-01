-- | Copyright       | Association of Software Engineering Students (ASES) |
-- | Author          | Aboyisalive                                           |
-- | Last changed by | Aboyisalive                                           |
-- Public site data (build plan Phase 3 / FR-1, data model section 4):
-- courses + course_staff, notices, timetable_entries, projects (showcase
-- approval), staff, events.
--
-- Public visibility rule, enforced again in lib/public-data queries:
-- a row is public only when approval_status = 'approved' (timetable:
-- status = 'approved') AND deleted_at IS NULL. Pending/rejected/draft/
-- reverted and soft-deleted rows must never reach a public page.
-- Soft-delete (deleted_at) gives the Phase 5 restore path; timestamps
-- are UTC (TIMESTAMPTZ), displayed in Africa/Lagos by the UI.
-- Approval stamps are required by CHECK so an approved row always
-- records when it was approved; who approved (approved_by) is a users FK
-- kept nullable because staff/admin provisioning is Phase 5.

CREATE TABLE IF NOT EXISTS staff (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name          TEXT NOT NULL CHECK (btrim(full_name) <> ''),
  role_title         TEXT NOT NULL CHECK (btrim(role_title) <> ''),
  focus              TEXT,
  email              TEXT CHECK (email IS NULL OR email = lower(email)),
  office             TEXT,
  consultation_hours TEXT,
  sort_order         INTEGER NOT NULL DEFAULT 0,
  approval_status    TEXT NOT NULL DEFAULT 'pending'
                     CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  approved_by        UUID REFERENCES users (id) ON DELETE SET NULL,
  approved_at        TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at         TIMESTAMPTZ,
  CHECK (approval_status <> 'approved' OR approved_at IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS staff_email_lower_unique
  ON staff (lower(email)) WHERE email IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS staff_public_idx
  ON staff (sort_order, full_name, id)
  WHERE approval_status = 'approved' AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS courses (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code            TEXT NOT NULL CHECK (code = upper(code) AND code ~ '^[A-Z]{2,4}[0-9]{3}$'),
  title           TEXT NOT NULL CHECK (btrim(title) <> ''),
  level           TEXT NOT NULL CHECK (level IN ('100L', '200L', '300L', '400L', '500L')),
  units           INTEGER NOT NULL CHECK (units BETWEEN 1 AND 12),
  semester        TEXT CHECK (semester IS NULL OR semester IN ('harmattan', 'rain')),
  description     TEXT,
  outline         JSONB NOT NULL DEFAULT '[]'::jsonb
                  CHECK (jsonb_typeof(outline) = 'array'),
  approval_status TEXT NOT NULL DEFAULT 'pending'
                  CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  approved_by     UUID REFERENCES users (id) ON DELETE SET NULL,
  approved_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at      TIMESTAMPTZ,
  CHECK (approval_status <> 'approved' OR approved_at IS NOT NULL)
);

-- One live row per course code; a soft-deleted course frees its code.
CREATE UNIQUE INDEX IF NOT EXISTS courses_code_live_unique
  ON courses (code) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS courses_public_level_idx
  ON courses (level, code, id)
  WHERE approval_status = 'approved' AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS course_staff (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id  UUID NOT NULL REFERENCES courses (id) ON DELETE CASCADE,
  staff_id   UUID NOT NULL REFERENCES staff (id) ON DELETE RESTRICT,
  role       TEXT NOT NULL DEFAULT 'lecturer'
             CHECK (role IN ('lecturer', 'co_lecturer', 'tutor')),
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (course_id, staff_id, role)
);

-- At most one primary lecturer assignment per course.
CREATE UNIQUE INDEX IF NOT EXISTS course_staff_one_primary_idx
  ON course_staff (course_id) WHERE is_primary;
CREATE INDEX IF NOT EXISTS course_staff_staff_idx ON course_staff (staff_id);

CREATE TABLE IF NOT EXISTS notices (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- NULL level = all levels.
  level           TEXT CHECK (level IS NULL OR level IN ('100L', '200L', '300L', '400L', '500L')),
  title           TEXT NOT NULL CHECK (btrim(title) <> ''),
  body            TEXT NOT NULL CHECK (btrim(body) <> ''),
  channel         TEXT,
  author_id       UUID REFERENCES users (id) ON DELETE SET NULL,
  approval_status TEXT NOT NULL DEFAULT 'pending'
                  CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  approved_by     UUID REFERENCES users (id) ON DELETE SET NULL,
  approved_at     TIMESTAMPTZ,
  published_at    TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at      TIMESTAMPTZ,
  CHECK (approval_status <> 'approved'
         OR (approved_at IS NOT NULL AND published_at IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS notices_public_idx
  ON notices (published_at DESC, id DESC)
  WHERE approval_status = 'approved' AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS notices_public_level_idx
  ON notices (level, published_at DESC, id DESC)
  WHERE approval_status = 'approved' AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS timetable_entries (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  level       TEXT NOT NULL CHECK (level IN ('100L', '200L', '300L', '400L', '500L')),
  day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 1 AND 5),
  start_time  TIME NOT NULL,
  end_time    TIME NOT NULL,
  -- Course link is optional: entries may precede the course catalogue,
  -- so code/title are snapshotted as shown to students.
  course_id   UUID REFERENCES courses (id) ON DELETE SET NULL,
  course_code TEXT NOT NULL CHECK (course_code = upper(course_code)
                                   AND course_code ~ '^[A-Z]{2,4}[0-9]{3}$'),
  course_title TEXT NOT NULL CHECK (btrim(course_title) <> ''),
  venue       TEXT NOT NULL CHECK (btrim(venue) <> ''),
  status      TEXT NOT NULL DEFAULT 'draft'
              CHECK (status IN ('draft', 'approved', 'reverted')),
  approved_by UUID REFERENCES users (id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at  TIMESTAMPTZ,
  CHECK (end_time > start_time),
  CHECK (status <> 'approved' OR approved_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS timetable_public_idx
  ON timetable_entries (level, day_of_week, start_time, course_code, id)
  WHERE status = 'approved' AND deleted_at IS NULL;
-- No duplicate approved slot for the same level/day/start/course.
CREATE UNIQUE INDEX IF NOT EXISTS timetable_approved_slot_unique
  ON timetable_entries (level, day_of_week, start_time, course_code)
  WHERE status = 'approved' AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS projects (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title           TEXT NOT NULL CHECK (btrim(title) <> ''),
  description     TEXT NOT NULL CHECK (btrim(description) <> ''),
  stack           TEXT[] NOT NULL DEFAULT '{}',
  builders        TEXT NOT NULL CHECK (btrim(builders) <> ''),
  repo_url        TEXT CHECK (repo_url IS NULL OR repo_url ~ '^https://'),
  submitted_by    UUID REFERENCES users (id) ON DELETE SET NULL,
  approval_status TEXT NOT NULL DEFAULT 'pending'
                  CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  approved_by     UUID REFERENCES users (id) ON DELETE SET NULL,
  approved_at     TIMESTAMPTZ,
  rejection_reason TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at      TIMESTAMPTZ,
  CHECK (approval_status <> 'approved' OR approved_at IS NOT NULL),
  CHECK (approval_status <> 'rejected'
         OR (rejection_reason IS NOT NULL AND btrim(rejection_reason) <> ''))
);

CREATE INDEX IF NOT EXISTS projects_public_idx
  ON projects (approved_at DESC, id DESC)
  WHERE approval_status = 'approved' AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS events (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title           TEXT NOT NULL CHECK (btrim(title) <> ''),
  kind            TEXT NOT NULL DEFAULT 'other'
                  CHECK (kind IN ('hackathon', 'seminar', 'demo_day', 'other')),
  description     TEXT,
  venue           TEXT,
  starts_at       TIMESTAMPTZ NOT NULL,
  ends_at         TIMESTAMPTZ,
  approval_status TEXT NOT NULL DEFAULT 'pending'
                  CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  approved_by     UUID REFERENCES users (id) ON DELETE SET NULL,
  approved_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at      TIMESTAMPTZ,
  CHECK (ends_at IS NULL OR ends_at > starts_at),
  CHECK (approval_status <> 'approved' OR approved_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS events_public_idx
  ON events (starts_at, id)
  WHERE approval_status = 'approved' AND deleted_at IS NULL;
