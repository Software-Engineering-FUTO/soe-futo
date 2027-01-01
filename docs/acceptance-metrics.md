# Acceptance metrics (pilot, 100L–300L)

Build-plan section 7 targets, each with how it is measured. No
analytics tooling is wired yet (and the privacy page promises none),
so every metric below is measured from the database / audit log /
manual count — never third-party tracking. Record a baseline at
pilot start and weekly during the pilot in the ops log.

| Target | Metric | Source | Query / method |
| --- | --- | --- | --- |
| 100% of official notices on MyASES first | notices posted on MyASES before any WhatsApp share | audit log `content.published` + rep log | weekly: count official notices in `notices` vs rep-reported shares; any share without a prior MyASES post is a miss, named in the weekly note |
| 70% of 100L–300L registered | verified accounts ÷ class-list rows (100L–300L) | `users` ⋈ `students` | `SELECT s.level, count(u.id) FILTER (WHERE u.status='active' AND u.deleted_at IS NULL), count(*) FROM students s LEFT JOIN users u ON u.student_id=s.id WHERE s.level IN ('100L','200L','300L') GROUP BY s.level` |
| 50% weekly active (100L–300L) | distinct users with a session refresh or portal action in 7 days ÷ registered | `refresh_tokens.last_used_at`, audit log | distinct `user_id` where `last_used_at > now() - interval '7 days'`; report alongside registered count, not raw signups |
| 80% of courses with outline + ≥1 resource | courses with non-empty outline and ≥1 approved resource ÷ approved courses | `courses`, `resources` | per level and overall; list the missing courses by code for the department to chase |
| 20 showcase projects | approved public projects | `projects` (Phase 6) | count where approval = approved and not deleted |
| Staff/reps post without a developer | notices/timetable/materials published by non-admin, non-developer accounts | audit log actor role | count `content.published`/`content.approved` by actor role; goal is reps/lecturers publishing unaided — log any developer intervention |

## Notification health (Phase 9, pilot-critical)

- Queue depth + dead-letter count: `SELECT status, count(*) FROM notification_jobs GROUP BY status` — dead > 0 needs a same-week look at `last_error`.
- Delivery lag: p95 of `sent_at - created_at` for the week; target < 30 min (cron every 15 min + one retry).
- Opt-out rate per kind from `notification_preferences`; a spike means notices are too frequent or irrelevant, not a bug to "fix" by removing the switch.

## Gates

- Demo → pilot: HOD approval, after the hardening checklist in
  `docs/pilot-hardening.md` is green.
- Pilot → full system: usage (the targets above) and funding.
- Report misses plainly with the number and the reason; do not
  redefine a metric mid-pilot to make it pass.
