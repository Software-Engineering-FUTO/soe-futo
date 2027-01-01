<!--
| Copyright       | Association of Software Engineering Students (ASES) |
| Author          | Aboyisalive                                         |
| Last changed by | Aboyisalive                                         |
-->

# MyASES build plan and gap analysis (Slice C)

Status (updated on `feat/myases-integrated`): this branch integrates
the public-site slice (`feat/myases-public-final`), the portal/admin
demo shells (`feat/myases-portal-final`, including Slice C
voting/dues/SIWES/events) and the Phase 0 security slice
(`feat/myases-phase0-security`). **Security wins where they conflict:**
the demo login/signup and the `localStorage` demo session
(`lib/demo-session.ts`) and demo admin flag (`lib/demo-admin.ts`) are
removed; `/login` and `/signup` are closed with an honest "accounts
not open yet" state; `/portal/*` and `/admin/*` sit behind the
fail-closed server-side gate (`proxy.ts` + layouts), so anonymous
visitors are redirected to the closed login page. Portal/admin/module
content behind the gate is still **demo UI shells on sample data**,
labelled as such on every screen; there is no backend, API route,
database or real account behind it yet. Decisions that gate the real
build, the database/email/R2 blockers, and the exact next
implementation order are in `docs/DECISIONS_NEEDED.md`; the Phase 0
gate itself is documented in `docs/security-foundation.md`. This
document plans the real build against the MyASES SRS and records where
the SRS, the overview and the auth spec disagree. The gap table in §1
describes `main` before these slices plus what each slice added; its
FR-2/FR-9 rows predate the Phase 0 gate and are superseded by the
paragraph above.

Sources used here:

- `spec/overview.md` — product overview, phases, roles, non-features (§7).
- `spec/auth.md` — auth stage specification (nothing implemented yet).
- MyASES SRS (Google Doc, author shellhaki), read in full for this slice
  on 2027-01-01. FR-1 to FR-10 below use the SRS's own numbering and
  titles. The SRS itself is not yet committed to this repo — landing it
  under `spec/` is a gap in its own right (see §6).

Out of scope (SRS and overview §7 agree): official results, transcripts,
university/School fees, and a replacement student records system. The FR-7
fee conflict is in §6 — it is not resolved by this document.

## 1. Gap analysis: FR-1 to FR-10

State key: **Done shell (sample)** = a real page exists on sample data.
**Sample only** = a demo behaviour exists but no real data/auth behind it.
**Missing** = no page or behaviour on `main` before Slice C.

