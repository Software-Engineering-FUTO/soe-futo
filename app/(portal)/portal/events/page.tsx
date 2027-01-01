"use client";
/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                           |
 * | Last changed by | Aboyisalive                                           |
 */

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { SampleNote } from "@/components/site-blocks";
import { portalEvents } from "@/lib/modules-data";

export default function EventsPage() {
  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-12">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-display text-2xl font-medium">Events</h1>
          <Badge variant="secondary" className="rounded-md">
            Demo only — sample events
          </Badge>
        </div>
        <p className="text-base text-muted-foreground">
          Sample departmental events with dates and venues. RSVP is a later
          phase, so the buttons below do nothing.
        </p>
        <SampleNote>
          Demo content shown with sample data. Nothing is booked or recorded
          here.
        </SampleNote>
      </div>

      <section aria-labelledby="events-heading" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="events-heading" className="font-display text-xl font-medium">
            Upcoming sample events
          </h2>
          <p className="text-sm text-muted-foreground">
            RSVP is a later phase (FR-8.3). Until then, treat these as a
            listing only — no attendance is taken here.
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {portalEvents.map((event) => {
            const rsvpNoteId = `${event.id}-rsvp-note`;
            return (
              <Card key={event.id}>
                <CardHeader>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary" className="w-fit rounded-md">
                      {event.category} (sample)
                    </Badge>
                    <span className="text-sm text-muted-foreground">
                      {event.date} · {event.venue}
                    </span>
                  </div>
                  <CardTitle className="text-lg">{event.title}</CardTitle>
                  <CardDescription>{event.description}</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-2">
                  <dl className="grid gap-1 text-sm sm:grid-cols-2">
                    <div>
                      <dt className="text-muted-foreground">Date (sample)</dt>
                      <dd>{event.date}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Venue (sample)</dt>
                      <dd>{event.venue}</dd>
                    </div>
                  </dl>
                  <Button
                    type="button"
                    variant="outline"
                    className="mt-2 h-10 w-fit"
                    disabled
                    aria-describedby={rsvpNoteId}
                  >
                    RSVP
                  </Button>
                  <p id={rsvpNoteId} className="text-sm text-muted-foreground">
                    RSVP is a later phase (FR-8.3). This demo button does
                    nothing and records no attendance.
                  </p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>
    </div>
  );
}
