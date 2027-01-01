<!--
| Copyright       | Association of Software Engineering Students (ASES) |
| Author          | Aboyisalive                                         |
| Last changed by | Aboyisalive                                         |
-->

# MyASES — decisions needed before real implementation

Status as of this branch (`feat/myases-integrated`, integrating
public + portal/admin demo shells + Phase 0 security): portal, admin,
voting, dues, SIWES/projects and events are **demo UI shells on sample
data only**, now behind the Phase 0 fail-closed gate — anonymous
visitors cannot open them, and `/login`/`/signup` are closed ("accounts
not open yet", no credentials collected, no demo session). There are
still no real accounts: the Phase 2 auth core and API routes now exist
in this branch (see below) but are unwired and fail closed, and no
screen reads or writes real records. Nothing in this branch may be
presented, deployed or described as the real system; the deployed site
must keep the closed login and the demo/sample labelling.

**Phase 2 auth API status (2027-01-01).** `POST
/api/auth/{login,signup,verify,resend,refresh,logout,logout-all}` and
`GET /api/auth/me` are wired in `app/api/auth/` on top of
`lib/auth/http.ts` and the fail-closed factory in `lib/auth/factory.ts`.
Because no database executor or email mailer is wired yet,
`getAuthService()` returns null in deployment and every endpoint
answers an honest 503 ("Accounts are not open yet.") — routes being
present does not open accounts. Opening them still needs, in order:
the Worker→PostgreSQL path (Hyperdrive or pooled driver) with a real
`SqlExecutor` wired to `lib/auth/postgres-store.ts`, a real mailer
satisfying `AuthMailer`, and the env/secrets in `.env.example`
(`DATABASE_URL`, `AUTH_SESSION_SECRET` ≥ 32 chars,
`EMAIL_PROVIDER_API_KEY`, `EMAIL_FROM`, `AUTH_SIGNUP_ENABLED=true`).
Cookie-authenticated endpoints (refresh, logout, logout-all)
additionally require the `x-myases-csrf` header echoing the
`myases-csrf` cookie set at login/verify/refresh.

Agents must not guess the decisions below. Each one changes schema,
flows, copy or who is allowed to do what. Record each answer, who made
it, and the date in this file (or its successor) before building on it.

## 1. Section 2 decisions (MyASES Build Plan §2)

These are the eight decisions the build plan says to make before
Phase 2 (accounts and access). Proposed defaults are the plan's, not
decisions already taken.

1. **Domain.** `asesfuto.com`, a university subdomain, or another
   MyASES-owned domain. `accessphoto.com` is excluded — it has not
   been purchased and must not be used. Blocks: production URLs in
   email links, cookie scope, sender domain (SPF/DKIM/DMARC), and any
   public-facing copy that names the site.
2. **Product name.** "MyASES", or keep "Software Engineering — FUTO"
   and `soe-futo`. The SRS says MyASES, the live hero and this branch
   say "Software Engineering — FUTO", and the repo is `soe-futo`.
   Blocks: hero/nav/footer copy, email sender name, page titles.
   Do not rename public copy until this is answered.
3. **ASES hub link.** Link, embed, or shared login. Proposed default:
   link now, shared login later. Blocks: nav/portal entry points and
   whether auth must be designed for cross-site sign-in from day one.
4. **Password policy and session lifetimes.** Proposed default:
   minimum 10 characters, no composition rules, breached-password
   check, access token 15 minutes, refresh token 30 days with
   rotation (matches `spec/auth.md` §5). Also settle: login credential
   itself — email + password as proposed in `spec/auth.md` §3, vs the
   overview notes' email + phone, vs email + matric number
   (`spec/overview.md` §15.3). Blocks: signup/login forms, `users`
   and session schema, rate-limit rules.
5. **Approvers.** Who approves level progression, 400L reg-number
   backfill, name mismatches, dues confirmation, and election
   disputes. Proposed default: a named dues-officer role for dues,
   admin for everything else. Each needs a named role (and a named
   person or office) before the matching backend work starts.
6. **Staff, rep and admin provisioning.** Proposed default: admin
   creates these accounts, outside student signup. Blocks: role
   model, admin account-management screens, and how the first admin
   account is created and recovered.
7. **Email fallback.** Proposed default: class-rep in-person
   confirmation, recorded as a manual admin action; no self-serve
   fallback. Blocks: signup verification flow and its audit events
   when a student's email bounces or is unreachable.
8. **Real content.** Real course list, announcements and staff
   contacts, provided by the department. Demo content is removed once
   these exist. Known conflict to resolve with the real list: demo
   data lists SEN202 as Object-Oriented Programming, the SRS lists
   SEN202 as Software Requirements. Blocks: replacing any sample
   content with official-looking content.

Related open questions that gate the same work (from `spec/auth.md`
§10, `spec/overview.md` §15 and `docs/BUILD_PLAN.md` §5–§6): result
calculator timing; "log out everywhere" and account-deletion
expectations under the Nigeria Data Protection Act 2023; ballot
secrecy architecture, tally/export permission and election dispute
process; dues partial payments, duplicate references, evidence
retention and the authority to collect departmental dues (including
amending overview §7's "no fee payments" to distinguish
university/School fees — out — from departmental/ASES dues recording
— in); submission reviewer assignment and acceptable file
types/sizes; pilot scope vs final-year (500L) features.

## 2. Infrastructure blockers

### Database

- What exists: a `students` table (`lib/db/schema.sql`, seed/migrate
  via `lib/seed.ts`, `lib/db/migrate.ts`, Makefile targets) driven by
  a `DATABASE_URL` from `.env` / `.dev.vars` for local tooling.
- What is missing: any confirmed path for the deployed Cloudflare
  Worker to reach PostgreSQL. `wrangler.jsonc` currently declares no
  Hyperdrive binding and no database binding of any kind, and no
  pooled driver is configured in the app. Until this is decided and
  recorded (Hyperdrive vs a pooled HTTP driver vs a separate API
  service per `spec/overview.md` §8), no real auth or module endpoint
  can be built or tested against production shape.
- Also undecided: where the production database lives, who owns it,
  backup/restore ownership, and how migrations run before deploy.
  Reg numbers are not unique in the source data and 400L rows have
  none — do not add a unique constraint on `reg_number`, and 400L
  signup stays closed until backfill (decision 5).

### Email

- What exists: nothing. No transactional email provider, sender
  domain, or template code is in the repo; the only planned email is
  the signup verification code in `spec/auth.md`.
- Needed before Phase 2 can work end to end: provider choice, a
  verified sending domain (depends on decision 1) with SPF/DKIM/
  DMARC, sender name/address (depends on decision 2), bounce
  handling, and the in-person fallback (decision 7). Notification
  email (FR-10: dues deadlines, ballot open/close, submission status)
  additionally needs an outbox/queue design — see
  `docs/BUILD_PLAN.md` §3.
- Until email exists, signup verification cannot be real; the demo
  signup shows its code on screen and must stay labelled that way.

### File storage (R2)

- What exists: nothing. `wrangler.jsonc` declares no R2 bucket
  binding; there is no upload, download or signed-URL code.
- Needed before materials/past questions (FR-5), dues evidence
  (FR-7) or SIWES/project files (FR-8) can be real: two buckets
  (public assets; private files), private files served only through
  short-lived signed URLs, upload type/size limits, malware/abuse
  handling, retention and deletion rules, and who may approve an
  upload before students see it. Evidence/report retention must be
  agreed before upload opens, not after.

### Exposure that must not ship as-is

- `lib/demo-admin.ts` makes every visitor an admin and the demo login
  accepts any email. Before any production deploy that includes
  these routes, either the demo routes are removed/gated, or real
  role checks replace them (build plan Phase 0). Demo notices/events
  must stay clearly labelled sample content until decision 8 lands.

## 3. Exact next implementation order

Do these in order; do not start a step whose decisions/blockers above
are still open.

1. **Decisions sign-off.** Answer §1 items 1–8 (at minimum 4–7
   before auth schema; 1–3 before public copy/email; 8 before real
   content) and the FR-7 "no fee payments" wording conflict. Record
   answers and owners in this file.
2. **Phase 0 — stop the exposure.** Remove or gate `lib/demo-admin.ts`
   and the demo login in any production path; keep demo content
   labelled sample. Verify `/admin` is not reachable without a real
   admin session before redeploying.
3. **Foundation.** CI (lint, type check, tests, build), test harness
   for server logic, audit-log primitive, server-side role-check
   helper, CSRF protection, rate-limit helper, environment/secret
   config. Confirm and record the Worker→PostgreSQL path (Hyperdrive
   or pooled driver) in `wrangler.jsonc` and the README.
4. **Email provider setup.** Provider, sending domain + SPF/DKIM/
   DMARC, templates in code. Needed by step 5; can run alongside
   step 3 once decisions 1, 2 and 7 are answered.
5. **Accounts and access (FR-2).** Class-list-gated signup, hashed
   6-digit verification codes (10-minute life, 5 attempts, 60-second
   resend invalidating the previous code), email + password login
   with generic failures, HTTP-only cookie sessions with rotating
   refresh tokens and family replay detection, logout /
   log-out-everywhere, audit events. 400L signup stays flag-closed
   until reg-number backfill. No session data in `localStorage`.
6. **`/mock` move** (`spec/auth.md` §8): move today's demo pages —
   including the portal/admin/module shells on this branch — under
   `/mock/...` unchanged, and rebuild real routes behind the real
   login with empty states. Demo labelling must survive the move; no
   real data may be wired into a page still driven by the demo level
   switcher.
7. **R2 storage.** Provision public + private buckets and bindings,
   signed-URL serving for private files, upload limits and approval
   states. Needed by steps 9–11; can run alongside step 6.
8. **Public site on real data (FR-1).** Correct product name and
   "Student portal"/login actions (decisions 1–3), database-backed
   announcements/timetable/courses/staff/events/showcase with
   approval states, replacing sample content as decision 8 provides
   it. Privacy page reviewed against NDPA 2023 principles.
9. **Portal core (FR-3, FR-4, FR-5).** Level-scoped home, notices
   with read states, profile, rep-drafted timetable with admin
   approve/revert (audit-logged), materials and past-questions
   library on private R2 with signed links, search with level
   filter. Level always comes from the linked class-list row on the
   server, never from a client switcher.
10. **Admin and moderation (FR-9).** Account/role management
    (decision 6 provisioning), content and approval queues,
    audit-log viewer, soft-delete recovery, usage numbers. Lands
    with each module below, not only at the end.
11. **Projects, SIWES, events (FR-8).** Showcase submission with
    admin approval; SIWES/final-year submissions with the four-state
    status flow and reviewer comments; events list (RSVP only when
    FR-8.3 is scheduled).
12. **Dues (FR-7)** — only after the §1/§6 wording and authority
    decision. Dues items (admin only, departmental dues only, never
    university/School fees), owed/paid/balance from confirmed
    payments only, reference + evidence submission, officer
    confirm/reject with reason, printable receipt, reconciliation
    and CSV export, audit on every state change.
13. **E-voting (FR-6) — last among features.** Election setup,
    eligibility from the linked class-list row, one vote per voter
    per office enforced by unique constraint, ballot secrecy split
    (participation and ballots unjoinable), server-time window,
    idempotency, turnout counts live and tallies only after close,
    export/audit without individual choices. Requires the secrecy
    design and dispute process to be signed off first.
14. **Notifications (FR-10).** Queued email with retry (Cron
    Triggers) for level notices, dues deadlines, ballot open/close
    and submission status changes, via an outbox written in the same
    transaction as the triggering action.
15. **Hardening and pilot readiness.** Vulnerability pass before
    pilot, encrypted backups to R2 with a restore drill, load test
    on throttled networks, accessibility pass, privacy/terms review,
    right-to-delete tested end to end, acceptance targets measured
    (100L–300L pilot).


## Phase 4 slice C — reg-seed signup hardening (2027-01-01)

Implemented on `feat/myases-phase4-hardening` (base Phase 3 public):

- **Signup is reg-number-only.** The client sends reg number, email,
  optional phone, and password. The server requires the reg number to
  exist in the seeded `students` table and derives level and name from
  that row; `level`/`fullName`/`role` in the request body are rejected
  as unknown fields, and the service ignores them even if called
  directly. Display name and `users.signup_name` are the seeded name.
- **Anti-enumeration.** Unknown reg number, already-linked row, email
  already registered, conflict race, and closed level all return the
  one generic accepted reply, send no mail, and create no user. Audit
  events record the outcome (and derived level where a row matched)
  only — never reg number, email, or student name.
- **400L stays closed** by default even if a 400L row gains a reg
  number; opening needs `AUTH_400L_SIGNUP_ENABLED=true` deliberately.
  Duplicated reg numbers resolve deterministically to the earliest
  seeded row, so a second signup for one is already-linked/generic.
- **Level-content gate.** `canAccessLevelContent` /
  `filterLevelContent` in `lib/security/roles.ts` are the server-side
  helper for level-specific portal content: own seeded level or
  "All levels"; `admin` moderates every level; anonymous, disabled,
  forged-role, and forged/unknown-level principals fail closed, as do
  unknown content tags. Session tokens carrying an unknown role or
  level claim are rejected at verification. Real portal pages must call
  this with the verified principal; the demo level switcher remains a
  sample-data view filter, not authorization.
- **Open decision — staff cross-level access.** Lecturer and
  dues-officer principals currently get "All levels" content only
  (admin excepted). Decide whether lecturers/dues officers need
  cross-level read access before wiring real level content to them.

### Student seed privacy — decision needed (history exposure)

Counts only, verified 2027-01-01: the seeded class list in this repo
holds 468 rows (299 at 200L, all with reg numbers; 169 at 400L, none
with reg numbers), with 6 duplicated reg-number values. The seed files
(`lib/db/students.ts`, `lib/db/seed.sql`) contain student names and reg
numbers and are already in git history, so anyone with a clone of that
history has them. This slice adds no student PII to new commits or logs
(test fixtures are synthetic; seed validation errors and logs carry
counts/row positions only; raw class lists and private seed files are
gitignored), but it deliberately does **not** rewrite history.

A decision is needed from the repo owners, with the options:

1. **Accept and restrict.** Confirm the repo is private, audit who has
   access, and treat the seed files as restricted PII. No history
   change; future seed updates keep names/reg numbers in-repo only if
   that access list is acceptable.
2. **Purge and go private-seed.** Move seed data out of git (private
   storage / deployment secret / direct DB load), remove the files from
   HEAD, rewrite history to purge them, force-push, and have every
   clone re-clone. This is disruptive and does not recall copies
   already cloned or forked.
3. **Split.** Keep schema/migrations in git, keep only counts or
   synthetic fixtures in-repo, and load the real seed from private
   storage at deploy time — combined with option 1 or 2 for history.

Private seed handling until that decision: raw class-list files stay
outside the repo (gitignored patterns in `.gitignore`), regenerated
seed files are not committed, seed/validation output is counts-only,
and no names or reg numbers go into commits, logs, issues, or chat.
