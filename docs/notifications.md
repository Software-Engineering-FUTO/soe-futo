# Notifications (Phase 9 / FR-10)

Email for level notices, dues deadlines, ballot open/close and
submission status changes. Web push is out of scope until after the
pilot. Official notices post to MyASES first; WhatsApp shares carry the
canonical source link.

## What exists

- `lib/db/migrations/0009_notifications.sql` — `notification_jobs`
  queue + `notification_preferences` + `users.deleted_at`.
  (0005/0006 = Phase 5/6 slice, 0007/0008 = Phase 7/8 slice, built in
  parallel; this slice owns 0009.)
- `lib/notifications/` — types, templates, queue worker step,
  store contract, PostgreSQL adapter, fail-closed factory, settings
  HTTP handlers.
- `app/api/portal/notification-preferences` (GET/POST) and
  `app/api/portal/account/delete` (POST), driven from
  `/portal/settings`.

## How a producer enqueues

```ts
import { getNotificationDeps } from "@/lib/notifications/factory";
import { enqueueNotification } from "@/lib/notifications/queue";

const deps = getNotificationDeps(); // null until DB + email wired
if (deps) {
  await enqueueNotification(deps.store, {
    userId,
    recipientEmail,               // snapshot; lower-case
    kind: "level_notice",
    payload: { title, level: "200L", path: `/announcements/${id}` },
    dedupeKey: `notice:${id}:${userId}`,  // re-enqueue is a no-op
  });
}
```

Rules: one job per recipient; opt-outs are checked at enqueue;
payloads carry display strings and a canonical **path** only (the host
comes from `APP_ORIGIN` at render time); never put codes, tokens or
reg numbers in a payload. A producer failure to enqueue must never
fail the user action — the in-app notice is the record, email is a
pointer to it.

## Worker + retry

`processDueJobs({ store, sender, originValue })` claims due jobs
atomically (`FOR UPDATE SKIP LOCKED`, stale `sending` locks reclaimed
after 15 min), renders, sends. Failure retries with backoff
1m → 5m → 25m → ~2h → ~10h (cap 12h, jittered); after `max_attempts`
(default 5) the job is `dead` for admin review, never auto-retried.

Fail-closed: with no sender wired the worker claims and sends
nothing; with no `APP_ORIGIN` it refuses to send link-less mail.
Today no database driver or email provider is wired in this repo, so
`getNotificationDeps()` returns null and the settings APIs answer 503
— the same honest-closed state as auth/portal.

## Cron Trigger (not yet enabled — deliberate)

The intended schedule is every 15 minutes:

```jsonc
"triggers": { "crons": ["*/15 * * * *"] }
```

This is **commented out in `wrangler.jsonc`** because the OpenNext
worker entry (`.open-next/worker.js`) exports no `scheduled()` handler
yet: enabling the trigger today would fire invocations that error
every 15 minutes and send nothing. Enable it in the same change that
adds a custom worker entry wrapping the OpenNext handler with:

```ts
async scheduled(_event, env, ctx) {
  ctx.waitUntil(runNotificationWorker(env)); // processDueJobs(...)
}
```

Until then the worker step can be run manually from any server
context that has the wired store + sender.

## WhatsApp canonical sharing

`whatsappShare({ title, path })` in `lib/notifications/templates.ts`
builds the share text with the canonical MyASES link last and a
`wa.me` URL. Without `APP_ORIGIN` it returns `hasAbsoluteLink: false`
so the UI can warn instead of sharing a broken link.

## Wiring checklist (when providers are chosen)

1. Postgres driver/Hyperdrive → `SqlExecutor` →
   `createPostgresNotificationStore`.
2. Email provider adapter implementing `NotificationSender`
   (throw on failure) + verified sending domain.
3. Env: `DATABASE_URL`, `EMAIL_PROVIDER_API_KEY`, `EMAIL_FROM`,
   `APP_ORIGIN` (all required; factory fails closed otherwise).
4. Run migration 0009, add the `scheduled()` handler, uncomment the
   cron trigger, send a test notice to an admin account, watch
   `notification_jobs` go queued → sent.
