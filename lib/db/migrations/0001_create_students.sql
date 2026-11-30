-- | Copyright       | Association of Software Engineering Students (ASES) |
-- | Author          | shellhaki                                           |
-- | Last changed by | shellhaki                                           |
-- Baseline: students table for SOE-FUTO class lists.
-- Idempotent: safe to replay on databases seeded before migrations existed.
CREATE TABLE IF NOT EXISTS students (
  id         SERIAL PRIMARY KEY,
  sn         INTEGER NOT NULL,
  level      TEXT NOT NULL CHECK (level IN ('100L', '200L', '300L', '400L', '500L')),
  full_name  TEXT NOT NULL,
  reg_number TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT students_level_sn_unique UNIQUE (level, sn)
);

CREATE INDEX IF NOT EXISTS students_level_idx ON students (level);
CREATE INDEX IF NOT EXISTS students_reg_number_idx ON students (reg_number);
