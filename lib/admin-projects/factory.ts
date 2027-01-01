/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Fail-closed construction of the Phase 5/6 service. Mirrors
 * lib/portal-data/factory.ts: no demo fallback, service exists only
 * when DATABASE_URL is present AND a real executor is wired in.
 * Configuration alone opens nothing; the API answers 503 until then.
 */

import { hashPassword } from "../auth/password.ts";
import type { SqlExecutor } from "../auth/postgres-store.ts";
import { createPostgresAdminProjectsRepository } from "./postgres-repository.ts";
import { createAdminProjectsService } from "./service.ts";
import type { AdminProjectsService } from "./types.ts";

export interface AdminProjectsEnv {
  DATABASE_URL?: string;
}

export function readAdminProjectsEnv(
  source: Record<string, string | undefined> = process.env,
): AdminProjectsEnv {
  return { DATABASE_URL: source.DATABASE_URL };
}

/** Mirrors getPortalService: null means the API must answer 503. */
export function getAdminProjectsService(
  env: AdminProjectsEnv = readAdminProjectsEnv(),
  wired?: { executor: SqlExecutor },
): AdminProjectsService | null {
  if (!env.DATABASE_URL?.trim() || !wired) return null;
  return createAdminProjectsService({
    repository: createPostgresAdminProjectsRepository(wired.executor),
    hashPassword: (password) => hashPassword(password),
  });
}