| FR | Requirement area | State on `main` (before Slice C) | What Slice C added |
| --- | --- | --- | --- |
| FR-1 | Public site and department identity (landing, about, staff contacts, showcase listing) | Done shell (sample): marketing pages on `lib/sample-data.ts` / `lib/landing-content.ts` | Nothing (Slice A owns the public site). Portal events reuse the sample events. |
| FR-2 | Accounts and access: class-list-gated signup, 6-digit email verification, email + password login, HTTP-only cookie sessions with rotating refresh tokens, logout/log-out-everywhere, role checks on every API request, audit log | Sample only: demo login accepts any email + phone and stores a session in `localStorage` (`lib/demo-session.ts`); the portal level switcher is a demo override. No signup, password, verification or server session. `spec/auth.md` designs this stage; nothing is implemented | Slice C: nav links only; module pages read the level from `usePortal()` and add no auth. Portal slice (now integrated): demo `/signup` + `/login` shells shaped like `spec/auth.md` §2/§4 on sample data — code shown on screen, no email sent, password never stored or checked, session still `localStorage`. Still no real auth. |
| FR-3 | Portal (login required): home on today's notices + timetable for the student's own level, level/department notices with read states, profile (name from class list, level, contact, skills/links), search across courses/notices/resources with level filter | Done shell (sample) for Today + a read-only sample profile; missing read states, profile editing, skills/links and search | Slice C: nav links to the new module pages. Portal slice (now integrated): demo portal sections (today, notices, timetable, materials, search, editable sample profile) on sample data, scoped by the demo level switcher. Read states and real data still missing. |
| FR-4 | Timetables: weekly lecture, exam and deadline entries per level; class reps post/edit for their own level with admin approve/revert, audit-logged; own level + All-levels by default | Done shell (sample): public + portal timetable on sample lecture entries only; no exam/deadline entry types, no rep editing or approval flow | Nothing |
| FR-5 | Learning materials: per-course outline, lecturer and downloadable resources; past-questions library searchable by course code with uploader/approval/file metadata; private buckets with signed links; uploads approved before students see them | Partial (sample): course list/detail pages show sample outlines and resource names; no downloads, past-questions library, upload or approval flow | Nothing |
| FR-6 | E-voting: elections, offices, candidates, per-ballot eligibility, secret ballot, window, turnout, tallies after close, export/audit, anti-abuse | Missing | Demo shell: `/portal/voting` — election list with window, eligibility state and sample turnout; a ballot per office with a review step ending in an explicit "demo only — no vote recorded" state; a level-restricted ineligible-notice example; tallies only for a closed sample election (FR-6.5) |
| FR-7 | Departmental dues: dues items by level, owed/paid/balance/deadline/status, reference + evidence submission, officer confirmation, receipt, admin reconciliation/export/audit. University/School fees must not appear | Missing | Demo shell: `/portal/dues` — per-level items and totals, owed/pending/confirmed/rejected sample states with reasons and timestamps, a submit-reference form shell (evidence upload disabled, with explanation) ending in a "nothing recorded" notice, and a sample receipt preview for a confirmed payment |
| FR-8 | Projects showcase, SIWES and final-year project submissions with review status; events list. RSVP later (FR-8.3) | Partial: sample showcase listing and two sample events exist; submissions missing | Demo shells: `/portal/siwes` tracker (submitted → under review → approved / needs changes, with feedback) plus a new-submission form shell; `/portal/events` list extending the sample events, RSVP disabled with the FR-8.3 note |
| FR-9 | Admin: accounts, roles, content, approvals, audit log | Done shell (sample): admin dashboard with local-state showcase approval, an audit stub, and `lib/demo-admin.ts` treating every visitor as admin | Slice C: nothing; its screens only describe the admin/officer duties they preview. Portal slice (now integrated): demo admin with sample accounts/roles, showcase approvals, sample audit log and sample usage — all local state, still no real access control. |
| FR-10 | Email notifications (dues deadlines, ballot open/close, submission status) | Missing. The only planned email in `spec/auth.md` is the signup verification code, itself unimplemented | Nothing built. Copy on the new screens names the future triggers; §3 lists them per module |

## 2. What Slice C added

(On `feat/myases-portal-final` these files sit alongside the portal
slice's demo signup/login/portal/admin shells; the merged
`components/portal-shell.tsx` carries both the portal section anchors
and the module nav, plus a persistent demo banner. `docs/DECISIONS_NEEDED.md`
was added at integration time.)

Files (all carrying the AGENTS.md attribution header as Aboyisalive):

| File | Change |
| --- | --- |
| `lib/modules-data.ts` | Typed sample data: elections/offices/candidates, dues items and payment states, SIWES/project submissions and statuses, extended events. Reuses `Level` from `lib/sample-data.ts`; amounts are naira via `formatNaira` |
| `app/(portal)/portal/voting/page.tsx` | Voting demo shell (FR-6) |
| `app/(portal)/portal/dues/page.tsx` | Dues demo shell (FR-7), scoped by the portal level |
| `app/(portal)/portal/siwes/page.tsx` | SIWES / final-year project / showcase tracker and form shell (FR-8) |
| `app/(portal)/portal/events/page.tsx` | Events list with disabled RSVP (FR-8.3) |
| `components/portal-shell.tsx` | Nav links: Voting, Dues, SIWES & projects, Events (sidebar + mobile sheet), with `aria-current="page"` active state. Portal section anchors kept alongside module links |
| `docs/BUILD_PLAN.md` | This plan |

