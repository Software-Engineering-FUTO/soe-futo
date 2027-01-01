/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Portal gate (Phase 0): server-side, any active role, fail closed.
 * proxy.ts enforces the same check at the edge; this is the second layer.
 * The verified viewer is passed down — the client holds no session.
 */

import { PortalShell } from "@/components/portal-shell";
import { requirePrincipal } from "@/lib/server/auth";
import { PORTAL_ROLES } from "@/lib/security/roles";

export default async function PortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const principal = await requirePrincipal(PORTAL_ROLES, "/portal");
  return (
    <PortalShell
      viewer={{
        name: principal.name ?? "Student",
        role: principal.role,
        level: principal.level,
      }}
    >
      {children}
    </PortalShell>
  );
}
