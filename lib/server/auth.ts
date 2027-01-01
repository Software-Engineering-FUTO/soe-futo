/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Server-side session resolution and route gating (Phase 0/1).
 * Server-only: import from layouts/route handlers, never client components.
 *
 * Defense in depth: proxy.ts gates /portal and /admin at the edge, and the
 * layouts call `requirePrincipal` again before rendering, so a proxy matcher
 * mistake cannot expose the shells.
 */

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { readAuthEnv } from "@/lib/security/env";
import { authorize, type Principal, type Role } from "@/lib/security/roles";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/security/session";
import { localTestSessionSecret } from "@/lib/auth/local-test";

/** The verified principal for this request, or null (fail closed). */
export async function getPrincipal(): Promise<Principal | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  return verifySessionToken(token, readAuthEnv().AUTH_SESSION_SECRET ?? localTestSessionSecret());
}

/**
 * Require an active principal with one of `allowedRoles`; otherwise redirect
 * to the (currently closed) login page. The `next` value is a fixed internal
 * path supplied by the caller, never raw user input.
 */
export async function requirePrincipal(
  allowedRoles: readonly Role[],
  nextPath: string,
): Promise<Principal> {
  const decision = authorize(await getPrincipal(), allowedRoles);
  if (!decision.allowed) {
    redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  }
  return decision.principal;
}
