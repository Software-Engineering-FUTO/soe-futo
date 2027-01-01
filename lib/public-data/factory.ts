/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Fail-closed selection of the public data source.
 *
 * States, in order:
 * 1. DATABASE_URL set + executor wired  -> database repository.
 * 2. DATABASE_URL set, no executor     -> unavailable. A configured
 *    database that cannot be reached through a wired driver is a
 *    deployment error; showing sample data would hide it.
 * 3. No DATABASE_URL                   -> labelled demo-sample
 *    fallback, unless PUBLIC_DATA_REQUIRE_DB=true, which makes the
 *    missing database an explicit unavailable state (production
 *    switch once real content lands: demo can then never appear).
 *
 * Query failures inside the database repository propagate to the
 * caller; nothing here catches them into the sample fallback.
 * No driver is wired in this repo yet (Hyperdrive/pooled-driver
 * decision still open, build plan section 3), mirroring
 * lib/auth/factory.ts: configuration alone opens nothing.
 */

import type { SqlExecutor } from "../auth/postgres-store.ts";
import { createPostgresPublicDataRepository } from "./postgres-repository.ts";
import { createSamplePublicDataRepository } from "./sample-repository.ts";
import { DEMO_LABEL, type PublicDataRepository } from "./types.ts";

export interface PublicDataEnv {
  DATABASE_URL?: string;
  PUBLIC_DATA_REQUIRE_DB?: string;
}

export type PublicDataSelection =
  | {
      kind: "database";
      repository: PublicDataRepository;
      isDemo: false;
      demoLabel: null;
    }
  | {
      kind: "demo-sample";
      repository: PublicDataRepository;
      isDemo: true;
      demoLabel: string;
    }
  | {
      kind: "unavailable";
      repository: null;
      isDemo: false;
      demoLabel: null;
      /** Human-readable, contains no env values. */
      reason: string;
    };

export function readPublicDataEnv(
  source: Record<string, string | undefined> = process.env,
): PublicDataEnv {
  return {
    DATABASE_URL: source.DATABASE_URL,
    PUBLIC_DATA_REQUIRE_DB: source.PUBLIC_DATA_REQUIRE_DB,
  };
}

export function selectPublicData(
  env: PublicDataEnv = readPublicDataEnv(),
  executor?: SqlExecutor,
): PublicDataSelection {
  const configured = Boolean(env.DATABASE_URL?.trim());
  if (configured && executor) {
    return {
      kind: "database",
      repository: createPostgresPublicDataRepository(executor),
      isDemo: false,
      demoLabel: null,
    };
  }
  if (configured && !executor) {
    return {
      kind: "unavailable",
      repository: null,
      isDemo: false,
      demoLabel: null,
      reason:
        "DATABASE_URL is configured but no database driver is wired yet; " +
        "public data is unavailable rather than shown as sample content",
    };
  }
  if (env.PUBLIC_DATA_REQUIRE_DB === "true") {
    return {
      kind: "unavailable",
      repository: null,
      isDemo: false,
      demoLabel: null,
      reason:
        "PUBLIC_DATA_REQUIRE_DB=true but DATABASE_URL is not configured; " +
        "demo sample data is disabled",
    };
  }
  return {
    kind: "demo-sample",
    repository: createSamplePublicDataRepository(),
    isDemo: true,
    demoLabel: DEMO_LABEL,
  };
}
