"use client";
/*
 * | Copyright       | Association of Software Engineering Students (ASES) |
 * | Author          | Aboyisalive                                         |
 * | Last changed by | Aboyisalive                                         |
 */

import Link from "next/link";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SampleNote } from "@/components/site-blocks";
import { searchPortal, type PastQuestion } from "@/lib/portal-phase4";
import type { Material } from "@/lib/demo-portal-data";
import {
  type Announcement,
  type Course,
  type Level,
  type TimetableEntry,
} from "@/lib/sample-data";

function ResultGroup({
  title,
  emptyText,
  children,
}: {
  title: string;
  emptyText: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-base font-medium">{title}</h3>
      {children ?? (
        <p className="text-sm text-muted-foreground">{emptyText}</p>
      )}
    </div>
  );
}

export function PortalSearch({
  level,
  initialQuery = "",
  notices,
  courses,
  materials,
  pastQuestions,
  timetable,
}: {
  level: Level;
  initialQuery?: string;
  notices: Announcement[];
  courses: Course[];
  materials: Material[];
  pastQuestions: PastQuestion[];
  timetable: TimetableEntry[];
}) {
  const [query, setQuery] = useState(initialQuery);
  // Keep the box in sync when a new top-bar search lands on this page.
  const [trackedInitial, setTrackedInitial] = useState(initialQuery);
  if (trackedInitial !== initialQuery) {
    setTrackedInitial(initialQuery);
    setQuery(initialQuery);
  }

  const results = useMemo(
    () =>
      searchPortal({
        query,
        // General search across content types, scoped to the viewer's
        // own level (plus all-levels notices).
        levelFilter: "my-level",
        currentLevel: level,
        notices,
        courses,
        materials,
        pastQuestions,
        timetable,
      }),
    [query, level, notices, courses, materials, pastQuestions, timetable],
  );

  const hasQuery = query.trim().length > 0;

  function clearSearch() {
    setQuery("");
  }

  return (
    <section id="search" className="flex scroll-mt-20 flex-col gap-4">
      <h2 className="font-display text-xl font-medium">
        Search portal content
      </h2>
      <SampleNote>
        Demo — search covers sample notices, courses, materials, past
        questions and timetable only.
      </SampleNote>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex min-w-[240px] flex-1 flex-col gap-2 sm:max-w-[480px]">
          <Label htmlFor="portal-search">
            Search sample portal content
          </Label>
          <Input
            id="portal-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Try SEN201, SIWES or data structures…"
            className="min-h-11"
          />
        </div>
      </div>

      <p className="text-sm text-muted-foreground" aria-live="polite">
        {hasQuery
          ? `${results.total} sample ${results.total === 1 ? "result" : "results"} for “${query.trim()}” (demo only).`
          : "Type above, or use the search box in the top bar, to search sample portal content."}
      </p>

      {hasQuery && results.total === 0 ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-sm text-muted-foreground">
            Sample: no results for “{query.trim()}” in {level} content. Try a
            course code like SEN201 or a shorter word.
          </p>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={clearSearch}
          >
            Clear search (demo)
          </Button>
        </div>
      ) : hasQuery ? (
        <div className="flex flex-col gap-6">
          <ResultGroup
            title={`Notices (${results.notices.length})`}
            emptyText="Sample: no matching notices."
          >
            {results.notices.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {results.notices.map((n) => (
                  <li key={n.id} className="text-sm break-words">
                    <Badge variant="outline" className="mr-2 rounded-md">
                      Notice
                    </Badge>
                    <Link href="/portal/notices" className="inline-flex min-h-11 items-center text-accent underline">
                      {n.title}
                    </Link>{" "}
                    <span className="text-muted-foreground">
                      · {n.date} · {n.level}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </ResultGroup>

          <ResultGroup
            title={`Courses (${results.courses.length})`}
            emptyText="Sample: no matching courses."
          >
            {results.courses.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {results.courses.map((c) => (
                  <li key={c.code} className="text-sm break-words">
                    <Badge variant="outline" className="mr-2 rounded-md">
                      Course
                    </Badge>
                    <Link
                      href={`/courses/${c.code}`}
                      className="inline-flex min-h-11 items-center text-accent underline"
                    >
                      <span className="font-mono">{c.code}</span> {c.title}
                    </Link>{" "}
                    <span className="text-muted-foreground">· {c.level}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </ResultGroup>

          <ResultGroup
            title={`Materials (${results.materials.length})`}
            emptyText="Sample: no matching materials."
          >
            {results.materials.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {results.materials.map((m) => (
                  <li key={m.id} className="text-sm break-words">
                    <Badge variant="outline" className="mr-2 rounded-md">
                      {m.kind}
                    </Badge>
                    <Link href="/portal/materials" className="inline-flex min-h-11 items-center text-accent underline">
                      {m.title}
                    </Link>{" "}
                    <span className="text-muted-foreground">
                      · <span className="font-mono">{m.courseCode}</span> ·{" "}
                      {m.level}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </ResultGroup>

          <ResultGroup
            title={`Past questions (${results.pastQuestions.length})`}
            emptyText="Sample: no matching past questions."
          >
            {results.pastQuestions.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {results.pastQuestions.map((pq) => (
                  <li key={pq.id} className="text-sm break-words">
                    <Badge variant="outline" className="mr-2 rounded-md">
                      Past question
                    </Badge>
                    <Link
                      href="/portal/past-questions"
                      className="inline-flex min-h-11 items-center text-accent underline"
                    >
                      <span className="font-mono">{pq.courseCode}</span>{" "}
                      {pq.courseTitle}
                    </Link>{" "}
                    <span className="text-muted-foreground">
                      · {pq.session} {pq.semester} · {pq.status}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </ResultGroup>

          <ResultGroup
            title={`Timetable (${results.timetable.length})`}
            emptyText="Sample: no matching timetable rows."
          >
            {results.timetable.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {results.timetable.map((t) => (
                  <li key={t.id} className="text-sm break-words">
                    <Badge variant="outline" className="mr-2 rounded-md">
                      Timetable
                    </Badge>
                    <Link href="/portal/timetable" className="inline-flex min-h-11 items-center text-accent underline">
                      {t.day} {t.start}–{t.end} ·{" "}
                      <span className="font-mono">{t.courseCode}</span>{" "}
                      {t.courseTitle}
                    </Link>{" "}
                    <span className="text-muted-foreground">· {t.venue}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </ResultGroup>
        </div>
      ) : null}
    </section>
  );
}