Honesty rule applied throughout: every screen is labelled demo/sample,
no action implies a real vote, payment or submission happened, state is
local component state only, and nothing is written to `localStorage`
pretending to persist.

## 3. Backend, data and auth work still needed, per module

Cross-cutting prerequisites, before any module is real:

- **Auth first** (`spec/auth.md`): class-list-gated signup, email +
  password login (decision in auth §3/§10), HTTP-only rotating sessions,
  CSRF and rate limits. New migrations per auth §7: `users`,
  `email_codes`, `refresh_tokens`, `audit_log` — new migrations, never
  edits to old ones. The account's level must come from the linked
  `students` class-list row on the server, never from a client level
  switcher: voting eligibility, dues applicability and level content all
  depend on it.
- **Roles checked on the server for every request** (overview §8),
  including module-officer grants (dues officer, election officer,
  SIWES coordinator, showcase admin) — who holds them is an open
  decision (§5).
- **Audit log** (auth §7 shape: actor, action, target, metadata,
  timestamp) extended per module below. Audit records must never capture
  a vote choice linked to a voter.
- **File storage**: private bucket with signed links (overview §10) for
  dues evidence and submission files, with retention rules agreed
  before upload opens.
- **API location**: overview §8 sketches a separate Bun API service in
  front of PostgreSQL. Confirm whether module endpoints live there or
  in Next.js route handlers; either way, role and eligibility checks
  happen server-side, not in the UI.

### FR-6 E-voting

Tables (new migration):

- `elections` — title, status, `opens_at`/`closes_at`, eligibility kind
  (`all` or one level) and level, published rules, created/published by.
- `election_offices`, `election_candidates` — per election; withdrawn
  candidates should be soft-deleted so historic tallies stay explainable.
- Eligibility snapshot — a per-election list of eligible
  `user_id`/`student_id` rows generated when the ballot opens from
  active accounts linked to class-list rows (FR-6). Snapshotting stops
  a mid-window level progression from silently changing who can vote;
  confirm this with stakeholders.
- Ballot secrecy split — a participation register
  (`election_id`, `user_id`, cast timestamp, unique per election) kept
  separate from anonymous choices (`ballot_id`, `office_id`,
  `candidate_id`, no user column). The two must not be joinable. This
  design needs an explicit security review before any real ballot;
  it is the highest-risk build in this plan.

Endpoints:

- `GET` elections for the signed-in student, each with eligibility
  state, window and turnout **count** (no tallies while open).
- `POST` cast ballot — session + CSRF, window and eligibility recheck,
  one vote per voter per office enforced by a unique constraint,
  idempotency key / double-submit protection, rate limiting.
- Admin/officer: create/edit elections, offices, candidates and rules;
  publish, open, close; turnout view during voting; tally view **after
  close or to an admin only** (FR-6.5); export and audit-trail views
  that reveal no choices.

Audit: election setup/publish/open/close, tally viewed or exported,
disputes and their resolution — never who voted for whom.

Notifications (FR-10): ballot open, closing reminder, ballot close,
results published (if and when results publication is agreed).

### FR-7 Departmental dues

Tables (new migration):

- `dues_items` — name (e.g. "ASES dues 2026/2027 Harmattan"), amount,
  applicable levels, deadline, payment instructions, active flag.
  Store money as integer kobo to avoid float rounding; display naira.
  Category is departmental/ASES dues only: there must be no way to
  configure a university-fee item.
- `dues_payments` — item, student, amount submitted, reference/teller
  or provider reference, evidence file (nullable), status
  (`pending`/`confirmed`/`rejected`), submitted/reviewed timestamps,
  reviewing officer, rejection reason. Unique constraint on a
  reference per item so one teller cannot be reused.
