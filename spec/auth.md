<!--
| Copyright       | Association of Software Engineering Students (ASES) |
| Author          | shellhaki                                           |
| Last changed by | Aboyisalive                                         |
-->

# Authentication Stage: Specification

Status: draft for stakeholder discussion. Nothing here is implemented yet;
implementation starts only after sign-off. Current app state it replaces:
`app/login/page.tsx` signs in a sample student with any email and phone,
and `lib/demo-session.ts` keeps that session in browser localStorage. There
is no signup, no password, no server session, and `lib/demo-admin.ts`
treats every visitor as admin.

Related: [overview](./overview.md) sections 4 (users), 8 (roles), 10
(security and privacy), and 15 (open questions 2 and 3).

## 1. Goal

Real student accounts, gated by the class lists already in the database
(`students`: 200L with reg numbers, 400L names only). Only a student whose
reg number exists in the seeded `students` table can sign up; level and
name are derived from that seeded row on the server, never supplied by
the client (Phase 4 hardening). Email is verified
once at signup with a one-time code. After that, login is email plus
password with no repeated verification. Sessions run on HTTP-only cookies
with rotating refresh tokens. Security is a priority throughout; dedicated
vulnerability testing follows implementation (section 9).

Out of scope for this stage: the `/mock/...` page move, the real portal
content, admin and class-rep roles, password reset, and push/email
notifications beyond the signup code.

## 2. Signup flow

1. Student submits reg number, email, phone (optional), and password.
   There is no level or name field: both come from the class list.
   Sending `level`, `fullName`, or `role` is rejected as an unknown field.
2. Server looks the reg number up in the `students` table (earliest row
   wins for the few duplicated numbers). No match, that row already
   linked to an account, the email already registered, or a closed level
   (400L, below) all get the same generic reply: "If these details are
   on the class list, a verification code is on its way to the email
   provided." This keeps the endpoint from revealing which reg numbers
   exist or are already claimed.
3. On a match, the server creates the user as `email_unverified`, stores a
   salted hash of the code (never the code itself), and emails a 6-digit
   code. Code lifetime 10 minutes, max 5 attempts, resend allowed after
   60 seconds with each resend invalidating the previous code.
4. Correct code flips the user to `active`. Wrong, expired, or
   too-many-attempts codes fail closed and ask for a resend.

One account per class-list row: a second signup for the same reg number
resolves to the same earliest row and is rejected at the database level
with a unique constraint, answered with the same generic reply. One
email per account, likewise unique.

## 3. What login needs (decision required)

The brief says "login" without naming the credential. This spec proposes
email plus password, with phone kept optional for contact and recovery.
Rationale: the current email-plus-phone login has no secret, so anyone who
knows a student's email and phone walks in; a password is the minimum real
gate, and it matches the "hashed passwords" line in the overview (section
9). Alternatives and trade-offs are in section 10 for stakeholders.

## 4. Login flow

1. Student submits email and password.
2. Server looks up the user, compares the password hash in constant time,
   and returns one generic failure ("Invalid email or password") whether
   the email is unknown, the account is unverified, or the password is
   wrong. Unverified accounts are pointed back to the code step without
   confirming the email exists.
3. On success the server issues a session: a short-lived session cookie
   plus a rotating refresh token cookie (section 5). No verification step.

## 5. Sessions and tokens

- Two HTTP-only, Secure, SameSite=Lax cookies: a session cookie (15-minute
  life) and a refresh token (30-day life, sliding on use).
- Refresh rotates: each use issues a new pair and invalidates the old
  refresh token. Reuse of an invalidated token destroys the whole token
  family and forces re-login (theft signal). Server stores only a SHA-256
  hash of each refresh token, never the token.
- Logout deletes both cookies server-side and marks the token family
  revoked. "Log out everywhere" revokes all families for the user.
- CSRF: state-changing requests carry a same-origin check plus a
  double-submit token while cookies use Lax. Final call at implementation;
  both are cheap.
- No session data in localStorage. The demo `soe-demo-session` key goes
  away with the mock move (section 8).

## 6. Binding accounts to the class list

- `users.student_id` references `students(id)`; unique, not null after
  verification. The account's level is read from the linked class-list
  row, never from user input — at signup or after it.
- Display name is the class-list `full_name`. No name is collected at
  signup; `users.signup_name` stores a copy of the seeded name for
  schema compatibility and may be dropped by a later migration.
- Level-specific portal content is gated server-side by
  `canAccessLevelContent`/`filterLevelContent` (`lib/security/roles.ts`):
  own seeded level or "All levels", admin moderates every level, and
  unknown/forged role or level values fail closed. A client level
  switcher is a demo view filter only.
- Level progression (200L to 300L each session) is an admin or
  class-rep-assisted update to the class list, not a user edit. New class
  lists arrive through `make refresh-seed`; accounts link by stable reg
  number, so progression never orphans a login.
- 400L rows have no reg numbers yet, so 400L signup stays closed until the
  reg numbers land — and even with a reg number present it stays closed
  until `AUTH_400L_SIGNUP_ENABLED=true` is set deliberately. The signup
  form asks for a reg number only and says 400L is closed.

## 7. Data model (new migrations, not edits)

- `users`: id, student_id FK unique, email citext unique, phone nullable,
  password_hash, status (`email_unverified` / `active` / `suspended`),
  timestamps.
- `email_codes`: id, user_id FK, code_hash, purpose (`signup_verify`),
  expires_at, attempts, used_at. Rows are deleted after use or expiry.
- `refresh_tokens`: id, user_id FK, token_hash unique, family_id,
  superseded_by nullable, revoked_at nullable, expires_at, created_at,
  last_used_at, user agent and IP hash for review.
- `audit_log`: id, actor, action, target, metadata JSONB, created_at. At
  minimum: signup started, verified, login, login failed, refresh reuse
  detected, logout, password change.

## 8. Direction agreed for later: the `/mock` move

The current demo pages (landing content, portal, timetable, courses built
on `sample-data.ts`) move unchanged under `/mock/...` so there is no
confusion about what is real. The real routes get rebuilt as shells behind
the new login; they show empty states until their data sources land.
Sequencing: auth first, mock move second, real portal content third. This
spec covers auth only; the move gets its own short plan at that point.

## 9. Vulnerability testing (after implementation, before pilot)

Minimum pass list: signup with a reg number not on the list; duplicate
signup for one row; email enumeration via timing or message differences;
code brute force past attempt limits and past expiry; login as an
unverified account; session use after logout; refresh-token replay;
cookie theft simulation (stolen refresh token must die on first reuse
detection); CSRF against a state-changing endpoint; XSS payload in every
field that renders (name, email); rate-limit bypass via rotation. Each
finding gets a severity, a fix, and a regression check. Results are
recorded here before pilot sign-off.

## 10. Open questions for stakeholders

1. Login credential: email plus password as proposed, or keep a
   no-password model with emailed login codes each time?
2. Password policy floor: minimum length and breach-list screening, or a
   fixed department rule?
3. Session lifetimes: 15-minute sessions with 30-day refresh as proposed?
4. Who approves level progression and 400L reg-number backfill, and who
   reviews name mismatches?
5. Signup beyond students: staff, class reps, and admin accounts are out
   of this stage, but do they need a parallel closed signup or
   admin-created accounts?
6. Code delivery fallback: if a student's email bounces, is there an
   in-person fallback (class rep confirms identity), and who authorizes it?
7. "Log out everywhere" and account deletion expectations under the
   Nigeria Data Protection Act 2023.
