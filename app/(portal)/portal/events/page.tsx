// | Copyright       | Association of Software Engineering Students (ASES) |
// | Author          | Aboyisalive                                         |
// | Last changed by | Aboyisalive                                         |

// Phase 6 (FR-8): events list + proposals. Demo-labelled shell;
// see components/portal-phase6.tsx.
import { Badge } from "@/components/ui/badge";
import { EventsPanel } from "@/components/portal-phase6";

export default function EventsPage() {
  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-8">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-display text-2xl font-medium">Events</h1>
          <Badge variant="secondary" className="rounded-md">Demo only — sample events</Badge>
        </div>
        <p className="text-base text-muted-foreground">
          Hackathons, seminars, and demo days with venue and date. Listing
          only — no RSVP.
        </p>
      </div>
      <EventsPanel />
    </div>
  );
}