- `receipts` — one printable receipt per confirmed payment, receipt
  number, issued timestamp.

Endpoints:

- `GET` my dues — owed, confirmed paid, balance, deadline and status
  per item for the student's server-side level.
- `POST` submit reference — creates a **pending** payment only. No
  student-facing endpoint may set `confirmed`.
- Officer/admin: list pending payments, confirm, or reject with a
  required reason (recorded with timestamp); reconciliation views
  (per-level totals, outstanding list) and export.

Audit: item created/edited, payment submitted, confirmed, rejected
(with actor, reason, timestamp), receipt issued, export run.

Notifications: deadline reminders, "reference received" acknowledgement,
confirmed/rejected outcome with receipt availability.

Open design points: partial payments (sample assumes full-item amounts),
duplicate/ambiguous references, evidence file types and retention, and
who holds the dues-officer role (§5).

### FR-8 SIWES, final-year projects, showcase and events

Tables (new migration):

- `submissions` — owner, type (`siwes` / `final-year` / `showcase`),
  title, description, stack (showcase), builders, supervisor or host
  company, repo link, status (`submitted` / `under_review` /
  `approved` / `needs_changes`), timestamps.
- `submission_reviews` — append-only history: actor, resulting status,
  feedback note, timestamp. "Needs changes" reopens the same submission
  rather than creating a new row.
- `submission_files` — private evidence/report/logbook files.
- `events` — title, date, venue, description, category. (The sample
  type in `lib/sample-data.ts` has no category; `lib/modules-data.ts`
  extends it for the demo.)
- `event_rsvps` — only when the FR-8.3 RSVP phase is scheduled; the
  demo button stays disabled until then.

Endpoints:

- Student: create submission, list own submissions with full history.
- Reviewer queue scoped by assignment: SIWES coordinator, final-year
  supervisor, showcase admin. Review action sets status + feedback.
- Showcase approval publishes the public projection (an admin approval
  gate before public display, FR-8); rejection/"needs changes" stays
  private.
- Events: public/portal read list. RSVP endpoints deferred with FR-8.3.

Audit: every status change with actor and feedback; showcase
publication. Notifications: received, decision (`approved` /
`needs changes` with feedback, or showcase published).

### FR-9 Admin and FR-10 notifications

FR-9 needs the auth-spec roles made real (`lib/demo-admin.ts` goes
away): account and role management, the per-module officer queues
above (elections, dues confirmation, submission review, showcase),
content management, reconciliation/export, and the audit log viewer.
Overview §8 gives one role per account; module-officer duties may be
additional grants on top of a base role — confirm the model.

FR-10 needs an outbox so emails are idempotent and retryable:
a `notifications` table (recipient, channel, template/trigger,
related record, status, sent timestamp) written in the same
transaction as the triggering action, sent asynchronously. Triggers
from Slice C screens: dues deadline approaching, dues
submitted/confirmed/rejected; ballot open/closing-soon/closed; SIWES
and project status changes. Provider choice, bounce handling (see the
code-delivery fallback decision in §5) and user preferences are open.

## 4. Sequencing

Per `spec/auth.md` §8 the agreed order is: **auth first, `/mock` move
second, real portal content third.** Slice C deliberately adds demo
shells before that sequence for review purposes; they must not become
the real pages by accident.

1. **Decisions and conflict sign-off** (§5, §6) — especially the FR-7
   wording in overview §7, since it gates any dues backend work.
2. **Auth** (`spec/auth.md` §2–§7), followed by its vulnerability
   testing pass (§9) before pilot. The demo level switcher and
   `localStorage` session are retired from real routes at this step.
3. **`/mock` move** (auth §8): the current demo pages — including these
   Slice C shells — move unchanged under `/mock/...` so demo and real
   are never confused. Real routes are rebuilt behind the new login,
   showing empty states until their data lands. Whether Slice C routes
   move or are replaced is a named decision at that point, not a silent
   one.
