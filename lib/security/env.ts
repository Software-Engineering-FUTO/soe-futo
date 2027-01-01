/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Environment configuration for auth (build plan Phase 1). See .env.example.
 *
 * `authAvailability` reports which required variables are missing by NAME
 * only — never values — so login/signup can stay honestly closed until the
 * database, session secret, and email provider are actually configured.
 * Even when configured, account issuance is Phase 2 work; configuration
 * alone does not open signup.
 */

import { isSessionSecretConfigured } from "./session.ts";

export interface AuthEnv {
  DATABASE_URL?: string;
  AUTH_SESSION_SECRET?: string;
  EMAIL_PROVIDER_API_KEY?: string;
  EMAIL_FROM?: string;
  APP_ORIGIN?: string;
  AUTH_SIGNUP_ENABLED?: string;
}

const REQUIRED_FOR_AUTH = [
  "DATABASE_URL",
  "AUTH_SESSION_SECRET",
  "EMAIL_PROVIDER_API_KEY",
  "EMAIL_FROM",
] as const;

export function authAvailability(env: AuthEnv): {
  configured: boolean;
  missing: string[];
  signupEnabled: boolean;
} {
  const missing: string[] = [];
  for (const name of REQUIRED_FOR_AUTH) {
    const value = env[name];
    if (!value) {
      missing.push(name);
    } else if (name === "AUTH_SESSION_SECRET" && !isSessionSecretConfigured(value)) {
      missing.push(`${name} (too short)`);
    }
  }
  return {
    configured: missing.length === 0,
    missing,
    // Explicit opt-in only; anything but "true" keeps signup closed.
    signupEnabled: env.AUTH_SIGNUP_ENABLED === "true" && missing.length === 0,
  };
}

/** Read the auth-relevant env vars. Server-only; never expose to the client. */
export function readAuthEnv(
  source: Record<string, string | undefined> = process.env,
): AuthEnv {
  return {
    DATABASE_URL: source.DATABASE_URL,
    AUTH_SESSION_SECRET: source.AUTH_SESSION_SECRET,
    EMAIL_PROVIDER_API_KEY: source.EMAIL_PROVIDER_API_KEY,
    EMAIL_FROM: source.EMAIL_FROM,
    APP_ORIGIN: source.APP_ORIGIN,
    AUTH_SIGNUP_ENABLED: source.AUTH_SIGNUP_ENABLED,
  };
}
