/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | shellhaki                                           |
 * | Last changed by | Aboyisalive                                           |
 */
/**
 * Seed the `students` table from the available class lists.
 *
 * Source data lives in `./db/students.ts`, generated from the raw files in
 * `assets/classlistraw` (file name sets the level, e.g. 200L.xlsx -> "200L").
 * Raw SQL for psql users lives in `./db/schema.sql` + `./db/seed.sql`.
 *
 * Run with Bun (the repo's package manager runtime):
 *
 *   DATABASE_URL=postgres://user:pass@localhost:5432/soe bun lib/seed.ts
 *
 * `bun lib/seed.ts --dry-run` (or no DATABASE_URL) only validates the data
 * and prints what would be seeded, without touching any database. Rows may
 * carry any level in KNOWN_LEVELS, so newly added class lists seed with no
 * code change here.
 *
 * Privacy: class-list rows are student PII. Logs and errors from this
 * module carry counts and row positions only — never names or reg
 * numbers. New seed data must be handled privately (see
 * docs/DECISIONS_NEEDED.md, "Student seed privacy"); do not commit raw
 * class lists or regenerated seed files without that decision.
 *
 * The exported `seedStudents(query)` is driver-agnostic: pass any async
 * function that runs a parameterized query, e.g. a `pg` Pool client or a
 * wrapper around Bun's built-in SQL client.
 */
import { STUDENTS, type StudentSeedRow } from "./db/students.ts";

export type { StudentSeedRow };
export { STUDENTS };

export const KNOWN_LEVELS = ["100L", "200L", "300L", "400L", "500L"] as const;

export interface FlexibleStudentRow {
  sn: number;
  level: string;
  fullName: string;
  regNumber: string | null;
}

/** Minimal async query function: text with $1..$n placeholders plus params. */
export type QueryFn = (text: string, params: unknown[]) => Promise<unknown>;

/** Same DDL as lib/db/schema.sql, kept inline so seeding needs no fs access. */
export const STUDENTS_DDL = `CREATE TABLE IF NOT EXISTS students (
  id         SERIAL PRIMARY KEY,
  sn         INTEGER NOT NULL,
  level      TEXT NOT NULL CHECK (level IN ('100L', '200L', '300L', '400L', '500L')),
  full_name  TEXT NOT NULL,
  reg_number TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT students_level_sn_unique UNIQUE (level, sn)
)`;

const UPSERT =
  "INSERT INTO students (sn, level, full_name, reg_number) VALUES ($1, $2, $3, $4) " +
  "ON CONFLICT (level, sn) DO UPDATE SET full_name = EXCLUDED.full_name, reg_number = EXCLUDED.reg_number";

export interface SeedResult {
  levels: Record<string, number>;
  total: number;
}

/** Create the table (if needed) and upsert every class-list row. Idempotent. */
export async function seedStudents(
  query: QueryFn,
  rows: readonly FlexibleStudentRow[] = STUDENTS,
): Promise<SeedResult> {
  await query(STUDENTS_DDL, []);
  await query("CREATE INDEX IF NOT EXISTS students_level_idx ON students (level)", []);
  await query("CREATE INDEX IF NOT EXISTS students_reg_number_idx ON students (reg_number)", []);
  const levels: Record<string, number> = {};
  for (const s of rows) {
    await query(UPSERT, [s.sn, s.level, s.fullName, s.regNumber]);
    levels[s.level] = (levels[s.level] ?? 0) + 1;
  }
  return { levels, total: rows.length };
}

/** Shape check over the bundled rows; throws on the first problem found. */
export function validateStudents(rows: readonly FlexibleStudentRow[] = STUDENTS): SeedResult {
  const seen = new Set<string>();
  const levels: Record<string, number> = {};
  // Errors name the row position only: echoing the row would put a
  // student's name/reg number into logs and CI output.
  for (const [index, s] of rows.entries()) {
    const where = `seed row ${index + 1}`;
    if (!Number.isInteger(s.sn) || s.sn < 1) throw new Error(`${where}: bad sn`);
    if (!(KNOWN_LEVELS as readonly string[]).includes(s.level))
      throw new Error(
        `${where}: bad level (extend KNOWN_LEVELS and the schema CHECK if real)`,
      );
    if (!s.fullName || !s.fullName.trim()) throw new Error(`${where}: blank name`);
    if (s.regNumber !== null && !/^\d{10,11}$/.test(s.regNumber))
      throw new Error(`${where}: bad reg_number`);
    const key = `${s.level}:${s.sn}`;
    if (seen.has(key)) throw new Error(`${where}: duplicate (level, sn)`);
    seen.add(key);
    levels[s.level] = (levels[s.level] ?? 0) + 1;
  }
  return { levels, total: rows.length };
}

async function main(): Promise<void> {
  const report = validateStudents();
  console.log(`validated ${report.total} rows:`, report.levels);

  const dryRun = process.argv.includes("--dry-run");
  const url = dryRun ? undefined : process.env.DATABASE_URL;
  if (!url) {
    console.log(dryRun ? "Dry run (--dry-run): database unchanged." : "No DATABASE_URL set — dry run only, database unchanged.");
    console.log("To seed: DATABASE_URL=postgres://user:pass@host:5432/db bun lib/seed.ts");
    console.log("Or via psql: psql $DATABASE_URL -f lib/db/schema.sql -f lib/db/seed.sql");
    return;
  }

  // Bun's built-in SQL client (no new dependency). Imported through a
  // non-literal specifier so plain-Node typechecks stay clean; under Bun
  // this resolves to the "bun" module at runtime.
  const specifier = "bun";
  const bunModule = (await import(specifier)) as unknown as {
    SQL: new (
      connectionString: string,
    ) => (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown[]>;
  };
  const sql = new bunModule.SQL(url);
  // `unsafe` runs a parameterized query ($1..$n + params), postgres.js-style.
  const query: QueryFn = (text, params) =>
    (sql as unknown as { unsafe: QueryFn }).unsafe(text, params);

  const result = await seedStudents(query);
  console.log(`seeded ${result.total} rows:`, result.levels);
}

const invokedAsCli =
  typeof process !== "undefined" &&
  typeof process.argv?.[1] === "string" &&
  /lib[/\\]seed\.(ts|js)$/.test(process.argv[1]);

if (invokedAsCli) {
  await main();
}
