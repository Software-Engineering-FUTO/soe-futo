/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * CSRF primitives (build plan Phase 1; spec/auth.md section 5 proposes both
 * a same-origin check and a double-submit token while cookies use Lax).
 *
 * State-changing API routes should require `isSameOriginRequest` and, once
 * authenticated forms exist, a double-submit token: the server sets
 * `CSRF_COOKIE` (readable by JS, unlike the session cookie) and the client
 * echoes it in `CSRF_HEADER`; the two must match in constant time.
 */

import { randomToken, timingSafeEqual } from "./crypto-utils.ts";

export const CSRF_COOKIE = "myases-csrf";
export const CSRF_HEADER = "x-myases-csrf";

const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function isStateChangingMethod(method: string): boolean {
  return STATE_CHANGING_METHODS.has(method.toUpperCase());
}

export function createCsrfToken(): string {
  return randomToken(32);
}

/** Double-submit check. Missing or short tokens never pass. */
export function verifyCsrfToken(
  cookieToken: string | undefined | null,
  headerToken: string | undefined | null,
): boolean {
  if (!cookieToken || !headerToken) return false;
  if (cookieToken.length < 32 || headerToken.length < 32) return false;
  return timingSafeEqual(cookieToken, headerToken);
}

/**
 * Same-origin check for state-changing requests. Uses Origin, falling back
 * to Referer; a request with neither is rejected. `host` is the request's
 * Host header. When `allowedOrigin` is configured (APP_ORIGIN) it must match
 * exactly instead of trusting Host.
 */
export function isSameOriginRequest(options: {
  origin: string | null;
  referer: string | null;
  host: string | null;
  allowedOrigin?: string | null;
}): boolean {
  const source = options.origin ?? options.referer;
  if (!source) return false;
  let url: URL;
  try {
    url = new URL(source);
  } catch {
    return false;
  }
  if (options.allowedOrigin) {
    try {
      return url.origin === new URL(options.allowedOrigin).origin;
    } catch {
      return false;
    }
  }
  if (!options.host) return false;
  return url.host === options.host;
}
