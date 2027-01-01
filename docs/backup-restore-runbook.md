# Backup & restore runbook (Phase 10)

Target state from the build plan: encrypted backups to R2, with a
restore drill before the pilot. Today no production database or R2
bucket is wired, so this runbook is the procedure to execute — and
drill — the moment they are. Nothing here has been run against a real
database yet; do not claim otherwise.

## What must be backed up

| Data | Where | Why |
| --- | --- | --- |
| PostgreSQL (all tables) | managed Postgres | accounts, notices, dues, ballots, audit log |
| Private R2 bucket | materials, dues evidence, reports | files the DB only references by key |
| Public R2 bucket | public assets | rebuildable, but cheap to include |
| Secrets inventory | Cloudflare secret store | names + where values live; never values in git |

The audit log and ballot tables are the records that must survive
even a hostile restore: never restore an older audit log over a
newer one without HOD/admin sign-off recorded in the incident note.

## Backup procedure (daily + before every migration/deploy)

1. `pg_dump --format=custom --no-owner "$DATABASE_URL" > myases-$(date -u +%F-%H%M).dump`
   from a machine that is not the Worker (CI job or admin laptop).
2. Encrypt before upload: `age -r <backup-public-key> -o ….dump.age ….dump`
   (or the provider's equivalent). The private key lives offline with
   two named holders; a backup nobody can decrypt is not a backup.
3. Upload to the **private** R2 bucket under `backups/db/` with a
   lifecycle rule: keep 14 daily, 8 weekly, 6 monthly. Verify the
   uploaded size and checksum (`sha256sum`) against the local file.
4. R2 private bucket: enable versioning if the plan allows; otherwise
   weekly `rclone sync` to a second bucket/account. Record the sync
   in the ops log.
5. Log date, size, checksum and operator in the ops log. A backup
   with no log entry is assumed not to exist.

## Restore drill (before pilot, then quarterly)

1. Provision a throwaway Postgres (local Docker is fine) and a
   scratch bucket. Never drill against production.
2. Download the latest `.dump.age`, decrypt, `pg_restore` into the
   scratch database. Time it; record the duration (that is the real
   recovery-time estimate).
3. Run migrations forward to head; run the test suite's data checks
   or at minimum: row counts per table vs the backup log, one admin
   login, one notice read, `notification_jobs` counts by status.
4. Spot-check three private-bucket object keys from the restored DB
   actually download.
5. Write the drill result (date, backup used, duration, problems)
   into the ops log and fix every problem found before the pilot.

## Real restore (incident)

1. Freeze writes first: put the Worker in maintenance mode / disable
   signup, voting and dues confirmation. Announce on the public site.
2. Identify the last known-good backup (before the incident, after
   the last migration that production ran).
3. Restore to a **new** database; point staging at it; verify as in
   the drill. Only then switch production `DATABASE_URL`.
4. Reconcile the gap: audit log entries, dues payments and ballots
   cast between backup and incident are the loss window — list them
   from provider/Cloudflare logs where possible and tell the HOD
   exactly what was lost. Ballot secrecy rules still apply: report
   counts, never choices.
5. Unfreeze, watch error rates and `notification_jobs` dead-letter
   count, write the incident note.

## Related runbook entries still to write

Revoking all sessions (rotate `AUTH_SESSION_SECRET` + truncate
`refresh_tokens`), rolling back a timetable (Phase 4 revision
history), freezing an election (Phase 8) — add each as its feature
lands, in this file.
