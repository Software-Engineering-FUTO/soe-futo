/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Signed session tokens (build plan Phase 0/1; spec/auth.md section 5).
 *
 * Phase 2 (accounts) will issue these after a real login and pair them with
 * rotating refresh tokens stored hashed in the database. Until then nothing
 * in the app mints a token, so the portal/admin gate admits nobody — that is
 * the fail-closed replacement for the old demo session/admin stubs.
 *
 * Format: base64url(JSON payload) "." base64url(HMAC-SHA256(payload)).
 * The payload carries no secrets: subject id, role, status, iat, exp.
 */

import {
  base64UrlDecode,
  base64UrlEncode,
  hmacSha256,
  timingSafeEqual,
} from "./crypto-utils.ts";
import { isLevel, isRole, type Principal } from "./roles.ts";

/** HTTP-only cookie carrying the session token. */
export const SESSION_COOKIE = "myases-session";

/** HTTP-only cookie carrying the rotating refresh token (Phase 2 API). */
export const REFRESH_COOKIE = "myases-refresh";

/** spec/auth.md proposes a 15-minute session; refresh rotation is Phase 2. */
export const SESSION_TTL_SECONDS = 15 * 60;

/** spec/auth.md section 5: 30-day refresh lifetime (sliding on rotation). */
export const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60;

/** Secrets shorter than this are treated as unconfigured (fail closed). */
export const MIN_SESSION_SECRET_LENGTH = 32;

interface SessionPayload {
  sub: string;
  role: string;
  status: string;
  name?: string;
  level?: string;
  iat: number;
  exp: number;
}

export function isSessionSecretConfigured(
  secret: string | undefined | null,
): secret is string {
  return typeof secret === "string" && secret.length >= MIN_SESSION_SECRET_LENGTH;
}

/**
 * Mint a session token. Server-only: callers must already have authenticated
 * the principal against the account store. No route calls this yet.
 */
export async function createSessionToken(
  principal: Principal,
  secret: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
  ttlSeconds: number = SESSION_TTL_SECONDS,
): Promise<string> {
  if (!isSessionSecretConfigured(secret)) {
    throw new Error("AUTH_SESSION_SECRET is not configured");
  }
  const payload: SessionPayload = {
    sub: principal.id,
    role: principal.role,
    status: principal.status,
    ...(principal.name ? { name: principal.name } : {}),
    ...(principal.level ? { level: principal.level } : {}),
    iat: nowSeconds,
    exp: nowSeconds + ttlSeconds,
  };
  const body = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = await hmacSha256(secret, body);
  return `${body}.${signature}`;
}

/**
 * Verify a session token and return its principal, or null for anything
 * missing, malformed, forged, expired, or carrying an unknown role/status.
 * Never throws on attacker-controlled input.
 */
export async function verifySessionToken(
  token: string | undefined | null,
  secret: string | undefined | null,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<Principal | null> {
  if (!token || !isSessionSecretConfigured(secret)) return null;
  const [body, signature, ...rest] = token.split(".");
  if (!body || !signature || rest.length > 0) return null;

  const expected = await hmacSha256(secret, body);
  if (!timingSafeEqual(signature, expected)) return null;

  const decoded = base64UrlDecode(body);
  if (!decoded) return null;
  let payload: SessionPayload;
  try {
    payload = JSON.parse(new TextDecoder().decode(decoded)) as SessionPayload;
  } catch {
    return null;
  }
  if (
    typeof payload.sub !== "string" ||
    payload.sub.length === 0 ||
    !isRole(payload.role) ||
    payload.status !== "active" ||
    typeof payload.iat !== "number" ||
    typeof payload.exp !== "number" ||
    payload.exp <= nowSeconds ||
    payload.iat > nowSeconds + 60 ||
    // A level claim, when present, must be a real class-list level;
    // anything else is a forged/malformed token, not a wider principal.
    (payload.level !== undefined && !isLevel(payload.level)) ||
    (payload.name !== undefined &&
      (typeof payload.name !== "string" || payload.name.length > 120))
  ) {
    return null;
  }
  return {
    id: payload.sub,
    role: payload.role,
    status: "active",
    ...(typeof payload.name === "string" ? { name: payload.name } : {}),
    ...(typeof payload.level === "string" ? { level: payload.level } : {}),
  };
}

/** Cookie attributes for the session cookie (spec/auth.md section 5). */
export function sessionCookieOptions(isProduction: boolean) {
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  };
}

/** Cookie attributes for the refresh cookie; mirrors the session cookie. */
export function refreshCookieOptions(isProduction: boolean) {
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax" as const,
    path: "/",
    maxAge: REFRESH_TTL_SECONDS,
  };
}
