-- | Copyright       | Association of Software Engineering Students (ASES) |
-- | Author          | shellhaki                                           |
-- | Last changed by | shellhaki                                           |
-- students: SOE-FUTO class lists (one row per class-list entry).
-- Levels come from the raw file names: 200L.xlsx -> '200L', 400Lx.pdf -> '400L'.
-- NOTE: 400Lx.pdf has names only (no reg numbers), so reg_number is NULLABLE.
-- NOTE: the 200L source lists 5 reg numbers twice under different name orders
--   (kept as-is for source fidelity); hence reg_number is NOT unique.
-- NOTE: 400Lx.pdf header reads "SEN 500 LEVEL: 2026/2027" but the file name
--   says 400L; level follows the file name per the conversion rule.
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
