"use client";
// | Copyright       | Association of Software Engineering Students (ASES) |
// | Author          | Aboyisalive                                         |
// | Last changed by | Aboyisalive                                         |

// /portal — Today. Its own page; every other sidebar item has its own
// route too (lib/portal-nav.ts). Sample data, local state only.
import { useMemo, useState, useSyncExternalStore } from "react";
import { SampleNote } from "@/components/site-blocks";
import { PortalToday } from "@/components/portal-today";
import { usePortal } from "@/components/portal-shell";
import {
  countUnreadNotices,
  noticesForLevel,
} from "@/lib/portal-phase4";
import { announcements, timetable } from "@/lib/sample-data";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
function subscribe() { return () => {}; }
function getClientWeekday(): string {
  const day = new Date().getDay();
  return WEEKDAYS[day === 0 || day === 6 ? 0 : day - 1];
}
function getServerWeekday(): string { return "Monday"; }

export default function PortalTodayPage() {
  const { viewer, level } = usePortal();
  const today = useSyncExternalStore(subscribe, getClientWeekday, getServerWeekday);
  const [readIds] = useState<string[]>([]);
  const visibleNotices = useMemo(() => noticesForLevel(announcements, level), [level]);
  const todaysRows = timetable.filter((t) => t.level === level && t.day === today);
  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-8">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-2xl font-medium">{`Hello, ${viewer.name}`}</h1>
        <p className="text-base text-muted-foreground">
          Level {level} notices, timetable and materials from sample data.
        </p>
        <SampleNote>
          Demo portal behind the Phase 0 gate: sample content, nothing
          stored on a server.
        </SampleNote>
      </div>
      <PortalToday
        level={level}
        today={today}
        todaysRows={todaysRows}
        latestNotices={visibleNotices.slice(0, 3)}
        readIds={readIds}
        unreadCount={countUnreadNotices(visibleNotices, readIds)}
      />
    </div>
  );
}
