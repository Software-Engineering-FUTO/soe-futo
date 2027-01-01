"use client";
// | Copyright       | Association of Software Engineering Students (ASES) |
// | Author          | Aboyisalive                                         |
// | Last changed by | Aboyisalive                                         |

// /portal/search — results for the top-bar search (not a sidebar item).
// General portal search across notices, courses, materials, past
// questions and timetable, scoped to the viewer's level.
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { PortalSearch } from "@/components/portal-search";
import { usePortal } from "@/components/portal-shell";
import { materials } from "@/lib/demo-portal-data";
import { samplePastQuestions, type PastQuestion } from "@/lib/portal-phase4";
import { announcements, courses, timetable } from "@/lib/sample-data";

function PortalSearchResults() {
  const { level } = usePortal();
  const searchParams = useSearchParams();
  const [pastQuestions] = useState<PastQuestion[]>(samplePastQuestions);
  return (
    <PortalSearch
      level={level}
      initialQuery={searchParams.get("q") ?? ""}
      notices={announcements}
      courses={courses}
      materials={materials}
      pastQuestions={pastQuestions}
      timetable={timetable}
    />
  );
}

export default function PortalSearchPage() {
  return (
    <div className="mx-auto w-full max-w-[1200px]">
      <h1 className="sr-only">Search portal content</h1>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading search…</p>}>
        <PortalSearchResults />
      </Suspense>
    </div>
  );
}
