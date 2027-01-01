// | Copyright       | Association of Software Engineering Students (ASES) |
// | Author          | Aboyisalive                                         |
// | Last changed by | Aboyisalive                                         |

// Phase 6 (FR-8): SIWES / final-year submissions + project showcase.
// Level-gated: 100L students do not do SIWES, so the nav item is hidden
// for them (lib/portal-nav.ts) and direct access lands on this guard
// message instead of the submissions panel. The check runs server-side
// on the verified principal, not on client state.
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { SubmissionsPanel } from "@/components/portal-phase6";
import { requirePrincipal } from "@/lib/server/auth";
import { PORTAL_ROLES } from "@/lib/security/roles";
import { canAccessSiwes } from "@/lib/portal-nav";
import { cn } from "@/lib/utils";

export default async function SiwesPage() {
  const principal = await requirePrincipal(PORTAL_ROLES, "/portal/siwes");
  if (!canAccessSiwes(principal)) {
    return (
      <div className="mx-auto flex w-full max-w-[720px] flex-col items-start gap-4">
        <h1 className="font-display text-2xl font-medium">
          SIWES &amp; projects
        </h1>
        <p className="text-base text-muted-foreground">
          SIWES and project submissions are not part of
          {principal.level ? ` ${principal.level}` : " your level"} yet, so
          there is nothing to submit here. This section opens from 200L.
        </p>
        <Link
          href="/portal"
          className={cn(buttonVariants({ variant: "outline" }), "min-h-11")}
        >
          Back to Today
        </Link>
      </div>
    );
  }
  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-8">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-display text-2xl font-medium">SIWES, projects &amp; showcase</h1>
          <Badge variant="secondary" className="rounded-md">Demo only — sample data</Badge>
        </div>
        <p className="text-base text-muted-foreground">
          Submit SIWES and final-year work for review, track the four-state
          flow with reviewer comments, and put projects forward for the
          public showcase.
        </p>
      </div>
      <SubmissionsPanel />
    </div>
  );
}
