/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Portal navigation model: one distinct route per sidebar item.
 * Search is deliberately NOT a nav item — it lives in the top bar
 * (components/portal-shell.tsx) and lands on /portal/search.
 *
 * SIWES & projects is level-gated: 100L students do not do SIWES, so the
 * item is hidden for them and /portal/siwes shows a guard message on
 * direct access. The gate fails closed for a student whose level is
 * missing/unknown; staff roles (admin/lecturer) keep access so they can
 * review submissions.
 */

export interface PortalNavItem {
  href: string;
  label: string;
  /** Short label for the mobile bottom bar, when it differs. */
  shortLabel?: string;
}

export interface PortalNavViewer {
  role: string;
  level?: string;
}

export const PORTAL_NAV: readonly PortalNavItem[] = [
  { href: "/portal", label: "Today" },
  { href: "/portal/notices", label: "Notices" },
  { href: "/portal/timetable", label: "Timetable" },
  { href: "/portal/materials", label: "Materials" },
  { href: "/portal/past-questions", label: "Past questions", shortLabel: "Past Qs" },
  { href: "/portal/events", label: "Events" },
  { href: "/portal/dues", label: "Dues" },
  { href: "/portal/voting", label: "Voting" },
  { href: "/portal/siwes", label: "SIWES & projects" },
  { href: "/portal/profile", label: "Profile" },
  { href: "/portal/settings", label: "Settings" },
] as const;

export const SIWES_HREF = "/portal/siwes";

const SIWES_LEVELS = ["200L", "300L", "400L", "500L"] as const;
const SIWES_STAFF_ROLES = ["admin", "lecturer"] as const;

/** May this viewer see/use SIWES & projects? Fails closed. */
export function canAccessSiwes(viewer: PortalNavViewer): boolean {
  if ((SIWES_STAFF_ROLES as readonly string[]).includes(viewer.role)) {
    return true;
  }
  return (
    typeof viewer.level === "string" &&
    (SIWES_LEVELS as readonly string[]).includes(viewer.level)
  );
}

/** Sidebar/bottom-bar items for this viewer (SIWES hidden when gated). */
export function portalNavForViewer(
  viewer: PortalNavViewer,
): PortalNavItem[] {
  return PORTAL_NAV.filter(
    (item) => item.href !== SIWES_HREF || canAccessSiwes(viewer),
  );
}

/** Active-state check; /portal (Today) must not match every sub-route. */
export function isPortalNavActive(pathname: string, href: string): boolean {
  if (href === "/portal") return pathname === "/portal";
  return pathname === href || pathname.startsWith(`${href}/`);
}
