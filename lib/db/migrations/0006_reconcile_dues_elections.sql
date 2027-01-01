-- | Copyright       | Association of Software Engineering Students (ASES) |
-- | Author          | Aboyisalive                                           |
-- | Last changed by | Aboyisalive                                           |
-- Integration reconciliation (Phases 5/6 x 7/8): migration 0005 created
-- admin "shell" dues_items / elections / election_offices /
-- election_candidates, then 0007/0008 used CREATE TABLE IF NOT EXISTS
-- with the richer canonical columns. On a real database the shell
-- tables would win and the Phase 7/8 columns (description, is_active,
-- rules, results/void stamps, eligibility_level, sort_order,
-- withdrawn_at, candidate name, ...) would never exist.
--
-- This migration makes 0007/0008 canonical. It is idempotent and safe
-- in both orders:
--   * fresh: 0005 shell -> 0006 reconciles -> 0007/0008 add payments,
--     receipts, participation, ballots (their CREATE TABLEs no-op).
--   * already attempted: 0007/0008 partially applied on shell tables
--     (their is_active / sort_order indexes would have failed) -> the
--     runner still owes 0006, which reconciles, then 0007/0008 retry.
--   * canonical already (0005 never ran): every step no-ops or
--     re-asserts the same constraint under a stable name.
--
-- Legacy shell-row policy (no real rows exist before the pilot, but a
-- database that took shell data must not silently widen anything):
--   * dues status 'active'/'archived' -> is_active true/false.
--   * dues with no deadline: deadline := created_at and is_active :=
--     false, so they accept no payments until an admin sets a real
--     deadline and reactivates them.
--   * dues with empty applicable_levels: levels := all five and
--     is_active := false, for the same review-before-charging reason.
--   * election published_rules -> rules.
--   * election status 'closed' -> 'voided' with an explanatory
--     void_reason: the shell had no ballots, and mapping to
--     'published' could reopen a window an admin closed early.
--     Create a fresh election to run a real vote.
--   * office rule/level -> eligibility_level (NULL = all levels).
--   * candidate full_name -> name; candidate level is dropped (the
--     canonical schema carries eligibility on the office only).
--   * created_by becomes NOT NULL only when no legacy NULLs exist;
--     with NULLs it stays nullable (new code always writes it) rather
--     than failing the migration or inventing an author. The foreign
--     key becomes ON DELETE RESTRICT either way.
-- Duplicate live office titles within one election will fail the
-- unique index below: rename the duplicates, then re-run.

-- ---------------------------------------------------------------------
-- dues_items -> 0007 shape
-- ---------------------------------------------------------------------
ALTER TABLE dues_items ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '';
ALTER TABLE dues_items ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_name = 'dues_items' AND column_name = 'status') THEN
    EXECUTE 'UPDATE dues_items SET is_active = (status = ''active'')';
  END IF;
END $$;

UPDATE dues_items
   SET deadline = created_at, is_active = FALSE
 WHERE deadline IS NULL;
UPDATE dues_items
   SET applicable_levels = ARRAY['100L','200L','300L','400L','500L']::TEXT[],
       is_active = FALSE
 WHERE cardinality(applicable_levels) = 0;

ALTER TABLE dues_items DROP COLUMN IF EXISTS status;
ALTER TABLE dues_items ALTER COLUMN deadline SET NOT NULL;
ALTER TABLE dues_items ALTER COLUMN applicable_levels DROP DEFAULT;

ALTER TABLE dues_items DROP CONSTRAINT IF EXISTS dues_items_applicable_levels_check;
ALTER TABLE dues_items DROP CONSTRAINT IF EXISTS dues_items_payment_instructions_check;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'dues_items_description_check'
                   AND conrelid = 'dues_items'::regclass) THEN
    ALTER TABLE dues_items ADD CONSTRAINT dues_items_description_check
      CHECK (char_length(description) <= 2000);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'dues_items_applicable_levels_check'
                   AND conrelid = 'dues_items'::regclass) THEN
    ALTER TABLE dues_items ADD CONSTRAINT dues_items_applicable_levels_check
      CHECK (cardinality(applicable_levels) >= 1
             AND applicable_levels <@ ARRAY['100L','200L','300L','400L','500L']::TEXT[]);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'dues_items_payment_instructions_check'
                   AND conrelid = 'dues_items'::regclass) THEN
    ALTER TABLE dues_items ADD CONSTRAINT dues_items_payment_instructions_check
      CHECK (char_length(payment_instructions) <= 4000);
  END IF;
