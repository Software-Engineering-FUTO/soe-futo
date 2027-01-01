# Pilot hardening pass (Phase 10)

Vulnerability pass, accessibility pass and privacy/terms review for
the 100L–300L pilot. Scope honesty: this is a code/config review of
this branch, not a penetration test, and several surfaces (database,
email provider, R2, dues, voting) are still fail-closed or in
parallel slices. Re-run this pass after those merge and before the
HOD demo→pilot gate.

## Headers / CSP

All routes get the headers from `lib/security/headers.ts` via
`next.config.ts`. This slice added `worker-src 'self' blob:`,
`manifest-src 'self'` and `X-Permitted-Cross-Domain-Policies: none`.

Already in place and verified by `tests/security.test.ts`:
CSP `default-src 'self'`, `object-src 'none'`,
`frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`;
`X-Content-Type-Options: nosniff`; `X-Frame-Options: DENY`;
`Referrer-Policy: strict-origin-when-cross-origin`;
`Permissions-Policy` denying camera/mic/geolocation/payment/usb;
COOP/CORP `same-origin`; HSTS in production (no `preload` — domain
undecided).

Known tradeoffs, deliberate:
- `script-src 'unsafe-inline'`: Next.js inline bootstrap. Removing it
  needs nonce CSP, which forces dynamic rendering everywhere. Revisit
  after the pilot; the rest of the CSP still blocks exfiltration
  targets (`connect-src 'self'`).
- No COEP `require-corp`: would break any future cross-origin embeds
  for marginal gain on a same-origin site. Revisit if embeds appear.
- Verify on the deployed Worker (not just `next start`) once staging
  exists: `curl -sI https://<staging>/ | grep -iE 'content-security|strict-transport|x-frame'`.

## Application checks (this branch)

- Auth/portal/settings APIs fail closed (503) with no DB/email wired;
  identity comes from the verified session cookie only; forged
  body `userId`/`role` fields are rejected as unknown fields.
- Mutations require same-origin + CSRF double-submit; state-changing
  `/api/*` is rate-limited in `proxy.ts`, settings mutations again in
  the handler.
- Notification payloads are HTML-escaped, subjects single-line,
  canonical paths allowlisted to same-site paths (no open redirect /
  header injection via notice titles).
- Account deletion requires password re-entry + typed confirmation;
  deletion is transactional and idempotent; unknown vs already-deleted
  accounts are indistinguishable.
- Audit metadata is allowlist-sanitized (no emails/tokens/codes).
- Secrets: `.env`/`.dev.vars` git-ignored; env status helpers report
  missing variable **names** only.

## Dependency audit (2026-01-01, this branch)

`bun audit` findings are all in **build/dev tooling** transitive deps
(eslint, @opennextjs/cloudflare, shadcn CLI chains): cross-spawn
(critical/high, Windows command injection), js-yaml (high, resource
consumption), minimatch/glob/@isaacs/nonrecursive-glob-match
(moderate/low DoS/cache issues). None are in the shipped Worker
runtime bundle, and the cross-spawn issues are Windows-only; the
exposure is a developer/CI machine running lint/build with hostile
input, which our pipeline does not take. Still: schedule a dependency
upgrade PR (eslint/opennext/shadcn chains) before the pilot and turn
on Dependabot alerts; do not bundle the upgrade into feature slices.
Re-run `bun audit` in CI and fail on **runtime**-dependency findings.

## Accessibility pass

Checked/fixed in this slice:
- Portal shell gained a skip-to-content link and a `<main id="main">`
  landmark target (marketing already had one).
- Global `:focus-visible` outline now covers buttons/inputs/selects/
  textareas, not only links; `prefers-reduced-motion` disables the
  reveal animation and smooth scrolling.
- Settings switches are real checkboxes with `role="switch"`, labels
  and described-by help; delete flow labels + live-region status;
  touch targets ≥ 44px (`min-h-11`).
- Contrast: body `#111` on white (15.9:1), muted `#6b6b6b` on white
  (5.3:1), primary green `#018829` on white (~4.6:1, AA for normal
  text), gold-on-dark token already fixed in globals.css (4.9:1).
  Base text is 16px; `text-sm` is 13px and used only for secondary
  text — watch it in dense tables (dues/admin slices).
- Keyboard: portal nav, sheet menu and settings are native links/
  inputs; verify focus order in the sheet and dialogs during pilot
  testing with a keyboard only.

Still to verify with real content: timetable table semantics on
mobile, chart/colour-only status indicators in dues/voting slices,
and screen-reader pass over signup → verify → portal home.

## Privacy / terms review

- `/privacy` updated: notification emails + preferences, account
  deletion (what is removed vs kept), terms cross-link. The
  "accounts not open yet" honesty framing is unchanged.
- `/terms` added (what MyASES is/is not, accounts, acceptable use,
  canonical-notice sharing, availability) and added to the sitemap.
- Open before pilot: named data-protection contact, legal operator
  decision, database/email providers named once chosen, retention
  periods per record type, HOD review of both pages.
- Right-to-delete: implemented in `lib/account/delete.ts` + settings
  UI, tested end to end at the service/HTTP layer. When dues/ballot/
  submission tables land (Phases 6–8), their personal rows must join
  the deletion transaction (ballots stay anonymous; participation
  rows must be deleted) — flagged in the code header.

## Pre-pilot checklist

- [ ] Merge slices 5–8; re-run this pass on the integrated branch.
- [ ] Dependency upgrade PR; `bun audit` clean for runtime deps.
- [ ] Staging deploy; verify headers + cron `scheduled()` handler.
- [ ] Backup taken + restore drill logged (backup-restore-runbook.md).
- [ ] Load test on staging, throttled profile (load-test.md).
- [ ] Privacy/terms HOD review; data-protection contact published.
- [ ] Acceptance metrics baseline recorded (acceptance-metrics.md).
