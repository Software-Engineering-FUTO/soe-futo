# | Copyright       | Association of Software Engineering Students (ASES) |
# | Author          | shellhaki                                           |
# | Last changed by | shellhaki                                           |
BUN ?= bun

.PHONY: dev build preview deploy install cf-typegen seed seed-sql seed-local seed-prod refresh-seed migrate migrate-local migrate-prod

define CLASSLIST_MSG
In this repo, regenerate the student class-list seed data from the raw files, then verify it.
1. Scan assets/classlistraw and the repo root for class-list files (.xlsx, .pdf). The file name sets the level from its leading digits plus L, so 200L.xlsx means 200L and 400Lx.pdf means 400L; ignore trailing letters like the x, and flag any file whose header names a different level.
2. For .xlsx use the official grade-report sheet with S/No, candidate name and reg number columns, and ignore unordered working-copy sheets. For .pdf class lists take each S/N plus full name; reg numbers are absent there so use null.
3. Normalize every row: turn non-breaking spaces into normal spaces, collapse repeated whitespace, strip the ends. Keep reg numbers as text. Keep every listed row including apparent duplicates, and require S/N to run 1 to N with no gaps.
4. Rewrite lib/db/schema.sql, lib/db/seed.sql and lib/db/students.ts keeping the shapes already there: students(id, sn, level, full_name, reg_number), one INSERT per level with ON CONFLICT (level, sn) DO UPDATE, and one STUDENTS array entry per row. Generate them with a throwaway script under /tmp so nothing is hand-copied. Keep the copyright header table at the top of each file, asking the user for the name to put in Last changed by.
5. Keep lib/seed.ts working for whatever levels now exist: it already accepts any level in KNOWN_LEVELS, so only extend that list and the schema CHECK if a genuinely new level appears outside 100L to 500L.
6. Verify: SQL row counts equal the raw row counts per level, run bun lib/seed.ts --dry-run to validate, run bunx tsc --noEmit with no errors in lib, and report the per-level counts plus every data anomaly found such as duplicated reg numbers, short reg numbers, or header versus filename mismatches.
endef

dev:
	$(BUN) run dev:cf

build:
	$(BUN) run build:cf

preview: dev

deploy:
	$(BUN) run deploy

install:
	$(BUN) install

cf-typegen:
	$(BUN) run cf-typegen

seed: seed-prod

seed-local:
	set -a; [ -f .dev.vars ] && . ./.dev.vars; set +a; $(BUN) lib/seed.ts

seed-prod:
	set -a; [ -f .env ] && . ./.env; set +a; $(BUN) lib/seed.ts

seed-sql:
	set -a; [ -f .env ] && . ./.env; set +a; psql "$$DATABASE_URL" -f lib/db/schema.sql -f lib/db/seed.sql

refresh-seed:
	muse exec "$(CLASSLIST_MSG)"

migrate-local:
	set -a; [ -f .dev.vars ] && . ./.dev.vars; set +a; $(BUN) lib/db/migrate.ts

migrate-prod:
	set -a; [ -f .env ] && . ./.env; set +a; $(BUN) lib/db/migrate.ts

migrate: migrate-local migrate-prod

agent-haki:
	muse resume 01a22d35-f38d-7da1-8f84-27be811c83c1

push:
	git add .
	git commit -m "$(m)"
	git push
#uhm you can run this one with like:  make push m="cleanup" (shortcuts)