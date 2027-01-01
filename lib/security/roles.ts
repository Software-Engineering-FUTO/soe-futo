/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Role model for MyASES (build plan Phase 0/1, spec/overview.md section 8).
 *
 * Authorization is decided on the server for every request. A principal is
 * only ever produced by verifying a signed session (see ./session.ts); the
 * client never supplies a role. Anything unknown, missing, or disabled is
 * denied — every check here fails closed.
 */

export const ROLES = [
  "student",
  "class_rep",
  "lecturer",
  "dues_officer",
  "admin",
] as const;

export type Role = (typeof ROLES)[number];

export type AccountStatus = "active" | "disabled";

export interface Principal {
  /** Stable user id from the account store (Phase 2), never client input. */
  id: string;
  role: Role;
  status: AccountStatus;
  /** Display name for shells; optional so tokens stay minimal. */
  name?: string;
  /** Class-list level (e.g. "200L") when the account is a student. */
  level?: string;
}

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

/** Roles allowed into the student portal shell. */
export const PORTAL_ROLES: readonly Role[] = ROLES;

/** Roles allowed into the admin shell. Admin only, no implicit widening. */
export const ADMIN_ROLES: readonly Role[] = ["admin"];

export type AuthorizationDecision =
  | { allowed: true; principal: Principal }
  | { allowed: false; reason: "unauthenticated" | "disabled" | "forbidden" };

/**
 * Decide whether `principal` may access a surface restricted to
 * `allowedRoles`. A null principal (no/invalid/expired session), a disabled
 * account, or a role outside the allowlist is denied.
 */
export function authorize(
  principal: Principal | null | undefined,
  allowedRoles: readonly Role[],
): AuthorizationDecision {
  if (!principal || !principal.id || !isRole(principal.role)) {
    return { allowed: false, reason: "unauthenticated" };
  }
  if (principal.status !== "active") {
    return { allowed: false, reason: "disabled" };
  }
  if (!allowedRoles.includes(principal.role)) {
    return { allowed: false, reason: "forbidden" };
  }
  return { allowed: true, principal };
}
