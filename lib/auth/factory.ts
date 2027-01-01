/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Fail-closed construction of the auth service.
 *
 * `getAuthService()` returns null — accounts stay closed — unless ALL of:
 * AUTH_SIGNUP_ENABLED=true, DATABASE_URL, AUTH_SESSION_SECRET (>= 32
 * chars), EMAIL_PROVIDER_API_KEY and EMAIL_FROM are present, AND a real
 * store + mailer are passed in as wired dependencies. No database driver
 * or email provider is wired in this repo yet, so the default call
 * always returns null today; configuration alone never opens signup and
 * nothing here fakes a database or an email send. The API slice should
 * call `authServiceStatus()` for its closed-state copy and treat null as
 * "accounts are not open yet".
 *
 * AUTH_400L_SIGNUP_ENABLED=true additionally opens 400L signup once reg
 * numbers land (spec/auth.md section 6); it is not in .env.example yet
 * and defaults closed.
 */

import { authAvailability, readAuthEnv, type AuthEnv } from "../security/env.ts";
import {
  isLocalTestLoginEnabled,
  localTestAuthDeps,
  localTestSessionSecret,
} from "./local-test.ts";
import type { AuthMailer } from "./mailer.ts";
import { createAuthService } from "./service.ts";
import type { AuthStore } from "./store.ts";
import type { AuthService } from "./types.ts";

/** Real implementations supplied by whoever wires DB + email provider. */
export interface WiredAuthDeps {
  store: AuthStore;
  mailer: AuthMailer;
}

export interface AuthServiceStatus {
  available: boolean;
  /** Names of missing/invalid env vars. Never values. */
  missing: string[];
  signupEnabled: boolean;
  /** Human-readable reasons the service is unavailable; empty when available. */
  reasons: string[];
}

type EnvSource = AuthEnv & { AUTH_400L_SIGNUP_ENABLED?: string };

function readEnv(source?: EnvSource): EnvSource {
  if (source) return source;
  return {
    ...readAuthEnv(),
    AUTH_400L_SIGNUP_ENABLED: process.env.AUTH_400L_SIGNUP_ENABLED,
  };
}

export function authServiceStatus(
  env?: EnvSource,
  wired?: WiredAuthDeps,
): AuthServiceStatus {
  const resolved = readEnv(env);
  const availability = authAvailability(resolved);
  const reasons: string[] = [];
  if (resolved.AUTH_SIGNUP_ENABLED !== "true") {
    reasons.push("AUTH_SIGNUP_ENABLED is not true");
  }
  for (const name of availability.missing) {
    reasons.push(`${name} is not configured`);
  }
  if (!wired) {
    reasons.push("no database store and email mailer are wired yet");
  }
  return {
    available: reasons.length === 0,
    missing: availability.missing,
    signupEnabled: availability.signupEnabled,
    reasons,
  };
}

export function getAuthService(
  env?: EnvSource,
  wired?: WiredAuthDeps,
): AuthService | null {
  // Local-only test login: non-production + AUTH_LOCAL_TEST_LOGIN=true.
  // Never active in a deployed build; see lib/auth/local-test.ts.
  if (!wired && !env && isLocalTestLoginEnabled()) {
    return createAuthService({
      ...localTestAuthDeps(),
      sessionSecret: localTestSessionSecret() as string,
    });
  }
  const resolved = readEnv(env);
  if (!authServiceStatus(resolved, wired).available || !wired) return null;
  // authAvailability has already validated presence and secret length.
  return createAuthService({
    store: wired.store,
    mailer: wired.mailer,
    sessionSecret: resolved.AUTH_SESSION_SECRET as string,
    config: {
      allow400LSignup: resolved.AUTH_400L_SIGNUP_ENABLED === "true",
    },
  });
}
