<!--
| Copyright       | Association of Software Engineering Students (ASES) |
| Author          | Aboyisalive                                           |
| Last changed by | Aboyisalive                                           |
-->

# Security foundation (Phase 0/1)

Implements the feasible-without-secrets part of Phase 0 (stop the exposure)
and Phase 1 (foundation) from the MyASES build plan. No database or email
provider is configured yet, so real accounts do not exist and every gated
surface fails closed.

## What changed

- **Demo auth removed.** `lib/demo-admin.ts` (every visitor is admin) and
  `lib/demo-session.ts` (localStorage session, any email/phone signs in) are
  deleted. Nothing in the app mints a session yet.
- **Server-gated shells.** `proxy.ts` (Next.js 16 proxy convention) requires
  a verified signed session for `/portal/*` (any active role) and `/admin/*`
  (admin only), redirecting everyone else to `/login`. The portal/admin
  layouts re-check with `requirePrincipal` (`lib/server/auth.ts`) before
  rendering, so a proxy matcher mistake cannot expose the shells.
- **Signed session primitive** (`lib/security/session.ts`): HMAC-SHA256
  token in an HTTP-only, SameSite=Lax cookie (`myases-session`), 15-minute
  life per `spec/auth.md` section 5. Verification rejects forged, expired,
  malformed, disabled, and unknown-role tokens, and treats a missing or
  short `AUTH_SESSION_SECRET` (< 32 chars) as unconfigured.
- **Honest closed login/signup.** `/login` and `/signup` collect nothing and
  say accounts are not open yet. There is no demo sign-in.
- **Security headers** on every route via `next.config.ts`
  (`lib/security/headers.ts`): CSP locked to `'self'`, `frame-ancestors
  'none'`, nosniff, `X-Frame-Options: DENY`, referrer/permissions policies,
  COOP/CORP, and HSTS in production (no preload — the domain is undecided).
- **Primitives with unit tests** (`lib/security/`, `tests/security.test.ts`,
  run by `bun run test` = `node --test`):
  - `roles.ts` — role allowlists, fail-closed `authorize`.
  - `rate-limit.ts` — fixed-window limiter. Per-isolate on Workers: blunts
    bursts, not a distributed limit. `proxy.ts` applies it (60/min/IP) plus
    a same-origin check to state-changing `/api/*` requests.
  - `csrf.ts` — double-submit token + same-origin (Origin/Referer, optional
    `APP_ORIGIN` pinning) checks.
  - `audit.ts` — audit event shape with metadata sanitization (sensitive
    keys redacted, non-primitives dropped). Only an in-memory sink exists;
    events do not persist until the Phase 2 `audit_log` table lands.
  - `env.ts` — reports missing auth config by name only, never values.
- **CI** (`.github/workflows/ci.yml`): lint, typecheck, unit tests, build on
  push to `main`/`feat/**` and on pull requests. It never deploys.
- **`.env.example`** documents the required variables; real secrets stay in
  `.env.local` / `.dev.vars` locally and the Cloudflare secret store in
  production.

## Deliberately not done (needs decisions/secrets)

- Account issuance: class-list-gated signup, email verification codes,
  password hashing, refresh-token rotation/replay detection, logout —
  Phase 2, gated on `DATABASE_URL` + email provider + the open decisions in
  build plan section 2 / `spec/auth.md` section 10. `createSessionToken`
  exists for that phase; no route calls it.
- Durable audit log and shared-store rate limiting (database/Durable
  Object) — same dependency.
- Nonce-based CSP: `script-src` keeps `'unsafe-inline'` because Next.js
  injects inline bootstrap scripts; nonces force dynamic rendering on every
  page, a tradeoff to make deliberately, not by accident.
- Confirming the Worker-to-Postgres path (Hyperdrive or pooled driver).
- Demo/sample content labelling on public pages is the public slice's work;
  portal/admin sample data is now behind the gate but still sample data.

## Verifying the gate locally

With no `AUTH_SESSION_SECRET` set, `bun run build && bun run start`, then
`curl -i localhost:3000/admin` and `curl -i localhost:3000/portal` both
redirect to `/login?next=...`, and `/login` shows the closed state.
