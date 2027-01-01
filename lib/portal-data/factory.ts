/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Fail-closed construction of the portal service.
 *
 * Unlike the public site there is NO demo fallback for the portal:
 * signed-in content is never sample data. The service exists only
 * when DATABASE_URL is present AND a real database executor is wired
 * in. Configuration alone opens nothing (no driver is wired in this
 * repo yet), and a configured-but-unwired database is unavailable
 * rather than silently empty or fabricated. Signed downloads inside
 * the service additionally fail closed via signed-links.ts until
 * storage config and a real signer are wired.
 */

import type { SqlExecutor } from "../auth/postgres-store.ts";
import { createPortalService } from "./service.ts";
import { createPostgresPortalRepository } from "./postgres-repository.ts";
import {
  selectSignedLinkSigner,
  type SignedLinkSigner,
} from "./signed-links.ts";
import type { PortalService } from "./types.ts";

export interface PortalDataEnv {
  DATABASE_URL?: string;
}

/** Real implementations supplied by whoever wires the database. */
export interface WiredPortalDeps {
  executor: SqlExecutor;
  /** Optional real storage signer; absent means downloads stay closed. */
  signer?: SignedLinkSigner;
}

export interface PortalServiceStatus {
  available: boolean;
  /** Names of missing env vars. Never values. */
  missing: string[];
  /** Human-readable reasons; empty when available. */
  reasons: string[];
}

export type PortalDataSelection =
  | {
      kind: "database";
      service: PortalService;
      isDemo: false;
      demoLabel: null;
    }
  | {
      kind: "unavailable";
      service: null;
      isDemo: false;
      demoLabel: null;
      reason: string;
    };

export function readPortalDataEnv(
  source: Record<string, string | undefined> = process.env,
): PortalDataEnv {
  return { DATABASE_URL: source.DATABASE_URL };
}

export function portalServiceStatus(
  env: PortalDataEnv = readPortalDataEnv(),
  wired?: WiredPortalDeps,
): PortalServiceStatus {
  const missing: string[] = [];
  const reasons: string[] = [];
  if (!env.DATABASE_URL?.trim()) {
    missing.push("DATABASE_URL");
    reasons.push("DATABASE_URL is not configured");
  }
  if (!wired) {
    reasons.push("no database driver is wired yet");
  }
  return { available: reasons.length === 0, missing, reasons };
}

export function selectPortalData(
  env: PortalDataEnv = readPortalDataEnv(),
  wired?: WiredPortalDeps,
): PortalDataSelection {
  const status = portalServiceStatus(env, wired);
  if (!status.available || !wired) {
    return {
      kind: "unavailable",
      service: null,
      isDemo: false,
      demoLabel: null,
      reason: status.reasons.join("; "),
    };
  }
  return {
    kind: "database",
    service: createPortalService({
      repository: createPostgresPortalRepository(wired.executor),
      signedLinks: selectSignedLinkSigner(undefined, wired.signer),
    }),
    isDemo: false,
    demoLabel: null,
  };
}

/** Mirrors getAuthService: null means the API must answer 503. */
export function getPortalService(
  env: PortalDataEnv = readPortalDataEnv(),
  wired?: WiredPortalDeps,
): PortalService | null {
  return selectPortalData(env, wired).service;
}
