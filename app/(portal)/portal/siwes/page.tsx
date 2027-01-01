// | Copyright       | Association of Software Engineering Students (ASES) |
// | Author          | Aboyisalive                                         |
// | Last changed by | Aboyisalive                                         |

// Phase 6 (FR-8): SIWES / final-year submissions + project showcase
// submission. Demo-labelled shell; see components/portal-phase6.tsx.
import { Badge } from "@/components/ui/badge";
import { SubmissionsPanel } from "@/components/portal-phase6";

export default function SiwesPage() {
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
