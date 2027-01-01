/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Fail-closed construction of the notification service (Phase 9).
 *
 * `getNotificationDeps()` returns null — nothing is enqueued or sent —
 * unless DATABASE_URL, EMAIL_PROVIDER_API_KEY, EMAIL_FROM and a valid
 * APP_ORIGIN are present AND real store + sender implementations are
 * passed in as wired dependencies. No database driver or email
 * provider is wired in this repo yet, so the default call always
 * returns null today; configuration alone never sends email and
 * nothing here fakes a send. Producers must treat null as "skip the
 * email, the in-app notice still stands" — never as a user-facing
 * error, and never queue into a void.
 */

import { readAuthEnv, type AuthEnv } from "../security/env.ts";
import { appOrigin } from "../site-metadata.ts";
import type { NotificationStore } from "./store.ts";
import type { NotificationSender } from "./types.ts";

export interface WiredNotificationDeps {
  store: NotificationStore;
  sender: NotificationSender;
}

export interface NotificationServiceStatus {
  available: boolean;
  /** Names of missing/invalid env vars. Never values. */
  missing: string[];
  reasons: string[];
}

const REQUIRED = [
  "DATABASE_URL",
  "EMAIL_PROVIDER_API_KEY",
  "EMAIL_FROM",
  "APP_ORIGIN",
] as const;

export function notificationServiceStatus(
  env?: AuthEnv,
  wired?: WiredNotificationDeps,
): NotificationServiceStatus {
  const resolved = env ?? readAuthEnv();
  const missing: string[] = [];
  for (const name of REQUIRED) {
    if (!resolved[name]) missing.push(name);
  }
  if (resolved.APP_ORIGIN && !appOrigin(resolved.APP_ORIGIN)) {
    missing.push("APP_ORIGIN (invalid)");
  }
  const reasons = missing.map((name) => `${name} is not configured`);
  if (!wired) reasons.push("no database store and email sender are wired yet");
  return { available: reasons.length === 0, missing, reasons };
}

export function getNotificationDeps(
  env?: AuthEnv,
  wired?: WiredNotificationDeps,
): (WiredNotificationDeps & { originValue: string }) | null {
  const resolved = env ?? readAuthEnv();
  if (!notificationServiceStatus(resolved, wired).available || !wired) {
    return null;
  }
  return { ...wired, originValue: resolved.APP_ORIGIN as string };
}