END $$;

ALTER TABLE dues_items DROP CONSTRAINT IF EXISTS dues_items_created_by_fkey;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'dues_items_created_by_fk'
                   AND conrelid = 'dues_items'::regclass) THEN
    ALTER TABLE dues_items ADD CONSTRAINT dues_items_created_by_fk
      FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM dues_items WHERE created_by IS NULL) THEN
    ALTER TABLE dues_items ALTER COLUMN created_by SET NOT NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS dues_items_active_idx
  ON dues_items (deadline, id)
  WHERE is_active AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS dues_items_levels_idx
  ON dues_items USING GIN (applicable_levels)
  WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------------
-- elections -> 0008 shape
-- ---------------------------------------------------------------------
ALTER TABLE elections ADD COLUMN IF NOT EXISTS rules TEXT NOT NULL DEFAULT '';
ALTER TABLE elections ADD COLUMN IF NOT EXISTS results_published_at TIMESTAMPTZ;
ALTER TABLE elections ADD COLUMN IF NOT EXISTS results_published_by UUID
  REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE elections ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ;
ALTER TABLE elections ADD COLUMN IF NOT EXISTS voided_by UUID
  REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE elections ADD COLUMN IF NOT EXISTS void_reason TEXT;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_name = 'elections' AND column_name = 'published_rules') THEN
    EXECUTE 'UPDATE elections SET rules = published_rules WHERE rules = ''''';
  END IF;
END $$;

-- 'closed' exists only under the shell CHECK; under the canonical
-- CHECK this UPDATE matches nothing. The shell CHECK must go first:
-- it does not allow 'voided'. The canonical CHECK is re-added below.
ALTER TABLE elections DROP CONSTRAINT IF EXISTS elections_status_check;
UPDATE elections
   SET status = 'voided',
       voided_at = COALESCE(voided_at, updated_at),
       void_reason = COALESCE(void_reason,
         'Closed under the pre-Phase-8 admin shell; reconciled by migration 0006. Create a fresh election to run a real vote.')
 WHERE status = 'closed';

ALTER TABLE elections DROP COLUMN IF EXISTS published_rules;
ALTER TABLE elections DROP CONSTRAINT IF EXISTS elections_description_check;
ALTER TABLE elections DROP CONSTRAINT IF EXISTS elections_rules_check;
ALTER TABLE elections DROP CONSTRAINT IF EXISTS elections_void_reason_check;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'elections_description_check'
                   AND conrelid = 'elections'::regclass) THEN
    ALTER TABLE elections ADD CONSTRAINT elections_description_check
      CHECK (char_length(description) <= 4000);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'elections_rules_check'
                   AND conrelid = 'elections'::regclass) THEN
    ALTER TABLE elections ADD CONSTRAINT elections_rules_check
      CHECK (char_length(rules) <= 8000);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'elections_status_check'
                   AND conrelid = 'elections'::regclass) THEN
    ALTER TABLE elections ADD CONSTRAINT elections_status_check
      CHECK (status IN ('draft', 'published', 'voided'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'elections_void_reason_check'
                   AND conrelid = 'elections'::regclass) THEN
    ALTER TABLE elections ADD CONSTRAINT elections_void_reason_check
      CHECK (void_reason IS NULL OR char_length(void_reason) <= 1000);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'elections_voided_consistency_check'
                   AND conrelid = 'elections'::regclass) THEN
    ALTER TABLE elections ADD CONSTRAINT elections_voided_consistency_check
      CHECK (status <> 'voided'
             OR (voided_at IS NOT NULL
                 AND void_reason IS NOT NULL AND btrim(void_reason) <> ''));
  END IF;
END $$;

ALTER TABLE elections DROP CONSTRAINT IF EXISTS elections_created_by_fkey;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'elections_created_by_fk'
                   AND conrelid = 'elections'::regclass) THEN
    ALTER TABLE elections ADD CONSTRAINT elections_created_by_fk
      FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM elections WHERE created_by IS NULL) THEN
    ALTER TABLE elections ALTER COLUMN created_by SET NOT NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS elections_window_idx
  ON elections (opens_at, closes_at, id)
  WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------------
-- election_offices -> 0008 shape
-- ---------------------------------------------------------------------
ALTER TABLE election_offices ADD COLUMN IF NOT EXISTS eligibility_level TEXT;
ALTER TABLE election_offices ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_name = 'election_offices' AND column_name = 'level') THEN
    EXECUTE 'UPDATE election_offices SET eligibility_level = level
              WHERE eligibility_level IS NULL AND level IS NOT NULL';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_name = 'election_offices' AND column_name = 'updated_at') THEN
    ALTER TABLE election_offices ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    EXECUTE 'UPDATE election_offices SET updated_at = created_at';
  END IF;
END $$;

ALTER TABLE election_offices DROP COLUMN IF EXISTS rule;
ALTER TABLE election_offices DROP COLUMN IF EXISTS level;
ALTER TABLE election_offices DROP CONSTRAINT IF EXISTS election_offices_title_check;
ALTER TABLE election_offices DROP CONSTRAINT IF EXISTS election_offices_eligibility_level_check;
ALTER TABLE election_offices DROP CONSTRAINT IF EXISTS election_offices_sort_order_check;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'election_offices_title_check'
                   AND conrelid = 'election_offices'::regclass) THEN
    ALTER TABLE election_offices ADD CONSTRAINT election_offices_title_check
      CHECK (btrim(title) <> '' AND char_length(title) <= 200);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'election_offices_eligibility_level_check'
                   AND conrelid = 'election_offices'::regclass) THEN
    ALTER TABLE election_offices ADD CONSTRAINT election_offices_eligibility_level_check
      CHECK (eligibility_level IS NULL
             OR eligibility_level IN ('100L','200L','300L','400L','500L'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'election_offices_sort_order_check'
                   AND conrelid = 'election_offices'::regclass) THEN
    ALTER TABLE election_offices ADD CONSTRAINT election_offices_sort_order_check
      CHECK (sort_order >= 0);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS election_offices_title_unique
  ON election_offices (election_id, lower(btrim(title)))
  WHERE deleted_at IS NULL;
DROP INDEX IF EXISTS election_offices_election_idx;
CREATE INDEX election_offices_election_idx
  ON election_offices (election_id, sort_order, id)
  WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------------
-- election_candidates -> 0008 shape
-- ---------------------------------------------------------------------
ALTER TABLE election_candidates ADD COLUMN IF NOT EXISTS name TEXT;
ALTER TABLE election_candidates ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;
ALTER TABLE election_candidates ADD COLUMN IF NOT EXISTS withdrawn_at TIMESTAMPTZ;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_name = 'election_candidates' AND column_name = 'full_name') THEN
    EXECUTE 'UPDATE election_candidates SET name = full_name WHERE name IS NULL';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_name = 'election_candidates' AND column_name = 'updated_at') THEN
    ALTER TABLE election_candidates ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    EXECUTE 'UPDATE election_candidates SET updated_at = created_at';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM election_candidates WHERE name IS NULL) THEN
    ALTER TABLE election_candidates ALTER COLUMN name SET NOT NULL;
  END IF;
END $$;

ALTER TABLE election_candidates DROP COLUMN IF EXISTS full_name;
ALTER TABLE election_candidates DROP COLUMN IF EXISTS level;
ALTER TABLE election_candidates DROP CONSTRAINT IF EXISTS election_candidates_name_check;
ALTER TABLE election_candidates DROP CONSTRAINT IF EXISTS election_candidates_manifesto_check;
ALTER TABLE election_candidates DROP CONSTRAINT IF EXISTS election_candidates_sort_order_check;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'election_candidates_name_check'
                   AND conrelid = 'election_candidates'::regclass) THEN
    ALTER TABLE election_candidates ADD CONSTRAINT election_candidates_name_check
      CHECK (btrim(name) <> '' AND char_length(name) <= 200);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'election_candidates_manifesto_check'
                   AND conrelid = 'election_candidates'::regclass) THEN
    ALTER TABLE election_candidates ADD CONSTRAINT election_candidates_manifesto_check
      CHECK (char_length(manifesto) <= 4000);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname = 'election_candidates_sort_order_check'
                   AND conrelid = 'election_candidates'::regclass) THEN
    ALTER TABLE election_candidates ADD CONSTRAINT election_candidates_sort_order_check
      CHECK (sort_order >= 0);
  END IF;
END $$;

DROP INDEX IF EXISTS election_candidates_office_idx;
CREATE INDEX election_candidates_office_idx
  ON election_candidates (office_id, sort_order, id)
  WHERE deleted_at IS NULL;
