/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | shellhaki                                           |
 * | Last changed by | shellhaki                                           |
 */
/**
 * Minimal SQL migration runner (no new dependencies).
 *
 * Applies pending files from `./migrations` (NNN_description.sql, in order)
 * and records them in `schema_migrations`, so re-runs are no-ops.
 *
 *   bun lib/db/migrate.ts [--dry-run]
 *
 * The database comes from DATABASE_URL: `.dev.vars` for the dev database
 * (`make migrate-local`), `.env` for production (`make migrate-prod`).
 * New schema changes go in a new migration file, never by editing an
 * already-applied one.
 */
import { readdir, readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "migrations");

/** Minimal async query function: text with $1..$n placeholders plus params. */
export type QueryFn = (text: string, params: unknown[]) => Promise<unknown>;

export interface Migration {
  name: string;
  sql: string;
}

export async function listMigrations(dir: string = MIGRATIONS_DIR): Promise<Migration[]> {
  const files = (await readdir(dir)).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
  const out: Migration[] = [];
  for (const f of files) out.push({ name: f, sql: await readFile(join(dir, f), "utf8") });
  return out;
}

/** Apply pending migrations in order; returns the names applied (or pending, on dry run). */
export async function migrate(
  query: QueryFn,
  migrations: Migration[],
  dryRun = false,
): Promise<string[]> {
  await query(
    "CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())",
    [],
  );
  const rows = (await query("SELECT name FROM schema_migrations", [])) as { name: string }[];
  const applied = new Set(rows.map((r) => r.name));
  const pending = migrations.filter((m) => !applied.has(m.name));
  if (dryRun) return pending.map((m) => m.name);
  for (const m of pending) {
    await query(m.sql, []);
    await query("INSERT INTO schema_migrations (name) VALUES ($1)", [m.name]);
  }
  return pending.map((m) => m.name);
}

function describeUrl(url: string): string {
  try {
    const u = new URL(url);
    return `${u.host}${u.pathname}`;
  } catch {
    return "<unparseable DATABASE_URL>";
  }
}

async function main(): Promise<void> {
  const dryRun = process.argv.includes("--dry-run");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set (.dev.vars for local, .env for production).");
  console.log(`target: ${describeUrl(url)}${dryRun ? " (dry run)" : ""}`);

  // Bun's built-in SQL client (no new dependency). Imported through a
  // non-literal specifier so plain-Node typechecks stay clean; under Bun
  // this resolves to the "bun" module at runtime.
  const specifier = "bun";
  const bunModule = (await import(specifier)) as unknown as {
    SQL: new (connectionString: string) => {
      unsafe: QueryFn;
      close: () => Promise<void>;
    };
  };
  const sql = new bunModule.SQL(url);
  try {
    const names = await migrate(
      (text, params) => (sql as unknown as { unsafe: QueryFn }).unsafe(text, params),
      await listMigrations(),
      dryRun,
    );
    console.log(names.length === 0 ? "already up to date" : `${dryRun ? "pending" : "applied"}: ${names.join(", ")}`);
  } finally {
    await sql.close();
  }
}

const invokedAsCli =
  typeof process !== "undefined" &&
  typeof process.argv?.[1] === "string" &&
  /lib[/\\]db[/\\]migrate\.(ts|js)$/.test(process.argv[1]);

if (invokedAsCli) {
  await main();
}
