/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

/**
 * Admin gate (Phase 0): server-side, admin role only, fail closed.
 * proxy.ts enforces the same check at the edge; this is the second layer.
 */

import { AdminShell } from "@/components/admin-shell";
import { requirePrincipal } from "@/lib/server/auth";
import { ADMIN_ROLES } from "@/lib/security/roles";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requirePrincipal(ADMIN_ROLES, "/admin");
  return <AdminShell>{children}</AdminShell>;
}
