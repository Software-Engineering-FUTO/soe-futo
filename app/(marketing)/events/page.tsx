/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */
import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, MapPin } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { DemoBadge, EmptyState, PublicDataUnavailable, SampleNote, formatDate } from "@/components/site-blocks";
import { loadPublicList } from "@/lib/public-data/load";
import { pageMetadata } from "@/lib/site-metadata";

export const metadata: Metadata = pageMetadata({
  title: "Events — Department of Software Engineering, FUTO (demo)",
  description:
    "Sample department events: hackathons, demo days and seminars. Demo data only.",
  path: "/events",
});

// Runtime env decides demo-sample vs unavailable (see
// lib/public-data/load.ts), so this page must not be prerendered.
export const dynamic = "force-dynamic";

export default async function EventsPage() {
  const result = await loadPublicList((repository, page, pageSize) =>
    repository.listEvents({ page, pageSize }),
  );
  if (result.kind === "unavailable") {
    return <PublicDataUnavailable title="Events" reason={result.reason} />;
  }
  const demoLabel = result.demoLabel;
  const rows = [...result.items].sort((a, b) => a.date.localeCompare(b.date));

  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-8 px-4 py-10 md:px-8 md:py-16">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-2xl font-medium">Events</h1>
        <p className="text-base text-muted-foreground">
          Hackathons, project demo days and seminars. RSVP arrives in the
          pilot; for now, treat every date below as a placeholder.
        </p>
        {demoLabel ? <SampleNote>{demoLabel}</SampleNote> : null}
      </div>

      {rows.length === 0 ? (
        <EmptyState
          line="Sample: no events scheduled yet."
          actionLabel="Back to announcements"
          actionHref="/announcements"
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {rows.map((e) => (
            <Card key={e.id}>
              <CardHeader>
                <div className="flex flex-wrap gap-2">
                  <span className="flex w-fit items-center gap-1.5 rounded-md bg-secondary px-2 py-0.5 text-sm font-medium">
                    <CalendarDays size={14} aria-hidden="true" />
                    {formatDate(e.date)}
                  </span>
                  {demoLabel ? <DemoBadge /> : null}
                </div>
                <CardTitle className="text-lg">{e.title}</CardTitle>
                <CardDescription className="flex flex-wrap items-center gap-1.5">
                  <MapPin size={14} aria-hidden="true" />
                  {e.venue}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-muted-foreground">{e.description}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <div>
        <Link
          href="/announcements"
          className={cn(buttonVariants({ variant: "outline" }), "h-10")}
        >
          See announcements instead
        </Link>
      </div>
    </div>
  );
}