4. **Read-only real data**: events list, election list + turnout count,
   my-dues view. Server-side level everywhere.
5. **Transactional modules**, in dependency order: dues reference
   submission + officer confirmation (with receipts and FR-10 emails);
   SIWES/project submissions + review queues; **voting last** — ballot
   casting needs the secrecy design, eligibility snapshot and abuse
   controls reviewed before a real election, not after.
6. **Admin and notifications land with each module**, not as a final
   phase: a module is not done until its officer queue, audit events
   and email triggers exist (see §7).
7. **Pilot scope**: 100L–300L per the SRS. 400L signup stays closed
   until reg numbers land (auth §6); 500L final-year features are
   gated accordingly (see the phase conflict in §6).

## 5. Open decisions

From SRS §9 and `spec/auth.md` §10:

1. Domain: department address under the university domain vs a
   MyASES-owned domain (SRS §9; overview §14/§15 still says "Ases.com").
2. The Ases hub plug: link, embed or shared login.
3. Password policy floor and session lifetimes (auth proposes 15-minute
   sessions with 30-day rotating refresh).
4. Who approves: level progression, 400L reg-number backfill, name
   mismatches — and, from the SRS: dues confirmation and election
   disputes. Each needs a named role before the matching backend work.
5. Provisioning for staff, class reps and admins: admin-created
   accounts vs a parallel closed signup (auth §10.5).
6. Fallbacks: email bounce at signup (in-person class-rep confirmation?),
   and the corresponding fallback if a ballot cannot be cast online.
7. Result calculator timing (overview Phase 3 vs earlier; §15.4).
8. Login credential: email + password as proposed in auth §3, vs the
   overview notes' email + phone and the proposal's email + matric.
9. "Log out everywhere" and account deletion expectations under the
   Nigeria Data Protection Act 2023 (auth §10.7).

Surfaced by Slice C, also needing owners:

10. Ballot secrecy architecture, tally/export permission and election
    dispute process, including who may see turnout during voting.
11. Dues: partial payments, duplicate references, evidence retention,
    and the authority under which departmental dues are collected and
    confirmed (see §6).
12. Submission reviewer assignment (which supervisor/coordinator sees
    which submission) and acceptable file types/sizes.

## 6. Conflicts to resolve before backend work

