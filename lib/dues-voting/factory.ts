/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Fail-closed construction of the dues + e-voting service.
 *
 * Same rule as the portal: NO demo/sample fallback. The service
 * exists only when DATABASE_URL is present, a real database executor
 * is wired in, and a ballot HMAC secret is configured (dedicated
 * BALLOT_HMAC_SECRET, or the session secret domain-separated in the
 * service). Configuration alone opens nothing — no driver is wired
 * in this repo yet, so every endpoint answers 503 today and the UI
 * shows clearly-labelled sample previews instead.
 */

import type { SqlExecutor } from "../auth/postgres-store.ts";
import { createPostgresDuesVotingRepository } from "./postgres-repository.ts";
import { createDuesVotingService } from "./service.ts";
import type { DuesVotingService } from "./types.ts";

export interface DuesVotingEnv {
  DATABASE_URL?: string;
  BALLOT_HMAC_SECRET?: string;
  AUTH_SESSION_SECRET?: string;
}

export interface WiredDuesVotingDeps {
  executor: SqlExecutor;
}

export interface DuesVotingServiceStatus {
  available: boolean;
  /** Names of missing env vars. Never values. */
  missing: string[];
  reasons: string[];
}

export type DuesVotingSelection =
  | { kind: "database"; service: DuesVotingService; isDemo: false; demoLabel: null }
  | {
      kind: "unavailable";
      service: null;
      isDemo: false;
      demoLabel: null;
      reason: string;
    };

export function readDuesVotingEnv(
  source: Record<string, string | undefined> = process.env,
): DuesVotingEnv {
  return {
    DATABASE_URL: source.DATABASE_URL,
    BALLOT_HMAC_SECRET: source.BALLOT_HMAC_SECRET,
    AUTH_SESSION_SECRET: source.AUTH_SESSION_SECRET,
  };
}

function ballotSecret(env: DuesVotingEnv): string | null {
  const dedicated = env.BALLOT_HMAC_SECRET?.trim();
  if (dedicated && dedicated.length >= 32) return dedicated;
  const session = env.AUTH_SESSION_SECRET?.trim();
  if (session && session.length >= 32) return session;
  return null;
}

export function duesVotingServiceStatus(
  env: DuesVotingEnv = readDuesVotingEnv(),
  wired?: WiredDuesVotingDeps,
): DuesVotingServiceStatus {
  const missing: string[] = [];
  const reasons: string[] = [];
  if (!env.DATABASE_URL?.trim()) {
    missing.push("DATABASE_URL");
    reasons.push("DATABASE_URL is not configured");
  }
  if (!ballotSecret(env)) {
    missing.push("BALLOT_HMAC_SECRET");
    reasons.push("BALLOT_HMAC_SECRET (or a session secret) is not configured");
  }
  if (!wired) {
    reasons.push("no database driver is wired yet");
  }
  return { available: reasons.length === 0, missing, reasons };
}

export function selectDuesVoting(
  env: DuesVotingEnv = readDuesVotingEnv(),
  wired?: WiredDuesVotingDeps,
): DuesVotingSelection {
  const status = duesVotingServiceStatus(env, wired);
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
    service: createDuesVotingService({
      repository: createPostgresDuesVotingRepository(wired.executor),
      ballotHmacSecret: ballotSecret(env),
    }),
    isDemo: false,
    demoLabel: null,
  };
}

/** Mirrors getPortalService: null means the API must answer 503. */
export function getDuesVotingService(
  env: DuesVotingEnv = readDuesVotingEnv(),
  wired?: WiredDuesVotingDeps,
): DuesVotingService | null {
  return selectDuesVoting(env, wired).service;
}
