<!--
| Copyright       | Association of Software Engineering Students (ASES) |
| Author          | Aboyisalive                                         |
| Last changed by | Aboyisalive                                         |
-->

<!--
| Copyright       | Association of Software Engineering Students (ASES) |
| Author          | Aboyisalive                                         |
| Last changed by | Aboyisalive                                         |
-->

# SOE-FUTO

Website and student portal for the Department of Software Engineering, Federal University of Technology Owerri.

One codebase serves the public site, the student portal, and the admin dashboard. Status is planning plus demo: see [spec/overview.md](./spec/overview.md). Auth design lives in [spec/auth.md](./spec/auth.md).

## Features

Public site (`app/(marketing)`):

- Landing page, announcements, timetable, courses, project showcase, staff contacts, events, privacy page.
  Routes: `/`, `/announcements`, `/timetable`, `/courses`, `/courses/[code]`, `/projects`, `/staff`, `/events`, `/privacy`.

Student portal (`app/(portal)/portal`):

- Level-specific notices, timetable, and materials after login.
- Login/signup are closed (Phase 0): `app/login/page.tsx` and `app/signup/page.tsx` show an honest "accounts not open yet" state and collect no credentials. There is no demo sign-in; real accounts arrive with the class-list-gated signup in `spec/auth.md`.

Admin (`app/(admin)/admin`):

- Dashboard shell with sample data, behind the Phase 0 fail-closed admin gate (`proxy.ts` + server-side layout check): anonymous visitors are redirected to the closed login page. Real roles and audit log are planned.

## Tech stack

| Layer | Choice |
| --- | --- |
| Web app | Next.js 16, React 19, TypeScript |
| Styling | Tailwind CSS 4, shadcn-style `components/ui` |
| Runtime / package manager | Bun 1.4.2 (`bun@1.4.2` in `package.json`) |
| Database | PostgreSQL (`students` table) |
| Hosting | Cloudflare Workers via `@opennextjs/cloudflare` |
| Config | `wrangler.jsonc`, `open-next.config.ts` |

## Prerequisites

- Bun 1.4.2
- PostgreSQL, with a `DATABASE_URL` for seed/migrate
- Wrangler for Cloudflare preview and deploy

## Quick start

```bash
bun install
bun run dev
```

Open [http://localhost:3000](http://localhost:3000).

Cloudflare dev path (what `make dev` runs):

```bash
bun run dev:cf
```

Other scripts from `package.json`:

```bash
bun run build      # next build
bun run start      # next start
bun run lint       # eslint
bun run preview    # opennext build + wrangler dev
bun run deploy     # opennext build + wrangler deploy
bun run cf-typegen # wrangler types -> cloudflare-env.d.ts
```

`Makefile` shortcuts:

```bash
make dev           # bun run dev:cf
make build
make preview
make deploy
make install
make seed          # seed-prod via lib/seed.ts
make seed-local    # .dev.vars + lib/seed.ts
make seed-prod     # .env + lib/seed.ts
make seed-sql      # psql lib/db/schema.sql + lib/db/seed.sql
make migrate       # migrate-local + migrate-prod
make refresh-seed  # regenerate seed data from assets/classlistraw
```

## Project structure

```text
app/(marketing)/  public pages
app/(portal)/     student portal behind login
app/(admin)/      admin dashboard
app/login/        closed login page (accounts not open yet)
components/       site chrome, shells, ui primitives
lib/sample-data.ts  demo announcements, timetable, courses
lib/landing-content.ts
lib/demo-portal-data.ts sample portal/admin data (behind the gate)
lib/security/     Phase 0 gate, session, CSRF, rate-limit primitives
proxy.ts          edge gate for /portal, /admin, /api
lib/db/           schema.sql, seed.sql, students.ts, migrate.ts
lib/seed.ts       driver-agnostic seeder + validation
assets/classlistraw/  raw 200L.xlsx, 400Lx.pdf class lists
spec/             overview.md, auth.md
```

## Database and seed data

`students(id, sn, level, full_name, reg_number)`:

- Level comes from the raw file name (`200L.xlsx` -> `200L`, `400Lx.pdf` -> `400L`).
- 200L rows carry reg numbers. 400L rows are names only, so `reg_number` is null.
- Unique key is `(level, sn)`. Reg numbers are kept as text and are not unique in the source.

Validate without touching a database:

```bash
bun lib/seed.ts --dry-run
```

Seed with `DATABASE_URL` set (`.env` for prod, `.dev.vars` for local):

```bash
bun lib/seed.ts
```

Regenerating from new class lists follows the `CLASSLIST_MSG` rule in the `Makefile`: scan `assets/classlistraw`, normalize rows, rewrite `lib/db/schema.sql`, `lib/db/seed.sql`, and `lib/db/students.ts` with a throwaway script under `/tmp`, extend `KNOWN_LEVELS` only for a genuinely new level, then verify row counts plus `tsc --noEmit`.

## Configuration

- `.env` holds prod `DATABASE_URL` for `seed-prod` and `migrate-prod`.
- `.dev.vars` holds local bindings for `seed-local` and `migrate-local`.
- Both are git-ignored. See `.dev.vars` and `.env` examples in the repo root.

## Deployment

The app deploys as a Cloudflare Worker:

1. `bun run build:cf` (OpenNext build into `.open-next/`)
2. `wrangler deploy` (config in `wrangler.jsonc`)

`next.config.ts` keeps `cacheComponents` off because it is not yet supported on Cloudflare Workers.

## Docs

- [spec/overview.md](./spec/overview.md): problem, users, phases, system design, risks, open questions.
- [spec/auth.md](./spec/auth.md): class-list-gated signup, email plus password login, cookie sessions, `/mock` plan.
- [Makefile](./Makefile): seed and migrate workflows.

## Non-goals

Official results, transcripts, fee payments, and the university records system stay out of scope. See overview section 7.