1. **"No fee payments" vs FR-7.** Overview §7 says "Official results,
   transcripts or fee payments. These stay with the university
   portal", and the README non-goals repeat "fee payments". The SRS
   FR-7 requires recording departmental/ASES dues with
   officer-confirmed references and receipts. These can only coexist
   if §7 is amended to distinguish **university/School fees (out)**
   from **departmental/ASES dues recording and confirmation (in)**,
   with HOD/ASES authority to collect them confirmed. Slice C copy
   already draws that line ("departmental/ASES dues only, not
   university fees") and collects nothing. If stakeholders instead
   mean no payments work at all, the dues shell must be cut back to
   read-only information before backend work. **No dues backend until
   this is signed off.**
2. **Overview phases vs SRS pilot scope.** Overview §6 puts
   project/SIWES submissions in Phase 2 (pilot, 100L–300L),
   final-year project *tracking* in Phase 3, and leaves the result
   calculator's phase open. The SRS pilots 100L–300L yet FR-8 includes
   final-year project submissions, and FR-6 offices span 100L–500L
   class reps. Decide: final-year proposals prepared in 300L and
   tracked after progression? Class-rep ballots for levels outside
   the pilot? The demo shells show all levels switchable; the pilot
   gate is a backend/auth decision (auth §6), not a UI one.
3. **The `/mock` move (auth §8).** Auth sequencing moves today's demo
   pages under `/mock/...` and rebuilds real routes behind the new
   login. Slice C adds its shells at the real `/portal/...` routes
   because that is where reviewers expect them pre-auth. At step 3 of
   §4 they must either move to `/mock/...` or be rebuilt as real
   shells — the demo honesty labelling must survive whichever happens,
   and no real data may be wired into a page still driven by the demo
   level switcher.
4. **Login identifier.** Overview §5/§15, the original proposal and
   auth §3 disagree (email+phone vs email+matric vs email+password
   gated by class-list reg number). Voting eligibility and dues
   applicability both assume the auth-spec model; if stakeholders
   choose otherwise, §3's eligibility and dues designs change with it.

## 7. Acceptance checks per module

These checks apply to the demo shells now, and are the entry criteria
for replacing each shell with its real backend version later.

Cross-cutting (all Slice C pages):

- [ ] Every screen states it is a demo/sample product and that actions
      are not recorded, saved or sent; no success message implies a
      real vote, payment or submission happened.
- [ ] New pages contain no `localStorage` writes and no API calls;
      `git diff` shows no backend, database or dependency changes.
- [ ] Every input has a visible label; ballot choices use
      `fieldset`/`legend` with native radios; errors are text linked
      to their field (`aria-describedby`/`aria-invalid`), never colour
      alone; status badges always carry text.
- [ ] Usable at 320–390px and on desktop grids/tables at `md`+ (portal
      `max-w-[1200px]` column, multi-column card grids), with keyboard
      focus visible from the shared primitives.
- [ ] `bun run lint` and `bun run build` pass.

Voting (`/portal/voting`):

- [ ] Election list shows window, eligibility state for the current
      portal level, and sample turnout counts; no per-candidate
      tallies are rendered for either open election.
- [ ] Switching the portal level to/from 200L flips the
      level-restricted example between the eligible wording and the
      plain ineligible notice (with no choices offered).
- [ ] Review is blocked with a text error until every office has a
      choice; confirm ends in the explicit "demo only — no vote
      recorded" state, and the ballot cannot be confirmed again
      without "Start over (demo)".
- [ ] Tallies render only in the closed sample election section,
      labelled sample, with sample turnout.

Dues (`/portal/dues`):

- [ ] Items, totals and states change with portal level (e.g. 200L
      shows the pending sample, 300L the rejected sample with reason
      and timestamp, 100L neither); summary math matches the table
      (balance = total − confirmed paid).
- [ ] No university/School fee item exists; the "not university fees"
      disclaimer is visible without needing the form.
- [ ] The receipt preview appears only for the confirmed sample
      payment and is labelled a demo preview, not a real receipt.
- [ ] Empty/short reference shows a linked inline error; a valid
      reference ends in "nothing was recorded — not pending, not
      paid"; the evidence upload is disabled with its explanation
      visible.

SIWES & projects (`/portal/siwes`):

- [ ] All four statuses are represented; the needs-changes sample
      shows its feedback; each stepper announces completed/current/
      upcoming in text, with `aria-current="step"` on the current one.
- [ ] Missing title or supervisor/company shows linked inline errors;
      a valid form ends in the demo-only notice and does not alter the
      tracker.

Events (`/portal/events`):

- [ ] The two original sample events plus the extended events render
      with date, venue and description; every RSVP button is disabled
      and paired with the visible "RSVP is a later phase (FR-8.3)"
      note.

Navigation (`components/portal-shell.tsx`):

- [ ] Voting, Dues, SIWES & projects and Events appear in both the
      desktop sidebar and the mobile sheet; the active module carries
      `aria-current="page"`; Today/Notices/Timetable/Materials/Search/Profile still link to
      their `/portal#…` section anchors.

Real-build entry criteria (per module, from §3): server-side role and
eligibility checks, audit events, the module's email triggers, and —
for voting — a signed-off secrecy design; for dues — the §6.1 wording
decision. A module whose shell is wired to real data without its
acceptance checks above plus these criteria is not done.
