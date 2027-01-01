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

/** Class-list levels. A principal's level comes from the seeded
 * `students` row via the signed session, never from client input. */
export const LEVELS = ["100L", "200L", "300L", "400L", "500L"] as const;

export type Level = (typeof LEVELS)[number];

export function isLevel(value: unknown): value is Level {
  return typeof value === "string" && (LEVELS as readonly string[]).includes(value);
}

/** Tag for content visible to every signed-in portal role. */
export const ALL_LEVELS = "All levels" as const;
export type LevelContentTag = Level | typeof ALL_LEVELS;

/**
 * Level-specific content gate (Phase 4). Fail closed:
 * - anonymous / disabled / unknown-role principals see nothing;
 * - "All levels" content is for any active portal role;
 * - level-tagged content needs the principal's own seeded level to match
 *   exactly, except `admin`, who moderates every level;
 * - an unknown, missing, or malformed tag (or principal level) is denied,
 *   so forged `level`/`role` values can never widen access.
 * Lecturer/dues-officer cross-level access is deliberately NOT granted
 * here; that is an open decision (docs/DECISIONS_NEEDED.md).
 * Call this on the server with the verified principal; a client-side
 * level switcher is a demo view filter, never an authorization input.
 */
export function canAccessLevelContent(
  principal: Principal | null | undefined,
  contentLevel: unknown,
): boolean {
  if (!authorize(principal, PORTAL_ROLES).allowed) return false;
  if (contentLevel === ALL_LEVELS) return true;
  if (!isLevel(contentLevel)) return false;
  if (principal?.role === "admin") return true;
  return isLevel(principal?.level) && principal.level === contentLevel;
}

/** Keep only the level-tagged items `principal` may see, order preserved. */
export function filterLevelContent<T extends { level: unknown }>(
  principal: Principal | null | undefined,
  items: readonly T[],
): T[] {
  return items.filter((item) => canAccessLevelContent(principal, item.level));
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
