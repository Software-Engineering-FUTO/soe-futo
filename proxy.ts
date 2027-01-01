/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Edge gate (Next.js 16 `proxy` convention, formerly middleware).
 *
 * - /portal/* and /admin/* require a verified signed session with an allowed
 *   role. Until Phase 2 issues sessions, nobody passes — fail closed,
 *   replacing the demo session/admin stubs. Layouts re-check server-side.
 * - State-changing /api/* requests require a same-origin Origin/Referer and
 *   are rate-limited per client IP (per-isolate; see lib/security/rate-limit).
 * Security headers for all routes live in next.config.ts.
 */

import { NextResponse, type NextRequest } from "next/server";
import { isSameOriginRequest, isStateChangingMethod } from "@/lib/security/csrf";
import { readAuthEnv } from "@/lib/security/env";
import { FixedWindowRateLimiter } from "@/lib/security/rate-limit";
import { ADMIN_ROLES, authorize, PORTAL_ROLES } from "@/lib/security/roles";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/security/session";
import { localTestSessionSecret } from "@/lib/auth/local-test";

// 60 state-changing API requests per minute per IP per isolate. Auth
// endpoints get their own stricter, shared-store limit in Phase 2.
const apiWriteLimiter = new FixedWindowRateLimiter({
  limit: 60,
  windowMs: 60_000,
});

function clientIp(request: NextRequest): string {
  return (
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown"
  );
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith("/api/")) {
    if (isStateChangingMethod(request.method)) {
      const sameOrigin = isSameOriginRequest({
        origin: request.headers.get("origin"),
        referer: request.headers.get("referer"),
        host: request.headers.get("host"),
        allowedOrigin: readAuthEnv().APP_ORIGIN ?? null,
      });
      if (!sameOrigin) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      const limit = apiWriteLimiter.check(`api-write:${clientIp(request)}`);
      if (!limit.allowed) {
        return NextResponse.json(
          { error: "Too many requests" },
          {
            status: 429,
            headers: {
              "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)),
            },
          },
        );
      }
    }
    return NextResponse.next();
  }

  const allowedRoles = pathname.startsWith("/admin")
    ? ADMIN_ROLES
    : PORTAL_ROLES;
  const principal = await verifySessionToken(
    request.cookies.get(SESSION_COOKIE)?.value,
    readAuthEnv().AUTH_SESSION_SECRET ?? localTestSessionSecret(),
  );
  if (!authorize(principal, allowedRoles).allowed) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/portal/:path*", "/admin/:path*", "/api/:path*"],
};
