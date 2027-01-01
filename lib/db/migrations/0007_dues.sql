-- | Copyright       | Association of Software Engineering Students (ASES) |
-- | Author          | Aboyisalive                                           |
-- | Last changed by | Aboyisalive                                           |
-- Departmental dues (build plan Phase 7 / FR-7). New migration only;
-- 0001-0004 (and the parallel 0005/0006) are untouched.
--
-- Money is integer kobo everywhere (amount_kobo BIGINT > 0): no floats,
-- no naira decimals in storage. A student's balance is owed minus
-- CONFIRMED payments only; pending/rejected rows never reduce it
-- (enforced again in lib/dues-voting/service.ts).
-- Departmental / ASES dues only: university and School fees are out of
-- scope and must never be created as dues items (service copy + admin
-- guidance; there is deliberately no "fee type" column to widen).
-- Evidence files live in a private bucket; this table holds metadata
-- only, with opaque server-generated object keys (never reg numbers,
-- emails, or references in keys). Timestamps are UTC (TIMESTAMPTZ),
-- displayed in Africa/Lagos.

-- ---------------------------------------------------------------------
-- Dues items: created by admin only (service-enforced). applicable_levels
-- is a non-empty subset of the class-list levels. Soft-delete via
-- deleted_at; archived items (is_active = false) accept no new payments
-- but keep their payment history and receipts.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS dues_items (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name                 TEXT NOT NULL CHECK (btrim(name) <> '' AND char_length(name) <= 200),
  description          TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  amount_kobo          BIGINT NOT NULL CHECK (amount_kobo > 0),
  applicable_levels    TEXT[] NOT NULL
                       CHECK (cardinality(applicable_levels) >= 1
                              AND applicable_levels <@ ARRAY['100L','200L','300L','400L','500L']::TEXT[]),
  deadline             TIMESTAMPTZ NOT NULL,
  payment_instructions TEXT NOT NULL DEFAULT '' CHECK (char_length(payment_instructions) <= 4000),
  is_active            BOOLEAN NOT NULL DEFAULT TRUE,
  created_by           UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at           TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS dues_items_active_idx
  ON dues_items (deadline, id)
  WHERE is_active AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS dues_items_levels_idx
  ON dues_items USING GIN (applicable_levels)
  WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------------
-- Dues payments: a student submits a verifiable reference (bank teller
-- number or provider reference) plus optional evidence metadata. The
-- row starts 'pending'; only an admin or dues officer OTHER than the
-- payer may confirm/reject (CHECK below is the database backstop for
-- the service rule). Rejection requires a reason and a timestamp.
-- One live claim per (item, reference): the partial unique index stops
-- the same reference being claimed twice while pending/confirmed; a
-- rejected reference may be resubmitted after correction.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS dues_payments (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dues_item_id          UUID NOT NULL REFERENCES dues_items (id) ON DELETE RESTRICT,
  payer_id              UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  amount_kobo           BIGINT NOT NULL CHECK (amount_kobo > 0),
  reference             TEXT NOT NULL CHECK (btrim(reference) <> '' AND char_length(reference) <= 120),
  note                  TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 1000),
  evidence_bucket       TEXT CHECK (evidence_bucket IS NULL OR btrim(evidence_bucket) <> ''),
  evidence_object_key   TEXT CHECK (evidence_object_key IS NULL
                                    OR (btrim(evidence_object_key) <> ''
                                        AND char_length(evidence_object_key) <= 512)),
  evidence_content_type TEXT CHECK (evidence_content_type IS NULL OR btrim(evidence_content_type) <> ''),
  evidence_size_bytes   BIGINT CHECK (evidence_size_bytes IS NULL OR evidence_size_bytes >= 0),
  evidence_checksum     TEXT CHECK (evidence_checksum IS NULL OR evidence_checksum ~ '^[0-9a-fA-F]{64}$'),
  status                TEXT NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending', 'confirmed', 'rejected')),
  submitted_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_by            UUID REFERENCES users (id) ON DELETE SET NULL,
  decided_at            TIMESTAMPTZ,
  rejection_reason      TEXT CHECK (rejection_reason IS NULL OR char_length(rejection_reason) <= 1000),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Evidence metadata is all-or-nothing for bucket/key.
  CHECK ((evidence_bucket IS NULL) = (evidence_object_key IS NULL)),
  -- Nobody confirms or rejects their own payment.
  CHECK (decided_by IS NULL OR decided_by <> payer_id),
  CHECK (status = 'pending' OR decided_at IS NOT NULL),
  CHECK (status <> 'rejected'
         OR (rejection_reason IS NOT NULL AND btrim(rejection_reason) <> ''))
);

CREATE UNIQUE INDEX IF NOT EXISTS dues_payments_live_reference_unique
  ON dues_payments (dues_item_id, lower(btrim(reference)))
  WHERE status IN ('pending', 'confirmed');
CREATE INDEX IF NOT EXISTS dues_payments_payer_idx
  ON dues_payments (payer_id, submitted_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS dues_payments_item_status_idx
  ON dues_payments (dues_item_id, status, submitted_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS dues_payments_pending_idx
  ON dues_payments (submitted_at, id)
  WHERE status = 'pending';

-- ---------------------------------------------------------------------
-- Receipts: issued in the same transaction that confirms a payment.
-- One receipt per payment; receipt_number is unique and printable.
-- Amount/reference/confirmer are copied at issue time so later edits
-- to the item cannot rewrite what the receipt says.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS dues_receipts (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id     UUID NOT NULL UNIQUE REFERENCES dues_payments (id) ON DELETE RESTRICT,
  dues_item_id   UUID NOT NULL REFERENCES dues_items (id) ON DELETE RESTRICT,
  payer_id       UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  receipt_number TEXT NOT NULL UNIQUE CHECK (btrim(receipt_number) <> ''),
  amount_kobo    BIGINT NOT NULL CHECK (amount_kobo > 0),
  reference      TEXT NOT NULL,
  confirmed_by   UUID REFERENCES users (id) ON DELETE SET NULL,
  issued_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS dues_receipts_payer_idx
  ON dues_receipts (payer_id, issued_at DESC, id DESC);
