<!--
| Copyright       | Association of Software Engineering Students (ASES) |
| Author          | Aboyisalive                                           |
| Last changed by | Aboyisalive                                           |
-->

# Dues and e-voting (Phases 7 and 8)

Departmental dues (FR-7) and e-voting (FR-6), built on the Phase 4
portal patterns: fail-closed factory, server-side role checks against
the stored user record, atomic audit rows, no demo data in the API.

## Status: built, not live

No database driver is wired in this repo yet, so
`getDuesVotingService()` returns null and every endpoint below
answers a generic 503. The portal pages then show the clearly
labelled sample preview ("Live dues/voting are not available yet").
Wiring a real `SqlExecutor` (Hyperdrive/pooled driver decision,
build plan Phase 1) plus running migrations `0007_dues.sql` and
`0008_elections.sql` is what turns this on. Nothing here deploys
itself.

Environment: `DATABASE_URL` and `BALLOT_HMAC_SECRET` (at least 32
characters; falls back to `AUTH_SESSION_SECRET`, domain-separated in
the service). See `.env.example`.

## Dues (Phase 7)

- Money is integer kobo everywhere. Balance = owed minus CONFIRMED
  payments only; pending and rejected never reduce it.
- Admin creates/edits/archives dues items (name, amount, applicable
  levels, deadline, payment instructions). Departmental/ASES dues
  only — university and School fees never appear here.
- Students, class reps and dues officers submit a payment reference
  (teller/provider) for items applicable to their class-list level.
  It starts `pending`. Evidence metadata (private-bucket key) is
  accepted by the API; the upload control stays disabled in the UI
  until private storage is wired, and the copy says so.
- Only an admin or dues officer OTHER than the payer may confirm or
  reject (service rule + DB CHECK). Rejection requires a reason.
  Confirming issues a printable receipt in the same transaction.
- One live claim per (item, reference): the same reference cannot be
  claimed twice while pending/confirmed; a rejected reference may be
  resubmitted after correction. Confirmed + pending cannot exceed
  the amount owed.
- Reconciliation (admin/dues officer): per-level totals, outstanding
  list, CSV export. Exports are audit-logged and formula-injection
  guarded.

Endpoints (all fail-closed, CSRF + rate limits on mutations):
`GET /api/portal/dues/summary`, `GET .../dues/items`,
`POST .../dues/items/create|update`,
`POST .../dues/payments/submit`, `GET .../dues/payments/pending`,
`POST .../dues/payments/confirm|reject`, `GET .../dues/receipt`,
`GET .../dues/receipts/mine`, `GET .../dues/reconciliation`,
`GET .../dues/reconciliation/export`.

## E-voting (Phase 8)

- Admin creates elections (offices, candidates, per-office
  eligibility: all students or one level, window, published rules),
  publishes drafts, voids with a reason, publishes results after
  close, and exports aggregate tallies as CSV. Offices/candidates
  cannot change once voting opens; window changes are audit-logged
  with old and new values.
- Only student/class-rep accounts cast, only for offices their
  class-list level is eligible for, only inside the server-time
  window `[opens_at, closes_at)`. The Postgres adapter re-checks
  the window inside the cast transaction using the database clock.
- One vote per voter per office: `election_participation` unique
  constraint. Ballots live in a separate table with election,
  office, candidate and a coarse hour timestamp — no voter
  reference, no idempotency key, no precise time. Participation,
  ballots, the idempotency record and the audit row insert in one
  transaction. Ballot-cast audit events are hour-truncated and
  carry no choices.
- Double-submit: one idempotency key per reviewed ballot. A retry
  with the same key and choices returns the original outcome (even
  after close); the same key with different choices conflicts.
  Only hashes are stored; the payload fingerprint is an HMAC under
  a server secret so the small candidate space cannot be
  brute-forced from the table.
- Turnout counts are live for all viewers. Tallies: admin anytime,
  everyone else only after close or after results are published.
- Known limit (build plan Phase 8): someone with database access
  plus audit logs could correlate timing within an hour. If that
  threat matters, a blinded-token scheme is needed — raise it with
  the HOD before a real election.

Endpoints: `GET /api/portal/voting/elections`,
`GET .../voting/election?id=`, `POST .../voting/elections/create|
update|publish|void|publish-results`, `POST .../voting/offices/add`,
`POST .../voting/candidates/add|withdraw`, `POST .../voting/cast`
(stricter rate limit), `GET .../voting/results/export?id=`.

## Decisions taken here (flagged for review)

- Voters are student/class_rep only; lecturer/dues_officer/admin
  cannot cast. Payers are student/class_rep/dues_officer (so an
  officer can pay their own dues; someone else must confirm).
- Partial dues payments are allowed; overpayment is refused.
- A ballot may cover a subset of eligible offices; the voter can
  return for the rest before close.
- Late dues submissions (after deadline) are accepted and flagged
  overdue rather than blocked.
