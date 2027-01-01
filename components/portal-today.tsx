"use client";
/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { Announcement, Level, TimetableEntry } from "@/lib/sample-data";

export function PortalToday({
  level,
  today,
  todaysRows,
  latestNotices,
  readIds,
  unreadCount,
}: {
  level: Level;
  today: string;
  todaysRows: TimetableEntry[];
  latestNotices: Announcement[];
  readIds: readonly string[];
  unreadCount: number;
}) {
  return (
    <section id="today" className="flex scroll-mt-20 flex-col gap-4">
      <h2 className="font-display text-xl font-medium">
        Today for {level}{" "}
        <span className="rounded-md bg-gold px-2 py-0.5 font-mono text-sm font-normal text-gold-foreground">
          {today}
        </span>
      </h2>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        Sample: {unreadCount} unread {unreadCount === 1 ? "notice" : "notices"}{" "}
        for {level} on this page only.
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">
              Sample: today&apos;s lectures
            </CardTitle>
            <CardDescription>
              {today} lectures for {level}, with sample venues.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {todaysRows.length === 0 ? (
              <div className="flex flex-col items-start gap-3">
                <p className="text-sm text-muted-foreground">
                  Sample: no {level} lectures on {today}. See the full
                  timetable page.
                </p>
                <Link
                  href="/portal/timetable"
                  className={cn(buttonVariants({ variant: "outline" }), "min-h-11")}
                >
                  View sample timetable
                </Link>
              </div>
            ) : (
              todaysRows.map((row) => (
                <div
                  key={row.id}
                  className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-border pb-3 last:border-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium break-words">
                      <span className="font-mono">{row.courseCode}</span>{" "}
                      {row.courseTitle}
                    </p>
                    <p className="text-sm text-muted-foreground">{row.venue}</p>
                  </div>
                  <p className="shrink-0 font-mono text-sm">
                    {row.start}–{row.end}
                  </p>
                </div>
              ))
            )}
            <Link
              href="/portal/timetable"
              className={cn(buttonVariants({ variant: "ghost" }), "min-h-11 w-fit justify-start px-0")}
            >
              Go to timetable
            </Link>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Sample: latest notices</CardTitle>
            <CardDescription>
              Department and {level} sample notices, newest first.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {latestNotices.map((a) => {
              const isRead = readIds.includes(a.id);
              return (
                <div
                  key={a.id}
                  className="border-b border-border pb-3 last:border-0 last:pb-0"
                >
                  <p className="text-sm font-medium">{a.title}</p>
                  <p className="text-sm text-muted-foreground">
                    {a.date} · {a.level} · {isRead ? "Read" : "Unread"}
                  </p>
                </div>
              );
            })}
            <div className="flex flex-wrap gap-2">
              <Link
                href="/portal/notices"
                className={cn(buttonVariants({ variant: "outline" }), "min-h-11")}
              >
                Open notices
              </Link>
              <Link
                href="/portal/materials"
                className={cn(buttonVariants({ variant: "ghost" }), "min-h-11")}
              >
                Go to materials
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
