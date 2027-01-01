-- | Copyright       | Association of Software Engineering Students (ASES) |
-- | Author          | Aboyisalive                                           |
-- | Last changed by | Aboyisalive                                           |
-- E-voting (build plan Phase 8 / FR-6). New migration only; earlier
-- migrations are untouched. Build last among features: this has the
-- most security surface in the plan.
--
-- Ballot secrecy shape:
-- - election_participation records WHO voted for which office (the
--   one-vote-per-office unique constraint) with only a coarse
--   cast_hour timestamp.
-- - ballots records WHAT was chosen (election, office, candidate)
--   with a coarse cast_hour and NO voter reference of any kind: no
--   voter_id column, no foreign key to users or participation, no
--   idempotency key, no precise timestamp. There is no join path
--   from a ballot to a voter in this schema.
-- - Both inserts happen in one transaction in the repository.
-- Known limit (build plan Phase 8): someone with database access plus
-- audit logs could still correlate timing within an hour. If that
-- threat matters, a blinded-token scheme is needed; raise it with the
-- HOD before a real election. Audit events for ballots cast are also
-- hour-truncated in the service to avoid widening that window.
-- Windows are enforced on the server using server time; opens_at /
-- closes_at are UTC (TIMESTAMPTZ), displayed in Africa/Lagos.

-- ---------------------------------------------------------------------
-- Elections: admin-created. status: draft (not visible to students),
-- published (visible; castable only inside the window), voided
-- (frozen by admin with a reason; no casting, tallies admin-only).
-- results_published_at stamps the admin publication after close.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS elections (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title                TEXT NOT NULL CHECK (btrim(title) <> '' AND char_length(title) <= 200),
  description          TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 4000),
  rules                TEXT NOT NULL DEFAULT '' CHECK (char_length(rules) <= 8000),
  status               TEXT NOT NULL DEFAULT 'draft'
                       CHECK (status IN ('draft', 'published', 'voided')),
  opens_at             TIMESTAMPTZ NOT NULL,
  closes_at            TIMESTAMPTZ NOT NULL,
  results_published_at TIMESTAMPTZ,
  results_published_by UUID REFERENCES users (id) ON DELETE SET NULL,
  voided_at            TIMESTAMPTZ,
  voided_by            UUID REFERENCES users (id) ON DELETE SET NULL,
  void_reason          TEXT CHECK (void_reason IS NULL OR char_length(void_reason) <= 1000),
  created_by           UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at           TIMESTAMPTZ,
  CHECK (closes_at > opens_at),
  CHECK (status <> 'voided'
         OR (voided_at IS NOT NULL
             AND void_reason IS NOT NULL AND btrim(void_reason) <> ''))
);

CREATE INDEX IF NOT EXISTS elections_window_idx
  ON elections (opens_at, closes_at, id)
  WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------------
-- Offices: one ballot question each. eligibility_level NULL means all
-- students; otherwise only that class-list level may vote for the
-- office (checked server-side against the linked students row).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS election_offices (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  election_id       UUID NOT NULL REFERENCES elections (id) ON DELETE CASCADE,
  title             TEXT NOT NULL CHECK (btrim(title) <> '' AND char_length(title) <= 200),
  eligibility_level TEXT CHECK (eligibility_level IS NULL
                                OR eligibility_level IN ('100L','200L','300L','400L','500L')),
  sort_order        INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at        TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS election_offices_title_unique
  ON election_offices (election_id, lower(btrim(title)))
  WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS election_offices_election_idx
  ON election_offices (election_id, sort_order, id)
  WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------------
-- Candidates: per office. Withdrawal is a timestamp, not a delete, so
-- ballots already cast for a withdrawn candidate remain countable and
-- auditable in aggregate. Structural changes are service-restricted
-- to before opens_at.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS election_candidates (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  office_id    UUID NOT NULL REFERENCES election_offices (id) ON DELETE CASCADE,
  name         TEXT NOT NULL CHECK (btrim(name) <> '' AND char_length(name) <= 200),
  manifesto    TEXT NOT NULL DEFAULT '' CHECK (char_length(manifesto) <= 4000),
  sort_order   INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  withdrawn_at TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at   TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS election_candidates_office_idx
  ON election_candidates (office_id, sort_order, id)
  WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------------
-- Participation: one row per (election, voter, office). The unique
-- constraint is the one-vote-per-office enforcement; the service
-- checks first for a friendly error and this constraint is the
-- backstop under concurrency. cast_hour is truncated to the hour.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS election_participation (
  election_id UUID NOT NULL REFERENCES elections (id) ON DELETE RESTRICT,
  office_id   UUID NOT NULL REFERENCES election_offices (id) ON DELETE RESTRICT,
  voter_id    UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  cast_hour   TIMESTAMPTZ NOT NULL
              CHECK (cast_hour = date_trunc('hour', cast_hour)),
  PRIMARY KEY (election_id, voter_id, office_id)
);

CREATE INDEX IF NOT EXISTS election_participation_turnout_idx
  ON election_participation (election_id, office_id);
CREATE INDEX IF NOT EXISTS election_participation_voter_idx
  ON election_participation (voter_id, election_id);

-- ---------------------------------------------------------------------
-- Ballots: aggregate-countable choices with no voter link. See the
-- header comment. Do not add voter, session, IP, user-agent,
-- idempotency, or precise-time columns to this table.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ballots (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  election_id  UUID NOT NULL REFERENCES elections (id) ON DELETE RESTRICT,
  office_id    UUID NOT NULL REFERENCES election_offices (id) ON DELETE RESTRICT,
  candidate_id UUID NOT NULL REFERENCES election_candidates (id) ON DELETE RESTRICT,
  cast_hour    TIMESTAMPTZ NOT NULL
               CHECK (cast_hour = date_trunc('hour', cast_hour))
);

CREATE INDEX IF NOT EXISTS ballots_tally_idx
  ON ballots (election_id, office_id, candidate_id);

-- ---------------------------------------------------------------------
-- Ballot submissions: double-submit / idempotency guard. Stores only
-- hashes: the client idempotency key is SHA-256 hashed, and the
-- payload fingerprint is an HMAC under a server secret (service-side)
-- so the small candidate space cannot be brute-forced from this table
-- alone. No choices are stored. cast_hour is coarse like the rest.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ballot_submissions (
  election_id     UUID NOT NULL REFERENCES elections (id) ON DELETE RESTRICT,
  voter_id        UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  idempotency_key_hash TEXT NOT NULL CHECK (idempotency_key_hash ~ '^[0-9a-f]{64}$'),
  payload_hmac    TEXT NOT NULL CHECK (payload_hmac ~ '^[0-9a-f]{64}$'),
  offices_count   INTEGER NOT NULL CHECK (offices_count > 0),
  cast_hour       TIMESTAMPTZ NOT NULL
                  CHECK (cast_hour = date_trunc('hour', cast_hour)),
  PRIMARY KEY (election_id, voter_id, idempotency_key_hash)
);
